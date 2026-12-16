package service

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

var (
	ErrAccountingForbidden = errors.New("role is not permitted to perform this accounting operation")
	ErrInvalidJournalState = errors.New("invalid journal state transition")
	ErrWorkflowUnavailable = errors.New("journal approval workflow is unavailable")
)

// JournalStore scopes journal reads and writes to tenantID.
type JournalStore interface {
	Create(context.Context, *models.JournalEntry) error
	CreateWithAudit(context.Context, *models.JournalEntry, *models.AuditLog) error
	FindByID(context.Context, uuid.UUID, uuid.UUID) (*models.JournalEntry, error)
}

// JournalService owns journal-entry use cases: validation, authorization,
// lifecycle transitions, and audit events. HTTP handlers should call this layer.
type JournalService struct {
	journals JournalStore
	workflow JournalApprovalWorkflow
}

func NewJournalService(journals JournalStore, workflow JournalApprovalWorkflow) *JournalService {
	return &JournalService{journals: journals, workflow: workflow}
}

// CreateJournalEntry creates a balanced draft in the authenticated tenant. Tenant and
// creator IDs come from the authenticated context and are never trusted from the body.
func (s *JournalService) CreateJournalEntry(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	entry *models.JournalEntry,
) (*models.JournalEntry, error) {
	if !models.HasPermission(actorRole, models.PermJournalWrite) {
		return nil, ErrAccountingForbidden
	}
	if entry == nil || actorID == uuid.Nil || tenantID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	entry.ID = uuid.Nil
	entry.TenantID = tenantID
	entry.CreatedBy = actorID
	entry.State = models.JournalStateDraft
	if err := entry.ValidateForSubmission(); err != nil {
		return nil, err
	}
	if err := s.journals.CreateWithAudit(ctx, entry, journalCreatedAudit(tenantID, actorID, actorEmail, actorRole, entry)); err != nil {
		return nil, err
	}
	return entry, nil
}

// GetJournalEntry returns a journal and its lines within the authenticated tenant.
func (s *JournalService) GetJournalEntry(ctx context.Context, tenantID, entryID uuid.UUID) (*models.JournalEntry, error) {
	if tenantID == uuid.Nil || entryID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	return s.journals.FindByID(ctx, tenantID, entryID)
}

// SubmitJournalEntry moves a complete draft into the approval queue. The database
// independently checks that its lines remain balanced at commit.
func (s *JournalService) SubmitJournalEntry(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.JournalEntry, error) {
	if s.workflow == nil {
		return nil, ErrWorkflowUnavailable
	}
	return s.transition(ctx, actorID, tenantID, entryID, actorEmail, actorRole,
		models.PermJournalWrite, s.workflow.SubmitJournal)
}

func (s *JournalService) ApproveJournalEntry(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.JournalEntry, error) {
	if s.workflow == nil {
		return nil, ErrWorkflowUnavailable
	}
	return s.transition(ctx, actorID, tenantID, entryID, actorEmail, actorRole,
		models.PermJournalApprove, s.workflow.ApproveJournal)
}

func (s *JournalService) PostJournalEntry(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.JournalEntry, error) {
	if s.workflow == nil {
		return nil, ErrWorkflowUnavailable
	}
	return s.transition(ctx, actorID, tenantID, entryID, actorEmail, actorRole,
		models.PermJournalPost, s.workflow.PostJournal)
}

func (s *JournalService) CancelJournalEntry(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.JournalEntry, error) {
	if s.workflow == nil {
		return nil, ErrWorkflowUnavailable
	}
	return s.transition(ctx, actorID, tenantID, entryID, actorEmail, actorRole,
		models.PermJournalWrite, s.workflow.CancelJournal)
}

func (s *JournalService) transition(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole, permission string,
	transition func(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error),
) (*models.JournalEntry, error) {
	if !models.HasPermission(actorRole, permission) {
		return nil, ErrAccountingForbidden
	}
	if actorID == uuid.Nil || tenantID == uuid.Nil || entryID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	if _, err := transition(ctx, actorID, tenantID, entryID, actorEmail, actorRole); err != nil {
		return nil, err
	}
	return s.journals.FindByID(ctx, tenantID, entryID)
}

func journalCreatedAudit(
	tenantID, actorID uuid.UUID,
	email, role string,
	entry *models.JournalEntry,
) *models.AuditLog {
	debits, credits := entry.CalculateTotals()
	return &models.AuditLog{
		TenantID:     tenantID,
		ActorID:      &actorID,
		ActorEmail:   strings.TrimSpace(email),
		ActorRole:    role,
		EventType:    "ACC.JOURNAL_CREATED",
		ResourceType: "journal_entry",
		ResourceID:   entry.ID.String(),
		Action:       "CREATE",
		Status:       "success",
		Metadata: map[string]any{
			"book_id":       entry.BookID.String(),
			"reference":     entry.Reference,
			"total_debits":  debits.StringFixed(2),
			"total_credits": credits.StringFixed(2),
			"state":         entry.State,
		},
	}
}

var _ JournalStore = (*repository.JournalRepository)(nil)
