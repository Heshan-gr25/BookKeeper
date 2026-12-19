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
		return tx.QueryRow(ctx, `SELECT i.n,i.outstanding,i.billed,i.paid,c.pending FROM (SELECT count(*)::int n,COALESCE(SUM(total_amount-paid_amount),0)::text outstanding,COALESCE(SUM(total_amount),0)::text billed,COALESCE(SUM(paid_amount),0)::text paid FROM invoices WHERE tenant_id=$1 AND status NOT IN ('draft','cancelled')) i CROSS JOIN (SELECT COALESCE(SUM(amount),0)::text pending FROM cheques WHERE tenant_id=$1 AND status IN ('received','deposited','clearing')) c`, tenantID).Scan(&out.InvoiceCount, &out.Outstanding, &out.TotalBilled, &out.TotalPaid, &out.PendingCheques)
	})
	return out, err
}
