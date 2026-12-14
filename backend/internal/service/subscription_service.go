package service

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

// SubscriptionService manages branch billing plans, manual payments, and read-only expiry checks.
type SubscriptionService struct {
	repo     *repository.SubscriptionRepository
	authRepo *repository.AuthRepository
	audit    *AuditService
}

func NewSubscriptionService(repo *repository.SubscriptionRepository, authRepo *repository.AuthRepository, audit *AuditService) *SubscriptionService {
	return &SubscriptionService{repo: repo, authRepo: authRepo, audit: audit}
}

type UpsertSubscriptionInput struct {
	TargetTenantID *uuid.UUID       `json:"tenant_id,omitempty"`
	Plan           string           `json:"plan"`
	Status         string           `json:"status,omitempty"`
	PriceLKR       *decimal.Decimal `json:"monthly_price_lkr,omitempty"`
	PeriodDays     int              `json:"period_days,omitempty"`
}

type RecordPaymentInput struct {
	TargetTenantID  *uuid.UUID      `json:"tenant_id,omitempty"`
	AmountLKR       decimal.Decimal `json:"amount_lkr"`
	PaymentMethod   string          `json:"payment_method"`
	ReferenceNumber string          `json:"reference_number"`
	ReceiptURL      string          `json:"receipt_url,omitempty"`
	PeriodMonths    int             `json:"period_months"`
}

// GetCurrent returns the subscription for actorTenantID (or a verified child branch).
func (s *SubscriptionService) GetCurrent(ctx context.Context, actorTenantID uuid.UUID, targetTenantID *uuid.UUID) (*models.Subscription, error) {
	effectiveTenant, err := s.resolveTenant(ctx, actorTenantID, targetTenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.GetByTenant(ctx, effectiveTenant)
}

// UpsertPlan creates or updates a branch subscription and logs the change to the audit trail.
func (s *SubscriptionService) UpsertPlan(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, in UpsertSubscriptionInput) (*models.Subscription, error) {
	plan := strings.ToLower(strings.TrimSpace(in.Plan))
	if !models.IsValidPlan(plan) {
		return nil, ErrInvalidInput
	}
	status := strings.ToLower(strings.TrimSpace(in.Status))
	if status == "" {
		status = models.SubStatusActive
	}
	if !models.IsValidSubscriptionStatus(status) {
		return nil, ErrInvalidInput
	}

	effectiveTenant, err := s.resolveTenant(ctx, actorTenantID, in.TargetTenantID)
	if err != nil {
		return nil, err
	}

	price := models.PlanMonthlyPricesLKR[plan]
	if in.PriceLKR != nil && !in.PriceLKR.IsNegative() {
		price = *in.PriceLKR
	}
	days := in.PeriodDays
	if days <= 0 {
		days = 30
	}

	now := time.Now().UTC()
	sub, err := s.repo.Upsert(ctx, effectiveTenant, plan, status, price, now, now.AddDate(0, 0, days))
	if err != nil {
		return nil, err
	}

	s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.UPSERT", "subscriptions", sub.ID.String(), "UPDATE", map[string]any{
		"plan":   sub.Plan,
		"status": sub.Status,
	})
	return sub, nil
}

// RecordManualPayment logs a manual payment (bank transfer/receipt) and extends the subscription.
func (s *SubscriptionService) RecordManualPayment(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, in RecordPaymentInput) (*models.Subscription, *models.SubscriptionPayment, error) {
	if !in.AmountLKR.IsPositive() {
		return nil, nil, ErrInvalidInput
	}
	months := in.PeriodMonths
	if months <= 0 {
		months = 1
	}
	method := strings.TrimSpace(in.PaymentMethod)
	if method == "" {
		method = "bank_transfer"
	}

	effectiveTenant, err := s.resolveTenant(ctx, actorTenantID, in.TargetTenantID)
	if err != nil {
		return nil, nil, err
	}

	sub, pay, err := s.repo.RecordPaymentAndExtend(ctx, effectiveTenant, actorID, in.AmountLKR, method, strings.TrimSpace(in.ReferenceNumber), strings.TrimSpace(in.ReceiptURL), months)
	if err != nil {
		return nil, nil, err
	}

	s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.PAYMENT_RECORDED", "subscription_payments", pay.ID.String(), "CREATE", map[string]any{
		"amount_lkr":    pay.AmountLKR.String(),
		"period_months": pay.PeriodMonths,
	})
	return sub, pay, nil
}

// SetStatus overrides a subscription's status (e.g., suspended/cancelled/active).
func (s *SubscriptionService) SetStatus(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, targetTenantID *uuid.UUID, status string) (*models.Subscription, error) {
	status = strings.ToLower(strings.TrimSpace(status))
	if !models.IsValidSubscriptionStatus(status) {
		return nil, ErrInvalidInput
	}
	effectiveTenant, err := s.resolveTenant(ctx, actorTenantID, targetTenantID)
	if err != nil {
		return nil, err
	}
	sub, err := s.repo.UpdateStatus(ctx, effectiveTenant, status)
	if err != nil {
		return nil, err
	}
	s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.STATUS_CHANGED", "subscriptions", sub.ID.String(), "UPDATE", map[string]any{
		"status": status,
	})
	return sub, nil
}

// IsWriteAllowed is called by RequireActiveSubscription middleware to enforce read-only mode on expired branches.
// If no subscription record exists yet (fresh MVP tenant), writes are allowed by default.
func (s *SubscriptionService) IsWriteAllowed(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	sub, err := s.repo.GetByTenant(ctx, tenantID)
	if errors.Is(err, repository.ErrNotFound) {
		return true, nil
	}
	if err != nil {
		return false, err
	}
	return sub.IsWriteAllowed(time.Now().UTC()), nil
}

func (s *SubscriptionService) resolveTenant(ctx context.Context, actorTenantID uuid.UUID, targetTenantID *uuid.UUID) (uuid.UUID, error) {
	if targetTenantID == nil {
		return actorTenantID, nil
	}
	allowed, err := s.authRepo.IsTenantDescendantOrSelf(ctx, actorTenantID, *targetTenantID)
	if err != nil {
		return uuid.Nil, err
	}
	if !allowed {
		return uuid.Nil, ErrForbiddenTenant
	}
	return *targetTenantID, nil
}

func (s *SubscriptionService) logAudit(ctx context.Context, tenantID, actorID uuid.UUID, email, role, eventType, resourceType, resourceID, action string, meta map[string]any) {
	if s.audit == nil {
		return
	}
	_ = s.audit.Log(ctx, &models.AuditLog{
		TenantID:     tenantID,
		EventType:    eventType,
		ActorID:      &actorID,
		ActorEmail:   email,
		ActorRole:    role,
		ResourceType: resourceType,
		ResourceID:   resourceID,
		Action:       action,
		Status:       "success",
		Metadata:     meta,
	})
}

// ListPayments returns manual subscription payment history for actorTenantID or a verified child branch.
func (s *SubscriptionService) ListPayments(ctx context.Context, actorTenantID uuid.UUID, targetTenantID *uuid.UUID) ([]*models.SubscriptionPayment, error) {
	effectiveTenant, err := s.resolveTenant(ctx, actorTenantID, targetTenantID)
	if err != nil {
		return nil, err
	}
	return s.repo.ListPayments(ctx, effectiveTenant)
}

// ListExpiringSoon returns subscriptions expiring within `withinDays` (or already non-active) for admin alerts.
func (s *SubscriptionService) ListExpiringSoon(ctx context.Context, withinDays int) ([]*models.Subscription, error) {
	return s.repo.ListExpiringSoon(ctx, withinDays)
}
