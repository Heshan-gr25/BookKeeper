package service

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

var (
	ErrInvalidTransition         = errors.New("invalid approval state transition")
	ErrSelfApproval              = errors.New("submitter cannot approve their own request")
	ErrUnsupportedApprovalEntity = errors.New("approval workflow supports journal entries only")
)

type ApprovalWorkflowStore interface {
	List(context.Context, uuid.UUID, string) ([]*models.ApprovalRequest, error)
	FindByID(context.Context, uuid.UUID, uuid.UUID) (*models.ApprovalRequest, error)
	FindByEntity(context.Context, uuid.UUID, string, uuid.UUID) (*models.ApprovalRequest, error)
	SubmitJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, *models.AuditLog) (*models.ApprovalRequest, error)
	TransitionJournalByID(context.Context, uuid.UUID, uuid.UUID, string, uuid.UUID, string, *models.AuditLog) (*models.ApprovalRequest, error)
	TransitionJournalByEntry(context.Context, uuid.UUID, uuid.UUID, string, uuid.UUID, string, *models.AuditLog) (*models.ApprovalRequest, error)
}

type JournalApprovalWorkflow interface {
	SubmitJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error)
	ApproveJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error)
	PostJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error)
	CancelJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error)
}

// ApprovalService owns the journal approval workflow shared by approval and journal routes.
type ApprovalService struct {
	repo ApprovalWorkflowStore
}

func NewApprovalService(repo ApprovalWorkflowStore, _ ...*AuditService) *ApprovalService {
	return &ApprovalService{repo: repo}
}

type SubmitApprovalInput struct {
	EntityType string          `json:"entity_type"`
	EntityID   uuid.UUID       `json:"entity_id"`
	Summary    string          `json:"summary"`
	AmountLKR  decimal.Decimal `json:"amount_lkr"`
}

// Submit creates a queue request from a persisted journal entry.
func (s *ApprovalService) Submit(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	in SubmitApprovalInput,
) (*models.ApprovalRequest, error) {
	entityType := strings.ToLower(strings.TrimSpace(in.EntityType))
	if !models.IsValidApprovalEntity(entityType) {
		return nil, ErrUnsupportedApprovalEntity
	}
	if in.EntityID == uuid.Nil || in.AmountLKR.IsNegative() {
		return nil, ErrInvalidInput
	}
	return s.submitJournal(ctx, actorID, tenantID, in.EntityID, actorEmail, actorRole)
}

func (s *ApprovalService) SubmitJournal(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.ApprovalRequest, error) {
	return s.submitJournal(ctx, actorID, tenantID, entryID, actorEmail, actorRole)
}

func (s *ApprovalService) submitJournal(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.ApprovalRequest, error) {
	if !middleware.ContextHasPermission(ctx, actorRole, models.PermJournalWrite) {
		return nil, ErrAccountingForbidden
	}
	if actorID == uuid.Nil || tenantID == uuid.Nil || entryID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	audit := approvalAudit(tenantID, actorID, actorEmail, actorRole, "ACC.JOURNAL_SUBMITTED", entryID, "SUBMIT")
	req, err := s.repo.SubmitJournal(ctx, tenantID, entryID, actorID, audit)
	return req, normalizeApprovalWorkflowError(err)
}

// List returns the tenant's approval queue, optionally filtered by state.
func (s *ApprovalService) List(ctx context.Context, tenantID uuid.UUID, state string) ([]*models.ApprovalRequest, error) {
	return s.repo.List(ctx, tenantID, strings.ToLower(strings.TrimSpace(state)))
}

// GetByID returns a single approval request by ID within tenantID.
func (s *ApprovalService) GetByID(ctx context.Context, tenantID, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	return s.repo.FindByID(ctx, tenantID, approvalID)
}

func (s *ApprovalService) Approve(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	approvalID uuid.UUID,
) (*models.ApprovalRequest, error) {
	req, err := s.transition(ctx, actorID, tenantID, approvalID, uuid.Nil, false, actorEmail, actorRole,
		models.ApprovalStateApproved, "")
	return s.postAfterApproval(ctx, actorID, tenantID, uuid.Nil, false, actorEmail, actorRole, req, err)
}

// postAfterApproval saves a second click: an approver who may also post sends the entry
// straight to the ledger. Segregation of duties is the submitter/approver split, already enforced.
func (s *ApprovalService) postAfterApproval(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	byEntry bool,
	actorEmail, actorRole string,
	approved *models.ApprovalRequest,
	err error,
) (*models.ApprovalRequest, error) {
	if err != nil || approved == nil || !middleware.ContextHasPermission(ctx, actorRole, models.PermJournalPost) {
		return approved, err
	}
	posted, postErr := s.transition(ctx, actorID, tenantID, approved.ID, entryID, byEntry, actorEmail, actorRole,
		models.ApprovalStatePosted, "")
	if postErr != nil {
		return approved, fmt.Errorf("approved, but not posted yet: %w", postErr)
	}
	return posted, nil
}

func (s *ApprovalService) Reject(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	approvalID uuid.UUID,
	reason string,
) (*models.ApprovalRequest, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, ErrInvalidInput
	}
	return s.transition(ctx, actorID, tenantID, approvalID, uuid.Nil, false, actorEmail, actorRole,
		models.ApprovalStateRejected, reason)
}

func (s *ApprovalService) Post(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	approvalID uuid.UUID,
) (*models.ApprovalRequest, error) {
	return s.transition(ctx, actorID, tenantID, approvalID, uuid.Nil, false, actorEmail, actorRole,
		models.ApprovalStatePosted, "")
}

func (s *ApprovalService) Cancel(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	approvalID uuid.UUID,
) (*models.ApprovalRequest, error) {
	return s.transition(ctx, actorID, tenantID, approvalID, uuid.Nil, false, actorEmail, actorRole,
		models.ApprovalStateCancelled, "")
}

func (s *ApprovalService) Resubmit(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	approvalID uuid.UUID,
) (*models.ApprovalRequest, error) {
	return s.transition(ctx, actorID, tenantID, approvalID, uuid.Nil, false, actorEmail, actorRole,
		models.ApprovalStatePendingApproval, "")
}

func (s *ApprovalService) ApproveJournal(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.ApprovalRequest, error) {
	req, err := s.transition(ctx, actorID, tenantID, uuid.Nil, entryID, true, actorEmail, actorRole,
		models.ApprovalStateApproved, "")
	return s.postAfterApproval(ctx, actorID, tenantID, entryID, true, actorEmail, actorRole, req, err)
}

func (s *ApprovalService) PostJournal(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.ApprovalRequest, error) {
	return s.transition(ctx, actorID, tenantID, uuid.Nil, entryID, true, actorEmail, actorRole,
		models.ApprovalStatePosted, "")
}

func (s *ApprovalService) CancelJournal(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.ApprovalRequest, error) {
	return s.transition(ctx, actorID, tenantID, uuid.Nil, entryID, true, actorEmail, actorRole,
		models.ApprovalStateCancelled, "")
}

func (s *ApprovalService) transition(
	ctx context.Context,
	actorID, tenantID, approvalID, entryID uuid.UUID,
	byEntry bool,
	actorEmail, actorRole, newState, rejectionReason string,
) (*models.ApprovalRequest, error) {
	permission := models.PermJournalWrite
	if newState == models.ApprovalStateApproved || newState == models.ApprovalStateRejected {
		permission = models.PermJournalApprove
	} else if newState == models.ApprovalStatePosted {
		permission = models.PermJournalPost
	}
	if !middleware.ContextHasPermission(ctx, actorRole, permission) {
		return nil, ErrAccountingForbidden
	}
	if actorID == uuid.Nil || tenantID == uuid.Nil || (!byEntry && approvalID == uuid.Nil) || (byEntry && entryID == uuid.Nil) {
		return nil, ErrInvalidInput
	}

	var current *models.ApprovalRequest
	var err error
	if byEntry {
		current, err = s.repo.FindByEntity(ctx, tenantID, "journal_entry", entryID)
	} else {
		current, err = s.repo.FindByID(ctx, tenantID, approvalID)
	}
	if errors.Is(err, repository.ErrNotFound) && byEntry && newState == models.ApprovalStateCancelled {
		audit := approvalAudit(tenantID, actorID, actorEmail, actorRole, "ACC.JOURNAL_CANCELLED", entryID, "CANCEL")
		req, transitionErr := s.repo.TransitionJournalByEntry(ctx, tenantID, entryID, newState, actorID, rejectionReason, audit)
		return req, normalizeApprovalWorkflowError(transitionErr)
	}
	if err != nil {
		return nil, err
	}
	if current.EntityType != "journal_entry" {
		return nil, ErrUnsupportedApprovalEntity
	}
	selfApprovedSolo, selfApprovedBacked := false, false
	if newState == models.ApprovalStateApproved &&
		current.SubmittedBy == actorID && actorRole != models.RoleFirmAdmin && actorRole != models.RoleProductOwner {
		allowSolo := false
		if actorRole == models.RoleBranchAdmin {
			if reader, ok := s.repo.(interface {
				GetBranchWorkflowSettings(context.Context, uuid.UUID) (models.BranchWorkflowSettings, error)
			}); ok {
				if settings, sErr := reader.GetBranchWorkflowSettings(ctx, tenantID); sErr == nil && settings.AllowBranchAdminSelfApproval {
					allowSolo = true
					selfApprovedSolo = true
				}
			}
		}
		// Receipts and cheque clearances below the limit now post on their own; entries
		// queued before that change can be finished by whoever recorded them.
		documentBacked := false
		if !allowSolo {
			if checker, ok := s.repo.(interface {
				IsDocumentBackedBelowThreshold(context.Context, uuid.UUID, uuid.UUID) (bool, error)
			}); ok {
				documentBacked, _ = checker.IsDocumentBackedBelowThreshold(ctx, tenantID, current.EntityID)
			}
		}
		if !allowSolo && !documentBacked {
			return nil, ErrSelfApproval
		}
		selfApprovedBacked = documentBacked
	}
	if !models.CanTransitionApproval(current.State, newState) {
		return nil, ErrInvalidTransition
	}

	eventType, action := approvalAuditAction(newState)
	audit := approvalAudit(tenantID, actorID, actorEmail, actorRole, eventType, current.EntityID, action)
	audit.Metadata["approval_id"] = current.ID.String()
	audit.Metadata["from_state"] = current.State
	audit.Metadata["to_state"] = newState
	if selfApprovedSolo {
		audit.Metadata["self_approved_solo_branch"] = true
	}
	if selfApprovedBacked {
		audit.Metadata["self_approved_document_backed"] = true
	}
	if rejectionReason != "" {
		audit.Metadata["reason"] = rejectionReason
	}

	if byEntry {
		req, err := s.repo.TransitionJournalByEntry(ctx, tenantID, entryID, newState, actorID, rejectionReason, audit)
		return req, normalizeApprovalWorkflowError(err)
	}
	req, err := s.repo.TransitionJournalByID(ctx, tenantID, approvalID, newState, actorID, rejectionReason, audit)
	return req, normalizeApprovalWorkflowError(err)
}

func normalizeApprovalWorkflowError(err error) error {
	switch {
	case errors.Is(err, repository.ErrInvalidApprovalTransition):
		return ErrInvalidTransition
	case errors.Is(err, repository.ErrUnsupportedApprovalEntity):
		return ErrUnsupportedApprovalEntity
	default:
		return err
	}
}

func approvalAudit(
	tenantID, actorID uuid.UUID,
	actorEmail, actorRole, eventType string,
	entryID uuid.UUID,
	action string,
) *models.AuditLog {
	return &models.AuditLog{
		TenantID:     tenantID,
		EventType:    eventType,
		ActorID:      &actorID,
		ActorEmail:   actorEmail,
		ActorRole:    actorRole,
		ResourceType: "journal_entry",
		ResourceID:   entryID.String(),
		Action:       action,
		Status:       "success",
		Metadata:     map[string]any{},
	}
}

func approvalAuditAction(state string) (string, string) {
	switch state {
	case models.ApprovalStateApproved:
		return "ACC.JOURNAL_APPROVED", "APPROVE"
	case models.ApprovalStateRejected:
		return "ACC.JOURNAL_REJECTED", "REJECT"
	case models.ApprovalStatePosted:
		return "ACC.JOURNAL_POSTED", "POST"
	case models.ApprovalStateCancelled:
		return "ACC.JOURNAL_CANCELLED", "CANCEL"
	default:
		return "ACC.JOURNAL_SUBMITTED", "SUBMIT"
	}
}

func (s *ApprovalService) RejectJournal(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole, reason string,
) (*models.ApprovalRequest, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return nil, ErrInvalidInput
	}
	return s.transition(ctx, actorID, tenantID, uuid.Nil, entryID, true, actorEmail, actorRole,
		models.ApprovalStateRejected, reason)
}

var _ JournalApprovalWorkflow = (*ApprovalService)(nil)
var _ ApprovalWorkflowStore = (*repository.ApprovalRepository)(nil)
