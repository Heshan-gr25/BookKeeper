package repository

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func (r *WorkspaceRepository) FinancialOverview(ctx context.Context, tenantID uuid.UUID) (*models.FinancialOverview, error) {
	out := &models.FinancialOverview{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT count(*)::int,COALESCE(SUM(total_amount-paid_amount),0)::text,COALESCE(SUM(total_amount),0)::text,COALESCE(SUM(paid_amount),0)::text FROM invoices WHERE tenant_id=$1 AND status NOT IN ('draft','cancelled')`, tenantID).Scan(&out.InvoiceCount, &out.Outstanding, &out.TotalBilled, &out.TotalPaid)
	})
	return out, err
}
