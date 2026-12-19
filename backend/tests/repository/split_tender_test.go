package repository_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

func TestSplitTenderReceiptLinesAndTenders(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	repo := repository.NewInvoiceRepository(db)
	p := &models.InvoicePaymentRequest{
		TenantID: f.tenantID, CreatedBy: f.creatorID, InvoiceID: inv.ID, PaymentDate: time.Now(),
		Amount: decimal.RequireFromString("100.00"), PaymentMethod: "mixed",
		Tenders: []models.InvoicePaymentTender{
			{Method: "cash", Amount: decimal.RequireFromString("60.00")},
			{Method: "card", Amount: decimal.RequireFromString("40.00"), Reference: "POS 4242"},
		},
	}
	if err := repo.CreatePaymentRequest(ctx, p, false, receiptAudit(f, uuid.New())); err != nil {
		t.Fatal(err)
	}
	var debits, credits int
	var debitSum, creditSum string
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FILTER (WHERE debit_credit='debit'), count(*) FILTER (WHERE debit_credit='credit'),
		COALESCE(SUM(amount) FILTER (WHERE debit_credit='debit'),0)::text, COALESCE(SUM(amount) FILTER (WHERE debit_credit='credit'),0)::text
		FROM journal_line_items WHERE tenant_id=$1 AND journal_entry_id=$2`, f.tenantID, p.JournalEntryID).Scan(&debits, &credits, &debitSum, &creditSum); err != nil {
		t.Fatal(err)
	}
	if debits != 2 || credits != 1 || debitSum != "100.00" || creditSum != "100.00" {
		t.Fatalf("lines debit=%d credit=%d ds=%s cs=%s", debits, credits, debitSum, creditSum)
	}
	var codes []string
	rows, err := db.Pool.Query(ctx, `SELECT a.account_code FROM journal_line_items l JOIN accounts a ON a.id=l.account_id AND a.tenant_id=l.tenant_id WHERE l.tenant_id=$1 AND l.journal_entry_id=$2 AND l.debit_credit='debit' ORDER BY l.sort_order`, f.tenantID, p.JournalEntryID)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			t.Fatal(err)
		}
		codes = append(codes, c)
	}
	rows.Close()
	if len(codes) != 2 || codes[0] != "1000" || codes[1] != "1010" {
		t.Fatalf("debit accounts %v", codes)
	}
	var tenders int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM invoice_payment_tenders WHERE tenant_id=$1 AND payment_request_id=$2`, f.tenantID, p.ID).Scan(&tenders); err != nil || tenders != 2 {
		t.Fatalf("tenders=%d err=%v", tenders, err)
	}
	var book string
	if err := db.Pool.QueryRow(ctx, `SELECT b.book_type FROM journal_entries j JOIN accounting_books b ON b.id=j.book_id AND b.tenant_id=j.tenant_id WHERE j.tenant_id=$1 AND j.id=$2`, f.tenantID, p.JournalEntryID).Scan(&book); err != nil || book != "cash" {
		t.Fatalf("book=%s err=%v", book, err)
	}
	collections, _, err := repository.NewWorkspaceRepository(db).ListInvoiceCollections(ctx, f.tenantID, inv.ID, models.PageParams{Limit: 10})
	if err != nil || len(collections) != 1 || len(collections[0].Tenders) != 2 || collections[0].PaymentMethod != "mixed" {
		t.Fatalf("collections=%+v err=%v", collections, err)
	}
	sum := decimal.Zero
	for _, tender := range collections[0].Tenders {
		sum = sum.Add(tender.Amount)
	}
	if !sum.Equal(decimal.RequireFromString("100.00")) {
		t.Fatalf("tender sum=%s", sum)
	}
	replay := *p
	if err := repo.CreatePaymentRequest(ctx, &replay, false, receiptAudit(f, uuid.New())); err != nil {
		t.Fatalf("replay: %v", err)
	}
	if replay.JournalEntryID != p.JournalEntryID || len(replay.Tenders) != 2 {
		t.Fatalf("replay=%+v", replay)
	}
}

func TestSplitTenderBankOnlyUsesBankBook(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	repo := repository.NewInvoiceRepository(db)
	p := &models.InvoicePaymentRequest{
		TenantID: f.tenantID, CreatedBy: f.creatorID, InvoiceID: inv.ID, PaymentDate: time.Now(),
		Amount: decimal.RequireFromString("100.00"), PaymentMethod: "mixed",
		Tenders: []models.InvoicePaymentTender{
			{Method: "bank_transfer", Amount: decimal.RequireFromString("70.00"), Reference: "TRF 1"},
			{Method: "card", Amount: decimal.RequireFromString("30.00"), Reference: "POS 9"},
		},
	}
	if err := repo.CreatePaymentRequest(ctx, p, false, receiptAudit(f, uuid.New())); err != nil {
		t.Fatal(err)
	}
	var codes []string
	rows, err := db.Pool.Query(ctx, `SELECT a.account_code FROM journal_line_items l JOIN accounts a ON a.id=l.account_id AND a.tenant_id=l.tenant_id WHERE l.tenant_id=$1 AND l.journal_entry_id=$2 AND l.debit_credit='debit' ORDER BY l.sort_order`, f.tenantID, p.JournalEntryID)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			t.Fatal(err)
		}
		codes = append(codes, c)
	}
	rows.Close()
	if len(codes) != 2 || codes[0] != "1010" || codes[1] != "1010" {
		t.Fatalf("debit accounts %v", codes)
	}
	var book string
	if err := db.Pool.QueryRow(ctx, `SELECT b.book_type FROM journal_entries j JOIN accounting_books b ON b.id=j.book_id AND b.tenant_id=j.tenant_id WHERE j.tenant_id=$1 AND j.id=$2`, f.tenantID, p.JournalEntryID).Scan(&book); err != nil || book != "bank" {
		t.Fatalf("book=%s err=%v", book, err)
	}
}

func TestCardAndBankTransferUseConfiguredBankAccount(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	// Tenants may name and number their bank account freely (e.g. 1011
	// "Commercial Bank"); receipts must follow the bank book purpose.
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET account_code='1011',name='Commercial Bank',book_purpose='bank' WHERE tenant_id=$1 AND account_code='1010'`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	p := &models.InvoicePaymentRequest{
		TenantID: f.tenantID, CreatedBy: f.creatorID, InvoiceID: inv.ID, PaymentDate: time.Now(),
		Amount: decimal.RequireFromString("100.00"), PaymentMethod: "mixed",
		Tenders: []models.InvoicePaymentTender{
			{Method: "card", Amount: decimal.RequireFromString("40.00"), Reference: "POS ok"},
			{Method: "bank_transfer", Amount: decimal.RequireFromString("60.00"), Reference: "TRF 2"},
		},
	}
	if err := repository.NewInvoiceRepository(db).CreatePaymentRequest(ctx, p, false, receiptAudit(f, uuid.New())); err != nil {
		t.Fatal(err)
	}
	rows, err := db.Pool.Query(ctx, `SELECT a.account_code FROM journal_line_items l JOIN accounts a ON a.id=l.account_id AND a.tenant_id=l.tenant_id WHERE l.tenant_id=$1 AND l.journal_entry_id=$2 AND l.debit_credit='debit' ORDER BY l.sort_order`, f.tenantID, p.JournalEntryID)
	if err != nil {
		t.Fatal(err)
	}
	var codes []string
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			t.Fatal(err)
		}
		codes = append(codes, c)
	}
	rows.Close()
	if len(codes) != 2 || codes[0] != "1011" || codes[1] != "1011" {
		t.Fatalf("debit accounts %v", codes)
	}
}

func TestListAccountsIncludesPostedCurrentBalance(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET account_code='1011',name='Commercial Bank',book_purpose='bank' WHERE tenant_id=$1 AND account_code='1010'`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	p := &models.InvoicePaymentRequest{
		TenantID: f.tenantID, CreatedBy: f.creatorID, InvoiceID: inv.ID, PaymentDate: time.Now(),
		Amount: decimal.RequireFromString("100.00"), PaymentMethod: "card",
	}
	if err := repository.NewInvoiceRepository(db).CreatePaymentRequest(ctx, p, false, receiptAudit(f, uuid.New())); err != nil {
		t.Fatal(err)
	}
	accounts, _, err := repository.NewWorkspaceRepository(db).ListAccounts(ctx, f.tenantID, models.PageParams{Limit: 50})
	if err != nil {
		t.Fatal(err)
	}
	byCode := make(map[string]models.WorkspaceAccount, len(accounts))
	for _, a := range accounts {
		byCode[a.Code] = a
	}
	if got := byCode["1011"].CurrentBalance; got != "100.00" {
		t.Fatalf("bank 1011 current_balance = %q, want 100.00", got)
	}
	// createCollectionInvoice inserts the invoice directly without posting a sales journal,
	// so the posted receipt credits AR 1200 by 100.00.
	if got := byCode["1200"].CurrentBalance; got != "-100.00" {
		t.Fatalf("AR 1200 current_balance = %q, want -100.00", got)
	}
}

func TestSplitTenderCashDayGuard(t *testing.T) {
	// A bank-only split must not lock the cash day even though the parent
	// payment_method is not a plain method value.
	bankDB, bankFixture, bankCustomer := collectionFixture(t)
	bankCtx := context.Background()
	bankInvoice := createCollectionInvoice(t, bankDB, bankFixture, bankCustomer.ID, "100", "credit")
	bankReceipt := &models.InvoicePaymentRequest{
		TenantID: bankFixture.tenantID, CreatedBy: bankFixture.creatorID, InvoiceID: bankInvoice.ID, PaymentDate: time.Now(),
		Amount: decimal.RequireFromString("100.00"), PaymentMethod: "mixed",
		Tenders: []models.InvoicePaymentTender{
			{Method: "bank_transfer", Amount: decimal.RequireFromString("70.00")},
			{Method: "card", Amount: decimal.RequireFromString("30.00")},
		},
	}
	if err := repository.NewInvoiceRepository(bankDB).CreatePaymentRequest(bankCtx, bankReceipt, false, receiptAudit(bankFixture, uuid.New())); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.NewWorkspaceRepository(bankDB).SubmitDailyClose(bankCtx, bankFixture.tenantID, bankFixture.creatorID, models.SubmitDailyCloseInput{CloseDate: bankInvoice.InvoiceDate, CountedCash: "0"}); errors.Is(err, repository.ErrReceiptDayLocked) {
		t.Fatalf("bank-only split locked the cash day: %v", err)
	}

	// A split containing a cash leg keeps the day locked.
	cashDB, cashFixture, cashCustomer := collectionFixture(t)
	requireApprovalForEveryAmount(t, cashDB, cashFixture.tenantID)
	cashCtx := context.Background()
	cashInvoice := createCollectionInvoice(t, cashDB, cashFixture, cashCustomer.ID, "100", "credit")
	cashReceipt := &models.InvoicePaymentRequest{
		TenantID: cashFixture.tenantID, CreatedBy: cashFixture.creatorID, InvoiceID: cashInvoice.ID, PaymentDate: time.Now(),
		Amount: decimal.RequireFromString("100.00"), PaymentMethod: "mixed",
		Tenders: []models.InvoicePaymentTender{
			{Method: "cash", Amount: decimal.RequireFromString("60.00")},
			{Method: "card", Amount: decimal.RequireFromString("40.00")},
		},
	}
	if err := repository.NewInvoiceRepository(cashDB).CreatePaymentRequest(cashCtx, cashReceipt, false, receiptAudit(cashFixture, uuid.New())); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.NewWorkspaceRepository(cashDB).SubmitDailyClose(cashCtx, cashFixture.tenantID, cashFixture.creatorID, models.SubmitDailyCloseInput{CloseDate: cashInvoice.InvoiceDate, CountedCash: "0"}); !errors.Is(err, repository.ErrReceiptDayLocked) {
		t.Fatalf("cash split did not lock the day: %v", err)
	}
}
