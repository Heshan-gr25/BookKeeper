package models

import (
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

const (
	PlanStandard     = "standard"
	PlanStarter      = "starter"
	PlanProfessional = "professional"
	PlanBusiness     = "business"
	PlanEnterprise   = "enterprise"
)

const (
	SubStatusActive    = "active"
	SubStatusPastDue   = "past_due"
	SubStatusExpired   = "expired"
	SubStatusCancelled = "cancelled"
	SubStatusSuspended = "suspended"
)

const (
	PaymentStatusPending  = "pending"
	PaymentStatusVerified = "verified"
	PaymentStatusRejected = "rejected"
)

// PlanMonthlyPricesLKR maps default plan tiers to their monthly fee in Sri Lankan Rupees (LKR).
// Standard pricing is LKR 3,000 per branch / month.
var PlanMonthlyPricesLKR = map[string]decimal.Decimal{
	PlanStandard:     decimal.NewFromInt(3000),
	PlanStarter:      decimal.NewFromInt(3000),
	PlanProfessional: decimal.NewFromInt(15000),
	PlanBusiness:     decimal.NewFromInt(15000),
	PlanEnterprise:   decimal.NewFromInt(0), // Custom pricing
}

// SubscriptionPlan represents a configurable plan tier stored in PostgreSQL.
type SubscriptionPlan struct {
	ID           string          `json:"id"`
	Label        string          `json:"label"`
	PriceLKR     decimal.Decimal `json:"price_lkr"`
	BillingModel string          `json:"billing_model"` // per_branch | flat | custom
	Summary      string          `json:"summary"`
	IsActive     bool            `json:"is_active"`
	Features     map[string]bool `json:"features"`
	SortOrder    int             `json:"sort_order"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

// HasFeature reports whether an active plan explicitly enables feature.
func (p *SubscriptionPlan) HasFeature(feature string) bool {
	if p == nil || !p.IsActive {
		return false
	}
	return p.Features[feature]
}

// AdminSubscriptionSummary represents a firm joined with its active subscription and pending receipts count.
type AdminSubscriptionSummary struct {
	TenantID             uuid.UUID       `json:"tenant_id"`
	FirmName             string          `json:"firm_name"`
	Domain               string          `json:"domain"`
	TenantStatus         string          `json:"tenant_status"`
	SubscriptionID       *uuid.UUID      `json:"subscription_id,omitempty"`
	Plan                 string          `json:"plan"`
	Status               string          `json:"status"`
	MonthlyPriceLKR      decimal.Decimal `json:"monthly_price_lkr"`
	CurrentPeriodEnd     *time.Time      `json:"current_period_end,omitempty"`
	PendingPaymentsCount int             `json:"pending_payments_count"`
}

// IsValidPlan reports whether plan is a recognized Book-Keeper subscription tier.
func IsValidPlan(plan string) bool {
	_, ok := PlanMonthlyPricesLKR[plan]
	return ok
}

// IsValidSubscriptionStatus reports whether status is a valid lifecycle state.
func IsValidSubscriptionStatus(status string) bool {
	switch status {
	case SubStatusActive, SubStatusPastDue, SubStatusExpired, SubStatusCancelled, SubStatusSuspended:
		return true
	default:
		return false
	}
}

// Subscription represents a tenant/branch billing subscription.
type Subscription struct {
	ID                 uuid.UUID       `json:"id"`
	TenantID           uuid.UUID       `json:"tenant_id"`
	Plan               string          `json:"plan"`
	Status             string          `json:"status"`
	MonthlyPriceLKR    decimal.Decimal `json:"monthly_price_lkr"`
	CurrentPeriodStart time.Time       `json:"current_period_start"`
	CurrentPeriodEnd   time.Time       `json:"current_period_end"`
	ReadOnly           bool            `json:"read_only"`
	CreatedAt          time.Time       `json:"created_at"`
	UpdatedAt          time.Time       `json:"updated_at"`
}

// IsWriteAllowed returns true only when the subscription is active and not past its billing end date.
// Expired, past_due, cancelled, or suspended branches are restricted to read-only mode.
func (s *Subscription) IsWriteAllowed(now time.Time) bool {
	if s == nil {
		return false
	}
	return s.Status == SubStatusActive && s.CurrentPeriodEnd.After(now)
}

// SubscriptionPayment records a manual payment (bank transfer/receipt) with 2-step verification.
type SubscriptionPayment struct {
	ID              uuid.UUID       `json:"id"`
	SubscriptionID  uuid.UUID       `json:"subscription_id"`
	TenantID        uuid.UUID       `json:"tenant_id"`
	AmountLKR       decimal.Decimal `json:"amount_lkr"`
	PaymentMethod   string          `json:"payment_method"`
	ReferenceNumber string          `json:"reference_number"`
	ReceiptURL      string          `json:"receipt_url,omitempty"`
	PeriodMonths    int             `json:"period_months"`
	Status          string          `json:"status"`
	RecordedBy      *uuid.UUID      `json:"recorded_by,omitempty"`
	VerifiedBy      *uuid.UUID      `json:"verified_by,omitempty"`
	VerifiedAt      *time.Time      `json:"verified_at,omitempty"`
	RejectionReason string          `json:"rejection_reason,omitempty"`
	PaidAt          time.Time       `json:"paid_at"`
	CreatedAt       time.Time       `json:"created_at"`
}
