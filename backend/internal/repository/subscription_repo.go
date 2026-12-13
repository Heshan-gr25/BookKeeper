package repository

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// SubscriptionRepository manages branch subscriptions and manual payment records in PostgreSQL.
type SubscriptionRepository struct {
	db *database.DB
}

func NewSubscriptionRepository(db *database.DB) *SubscriptionRepository {
	return &SubscriptionRepository{db: db}
}

// GetByTenant fetches the subscription for tenantID inside an RLS-scoped transaction.
func (r *SubscriptionRepository) GetByTenant(ctx context.Context, tenantID uuid.UUID) (*models.Subscription, error) {
	sub := &models.Subscription{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT id, tenant_id, plan, status, monthly_price_lkr,
			       current_period_start, current_period_end, created_at, updated_at
			FROM subscriptions
			WHERE tenant_id = $1
		`, tenantID).Scan(
			&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
			&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd, &sub.CreatedAt, &sub.UpdatedAt,
		)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	sub.ReadOnly = !sub.IsWriteAllowed(time.Now().UTC())
	return sub, nil
}

// Upsert creates or updates a tenant's subscription plan, price, and billing period.
func (r *SubscriptionRepository) Upsert(
	ctx context.Context,
	tenantID uuid.UUID,
	plan, status string,
	priceLKR decimal.Decimal,
	periodStart, periodEnd time.Time,
) (*models.Subscription, error) {
	sub := &models.Subscription{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO subscriptions (tenant_id, plan, status, monthly_price_lkr, current_period_start, current_period_end)
			VALUES ($1, $2, $3, $4, $5, $6)
			ON CONFLICT (tenant_id) DO UPDATE
			SET plan = EXCLUDED.plan,
			    status = EXCLUDED.status,
			    monthly_price_lkr = EXCLUDED.monthly_price_lkr,
			    current_period_start = EXCLUDED.current_period_start,
			    current_period_end = EXCLUDED.current_period_end,
			    updated_at = NOW()
			RETURNING id, tenant_id, plan, status, monthly_price_lkr,
			          current_period_start, current_period_end, created_at, updated_at
		`, tenantID, plan, status, priceLKR, periodStart, periodEnd).Scan(
			&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
			&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd, &sub.CreatedAt, &sub.UpdatedAt,
		)
	})
	if err != nil {
		return nil, err
	}
	sub.ReadOnly = !sub.IsWriteAllowed(time.Now().UTC())
	return sub, nil
}

// RecordPaymentAndExtend inserts a manual payment and extends current_period_end while activating the subscription.
func (r *SubscriptionRepository) RecordPaymentAndExtend(
	ctx context.Context,
	tenantID, recordedBy uuid.UUID,
	amountLKR decimal.Decimal,
	method, reference, receiptURL string,
	months int,
) (*models.Subscription, *models.SubscriptionPayment, error) {
	sub := &models.Subscription{}
	pay := &models.SubscriptionPayment{}

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		// Ensure a subscription row exists before recording payment.
		if err := tx.QueryRow(ctx, `
			SELECT id, tenant_id, plan, status, monthly_price_lkr,
			       current_period_start, current_period_end, created_at, updated_at
			FROM subscriptions
			WHERE tenant_id = $1
			FOR UPDATE
		`, tenantID).Scan(
			&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
			&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd, &sub.CreatedAt, &sub.UpdatedAt,
		); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}

		// Extend from the later of NOW() or current_period_end so early renewals don't lose days.
		base := time.Now().UTC()
		if sub.CurrentPeriodEnd.After(base) {
			base = sub.CurrentPeriodEnd
		}
		newEnd := base.AddDate(0, months, 0)

		if err := tx.QueryRow(ctx, `
			INSERT INTO subscription_payments (
				subscription_id, tenant_id, amount_lkr, payment_method,
				reference_number, receipt_url, period_months, recorded_by
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			RETURNING id, subscription_id, tenant_id, amount_lkr, payment_method,
			          reference_number, receipt_url, period_months, recorded_by, paid_at, created_at
		`, sub.ID, tenantID, amountLKR, method, reference, receiptURL, months, recordedBy).Scan(
			&pay.ID, &pay.SubscriptionID, &pay.TenantID, &pay.AmountLKR, &pay.PaymentMethod,
			&pay.ReferenceNumber, &pay.ReceiptURL, &pay.PeriodMonths, &pay.RecordedBy, &pay.PaidAt, &pay.CreatedAt,
		); err != nil {
			return err
		}

		return tx.QueryRow(ctx, `
			UPDATE subscriptions
			SET status = 'active', current_period_end = $2, updated_at = NOW()
			WHERE id = $1
			RETURNING status, current_period_end, updated_at
		`, sub.ID, newEnd).Scan(&sub.Status, &sub.CurrentPeriodEnd, &sub.UpdatedAt)
	})
	if err != nil {
		return nil, nil, err
	}
	sub.ReadOnly = !sub.IsWriteAllowed(time.Now().UTC())
	return sub, pay, nil
}

// UpdateStatus manually overrides a subscription's lifecycle state (e.g., suspended or cancelled).
func (r *SubscriptionRepository) UpdateStatus(ctx context.Context, tenantID uuid.UUID, status string) (*models.Subscription, error) {
	sub := &models.Subscription{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			UPDATE subscriptions
			SET status = $2, updated_at = NOW()
			WHERE tenant_id = $1
			RETURNING id, tenant_id, plan, status, monthly_price_lkr,
			          current_period_start, current_period_end, created_at, updated_at
		`, tenantID, status).Scan(
			&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
			&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd, &sub.CreatedAt, &sub.UpdatedAt,
		)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	sub.ReadOnly = !sub.IsWriteAllowed(time.Now().UTC())
	return sub, nil
}
