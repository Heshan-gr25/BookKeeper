package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

const chequeColumns = `ch.id,ch.invoice_id,ch.customer_id,i.invoice_number,COALESCE(c.name,''),ch.cheque_number,ch.bank_name,ch.amount::text,to_char(ch.received_date,'YYYY-MM-DD'),to_char(ch.cheque_date,'YYYY-MM-DD'),COALESCE(to_char(ch.deposited_date,'YYYY-MM-DD'),''),COALESCE(to_char(ch.cleared_date,'YYYY-MM-DD'),''),ch.bank_account_id,ch.payment_request_id,p.journal_entry_id,ch.reversal_journal_id,ch.status,ch.notes`
const chequeJoins = ` FROM cheques ch JOIN invoices i ON i.tenant_id=ch.tenant_id AND i.id=ch.invoice_id LEFT JOIN customer_branches cb ON cb.tenant_id=ch.tenant_id AND cb.customer_id=ch.customer_id LEFT JOIN customers c ON c.id=ch.customer_id AND c.firm_tenant_id=cb.firm_tenant_id LEFT JOIN invoice_payment_requests p ON p.tenant_id=ch.tenant_id AND p.id=ch.payment_request_id`

func scanCheque(row pgx.Row) (*models.Cheque, error) {
	var ch models.Cheque
	err := row.Scan(&ch.ID, &ch.InvoiceID, &ch.CustomerID, &ch.InvoiceNumber, &ch.CustomerName, &ch.ChequeNumber, &ch.BankName, &ch.Amount, &ch.ReceivedDate, &ch.ChequeDate, &ch.DepositedDate, &ch.ClearedDate, &ch.BankAccountID, &ch.PaymentRequestID, &ch.JournalEntryID, &ch.ReversalJournalID, &ch.Status, &ch.Notes)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return &ch, err
}
func chequeTx(ctx context.Context, tx pgx.Tx, tenant, id uuid.UUID, lock bool) (*models.Cheque, error) {
	suffix := ""
	if lock {
		suffix = " FOR UPDATE OF ch"
	}
	return scanCheque(tx.QueryRow(ctx, `SELECT `+chequeColumns+chequeJoins+` WHERE ch.tenant_id=$1 AND ch.id=$2`+suffix, tenant, id))
}
func reservedInvoiceAmountTx(ctx context.Context, tx pgx.Tx, tenant, invoice uuid.UUID) (decimal.Decimal, error) {
	var amount decimal.Decimal
	err := tx.QueryRow(ctx, `SELECT COALESCE(SUM(amount),0) FROM (SELECT amount FROM invoice_payment_requests WHERE tenant_id=$1 AND invoice_id=$2 AND status='pending' UNION ALL SELECT amount FROM cheques WHERE tenant_id=$1 AND invoice_id=$2 AND status IN ('received','deposited')) reserved`, tenant, invoice).Scan(&amount)
	return amount, err
}
func chequeError(message string) error { return fmt.Errorf("%w: %s", ErrFinancialOperation, message) }
func chequeAudit(ctx context.Context, tx pgx.Tx, tenant, actor, id uuid.UUID, action string) error {
	return appendAuditTx(ctx, tx, &models.AuditLog{TenantID: tenant, ActorID: &actor, EventType: "CHEQUE." + action, ResourceType: "cheque", ResourceID: id.String(), Action: action, Status: "success"})
}
func (r *WorkspaceRepository) ListCheques(ctx context.Context, tenant uuid.UUID, params models.PageParams) (*models.ChequeList, error) {
	out := &models.ChequeList{Cheques: []models.Cheque{}}
	err := r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		base, args := "ch.tenant_id=$1", []any{tenant}
		if params.InvoiceID != "" {
			args = append(args, params.InvoiceID)
			base += fmt.Sprintf(" AND ch.invoice_id::text=$%d", len(args))
		}
		if params.CustomerID != "" {
			args = append(args, params.CustomerID)
			base += fmt.Sprintf(" AND ch.customer_id::text=$%d", len(args))
		}
		filter, args := buildListFilter(base, args, []string{"ch.cheque_number", "ch.bank_name", "i.invoice_number", "c.name"}, "ch.status", "", params)
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*),COALESCE(SUM(ch.amount) FILTER(WHERE ch.status IN ('received','deposited','clearing')),0)::text`+chequeJoins+filter, args...).Scan(&count, &out.PendingAmount); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+chequeColumns+chequeJoins+filter+` ORDER BY ch.received_date DESC,ch.created_at DESC,ch.id`+paginateClause(len(args)), paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			ch, err := scanCheque(rows)
			if err != nil {
				return err
			}
			out.Cheques = append(out.Cheques, *ch)
		}
		out.Pagination = params.Meta(count)
		return rows.Err()
	})
	return out, err
}
func (r *WorkspaceRepository) ReceiveCheque(ctx context.Context, tenant, actor uuid.UUID, in models.ReceiveChequeInput) (*models.Cheque, error) {
	var out *models.Cheque
	payload, err := json.Marshal(struct {
		Input models.ReceiveChequeInput
		Actor uuid.UUID
	}{in, actor})
	if err != nil {
		return nil, err
	}
	amount, err := decimal.NewFromString(in.Amount)
	if err != nil || !amount.IsPositive() || !amount.Round(2).Equal(amount) || in.RequestID == uuid.Nil || in.InvoiceID == uuid.Nil || tenant == uuid.Nil || actor == uuid.Nil || !chequeDateValid(in.ReceivedDate, false) || !chequeDateValid(in.ChequeDate, true) {
		return nil, models.ErrInvalidInvoice
	}
	err = r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		var total, paid decimal.Decimal
		var state string
		var customer uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT total_amount,paid_amount,status,customer_id FROM invoices WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, tenant, in.InvoiceID).Scan(&total, &paid, &state, &customer); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		var same bool
		err := tx.QueryRow(ctx, `SELECT receipt_payload=$3::jsonb FROM cheques WHERE tenant_id=$1 AND id=$2`, tenant, in.RequestID, payload).Scan(&same)
		if err == nil {
			if !same {
				return chequeError("request ID already used for another cheque")
			}
			out, err = chequeTx(ctx, tx, tenant, in.RequestID, false)
			return err
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if state != "sent" && state != "partial" && state != "overdue" {
			return ErrInvoiceNotOpen
		}
		reserved, err := reservedInvoiceAmountTx(ctx, tx, tenant, in.InvoiceID)
		if err != nil {
			return err
		}
		if amount.GreaterThan(total.Sub(paid).Sub(reserved)) {
			return ErrPaymentExceedsBalance
		}
		if _, err := tx.Exec(ctx, `INSERT INTO cheques(id,tenant_id,invoice_id,customer_id,cheque_number,bank_name,amount,received_date,cheque_date,notes,receipt_payload,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8::date,$9::date,$10,$11,$12)`, in.RequestID, tenant, in.InvoiceID, customer, in.ChequeNumber, in.BankName, amount, in.ReceivedDate, in.ChequeDate, in.Notes, payload, actor); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO cheque_events(tenant_id,cheque_id,request_id,action,event_date,actor_id,payload) VALUES($1,$2,$2,'received',$3::date,$4,$5)`, tenant, in.RequestID, in.ReceivedDate, actor, payload); err != nil {
			return err
		}
		if err := chequeAudit(ctx, tx, tenant, actor, in.RequestID, "CREATE"); err != nil {
			return err
		}
		out, err = chequeTx(ctx, tx, tenant, in.RequestID, false)
		return err
	})
	return out, mapPGError(err)
}
func (r *WorkspaceRepository) ActOnCheque(ctx context.Context, tenant, actor, id uuid.UUID, action string, in models.ChequeActionInput) (*models.Cheque, error) {
	if in.RequestID == uuid.Nil || tenant == uuid.Nil || actor == uuid.Nil || !chequeDateValid(in.Date, false) {
		return nil, chequeError("valid request identity and event date are required")
	}
	var out *models.Cheque
	payload, err := json.Marshal(struct {
		ID     uuid.UUID
		Action string
		Input  models.ChequeActionInput
		Actor  uuid.UUID
	}{id, action, in, actor})
	if err != nil {
		return nil, err
	}
	err = r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		var invoice uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT invoice_id FROM cheques WHERE tenant_id=$1 AND id=$2`, tenant, id).Scan(&invoice); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT id FROM invoices WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, tenant, invoice); err != nil {
			return err
		}
		ch, err := chequeTx(ctx, tx, tenant, id, true)
		if err != nil {
			return err
		}
		var same bool
		err = tx.QueryRow(ctx, `SELECT payload=$3::jsonb FROM cheque_events WHERE tenant_id=$1 AND request_id=$2`, tenant, in.RequestID, payload).Scan(&same)
		if err == nil {
			if !same {
				return chequeError("request ID already used for another action")
			}
			out = ch
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var lastDate string
		if err := tx.QueryRow(ctx, `SELECT COALESCE(to_char(MAX(event_date),'YYYY-MM-DD'),$3) FROM cheque_events WHERE tenant_id=$1 AND cheque_id=$2`, tenant, id, ch.ReceivedDate).Scan(&lastDate); err != nil {
			return err
		}
		if in.Date < lastDate {
			return chequeError("event date cannot precede the cheque's latest recorded event")
		}
		if in.Date < ch.ReceivedDate {
			return chequeError("action date cannot precede cheque receipt")
		}
		var journal *uuid.UUID
		switch action {
		case "deposit":
			if ch.Status != "received" {
				return chequeError("only received cheques can be deposited")
			}
			if in.Date < ch.ChequeDate {
				return chequeError("post-dated cheques cannot be deposited before their cheque date")
			}
			var valid bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM accounts a JOIN chart_of_accounts c ON c.tenant_id=a.tenant_id AND c.id=a.chart_account_id WHERE a.tenant_id=$1 AND a.id=$2 AND a.book_purpose='bank' AND a.is_active AND c.is_active AND c.type='asset')`, tenant, in.BankAccountID).Scan(&valid); err != nil {
				return err
			}
			if !valid {
				return chequeError("select an active bank asset account")
			}
			_, err = tx.Exec(ctx, `UPDATE cheques SET status='deposited',deposited_date=$3::date,bank_account_id=$4,updated_at=now() WHERE tenant_id=$1 AND id=$2`, tenant, id, in.Date, in.BankAccountID)
		case "clear":
			if ch.Status != "deposited" || in.Date < ch.DepositedDate {
				return chequeError("only deposited cheques can clear, on or after deposit")
			}
			journal, err = createChequeClearanceTx(ctx, tx, tenant, actor, ch, in.Date)
		case "represent":
			if ch.Status != "dishonoured" {
				return chequeError("only dishonoured cheques can be re-presented")
			}
			var total, paid decimal.Decimal
			var state string
			if err := tx.QueryRow(ctx, `SELECT total_amount,paid_amount,status FROM invoices WHERE tenant_id=$1 AND id=$2`, tenant, ch.InvoiceID).Scan(&total, &paid, &state); err != nil {
				return err
			}
			if state != "sent" && state != "partial" && state != "overdue" {
				return ErrInvoiceNotOpen
			}
			reserved, reserveErr := reservedInvoiceAmountTx(ctx, tx, tenant, ch.InvoiceID)
			if reserveErr != nil {
				return reserveErr
			}
			if decimal.RequireFromString(ch.Amount).GreaterThan(total.Sub(paid).Sub(reserved)) {
				return ErrPaymentExceedsBalance
			}
			_, err = tx.Exec(ctx, `UPDATE cheques SET status='received',payment_request_id=NULL,reversal_journal_id=NULL,bank_account_id=NULL,receivable_account_id=NULL,deposited_date=NULL,cleared_date=NULL,updated_at=now() WHERE tenant_id=$1 AND id=$2`, tenant, id)
		case "cancel":
			if ch.Status != "received" {
				return chequeError("only undeposited cheques can be cancelled")
			}
			_, err = tx.Exec(ctx, `UPDATE cheques SET status='cancelled',updated_at=now() WHERE tenant_id=$1 AND id=$2`, tenant, id)
		case "dishonour":
			if ch.Status == "received" || ch.Status == "deposited" {
				if ch.DepositedDate != "" && in.Date < ch.DepositedDate {
					return chequeError("dishonour cannot precede deposit")
				}
				_, err = tx.Exec(ctx, `UPDATE cheques SET status='dishonoured',updated_at=now() WHERE tenant_id=$1 AND id=$2`, tenant, id)
			} else if ch.Status == "cleared" {
				if in.Date < ch.ClearedDate {
					return chequeError("dishonour cannot precede clearance")
				}
				journal, err = reverseChequeClearanceTx(ctx, tx, tenant, actor, ch, in.Date, in.Reason)
			} else {
				return chequeError("resolve any pending clearance/reversal journal before changing this cheque")
			}
		default:
			return chequeError("unsupported cheque action")
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO cheque_events(tenant_id,cheque_id,request_id,action,event_date,actor_id,payload,journal_entry_id) VALUES($1,$2,$3,$4,$5::date,$6,$7,$8)`, tenant, id, in.RequestID, action, in.Date, actor, payload, journal); err != nil {
			return err
		}
		if err := chequeAudit(ctx, tx, tenant, actor, id, "UPDATE"); err != nil {
			return err
		}
		out, err = chequeTx(ctx, tx, tenant, id, false)
		return err
	})
	return out, mapPGError(err)
}

func chequeDateValid(date string, allowFuture bool) bool {
	d, err := time.Parse("2006-01-02", date)
	return err == nil && d.Format("2006-01-02") == date && (allowFuture || date <= models.ColomboBusinessDate(time.Now()))
}

func (r *WorkspaceRepository) ListChequeEvents(ctx context.Context, tenant, id uuid.UUID, params models.PageParams) (*models.ChequeEventList, error) {
	out := &models.ChequeEventList{Events: []models.ChequeEvent{}}
	err := r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM cheques WHERE tenant_id=$1 AND id=$2)`, tenant, id).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return ErrNotFound
		}
		filter, args := buildListFilter("tenant_id=$1 AND cheque_id=$2", []any{tenant, id}, []string{"action", "COALESCE(payload->'Input'->>'reason','')"}, "action", "", params)
		var total int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM cheque_events`+filter, args...).Scan(&total); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id,action,to_char(event_date,'YYYY-MM-DD'),COALESCE(payload->'Input'->>'reason',''),actor_id,journal_entry_id FROM cheque_events`+filter+` ORDER BY created_at DESC,id`+paginateClause(len(args)), paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var e models.ChequeEvent
			if err := rows.Scan(&e.ID, &e.Action, &e.Date, &e.Reason, &e.ActorID, &e.JournalID); err != nil {
				return err
			}
			out.Events = append(out.Events, e)
		}
		out.Pagination = params.Meta(total)
		return rows.Err()
	})
	return out, err
}
