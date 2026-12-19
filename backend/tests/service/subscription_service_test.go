package service_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

func TestSubscriptionServiceHasFeatureUsesClosestAncestorPlan(t *testing.T) {
	db := connectSubscriptionFeatureTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	firmID, businessID, branchID := createSubscriptionTenantHierarchy(t, ctx, db)

	insertSubscription(t, ctx, db, firmID, models.PlanProfessional)
	subscriptionService := service.NewSubscriptionService(
		repository.NewSubscriptionRepository(db),
		repository.NewAuthRepository(db),
		nil,
	)

	allowed, err := subscriptionService.HasFeature(ctx, branchID, "approval_workflow")
	if err != nil {
		t.Fatalf("check inherited approval workflow entitlement: %v", err)
	}
	if !allowed {
		t.Fatal("expected branch to inherit the professional plan entitlement")
	}

	insertSubscription(t, ctx, db, businessID, models.PlanStarter)
	allowed, err = subscriptionService.HasFeature(ctx, branchID, "approval_workflow")
	if err != nil {
		t.Fatalf("check closest ancestor approval workflow entitlement: %v", err)
	}
	if allowed {
		t.Fatal("expected the closest ancestor starter plan to deny approval workflow")
	}
}

func TestSubscriptionServiceHasFeatureFailsClosed(t *testing.T) {
	db := connectSubscriptionFeatureTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	firmID, _, _ := createSubscriptionTenantHierarchy(t, ctx, db)
	subscriptionService := service.NewSubscriptionService(
		repository.NewSubscriptionRepository(db),
		repository.NewAuthRepository(db),
		nil,
	)

	allowed, err := subscriptionService.HasFeature(ctx, firmID, "approval_workflow")
	if err != nil {
		t.Fatalf("check missing subscription: %v", err)
	}
	if allowed {
		t.Fatal("expected tenant without a subscription to be denied")
	}

	insertSubscription(t, ctx, db, firmID, "unknown-plan")
	allowed, err = subscriptionService.HasFeature(ctx, firmID, "approval_workflow")
	if err != nil {
		t.Fatalf("check unknown plan: %v", err)
	}
	if allowed {
		t.Fatal("expected an unknown plan to be denied")
	}

	inactivePlanID := "inactive-" + uuid.NewString()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO subscription_plans (id, label, price_lkr, billing_model, is_active, features)
		VALUES ($1, 'Inactive test plan', 15000, 'flat', FALSE, '{"approval_workflow": true}'::jsonb)
	`, inactivePlanID); err != nil {
		t.Fatalf("insert inactive plan: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM subscription_plans WHERE id = $1", inactivePlanID); err != nil {
			t.Errorf("clean up inactive subscription plan: %v", err)
		}
	})
	insertSubscription(t, ctx, db, firmID, inactivePlanID)
	allowed, err = subscriptionService.HasFeature(ctx, firmID, "approval_workflow")
	if err != nil {
		t.Fatalf("check inactive plan: %v", err)
	}
	if allowed {
		t.Fatal("expected inactive plan to be denied")
	}
}

func TestSubscriptionServiceInvalidatesCachedWriteAccessAfterRenewalAndSuspension(t *testing.T) {
	db := connectSubscriptionFeatureTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	firmID, _, branchID := createSubscriptionTenantHierarchy(t, ctx, db)
	insertSubscription(t, ctx, db, firmID, models.PlanProfessional)

	actorID := uuid.New()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, 'test-hash', $4, 'active')
	`, actorID, firmID, "subscription-"+actorID.String()+"@example.test", models.RoleProductOwner); err != nil {
		t.Fatalf("insert product owner: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, "UPDATE subscriptions SET status = 'suspended' WHERE tenant_id = $1", firmID); err != nil {
		t.Fatalf("suspend subscription fixture: %v", err)
	}

	subscriptionService := service.NewSubscriptionService(
		repository.NewSubscriptionRepository(db),
		repository.NewAuthRepository(db),
		nil,
	)
	cachedChecker := middleware.NewCachedSubscriptionChecker(subscriptionService, time.Minute)
	subscriptionService.SetSubscriptionCacheInvalidator(cachedChecker)

	allowed, err := cachedChecker.IsWriteAllowed(ctx, branchID)
	if err != nil || allowed {
		t.Fatalf("initial suspended write access = %v, %v; want false, nil", allowed, err)
	}

	_, _, err = subscriptionService.RecordManualPayment(ctx, actorID, firmID, "owner@example.test", models.RoleProductOwner, service.RecordPaymentInput{
		AmountLKR:       decimal.NewFromInt(15000),
		PaymentMethod:   "bank_transfer",
		ReferenceNumber: "subscription-" + uuid.NewString(),
		PeriodMonths:    1,
	})
	if err != nil {
		t.Fatalf("renew subscription: %v", err)
	}
	allowed, err = cachedChecker.IsWriteAllowed(ctx, branchID)
	if err != nil || !allowed {
		t.Fatalf("write access after renewal = %v, %v; want true, nil", allowed, err)
	}

	if _, err := subscriptionService.SetStatus(ctx, actorID, firmID, "owner@example.test", models.RoleProductOwner, nil, models.SubStatusSuspended); err != nil {
		t.Fatalf("suspend subscription: %v", err)
	}
	allowed, err = cachedChecker.IsWriteAllowed(ctx, branchID)
	if err != nil || allowed {
		t.Fatalf("write access after suspension = %v, %v; want false, nil", allowed, err)
	}
}

func connectSubscriptionFeatureTestDB(t *testing.T) *database.DB {
	t.Helper()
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
	if err := db.RunMigrations(ctx); err != nil {
		db.Close()
		t.Fatalf("run test database migrations: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func createSubscriptionTenantHierarchy(t *testing.T, ctx context.Context, db *database.DB) (uuid.UUID, uuid.UUID, uuid.UUID) {
	t.Helper()
	firmID, businessID, branchID := uuid.New(), uuid.New(), uuid.New()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', 'Subscription Entitlement Test', $2, 'active')
	`, firmID, "subscription-"+firmID.String()); err != nil {
		t.Fatalf("insert firm tenant: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, parent_id, status)
		VALUES ($1, 'business', 'Subscription Entitlement Business', $2, 'active')
	`, businessID, firmID); err != nil {
		t.Fatalf("insert business tenant: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, parent_id, status)
		VALUES ($1, 'branch', 'Subscription Entitlement Branch', $2, 'active')
	`, branchID, businessID); err != nil {
		t.Fatalf("insert branch tenant: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		// Audited fixtures must survive until the disposable test database is removed.
		// Deleting their users or tenants would mutate append-only audit history.
		var hasAudit bool
		if err := db.Pool.QueryRow(cleanupCtx, "SELECT EXISTS (SELECT 1 FROM audit_logs WHERE tenant_id = ANY($1))", []uuid.UUID{branchID, businessID, firmID}).Scan(&hasAudit); err != nil {
			t.Errorf("check fixture audit history: %v", err)
			return
		}
		if hasAudit {
			return
		}
		if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM tenants WHERE id = ANY($1)", []uuid.UUID{branchID, businessID, firmID}); err != nil {
			t.Errorf("clean up subscription entitlement tenants: %v", err)
		}
	})
	return firmID, businessID, branchID
}

func insertSubscription(t *testing.T, ctx context.Context, db *database.DB, tenantID uuid.UUID, plan string) {
	t.Helper()
	now := time.Now().UTC()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO subscriptions (tenant_id, plan, status, monthly_price_lkr, current_period_start, current_period_end)
		VALUES ($1, $2, 'active', 15000, $3, $4)
		ON CONFLICT (tenant_id) DO UPDATE SET plan = EXCLUDED.plan, status = EXCLUDED.status
	`, tenantID, plan, now, now.Add(30*24*time.Hour)); err != nil {
		t.Fatalf("insert subscription: %v", err)
	}
}
