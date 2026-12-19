package repository_test

import (
	"context"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestDailyClosePettyBalanceUsesDateAndAllBooks(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "petty-history")
	pettyID := f.entry.LineItems[0].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name = 'Petty Cash', opening_balance = 50 WHERE id = $1`, pettyID); err != nil {
		t.Fatal(err)
	}
	var pettyBook uuid.UUID
	if err := db.Pool.QueryRow(ctx, `INSERT INTO accounting_books (tenant_id, book_type, name) VALUES ($1, 'petty_cash', 'Petty Cash') RETURNING id`, f.tenantID).Scan(&pettyBook); err != nil {
		t.Fatal(err)
	}
	journal := repository.NewJournalRepository(db)
	for _, tc := range []struct {
		date   string
		book   uuid.UUID
		amount int64
		post   bool
	}{
		{"2026-01-01", f.entry.BookID, 100, true},
		{"2026-01-02", pettyBook, 25, true},
		{"2026-01-03", f.entry.BookID, 1000, true},
		{"2026-01-02", pettyBook, 500, false},
	} {
		date, _ := time.Parse("2006-01-02", tc.date)
		entry := &models.JournalEntry{
			TenantID: f.tenantID, BookID: tc.book, Date: date,
			Description: "Petty cash historical balance fixture", CreatedBy: f.creatorID,
			LineItems: []models.JournalLineItem{
				{AccountID: pettyID, Amount: decimal.NewFromInt(tc.amount), DebitCredit: models.DebitCreditDebit},
				{AccountID: f.entry.LineItems[1].AccountID, Amount: decimal.NewFromInt(tc.amount), DebitCredit: models.DebitCreditCredit},
			},
		}
		if err := journal.Create(ctx, entry); err != nil {
			t.Fatal(err)
		}
		if tc.post {
			audit := &models.AuditLog{TenantID: f.tenantID, ActorID: &f.creatorID,
				ActorEmail: "review@example.test", ActorRole: string(models.RoleBranchAdmin),
				EventType: "JOURNAL.POST", ResourceType: "journal_entry", ResourceID: entry.ID.String(),
				Action: "POST", Status: "success"}
			posted, err := journal.DirectPostDraftIfAllowed(ctx, f.tenantID, entry.ID, f.creatorID, audit)
			if err != nil || !posted {
				t.Fatalf("post fixture: %v, posted=%v", err, posted)
			}
		}
	}
	summary, err := repository.NewWorkspaceRepository(db).GetDailyCloseSummary(ctx, f.tenantID, "2026-01-02")
	if err != nil {
		t.Fatal(err)
	}
	got, err := decimal.NewFromString(summary.PettyCashBalance)
	if err != nil || !got.Equal(decimal.NewFromInt(175)) {
		t.Fatalf("historical petty cash = %q, want 175 (opening + cash-book transfer + same-day petty entry)", summary.PettyCashBalance)
	}
}
