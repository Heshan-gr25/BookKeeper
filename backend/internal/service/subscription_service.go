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
	repo             *repository.SubscriptionRepository
	authRepo         *repository.AuthRepository
	audit            AuditLogger
	cacheInvalidator SubscriptionCacheInvalidator
}

// SubscriptionCacheInvalidator evicts cached write decisions after billing changes.
type SubscriptionCacheInvalidator interface {
	Invalidate(tenantID uuid.UUID)
}

func NewSubscriptionService(repo *repository.SubscriptionRepository, authRepo *repository.AuthRepository, audit AuditLogger) *SubscriptionService {
	return &SubscriptionService{repo: repo, authRepo: authRepo, audit: audit}
}

func (s *SubscriptionService) SetSubscriptionCacheInvalidator(invalidator SubscriptionCacheInvalidator) {
	s.cacheInvalidator = invalidator
}

func (s *SubscriptionService) invalidateSubscriptionCache(tenantID uuid.UUID) {
	if s.cacheInvalidator != nil {
		s.cacheInvalidator.Invalidate(tenantID)
	}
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
	sub, err := s.repo.GetEffectiveByTenant(ctx, effectiveTenant)
	if err == nil {
		sub.ReadOnly = !sub.IsWriteAllowed(time.Now())
	}
	return sub, err
}

// ListPlans returns active (or all) subscription plans from PostgreSQL.
func (s *SubscriptionService) ListPlans(ctx context.Context, includeInactive bool) ([]*models.SubscriptionPlan, error) {
	return s.repo.ListPlans(ctx, includeInactive)
}

// HasFeature reports whether the effective subscription plan explicitly enables a feature.
func (s *SubscriptionService) HasFeature(ctx context.Context, tenantID uuid.UUID, feature string) (bool, error) {
	sub, err := s.repo.GetEffectiveByTenant(ctx, tenantID)
	if errors.Is(err, repository.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	plan, err := s.repo.GetPlan(ctx, sub.Plan)
	if errors.Is(err, repository.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return plan.HasFeature(feature), nil
}

// ListAllFirmSubscriptions returns all firms joined with their subscription state and pending payment counts.
func (s *SubscriptionService) ListAllFirmSubscriptions(ctx context.Context) ([]*models.AdminSubscriptionSummary, error) {
	return s.repo.ListAllFirmSubscriptions(ctx)
}

type UpsertPlanDefinitionInput struct {
	ID           string          `json:"id"`
	Label        string          `json:"label"`
	PriceLKR     decimal.Decimal `json:"price_lkr"`
	BillingModel string          `json:"billing_model"`
	Summary      string          `json:"summary"`
	IsActive     *bool           `json:"is_active,omitempty"`
	SortOrder    int             `json:"sort_order,omitempty"`
}

// UpsertPlanDefinition creates or updates a configurable subscription plan tier.
func (s *SubscriptionService) UpsertPlanDefinition(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, in UpsertPlanDefinitionInput) (*models.SubscriptionPlan, error) {
	id := strings.ToLower(strings.TrimSpace(in.ID))
	label := strings.TrimSpace(in.Label)
	if id == "" || label == "" || in.PriceLKR.IsNegative() {
		return nil, ErrInvalidInput
	}
	billingModel := strings.ToLower(strings.TrimSpace(in.BillingModel))
	if billingModel == "" {
		billingModel = "per_branch"
	}
	if billingModel != "per_branch" && billingModel != "flat" && billingModel != "custom" {
		return nil, ErrInvalidInput
	}
	isActive := true
	if in.IsActive != nil {
		isActive = *in.IsActive
	}
	plan, err := s.repo.UpsertPlanDefinition(ctx, &models.SubscriptionPlan{
		ID:           id,
		Label:        label,
		PriceLKR:     in.PriceLKR,
		BillingModel: billingModel,
		Summary:      strings.TrimSpace(in.Summary),
		IsActive:     isActive,
		SortOrder:    in.SortOrder,
	})
	if err != nil {
		return nil, err
	}
	if err := s.logAudit(ctx, actorTenantID, actorID, actorEmail, actorRole, "SUB.PLAN_UPSERT", "subscription_plans", plan.ID, "UPDATE", map[string]any{
		"label":         plan.Label,
		"price_lkr":     plan.PriceLKR.String(),
		"billing_model": plan.BillingModel,
		"is_active":     plan.IsActive,
	}); err != nil {
		return nil, err
	}
	return plan, nil
}

// UpsertPlan creates or updates a branch subscription and logs the change to the audit trail.
func (s *SubscriptionService) UpsertPlan(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, in UpsertSubscriptionInput) (*models.Subscription, error) {
	plan := strings.ToLower(strings.TrimSpace(in.Plan))
	if plan == "" {
		return nil, ErrInvalidInput
	}
	planDef, err := s.repo.GetPlan(ctx, plan)
	if err != nil && !models.IsValidPlan(plan) {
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
	if planDef != nil {
		price = planDef.PriceLKR
	}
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
	s.invalidateSubscriptionCache(effectiveTenant)

	if err := s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.UPSERT", "subscriptions", sub.ID.String(), "UPDATE", map[string]any{
		"plan":   sub.Plan,
		"status": sub.Status,
	}); err != nil {
		return nil, err
	}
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

	var (
		sub *models.Subscription
		pay *models.SubscriptionPayment
	)
	if actorRole == models.RoleProductOwner {
		sub, pay, err = s.repo.RecordPaymentAndExtend(ctx, effectiveTenant, actorID, in.AmountLKR, method, strings.TrimSpace(in.ReferenceNumber), strings.TrimSpace(in.ReceiptURL), months)
	} else {
		sub, pay, err = s.repo.SubmitPendingPayment(ctx, effectiveTenant, actorID, in.AmountLKR, method, strings.TrimSpace(in.ReferenceNumber), strings.TrimSpace(in.ReceiptURL), months)
	}
	if err != nil {
		return nil, nil, err
	}
	if actorRole == models.RoleProductOwner {
		s.invalidateSubscriptionCache(effectiveTenant)
	}

	if err := s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.PAYMENT_RECORDED", "subscription_payments", pay.ID.String(), "CREATE", map[string]any{
		"amount_lkr":    pay.AmountLKR.String(),
		"period_months": pay.PeriodMonths,
		"status":        pay.Status,
	}); err != nil {
		return nil, nil, err
	}
	return sub, pay, nil
}

// VerifyPayment verifies a pending manual payment and atomically extends the tenant's subscription.
func (s *SubscriptionService) VerifyPayment(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, targetTenantID *uuid.UUID, paymentID uuid.UUID) (*models.Subscription, *models.SubscriptionPayment, error) {
	effectiveTenant, err := s.resolveTenant(ctx, actorTenantID, targetTenantID)
	if err != nil {
		return nil, nil, err
	}
	sub, pay, err := s.repo.VerifyPayment(ctx, effectiveTenant, paymentID, actorID)
	if err != nil {
		return nil, nil, err
	}
	s.invalidateSubscriptionCache(effectiveTenant)
	if err := s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.PAYMENT_VERIFIED", "subscription_payments", pay.ID.String(), "APPROVE", map[string]any{
		"amount_lkr":    pay.AmountLKR.String(),
		"period_months": pay.PeriodMonths,
	}); err != nil {
		return nil, nil, err
	}
	return sub, pay, nil
}

// RejectPayment rejects a pending manual payment with a reason.
func (s *SubscriptionService) RejectPayment(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, targetTenantID *uuid.UUID, paymentID uuid.UUID, reason string) (*models.SubscriptionPayment, error) {
	effectiveTenant, err := s.resolveTenant(ctx, actorTenantID, targetTenantID)
	if err != nil {
		return nil, err
	}
	pay, err := s.repo.RejectPayment(ctx, effectiveTenant, paymentID, actorID, strings.TrimSpace(reason))
	if err != nil {
		return nil, err
	}
	if err := s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.PAYMENT_REJECTED", "subscription_payments", pay.ID.String(), "REJECT", map[string]any{
		"reason": pay.RejectionReason,
	}); err != nil {
		return nil, err
	}
	return pay, nil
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
	s.invalidateSubscriptionCache(effectiveTenant)
	if err := s.logAudit(ctx, effectiveTenant, actorID, actorEmail, actorRole, "SUB.STATUS_CHANGED", "subscriptions", sub.ID.String(), "UPDATE", map[string]any{
		"status": status,
	}); err != nil {
		return nil, err
	}
	return sub, nil
}

// CanAccessReceipt verifies that only a Product Owner or a user within the receipt's owning tenant hierarchy can download it.
func (s *SubscriptionService) CanAccessReceipt(ctx context.Context, actorRole string, actorTenantID uuid.UUID, filename string) error {
	if actorRole == models.RoleProductOwner {
		return nil
	}
	ownerTenantID, err := s.repo.FindReceiptOwnerTenant(ctx, filename)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return ErrForbiddenTenant
		}
		return err
	}
	allowed, err := s.authRepo.IsTenantDescendantOrSelf(ctx, actorTenantID, ownerTenantID)
	if err != nil {
		return err
	}
	if !allowed {
		return ErrForbiddenTenant
	}
	return nil
}

// IsWriteAllowed is called by RequireActiveSubscription middleware to enforce read-only mode
// on unassigned, suspended, or expired firms/branches.
func (s *SubscriptionService) IsWriteAllowed(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	sub, err := s.repo.GetEffectiveByTenant(ctx, tenantID)
	if errors.Is(err, repository.ErrNotFound) {
		return false, nil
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

func (s *SubscriptionService) logAudit(ctx context.Context, tenantID, actorID uuid.UUID, email, role, eventType, resourceType, resourceID, action string, meta map[string]any) error {
	if s.audit == nil {
		return nil
	}
	return s.audit.Log(ctx, &models.AuditLog{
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
