package service

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

var (
	ErrInvalidTransition = errors.New("invalid approval state transition")
	ErrSelfApproval      = errors.New("submitter cannot approve their own request")
)

// ApprovalService enforces the accounting approval state machine and writes an audit event on every transition.
type ApprovalService struct {
	repo  *repository.ApprovalRepository
	audit *AuditService
}

func NewApprovalService(repo *repository.ApprovalRepository, audit *AuditService) *ApprovalService {
	return &ApprovalService{repo: repo, audit: audit}
}

type SubmitApprovalInput struct {
	EntityType string          `json:"entity_type"`
	EntityID   uuid.UUID       `json:"entity_id"`
	Summary    string          `json:"summary"`
	AmountLKR  decimal.Decimal `json:"amount_lkr"`
}

// Submit creates a new approval request in pending_approval state and logs BUS.SUBMIT.
func (s *ApprovalService) Submit(ctx context.Context, actorID, tenantID uuid.UUID, actorEmail, actorRole string, in SubmitApprovalInput) (*models.ApprovalRequest, error) {
	entityType := strings.ToLower(strings.TrimSpace(in.EntityType))
	if !models.IsValidApprovalEntity(entityType) || in.EntityID == uuid.Nil || in.AmountLKR.IsNegative() {
		return nil, ErrInvalidInput
	}

	req := &models.ApprovalRequest{
		TenantID:    tenantID,
		EntityType:  entityType,
		EntityID:    in.EntityID,
		State:       models.ApprovalStatePendingApproval,
		Summary:     strings.TrimSpace(in.Summary),
		AmountLKR:   in.AmountLKR,
		SubmittedBy: actorID,
	}

	if err := s.repo.Create(ctx, req); err != nil {
		return nil, err
	}

	s.logAudit(ctx, tenantID, actorID, actorEmail, actorRole, "BUS.SUBMIT", entityType, in.EntityID.String(), "SUBMIT", map[string]any{
		"approval_id": req.ID.String(),
		"amount_lkr":  req.AmountLKR.String(),
	})
	return req, nil
}

// List returns the tenant's approval queue, optionally filtered by state.
func (s *ApprovalService) List(ctx context.Context, tenantID uuid.UUID, state string) ([]*models.ApprovalRequest, error) {
	return s.repo.List(ctx, tenantID, strings.ToLower(strings.TrimSpace(state)))
}

// GetByID returns a single approval request by ID within tenantID.
func (s *ApprovalService) GetByID(ctx context.Context, tenantID, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	return s.repo.FindByID(ctx, tenantID, approvalID)
}

// Approve transitions a pending_approval request to approved, enforcing separation of duties and logging BUS.APPROVE.
func (s *ApprovalService) Approve(ctx context.Context, actorID, tenantID uuid.UUID, actorEmail, actorRole string, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	current, err := s.repo.FindByID(ctx, tenantID, approvalID)
	if err != nil {
		return nil, err
	}
	// Separation of duties: staff cannot approve their own submission (firm_admin & product_owner may override).
	if current.SubmittedBy == actorID && actorRole != models.RoleFirmAdmin && actorRole != models.RoleProductOwner {
		return nil, ErrSelfApproval
	}
	if !models.CanTransitionApproval(current.State, models.ApprovalStateApproved) {
		return nil, ErrInvalidTransition
	}

	updated, err := s.repo.Transition(ctx, tenantID, approvalID, models.ApprovalStateApproved, &actorID, nil, "")
	if err != nil {
		return nil, err
	}

	s.logAudit(ctx, tenantID, actorID, actorEmail, actorRole, "BUS.APPROVE", updated.EntityType, updated.EntityID.String(), "APPROVE", map[string]any{
		"approval_id": updated.ID.String(),
		"from_state":  current.State,
		"to_state":    updated.State,
	})
	return updated, nil
}

// Reject transitions a pending_approval request to rejected with a mandatory reason and logs BUS.REJECT.
func (s *ApprovalService) Reject(ctx context.Context, actorID, tenantID uuid.UUID, actorEmail, actorRole string, approvalID uuid.UUID, reason string) (*models.ApprovalRequest, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, ErrInvalidInput
	}
	current, err := s.repo.FindByID(ctx, tenantID, approvalID)
	if err != nil {
		return nil, err
	}
	if !models.CanTransitionApproval(current.State, models.ApprovalStateRejected) {
		return nil, ErrInvalidTransition
	}

	updated, err := s.repo.Transition(ctx, tenantID, approvalID, models.ApprovalStateRejected, nil, nil, reason)
	if err != nil {
		return nil, err
	}

	s.logAudit(ctx, tenantID, actorID, actorEmail, actorRole, "BUS.REJECT", updated.EntityType, updated.EntityID.String(), "REJECT", map[string]any{
		"approval_id": updated.ID.String(),
		"reason":      reason,
	})
	return updated, nil
}

// Post transitions an approved request to posted (final, immutable state) and logs BUS.POST.
func (s *ApprovalService) Post(ctx context.Context, actorID, tenantID uuid.UUID, actorEmail, actorRole string, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	current, err := s.repo.FindByID(ctx, tenantID, approvalID)
	if err != nil {
		return nil, err
	}
	if !models.CanTransitionApproval(current.State, models.ApprovalStatePosted) {
		return nil, ErrInvalidTransition
	}

	updated, err := s.repo.Transition(ctx, tenantID, approvalID, models.ApprovalStatePosted, nil, &actorID, "")
	if err != nil {
		return nil, err
	}

	s.logAudit(ctx, tenantID, actorID, actorEmail, actorRole, "BUS.POST", updated.EntityType, updated.EntityID.String(), "POST", map[string]any{
		"approval_id": updated.ID.String(),
	})
	return updated, nil
}

// Cancel transitions a non-posted request to cancelled and logs BUS.CANCEL.
func (s *ApprovalService) Cancel(ctx context.Context, actorID, tenantID uuid.UUID, actorEmail, actorRole string, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	current, err := s.repo.FindByID(ctx, tenantID, approvalID)
	if err != nil {
		return nil, err
	}
	if !models.CanTransitionApproval(current.State, models.ApprovalStateCancelled) {
		return nil, ErrInvalidTransition
	}

	updated, err := s.repo.Transition(ctx, tenantID, approvalID, models.ApprovalStateCancelled, nil, nil, "")
	if err != nil {
		return nil, err
	}

	s.logAudit(ctx, tenantID, actorID, actorEmail, actorRole, "BUS.CANCEL", updated.EntityType, updated.EntityID.String(), "CANCEL", map[string]any{
		"approval_id": updated.ID.String(),
	})
	return updated, nil
}

// Resubmit transitions a rejected approval request back to pending_approval after corrections.
func (s *ApprovalService) Resubmit(ctx context.Context, actorID, tenantID uuid.UUID, actorEmail, actorRole string, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	current, err := s.repo.FindByID(ctx, tenantID, approvalID)
	if err != nil {
		return nil, err
	}
	if !models.CanTransitionApproval(current.State, models.ApprovalStatePendingApproval) {
		return nil, ErrInvalidTransition
	}
	updated, err := s.repo.Transition(ctx, tenantID, approvalID, models.ApprovalStatePendingApproval, nil, nil, "")
	if err != nil {
		return nil, err
	}
	s.logAudit(ctx, tenantID, actorID, actorEmail, actorRole, "BUS.SUBMIT", updated.EntityType, updated.EntityID.String(), "SUBMIT", map[string]any{
		"approval_id": updated.ID.String(),
		"resubmitted": true,
	})
	return updated, nil
}

func (s *ApprovalService) logAudit(ctx context.Context, tenantID, actorID uuid.UUID, email, role, eventType, resourceType, resourceID, action string, meta map[string]any) {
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
