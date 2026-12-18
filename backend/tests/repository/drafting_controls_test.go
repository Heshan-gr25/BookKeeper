package repository_test

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"testing"
	"time"
)

func TestAdminDraftingControls(t *testing.T) {
	for _, tc := range []struct {
		name                     string
		draft, approval, canPost bool
		want                     models.JournalState
	}{
		{"draft-on", true, false, true, models.JournalStateDraft},
		{"draft-off", false, false, true, models.JournalStatePosted},
		{"approval-required", false, true, true, models.JournalStatePendingApproval},
		{"posting-not-granted", false, false, false, models.JournalStatePendingApproval},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := connectWorkflowTestDB(t)
			ctx := context.Background()
			f := createApprovalFixture(t, ctx, db, tc.name)
			repo := repository.NewWorkspaceRepository(db)
			matrix := models.BranchCapabilitiesMatrix{WorkflowSettings: models.BranchWorkflowSettings{KeepManualJournalDrafts: tc.draft, KeepTransactionDrafts: tc.draft, RequireJournalApproval: tc.approval}}
			if err := repo.SaveBranchCapabilities(ctx, f.tenantID, f.creatorID, matrix); err != nil {
				t.Fatal(err)
			}
			_, saved, err := repo.GetBranchCapabilitiesOverrides(ctx, f.tenantID)
			if err != nil || saved.KeepManualJournalDrafts != tc.draft || saved.KeepTransactionDrafts != tc.draft {
				t.Fatalf("settings not saved: %+v %v", saved, err)
			}
			entry := *f.entry
			entry.Date = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
			entry.CanPostOnCreate = tc.canPost
			audit := &models.AuditLog{TenantID: f.tenantID, ActorID: &f.creatorID, EventType: "JOURNAL.CREATE", ResourceType: "journal_entry", Action: "CREATE", Status: "success"}
			if err := repository.NewJournalRepository(db).CreateWithAudit(ctx, &entry, audit); err != nil {
				t.Fatal(err)
			}
			got, err := repository.NewJournalRepository(db).FindByID(ctx, f.tenantID, entry.ID)
			if err != nil || got.State != tc.want {
				t.Fatalf("got %+v want %s err %v", got, tc.want, err)
			}
			// Transactions have their existing book-entry posting rights; drafting remains an independent switch.
			txn, err := repo.CreateTransaction(ctx, f.tenantID, f.creatorID, models.CreateTransactionInput{BookType: "cash", TransactionDate: "2026-01-01", Reference: "draft-control", Description: "Draft setting test", DebitAccountID: f.entry.LineItems[0].AccountID, CreditAccountID: f.entry.LineItems[1].AccountID, Amount: "100"})
			want := tc.want
			if !tc.draft && !tc.approval {
				want = models.JournalStatePosted
			}
			if err != nil || txn.State != string(want) {
				t.Fatalf("transaction %+v want %s err %v", txn, want, err)
			}
		})
	}
}
