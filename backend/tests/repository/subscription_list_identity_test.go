package repository_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

func TestListAllFirmSubscriptionsUsesIdentityAccess(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect test database: %v", err)
	}
	t.Cleanup(db.Close)
	if err := db.RunMigrations(ctx); err != nil {
		t.Fatalf("run test database migrations: %v", err)
	}
	var roleBypassesRLS bool
	if err := db.Pool.QueryRow(ctx, `
		SELECT rolsuper OR rolbypassrls
		FROM pg_roles
		WHERE rolname = current_user
	`).Scan(&roleBypassesRLS); err != nil {
		t.Fatalf("check test database role: %v", err)
	}
	if roleBypassesRLS {
		t.Skip("TEST_DATABASE_URL role bypasses row-level security")
	}

	tenantID, subscriptionID := uuid.New(), uuid.New()
	now := time.Now().UTC().Truncate(time.Microsecond)
	periodEnd := now.AddDate(0, 0, 30)
	tx, err := db.BeginIdentityTx(ctx)
	if err != nil {
		t.Fatalf("begin identity transaction: %v", err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', $2, NULL, 'active')
	`, tenantID, "Subscription List "+tenantID.String()); err != nil {
		t.Fatalf("create firm fixture: %v", err)
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO subscriptions (id, tenant_id, plan, status, monthly_price_lkr, current_period_start, current_period_end)
		VALUES ($1, $2, 'professional', 'active', 3000, $3, $4)
	`, subscriptionID, tenantID, now, periodEnd); err != nil {
		t.Fatalf("create subscription fixture: %v", err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatalf("commit subscription fixtures: %v", err)
	}
	var visibleWithoutIdentity bool
	if err := db.Pool.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM subscriptions WHERE tenant_id = $1
		)
	`, tenantID).Scan(&visibleWithoutIdentity); err != nil {
		t.Fatalf("check tenant isolation: %v", err)
	}
	if visibleWithoutIdentity {
		t.Fatal("subscription was visible without tenant or identity access")
	}

	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanupCancel()
		cleanupTx, err := db.BeginIdentityTx(cleanupCtx)
		if err != nil {
			t.Errorf("begin fixture cleanup: %v", err)
			return
		}
		defer cleanupTx.Rollback(cleanupCtx)
		if _, err := cleanupTx.Exec(cleanupCtx, "DELETE FROM tenants WHERE id = $1", tenantID); err != nil {
			t.Errorf("delete firm fixture: %v", err)
			return
		}
		if err := cleanupTx.Commit(cleanupCtx); err != nil {
			t.Errorf("commit fixture cleanup: %v", err)
		}
	})

	items, err := repository.NewSubscriptionRepository(db).ListAllFirmSubscriptions(ctx)
	if err != nil {
		t.Fatalf("list firm subscriptions: %v", err)
	}
	for _, item := range items {
		if item.TenantID != tenantID {
			continue
		}
		if item.SubscriptionID == nil || *item.SubscriptionID != subscriptionID {
			t.Fatalf("subscription ID = %v, want %s", item.SubscriptionID, subscriptionID)
		}
		if item.Domain != "" {
			t.Fatalf("domain = %q, want empty string for a firm without a domain", item.Domain)
		}
		if item.Status != "active" || item.Plan != "professional" {
			t.Fatalf("subscription summary = (%q, %q), want (active, professional)", item.Status, item.Plan)
		}
		return
	}
	t.Fatalf("firm %s was not visible in the platform subscriptions listing", tenantID)
}
