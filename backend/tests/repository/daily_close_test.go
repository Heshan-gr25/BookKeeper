package repository_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

func TestDailyClosePettyCashIncludesOtherBooksAndExcludesFutureEntries(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	// Posted fixtures are immutable and remain until the disposable test DB is removed.
	tenantID, userID, pettyID, cashID, chartID := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	for _, statement := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO tenants (id, type, name, domain, status) VALUES ($1, 'branch', 'Daily close test', $2, 'active')`, []any{tenantID, "daily-close-" + tenantID.String()}},
		{`INSERT INTO users (id, tenant_id, email, password_hash, role, status) VALUES ($1, $2, $3, 'test-hash', 'branch_admin', 'active')`, []any{userID, tenantID, userID.String() + "@example.test"}},
		{`INSERT INTO chart_of_accounts (id, tenant_id, code, name, type) VALUES ($1, $2, 'cash', 'Cash assets', 'asset')`, []any{chartID, tenantID}},
		{`INSERT INTO accounts (id, tenant_id, chart_account_id, account_code, name, opening_balance) VALUES ($1, $2, $3, 'petty', 'Petty Cash', 100)`, []any{pettyID, tenantID, chartID}},
		{`INSERT INTO accounts (id, tenant_id, chart_account_id, account_code, name) VALUES ($1, $2, $3, 'cash', 'Cash on Hand')`, []any{cashID, tenantID, chartID}},
	} {
		if _, err := db.Pool.Exec(ctx, statement.sql, statement.args...); err != nil {
			t.Fatal(err)
		}
	}
	books := map[string]uuid.UUID{}
	for _, kind := range []string{"cash", "petty_cash"} {
		id := uuid.New()
		if err := db.Pool.QueryRow(ctx, `INSERT INTO accounting_books (id, tenant_id, book_type, name) VALUES ($1, $2, $3, $3) ON CONFLICT (tenant_id, book_type) DO UPDATE SET name = EXCLUDED.name RETURNING id`, id, tenantID, kind).Scan(&id); err != nil {
			t.Fatal(err)
		}
		books[kind] = id
	}
	for _, row := range []struct {
		book, date  string
		amount      int64
		out, posted bool
	}{
		{"cash", "2026-01-09", 50, false, true},
		{"petty_cash", "2026-01-10", 20, true, true},
		{"cash", "2026-01-11", 500, false, true},
		{"petty_cash", "2026-01-10", 700, false, false},
	} {
		date, _ := time.Parse("2006-01-02", row.date)
		debit, credit := pettyID, cashID
		if row.out {
			debit, credit = cashID, pettyID
		}
		entry := &models.JournalEntry{
			TenantID: tenantID, BookID: books[row.book], Date: date,
			Description: "Daily close regression", CreatedBy: userID,
			LineItems: []models.JournalLineItem{
				{AccountID: debit, Amount: decimal.NewFromInt(row.amount), DebitCredit: models.DebitCreditDebit},
				{AccountID: credit, Amount: decimal.NewFromInt(row.amount), DebitCredit: models.DebitCreditCredit},
			},
		}
		if err := repository.NewJournalRepository(db).Create(ctx, entry); err != nil {
			t.Fatal(err)
		}
		if row.posted {
			if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET state = 'posted' WHERE id = $1 AND tenant_id = $2`, entry.ID, tenantID); err != nil {
				t.Fatal(err)
			}
		}
	}
	for date, want := range map[string]string{"2026-01-09": "150", "2026-01-10": "130", "2026-01-11": "630"} {
		summary, err := repository.NewWorkspaceRepository(db).GetDailyCloseSummary(ctx, tenantID, date)
		if err != nil {
			t.Fatal(err)
		}
		got, err := decimal.NewFromString(summary.PettyCashBalance)
		if err != nil || !got.Equal(decimal.RequireFromString(want)) {
			t.Errorf("petty cash on %s = %q, want %s (error %v)", date, summary.PettyCashBalance, want, err)
		}
	}
}
