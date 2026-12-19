package repository

import (
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/jackc/pgx/v5"
)

// Caller holds the invoice row lock. An identical client request ID is a replay,
// not a second collection; never reveal another actor/invoice's receipt details.
func receiptReplayTx(ctx context.Context, tx pgx.Tx, p *models.InvoicePaymentRequest) (bool, error) {
	var old models.InvoicePaymentRequest
	err := tx.QueryRow(ctx, `SELECT p.invoice_id,p.payment_date,p.amount,p.payment_method,p.reference,p.notes,p.created_by,p.journal_entry_id,p.created_at,j.state FROM invoice_payment_requests p JOIN journal_entries j ON j.id=p.journal_entry_id AND j.tenant_id=p.tenant_id WHERE p.tenant_id=$1 AND p.id=$2`, p.TenantID, p.ID).Scan(&old.InvoiceID, &old.PaymentDate, &old.Amount, &old.PaymentMethod, &old.Reference, &old.Notes, &old.CreatedBy, &old.JournalEntryID, &old.CreatedAt, &old.JournalState)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if old.InvoiceID != p.InvoiceID || old.CreatedBy != p.CreatedBy || !old.Amount.Equal(p.Amount) || old.PaymentDate.Format("2006-01-02") != p.PaymentDate.Format("2006-01-02") || old.PaymentMethod != p.PaymentMethod || old.Reference != p.Reference || old.Notes != p.Notes {
		return false, ErrConflict
	}
	rows, err := tx.Query(ctx, `SELECT method,amount,reference FROM invoice_payment_tenders WHERE tenant_id=$1 AND payment_request_id=$2 ORDER BY sort_order`, p.TenantID, p.ID)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	var stored []models.InvoicePaymentTender
	for rows.Next() {
		var tender models.InvoicePaymentTender
		if err := rows.Scan(&tender.Method, &tender.Amount, &tender.Reference); err != nil {
			return false, err
		}
		stored = append(stored, tender)
	}
	if err := rows.Err(); err != nil {
		return false, err
	}
	if !sameTenders(stored, p.Tenders) {
		return false, ErrConflict
	}
	p.Tenders = stored
	p.JournalEntryID, p.CreatedAt, p.JournalState = old.JournalEntryID, old.CreatedAt, old.JournalState
	return true, nil
}

// sameTenders reports whether two tender lists carry identical legs in the same order.
func sameTenders(a, b []models.InvoicePaymentTender) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].Method != b[i].Method || !a[i].Amount.Equal(b[i].Amount) || a[i].Reference != b[i].Reference {
			return false
		}
	}
	return true
}
