package repository_test

import (
	"context"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/shopspring/decimal"
)

func TestDailyDrawerStartsFromEnteredCashWithoutLedgerChange(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "drawer-opening")
	cashID := f.entry.LineItems[0].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on Hand',opening_balance=0 WHERE id=$1`, cashID); err != nil {
		t.Fatal(err)
	}
	repo := repository.NewWorkspaceRepository(db)
	opening, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-02", CountedCash: "5000.01"}, &models.AuditLog{ActorRole: string(models.RoleCashier), ActorEmail: "cashier@example.test"})
	if err != nil || opening.Status != "confirmed" {
		t.Fatalf("save daily cash %+v %v", opening, err)
	}
	assertSummary := func(date, amount, source string) {
		t.Helper()
		s, err := repo.GetDailyCloseSummary(ctx, f.tenantID, date)
		if err != nil {
			t.Fatal(err)
		}
		if s.ExpectedCash != amount || s.OpeningSource != source {
			t.Fatalf("date=%s expected %s/%s got %+v", date, amount, source, s)
		}
	}
	assertSummary("2026-01-02", "5000.01", "drawer")
	// A receipt of 100.02 and payment of 20.01 affect today's drawer exactly once.
	date, _ := time.Parse("2006-01-02", "2026-01-02")
	for _, movement := range []struct {
		amount string
		out    bool
	}{{"100.02", false}, {"20.01", true}} {
		debit, credit := cashID, f.entry.LineItems[1].AccountID
		if movement.out {
			debit, credit = credit, debit
		}
		entry := &models.JournalEntry{TenantID: f.tenantID, BookID: f.entry.BookID, Date: date, Description: "Daily drawer movement", CreatedBy: f.creatorID, LineItems: []models.JournalLineItem{{AccountID: debit, Amount: decimal.RequireFromString(movement.amount), DebitCredit: models.DebitCreditDebit}, {AccountID: credit, Amount: decimal.RequireFromString(movement.amount), DebitCredit: models.DebitCreditCredit}}}
		if err := repository.NewJournalRepository(db).Create(ctx, entry); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET state='posted' WHERE id=$1`, entry.ID); err != nil {
			t.Fatal(err)
		}
	}
	assertSummary("2026-01-02", "5080.02", "drawer")
	// Ledger is only 80.01; the daily float is neither income nor another GL deposit.
	var ledgerOpening string
	if err := db.Pool.QueryRow(ctx, `SELECT opening_balance::text FROM accounts WHERE id=$1`, cashID).Scan(&ledgerOpening); err != nil || ledgerOpening != "0.00" {
		t.Fatalf("ledger overwritten: %s %v", ledgerOpening, err)
	}
	assertSummary("2026-01-03", "80.01", "ledger")
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-03", CountedCash: "3000.00"}, &models.AuditLog{}); err != nil {
		t.Fatal(err)
	}
	assertSummary("2026-01-03", "3000.00", "drawer")
	closed, err := repo.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: "2026-01-02", CountedCash: "5080.02"})
	if err != nil || closed.Status != "closed" || closed.Variance != "0.00" {
		t.Fatalf("day close %+v %v", closed, err)
	}
	assertSummary("2026-01-02", "5080.02", "closed_snapshot")
}

func TestLegacyPendingOpeningIsUsedWithoutAnotherApproval(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "legacy-drawer")
	repo := repository.NewWorkspaceRepository(db)
	if _, err := db.Pool.Exec(ctx, `INSERT INTO daily_cash_openings (tenant_id,open_date,expected_cash,counted_cash,variance,status,notes,opened_by) VALUES ($1,'2026-01-02',0,5000,5000,'pending_approval','legacy opening',$2)`, f.tenantID, f.creatorID); err != nil {
		t.Fatal(err)
	}
	summary, err := repo.GetDailyCloseSummary(ctx, f.tenantID, "2026-01-02")
	if err != nil || summary.ExpectedCash != "5000.00" || summary.OpeningSource != "drawer" {
		t.Fatalf("legacy starting amount %+v %v", summary, err)
	}
	close, err := repo.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: "2026-01-02", CountedCash: "5000.00"})
	if err != nil || close.Status != "closed" {
		t.Fatalf("legacy opening blocked close %+v %v", close, err)
	}
	// Keep immutable fixtures for disposable DB lifetime.
	if err := repository.NewAuditRepository(db).Append(ctx, &models.AuditLog{TenantID: f.tenantID, EventType: "TEST.LEGACY_DRAWER", ResourceType: "daily_cash_opening", ResourceID: f.tenantID.String(), Action: "READ", Status: "success"}); err != nil {
		t.Fatal(err)
	}
}
