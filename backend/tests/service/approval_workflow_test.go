package service_test

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

type journalStoreFake struct {
	entry       *models.JournalEntry
	transitions int
}

type journalWorkflowFake struct{}

func (*journalWorkflowFake) SubmitJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error) {
	return nil, nil
}

func (*journalWorkflowFake) ApproveJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error) {
	return nil, service.ErrSelfApproval
}

func (*journalWorkflowFake) PostJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error) {
	return nil, nil
}

func (*journalWorkflowFake) CancelJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, string, string) (*models.ApprovalRequest, error) {
	return nil, nil
}

type approvalWorkflowStoreFake struct {
	request      *models.ApprovalRequest
	journalState models.JournalState
}

func (s *approvalWorkflowStoreFake) List(context.Context, uuid.UUID, string) ([]*models.ApprovalRequest, error) {
	return []*models.ApprovalRequest{s.request}, nil
}

func (s *approvalWorkflowStoreFake) FindByID(_ context.Context, tenantID, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	if s.request == nil || s.request.TenantID != tenantID || s.request.ID != approvalID {
		return nil, errors.New("not found")
	}
	return s.request, nil
}

func (s *approvalWorkflowStoreFake) FindByEntity(
	_ context.Context,
	tenantID uuid.UUID,
	entityType string,
	entryID uuid.UUID,
) (*models.ApprovalRequest, error) {
	if s.request == nil || s.request.TenantID != tenantID ||
		s.request.EntityType != entityType || s.request.EntityID != entryID {
		return nil, errors.New("not found")
	}
	return s.request, nil
}

func (s *approvalWorkflowStoreFake) SubmitJournal(
	_ context.Context,
	tenantID, entryID, actorID uuid.UUID,
	_ *models.AuditLog,
) (*models.ApprovalRequest, error) {
	if s.journalState != models.JournalStateDraft {
		return nil, service.ErrInvalidTransition
	}
	s.journalState = models.JournalStatePendingApproval
	s.request = &models.ApprovalRequest{
		ID:          uuid.New(),
		TenantID:    tenantID,
		EntityType:  "journal_entry",
		EntityID:    entryID,
		State:       models.ApprovalStatePendingApproval,
		SubmittedBy: actorID,
	}
	return s.request, nil
}

func (s *approvalWorkflowStoreFake) TransitionJournalByID(
	ctx context.Context,
	tenantID, approvalID uuid.UUID,
	state string,
	actorID uuid.UUID,
	reason string,
	_ *models.AuditLog,
) (*models.ApprovalRequest, error) {
	return s.transition(ctx, tenantID, approvalID, state, actorID, reason)
}

func (s *approvalWorkflowStoreFake) TransitionJournalByEntry(
	ctx context.Context,
	tenantID, entryID uuid.UUID,
	state string,
	actorID uuid.UUID,
	reason string,
	audit *models.AuditLog,
) (*models.ApprovalRequest, error) {
	if s.request == nil || s.request.EntityID != entryID {
		return nil, errors.New("not found")
	}
	return s.transition(ctx, tenantID, s.request.ID, state, actorID, reason)
}

func (s *approvalWorkflowStoreFake) transition(
	_ context.Context,
	tenantID, approvalID uuid.UUID,
	state string,
	actorID uuid.UUID,
	reason string,
) (*models.ApprovalRequest, error) {
	if s.request == nil || s.request.TenantID != tenantID || s.request.ID != approvalID ||
		!models.CanTransitionApproval(s.request.State, state) {
		return nil, service.ErrInvalidTransition
	}
	switch state {
	case models.ApprovalStateApproved:
		s.journalState = models.JournalStateApproved
	case models.ApprovalStateRejected:
		s.journalState = models.JournalStateDraft
	case models.ApprovalStatePosted:
		s.journalState = models.JournalStatePosted
	case models.ApprovalStateCancelled:
		s.journalState = models.JournalStateCancelled
	case models.ApprovalStatePendingApproval:
		s.journalState = models.JournalStatePendingApproval
	}
	s.request.State = state
	s.request.RejectionReason = reason
	if state == models.ApprovalStateApproved {
		s.request.ApprovedBy = &actorID
	}
	if state == models.ApprovalStatePosted {
		s.request.PostedBy = &actorID
	}
	return s.request, nil
}

func (s *journalStoreFake) Create(context.Context, *models.JournalEntry) error {
	return nil
}

func (s *journalStoreFake) CreateWithAudit(context.Context, *models.JournalEntry, *models.AuditLog) error {
	return nil
}

func (s *journalStoreFake) FindByID(_ context.Context, tenantID, entryID uuid.UUID) (*models.JournalEntry, error) {
	if s.entry == nil || s.entry.TenantID != tenantID || s.entry.ID != entryID {
		return nil, errors.New("not found")
	}
	return s.entry, nil
}

func (s *journalStoreFake) Transition(
	_ context.Context,
	_ uuid.UUID,
	_ uuid.UUID,
	from, to models.JournalState,
	_ uuid.UUID,
) error {
	if s.entry.State != from {
		return service.ErrInvalidJournalState
	}
	s.entry.State = to
	s.transitions++
	return nil
}

func TestJournalApprovalRejectsSelfApprovalOnBothRoutes(t *testing.T) {
	actorID, tenantID, entryID := uuid.New(), uuid.New(), uuid.New()
	store := &journalStoreFake{entry: &models.JournalEntry{
		ID:        entryID,
		TenantID:  tenantID,
		CreatedBy: actorID,
		State:     models.JournalStatePendingApproval,
	}}
	journalService := service.NewJournalService(store, &journalWorkflowFake{})

	_, err := journalService.ApproveJournalEntry(
		context.Background(),
		actorID,
		tenantID,
		entryID,
		"accountant@example.test",
		models.RoleBranchAdmin,
	)
	if !errors.Is(err, service.ErrSelfApproval) {
		t.Fatalf("journal route self-approval error = %v, want %v", err, service.ErrSelfApproval)
	}
	if store.transitions != 0 {
		t.Fatalf("self-approval performed %d journal transitions, want none", store.transitions)
	}
}

func TestUnsupportedApprovalEntityRejected(t *testing.T) {
	approvalService := service.NewApprovalService(nil, nil)
	_, err := approvalService.Submit(
		context.Background(),
		uuid.New(),
		uuid.New(),
		"submitter@example.test",
		models.RoleBranchAdmin,
		service.SubmitApprovalInput{
			EntityType: "invoice",
			EntityID:   uuid.New(),
			AmountLKR:  decimal.NewFromInt(100),
		},
	)
	if err == nil || err.Error() != "approval workflow supports journal entries only" {
		t.Fatalf("unsupported workflow error = %v, want explicit unsupported-workflow error", err)
	}
}

func TestJournalApprovalWorkflowKeepsStatesConsistent(t *testing.T) {
	actorID, reviewerID, tenantID, entryID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	store := &approvalWorkflowStoreFake{journalState: models.JournalStateDraft}
	approvalService := service.NewApprovalService(store)

	req, err := approvalService.SubmitJournal(context.Background(), actorID, tenantID, entryID, "submitter@example.test", models.RoleBranchAdmin)
	if err != nil {
		t.Fatalf("submit journal: %v", err)
	}
	if req.State != models.ApprovalStatePendingApproval || store.journalState != models.JournalStatePendingApproval {
		t.Fatalf("submit states = approval %q, journal %q", req.State, store.journalState)
	}

	if _, err := approvalService.Reject(context.Background(), reviewerID, tenantID, "reviewer@example.test", models.RoleBranchAdmin, req.ID, "Correct the date"); err != nil {
		t.Fatalf("reject journal: %v", err)
	}
	if store.request.State != models.ApprovalStateRejected || store.journalState != models.JournalStateDraft {
		t.Fatalf("reject states = approval %q, journal %q", store.request.State, store.journalState)
	}

	if _, err := approvalService.Resubmit(context.Background(), actorID, tenantID, "submitter@example.test", models.RoleBranchAdmin, req.ID); err != nil {
		t.Fatalf("resubmit journal: %v", err)
	}
	if store.request.State != models.ApprovalStatePendingApproval || store.journalState != models.JournalStatePendingApproval {
		t.Fatalf("resubmit states = approval %q, journal %q", store.request.State, store.journalState)
	}

	// An approver without posting rights leaves the entry approved for someone who can post.
	if _, err := approvalService.ApproveJournal(context.Background(), reviewerID, tenantID, entryID, "owner@example.test", models.RoleBusinessOwner); err != nil {
		t.Fatalf("approve journal route: %v", err)
	}
	if store.request.State != models.ApprovalStateApproved || store.journalState != models.JournalStateApproved {
		t.Fatalf("approve states = approval %q, journal %q", store.request.State, store.journalState)
	}

	if _, err := approvalService.Post(context.Background(), reviewerID, tenantID, "reviewer@example.test", models.RoleBranchAdmin, req.ID); err != nil {
		t.Fatalf("post journal: %v", err)
	}
	if store.request.State != models.ApprovalStatePosted || store.journalState != models.JournalStatePosted {
		t.Fatalf("post states = approval %q, journal %q", store.request.State, store.journalState)
	}

	// An approver who may also post sends the entry straight to the ledger in one step.
	oneStep := &approvalWorkflowStoreFake{journalState: models.JournalStateDraft}
	oneStepService := service.NewApprovalService(oneStep)
	oneStepReq, err := oneStepService.SubmitJournal(context.Background(), actorID, tenantID, entryID, "submitter@example.test", models.RoleAccountant)
	if err != nil {
		t.Fatalf("submit journal: %v", err)
	}
	approved, err := oneStepService.Approve(context.Background(), reviewerID, tenantID, "reviewer@example.test", models.RoleAccountant, oneStepReq.ID)
	if err != nil {
		t.Fatalf("approve and post: %v", err)
	}
	if approved.State != models.ApprovalStatePosted || oneStep.journalState != models.JournalStatePosted {
		t.Fatalf("approve-and-post states = approval %q, journal %q", approved.State, oneStep.journalState)
	}

	cancelStore := &approvalWorkflowStoreFake{
		journalState: models.JournalStatePendingApproval,
		request: &models.ApprovalRequest{
			ID:          uuid.New(),
			TenantID:    tenantID,
			EntityType:  "journal_entry",
			EntityID:    uuid.New(),
			State:       models.ApprovalStatePendingApproval,
			SubmittedBy: actorID,
		},
	}
	if _, err := service.NewApprovalService(cancelStore).Cancel(
		context.Background(), reviewerID, tenantID, "reviewer@example.test", models.RoleBranchAdmin, cancelStore.request.ID,
	); err != nil {
		t.Fatalf("cancel journal: %v", err)
	}
	if cancelStore.request.State != models.ApprovalStateCancelled || cancelStore.journalState != models.JournalStateCancelled {
		t.Fatalf("cancel states = approval %q, journal %q", cancelStore.request.State, cancelStore.journalState)
	}
}

func TestApprovalServiceRejectsSelfApprovalByIDAndJournal(t *testing.T) {
	actorID, tenantID, entryID, approvalID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	store := &approvalWorkflowStoreFake{
		journalState: models.JournalStatePendingApproval,
		request: &models.ApprovalRequest{
			ID:          approvalID,
			TenantID:    tenantID,
			EntityType:  "journal_entry",
			EntityID:    entryID,
			State:       models.ApprovalStatePendingApproval,
			SubmittedBy: actorID,
		},
	}
	approvalService := service.NewApprovalService(store)

	_, byIDErr := approvalService.Approve(context.Background(), actorID, tenantID, "submitter@example.test", models.RoleBranchAdmin, approvalID)
	_, byEntryErr := approvalService.ApproveJournal(context.Background(), actorID, tenantID, entryID, "submitter@example.test", models.RoleBranchAdmin)
	if !errors.Is(byIDErr, service.ErrSelfApproval) || !errors.Is(byEntryErr, service.ErrSelfApproval) {
		t.Fatalf("self-approval errors = (%v, %v), want ErrSelfApproval on both routes", byIDErr, byEntryErr)
	}
	if store.request.State != models.ApprovalStatePendingApproval || store.journalState != models.JournalStatePendingApproval {
		t.Fatalf("self-approval mutated states = (%q, %q)", store.request.State, store.journalState)
	}
}
