package service

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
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
	audit    AuditLogger
}

func NewJournalService(journals JournalStore, workflow JournalApprovalWorkflow, audit ...AuditLogger) *JournalService {
	svc := &JournalService{journals: journals, workflow: workflow}
	if len(audit) > 0 {
		svc.audit = audit[0]
	}
	return svc
}

// CreateJournalEntry creates a balanced draft in the authenticated tenant. Tenant and
// creator IDs come from the authenticated context and are never trusted from the body.
func (s *JournalService) CreateJournalEntry(
	ctx context.Context,
	actorID, tenantID uuid.UUID,
	actorEmail, actorRole string,
	entry *models.JournalEntry,
) (*models.JournalEntry, error) {
	if !middleware.ContextHasPermission(ctx, actorRole, models.PermJournalWrite) {
		return nil, ErrAccountingForbidden
	}
	if entry == nil || actorID == uuid.Nil || tenantID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	entry.ID = uuid.Nil
	entry.TenantID = tenantID
	entry.CreatedBy = actorID
	entry.State = models.JournalStateDraft
	entry.CanPostOnCreate = middleware.ContextHasPermission(ctx, actorRole, models.PermJournalPost)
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
	if !middleware.ContextHasPermission(ctx, actorRole, models.PermJournalPost) {
		return nil, ErrAccountingForbidden
	}
	if actorID == uuid.Nil || tenantID == uuid.Nil || entryID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	// Support direct-post from draft when the branch has disabled require_journal_approval.
	if directPoster, ok := s.journals.(interface {
		DirectPostDraftIfAllowed(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, *models.AuditLog) (bool, error)
	}); ok {
		if entry, err := s.journals.FindByID(ctx, tenantID, entryID); err == nil && entry.State == models.JournalStateDraft {
			audit := journalCreatedAudit(tenantID, actorID, actorEmail, actorRole, entry)
			audit.EventType = "ACC.JOURNAL_POSTED"
			audit.Action = "UPDATE"
			posted, dErr := directPoster.DirectPostDraftIfAllowed(ctx, tenantID, entryID, actorID, audit)
			if dErr != nil {
				return nil, dErr
			}
			if posted {
				return s.journals.FindByID(ctx, tenantID, entryID)
			}
		}
	}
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

// RejectJournalEntry moves a pending_approval journal entry back to draft with a rejection reason.
func (s *JournalService) RejectJournalEntry(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole, reason string,
) (*models.JournalEntry, error) {
	if !middleware.ContextHasPermission(ctx, actorRole, models.PermJournalApprove) {
		return nil, ErrAccountingForbidden
	}
	if actorID == uuid.Nil || tenantID == uuid.Nil || entryID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	rejecter, ok := s.workflow.(interface {
		RejectJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string, string) (*models.ApprovalRequest, error)
	})
	if !ok || rejecter == nil {
		return nil, ErrWorkflowUnavailable
	}
	if _, err := rejecter.RejectJournal(ctx, actorID, tenantID, entryID, actorEmail, actorRole, reason); err != nil {
		return nil, err
	}
	return s.journals.FindByID(ctx, tenantID, entryID)
}

// ReverseJournalEntry creates a balanced draft reversing entry for a posted journal entry.
func (s *JournalService) ReverseJournalEntry(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole string,
) (*models.JournalEntry, error) {
	if !middleware.ContextHasPermission(ctx, actorRole, models.PermJournalWrite) && !middleware.ContextHasPermission(ctx, actorRole, models.PermJournalReverse) {
		return nil, ErrAccountingForbidden
	}
	if actorID == uuid.Nil || tenantID == uuid.Nil || entryID == uuid.Nil {
		return nil, ErrInvalidInput
	}
	orig, err := s.journals.FindByID(ctx, tenantID, entryID)
	if err != nil {
		return nil, err
	}
	if orig.State != models.JournalStatePosted {
		return nil, ErrInvalidJournalState
	}

	reversedLines := make([]models.JournalLineItem, 0, len(orig.LineItems))
	for _, line := range orig.LineItems {
		dc := models.DebitCreditDebit
		if line.DebitCredit == models.DebitCreditDebit {
			dc = models.DebitCreditCredit
		}
		reversedLines = append(reversedLines, models.JournalLineItem{
			AccountID:   line.AccountID,
			Amount:      line.Amount,
			DebitCredit: dc,
			Description: line.Description,
		})
	}

	ref := "REV-" + orig.ID.String()[:8]
	if strings.TrimSpace(orig.Reference) != "" {
		ref = "REV-" + strings.TrimSpace(orig.Reference)
	}
	desc := "Reversal of " + orig.Description
	if len(desc) > 500 {
		desc = desc[:500]
	}

	// Use today's open-period date when reversing an older (potentially locked-period) entry.
	revDate := orig.Date
	today, _ := time.Parse("2006-01-02", models.ColomboBusinessDate(time.Now()))
	if today.After(orig.Date) {
		revDate = today
	}

	reversal := &models.JournalEntry{
		TenantID:    tenantID,
		BookID:      orig.BookID,
		Date:        revDate,
		Reference:   ref,
		Description: desc,
		State:       models.JournalStateDraft,
		CreatedBy:   actorID,
		ReversalOf:  &orig.ID,
		LineItems:   reversedLines,
	}
	audit := journalCreatedAudit(tenantID, actorID, actorEmail, actorRole, reversal)
	audit.EventType = "ACC.JOURNAL_REVERSED"
	if err := s.journals.CreateWithAudit(ctx, reversal, audit); err != nil {
		return nil, err
	}
	return reversal, nil
}

func (s *JournalService) transition(
	ctx context.Context,
	actorID, tenantID, entryID uuid.UUID,
	actorEmail, actorRole, permission string,
	transition func(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error),
) (*models.JournalEntry, error) {
	if !middleware.ContextHasPermission(ctx, actorRole, permission) {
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

func (s *JournalService) logAccountingAudit(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	email, role, eventType string,
	entry *models.JournalEntry,
	action string,
) error {
	if s.audit == nil {
		return nil
	}
	return s.audit.Log(ctx, &models.AuditLog{
		TenantID:     tenantID,
		ActorID:      &actorID,
		ActorEmail:   strings.TrimSpace(email),
		ActorRole:    role,
		EventType:    eventType,
		ResourceType: "journal_entry",
		ResourceID:   entry.ID.String(),
		Action:       action,
		Status:       "success",
		Metadata: map[string]any{
			"book_id":       entry.BookID.String(),
			"reference":     entry.Reference,
			"total_debits":  entry.TotalDebits.StringFixed(2),
			"total_credits": entry.TotalCredits.StringFixed(2),
			"state":         entry.State,
		},
	})
}

var _ JournalStore = (*repository.JournalRepository)(nil)
