package repository_test

import (
	"bytes"
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"image"
	"image/png"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestChequeReceivableLifecycle(t *testing.T) {
	db, f, customer := collectionFixture(t)
	requireApprovalForEveryAmount(t, db, f.tenantID)
	ctx := context.Background()
	r := repository.NewWorkspaceRepository(db)
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	date := models.ColomboBusinessDate(time.Now())
	var bank uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&bank); err != nil {
		t.Fatal(err)
	}
	in := models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: inv.ID, ChequeNumber: "000123", BankName: "Customer bank", BankCode: "7010", BranchCode: "001", Amount: "60.00", ReceivedDate: date, ChequeDate: date}
	ch, err := r.ReceiveCheque(ctx, f.tenantID, f.creatorID, in)
	if err != nil {
		t.Fatal(err)
	}
	if ch.BankCode != "7010" || ch.BranchCode != "001" || ch.ChequeNumber != "000123" {
		t.Fatalf("routing identity lost: %+v", ch)
	}
	retry, err := r.ReceiveCheque(ctx, f.tenantID, f.creatorID, in)
	if err != nil || retry.ID != ch.ID {
		t.Fatalf("retry %+v %v", retry, err)
	}
	check := func(paid, pending, available string) {
		t.Helper()
		items, _, err := r.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 20})
		if err != nil {
			t.Fatal(err)
		}
		for _, i := range items {
			if i.ID == inv.ID {
				if !decimal.RequireFromString(i.PaidAmount).Equal(decimal.RequireFromString(paid)) || !decimal.RequireFromString(i.PendingChequeAmount).Equal(decimal.RequireFromString(pending)) || !decimal.RequireFromString(i.AvailableToCollect).Equal(decimal.RequireFromString(available)) {
					t.Fatalf("invoice mismatch %+v", i)
				}
				return
			}
		}
		t.Fatal("invoice missing")
	}
	check("0", "60", "40")
	overviewBefore, err := r.FinancialOverview(ctx, f.tenantID)
	if err != nil || overviewBefore.Outstanding != "100.00" || overviewBefore.PendingCheques != "60.00" || overviewBefore.TotalPaid != "0.00" {
		t.Fatalf("pending cheque misrepresented %+v %v", overviewBefore, err)
	}
	cap := "100"
	if _, err := r.UpdateCustomer(ctx, f.tenantID, customer.ID, models.UpdateCustomerInput{CreditLimit: &cap}); err != nil {
		t.Fatal(err)
	}
	if _, err := service.NewWorkspaceService(r).CreateInvoice(ctx, f.tenantID, f.creatorID, models.CreateInvoiceInput{CustomerID: customer.ID, InvoiceType: "credit", DueDate: date, Lines: []models.CreateInvoiceLineInput{{Description: "Extra credit", Quantity: "1", UnitPrice: "1", TaxRate: "0"}}}); err == nil {
		t.Fatal("pending cheque released customer credit exposure")
	}
	var receiptCount int
	if err := db.Pool.QueryRow(ctx, `SELECT count(*) FROM invoice_payment_requests WHERE tenant_id=$1 AND invoice_id=$2`, f.tenantID, inv.ID).Scan(&receiptCount); err != nil || receiptCount != 0 {
		t.Fatalf("receipt posted early %d %v", receiptCount, err)
	}
	normal := &models.InvoicePaymentRequest{TenantID: f.tenantID, CreatedBy: f.creatorID, InvoiceID: inv.ID, PaymentDate: time.Now(), PaymentMethod: "cash", Amount: decimal.NewFromInt(50)}
	if err := repository.NewInvoiceRepository(db).CreatePaymentRequest(ctx, normal, false, receiptAudit(f, uuid.New())); !errors.Is(err, repository.ErrPaymentExceedsBalance) {
		t.Fatalf("pending cheque not reserved: %v", err)
	}
	act := func(action string, bankID uuid.UUID) *models.Cheque {
		t.Helper()
		row, err := r.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, action, models.ChequeActionInput{RequestID: uuid.New(), Date: date, BankAccountID: bankID, Reason: "Returned unpaid"})
		if err != nil {
			t.Fatalf("%s: %v", action, err)
		}
		return row
	}
	ch = act("deposit", bank)
	check("0", "60", "40")
	ch = act("clear", uuid.Nil)
	if ch.Status != "clearing" || ch.JournalEntryID == nil {
		t.Fatalf("expected approval journal %+v", ch)
	}
	check("0", "60", "40")
	post := func(id uuid.UUID) {
		t.Helper()
		a := repository.NewApprovalRepository(db)
		if _, err := a.TransitionJournalByEntry(ctx, f.tenantID, id, models.ApprovalStateApproved, f.reviewerID, "", receiptAudit(f, id)); err != nil {
			t.Fatal(err)
		}
		if _, err := a.TransitionJournalByEntry(ctx, f.tenantID, id, models.ApprovalStatePosted, f.reviewerID, "", receiptAudit(f, id)); err != nil {
			t.Fatal(err)
		}
	}
	// Reject edited journals atomically: ledger date and amount must match the receipt.
	approval := repository.NewApprovalRepository(db)
	if _, err := approval.TransitionJournalByEntry(ctx, f.tenantID, *ch.JournalEntryID, models.ApprovalStateApproved, f.reviewerID, "", receiptAudit(f, *ch.JournalEntryID)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET entry_date=entry_date+1 WHERE tenant_id=$1 AND id=$2`, f.tenantID, *ch.JournalEntryID); err != nil {
		t.Fatal(err)
	}
	if _, err := approval.TransitionJournalByEntry(ctx, f.tenantID, *ch.JournalEntryID, models.ApprovalStatePosted, f.reviewerID, "", receiptAudit(f, *ch.JournalEntryID)); !errors.Is(err, repository.ErrFinancialOperation) {
		t.Fatalf("edited clearance date posted: %v", err)
	}
	check("0", "60", "40")
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_entries SET entry_date=$3::date WHERE tenant_id=$1 AND id=$2`, f.tenantID, *ch.JournalEntryID, date); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_line_items SET amount=10 WHERE tenant_id=$1 AND journal_entry_id=$2`, f.tenantID, *ch.JournalEntryID); err != nil {
		t.Fatal(err)
	}
	if _, err := approval.TransitionJournalByEntry(ctx, f.tenantID, *ch.JournalEntryID, models.ApprovalStatePosted, f.reviewerID, "", receiptAudit(f, *ch.JournalEntryID)); !errors.Is(err, repository.ErrFinancialOperation) {
		t.Fatalf("edited clearance amount posted: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE journal_line_items SET amount=60 WHERE tenant_id=$1 AND journal_entry_id=$2`, f.tenantID, *ch.JournalEntryID); err != nil {
		t.Fatal(err)
	}
	if _, err := approval.TransitionJournalByEntry(ctx, f.tenantID, *ch.JournalEntryID, models.ApprovalStatePosted, f.reviewerID, "", receiptAudit(f, *ch.JournalEntryID)); err != nil {
		t.Fatal(err)
	}

	check("60", "0", "40")
	listed, err := r.ListCheques(ctx, f.tenantID, models.PageParams{Limit: 10, InvoiceID: inv.ID.String()})
	if err != nil || len(listed.Cheques) != 1 || listed.Cheques[0].Status != "cleared" {
		t.Fatalf("cheque state %+v %v", listed, err)
	}
	ch = act("dishonour", uuid.Nil)
	if ch.Status != "reversal_pending" || ch.ReversalJournalID == nil {
		t.Fatalf("no reversal %+v", ch)
	}
	check("60", "0", "40")
	post(*ch.ReversalJournalID)
	check("0", "0", "100")
	aging, err := r.GetARAgingReport(ctx, f.tenantID, date)
	if err != nil || aging.TotalOutstanding != "100.00" {
		t.Fatalf("AR after bounce %+v %v", aging, err)
	}
	flows, err := r.QueryPostedCashFlow(ctx, f.tenantID, "", date)
	if err != nil {
		t.Fatal(err)
	}
	for _, flow := range flows {
		if flow.BookType == "bank" && !decimal.RequireFromString(flow.ClosingBalance).IsZero() {
			t.Fatalf("bank not restored %+v", flow)
		}
	}
	if _, err := service.NewJournalService(repository.NewJournalRepository(db), nil).ReverseJournalEntry(ctx, f.reviewerID, f.tenantID, *ch.ReversalJournalID, "reviewer@example.test", models.RoleAccountant); !errors.Is(err, repository.ErrFinancialOperation) {
		t.Fatalf("dishonour journal reversed independently: %v", err)
	}
	ch = act("represent", uuid.Nil)
	check("0", "60", "40")
	ch = act("deposit", bank)
	ch = act("clear", uuid.Nil)
	post(*ch.JournalEntryID)
	check("60", "0", "40")
	history, err := r.ListChequeEvents(ctx, f.tenantID, ch.ID, models.PageParams{Limit: 20})
	if err != nil || history.Pagination.Total < 10 {
		t.Fatalf("lost cheque lifecycle history %+v %v", history, err)
	}
	overview, err := r.FinancialOverview(ctx, f.tenantID)
	if err != nil || overview.TotalBilled != "100.00" || overview.TotalPaid != "60.00" {
		t.Fatalf("sale recognized twice %+v %v", overview, err)
	}

}
func TestChequeConcurrentReservationAndPostDate(t *testing.T) {
	db, f, c := collectionFixture(t)
	ctx := context.Background()
	r := repository.NewWorkspaceRepository(db)
	inv := createCollectionInvoice(t, db, f, c.ID, "100", "credit")
	date := models.ColomboBusinessDate(time.Now())
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for _, number := range []string{"A", "B"} {
		wg.Add(1)
		go func(number string) {
			defer wg.Done()
			_, err := r.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: inv.ID, ChequeNumber: number, BankName: "Bank", Amount: "60", ReceivedDate: date, ChequeDate: date})
			results <- err
		}(number)
	}
	wg.Wait()
	close(results)
	success := 0
	for err := range results {
		if err == nil {
			success++
		} else if !errors.Is(err, repository.ErrPaymentExceedsBalance) {
			t.Fatal(err)
		}
	}
	if success != 1 {
		t.Fatalf("concurrent reservations %d", success)
	}
	ch, err := r.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: inv.ID, ChequeNumber: "Future", BankName: "Bank", Amount: "10", ReceivedDate: date, ChequeDate: models.ColomboBusinessDate(time.Now().AddDate(0, 0, 10))})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, "deposit", models.ChequeActionInput{RequestID: uuid.New(), Date: date, BankAccountID: uuid.New()}); !errors.Is(err, repository.ErrFinancialOperation) {
		t.Fatalf("future cheque deposited: %v", err)
	}
	if _, err := service.NewWorkspaceService(r).ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, models.RoleSalesperson, "clear", models.ChequeActionInput{RequestID: uuid.New(), Date: date}); !errors.Is(err, service.ErrAccountingForbidden) {
		t.Fatalf("salesperson cleared: %v", err)
	}
	if _, err := r.ActOnCheque(ctx, uuid.New(), f.creatorID, ch.ID, "cancel", models.ChequeActionInput{RequestID: uuid.New(), Date: date, Reason: "Cancel"}); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("tenant leak: %v", err)
	}
}

func TestChequeCancelClearanceAndRuntimeIsolation(t *testing.T) {
	db, f, c := collectionFixture(t)
	requireApprovalForEveryAmount(t, db, f.tenantID)
	ctx := context.Background()
	r := repository.NewWorkspaceRepository(db)
	inv := createCollectionInvoice(t, db, f, c.ID, "100", "credit")
	date := models.ColomboBusinessDate(time.Now())
	ch, err := r.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: inv.ID, ChequeNumber: "CANCEL-CLEAR", BankName: "Bank", Amount: "20", ReceivedDate: date, ChequeDate: date})
	if err != nil {
		t.Fatal(err)
	}
	var bank uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&bank); err != nil {
		t.Fatal(err)
	}
	if _, err := r.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, "deposit", models.ChequeActionInput{RequestID: uuid.New(), Date: date, BankAccountID: bank}); err != nil {
		t.Fatal(err)
	}
	ch, err = r.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, "clear", models.ChequeActionInput{RequestID: uuid.New(), Date: date})
	if err != nil {
		t.Fatal(err)
	}
	js := service.NewJournalService(repository.NewJournalRepository(db), service.NewApprovalService(repository.NewApprovalRepository(db)))
	if _, err := js.CancelJournalEntry(ctx, f.creatorID, f.tenantID, *ch.JournalEntryID, "collector@example.test", models.RoleBranchAdmin); err != nil {
		t.Fatal(err)
	}
	rows, _, err := r.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 10, InvoiceID: inv.ID.String()})
	if err != nil || len(rows) != 1 || rows[0].PaidAmount != "0.00" || rows[0].AvailableToCollect != "80.00" {
		t.Fatalf("cancel lost reservation %+v %v", rows, err)
	}
	action := models.ChequeActionInput{RequestID: uuid.New(), Date: date, Reason: "Bank returned unpaid"}
	for i := 0; i < 2; i++ {
		ch, err = r.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, "dishonour", action)
		if err != nil || ch.Status != "dishonoured" {
			t.Fatalf("dishonour retry %+v %v", ch, err)
		}
	}
	rows, _, err = r.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 10, InvoiceID: inv.ID.String()})
	if err != nil || rows[0].AvailableToCollect != "100.00" {
		t.Fatalf("dishonour retained reservation %+v %v", rows, err)
	}
	history, err := r.ListChequeEvents(ctx, f.tenantID, ch.ID, models.PageParams{Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, e := range history.Events {
		if e.Action == "dishonour" && e.Reason == action.Reason {
			found = true
		}
	}
	if !found {
		t.Fatal("dishonour reason missing from history")
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE cheque_events SET action='tamper' WHERE tenant_id=$1 AND cheque_id=$2`, f.tenantID, ch.ID); err == nil {
		t.Fatal("cheque events can be edited")
	}
	if dsn := os.Getenv("TEST_RUNTIME_DATABASE_URL"); dsn != "" {
		runtime, err := database.Connect(ctx, dsn)
		if err != nil {
			t.Fatal(err)
		}
		defer runtime.Close()
		var count int
		if err := runtime.Pool.QueryRow(ctx, `SELECT count(*) FROM cheques`).Scan(&count); err != nil || count != 0 {
			t.Fatalf("unscoped runtime cheque leak %d %v", count, err)
		}
		rr := repository.NewWorkspaceRepository(runtime)
		list, err := rr.ListCheques(ctx, f.tenantID, models.PageParams{Limit: 10, InvoiceID: inv.ID.String()})
		if err != nil || list.Pagination.Total != 1 {
			t.Fatalf("scoped runtime list %+v %v", list, err)
		}
		if _, err := rr.ListChequeEvents(ctx, uuid.New(), ch.ID, models.PageParams{Limit: 10}); !errors.Is(err, repository.ErrNotFound) {
			t.Fatalf("cross tenant history leak %v", err)
		}
	}
}

func TestChequeOperationsCorrectionsPlanGuardAndEvidence(t *testing.T) {
	db, f, customer := collectionFixture(t)
	requireApprovalForEveryAmount(t, db, f.tenantID)
	ctx := context.Background()
	repo := repository.NewWorkspaceRepository(db)
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	today := models.ColomboBusinessDate(time.Now())
	var bank uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&bank); err != nil {
		t.Fatal(err)
	}
	cheque, err := repo.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: invoice.ID, ChequeNumber: "OPS-001", BankName: "Original bank", Amount: "60.00", ReceivedDate: today, ChequeDate: today})
	if err != nil {
		t.Fatal(err)
	}
	corrected := models.CorrectChequeInput{RequestID: uuid.New(), ChequeNumber: "OPS-002", BankName: "Correct bank", BankCode: "0001", BranchCode: "002", ReceivedDate: today, ChequeDate: today, Notes: "Verified", Reason: "Transcription error"}
	cheque, err = repo.CorrectCheque(ctx, f.tenantID, f.creatorID, cheque.ID, corrected)
	if err != nil {
		t.Fatal(err)
	}
	if cheque.BankCode != "0001" || cheque.BranchCode != "002" {
		t.Fatalf("correction lost codes: %+v", cheque)
	}
	if _, err := repo.CorrectCheque(ctx, f.tenantID, f.creatorID, cheque.ID, corrected); err != nil {
		t.Fatalf("correction retry: %v", err)
	}
	history, err := repo.ListChequeEvents(ctx, f.tenantID, cheque.ID, models.PageParams{Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	if history.Events[0].Before == nil || history.Events[0].Before.ChequeNumber != "OPS-001" || history.Events[0].After.ChequeNumber != "OPS-002" || history.Events[0].After.BankCode != "0001" || history.Events[0].After.BranchCode != "002" || history.Events[0].ActorEmail == "" {
		t.Fatalf("missing correction attribution/snapshot: %+v", history.Events[0])
	}
	list, err := repo.ListCheques(ctx, f.tenantID, models.PageParams{Limit: 25, View: "ready", FromDate: today, ToDate: today})
	if err != nil || list.Pagination.Total != 1 || len(list.Summary) != 1 {
		t.Fatalf("workflow filters: %+v %v", list, err)
	}
	action := func(kind string, feature bool) (*models.Cheque, error) {
		return repo.ActOnCheque(ctx, f.tenantID, f.creatorID, cheque.ID, kind, models.ChequeActionInput{RequestID: uuid.New(), Date: today, BankAccountID: bank, Reason: "Verified operation"}, feature)
	}
	if _, err = action("cancel", false); err != nil {
		t.Fatal(err)
	}
	if cheque, err = action("reopen", false); err != nil || cheque.Status != "received" {
		t.Fatalf("reopen: %+v %v", cheque, err)
	}
	if cheque, err = action("deposit", false); err != nil {
		t.Fatal(err)
	}
	if _, err = action("clear", false); !errors.Is(err, repository.ErrChequeApprovalPlanConflict) {
		t.Fatalf("approval plan conflict not blocked: %v", err)
	}
	cheque, err = repo.GetCheque(ctx, f.tenantID, cheque.ID)
	if err != nil || cheque.Status != "deposited" || cheque.PaymentRequestID != nil {
		t.Fatalf("clearance did not roll back: %+v %v", cheque, err)
	}
	if _, err = repo.CorrectCheque(ctx, f.tenantID, f.creatorID, cheque.ID, models.CorrectChequeInput{RequestID: uuid.New(), ChequeNumber: "MUTATED", BankName: "Bank", ReceivedDate: today, ChequeDate: today, Reason: "not allowed"}); err == nil {
		t.Fatal("deposited cheque was corrected")
	}
	item := models.ChequeEvidence{ID: uuid.New(), Name: "Deposit.pdf", Kind: "deposit", MediaType: "application/pdf", Size: 20, StorageKey: uuid.NewString()}
	if err := repo.AddChequeEvidence(ctx, f.tenantID, f.creatorID, cheque.ID, item); err != nil {
		t.Fatal(err)
	}
	items, err := repo.ListChequeEvidence(ctx, f.tenantID, cheque.ID)
	if err != nil || len(items) != 1 || items[0].ActorEmail == "" {
		t.Fatalf("evidence: %+v %v", items, err)
	}
	if _, err := repo.GetChequeEvidence(ctx, uuid.New(), cheque.ID, item.ID); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("cross tenant evidence: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `UPDATE cheque_evidence SET original_name='tamper' WHERE id=$1`, item.ID); err == nil {
		t.Fatal("evidence metadata is mutable")
	}
	if cheque, err = action("clear", true); err != nil || cheque.JournalState != "pending_approval" {
		t.Fatalf("clearance with feature: %+v %v", cheque, err)
	}
}
func TestChequeReopenRechecksAvailableBalance(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	repo := repository.NewWorkspaceRepository(db)
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	today := models.ColomboBusinessDate(time.Now())
	receive := func(number string) *models.Cheque {
		ch, err := repo.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: invoice.ID, ChequeNumber: number, BankName: "Bank", Amount: "100.00", ReceivedDate: today, ChequeDate: today})
		if err != nil {
			t.Fatal(err)
		}
		return ch
	}
	first := receive("REOPEN-1")
	in := models.ChequeActionInput{RequestID: uuid.New(), Date: today, Reason: "Wrong record"}
	if _, err := repo.ActOnCheque(ctx, f.tenantID, f.creatorID, first.ID, "cancel", in); err != nil {
		t.Fatal(err)
	}
	receive("REOPEN-2")
	in.RequestID = uuid.New()
	if _, err := repo.ActOnCheque(ctx, f.tenantID, f.creatorID, first.ID, "reopen", in); !errors.Is(err, repository.ErrPaymentExceedsBalance) {
		t.Fatalf("over-reservation on reopen: %v", err)
	}
}

func TestChequeDocumentServiceTenantIsolation(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	repo := repository.NewWorkspaceRepository(db)
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	today := models.ColomboBusinessDate(time.Now())
	ch, err := repo.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: invoice.ID, ChequeNumber: "DOC-1", BankName: "Bank", Amount: "50.00", ReceivedDate: today, ChequeDate: today})
	if err != nil {
		t.Fatal(err)
	}
	directory := t.TempDir()
	store := storage.NewLocalReceiptStore(directory, "/private/")
	documents := service.NewChequeDocumentService(repo, store)
	var data bytes.Buffer
	_ = png.Encode(&data, image.NewRGBA(image.Rect(0, 0, 2, 2)))
	if err := documents.Upload(ctx, uuid.New(), f.creatorID, ch.ID, "name.exe", "cheque", data.Bytes()); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("cross tenant upload: %v", err)
	}
	files, _ := os.ReadDir(directory)
	if len(files) != 0 {
		t.Fatal("cross tenant upload wrote a file")
	}
	if err := documents.Upload(ctx, f.tenantID, f.creatorID, ch.ID, "name.exe", "cheque", data.Bytes()); err != nil {
		t.Fatal(err)
	}
	items, err := documents.List(ctx, f.tenantID, ch.ID)
	if err != nil || len(items) != 1 || items[0].Name != "name.png" {
		t.Fatalf("evidence metadata: %+v %v", items, err)
	}
	if _, _, err := documents.Download(ctx, uuid.New(), f.creatorID, ch.ID, items[0].ID); !errors.Is(err, repository.ErrNotFound) {
		t.Fatalf("cross tenant download: %v", err)
	}
	pdf, _, err := documents.PDF(ctx, f.tenantID, f.creatorID, ch.ID, "receipt")
	if err != nil || !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatalf("receipt document: %v", err)
	}
	if _, _, err := documents.PDF(ctx, f.tenantID, f.creatorID, ch.ID, "deposit"); err == nil {
		t.Fatal("deposit document before deposit")
	}
	if dsn := os.Getenv("TEST_RUNTIME_DATABASE_URL"); dsn != "" {
		runtime, err := database.Connect(ctx, dsn)
		if err != nil {
			t.Fatal(err)
		}
		defer runtime.Close()
		docs := service.NewChequeDocumentService(repository.NewWorkspaceRepository(runtime), store)
		body, _, err := docs.Download(ctx, f.tenantID, f.creatorID, ch.ID, items[0].ID)
		if err != nil || !bytes.Equal(body, data.Bytes()) {
			t.Fatalf("runtime evidence read: %v", err)
		}
		if _, err := docs.List(ctx, uuid.New(), ch.ID); !errors.Is(err, repository.ErrNotFound) {
			t.Fatalf("runtime cross tenant list: %v", err)
		}
	}
	unicodeName := strings.Repeat("a", 149) + "\u0d85.png"
	if err := documents.Upload(ctx, f.tenantID, f.creatorID, ch.ID, unicodeName, "other", data.Bytes()); err != nil {
		t.Fatalf("valid Unicode filename: %v", err)
	}
	for index := 2; index < 10; index++ {
		if err := documents.Upload(ctx, f.tenantID, f.creatorID, ch.ID, "copy.png", "other", data.Bytes()); err != nil {
			t.Fatal(err)
		}
	}
	if err := documents.Upload(ctx, f.tenantID, f.creatorID, ch.ID, "overflow.png", "other", data.Bytes()); err == nil {
		t.Fatal("evidence file limit bypassed")
	}
	files, _ = os.ReadDir(directory)
	if len(files) != 10 {
		t.Fatalf("orphan after rejected upload: %d files", len(files))
	}
}

type chequeFeatureProbe struct{ calls int }

func (p *chequeFeatureProbe) HasFeature(context.Context, uuid.UUID, string) (bool, error) {
	p.calls++
	return false, nil
}
func TestChequeDishonourAlwaysResolvesFeatureBeforeLockedState(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	repo := repository.NewWorkspaceRepository(db)
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	today := models.ColomboBusinessDate(time.Now())
	var bank uuid.UUID
	_ = db.Pool.QueryRow(ctx, `SELECT id FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&bank)
	ch, err := repo.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: invoice.ID, ChequeNumber: "RACE-GUARD", BankName: "Bank", Amount: "50.00", ReceivedDate: today, ChequeDate: today})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, "deposit", models.ChequeActionInput{RequestID: uuid.New(), Date: today, BankAccountID: bank}); err != nil {
		t.Fatal(err)
	}
	probe := &chequeFeatureProbe{}
	svc := service.NewWorkspaceService(repo)
	svc.SetChequeFeatureChecker(probe)
	result, err := svc.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, models.RoleAccountant, "dishonour", models.ChequeActionInput{RequestID: uuid.New(), Date: today, Reason: "Returned unpaid"})
	if err != nil || result.Status != "dishonoured" {
		t.Fatalf("nonfinancial dishonour: %+v %v", result, err)
	}
	if probe.calls != 1 {
		t.Fatalf("feature resolution depends on an unlocked cheque status: calls=%d", probe.calls)
	}
}

func TestCollectibleInvoicesExcludeFullyReservedCheques(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	repo := repository.NewWorkspaceRepository(db)
	invoice := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	today := models.ColomboBusinessDate(time.Now())
	receive := func(number, amount string) *models.Cheque {
		t.Helper()
		cheque, err := repo.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: invoice.ID, ChequeNumber: number, BankName: "Bank", Amount: amount, ReceivedDate: today, ChequeDate: today})
		if err != nil {
			t.Fatal(err)
		}
		return cheque
	}
	receive("000001", "60")
	check := func(wantCount int, wantAvailable string) {
		t.Helper()
		rows, meta, err := repo.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 1, InvoiceID: invoice.ID.String(), Collectible: true})
		if err != nil || meta.Total != wantCount || len(rows) != wantCount {
			t.Fatalf("selector rows=%+v meta=%+v err=%v", rows, meta, err)
		}
		if wantCount > 0 && !decimal.RequireFromString(rows[0].AvailableToCollect).Equal(decimal.RequireFromString(wantAvailable)) {
			t.Fatalf("available=%s", rows[0].AvailableToCollect)
		}
	}
	check(1, "40")
	second := receive("000002", "40")
	check(0, "")
	if _, err := repo.ActOnCheque(ctx, f.tenantID, f.creatorID, second.ID, "cancel", models.ChequeActionInput{RequestID: uuid.New(), Date: today, Reason: "Wrong cheque"}); err != nil {
		t.Fatal(err)
	}
	check(1, "40")
}

func TestChequeClearancePostsWithoutSecondApprovalBelowThreshold(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	r := repository.NewWorkspaceRepository(db)
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	date := models.ColomboBusinessDate(time.Now())
	// Branch asks for approval on every journal: clearance is bank-confirmed, so it still posts.
	if _, err := db.Pool.Exec(ctx, `INSERT INTO branch_workflow_settings(tenant_id, require_journal_approval) VALUES($1, true)
		ON CONFLICT (tenant_id) DO UPDATE SET require_journal_approval = true`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	var bank uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&bank); err != nil {
		t.Fatal(err)
	}
	ch, err := r.ReceiveCheque(ctx, f.tenantID, f.creatorID, models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: inv.ID, ChequeNumber: "DIRECT-1", BankName: "Bank", Amount: "60.00", ReceivedDate: date, ChequeDate: date})
	if err != nil {
		t.Fatal(err)
	}
	act := func(action string, feature bool) *models.Cheque {
		t.Helper()
		row, err := r.ActOnCheque(ctx, f.tenantID, f.creatorID, ch.ID, action, models.ChequeActionInput{RequestID: uuid.New(), Date: date, BankAccountID: bank, Reason: "Returned unpaid"}, feature)
		if err != nil {
			t.Fatalf("%s: %v", action, err)
		}
		return row
	}
	act("deposit", true)
	// Without the approval workflow on the plan, small clearances still work.
	ch = act("clear", false)
	if ch.Status != "cleared" || ch.JournalState != "posted" {
		t.Fatalf("clearance waited for approval: %+v", ch)
	}
	rows, _, err := r.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 10, InvoiceID: inv.ID.String()})
	if err != nil || len(rows) != 1 || rows[0].PaidAmount != "60.00" {
		t.Fatalf("invoice not settled by clearance %+v %v", rows, err)
	}
	ch = act("dishonour", true)
	if ch.Status != "dishonoured" {
		t.Fatalf("dishonour reversal waited for approval: %+v", ch)
	}
}
