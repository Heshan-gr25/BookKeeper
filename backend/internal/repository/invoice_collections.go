package repository

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Applied requests already have an invoice_payments row; include it exactly once.
const collectionRowsSQL = `WITH receipt_rows AS (
 SELECT r.id,r.tenant_id,r.invoice_id,r.journal_entry_id,r.payment_date,r.amount,r.payment_method,r.reference,r.notes,
 CASE WHEN r.status='applied' THEN 'posted' ELSE r.status END AS status,j.state AS journal_state
 FROM invoice_payment_requests r JOIN journal_entries j ON j.id=r.journal_entry_id AND j.tenant_id=r.tenant_id
 WHERE r.tenant_id=$1 AND r.invoice_id=$2
 UNION ALL
 SELECT p.id,p.tenant_id,p.invoice_id,p.journal_entry_id,p.payment_date,p.amount,p.payment_method,p.reference,'' AS notes,'posted',j.state
 FROM invoice_payments p JOIN journal_entries j ON j.id=p.journal_entry_id AND j.tenant_id=p.tenant_id
 LEFT JOIN invoice_payment_requests r ON r.journal_entry_id=p.journal_entry_id AND r.tenant_id=p.tenant_id
 WHERE p.tenant_id=$1 AND p.invoice_id=$2 AND r.id IS NULL
 ) `

func (r *WorkspaceRepository) ListInvoiceCollections(ctx context.Context, tenantID, invoiceID uuid.UUID, params models.PageParams) ([]models.InvoiceCollection, models.PageMeta, error) {
	rowsOut := []models.InvoiceCollection{}
	total := 0
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM invoices WHERE tenant_id=$1 AND id=$2)`, tenantID, invoiceID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return ErrNotFound
		}
		filter, args := buildListFilter("q.tenant_id=$1 AND q.invoice_id=$2", []any{tenantID, invoiceID}, []string{"q.reference", "q.payment_method", "q.notes"}, "q.status", "", params)
		if err := tx.QueryRow(ctx, collectionRowsSQL+`SELECT COUNT(*) FROM receipt_rows q`+filter, args...).Scan(&total); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, collectionRowsSQL+`SELECT q.id::text,q.journal_entry_id::text,to_char(q.payment_date,'YYYY-MM-DD'),q.amount::text,q.payment_method,q.reference,q.notes,q.status,q.journal_state,COALESCE((SELECT jsonb_agg(jsonb_build_object('payment_method', t.method, 'amount', t.amount::text, 'reference', t.reference) ORDER BY t.sort_order) FROM invoice_payment_tenders t WHERE t.tenant_id=q.tenant_id AND t.payment_request_id=q.id), '[]'::jsonb) FROM receipt_rows q`+filter+` ORDER BY q.payment_date DESC,q.id DESC`+paginateClause(len(args)), paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item models.InvoiceCollection
			if err := rows.Scan(&item.ID, &item.JournalEntryID, &item.PaymentDate, &item.Amount, &item.PaymentMethod, &item.Reference, &item.Notes, &item.Status, &item.JournalState, &item.Tenders); err != nil {
				return err
			}
			rowsOut = append(rowsOut, item)
		}
		return rows.Err()
	})
	return rowsOut, params.Meta(total), err
}
