package repository

import (
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

func optionalCreditValue(value string) any {
	if value == "" {
		return nil
	}
	return value
}

// All invoice creation/issue paths lock this branch row, serializing credit exposure.
func checkCustomerCreditTx(ctx context.Context, tx pgx.Tx, tenantID, customerID, excludeInvoiceID uuid.UUID, total decimal.Decimal, credit bool) (string, error) {
	var name string
	var limit *decimal.Decimal
	if err := tx.QueryRow(ctx, `SELECT c.name, cb.credit_limit FROM customer_branches cb
 JOIN customers c ON c.id=cb.customer_id AND c.firm_tenant_id=cb.firm_tenant_id
 WHERE cb.tenant_id=$1 AND cb.customer_id=$2 AND cb.is_active AND c.archived_at IS NULL FOR UPDATE OF cb`, tenantID, customerID).Scan(&name, &limit); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", ErrNotFound
		}
		return "", err
	}
	if !credit || limit == nil {
		return name, nil
	}
	var enforce bool
	if err := tx.QueryRow(ctx, `WITH RECURSIVE chain AS (
 SELECT id,parent_id,0 AS depth FROM tenants WHERE id=$1
 UNION ALL SELECT t.id,t.parent_id,c.depth+1 FROM tenants t JOIN chain c ON t.id=c.parent_id
 ) SELECT COALESCE((SELECT gp.enforce_credit_limit FROM chain c JOIN governance_policies gp ON gp.tenant_id=c.id ORDER BY c.depth LIMIT 1),true)`, tenantID).Scan(&enforce); err != nil {
		return "", err
	}
	if !enforce {
		return name, nil
	}
	var outstanding decimal.Decimal
	if err := tx.QueryRow(ctx, `SELECT COALESCE(SUM(total_amount-paid_amount),0) FROM invoices
 WHERE tenant_id=$1 AND customer_id=$2 AND id<>$3 AND status IN ('draft','sent','partial')`, tenantID, customerID, excludeInvoiceID).Scan(&outstanding); err != nil {
		return "", err
	}
	available := limit.Sub(outstanding)
	if total.GreaterThan(available) {
		return "", &models.InvoiceCreditLimitError{CreditLimit: *limit, CurrentOutstanding: outstanding, ProposedTotal: total, AvailableCredit: available}
	}
	return name, nil
}
