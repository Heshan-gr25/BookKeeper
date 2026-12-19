package repository_test

import (
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"os"
	"sync"
	"testing"
	"time"
)

func TestSupplierPaymentLedgerLifecycle(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "supplier-repair")
	r := repository.NewWorkspaceRepository(db)
	cash := f.entry.LineItems[0].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on hand' WHERE id=$1`, cash); err != nil {
		t.Fatal(err)
	}
	add := func(code, name, kind string) uuid.UUID {
		var id uuid.UUID
		err := db.Pool.QueryRow(ctx, `WITH c AS(INSERT INTO chart_of_accounts(tenant_id,code,name,type) VALUES($1,$2,$3,$4) RETURNING id) INSERT INTO accounts(tenant_id,chart_account_id,account_code,name) SELECT $1,id,$2,$3 FROM c RETURNING id`, f.tenantID, code, name, kind).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	ap := add("2000", "Accounts payable", "liability")
	add("5000", "Office expense", "expense")
	supplier, err := r.CreateSupplier(ctx, f.tenantID, f.creatorID, models.CreateSupplierInput{Code: "SUP", Name: "Supplier"})
	if err != nil {
		t.Fatal(err)
	}
	date := models.ColomboBusinessDate(time.Now())
	bill, err := r.CreateBill(ctx, f.tenantID, f.creatorID, models.CreateBillInput{SupplierID: supplier.ID, BillNumber: "BILL-1", BillDate: date, DueDate: date, Description: "Expense", TotalAmount: "100"})
	if err != nil {
		t.Fatal(err)
	}
	paid, err := r.RecordBillPayment(ctx, f.tenantID, bill.ID, f.reviewerID, "40")
	if err != nil || paid.PaidAmount != "40.00" {
		t.Fatalf("partial payment %+v %v", paid, err)
	}
	var payment, actor uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT journal_entry_id,created_by FROM bill_payment_requests WHERE bill_id=$1`, bill.ID).Scan(&payment, &actor); err != nil {
		t.Fatal(err)
	}
	if actor != f.reviewerID {
		t.Fatal("payer attribution lost")
	}
	requestID := uuid.New()
	if _, err := r.RecordBillPayment(ctx, f.tenantID, bill.ID, f.reviewerID, "10", requestID); err != nil {
		t.Fatal(err)
	}
	if _, err := r.RecordBillPayment(ctx, f.tenantID, bill.ID, f.reviewerID, "10", requestID); err != nil {
		t.Fatal(err)
	}
	var retryPaid string
	if err := db.Pool.QueryRow(ctx, `SELECT paid_amount::text FROM bills WHERE id=$1`, bill.ID).Scan(&retryPaid); err != nil || retryPaid != "50.00" {
		t.Fatalf("retry posted twice %s %v", retryPaid, err)
	}
	reversal, err := service.NewJournalService(repository.NewJournalRepository(db), nil).ReverseJournalEntry(ctx, f.reviewerID, f.tenantID, payment, "payer@example.test", models.RoleAccountant)
	if err != nil {
		t.Fatal(err)
	}
	if posted, err := repository.NewJournalRepository(db).DirectPostDraftIfAllowed(ctx, f.tenantID, reversal.ID, f.reviewerID, receiptAudit(f, reversal.ID)); err != nil || !posted {
		t.Fatalf("post reversal %v %v", posted, err)
	}
	var amount string
	if err := db.Pool.QueryRow(ctx, `SELECT paid_amount::text FROM bills WHERE id=$1`, bill.ID).Scan(&amount); err != nil || amount != "10.00" {
		t.Fatalf("reversal left settled %s %v", amount, err)
	}
	if _, err := db.Pool.Exec(ctx, `INSERT INTO branch_workflow_settings(tenant_id,require_journal_approval) VALUES($1,true) ON CONFLICT(tenant_id) DO UPDATE SET require_journal_approval=true`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	pending, err := r.RecordBillPayment(ctx, f.tenantID, bill.ID, f.reviewerID, "30")
	if err != nil || pending.PaidAmount != "10.00" {
		t.Fatalf("pending settled %+v %v", pending, err)
	}
	rows, meta, listErr := r.ListBills(ctx, f.tenantID, models.PageParams{Limit: 10, SupplierID: supplier.ID.String()})
	if listErr != nil || meta.Total != 1 || rows[0].SupplierID != supplier.ID || rows[0].AvailableToPay != "60.00" {
		t.Fatalf("bill availability %+v %+v %v", rows, meta, listErr)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET is_active=false WHERE id=$1`, ap); err != nil {
		t.Fatal(err)
	}
	if _, err := r.RecordBillPayment(ctx, f.tenantID, bill.ID, f.reviewerID, "10"); err == nil {
		t.Fatal("missing AP accepted")
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET is_active=true WHERE id=$1`, ap); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `INSERT INTO daily_cash_closes(tenant_id,close_date,status,closed_by) VALUES($1,$2,'pending_approval',$3)`, f.tenantID, date, f.creatorID); err != nil {
		t.Fatal(err)
	}
	if _, err := r.RecordBillPayment(ctx, f.tenantID, bill.ID, f.reviewerID, "10"); !errors.Is(err, repository.ErrReceiptDayLocked) {
		t.Fatalf("pending close bypassed %v", err)
	}
}

func TestFinancialOverviewAndStatementsAreNotFirstPageTotals(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	r := repository.NewWorkspaceRepository(db)
	for i := 0; i < 55; i++ {
		createCollectionInvoice(t, db, f, customer.ID, "1", "credit")
	}
	overview, err := r.FinancialOverview(ctx, f.tenantID)
	if err != nil || overview.InvoiceCount != 55 || !decimal.RequireFromString(overview.Outstanding).Equal(decimal.NewFromInt(55)) {
		t.Fatalf("overview truncated %+v %v", overview, err)
	}
	other, err := r.CreateCustomer(ctx, f.tenantID, f.creatorID, models.CreateCustomerInput{Code: "OTHER-PARTY", Name: customer.Name})
	if err != nil {
		t.Fatal(err)
	}
	createCollectionInvoice(t, db, f, other.ID, "9", "credit")
	rows, meta, err := r.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 200, CustomerID: other.ID.String()})
	if err != nil || meta.Total != 1 || len(rows) != 1 || rows[0].CustomerID != other.ID {
		t.Fatalf("same-name customers mixed %+v %+v %v", rows, meta, err)
	}
}

func TestReceiptReversalRestoresInvoiceBalance(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	invoices := repository.NewInvoiceRepository(db)
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	day, _ := time.Parse("2006-01-02", inv.InvoiceDate)
	pay := &models.InvoicePaymentRequest{InvoiceID: inv.ID, PaymentDate: day, Amount: decimal.NewFromInt(100), PaymentMethod: "bank_transfer"}
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "payer@example.test", models.RoleAccountant, pay); err != nil {
		t.Fatal(err)
	}
	// Invoice-backed receipts below the approval threshold post without waiting for a reviewer.
	if pay.JournalState != models.JournalStatePosted {
		t.Fatalf("receipt journal state = %q, want posted", pay.JournalState)
	}
	journals := repository.NewJournalRepository(db)
	reversal, err := service.NewJournalService(journals, nil).ReverseJournalEntry(ctx, f.creatorID, f.tenantID, pay.JournalEntryID, "payer@example.test", models.RoleAccountant)
	if err != nil {
		t.Fatal(err)
	}
	if posted, err := journals.DirectPostDraftIfAllowed(ctx, f.tenantID, reversal.ID, f.creatorID, receiptAudit(f, reversal.ID)); err != nil || !posted {
		t.Fatalf("reverse %v %v", posted, err)
	}
	var amount, status string
	if err := db.Pool.QueryRow(ctx, `SELECT paid_amount::text,status FROM invoices WHERE id=$1`, inv.ID).Scan(&amount, &status); err != nil || amount != "0.00" || status != "sent" {
		t.Fatalf("invoice not restored %s %s %v", amount, status, err)
	}
	age, err := repository.NewWorkspaceRepository(db).GetARAgingReport(ctx, f.tenantID, models.ColomboBusinessDate(time.Now()))
	if err != nil || age.TotalOutstanding != "100.00" {
		t.Fatalf("aging did not restore receipt reversal %+v %v", age, err)
	}
}

func TestBankReconciliationUsesExactUniqueJournalMovements(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "bank-repair")
	r := repository.NewWorkspaceRepository(db)
	// A bank leg recorded in Cash Book with no transaction wrapper is eligible.
	bank := f.entry.LineItems[0].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Bank account' WHERE id=$1`, bank); err != nil {
		t.Fatal(err)
	}
	entry := &models.JournalEntry{TenantID: f.tenantID, BookID: f.entry.BookID, CreatedBy: f.creatorID, Date: time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC), Description: "Bank deposit", LineItems: []models.JournalLineItem{{AccountID: bank, Amount: decimal.NewFromInt(2000), DebitCredit: models.DebitCreditDebit}, {AccountID: f.entry.LineItems[1].AccountID, Amount: decimal.NewFromInt(2000), DebitCredit: models.DebitCreditCredit}}}
	if err := repository.NewJournalRepository(db).Create(ctx, entry); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET state='posted' WHERE id=$1`, entry.ID); err != nil {
		t.Fatal(err)
	}
	// Audited fixture is retained by the common fixture cleanup.
	if _, err := r.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-02", CountedCash: "0"}, &models.AuditLog{}); err != nil {
		t.Fatal(err)
	}
	_, movements, err := r.GetBankReconciliation(ctx, f.tenantID)
	if err != nil || len(movements) != 1 || movements[0].JournalEntryID != entry.ID {
		t.Fatalf("journal-only bank movement missing %+v %v", movements, err)
	}
	lines, err := r.CreateBankStatementLines(ctx, f.tenantID, f.creatorID, []models.CreateBankStatementLineInput{{StatementDate: "2026-01-02", Description: "Mismatch", Amount: "1", Direction: "credit"}, {StatementDate: "2026-01-02", Description: "Wrong direction", Amount: "2000", Direction: "debit"}, {StatementDate: "2026-01-02", Description: "Deposit", Amount: "2000", Direction: "credit"}, {StatementDate: "2026-01-02", Description: "Duplicate", Amount: "2000", Direction: "credit"}})
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range lines[:2] {
		if _, err := r.SetBankStatementLineMatch(ctx, f.tenantID, line.ID, f.creatorID, true, &entry.ID); err == nil {
			t.Fatal("mismatched amount/direction accepted")
		}
	}
	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, line := range lines[2:] {
		wg.Add(1)
		go func(id uuid.UUID) {
			defer wg.Done()
			<-start
			_, err := r.SetBankStatementLineMatch(ctx, f.tenantID, id, f.creatorID, true, &entry.ID)
			results <- err
		}(line.ID)
	}
	close(start)
	wg.Wait()
	close(results)
	success := 0
	for err := range results {
		if err == nil {
			success++
		}
	}
	if success != 1 {
		t.Fatalf("duplicate match success count %d", success)
	}
}

func TestOpeningAndMonetaryPurposeAreConsistent(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "stable-purpose")
	r := repository.NewWorkspaceRepository(db)
	cash := f.entry.LineItems[0].AccountID
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Cash on hand',opening_balance=5000 WHERE id=$1`, cash); err != nil {
		t.Fatal(err)
	}
	if _, err := r.SubmitDailyCashOpening(ctx, f.tenantID, f.creatorID, models.SubmitDailyCashOpeningInput{OpenDate: "2026-01-02", CountedCash: "5000"}, &models.AuditLog{}); err != nil {
		t.Fatal(err)
	}
	lines, err := r.QueryPostedAccountBalances(ctx, f.tenantID, "", "2026-01-02")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, line := range lines {
		if line.AccountID == cash {
			found = decimal.RequireFromString(line.DebitTotal).Equal(decimal.NewFromInt(5000))
		}
	}
	if !found {
		t.Fatal("legacy opening missing from financial statements")
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET name='Till' WHERE id=$1`, cash); err != nil {
		t.Fatal(err)
	}
	flows, err := r.QueryPostedCashFlow(ctx, f.tenantID, "2026-01-02", "2026-01-02")
	if err != nil {
		t.Fatal(err)
	}
	if len(flows) != 1 || !decimal.RequireFromString(flows[0].ClosingBalance).Equal(decimal.NewFromInt(5000)) {
		t.Fatalf("rename reclassified cash %+v", flows)
	}
	if dsn := os.Getenv("TEST_RUNTIME_DATABASE_URL"); dsn != "" {
		runtime, err := database.Connect(ctx, dsn)
		if err != nil {
			t.Fatal(err)
		}
		defer runtime.Close()
		var count int
		if err := runtime.Pool.QueryRow(ctx, `SELECT count(*) FROM daily_cash_closes`).Scan(&count); err != nil || count != 0 {
			t.Fatalf("unscoped runtime reads closes: %d %v", count, err)
		}
	}
	_ = uuid.Nil
}
