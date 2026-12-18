package repository

import (
	"context"
	"errors"
	"fmt"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
	"time"
)

func billAudit(ctx context.Context, tenantID, actorID uuid.UUID) *models.AuditLog {
	a := &models.AuditLog{TenantID: tenantID, ActorID: &actorID, EventType: "JOURNAL.CREATE", ResourceType: "journal_entry", Action: "CREATE", Status: "success"}
	a.AttachClient(ctx)
	return a
}
func billJournalTx(ctx context.Context, tx pgx.Tx, tenantID, actorID uuid.UUID, date, ref, desc, amount string, payment bool) (uuid.UUID, error) {
	var book, debit, credit uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT id FROM accounting_books WHERE tenant_id=$1 AND is_active AND book_type='cash' ORDER BY created_at LIMIT 1`, tenantID).Scan(&book); err != nil {
		return uuid.Nil, fmt.Errorf("%w: active cash book is required", ErrFinancialOperation)
	}
	ap := `SELECT a.id FROM accounts a JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id WHERE a.tenant_id=$1 AND a.is_active AND c.type='liability' AND (lower(a.name) LIKE '%payable%' OR c.code LIKE '20%') ORDER BY CASE WHEN lower(a.name) LIKE '%payable%' THEN 0 ELSE 1 END,a.created_at LIMIT 1`
	expense := `SELECT a.id FROM accounts a JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id WHERE a.tenant_id=$1 AND a.is_active AND c.type IN ('expense','cogs') ORDER BY a.created_at LIMIT 1`
	cash := `SELECT a.id FROM accounts a JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id WHERE a.tenant_id=$1 AND a.is_active AND c.type='asset' AND a.book_purpose='cash' ORDER BY CASE WHEN lower(a.name) LIKE '%cash on hand%' THEN 0 ELSE 1 END,a.created_at LIMIT 1`
	dq, cq := expense, ap
	if payment {
		dq, cq = ap, cash
	}
	if err := tx.QueryRow(ctx, dq, tenantID).Scan(&debit); err != nil {
		return uuid.Nil, fmt.Errorf("%w: required debit account is missing or inactive", ErrFinancialOperation)
	}
	if err := tx.QueryRow(ctx, cq, tenantID).Scan(&credit); err != nil {
		return uuid.Nil, fmt.Errorf("%w: required credit account is missing or inactive", ErrFinancialOperation)
	}
	if debit == credit {
		return uuid.Nil, errors.New("distinct accounting accounts required")
	}
	if err := checkReceiptDateTx(ctx, tx, tenantID, date, payment); err != nil {
		return uuid.Nil, err
	}
	d, err := time.Parse("2006-01-02", date)
	if err != nil {
		return uuid.Nil, err
	}
	amt, err := decimal.NewFromString(amount)
	if err != nil || !amt.IsPositive() || !amt.Round(2).Equal(amt) {
		return uuid.Nil, errors.New("invalid bill amount")
	}
	e := &models.JournalEntry{TenantID: tenantID, CreatedBy: actorID, BookID: book, Date: d, Reference: ref, Description: desc, State: models.JournalStateDraft, LineItems: []models.JournalLineItem{{AccountID: debit, Amount: amt, DebitCredit: models.DebitCreditDebit}, {AccountID: credit, Amount: amt, DebitCredit: models.DebitCreditCredit}}}
	if err := createJournalWithAuditTx(ctx, tx, e, billAudit(ctx, tenantID, actorID)); err != nil {
		return uuid.Nil, err
	}
	return e.ID, nil
}
func finishBillJournalTx(ctx context.Context, tx pgx.Tx, tenantID, id, actorID uuid.UUID) error {
	a := billAudit(ctx, tenantID, actorID)
	a.Action = "POST"
	a.EventType = "JOURNAL.POST"
	a.ResourceID = id.String()
	posted := false
	err := directPostDraftTx(ctx, tx, tenantID, id, actorID, a, &posted)
	if err != nil && !errors.Is(err, ErrJournalApprovalRequired) {
		return err
	}
	if posted {
		return nil
	}
	a.Action = "SUBMIT"
	a.EventType = "JOURNAL.SUBMIT"
	return submitJournalApprovalTx(ctx, tx, tenantID, id, actorID, &models.ApprovalRequest{}, a)
}
func (r *WorkspaceRepository) CreateBill(ctx context.Context, tenantID, actorID uuid.UUID, in models.CreateBillInput) (*models.WorkspaceBill, error) {
	var b models.WorkspaceBill
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT name FROM suppliers WHERE tenant_id=$1 AND id=$2 AND is_active`, tenantID, in.SupplierID).Scan(&b.SupplierName); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `INSERT INTO bills(tenant_id,supplier_id,bill_number,bill_date,due_date,description,status,total_amount,paid_amount,created_by) VALUES($1,$2,$3,$4::date,$5::date,$6,'open',$7,0,$8) RETURNING id`, tenantID, in.SupplierID, in.BillNumber, in.BillDate, in.DueDate, in.Description, in.TotalAmount, actorID).Scan(&b.ID); err != nil {
			return err
		}
		id, err := billJournalTx(ctx, tx, tenantID, actorID, in.BillDate, "BILL-"+b.ID.String(), "Supplier bill "+in.BillNumber, in.TotalAmount, false)
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `UPDATE bills SET accrual_journal_entry_id=$3 WHERE tenant_id=$1 AND id=$2`, tenantID, b.ID, id); err != nil {
			return err
		}
		b.BillNumber = in.BillNumber
		b.BillDate = in.BillDate
		b.DueDate = in.DueDate
		b.Description = in.Description
		b.TotalAmount = in.TotalAmount
		b.Outstanding = in.TotalAmount
		b.PaidAmount = "0.00"
		b.Status = "open"
		return finishBillJournalTx(ctx, tx, tenantID, id, actorID)
	})
	if err != nil {
		return nil, err
	}
	return &b, nil
}
func (r *WorkspaceRepository) RecordBillPayment(ctx context.Context, tenantID, billID, actorID uuid.UUID, amount string, requestIDs ...uuid.UUID) (*models.WorkspaceBill, error) {
	var b models.WorkspaceBill
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if actorID == uuid.Nil {
			return errors.New("payment actor is required")
		}
		var accrualPosted bool
		if err := tx.QueryRow(ctx, `SELECT b.id,b.bill_number,s.name,to_char(b.bill_date,'YYYY-MM-DD'),to_char(b.due_date,'YYYY-MM-DD'),b.description,b.status,b.total_amount::text,b.paid_amount::text,(b.total_amount-b.paid_amount)::text,EXISTS(SELECT 1 FROM journal_entries j WHERE j.tenant_id=b.tenant_id AND j.id=b.accrual_journal_entry_id AND j.state='posted') FROM bills b JOIN suppliers s ON s.id=b.supplier_id AND s.tenant_id=b.tenant_id WHERE b.tenant_id=$1 AND b.id=$2 FOR UPDATE OF b`, tenantID, billID).Scan(&b.ID, &b.BillNumber, &b.SupplierName, &b.BillDate, &b.DueDate, &b.Description, &b.Status, &b.TotalAmount, &b.PaidAmount, &b.Outstanding, &accrualPosted); err != nil {
			return err
		}
		requestID := uuid.New()
		if len(requestIDs) > 0 && requestIDs[0] != uuid.Nil {
			requestID = requestIDs[0]
		}
		var priorBill uuid.UUID
		var priorAmount string
		lookupErr := tx.QueryRow(ctx, `SELECT bill_id,amount::text FROM bill_payment_requests WHERE tenant_id=$1 AND id=$2`, tenantID, requestID).Scan(&priorBill, &priorAmount)
		if lookupErr == nil {
			if priorBill != billID || !decimal.RequireFromString(priorAmount).Equal(decimal.RequireFromString(amount)) {
				return ErrConflict
			}
			return nil
		}
		if !errors.Is(lookupErr, pgx.ErrNoRows) {
			return lookupErr
		}
		if !accrualPosted {
			return fmt.Errorf("%w: approve and post the bill accrual before recording payment", ErrFinancialOperation)
		}
		var available decimal.Decimal
		if err := tx.QueryRow(ctx, `SELECT total_amount-paid_amount-COALESCE((SELECT SUM(amount) FROM bill_payment_requests WHERE tenant_id=$1 AND bill_id=$2 AND status='pending'),0) FROM bills WHERE tenant_id=$1 AND id=$2`, tenantID, billID).Scan(&available); err != nil {
			return err
		}
		amt, err := decimal.NewFromString(amount)
		if err != nil || !amt.IsPositive() || !amt.Round(2).Equal(amt) || amt.GreaterThan(available) {
			return fmt.Errorf("%w: payment exceeds the available bill balance", ErrFinancialOperation)
		}
		date := models.ColomboBusinessDate(time.Now())
		id, err := billJournalTx(ctx, tx, tenantID, actorID, date, "BPAY-"+uuid.NewString(), "Bill payment "+b.BillNumber, amount, true)
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `INSERT INTO bill_payment_requests(tenant_id,bill_id,journal_entry_id,amount,created_by,id) VALUES($1,$2,$3,$4,$5,$6)`, tenantID, billID, id, amt, actorID, requestID); err != nil {
			return err
		}
		if err = finishBillJournalTx(ctx, tx, tenantID, id, actorID); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT status,paid_amount::text,(total_amount-paid_amount)::text FROM bills WHERE tenant_id=$1 AND id=$2`, tenantID, billID).Scan(&b.Status, &b.PaidAmount, &b.Outstanding)
	})
	if err != nil {
		return nil, err
	}
	return &b, nil
}

func billPaymentSettlementTx(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID, to models.JournalState) error {
	if to == models.JournalStateCancelled {
		_, err := tx.Exec(ctx, `UPDATE bill_payment_requests SET status='cancelled' WHERE tenant_id=$1 AND journal_entry_id=$2 AND status='pending'`, tenantID, id)
		return err
	}
	if to != models.JournalStatePosted {
		return nil
	}
	var billID, original uuid.UUID
	var amount decimal.Decimal
	var status string
	err := tx.QueryRow(ctx, `SELECT b.id,p.journal_entry_id,p.amount,p.status FROM bills b JOIN bill_payment_requests p ON p.tenant_id=b.tenant_id AND p.bill_id=b.id JOIN journal_entries j ON j.tenant_id=p.tenant_id AND (j.id=p.journal_entry_id OR j.reversal_of=p.journal_entry_id) WHERE j.tenant_id=$1 AND j.id=$2 FOR UPDATE OF b,p`, tenantID, id).Scan(&billID, &original, &amount, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if original == id {
		if status != "pending" {
			return nil
		}
		tag, err := tx.Exec(ctx, `UPDATE bills SET paid_amount=paid_amount+$3,status=CASE WHEN paid_amount+$3=total_amount THEN 'paid' ELSE 'partial' END,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND paid_amount+$3<=total_amount`, tenantID, billID, amount)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return errors.New("bill payment exceeds balance")
		}
		_, err = tx.Exec(ctx, `UPDATE bill_payment_requests SET status='applied' WHERE tenant_id=$1 AND journal_entry_id=$2`, tenantID, id)
		return err
	}
	if status == "reversed" {
		return nil
	}
	if status != "applied" {
		return errors.New("payment not applied")
	}
	tag, err := tx.Exec(ctx, `UPDATE bills SET paid_amount=paid_amount-$3,status=CASE WHEN paid_amount=$3 THEN 'open' ELSE 'partial' END,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND paid_amount>=$3`, tenantID, billID, amount)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errors.New("reversal exceeds paid balance")
	}
	_, err = tx.Exec(ctx, `UPDATE bill_payment_requests SET status='reversed',reversal_journal_entry_id=$3 WHERE tenant_id=$1 AND journal_entry_id=$2`, tenantID, original, id)
	return err
}
