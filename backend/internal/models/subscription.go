package models

import (
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

const (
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

// PlanMonthlyPricesLKR maps each plan tier to its default monthly fee in Sri Lankan Rupees (LKR).
var PlanMonthlyPricesLKR = map[string]decimal.Decimal{
	PlanStarter:      decimal.NewFromInt(5000),
	PlanProfessional: decimal.NewFromInt(15000),
	PlanBusiness:     decimal.NewFromInt(35000),
	PlanEnterprise:   decimal.NewFromInt(0), // Custom pricing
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
		return true
	}
	return s.Status == SubStatusActive && s.CurrentPeriodEnd.After(now)
}

// SubscriptionPayment records a manual payment (bank transfer/receipt) that extends a branch subscription.
type SubscriptionPayment struct {
	ID              uuid.UUID       `json:"id"`
	SubscriptionID  uuid.UUID       `json:"subscription_id"`
	TenantID        uuid.UUID       `json:"tenant_id"`
	AmountLKR       decimal.Decimal `json:"amount_lkr"`
	PaymentMethod   string          `json:"payment_method"`
	ReferenceNumber string          `json:"reference_number"`
	ReceiptURL      string          `json:"receipt_url,omitempty"`
	PeriodMonths    int             `json:"period_months"`
	RecordedBy      *uuid.UUID      `json:"recorded_by,omitempty"`
	PaidAt          time.Time       `json:"paid_at"`
	CreatedAt       time.Time       `json:"created_at"`
}
