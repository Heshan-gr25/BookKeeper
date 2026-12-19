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

func createChequeClearanceTx(ctx context.Context, tx pgx.Tx, tenant, actor uuid.UUID, ch *models.Cheque, date string, feature ...bool) (*uuid.UUID, error) {
	if err := checkReceiptDateTx(ctx, tx, tenant, date, false); err != nil {
		return nil, err
	}
	var book, ar, bank uuid.UUID
	if ch.BankAccountID == nil {
		return nil, chequeError("cheque has no deposit bank account")
	}
	bank = *ch.BankAccountID
	if err := tx.QueryRow(ctx, `SELECT a.id FROM accounts a JOIN chart_of_accounts c ON c.tenant_id=a.tenant_id AND c.id=a.chart_account_id WHERE a.tenant_id=$1 AND a.id=$2 AND a.book_purpose='bank' AND a.is_active AND c.is_active AND c.type='asset'`, tenant, bank).Scan(&bank); err != nil {
		return nil, chequeError("deposit bank account is missing or inactive")
	}
	if err := tx.QueryRow(ctx, `SELECT id FROM accounting_books WHERE tenant_id=$1 AND book_type='bank' AND is_active`, tenant).Scan(&book); err != nil {
		return nil, chequeError("active Bank Book is required")
	}
	if err := tx.QueryRow(ctx, `SELECT a.id FROM customer_branches cb JOIN accounts a ON a.tenant_id=cb.tenant_id AND a.id=COALESCE(cb.receivable_account_id,(SELECT id FROM accounts WHERE tenant_id=$1 AND account_code='1200' AND is_active)) JOIN chart_of_accounts c ON c.tenant_id=a.tenant_id AND c.id=a.chart_account_id WHERE cb.tenant_id=$1 AND cb.customer_id=$2 AND a.is_active AND c.is_active AND c.type='asset'`, tenant, ch.CustomerID).Scan(&ar); err != nil || ar == bank {
		return nil, chequeError("active customer receivable account is required")
	}
	var total, paid decimal.Decimal
	var state string
	if err := tx.QueryRow(ctx, `SELECT total_amount,paid_amount,status FROM invoices WHERE tenant_id=$1 AND id=$2`, tenant, ch.InvoiceID).Scan(&total, &paid, &state); err != nil {
		return nil, err
	}
	amount, err := decimal.NewFromString(ch.Amount)
	if err != nil {
		return nil, err
	}
	if state != "sent" && state != "partial" && state != "overdue" {
		return nil, ErrInvoiceNotOpen
	}
	if amount.GreaterThan(total.Sub(paid)) {
		return nil, ErrPaymentExceedsBalance
	}
	d, err := time.Parse("2006-01-02", date)
	if err != nil {
		return nil, err
	}
	pID := uuid.New()
	entry := &models.JournalEntry{TenantID: tenant, CreatedBy: actor, BookID: book, Date: d, Reference: "CHQCLR-" + pID.String(), Description: fmt.Sprintf("Cheque %s clearance for invoice %s", ch.ChequeNumber, ch.InvoiceNumber), LineItems: []models.JournalLineItem{{AccountID: bank, Amount: amount, DebitCredit: models.DebitCreditDebit}, {AccountID: ar, Amount: amount, DebitCredit: models.DebitCreditCredit}}}
	if err := createJournalWithAuditTx(ctx, tx, entry, billAudit(ctx, tenant, actor)); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO invoice_payment_requests(id,tenant_id,invoice_id,journal_entry_id,payment_date,amount,payment_method,reference,notes,created_by,status) VALUES($1,$2,$3,$4,$5::date,$6,'cheque',$7,$8,$9,'pending')`, pID, tenant, ch.InvoiceID, entry.ID, date, amount, ch.ChequeNumber, ch.Notes, actor); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE cheques SET status='clearing',payment_request_id=$3,receivable_account_id=$4,updated_at=now() WHERE tenant_id=$1 AND id=$2`, tenant, ch.ID, pID, ar); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO transactions(tenant_id,journal_entry_id,transaction_date,batch_number,reference,description) VALUES($1,$2,$3::date,$4,$4,$5)`, tenant, entry.ID, date, entry.Reference, entry.Description); err != nil {
		return nil, err
	}
	return &entry.ID, finishChequeJournalTx(ctx, tx, tenant, entry.ID, actor, feature...)
}
func reverseChequeClearanceTx(ctx context.Context, tx pgx.Tx, tenant, actor uuid.UUID, ch *models.Cheque, date, reason string, feature ...bool) (*uuid.UUID, error) {
	if ch.JournalEntryID == nil {
		return nil, chequeError("cleared cheque journal is missing")
	}
	if err := checkReceiptDateTx(ctx, tx, tenant, date, false); err != nil {
		return nil, err
	}
	var book uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT book_id FROM journal_entries WHERE tenant_id=$1 AND id=$2 AND state='posted'`, tenant, *ch.JournalEntryID).Scan(&book); err != nil {
		return nil, err
	}
	rows, err := tx.Query(ctx, `SELECT account_id,amount,debit_credit FROM journal_line_items WHERE tenant_id=$1 AND journal_entry_id=$2 ORDER BY sort_order`, tenant, *ch.JournalEntryID)
	if err != nil {
		return nil, err
	}
	lines := []models.JournalLineItem{}
	for rows.Next() {
		var l models.JournalLineItem
		if err := rows.Scan(&l.AccountID, &l.Amount, &l.DebitCredit); err != nil {
			rows.Close()
			return nil, err
		}
		if l.DebitCredit == models.DebitCreditDebit {
			l.DebitCredit = models.DebitCreditCredit
		} else {
			l.DebitCredit = models.DebitCreditDebit
		}
		lines = append(lines, l)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	d, err := time.Parse("2006-01-02", date)
	if err != nil {
		return nil, err
	}
	entry := &models.JournalEntry{TenantID: tenant, CreatedBy: actor, BookID: book, Date: d, Reference: "CHQREV-" + uuid.New().String(), Description: "Dishonoured cheque " + ch.ChequeNumber + ": " + reason, ReversalOf: ch.JournalEntryID, LineItems: lines}
	if err := createJournalWithAuditTx(ctx, tx, entry, billAudit(ctx, tenant, actor)); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE cheques SET status='reversal_pending',reversal_journal_id=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2`, tenant, ch.ID, entry.ID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO transactions(tenant_id,journal_entry_id,transaction_date,batch_number,reference,description) VALUES($1,$2,$3::date,$4,$4,$5)`, tenant, entry.ID, date, entry.Reference, entry.Description); err != nil {
		return nil, err
	}
	return &entry.ID, finishChequeJournalTx(ctx, tx, tenant, entry.ID, actor, feature...)
}

// Journal and subsidiary states change in the same posting/cancellation transaction.
func settleChequeJournalTx(ctx context.Context, tx pgx.Tx, tenant, id uuid.UUID, to models.JournalState) error {
	if to != models.JournalStatePosted && to != models.JournalStateCancelled {
		return nil
	}
	// Match the invoice -> cheque lock order used by receipt and action creation.
	if _, err := tx.Exec(ctx, `SELECT i.id FROM invoices i JOIN cheques ch ON ch.tenant_id=i.tenant_id AND ch.invoice_id=i.id LEFT JOIN invoice_payment_requests p ON p.tenant_id=ch.tenant_id AND p.id=ch.payment_request_id JOIN journal_entries j ON j.tenant_id=ch.tenant_id AND j.id=$2 WHERE ch.tenant_id=$1 AND (p.journal_entry_id=j.id OR p.journal_entry_id=j.reversal_of OR ch.reversal_journal_id=j.id) ORDER BY i.id FOR UPDATE OF i`, tenant, id); err != nil {
		return err
	}
	if to == models.JournalStatePosted {
		var invalid bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM cheques ch JOIN invoice_payment_requests p ON p.tenant_id=ch.tenant_id AND p.id=ch.payment_request_id WHERE ch.tenant_id=$1 AND p.journal_entry_id=$2 AND ch.status='clearing' AND (ch.receivable_account_id IS NULL OR NOT (SELECT count(*)=2 AND COALESCE(SUM(l.amount) FILTER(WHERE l.account_id=ch.bank_account_id AND l.debit_credit='debit'),0)=ch.amount AND COALESCE(SUM(l.amount) FILTER(WHERE l.account_id=ch.receivable_account_id AND l.debit_credit='credit'),0)=ch.amount FROM journal_line_items l WHERE l.tenant_id=ch.tenant_id AND l.journal_entry_id=p.journal_entry_id)))`, tenant, id).Scan(&invalid); err != nil {
			return err
		}
		var invalidDate bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM cheques ch JOIN invoice_payment_requests p ON p.tenant_id=ch.tenant_id AND p.id=ch.payment_request_id JOIN journal_entries j ON j.tenant_id=ch.tenant_id AND j.id=$2 WHERE ch.tenant_id=$1 AND ((p.journal_entry_id=j.id AND (j.entry_date<>p.payment_date OR j.entry_date<ch.deposited_date OR j.entry_date<ch.cheque_date OR j.entry_date>$3::date)) OR ((j.reversal_of=p.journal_entry_id OR ch.reversal_journal_id=j.id) AND (j.entry_date<ch.cleared_date OR j.entry_date>$3::date))))`, tenant, id, models.ColomboBusinessDate(time.Now())).Scan(&invalidDate); err != nil {
			return err
		}
		if invalidDate {
			return chequeError("cheque journal date must match clearance and deposit chronology and cannot be future dated")
		}
		if invalid {
			return chequeError("clearance journal must retain the cheque's exact Bank/Receivables allocation")
		}
	}
	queries := []string{}
	if to == models.JournalStatePosted {
		queries = append(queries, `UPDATE cheques ch SET status='cleared',cleared_date=j.entry_date,updated_at=now() FROM invoice_payment_requests p,journal_entries j WHERE ch.tenant_id=$1 AND p.tenant_id=ch.tenant_id AND p.id=ch.payment_request_id AND j.tenant_id=ch.tenant_id AND j.id=p.journal_entry_id AND j.id=$2 AND ch.status='clearing' RETURNING ch.id`)
		queries = append(queries, `UPDATE cheques ch SET status='dishonoured',updated_at=now() FROM invoice_payment_requests p,journal_entries j WHERE ch.tenant_id=$1 AND p.tenant_id=ch.tenant_id AND p.id=ch.payment_request_id AND j.tenant_id=ch.tenant_id AND j.id=$2 AND (j.reversal_of=p.journal_entry_id OR ch.reversal_journal_id=j.id) AND ch.status IN ('cleared','reversal_pending') RETURNING ch.id`)
	} else {
		queries = append(queries, `UPDATE cheques ch SET status='deposited',payment_request_id=NULL,updated_at=now() FROM invoice_payment_requests p WHERE ch.tenant_id=$1 AND p.tenant_id=ch.tenant_id AND p.id=ch.payment_request_id AND p.journal_entry_id=$2 AND ch.status='clearing' RETURNING ch.id`)
		queries = append(queries, `UPDATE cheques SET status='cleared',reversal_journal_id=NULL,updated_at=now() WHERE tenant_id=$1 AND reversal_journal_id=$2 AND status='reversal_pending' RETURNING id`)
	}
	ids := []uuid.UUID{}
	for _, query := range queries {
		rows, err := tx.Query(ctx, query, tenant, id)
		if err != nil {
			return err
		}
		for rows.Next() {
			var ch uuid.UUID
			if err := rows.Scan(&ch); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, ch)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
	}
	for _, ch := range ids {
		if _, err := tx.Exec(ctx, `INSERT INTO cheque_events(tenant_id,cheque_id,action,event_date,actor_id,journal_entry_id) SELECT $1,$2,$3,entry_date,COALESCE(posted_by,created_by),id FROM journal_entries WHERE tenant_id=$1 AND id=$4`, tenant, ch, "journal_"+string(to), id); err != nil {
			return err
		}
	}
	return nil
}

var ErrChequeApprovalPlanConflict = fmt.Errorf("%w: cheque approval is required, but your subscription does not include the approval workflow. Receipt and deposit remain available. Ask an administrator to resolve the subscription/governance conflict before clearance or reversal", ErrFinancialOperation)

// Clearance and dishonour are confirmed by the bank and recorded by someone with bank
// reconciliation or journal rights, so they post at once below the amount threshold.
func finishChequeJournalTx(ctx context.Context, tx pgx.Tx, tenant, id, actor uuid.UUID, feature ...bool) error {
	approvalAvailable := len(feature) == 0 || feature[0]
	posted, err := postBackedJournalTx(ctx, tx, tenant, id, actor, postRules{skipBranchApproval: true, skipChequeRule: true})
	if err != nil || posted {
		return err
	}
	if !approvalAvailable {
		return ErrChequeApprovalPlanConflict
	}
	return submitBackedJournalTx(ctx, tx, tenant, id, actor)
}

// postBackedJournalTx posts a document-backed draft when the rules allow; it reports false when approval is needed.
func postBackedJournalTx(ctx context.Context, tx pgx.Tx, tenant, id, actor uuid.UUID, rules postRules) (bool, error) {
	audit := billAudit(ctx, tenant, actor)
	audit.Action = "POST"
	audit.EventType = "JOURNAL.POST"
	audit.ResourceID = id.String()
	posted := false
	err := directPostDraftRulesTx(ctx, tx, tenant, id, actor, audit, &posted, rules)
	if err != nil && !errors.Is(err, ErrJournalApprovalRequired) {
		return false, err
	}
	return posted, nil
}

func submitBackedJournalTx(ctx context.Context, tx pgx.Tx, tenant, id, actor uuid.UUID) error {
	audit := billAudit(ctx, tenant, actor)
	audit.Action = "SUBMIT"
	audit.EventType = "JOURNAL.SUBMIT"
	audit.ResourceID = id.String()
	return submitJournalApprovalTx(ctx, tx, tenant, id, actor, &models.ApprovalRequest{}, audit)
}
