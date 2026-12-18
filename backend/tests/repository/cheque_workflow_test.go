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

func TestChequeReceivableLifecycle(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	r := repository.NewWorkspaceRepository(db)
	inv := createCollectionInvoice(t, db, f, customer.ID, "100", "credit")
	date := models.ColomboBusinessDate(time.Now())
	var bank uuid.UUID
	if err := db.Pool.QueryRow(ctx, `SELECT id FROM accounts WHERE tenant_id=$1 AND book_purpose='bank'`, f.tenantID).Scan(&bank); err != nil {
		t.Fatal(err)
	}
	in := models.ReceiveChequeInput{RequestID: uuid.New(), InvoiceID: inv.ID, ChequeNumber: "000123", BankName: "Customer bank", Amount: "60.00", ReceivedDate: date, ChequeDate: date}
	ch, err := r.ReceiveCheque(ctx, f.tenantID, f.creatorID, in)
	if err != nil {
		t.Fatal(err)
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
