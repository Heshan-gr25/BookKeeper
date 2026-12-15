package repository_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

func TestJournalAuditFailureRollsBackTransition(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createApprovalFixture(t, ctx, db, "audit-rollback")
	approvalRepo := repository.NewApprovalRepository(db)
	journalService := service.NewJournalService(
		repository.NewJournalRepository(db), nil, service.NewApprovalService(approvalRepo),
	)
	if _, err := journalService.SubmitJournalEntry(
		ctx, fixture.creatorID, fixture.tenantID, fixture.entry.ID, "creator@example.test", models.RoleBranchAdmin,
	); err != nil {
		t.Fatalf("submit journal: %v", err)
	}
	request, err := approvalRepo.FindByEntity(ctx, fixture.tenantID, "journal_entry", fixture.entry.ID)
	if err != nil {
		t.Fatalf("find submitted approval: %v", err)
	}

	audit := &models.AuditLog{
		TenantID:     fixture.tenantID,
		EventType:    "ACC.JOURNAL_APPROVED",
		ActorID:      &fixture.reviewerID,
		ResourceType: "journal_entry",
		ResourceID:   fixture.entry.ID.String(),
		Action:       "invalid-action",
		Status:       "success",
	}
	if _, err := approvalRepo.TransitionJournalByID(
		ctx, fixture.tenantID, request.ID, models.ApprovalStateApproved, fixture.reviewerID, "", audit,
	); err == nil {
		t.Fatal("transition succeeded despite audit persistence failure")
	}

	journal, err := repository.NewJournalRepository(db).FindByID(ctx, fixture.tenantID, fixture.entry.ID)
	if err != nil {
		t.Fatalf("find journal after failed transition: %v", err)
	}
	approval, err := approvalRepo.FindByID(ctx, fixture.tenantID, request.ID)
	if err != nil {
		t.Fatalf("find approval after failed transition: %v", err)
	}
	if journal.State != models.JournalStatePendingApproval || approval.State != models.ApprovalStatePendingApproval {
		t.Fatalf("failed audit left partial state: journal %q, approval %q", journal.State, approval.State)
	}
}

func TestJournalWorkflowAuditActionsUseUppercaseVocabulary(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createApprovalFixture(t, ctx, db, "audit-actions")
	approvalRepo := repository.NewApprovalRepository(db)
	journalService := service.NewJournalService(
		repository.NewJournalRepository(db), nil, service.NewApprovalService(approvalRepo),
	)
	if _, err := journalService.SubmitJournalEntry(
		ctx, fixture.creatorID, fixture.tenantID, fixture.entry.ID, "creator@example.test", models.RoleBranchAdmin,
	); err != nil {
		t.Fatalf("submit journal: %v", err)
	}
	request, err := approvalRepo.FindByEntity(ctx, fixture.tenantID, "journal_entry", fixture.entry.ID)
	if err != nil {
		t.Fatalf("find submitted approval: %v", err)
	}
	if _, err := service.NewApprovalService(approvalRepo).Approve(
		ctx, fixture.reviewerID, fixture.tenantID, "reviewer@example.test", models.RoleBranchAdmin, request.ID,
	); err != nil {
		t.Fatalf("approve journal: %v", err)
	}

	rows, err := db.Pool.Query(ctx, `
		SELECT action FROM audit_logs
		WHERE tenant_id = $1 AND resource_id = $2
	`, fixture.tenantID, fixture.entry.ID.String())
	if err != nil {
		t.Fatalf("query workflow audit actions: %v", err)
	}
	defer rows.Close()
	actions := make(map[string]bool)
	for rows.Next() {
		var action string
		if err := rows.Scan(&action); err != nil {
			t.Fatalf("scan workflow audit action: %v", err)
		}
		if action != strings.ToUpper(action) {
			t.Errorf("audit action %q is not uppercase", action)
		}
		actions[action] = true
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("read workflow audit actions: %v", err)
	}
	for _, action := range []string{"SUBMIT", "APPROVE"} {
		if !actions[action] {
			t.Errorf("workflow audit action %q not found in %v", action, actions)
		}
	}
}
