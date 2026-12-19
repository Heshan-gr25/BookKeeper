package models

import (
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

const (
	ApprovalStateDraft           = "draft"
	ApprovalStatePendingApproval = "pending_approval"
	ApprovalStateApproved        = "approved"
	ApprovalStatePosted          = "posted"
	ApprovalStateRejected        = "rejected"
	ApprovalStateCancelled       = "cancelled"
)

// IsValidApprovalEntity reports whether entityType can enter the approval queue.
func IsValidApprovalEntity(entityType string) bool {
	return entityType == "journal_entry"
}

// CanTransitionApproval enforces the strict accounting approval state machine:
// draft -> pending_approval -> approved -> posted (or rejected / cancelled before posting).
func CanTransitionApproval(from, to string) bool {
	switch from {
	case ApprovalStateDraft:
		return to == ApprovalStatePendingApproval || to == ApprovalStateCancelled
	case ApprovalStatePendingApproval:
		return to == ApprovalStateApproved || to == ApprovalStateRejected || to == ApprovalStateCancelled
	case ApprovalStateApproved:
		return to == ApprovalStatePosted || to == ApprovalStateCancelled
	case ApprovalStateRejected:
		return to == ApprovalStatePendingApproval || to == ApprovalStateCancelled
	case ApprovalStatePosted, ApprovalStateCancelled:
		return false // Terminal states: posted entries are immutable (correct via reversing entry).
	default:
		return false
	}
}

// ApprovalRequest tracks a transaction or document through the approval queue.
type ApprovalRequest struct {
	ID              uuid.UUID       `json:"id"`
	TenantID        uuid.UUID       `json:"tenant_id"`
	EntityType      string          `json:"entity_type"`
	EntityID        uuid.UUID       `json:"entity_id"`
	State           string          `json:"state"`
	Summary         string          `json:"summary"`
	AmountLKR       decimal.Decimal `json:"amount_lkr"`
	SubmittedBy     uuid.UUID       `json:"submitted_by"`
	ApprovedBy      *uuid.UUID      `json:"approved_by,omitempty"`
	PostedBy        *uuid.UUID      `json:"posted_by,omitempty"`
	RejectionReason string          `json:"rejection_reason,omitempty"`
	SubmittedAt     time.Time       `json:"submitted_at"`
	ApprovedAt      *time.Time      `json:"approved_at,omitempty"`
	PostedAt        *time.Time      `json:"posted_at,omitempty"`
	CreatedAt       time.Time       `json:"created_at"`
	UpdatedAt       time.Time       `json:"updated_at"`
	// SelfApprovable marks pending receipts/cheque clearances below the limit the submitter may finish.
	SelfApprovable bool `json:"self_approvable,omitempty"`
}
