package repository_test

import (
	"context"
	"errors"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func collectionFixture(t *testing.T) (*database.DB, approvalFixture, *models.WorkspaceCustomer) {
	t.Helper()
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	f := createApprovalFixture(t, ctx, db, "collections")
	firmID, businessID := uuid.New(), uuid.New()
	if _, err := db.Pool.Exec(ctx, `INSERT INTO tenants (id,type,name,domain,status) VALUES ($1,'firm','Collection firm',$2,'active')`, firmID, firmID.String()); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `INSERT INTO tenants (id,parent_id,type,name,domain,status) VALUES ($1,$2,'business','Collection business',$3,'active')`, businessID, firmID, businessID.String()); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE tenants SET type='branch',parent_id=$2 WHERE id=$1`, f.tenantID, businessID); err != nil {
		t.Fatal(err)
	}
	var assetChart uuid.UUID
	if err := db.Pool.QueryRow(ctx, `UPDATE accounts SET account_code='1000',name='Cash on Hand' WHERE id=$1 RETURNING chart_account_id`, f.entry.LineItems[0].AccountID).Scan(&assetChart); err != nil {
		t.Fatal(err)
	}
	for _, account := range []struct{ code, name string }{{"1010", "Bank"}, {"1200", "Accounts Receivable"}} {
		if _, err := db.Pool.Exec(ctx, `INSERT INTO accounts (tenant_id,chart_account_id,account_code,name) VALUES ($1,$2,$3,$4)`, f.tenantID, assetChart, account.code, account.name); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.Pool.Exec(ctx, `INSERT INTO accounting_books (tenant_id,book_type,name) VALUES ($1,'bank','Bank'),($1,'sales','Sales') ON CONFLICT (tenant_id,book_type) DO NOTHING`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	customer, err := repository.NewWorkspaceRepository(db).CreateCustomer(ctx, f.tenantID, f.creatorID, models.CreateCustomerInput{Name: "Collection customer"})
	if err != nil {
		t.Fatal(err)
	}
	// Retain immutable/audited fixtures for the lifetime of the disposable database.
	if err := repository.NewAuditRepository(db).Append(ctx, &models.AuditLog{TenantID: f.tenantID, EventType: "TEST.COLLECTION_FIXTURE", ResourceType: "customer", ResourceID: customer.ID.String(), Action: "READ", Status: "success"}); err != nil {
		t.Fatal(err)
	}
	return db, f, customer
}

func TestInvoiceIssueWithApprovalAndUpdatedCreditLimit(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	workspace := repository.NewWorkspaceRepository(db)
	svc := service.NewWorkspaceService(workspace)
	if _, err := db.Pool.Exec(ctx, `INSERT INTO branch_workflow_settings (tenant_id,require_journal_approval) VALUES ($1,true) ON CONFLICT (tenant_id) DO UPDATE SET require_journal_approval=true`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	input := models.CreateInvoiceInput{CustomerID: customer.ID, InvoiceType: "credit", DueDate: models.ColomboBusinessDate(time.Now().AddDate(0, 0, 30)), Lines: []models.CreateInvoiceLineInput{{Description: "Approval invoice", Quantity: "1", UnitPrice: "100", TaxRate: "0"}}}
	invoice, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, input)
	if err != nil {
		t.Fatal(err)
	}
	sent, err := svc.SendInvoice(ctx, f.tenantID, invoice.ID)
	if err != nil || sent.Status != "sent" {
		t.Fatalf("issue with approval: %+v %v", sent, err)
	}
	var requests int
	if err := db.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM approval_requests WHERE tenant_id=$1 AND state='pending_approval'`, f.tenantID).Scan(&requests); err != nil || requests != 1 {
		t.Fatalf("approval requests=%d err=%v", requests, err)
	}
	var auditCount int
	if err := db.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM audit_logs WHERE tenant_id=$1 AND event_type='ACC.INVOICE_JOURNAL_SUBMITTED' AND action='SUBMIT'`, f.tenantID).Scan(&auditCount); err != nil || auditCount != 1 {
		t.Fatalf("issue audit count=%d err=%v", auditCount, err)
	}
	another, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, input)
	if err != nil {
		t.Fatal(err)
	}
	zero := "0.00"
	if _, err := workspace.UpdateCustomer(ctx, f.tenantID, customer.ID, models.UpdateCustomerInput{CreditLimit: &zero}); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SendInvoice(ctx, f.tenantID, another.ID); err == nil {
		t.Fatal("issue ignored changed credit limit")
	}
}

func TestOptionalCreditMigrationPreservesLegacyUnlimited(t *testing.T) {
	db := connectWorkflowTestDB(t)
	ctx := context.Background()
	tx, err := db.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE customer_branches (credit_limit NUMERIC(15,2) NOT NULL DEFAULT 0); INSERT INTO customer_branches VALUES (0),(100)`); err != nil {
		t.Fatal(err)
	}
	sqlBytes, err := os.ReadFile("../../internal/database/migrations/043_optional_customer_credit_limits.sql")
	if err != nil {
		t.Fatal(err)
	}
	up := strings.Split(string(sqlBytes), "-- +goose Down")[0]
	if _, err := tx.Exec(ctx, up); err != nil {
		t.Fatal(err)
	}
	var uncapped, finite int
	if err := tx.QueryRow(ctx, `SELECT COUNT(*) FILTER (WHERE credit_limit IS NULL),COUNT(*) FILTER (WHERE credit_limit=100) FROM customer_branches`).Scan(&uncapped, &finite); err != nil || uncapped != 1 || finite != 1 {
		t.Fatalf("migration null=%d finite=%d err=%v", uncapped, finite, err)
	}
}

func createCollectionInvoice(t *testing.T, db *database.DB, f approvalFixture, customerID uuid.UUID, amount, kind string) *models.WorkspaceInvoice {
	t.Helper()
	invoice, err := service.NewWorkspaceService(repository.NewWorkspaceRepository(db)).CreateInvoice(context.Background(), f.tenantID, f.creatorID, models.CreateInvoiceInput{CustomerID: customerID, InvoiceType: kind, DueDate: models.ColomboBusinessDate(time.Now().AddDate(0, 0, 30)), Lines: []models.CreateInvoiceLineInput{{Description: "Service", Quantity: "1", UnitPrice: amount, TaxRate: "0"}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(context.Background(), `UPDATE invoices SET status='sent' WHERE id=$1`, invoice.ID); err != nil {
		t.Fatal(err)
	}
	return invoice
}

// requireApprovalForEveryAmount sets the branch approval threshold to zero so
// document-backed receipts and clearances wait in the approval queue.
func requireApprovalForEveryAmount(t *testing.T, db *database.DB, tenantID uuid.UUID) {
	t.Helper()
	if _, err := db.Pool.Exec(context.Background(), `INSERT INTO governance_policies(tenant_id, approval_threshold_lkr) VALUES($1, 0)
		ON CONFLICT (tenant_id) DO UPDATE SET approval_threshold_lkr = 0`, tenantID); err != nil {
		t.Fatal(err)
	}
}

func receiptAudit(f approvalFixture, id uuid.UUID) *models.AuditLog {
	return &models.AuditLog{TenantID: f.tenantID, ActorID: &f.creatorID, ActorRole: string(models.RoleAccountant), ActorEmail: "collector@example.test", EventType: "ACC.JOURNAL_POSTED", ResourceType: "journal_entry", ResourceID: id.String(), Action: "POST", Status: "success"}
}

func TestInvoiceCollectionsReserveSettleAndCancel(t *testing.T) {
	db, f, customer := collectionFixture(t)
	requireApprovalForEveryAmount(t, db, f.tenantID)
	ctx := context.Background()
	workspace := repository.NewWorkspaceRepository(db)
	invoices := repository.NewInvoiceRepository(db)
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100.00", "credit")
	date, _ := time.Parse("2006-01-02", invoice.InvoiceDate)
	pay := &models.InvoicePaymentRequest{InvoiceID: invoice.ID, PaymentDate: date, Amount: decimal.NewFromInt(40), PaymentMethod: "bank_transfer", Reference: "BANK-REF-1", Notes: "First instalment"}
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, pay); err != nil {
		t.Fatal(err)
	}
	check := func(paid, pending, available string) {
		t.Helper()
		rows, _, err := workspace.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 50})
		if err != nil {
			t.Fatal(err)
		}
		for _, row := range rows {
			if row.ID == invoice.ID {
				if row.PaidAmount != paid || row.PendingAmount != pending || row.AvailableToCollect != available {
					t.Fatalf("unexpected invoice %+v", row)
				}
				return
			}
		}
		t.Fatal("invoice missing")
	}
	check("0.00", "40.00", "60.00")
	firstJournal := pay.JournalEntryID
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, pay); err != nil || pay.JournalEntryID != firstJournal {
		t.Fatalf("retry created another receipt: %v", err)
	}
	check("0.00", "40.00", "60.00")
	changed := *pay
	changed.Amount = decimal.NewFromInt(30)
	// A fresh client retry re-sends only the amount/method; it does not carry the
	// tenders the service normalized on the previous call.
	changed.Tenders = nil
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, &changed); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("changed retry accepted: %v", err)
	}
	tooMuch := *pay
	tooMuch.ID = uuid.Nil
	tooMuch.Amount = decimal.NewFromInt(61)
	tooMuch.Tenders = nil
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, &tooMuch); !errors.Is(err, repository.ErrPaymentExceedsBalance) {
		t.Fatalf("over-reservation: %v", err)
	}
	var book, code string
	if err := db.Pool.QueryRow(ctx, `SELECT b.book_type,a.account_code FROM journal_entries j JOIN accounting_books b ON b.id=j.book_id JOIN journal_line_items l ON l.journal_entry_id=j.id AND l.debit_credit='debit' JOIN accounts a ON a.id=l.account_id WHERE j.id=$1`, pay.JournalEntryID).Scan(&book, &code); err != nil {
		t.Fatal(err)
	}
	if book != "bank" || code != "1010" {
		t.Fatalf("wrong bank receipt book=%s code=%s", book, code)
	}
	if _, err := db.Pool.Exec(ctx, `DELETE FROM governance_policies WHERE tenant_id=$1`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	if posted, err := repository.NewJournalRepository(db).DirectPostDraftIfAllowed(ctx, f.tenantID, pay.JournalEntryID, f.creatorID, receiptAudit(f, pay.JournalEntryID)); err != nil || !posted {
		t.Fatalf("post receipt: %t %v", posted, err)
	}
	requireApprovalForEveryAmount(t, db, f.tenantID)
	check("40.00", "0", "60.00")
	history, meta, err := workspace.ListInvoiceCollections(ctx, f.tenantID, invoice.ID, models.PageParams{Limit: 10})
	if err != nil || meta.Total != 1 || len(history) != 1 {
		t.Fatalf("history=%+v %v %v", history, meta, err)
	}
	if history[0].Reference != "BANK-REF-1" || history[0].Status != "posted" || history[0].PaymentDate != invoice.InvoiceDate {
		t.Fatalf("lost receipt context %+v", history[0])
	}
	// The next receipt may reuse the customer's reference without a duplicate journal reference.
	next := &models.InvoicePaymentRequest{InvoiceID: invoice.ID, PaymentDate: date, Amount: decimal.NewFromInt(60), PaymentMethod: "cash", Reference: "BANK-REF-1"}
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, next); err != nil {
		t.Fatal(err)
	}
	if _, err := workspace.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: invoice.InvoiceDate, CountedCash: "0"}); !errors.Is(err, repository.ErrReceiptDayLocked) {
		t.Fatalf("closed while receipt pending: %v", err)
	}
	approval := service.NewApprovalService(repository.NewApprovalRepository(db))
	journalSvc := service.NewJournalService(repository.NewJournalRepository(db), approval)
	if _, err := journalSvc.CancelJournalEntry(ctx, f.creatorID, f.tenantID, next.JournalEntryID, "collector@example.test", models.RoleBranchAdmin); err != nil {
		t.Fatalf("cancel unsubmitted receipt: %v", err)
	}
	check("40.00", "0", "60.00")
	// Missing receipt configuration is atomic and does not settle or reserve an invoice.
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET is_active=false WHERE tenant_id=$1 AND account_code='1000'`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	missing := *next
	missing.ID = uuid.Nil
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, &missing); err == nil {
		t.Fatal("missing cash account accepted")
	}
	check("40.00", "0", "60.00")
	// Audit failure must roll the journal and reservation back together.
	badAudit := receiptAudit(f, uuid.New())
	badAudit.BeforeJSON = map[string]any{"unsupported": func() {}}
	rollback := &models.InvoicePaymentRequest{TenantID: f.tenantID, CreatedBy: f.creatorID, InvoiceID: invoice.ID, PaymentDate: date, Amount: decimal.NewFromInt(10), PaymentMethod: "bank_transfer"}
	if err := invoices.CreatePaymentRequest(ctx, rollback, false, badAudit); err == nil {
		t.Fatal("invalid audit accepted")
	}
	check("40.00", "0", "60.00")
	if _, err := db.Pool.Exec(ctx, `UPDATE accounts SET is_active=true WHERE tenant_id=$1 AND account_code='1000'`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	final := &models.InvoicePaymentRequest{InvoiceID: invoice.ID, PaymentDate: date, Amount: decimal.NewFromInt(60), PaymentMethod: "cash"}
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleCashier, final); err != nil {
		t.Fatal(err)
	}
	if final.JournalState != models.JournalStatePendingApproval {
		t.Fatalf("counter receipt state=%s", final.JournalState)
	}
	// A reviewer who may post approves and posts in one step.
	if _, err := journalSvc.ApproveJournalEntry(ctx, f.reviewerID, f.tenantID, final.JournalEntryID, "reviewer@example.test", models.RoleBranchAdmin); err != nil {
		t.Fatal(err)
	}
	check("100.00", "0", "0.00")
	// The fixture's unrelated initial journal is still a draft; resolve it before closing cash.
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET state='cancelled' WHERE tenant_id=$1 AND id=$2 AND state='draft'`, f.tenantID, f.entry.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := workspace.SubmitDailyClose(ctx, f.tenantID, f.creatorID, models.SubmitDailyCloseInput{CloseDate: invoice.InvoiceDate, CountedCash: "60.00"}); err != nil {
		t.Fatal(err)
	}
	second := createCollectionInvoice(t, db, f, customer.ID, "200.00", "cash")
	for _, method := range []string{"cash", "bank_transfer", "card", "cheque"} {
		pay := &models.InvoicePaymentRequest{InvoiceID: second.ID, PaymentDate: date, Amount: decimal.NewFromInt(10), PaymentMethod: method}
		err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, pay)
		if method == "cheque" {
			if !errors.Is(err, service.ErrChequeRegisterRequired) {
				t.Fatalf("cheque bypassed register: %v", err)
			}
			continue
		}
		if method == "cash" {
			if !errors.Is(err, repository.ErrReceiptDayLocked) {
				t.Fatalf("closed cash day accepted: %v", err)
			}
			continue
		}
		if err != nil {
			t.Fatalf("%s should use bank on closed cash day: %v", method, err)
		}
		if _, err := journalSvc.CancelJournalEntry(ctx, f.creatorID, f.tenantID, pay.JournalEntryID, "collector@example.test", models.RoleBranchAdmin); err != nil {
			t.Fatal(err)
		}
	}
	// Tenant boundary and pagination apply to history too.
	if _, _, err := workspace.ListInvoiceCollections(ctx, uuid.New(), invoice.ID, models.PageParams{Limit: 10}); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("cross-tenant history: %v", err)
	}
}

func TestOptionalCreditLimitEnforcementAndConcurrentDrafts(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	repo := repository.NewWorkspaceRepository(db)
	if customer.CreditLimit != nil {
		t.Fatalf("blank limit=%v", customer.CreditLimit)
	}
	zero := "0.00"
	updated, err := repo.UpdateCustomer(ctx, f.tenantID, customer.ID, models.UpdateCustomerInput{CreditLimit: &zero})
	if err != nil || updated.CreditLimit == nil || *updated.CreditLimit != "0.00" {
		t.Fatalf("zero update %+v %v", updated, err)
	}
	svc := service.NewWorkspaceService(repo)
	draft := models.CreateInvoiceInput{CustomerID: customer.ID, InvoiceType: "credit", DueDate: models.ColomboBusinessDate(time.Now().AddDate(0, 0, 30)), Lines: []models.CreateInvoiceLineInput{{Description: "Item", Quantity: "1", UnitPrice: "70.00", TaxRate: "0"}}}
	if _, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, draft); err == nil {
		t.Fatal("zero cap allowed credit")
	}
	empty := ""
	updated, err = repo.UpdateCustomer(ctx, f.tenantID, customer.ID, models.UpdateCustomerInput{CreditLimit: &empty})
	if err != nil || updated.CreditLimit != nil {
		t.Fatalf("clear limit %+v %v", updated, err)
	}
	limit := "100.00"
	if _, err := repo.UpdateCustomer(ctx, f.tenantID, customer.ID, models.UpdateCustomerInput{CreditLimit: &limit}); err != nil {
		t.Fatal(err)
	}
	updated, err = repo.UpdateCustomer(ctx, f.tenantID, customer.ID, models.UpdateCustomerInput{})
	if err != nil || updated.CreditLimit == nil || *updated.CreditLimit != "100.00" {
		t.Fatalf("omission changed cap %+v %v", updated, err)
	}
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, draft)
			results <- err
		}()
	}
	wg.Wait()
	close(results)
	successes, denied := 0, 0
	for err := range results {
		if err == nil {
			successes++
		} else {
			var capErr *models.InvoiceCreditLimitError
			if errors.As(err, &capErr) {
				denied++
			} else {
				t.Fatal(err)
			}
		}
	}
	if successes != 1 || denied != 1 {
		t.Fatalf("credit race success=%d denied=%d", successes, denied)
	}
	rows, _, err := repo.ListCustomers(ctx, f.tenantID, models.PageParams{Limit: 50})
	if err != nil || len(rows) != 1 || rows[0].CreditLimit == nil {
		t.Fatalf("customer projection=%+v err=%v", rows, err)
	}
}

func TestConcurrentInvoiceCollectionsCannotOverReserve(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	date, _ := time.Parse("2006-01-02", invoice.InvoiceDate)
	svc := service.NewInvoiceService(repository.NewInvoiceRepository(db), nil)
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			payment := &models.InvoicePaymentRequest{InvoiceID: invoice.ID, PaymentDate: date, Amount: decimal.NewFromInt(80), PaymentMethod: "bank_transfer"}
			results <- svc.RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, payment)
		}()
	}
	wg.Wait()
	close(results)
	ok, denied := 0, 0
	for err := range results {
		if err == nil {
			ok++
		} else if errors.Is(err, repository.ErrPaymentExceedsBalance) {
			denied++
		} else {
			t.Fatal(err)
		}
	}
	if ok != 1 || denied != 1 {
		t.Fatalf("collection race successes=%d denied=%d", ok, denied)
	}
}

// Receipts queued before receipts started posting on their own can be finished by the person who recorded them.
func TestSubmitterCanApproveQueuedReceiptBelowThreshold(t *testing.T) {
	db, f, customer := collectionFixture(t)
	requireApprovalForEveryAmount(t, db, f.tenantID)
	ctx := context.Background()
	invoices := repository.NewInvoiceRepository(db)
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100.00", "credit")
	date, _ := time.Parse("2006-01-02", invoice.InvoiceDate)
	pay := &models.InvoicePaymentRequest{InvoiceID: invoice.ID, PaymentDate: date, Amount: decimal.NewFromInt(40), PaymentMethod: "bank_transfer", Reference: "BANK-REF-SELF"}
	if err := service.NewInvoiceService(invoices, nil).RecordPayment(ctx, f.creatorID, f.tenantID, "collector@example.test", models.RoleAccountant, pay); err != nil {
		t.Fatal(err)
	}
	approvals := service.NewApprovalService(repository.NewApprovalRepository(db))
	if _, err := approvals.SubmitJournal(ctx, f.creatorID, f.tenantID, pay.JournalEntryID, "collector@example.test", models.RoleAccountant); err != nil {
		t.Fatal(err)
	}
	if _, err := approvals.ApproveJournal(ctx, f.creatorID, f.tenantID, pay.JournalEntryID, "collector@example.test", models.RoleAccountant); !errors.Is(err, service.ErrSelfApproval) {
		t.Fatalf("above threshold self-approval: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `DELETE FROM governance_policies WHERE tenant_id=$1`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	list, err := repository.NewApprovalRepository(db).List(ctx, f.tenantID, models.ApprovalStatePendingApproval)
	if err != nil {
		t.Fatal(err)
	}
	flagged := false
	for _, item := range list {
		flagged = flagged || (item.EntityID == pay.JournalEntryID && item.SelfApprovable)
	}
	if !flagged {
		t.Fatal("queue should flag the receipt as self-approvable")
	}
	req, err := approvals.ApproveJournal(ctx, f.creatorID, f.tenantID, pay.JournalEntryID, "collector@example.test", models.RoleAccountant)
	if err != nil || req.State != models.ApprovalStatePosted {
		t.Fatalf("submitter approve & post: %v %+v", err, req)
	}
}
