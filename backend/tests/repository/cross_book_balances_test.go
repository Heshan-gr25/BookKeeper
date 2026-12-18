package repository_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestCrossBookBalancesFollowAccountsNotOriginatingBooks(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "cross-book")
	cash, income := f.entry.LineItems[0].AccountID, f.entry.LineItems[1].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on hand',opening_balance=10000 WHERE id=$1`, cash); err != nil {
		t.Fatal(err)
	}
	addAccount := func(code, name, kind, opening string) uuid.UUID {
		t.Helper()
		var id uuid.UUID
		err := db.Pool.QueryRow(ctx, `WITH chart AS (INSERT INTO chart_of_accounts(tenant_id,code,name,type) VALUES($1,$2,$3,$4) RETURNING id) INSERT INTO accounts(tenant_id,chart_account_id,account_code,name,opening_balance) SELECT $1,id,$2,$3,$5::numeric FROM chart RETURNING id`, f.tenantID, code, name, kind, opening).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	petty := addAccount("petty", "Petty cash", "asset", "0")
	bank := addAccount("bank", "Cash at bank", "asset", "5000")
	expense := addAccount("expense", "Office expense", "expense", "0")
	books := map[string]uuid.UUID{"cash": f.entry.BookID}
	for _, kind := range []string{"petty_cash", "bank", "sales"} {
		var id uuid.UUID
		if err := db.Pool.QueryRow(ctx, `INSERT INTO accounting_books(tenant_id,book_type,name) VALUES($1,$2,$2) RETURNING id`, f.tenantID, kind).Scan(&id); err != nil {
			t.Fatal(err)
		}
		books[kind] = id
	}
	addJournal := func(ref, date, book, amount string, debit, credit uuid.UUID, posted bool) uuid.UUID {
		t.Helper()
		day, err := time.Parse("2006-01-02", date)
		if err != nil {
			t.Fatal(err)
		}
		entry := &models.JournalEntry{TenantID: f.tenantID, BookID: books[book], Date: day, Reference: ref, Description: ref, CreatedBy: f.creatorID, LineItems: []models.JournalLineItem{{AccountID: debit, Amount: decimal.RequireFromString(amount), DebitCredit: models.DebitCreditDebit}, {AccountID: credit, Amount: decimal.RequireFromString(amount), DebitCredit: models.DebitCreditCredit}}}
		if err := repository.NewJournalRepository(db).Create(ctx, entry); err != nil {
			t.Fatal(err)
		}
		if posted {
			if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET state='posted' WHERE id=$1`, entry.ID); err != nil {
				t.Fatal(err)
			}
		}
		return entry.ID
	}
	addJournal("prior-sale", "2026-01-01", "sales", "100", cash, income, true)
	sale := addJournal("cash-sale", "2026-01-02", "sales", "2000", cash, income, true)
	transfer := addJournal("cash-to-petty", "2026-01-02", "petty_cash", "1000", petty, cash, true)
	// Historical duplicate wrappers must not duplicate the journal or its amounts in registers.
	for i := 0; i < 2; i++ {
		if _, err := db.Pool.Exec(ctx, `INSERT INTO transactions(tenant_id,journal_entry_id,transaction_date,batch_number,reference,description) VALUES($1,$2,'2026-01-01','cross-book','cash-to-petty','cash-to-petty')`, f.tenantID, transfer); err != nil {
			t.Fatal(err)
		}
	}
	addJournal("cash-to-bank", "2026-01-02", "cash", "500", bank, cash, true)
	addJournal("bank-to-cash", "2026-01-02", "bank", "200", cash, bank, true)
	addJournal("cash-expense", "2026-01-02", "cash", "100", expense, cash, true)
	addJournal("petty-expense", "2026-01-02", "petty_cash", "50", expense, petty, true)
	addJournal("bank-to-petty", "2026-01-02", "bank", "300", petty, bank, true)
	addJournal("bank-expense", "2026-01-02", "bank", "75", expense, bank, true)
	addJournal("bank-sale", "2026-01-02", "sales", "400", bank, income, true)
	addJournal("future-sale", "2026-01-03", "sales", "999", cash, income, true)
	addJournal("draft-sale", "2026-01-02", "sales", "888", cash, income, false)
	repo := repository.NewWorkspaceRepository(db)
	if _, err := repo.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-02", CountedCash: "10100"}, &models.AuditLog{ActorRole: string(models.RoleAccountant), ActorEmail: "accountant@example.test"}); err != nil {
		t.Fatal(err)
	}
	flows, err := repo.QueryPostedCashFlow(ctx, f.tenantID, "2026-01-02", "2026-01-02")
	if err != nil {
		t.Fatal(err)
	}
	expected := map[string][4]string{"cash": {"2200", "1600", "10100", "10700"}, "petty_cash": {"1300", "50", "0", "1250"}, "bank": {"900", "575", "5000", "5325"}}
	for _, flow := range flows {
		want := expected[flow.BookType]
		for i, value := range []string{flow.Inflows, flow.Outflows, flow.OpeningBalance, flow.ClosingBalance} {
			if !decimal.RequireFromString(value).Equal(decimal.RequireFromString(want[i])) {
				t.Fatalf("%s field %d = %s want %s", flow.BookType, i, value, want[i])
			}
		}
	}
	if len(flows) != 3 {
		t.Fatalf("book count %d", len(flows))
	}
	daily, err := repo.GetDailyCloseSummary(ctx, f.tenantID, "2026-01-02")
	if err != nil {
		t.Fatal(err)
	}
	if daily.ExpectedCash != "10700.00" || daily.CashInflows != "2200.00" || daily.CashOutflows != "1600.00" || daily.PettyCashBalance != "1250.00" || daily.UnpostedCount != 1 {
		t.Fatalf("daily summary %+v", daily)
	}
	for _, scope := range []string{"cash", "petty_cash"} {
		rows, meta, err := repo.ListTransactions(ctx, f.tenantID, models.PageParams{Limit: 20, BookScope: scope, Search: "cash-to-petty", Status: "posted"})
		if err != nil {
			t.Fatal(err)
		}
		if meta.Total != 1 || len(rows) != 1 || rows[0].JournalEntryID != transfer {
			t.Fatalf("%s transfer missing or duplicated: %+v %+v", scope, rows, meta)
		}
		if rows[0].TransactionDate != "2026-01-02" {
			t.Fatalf("register did not use journal accounting date: %+v", rows[0])
		}
		if scope == "cash" && (rows[0].BookDebits != "0" || rows[0].BookCredits != "1000.00") {
			t.Fatalf("cash transfer legs %+v", rows[0])
		}
	}
	for _, scope := range []string{"cash", "sales"} {
		rows, _, err := repo.ListTransactions(ctx, f.tenantID, models.PageParams{Limit: 20, BookScope: scope, Search: "cash-sale", Status: "posted"})
		if err != nil {
			t.Fatal(err)
		}
		if len(rows) != 1 || rows[0].JournalEntryID != sale {
			t.Fatalf("%s sale missing: %+v", scope, rows)
		}
	}
	// Draft cash movements entered in a different book must still block an unsafe close.
	if _, err := repo.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: "2026-01-02", CountedCash: "10700"}); err == nil {
		t.Fatal("closed despite an unposted cash journal in Sales Book")
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET state='cancelled' WHERE tenant_id=$1 AND reference='draft-sale'`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: "2026-01-02", CountedCash: "10700"}); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"cash", "petty_cash", "bank", "sales"} {
		entry := &models.JournalEntry{TenantID: f.tenantID, BookID: books[kind], Date: time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC), Description: "late cash movement", CreatedBy: f.creatorID, LineItems: []models.JournalLineItem{{AccountID: petty, Amount: decimal.NewFromInt(10), DebitCredit: models.DebitCreditDebit}, {AccountID: cash, Amount: decimal.NewFromInt(10), DebitCredit: models.DebitCreditCredit}}}
		if err := repository.NewJournalRepository(db).Create(ctx, entry); !errors.Is(err, repository.ErrReceiptDayLocked) {
			t.Fatalf("%s bypassed closed cash day: %v", kind, err)
		}
	}
	legacy := addJournal("legacy-draft", "2026-01-04", "sales", "10", cash, income, false)
	if _, err := db.Pool.Exec(ctx, `INSERT INTO daily_cash_closes(tenant_id,close_date,closed_by) VALUES($1,'2026-01-04',$2)`, f.tenantID, f.creatorID); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.NewJournalRepository(db).DirectPostDraftIfAllowed(ctx, f.tenantID, legacy, f.creatorID, &models.AuditLog{TenantID: f.tenantID, ActorID: &f.creatorID, ActorRole: string(models.RoleAccountant), Action: "POST", ResourceType: "journal_entry"}); !errors.Is(err, repository.ErrReceiptDayLocked) {
		t.Fatalf("posting bypassed closed cash day: %v", err)
	}
	for day := 5; day <= 20; day++ {
		if _, err := db.Pool.Exec(ctx, `INSERT INTO daily_cash_closes(tenant_id,close_date,closed_by) VALUES($1,$2,$3)`, f.tenantID, time.Date(2026, 1, day, 0, 0, 0, 0, time.UTC), f.creatorID); err != nil {
			t.Fatal(err)
		}
	}
	old, err := repo.GetDailyCloseSummary(ctx, f.tenantID, "2026-01-02")
	if err != nil || old.CurrentClose == nil || old.CurrentClose.Status != "closed" || old.OpeningSource != "closed_snapshot" || len(old.History) != 14 {
		t.Fatalf("old close lost behind recent history: %+v %v", old, err)
	}
}
