package repository_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

type approvalFixture struct {
	tenantID   uuid.UUID
	creatorID  uuid.UUID
	reviewerID uuid.UUID
	entry      *models.JournalEntry
}

func TestJournalApprovalRepositoryKeepsConcurrentTransitionsConsistent(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	fixture := createApprovalFixture(t, ctx, db, "concurrent")
	approvalRepo := repository.NewApprovalRepository(db)
	journalRepo := repository.NewJournalRepository(db)
	approvalService := service.NewApprovalService(approvalRepo)
	journalService := service.NewJournalService(journalRepo, approvalService)

	if _, err := journalService.SubmitJournalEntry(
		ctx, fixture.creatorID, fixture.tenantID, fixture.entry.ID, "creator@example.test", models.RoleBranchAdmin,
	); err != nil {
		t.Fatalf("submit journal: %v", err)
	}

	request, err := approvalRepo.FindByEntity(ctx, fixture.tenantID, "journal_entry", fixture.entry.ID)
	if err != nil {
		t.Fatalf("find submitted approval: %v", err)
	}
	// Business owners approve without posting rights, so the entry stops at "approved".
	results := make(chan error, 2)
	var wait sync.WaitGroup
	wait.Add(2)
	go func() {
		defer wait.Done()
		_, err := approvalService.Approve(ctx, fixture.reviewerID, fixture.tenantID, "reviewer@example.test", models.RoleBusinessOwner, request.ID)
		results <- err
	}()
	go func() {
		defer wait.Done()
		_, err := journalService.ApproveJournalEntry(
			ctx, fixture.reviewerID, fixture.tenantID, fixture.entry.ID, "reviewer@example.test", models.RoleBusinessOwner,
		)
		results <- err
	}()
	wait.Wait()
	close(results)

	successes, conflicts := 0, 0
	for err := range results {
		switch {
		case err == nil:
			successes++
		case errors.Is(err, service.ErrInvalidTransition):
			conflicts++
		default:
			t.Fatalf("unexpected concurrent transition error: %v", err)
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("concurrent transitions had %d successes and %d conflicts, want one each", successes, conflicts)
	}

	updatedJournal, err := journalRepo.FindByID(ctx, fixture.tenantID, fixture.entry.ID)
	if err != nil {
		t.Fatalf("find updated journal: %v", err)
	}
	updatedApproval, err := approvalRepo.FindByID(ctx, fixture.tenantID, request.ID)
	if err != nil {
		t.Fatalf("find updated approval: %v", err)
	}
	if updatedJournal.State != models.JournalStateApproved || updatedApproval.State != models.ApprovalStateApproved {
		t.Fatalf("approved states diverged: journal %q, approval %q", updatedJournal.State, updatedApproval.State)
	}

	var auditCount int
	if err := db.Pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM audit_logs
		WHERE tenant_id = $1 AND resource_id = $2
	`, fixture.tenantID, fixture.entry.ID.String()).Scan(&auditCount); err != nil {
		t.Fatalf("count workflow audit events: %v", err)
	}
	if auditCount != 2 {
		t.Fatalf("workflow audit count = %d, want submit and one approval event", auditCount)
	}
}

func TestJournalApprovalRejectsMissingOrCrossTenantEntry(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	first := createApprovalFixture(t, ctx, db, "first")
	second := createApprovalFixture(t, ctx, db, "second")
	approvalService := service.NewApprovalService(repository.NewApprovalRepository(db))

	for _, entryID := range []uuid.UUID{uuid.New(), second.entry.ID} {
		_, err := approvalService.Submit(
			ctx,
			first.creatorID,
			first.tenantID,
			"creator@example.test",
			models.RoleBranchAdmin,
			service.SubmitApprovalInput{EntityType: "journal_entry", EntityID: entryID},
		)
		if !errors.Is(err, repository.ErrNotFound) {
			t.Fatalf("submit entry %s from another scope returned %v, want not found", entryID, err)
		}
	}
}

func connectWorkflowTestDB(t *testing.T) *database.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect test database: %v", err)
	}
	if err := db.RunMigrations(ctx); err != nil {
		db.Close()
		t.Fatalf("run test database migrations: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func createApprovalFixture(t *testing.T, ctx context.Context, db *database.DB, suffix string) approvalFixture {
	t.Helper()
	tenantID, creatorID, reviewerID := uuid.New(), uuid.New(), uuid.New()
	domain := fmt.Sprintf("approval-%s-%s", suffix, tenantID)
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', $2, $3, 'active')
	`, tenantID, "Approval Test "+suffix, domain); err != nil {
		t.Fatalf("create tenant fixture: %v", err)
	}
	for i, userID := range []uuid.UUID{creatorID, reviewerID} {
		if _, err := db.Pool.Exec(ctx, `
			INSERT INTO users (id, tenant_id, email, password_hash, role, status)
			VALUES ($1, $2, $3, 'test-hash', $4, 'active')
		`, userID, tenantID, fmt.Sprintf("approval-%s-%d@example.test", tenantID, i), models.RoleBranchAdmin); err != nil {
			t.Fatalf("create user fixture: %v", err)
		}
	}
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		// Audited fixtures must survive until the disposable test database is removed.
		// Deleting their users or tenants would mutate append-only audit history.
		var hasAudit bool
		if err := db.Pool.QueryRow(cleanupCtx, "SELECT EXISTS (SELECT 1 FROM audit_logs WHERE tenant_id = $1)", tenantID).Scan(&hasAudit); err != nil {
			t.Errorf("check fixture audit history: %v", err)
			return
		}
		if hasAudit {
			return
		}
		for _, query := range []string{
			"DELETE FROM approval_requests WHERE tenant_id = $1",
			"DELETE FROM journal_entries WHERE tenant_id = $1",
			"DELETE FROM accounts WHERE tenant_id = $1",
		} {
			if _, err := db.Pool.Exec(cleanupCtx, query, tenantID); err != nil {
				t.Errorf("clean up workflow fixture: %v", err)
			}
		}
		if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM users WHERE tenant_id = $1", tenantID); err != nil {
			t.Errorf("clean up workflow users: %v", err)
		}
		if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM tenants WHERE id = $1", tenantID); err != nil {
			t.Errorf("clean up workflow tenant: %v", err)
		}
	})

	var bookID, chartDebitID, chartCreditID, debitAccountID, creditAccountID uuid.UUID
	if err := db.Pool.QueryRow(ctx, `
		INSERT INTO accounting_books (tenant_id, book_type, name)
		VALUES ($1, 'cash', $2) RETURNING id
	`, tenantID, "Approval Test Book "+suffix).Scan(&bookID); err != nil {
		t.Fatalf("create accounting book: %v", err)
	}
	if err := db.Pool.QueryRow(ctx, `
		INSERT INTO chart_of_accounts (tenant_id, code, name, type)
		VALUES ($1, 'test-debit', 'Test Debit', 'asset') RETURNING id
	`, tenantID).Scan(&chartDebitID); err != nil {
		t.Fatalf("create debit chart account: %v", err)
	}
	if err := db.Pool.QueryRow(ctx, `
		INSERT INTO chart_of_accounts (tenant_id, code, name, type)
		VALUES ($1, 'test-credit', 'Test Credit', 'income') RETURNING id
	`, tenantID).Scan(&chartCreditID); err != nil {
		t.Fatalf("create credit chart account: %v", err)
	}
	if err := db.Pool.QueryRow(ctx, `
		INSERT INTO accounts (tenant_id, chart_account_id, account_code, name)
		VALUES ($1, $2, 'test-debit', 'Test Debit') RETURNING id
	`, tenantID, chartDebitID).Scan(&debitAccountID); err != nil {
		t.Fatalf("create debit account: %v", err)
	}
	if err := db.Pool.QueryRow(ctx, `
		INSERT INTO accounts (tenant_id, chart_account_id, account_code, name)
		VALUES ($1, $2, 'test-credit', 'Test Credit') RETURNING id
	`, tenantID, chartCreditID).Scan(&creditAccountID); err != nil {
		t.Fatalf("create credit account: %v", err)
	}

	entry := &models.JournalEntry{
		TenantID:    tenantID,
		BookID:      bookID,
		Date:        time.Now().UTC(),
		Description: "Approval integration test",
		CreatedBy:   creatorID,
		LineItems: []models.JournalLineItem{
			{AccountID: debitAccountID, Amount: decimal.NewFromInt(100), DebitCredit: models.DebitCreditDebit},
			{AccountID: creditAccountID, Amount: decimal.NewFromInt(100), DebitCredit: models.DebitCreditCredit},
		},
	}
	if err := repository.NewJournalRepository(db).Create(ctx, entry); err != nil {
		t.Fatalf("create journal fixture: %v", err)
	}
	return approvalFixture{tenantID: tenantID, creatorID: creatorID, reviewerID: reviewerID, entry: entry}
}
