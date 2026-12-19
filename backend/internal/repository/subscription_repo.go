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
	return r.upsert(ctx, tenantID, plan, status, priceLKR, periodStart, periodEnd, nil)
}

// UpsertWithAudit updates a tenant subscription and its audit event in one tenant transaction.
func (r *SubscriptionRepository) UpsertWithAudit(
	ctx context.Context,
	tenantID uuid.UUID,
	plan, status string,
	priceLKR decimal.Decimal,
	periodStart, periodEnd time.Time,
	audit *models.AuditLog,
) (*models.Subscription, error) {
	if audit == nil {
		return nil, errors.New("audit entry is required")
	}
	return r.upsert(ctx, tenantID, plan, status, priceLKR, periodStart, periodEnd, audit)
}

func (r *SubscriptionRepository) upsert(
	ctx context.Context,
	tenantID uuid.UUID,
	plan, status string,
	priceLKR decimal.Decimal,
	periodStart, periodEnd time.Time,
	audit *models.AuditLog,
) (*models.Subscription, error) {
	sub := &models.Subscription{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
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
		); err != nil {
			return err
		}
		return appendSubscriptionAuditTx(ctx, tx, tenantID, sub.ID.String(), audit)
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
	return r.recordPaymentAndExtend(ctx, tenantID, recordedBy, amountLKR, method, reference, receiptURL, months, nil)
}

// RecordPaymentAndExtendWithAudit records a verified payment, renews the subscription, and audits atomically.
func (r *SubscriptionRepository) RecordPaymentAndExtendWithAudit(
	ctx context.Context,
	tenantID, recordedBy uuid.UUID,
	amountLKR decimal.Decimal,
	method, reference, receiptURL string,
	months int,
	audit *models.AuditLog,
) (*models.Subscription, *models.SubscriptionPayment, error) {
	if audit == nil {
		return nil, nil, errors.New("audit entry is required")
	}
	return r.recordPaymentAndExtend(ctx, tenantID, recordedBy, amountLKR, method, reference, receiptURL, months, audit)
}

func (r *SubscriptionRepository) recordPaymentAndExtend(
	ctx context.Context,
	tenantID, recordedBy uuid.UUID,
	amountLKR decimal.Decimal,
	method, reference, receiptURL string,
	months int,
	audit *models.AuditLog,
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
				reference_number, receipt_url, period_months, status, recorded_by, verified_by, verified_at
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, 'verified', $8, $8, NOW())
			RETURNING id, subscription_id, tenant_id, amount_lkr, payment_method,
			          reference_number, receipt_url, period_months, status, recorded_by, verified_by, verified_at, rejection_reason, paid_at, created_at
		`, sub.ID, tenantID, amountLKR, method, reference, receiptURL, months, recordedBy).Scan(
			&pay.ID, &pay.SubscriptionID, &pay.TenantID, &pay.AmountLKR, &pay.PaymentMethod,
			&pay.ReferenceNumber, &pay.ReceiptURL, &pay.PeriodMonths, &pay.Status, &pay.RecordedBy, &pay.VerifiedBy, &pay.VerifiedAt, &pay.RejectionReason, &pay.PaidAt, &pay.CreatedAt,
		); err != nil {
			return err
		}
		if audit != nil {
			audit.Metadata = map[string]any{
				"amount_lkr":    pay.AmountLKR.String(),
				"period_months": pay.PeriodMonths,
				"status":        pay.Status,
			}
		}

		if err := tx.QueryRow(ctx, `
			UPDATE subscriptions
			SET status = 'active', current_period_end = $2, updated_at = NOW()
			WHERE id = $1
			RETURNING status, current_period_end, updated_at
		`, sub.ID, newEnd).Scan(&sub.Status, &sub.CurrentPeriodEnd, &sub.UpdatedAt); err != nil {
			return err
		}
		return appendSubscriptionAuditTx(ctx, tx, tenantID, pay.ID.String(), audit)
	})
	if err != nil {
		return nil, nil, err
	}
	sub.ReadOnly = !sub.IsWriteAllowed(time.Now().UTC())
	return sub, pay, nil
}

// SubmitPendingPayment inserts a pending manual payment (submitted by a Firm Admin) without extending the subscription yet.
func (r *SubscriptionRepository) SubmitPendingPayment(
	ctx context.Context,
	tenantID, recordedBy uuid.UUID,
	amountLKR decimal.Decimal,
	method, reference, receiptURL string,
	months int,
) (*models.Subscription, *models.SubscriptionPayment, error) {
	return r.submitPendingPayment(ctx, tenantID, recordedBy, amountLKR, method, reference, receiptURL, months, nil)
}

// SubmitPendingPaymentWithAudit stores a pending payment and its audit event in one tenant transaction.
func (r *SubscriptionRepository) SubmitPendingPaymentWithAudit(
	ctx context.Context,
	tenantID, recordedBy uuid.UUID,
	amountLKR decimal.Decimal,
	method, reference, receiptURL string,
	months int,
	audit *models.AuditLog,
) (*models.Subscription, *models.SubscriptionPayment, error) {
	if audit == nil {
		return nil, nil, errors.New("audit entry is required")
	}
	return r.submitPendingPayment(ctx, tenantID, recordedBy, amountLKR, method, reference, receiptURL, months, audit)
}

func (r *SubscriptionRepository) submitPendingPayment(
	ctx context.Context,
	tenantID, recordedBy uuid.UUID,
	amountLKR decimal.Decimal,
	method, reference, receiptURL string,
	months int,
	audit *models.AuditLog,
) (*models.Subscription, *models.SubscriptionPayment, error) {
	sub := &models.Subscription{}
	pay := &models.SubscriptionPayment{}

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT id, tenant_id, plan, status, monthly_price_lkr,
			       current_period_start, current_period_end, created_at, updated_at
			FROM subscriptions
			WHERE tenant_id = $1
		`, tenantID).Scan(
			&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
			&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd, &sub.CreatedAt, &sub.UpdatedAt,
		); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO subscription_payments (
				subscription_id, tenant_id, amount_lkr, payment_method,
				reference_number, receipt_url, period_months, status, recorded_by
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)
			RETURNING id, subscription_id, tenant_id, amount_lkr, payment_method,
			          reference_number, receipt_url, period_months, status, recorded_by, verified_by, verified_at, rejection_reason, paid_at, created_at
		`, sub.ID, tenantID, amountLKR, method, reference, receiptURL, months, recordedBy).Scan(
			&pay.ID, &pay.SubscriptionID, &pay.TenantID, &pay.AmountLKR, &pay.PaymentMethod,
			&pay.ReferenceNumber, &pay.ReceiptURL, &pay.PeriodMonths, &pay.Status, &pay.RecordedBy, &pay.VerifiedBy, &pay.VerifiedAt, &pay.RejectionReason, &pay.PaidAt, &pay.CreatedAt,
		); err != nil {
			return err
		}
		if audit != nil {
			audit.Metadata = map[string]any{
				"amount_lkr":    pay.AmountLKR.String(),
				"period_months": pay.PeriodMonths,
				"status":        pay.Status,
			}
		}
		return appendSubscriptionAuditTx(ctx, tx, tenantID, pay.ID.String(), audit)
	})
	if err != nil {
		return nil, nil, err
	}
	sub.ReadOnly = !sub.IsWriteAllowed(time.Now().UTC())
	return sub, pay, nil
}

// VerifyPayment marks a pending payment as verified and atomically extends the subscription period.
func (r *SubscriptionRepository) VerifyPayment(ctx context.Context, tenantID, paymentID, verifierID uuid.UUID) (*models.Subscription, *models.SubscriptionPayment, error) {
	return r.verifyPayment(ctx, tenantID, paymentID, verifierID, nil)
}

// VerifyPaymentWithAudit verifies a payment, renews the subscription, and audits atomically.
func (r *SubscriptionRepository) VerifyPaymentWithAudit(ctx context.Context, tenantID, paymentID, verifierID uuid.UUID, audit *models.AuditLog) (*models.Subscription, *models.SubscriptionPayment, error) {
	if audit == nil {
		return nil, nil, errors.New("audit entry is required")
	}
	return r.verifyPayment(ctx, tenantID, paymentID, verifierID, audit)
}

func (r *SubscriptionRepository) verifyPayment(ctx context.Context, tenantID, paymentID, verifierID uuid.UUID, audit *models.AuditLog) (*models.Subscription, *models.SubscriptionPayment, error) {
	sub := &models.Subscription{}
	pay := &models.SubscriptionPayment{}

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			UPDATE subscription_payments
			SET status = 'verified', verified_by = $3, verified_at = NOW(), rejection_reason = ''
			WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
			RETURNING id, subscription_id, tenant_id, amount_lkr, payment_method,
			          reference_number, receipt_url, period_months, status, recorded_by, verified_by, verified_at, rejection_reason, paid_at, created_at
		`, paymentID, tenantID, verifierID).Scan(
			&pay.ID, &pay.SubscriptionID, &pay.TenantID, &pay.AmountLKR, &pay.PaymentMethod,
			&pay.ReferenceNumber, &pay.ReceiptURL, &pay.PeriodMonths, &pay.Status, &pay.RecordedBy, &pay.VerifiedBy, &pay.VerifiedAt, &pay.RejectionReason, &pay.PaidAt, &pay.CreatedAt,
		); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if audit != nil {
			audit.Metadata = map[string]any{
				"amount_lkr":    pay.AmountLKR.String(),
				"period_months": pay.PeriodMonths,
			}
		}

		if err := tx.QueryRow(ctx, `
			SELECT id, tenant_id, plan, status, monthly_price_lkr,
			       current_period_start, current_period_end, created_at, updated_at
			FROM subscriptions
			WHERE id = $1
			FOR UPDATE
		`, pay.SubscriptionID).Scan(
			&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
			&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd, &sub.CreatedAt, &sub.UpdatedAt,
		); err != nil {
			return err
		}

		base := time.Now().UTC()
		if sub.CurrentPeriodEnd.After(base) {
			base = sub.CurrentPeriodEnd
		}
		newEnd := base.AddDate(0, pay.PeriodMonths, 0)

		if err := tx.QueryRow(ctx, `
			UPDATE subscriptions
			SET status = 'active', current_period_end = $2, updated_at = NOW()
			WHERE id = $1
			RETURNING status, current_period_end, updated_at
		`, sub.ID, newEnd).Scan(&sub.Status, &sub.CurrentPeriodEnd, &sub.UpdatedAt); err != nil {
			return err
		}
		return appendSubscriptionAuditTx(ctx, tx, tenantID, pay.ID.String(), audit)
	})
	if err != nil {
		return nil, nil, err
	}
	sub.ReadOnly = !sub.IsWriteAllowed(time.Now().UTC())
	return sub, pay, nil
}

// RejectPayment marks a pending payment as rejected with a reason without modifying the subscription.
func (r *SubscriptionRepository) RejectPayment(ctx context.Context, tenantID, paymentID, verifierID uuid.UUID, reason string) (*models.SubscriptionPayment, error) {
	return r.rejectPayment(ctx, tenantID, paymentID, verifierID, reason, nil)
}

// RejectPaymentWithAudit rejects a payment and writes its audit event in one tenant transaction.
func (r *SubscriptionRepository) RejectPaymentWithAudit(ctx context.Context, tenantID, paymentID, verifierID uuid.UUID, reason string, audit *models.AuditLog) (*models.SubscriptionPayment, error) {
	if audit == nil {
		return nil, errors.New("audit entry is required")
	}
	return r.rejectPayment(ctx, tenantID, paymentID, verifierID, reason, audit)
}

func (r *SubscriptionRepository) rejectPayment(ctx context.Context, tenantID, paymentID, verifierID uuid.UUID, reason string, audit *models.AuditLog) (*models.SubscriptionPayment, error) {
	pay := &models.SubscriptionPayment{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			UPDATE subscription_payments
			SET status = 'rejected', verified_by = $3, verified_at = NOW(), rejection_reason = $4
			WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
			RETURNING id, subscription_id, tenant_id, amount_lkr, payment_method,
			          reference_number, receipt_url, period_months, status, recorded_by, verified_by, verified_at, rejection_reason, paid_at, created_at
		`, paymentID, tenantID, verifierID, reason).Scan(
			&pay.ID, &pay.SubscriptionID, &pay.TenantID, &pay.AmountLKR, &pay.PaymentMethod,
			&pay.ReferenceNumber, &pay.ReceiptURL, &pay.PeriodMonths, &pay.Status, &pay.RecordedBy, &pay.VerifiedBy, &pay.VerifiedAt, &pay.RejectionReason, &pay.PaidAt, &pay.CreatedAt,
		); err != nil {
			return err
		}
		return appendSubscriptionAuditTx(ctx, tx, tenantID, pay.ID.String(), audit)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return pay, nil
}

// UpdateStatus manually overrides a subscription's lifecycle state (e.g., suspended or cancelled).
func (r *SubscriptionRepository) UpdateStatus(ctx context.Context, tenantID uuid.UUID, status string) (*models.Subscription, error) {
	return r.updateStatus(ctx, tenantID, status, nil)
}

// UpdateStatusWithAudit changes subscription status and audits it in one tenant transaction.
func (r *SubscriptionRepository) UpdateStatusWithAudit(ctx context.Context, tenantID uuid.UUID, status string, audit *models.AuditLog) (*models.Subscription, error) {
	if audit == nil {
		return nil, errors.New("audit entry is required")
	}
	return r.updateStatus(ctx, tenantID, status, audit)
}

func (r *SubscriptionRepository) updateStatus(ctx context.Context, tenantID uuid.UUID, status string, audit *models.AuditLog) (*models.Subscription, error) {
	sub := &models.Subscription{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			UPDATE subscriptions
			SET status = $2, updated_at = NOW()
			WHERE tenant_id = $1
			RETURNING id, tenant_id, plan, status, monthly_price_lkr,
			          current_period_start, current_period_end, created_at, updated_at
		`, tenantID, status).Scan(
			&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
			&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd, &sub.CreatedAt, &sub.UpdatedAt,
		); err != nil {
			return err
		}
		return appendSubscriptionAuditTx(ctx, tx, tenantID, sub.ID.String(), audit)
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

// ListPayments returns manual subscription payment history for tenantID ordered newest-first.
func (r *SubscriptionRepository) ListPayments(ctx context.Context, tenantID uuid.UUID) ([]*models.SubscriptionPayment, error) {
	var payments []*models.SubscriptionPayment
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, subscription_id, tenant_id, amount_lkr, payment_method,
			       reference_number, receipt_url, period_months, status, recorded_by, verified_by, verified_at, rejection_reason, paid_at, created_at
			FROM subscription_payments
			ORDER BY paid_at DESC
			LIMIT 100
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			p := &models.SubscriptionPayment{}
			if err := rows.Scan(
				&p.ID, &p.SubscriptionID, &p.TenantID, &p.AmountLKR, &p.PaymentMethod,
				&p.ReferenceNumber, &p.ReceiptURL, &p.PeriodMonths, &p.Status, &p.RecordedBy, &p.VerifiedBy, &p.VerifiedAt, &p.RejectionReason, &p.PaidAt, &p.CreatedAt,
			); err != nil {
				return err
			}
			payments = append(payments, p)
		}
		return rows.Err()
	})
	return payments, err
}

// ListExpiringSoon returns subscriptions expiring within `withinDays` (or already expired) for admin alerts.
func (r *SubscriptionRepository) ListExpiringSoon(ctx context.Context, withinDays int) ([]*models.Subscription, error) {
	if withinDays <= 0 || withinDays > 90 {
		withinDays = 7
	}
	rows, err := r.db.Pool.Query(ctx, `
		SELECT id, tenant_id, plan, status, monthly_price_lkr,
		       current_period_start, current_period_end, created_at, updated_at
		FROM subscriptions
		WHERE current_period_end <= NOW() + ($1 * INTERVAL '1 day')
		   OR status <> 'active'
		ORDER BY current_period_end ASC
		LIMIT 100
	`, withinDays)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	now := time.Now().UTC()
	var subs []*models.Subscription
	for rows.Next() {
		s := &models.Subscription{}
		if err := rows.Scan(
			&s.ID, &s.TenantID, &s.Plan, &s.Status, &s.MonthlyPriceLKR,
			&s.CurrentPeriodStart, &s.CurrentPeriodEnd, &s.CreatedAt, &s.UpdatedAt,
		); err != nil {
			return nil, err
		}
		s.ReadOnly = !s.IsWriteAllowed(now)
		subs = append(subs, s)
	}
	return subs, rows.Err()
}

// ListPlans returns subscription plans from PostgreSQL ordered by sort_order.
func (r *SubscriptionRepository) ListPlans(ctx context.Context, includeInactive bool) ([]*models.SubscriptionPlan, error) {
	query := `
		SELECT id, label, price_lkr, billing_model, summary, is_active, features, sort_order, created_at, updated_at
		FROM subscription_plans
	`
	if !includeInactive {
		query += ` WHERE is_active = TRUE`
	}
	query += ` ORDER BY sort_order ASC, created_at ASC`

	rows, err := r.db.Pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var plans []*models.SubscriptionPlan
	for rows.Next() {
		p := &models.SubscriptionPlan{}
		if err := rows.Scan(
			&p.ID, &p.Label, &p.PriceLKR, &p.BillingModel, &p.Summary,
			&p.IsActive, &p.Features, &p.SortOrder, &p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		plans = append(plans, p)
	}
	return plans, rows.Err()
}

// GetPlan fetches a single subscription plan by id.
func (r *SubscriptionRepository) GetPlan(ctx context.Context, id string) (*models.SubscriptionPlan, error) {
	p := &models.SubscriptionPlan{}
	err := r.db.Pool.QueryRow(ctx, `
		SELECT id, label, price_lkr, billing_model, summary, is_active, features, sort_order, created_at, updated_at
		FROM subscription_plans
		WHERE id = $1
	`, id).Scan(
		&p.ID, &p.Label, &p.PriceLKR, &p.BillingModel, &p.Summary,
		&p.IsActive, &p.Features, &p.SortOrder, &p.CreatedAt, &p.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return p, nil
}

// UpsertPlanDefinition creates or updates a plan in subscription_plans.
func (r *SubscriptionRepository) UpsertPlanDefinition(ctx context.Context, p *models.SubscriptionPlan) (*models.SubscriptionPlan, error) {
	return r.upsertPlanDefinition(ctx, p, nil)
}

// UpsertPlanDefinitionWithAudit writes a plan definition and its audit event atomically.
func (r *SubscriptionRepository) UpsertPlanDefinitionWithAudit(ctx context.Context, p *models.SubscriptionPlan, audit *models.AuditLog) (*models.SubscriptionPlan, error) {
	if audit == nil {
		return nil, errors.New("audit entry is required")
	}
	return r.upsertPlanDefinition(ctx, p, audit)
}

func (r *SubscriptionRepository) upsertPlanDefinition(ctx context.Context, p *models.SubscriptionPlan, audit *models.AuditLog) (*models.SubscriptionPlan, error) {
	out := &models.SubscriptionPlan{}
	query := `
		INSERT INTO subscription_plans (id, label, price_lkr, billing_model, summary, is_active, sort_order)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (id) DO UPDATE SET
			label = EXCLUDED.label,
			price_lkr = EXCLUDED.price_lkr,
			billing_model = EXCLUDED.billing_model,
			summary = EXCLUDED.summary,
			is_active = EXCLUDED.is_active,
			sort_order = EXCLUDED.sort_order,
			updated_at = NOW()
		RETURNING id, label, price_lkr, billing_model, summary, is_active, features, sort_order, created_at, updated_at
	`
	args := []any{p.ID, p.Label, p.PriceLKR, p.BillingModel, p.Summary, p.IsActive, p.SortOrder}
	scanPlan := func(row pgx.Row) error {
		return row.Scan(
			&out.ID, &out.Label, &out.PriceLKR, &out.BillingModel, &out.Summary,
			&out.IsActive, &out.Features, &out.SortOrder, &out.CreatedAt, &out.UpdatedAt,
		)
	}
	var err error
	if audit == nil {
		err = scanPlan(r.db.Pool.QueryRow(ctx, query, args...))
	} else {
		err = r.db.WithTenantTx(ctx, audit.TenantID, func(tx pgx.Tx) error {
			if err := scanPlan(tx.QueryRow(ctx, query, args...)); err != nil {
				return err
			}
			audit.Metadata = map[string]any{
				"label":         out.Label,
				"price_lkr":     out.PriceLKR.String(),
				"billing_model": out.BillingModel,
				"is_active":     out.IsActive,
			}
			return appendSubscriptionAuditTx(ctx, tx, audit.TenantID, out.ID, audit)
		})
	}
	if err != nil {
		return nil, err
	}
	return out, nil
}

func appendSubscriptionAuditTx(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, resourceID string, audit *models.AuditLog) error {
	if audit == nil {
		return nil
	}
	audit.TenantID = tenantID
	audit.ResourceID = resourceID
	return appendAuditTx(ctx, tx, audit)
}

// ListAllFirmSubscriptions returns all firm tenants left-joined with their subscription and pending receipt counts.
func (r *SubscriptionRepository) ListAllFirmSubscriptions(ctx context.Context) ([]*models.AdminSubscriptionSummary, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(ctx, `
		SELECT
			t.id,
			t.name,
			COALESCE(t.domain, ''),
			t.status,
			s.id,
			COALESCE(s.plan, 'unassigned'),
			COALESCE(s.status, 'unassigned'),
			COALESCE(s.monthly_price_lkr, 0.00),
			s.current_period_end,
			COALESCE((
				SELECT COUNT(*)
				FROM subscription_payments sp
				WHERE sp.tenant_id = t.id AND sp.status = 'pending'
			), 0) AS pending_payments_count
		FROM tenants t
		LEFT JOIN subscriptions s ON s.tenant_id = t.id
		WHERE t.type = 'firm'
		ORDER BY pending_payments_count DESC, t.name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*models.AdminSubscriptionSummary
	for rows.Next() {
		item := &models.AdminSubscriptionSummary{}
		if err := rows.Scan(
			&item.TenantID,
			&item.FirmName,
			&item.Domain,
			&item.TenantStatus,
			&item.SubscriptionID,
			&item.Plan,
			&item.Status,
			&item.MonthlyPriceLKR,
			&item.CurrentPeriodEnd,
			&item.PendingPaymentsCount,
		); err != nil {
			return nil, err
		}
		result = append(result, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return result, nil
}

// RecordReceiptOwnership stores immutable tenant ownership for an uploaded receipt filename.
func (r *SubscriptionRepository) RecordReceiptOwnership(ctx context.Context, filename string, tenantID, uploadedBy uuid.UUID) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO subscription_receipts (filename, tenant_id, uploaded_by)
			VALUES ($1, $2, $3)
			ON CONFLICT (filename) DO NOTHING
		`, filename, tenantID, uploadedBy)
		return err
	})
}

// FindReceiptOwnerTenant returns the tenant_id that owns a stored receipt filename.
// Checks immutable subscription_receipts first, falling back to earliest legacy payment record.
func (r *SubscriptionRepository) FindReceiptOwnerTenant(ctx context.Context, filename string) (uuid.UUID, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return uuid.Nil, err
	}
	defer tx.Rollback(ctx)

	var tenantID uuid.UUID
	err = tx.QueryRow(ctx, `
		SELECT tenant_id
		FROM subscription_receipts
		WHERE filename = $1
	`, filename).Scan(&tenantID)
	if err == nil {
		return tenantID, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, err
	}

	pattern := "%/" + filename
	err = tx.QueryRow(ctx, `
		SELECT tenant_id
		FROM subscription_payments
		WHERE receipt_url = $1 OR receipt_url LIKE $2
		ORDER BY created_at ASC
		LIMIT 1
	`, filename, pattern).Scan(&tenantID)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrNotFound
	}
	return tenantID, err
}

// GetEffectiveByTenant looks up a subscription on tenantID or its ancestor Firm/Business chain.
func (r *SubscriptionRepository) GetEffectiveByTenant(ctx context.Context, tenantID uuid.UUID) (*models.Subscription, error) {
	sub := &models.Subscription{}
	err := r.db.Pool.QueryRow(ctx, `
		WITH RECURSIVE ancestors AS (
			SELECT id, parent_id, 0 AS depth
			FROM tenants
			WHERE id = $1
			UNION ALL
			SELECT t.id, t.parent_id, a.depth + 1
			FROM tenants t
			INNER JOIN ancestors a ON t.id = a.parent_id
		)
		SELECT s.id, s.tenant_id, s.plan, s.status, s.monthly_price_lkr,
		       s.current_period_start, s.current_period_end,
		       s.created_at, s.updated_at
		FROM subscriptions s
		INNER JOIN ancestors a ON a.id = s.tenant_id
		ORDER BY a.depth ASC
		LIMIT 1
	`, tenantID).Scan(
		&sub.ID, &sub.TenantID, &sub.Plan, &sub.Status, &sub.MonthlyPriceLKR,
		&sub.CurrentPeriodStart, &sub.CurrentPeriodEnd,
		&sub.CreatedAt, &sub.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return sub, nil
}
