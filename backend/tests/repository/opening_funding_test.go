package repository_test

import (
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"testing"
)

func TestOpeningFundingIsAtomicBalancedAndIdempotent(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "opening-funding")
	cash, source := f.entry.LineItems[0].AccountID, f.entry.LineItems[1].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on Hand' WHERE id=$1`, cash); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE chart_of_accounts SET type='equity' WHERE id=(SELECT chart_account_id FROM accounts WHERE id=$1)`, source); err != nil {
		t.Fatal(err)
	}
	repo := repository.NewWorkspaceRepository(db)
	in := models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-02", CountedCash: "5000.01", Source: "opening", CanPostFunding: true, CashAccountID: cash, SourceAccountID: source}
	// Missing audit must roll back both records.
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, in, nil); err == nil {
		t.Fatal("missing audit accepted")
	}
	var count int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM journal_entries WHERE tenant_id=$1 AND reference='OPEN-2026-01-02'`, f.tenantID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("orphan journal: %d %v", count, err)
	}
	out, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, in, &models.AuditLog{})
	if err != nil {
		t.Fatal(err)
	}
	if out.FundingJournalID == nil {
		t.Fatal("funding not linked")
	}
	entry, err := repository.NewJournalRepository(db).FindByID(ctx, f.tenantID, *out.FundingJournalID)
	if err != nil {
		t.Fatal(err)
	}
	if entry.State != models.JournalStatePosted || entry.Date.Format("2006-01-02") != "2026-01-02" || !entry.TotalDebits.Equal(entry.TotalCredits) || entry.TotalDebits.StringFixed(2) != "5000.01" {
		t.Fatalf("invalid funding %+v", entry)
	}
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, in, &models.AuditLog{}); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("duplicate allowed: %v", err)
	}
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM journal_entries WHERE tenant_id=$1 AND reference='OPEN-2026-01-02'`, f.tenantID).Scan(&count); err != nil || count != 1 {
		t.Fatalf("duplicate journal: %d %v", count, err)
	}
	// Posting funding already included in the morning count must not add it a second time.

	daily, err := repo.GetDailyCloseSummary(ctx, f.tenantID, in.OpenDate)
	if err != nil || daily.ExpectedCash != "5000.01" || daily.CashInflows != "0.00" || daily.CashReceiptCount != 0 {
		t.Fatalf("funding counted twice: %+v %v", daily, err)
	}
	accounting, err := repo.GetDailyCashOpening(ctx, f.tenantID, in.OpenDate)
	if err != nil || accounting.LedgerCashBalance != "5000.01" {
		t.Fatalf("funding missing from accounting: %+v %v", accounting, err)
	}
	// Invalid source account must not save an opening on another date.
	in.OpenDate = "2026-01-03"
	in.SourceAccountID = cash
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, in, &models.AuditLog{}); err == nil {
		t.Fatal("self transfer accepted")
	}
	summary, err := repo.GetDailyCashOpening(ctx, f.tenantID, in.OpenDate)
	if err != nil || summary.Current != nil {
		t.Fatalf("invalid funding left opening: %+v %v", summary, err)
	}
}

func TestPartialOpeningTransferUsesExplicitAmountAndDate(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "partial-opening-funding")
	cash, bank := f.entry.LineItems[0].AccountID, f.entry.LineItems[1].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on hand',opening_balance=1000 WHERE id=$1`, cash); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Business bank',book_purpose='bank',opening_balance=10000 WHERE id=$1`, bank); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE chart_of_accounts SET type='asset' WHERE id=(SELECT chart_account_id FROM accounts WHERE id=$1)`, bank); err != nil {
		t.Fatal(err)
	}
	repo := repository.NewWorkspaceRepository(db)
	out, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-02", CountedCash: "5000", Source: "transfer", CanPostFunding: true, CashAccountID: cash, SourceAccountID: bank, FundingAmount: "4000", FundingDate: "2026-01-01"}, &models.AuditLog{})
	if err != nil {
		t.Fatal(err)
	}
	entry, err := repository.NewJournalRepository(db).FindByID(ctx, f.tenantID, *out.FundingJournalID)
	if err != nil || entry.TotalDebits.StringFixed(2) != "4000.00" || entry.Date.Format("2006-01-02") != "2026-01-01" {
		t.Fatalf("wrong transfer %+v %v", entry, err)
	}
	if _, err := repo.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: "2026-01-02", CountedCash: "5000"}); err != nil {
		t.Fatalf("posted funding prevented close: %v", err)
	}

	daily, err := repo.GetDailyCloseSummary(ctx, f.tenantID, "2026-01-02")
	if err != nil || daily.ExpectedCash != "5000.00" || daily.CashInflows != "0.00" {
		t.Fatalf("wrong operational opening %+v %v", daily, err)
	}
	summary, err := repo.GetDailyCashOpening(ctx, f.tenantID, "2026-01-02")
	if err != nil || summary.LedgerCashBalance != "5000.00" {
		t.Fatalf("wrong ledger %+v %v", summary, err)
	}
}

func TestOpeningFundingQueuesOnlyWhenRequired(t *testing.T) {
	for _, tc := range []struct {
		name                     string
		canPost, requireApproval bool
		amount                   string
		want                     models.JournalState
	}{
		{"routine", true, false, "5000", models.JournalStatePosted},
		{"no-post-permission", false, false, "5000", models.JournalStatePendingApproval},
		{"branch-policy", true, true, "5000", models.JournalStatePendingApproval},
		{"approval-threshold", true, false, "1000000", models.JournalStatePendingApproval},
		{"below-threshold-cent", true, false, "999999.99", models.JournalStatePosted},
	} {
		t.Run(tc.name, func(t *testing.T) {
			db := connectWorkflowTestDB(t)
			ctx := context.Background()
			f := createApprovalFixture(t, ctx, db, tc.name)
			cash, source := f.entry.LineItems[0].AccountID, f.entry.LineItems[1].AccountID
			if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on hand' WHERE id=$1`, cash); err != nil {
				t.Fatal(err)
			}
			if _, err := db.Pool.Exec(ctx, `UPDATE chart_of_accounts SET type='equity' WHERE id=(SELECT chart_account_id FROM accounts WHERE id=$1)`, source); err != nil {
				t.Fatal(err)
			}
			if _, err := db.Pool.Exec(ctx, `INSERT INTO branch_workflow_settings(tenant_id,require_journal_approval) VALUES($1,$2) ON CONFLICT(tenant_id) DO UPDATE SET require_journal_approval=EXCLUDED.require_journal_approval`, f.tenantID, tc.requireApproval); err != nil {
				t.Fatal(err)
			}
			out, err := repository.NewWorkspaceRepository(db).SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-02", CountedCash: tc.amount, Source: "opening", CashAccountID: cash, SourceAccountID: source, CanPostFunding: tc.canPost}, &models.AuditLog{})
			if err != nil {
				t.Fatal(err)
			}
			entry, err := repository.NewJournalRepository(db).FindByID(ctx, f.tenantID, *out.FundingJournalID)
			if err != nil || entry.State != tc.want || out.FundingJournalState != string(tc.want) {
				t.Fatalf("state=%+v opening=%+v err=%v", entry, out, err)
			}
			var approvals int
			if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM approval_requests WHERE tenant_id=$1 AND entity_id=$2`, f.tenantID, entry.ID).Scan(&approvals); err != nil {
				t.Fatal(err)
			}
			wantApprovals := 0
			if tc.want == models.JournalStatePendingApproval {
				wantApprovals = 1
			}
			if approvals != wantApprovals {
				t.Fatalf("approval requests=%d want=%d", approvals, wantApprovals)
			}
			summary, err := repository.NewWorkspaceRepository(db).GetDailyCashOpening(ctx, f.tenantID, "2026-01-02")
			if err != nil || summary.Current.FundingJournalState != string(tc.want) {
				t.Fatalf("status not persisted: %+v %v", summary, err)
			}
		})
	}
}
