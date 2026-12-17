package repository_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

func TestDailyCashOpeningWorkflow(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "daily-opening")
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on Hand',opening_balance=1000 WHERE id=$1`, f.entry.LineItems[0].AccountID); err != nil {
		t.Fatal(err)
	}
	repo := repository.NewWorkspaceRepository(db)
	actor := &models.AuditLog{ActorEmail: "opening@example.test", ActorRole: string(models.RoleBranchAdmin)}
	input := func(date, count, notes string) models.SubmitDailyCashOpeningInput {
		return models.SubmitDailyCashOpeningInput{OpenDate: date, CountedCash: count, Notes: notes}
	}
	summary, err := repo.GetDailyCashOpening(ctx, f.tenantID, "2026-01-02")
	if err != nil || summary.ExpectedCash != "1000.00" {
		t.Fatalf("initial summary=%+v err=%v", summary, err)
	}

	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-02", "950.00", ""), actor); !errors.Is(err, repository.ErrCashOpeningNoteRequired) {
		t.Fatalf("missing note: %v", err)
	}
	// A failed audit rolls the opening back.
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-02", "1000.00", ""), nil); err == nil {
		t.Fatal("missing audit accepted")
	}
	summary, err = repo.GetDailyCashOpening(ctx, f.tenantID, "2026-01-02")
	if err != nil || summary.Current != nil {
		t.Fatalf("failed write persisted: %+v %v", summary, err)
	}

	record, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-02", "950.00", "Morning count is short"), actor)
	if err != nil {
		t.Fatal(err)
	}
	if record.Status != "pending_approval" || record.Variance != "-50.00" {
		t.Fatalf("wrong discrepancy: %+v", record)
	}
	if _, err := repo.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: "2026-01-02", CountedCash: "1000.00"}); err == nil {
		t.Fatal("closed day with unresolved opening")
	}
	if _, err := repo.ReviewDailyCashOpening(ctx, f.tenantID, f.creatorID, record.ID, true, actor); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("self review: %v", err)
	}
	other := createApprovalFixture(t, ctx, db, "other-opening")
	if _, err := repo.ReviewDailyCashOpening(ctx, other.tenantID, other.reviewerID, record.ID, true, actor); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("cross tenant review: %v", err)
	}
	if _, err := repo.ReviewDailyCashOpening(ctx, f.tenantID, f.reviewerID, record.ID, false, actor); err != nil {
		t.Fatal(err)
	}
	record, err = repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-02", "975.00", "Recount still short"), actor)
	if err != nil {
		t.Fatal(err)
	}
	record, err = repo.ReviewDailyCashOpening(ctx, f.tenantID, f.reviewerID, record.ID, true, actor)
	if err != nil || record.Status != "confirmed" {
		t.Fatalf("review: %+v %v", record, err)
	}
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-02", "975.00", ""), actor); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("duplicate: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE daily_cash_openings SET counted_cash=0 WHERE id=$1`, record.ID); err == nil {
		t.Fatal("confirmed count mutated")
	}
	// Neither opening nor approval posts any journal or changes account balances.
	var balance string
	var posted int
	if err := db.Pool.QueryRow(ctx, `SELECT opening_balance::text FROM accounts WHERE id=$1`, f.entry.LineItems[0].AccountID).Scan(&balance); err != nil {
		t.Fatal(err)
	}
	if err := db.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM journal_entries WHERE tenant_id=$1 AND state='posted'`, f.tenantID).Scan(&posted); err != nil {
		t.Fatal(err)
	}
	if balance != "1000.00" || posted != 0 {
		t.Fatalf("opening changed ledger: %s, %d posted", balance, posted)
	}
	var audits int
	if err := db.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE tenant_id=$1 AND resource_type='daily_cash_opening'`, f.tenantID).Scan(&audits); err != nil {
		t.Fatal(err)
	}
	if audits != 4 {
		t.Fatalf("audit events=%d want 4", audits)
	}

	// Concurrent starts serialize; exactly one succeeds and writes an audit.
	var wg sync.WaitGroup
	results := make(chan error, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-03", "1000.00", ""), actor)
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	successes, conflicts := 0, 0
	for err := range results {
		if err == nil {
			successes++
		} else if errors.Is(err, repository.ErrConflict) {
			conflicts++
		} else {
			t.Fatal(err)
		}
	}
	if successes != 1 || conflicts != 1 {
		t.Fatalf("starts=%d conflicts=%d", successes, conflicts)
	}

	// A closed day blocks a new opening; legacy day-end without an opening remains supported.
	if _, err := repo.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: "2026-01-04", CountedCash: "1000.00"}); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-04", "1000.00", ""), actor); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("closed day accepted opening: %v", err)
	}

	// Runtime role is fail-closed without tenant context and cannot read other tenants.
	if dsn := os.Getenv("TEST_RUNTIME_DATABASE_URL"); dsn != "" {
		runtimeDB, err := database.Connect(ctx, dsn)
		if err != nil {
			t.Fatal(err)
		}
		defer runtimeDB.Close()
		var canDelete bool
		if err := runtimeDB.Pool.QueryRow(ctx, `SELECT has_table_privilege(current_user, 'daily_cash_openings', 'DELETE')`).Scan(&canDelete); err != nil || canDelete {
			t.Fatalf("runtime delete privilege=%t err=%v", canDelete, err)
		}
		var n int
		if err := runtimeDB.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM daily_cash_openings`).Scan(&n); err != nil || n != 0 {
			t.Fatalf("unscoped RLS count=%d err=%v", n, err)
		}
		if err := runtimeDB.WithTenantTx(ctx, other.tenantID, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `SELECT COUNT(*) FROM daily_cash_openings WHERE id=$1`, record.ID).Scan(&n)
		}); err != nil || n != 0 {
			t.Fatalf("cross tenant RLS count=%d err=%v", n, err)
		}
		runtimeRepo := repository.NewWorkspaceRepository(runtimeDB)
		if _, err := runtimeRepo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, input("2026-01-05", "1000.00", ""), actor); err != nil {
			t.Fatalf("runtime submit: %v", err)
		}
	}
}

func TestDailyCashOpeningUsesHistoricalPostedCashAcrossBooks(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "opening-history")
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on Hand',opening_balance=200 WHERE id=$1`, f.entry.LineItems[0].AccountID); err != nil {
		t.Fatal(err)
	}
	var book uuid.UUID
	if err := db.Pool.QueryRow(ctx, `INSERT INTO accounting_books (tenant_id,book_type,name) VALUES ($1,'sales','Sales') RETURNING id`, f.tenantID).Scan(&book); err != nil {
		t.Fatal(err)
	}
	// Reuse the balanced draft but post it in the sales book before the selected day.
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET entry_date='2026-01-01',book_id=$2,state='posted' WHERE id=$1`, f.entry.ID, book); err != nil {
		t.Fatal(err)
	}
	for date, want := range map[string]string{"2025-12-31": "200.00", "2026-01-01": "200.00", "2026-01-02": "300.00"} {
		summary, err := repository.NewWorkspaceRepository(db).GetDailyCashOpening(ctx, f.tenantID, date)
		if err != nil {
			t.Fatal(err)
		}
		got, err := decimal.NewFromString(summary.ExpectedCash)
		if err != nil || !got.Equal(decimal.RequireFromString(want)) {
			t.Fatalf("%s opening=%s want %s", date, summary.ExpectedCash, want)
		}
	}
	// Keep immutable fixtures in the disposable database.
	if _, err := db.Pool.Exec(ctx, `INSERT INTO audit_logs (tenant_id,event_type,resource_type,resource_id,action,status) VALUES ($1,'TEST.FIXTURE','daily_cash_opening',$2,'READ','success')`, f.tenantID, f.entry.ID.String()); err != nil {
		t.Fatal(err)
	}
}
