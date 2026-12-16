package repository_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

func TestAuditRepositoryListsOnlyAuthenticatedTenantHierarchy(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	rootID, businessID, branchID, unrelatedID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	tenantRows := []struct {
		id         uuid.UUID
		parentID   *uuid.UUID
		tenantType string
	}{
		{id: rootID, tenantType: "firm"},
		{id: businessID, parentID: &rootID, tenantType: "business"},
		{id: branchID, parentID: &businessID, tenantType: "branch"},
		{id: unrelatedID, tenantType: "firm"},
	}
	for _, row := range tenantRows {
		if _, err := db.Pool.Exec(ctx, `
			INSERT INTO tenants (id, type, name, domain, status, parent_id)
			VALUES ($1, $2, $3, $4, 'active', $5)
		`, row.id, row.tenantType, "Audit scope "+row.tenantType, "audit-"+row.id.String(),
			row.parentID); err != nil {
			t.Fatalf("create audit scope tenant %s: %v", row.id, err)
		}
	}
	t.Cleanup(func() {
		_, _ = db.Pool.Exec(context.Background(), "DELETE FROM tenants WHERE id = ANY($1::uuid[])", []uuid.UUID{rootID, unrelatedID})
	})

	auditRepo := repository.NewAuditRepository(db)
	for _, tenantID := range []uuid.UUID{rootID, businessID, branchID, unrelatedID} {
		if err := auditRepo.Append(ctx, &models.AuditLog{
			TenantID: tenantID, EventType: "AUDIT.SCOPE_TEST", ResourceType: "tenant",
			ResourceID: tenantID.String(), Action: "READ", Status: "success",
		}); err != nil {
			t.Fatalf("append audit event for %s: %v", tenantID, err)
		}
	}

	audit := service.NewAuditService(auditRepo, repository.NewAuthRepository(db))
	logs, err := audit.ListForActor(ctx, rootID, models.AuditFilter{Limit: 200})
	if err != nil {
		t.Fatalf("list hierarchy audit logs: %v", err)
	}
	got := make(map[uuid.UUID]bool, len(logs))
	for _, log := range logs {
		got[log.TenantID] = true
	}
	for _, tenantID := range []uuid.UUID{rootID, businessID, branchID} {
		if !got[tenantID] {
			t.Errorf("missing authorized hierarchy audit event for tenant %s", tenantID)
		}
	}
	if got[unrelatedID] {
		t.Errorf("included audit event from unrelated tenant %s", unrelatedID)
	}
}

func TestJournalAuditFailureRollsBackTransition(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createApprovalFixture(t, ctx, db, "audit-rollback")
	approvalRepo := repository.NewApprovalRepository(db)
	journalService := service.NewJournalService(
		repository.NewJournalRepository(db), service.NewApprovalService(approvalRepo),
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

func TestJournalAuditFailureRollsBackCreation(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createApprovalFixture(t, ctx, db, "audit-create-rollback")

	entry := *fixture.entry
	entry.LineItems = append([]models.JournalLineItem(nil), fixture.entry.LineItems...)
	audit := &models.AuditLog{
		TenantID:     fixture.tenantID,
		EventType:    "ACC.JOURNAL_CREATED",
		ActorID:      &fixture.creatorID,
		ResourceType: "journal_entry",
		Action:       "invalid-action",
		Status:       "success",
	}
	if err := repository.NewJournalRepository(db).CreateWithAudit(ctx, &entry, audit); err == nil {
		t.Fatal("journal creation succeeded despite audit persistence failure")
	}

	if _, err := repository.NewJournalRepository(db).FindByID(ctx, fixture.tenantID, entry.ID); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("journal persisted after audit failure: find error = %v, want not found", err)
	}
}

func TestJournalWorkflowAuditActionsUseUppercaseVocabulary(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createApprovalFixture(t, ctx, db, "audit-actions")
	approvalRepo := repository.NewApprovalRepository(db)
	journalService := service.NewJournalService(
		repository.NewJournalRepository(db), service.NewApprovalService(approvalRepo),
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

func TestPlatformEventsIncludeIndependentFirms(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	repo := repository.NewAuditRepository(db)
	owner, firm, other := uuid.New(), uuid.New(), uuid.New()
	email := owner.String() + "@example.test"
	for _, id := range []uuid.UUID{owner, firm, other} {
		kind := "firm"
		if id == owner {
			kind = "owner"
		}
		if _, err := db.Pool.Exec(ctx, `INSERT INTO tenants(id,type,name) VALUES ($1,$2,$3)`, id, kind, id.String()); err != nil {
			t.Fatal(err)
		}
		if err := repo.Append(ctx, &models.AuditLog{TenantID: id, EventType: "AUTH.PASSWORD_RESET", ActorEmail: email, ResourceType: "users", Action: "UPDATE", Status: "success", Metadata: map[string]any{"private": "omit"}}); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		root uuid.UUID
		firm string
		want int
	}{{owner, "", 3}, {owner, firm.String(), 1}, {firm, "", 0}} {
		count := 0
		err := repo.PlatformEvents(ctx, tc.root, models.PlatformAuditFilter{Actor: email, Event: "password_reset", Firm: tc.firm, Limit: 10}, func(a models.AuditLog) error {
			if a.Metadata != nil || a.TenantName == "" {
				t.Fatal("unexpected display fields")
			}
			count++
			return nil
		})
		if err != nil || count != tc.want {
			t.Fatalf("got %d, want %d: %v", count, tc.want, err)
		}
	}
}

func TestPlatformLoginCountryHistory(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createApprovalFixture(t, ctx, db, "audit-country")
	owner := uuid.New()
	if _, err := db.Pool.Exec(ctx, `INSERT INTO tenants(id,type,name) VALUES ($1,'owner','Platform')`, owner); err != nil {
		t.Fatal(err)
	}
	repo := repository.NewAuditRepository(db)
	for _, country := range []string{"LK", "DE", "GB"} {
		entry := &models.AuditLog{TenantID: fixture.tenantID, ActorID: &fixture.creatorID, EventType: "AUTH.LOGIN", ResourceType: "users", Action: "LOGIN", Status: "success"}
		if country == "DE" {
			entry.EventType = "AUTH.LOGIN_FAILED"
			entry.Status = "failed"
		}
		if err := repo.Append(models.WithAuditClient(ctx, "8.8.8.8", "test", country), entry); err != nil {
			t.Fatal(err)
		}
	}
	count := 0
	err := repo.PlatformEvents(ctx, owner, models.PlatformAuditFilter{Actor: fixture.creatorID.String(), Country: "GB"}, func(a models.AuditLog) error {
		count++
		if a.Country != "GB" || a.PreviousCountry != "LK" {
			t.Errorf("unexpected history %q %q", a.Country, a.PreviousCountry)
		}
		return nil
	})
	if err != nil || count != 1 {
		t.Fatalf("got %d events: %v", count, err)
	}
}
