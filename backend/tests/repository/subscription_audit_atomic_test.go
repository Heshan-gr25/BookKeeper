package repository_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

func TestSubscriptionMutationsRollBackWhenAuditFails(t *testing.T) {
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

	tenantID, actorID := uuid.New(), uuid.New()
	subscriptionID := uuid.New()
	planID := "audit-rollback-" + uuid.NewString()
	now := time.Now().UTC()
	periodEnd := now.AddDate(0, 0, 30).Truncate(time.Microsecond)
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', 'Subscription Audit Rollback', $2, 'active')
	`, tenantID, "subscription-audit-"+tenantID.String()); err != nil {
		t.Fatalf("create tenant fixture: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, 'test-hash', $4, 'active')
	`, actorID, tenantID, "subscription-audit-"+actorID.String()+"@example.test", models.RoleProductOwner); err != nil {
		t.Fatalf("create actor fixture: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO subscriptions (id, tenant_id, plan, status, monthly_price_lkr, current_period_start, current_period_end)
		VALUES ($1, $2, 'standard', 'active', 3000, $3, $4)
	`, subscriptionID, tenantID, now, periodEnd); err != nil {
		t.Fatalf("create subscription fixture: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanupCancel()
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM subscription_payments WHERE tenant_id = $1", tenantID)
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM subscriptions WHERE tenant_id = $1", tenantID)
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM audit_logs WHERE tenant_id = $1", tenantID)
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM users WHERE id = $1", actorID)
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM tenants WHERE id = $1", tenantID)
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM subscription_plans WHERE id = $1", planID)
	})

	repo := repository.NewSubscriptionRepository(db)
	invalidAudit := func(eventType, resourceType string) *models.AuditLog {
		return &models.AuditLog{
			TenantID: tenantID, EventType: eventType, ActorID: &actorID,
			ActorEmail: "owner@example.test", ActorRole: models.RoleProductOwner,
			ResourceType: resourceType, Action: "INVALID", Status: "success",
		}
	}

	if _, err := repo.UpsertWithAudit(ctx, tenantID, models.PlanProfessional, models.SubStatusSuspended,
		decimal.NewFromInt(15000), now, periodEnd, invalidAudit("SUB.UPSERT", "subscriptions")); err == nil {
		t.Fatal("subscription upsert succeeded despite an invalid audit action")
	}
	assertSubscriptionState(t, ctx, db, tenantID, models.PlanStandard, models.SubStatusActive, periodEnd)

	if _, err := repo.UpsertPlanDefinitionWithAudit(ctx, &models.SubscriptionPlan{
		ID: planID, Label: "Audit rollback plan", PriceLKR: decimal.NewFromInt(1000),
		BillingModel: "flat", IsActive: true,
	}, invalidAudit("SUB.PLAN_UPSERT", "subscription_plans")); err == nil {
		t.Fatal("subscription plan definition upsert succeeded despite an invalid audit action")
	}
	var planCount int
	if err := db.Pool.QueryRow(ctx, "SELECT COUNT(*) FROM subscription_plans WHERE id = $1", planID).Scan(&planCount); err != nil {
		t.Fatalf("count plan definitions: %v", err)
	}
	if planCount != 0 {
		t.Fatalf("plan definition count = %d after audit failure, want 0", planCount)
	}

	amount := decimal.NewFromInt(3000)
	if _, _, err := repo.SubmitPendingPaymentWithAudit(ctx, tenantID, actorID, amount, "bank_transfer",
		"pending-"+uuid.NewString(), "", 1, invalidAudit("SUB.PAYMENT_RECORDED", "subscription_payments")); err == nil {
		t.Fatal("pending payment insert succeeded despite an invalid audit action")
	}
	assertPaymentCount(t, ctx, db, tenantID, 0)

	if _, _, err := repo.RecordPaymentAndExtendWithAudit(ctx, tenantID, actorID, amount, "bank_transfer",
		"verified-"+uuid.NewString(), "", 1, invalidAudit("SUB.PAYMENT_RECORDED", "subscription_payments")); err == nil {
		t.Fatal("verified payment insert succeeded despite an invalid audit action")
	}
	assertPaymentCount(t, ctx, db, tenantID, 0)
	assertSubscriptionState(t, ctx, db, tenantID, models.PlanStandard, models.SubStatusActive, periodEnd)

	_, pendingPayment, err := repo.SubmitPendingPayment(ctx, tenantID, actorID, amount, "bank_transfer",
		"review-"+uuid.NewString(), "", 1)
	if err != nil {
		t.Fatalf("create pending payment fixture: %v", err)
	}
	if _, _, err := repo.VerifyPaymentWithAudit(ctx, tenantID, pendingPayment.ID, actorID,
		invalidAudit("SUB.PAYMENT_VERIFIED", "subscription_payments")); err == nil {
		t.Fatal("payment verification succeeded despite an invalid audit action")
	}
	assertPaymentStatus(t, ctx, db, pendingPayment.ID, models.PaymentStatusPending)
	assertSubscriptionState(t, ctx, db, tenantID, models.PlanStandard, models.SubStatusActive, periodEnd)

	if _, err := repo.RejectPaymentWithAudit(ctx, tenantID, pendingPayment.ID, actorID, "not accepted",
		invalidAudit("SUB.PAYMENT_REJECTED", "subscription_payments")); err == nil {
		t.Fatal("payment rejection succeeded despite an invalid audit action")
	}
	assertPaymentStatus(t, ctx, db, pendingPayment.ID, models.PaymentStatusPending)

	if _, err := repo.UpdateStatusWithAudit(ctx, tenantID, models.SubStatusSuspended,
		invalidAudit("SUB.STATUS_CHANGED", "subscriptions")); err == nil {
		t.Fatal("subscription status update succeeded despite an invalid audit action")
	}
	assertSubscriptionState(t, ctx, db, tenantID, models.PlanStandard, models.SubStatusActive, periodEnd)
}

func assertSubscriptionState(t *testing.T, ctx context.Context, db *database.DB, tenantID uuid.UUID, wantPlan, wantStatus string, wantEnd time.Time) {
	t.Helper()
	var plan, status string
	var periodEnd time.Time
	if err := db.Pool.QueryRow(ctx, `
		SELECT plan, status, current_period_end FROM subscriptions WHERE tenant_id = $1
	`, tenantID).Scan(&plan, &status, &periodEnd); err != nil {
		t.Fatalf("read subscription state: %v", err)
	}
	if plan != wantPlan || status != wantStatus || !periodEnd.Equal(wantEnd) {
		t.Fatalf("subscription state = (%q, %q, %s), want (%q, %q, %s)",
			plan, status, periodEnd, wantPlan, wantStatus, wantEnd)
	}
}

func assertPaymentCount(t *testing.T, ctx context.Context, db *database.DB, tenantID uuid.UUID, want int) {
	t.Helper()
	var got int
	if err := db.Pool.QueryRow(ctx, "SELECT COUNT(*) FROM subscription_payments WHERE tenant_id = $1", tenantID).Scan(&got); err != nil {
		t.Fatalf("count subscription payments: %v", err)
	}
	if got != want {
		t.Fatalf("payment count = %d, want %d", got, want)
	}
}

func assertPaymentStatus(t *testing.T, ctx context.Context, db *database.DB, paymentID uuid.UUID, want string) {
	t.Helper()
	var got string
	if err := db.Pool.QueryRow(ctx, "SELECT status FROM subscription_payments WHERE id = $1", paymentID).Scan(&got); err != nil {
		t.Fatalf("read payment status: %v", err)
	}
	if got != want {
		t.Fatalf("payment status = %q, want %q", got, want)
	}
}
