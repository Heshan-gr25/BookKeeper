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
	p.JournalEntryID, p.CreatedAt, p.JournalState = old.JournalEntryID, old.CreatedAt, old.JournalState
	return true, nil
}
