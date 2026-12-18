package repository_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestBankBookTenantsReceiveActiveBankAssetAccount(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	for _, tenantType := range []string{"branch", "business"} {
		t.Run(tenantType, func(t *testing.T) {
			tenantID := uuid.New()
			if _, err := db.Pool.Exec(ctx,
				`INSERT INTO tenants (id, type, name) VALUES ($1, $2, $3)`,
				tenantID, tenantType, "Bank account provisioning test"); err != nil {
				t.Fatalf("create %s tenant: %v", tenantType, err)
			}

			if tenantType == "business" {
				if _, err := db.Pool.Exec(ctx,
					`INSERT INTO accounting_books (tenant_id, book_type, name) VALUES ($1, 'bank', 'Bank Book')`,
					tenantID); err != nil {
					t.Fatalf("create Bank Book: %v", err)
				}
			}

			var hasActiveBankAsset bool
			if err := db.Pool.QueryRow(ctx, `
				SELECT EXISTS (
					SELECT 1
					FROM accounts a
					JOIN chart_of_accounts c ON c.tenant_id = a.tenant_id AND c.id = a.chart_account_id
					JOIN accounting_books b ON b.tenant_id = a.tenant_id AND b.book_type = 'bank' AND b.is_active
					WHERE a.tenant_id = $1 AND a.is_active AND c.is_active AND c.type = 'asset'
					  AND LOWER(a.name) LIKE '%bank%'
				)`, tenantID).Scan(&hasActiveBankAsset); err != nil {
				t.Fatalf("check provisioned bank asset: %v", err)
			}
			if !hasActiveBankAsset {
				t.Fatal("tenant with an active Bank Book has no active bank asset account")
			}
		})
	}
}
