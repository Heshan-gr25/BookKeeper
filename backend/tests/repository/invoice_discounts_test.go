package repository_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

func TestCreateInvoicePersistsInvoiceLevelDiscount(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	repo := repository.NewWorkspaceRepository(db)
	svc := service.NewWorkspaceService(repo)
	in := models.CreateInvoiceInput{
		CustomerID: customer.ID, InvoiceType: "credit", DiscountPercent: "5",
		DueDate: models.ColomboBusinessDate(time.Now()),
		Lines: []models.CreateInvoiceLineInput{
			{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		},
	}
	inv, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, in)
	if err != nil {
		t.Fatal(err)
	}
	if inv.TotalAmount != "95.00" {
		t.Fatalf("total %s", inv.TotalAmount)
	}
	var pct, amount, sub, tax string
	if err := db.Pool.QueryRow(ctx, `SELECT discount_percent::text, discount_amount::text, subtotal::text, tax_amount::text FROM invoices WHERE tenant_id=$1 AND id=$2`, f.tenantID, inv.ID).
		Scan(&pct, &amount, &sub, &tax); err != nil {
		t.Fatal(err)
	}
	if pct != "5.00" || amount != "5.00" || sub != "95.00" || tax != "0.00" {
		t.Fatalf("persisted pct=%s amount=%s sub=%s tax=%s", pct, amount, sub, tax)
	}
	var lineDisc string
	if err := db.Pool.QueryRow(ctx, `SELECT discount_amount::text FROM invoice_line_items WHERE tenant_id=$1 AND invoice_id=$2`, f.tenantID, inv.ID).Scan(&lineDisc); err != nil {
		t.Fatal(err)
	}
	if lineDisc != "5.00" {
		t.Fatalf("line discount %s", lineDisc)
	}

	invoices, _, err := repo.ListInvoices(ctx, f.tenantID, models.PageParams{Limit: 20})
	if err != nil {
		t.Fatal(err)
	}
	var listed *models.WorkspaceInvoice
	for i := range invoices {
		if invoices[i].ID == inv.ID {
			listed = &invoices[i]
			break
		}
	}
	if listed == nil {
		t.Fatal("created invoice not found in ListInvoices")
	}
	if listed.DiscountAmount != "5.00" {
		t.Fatalf("list discount amount %q, want 5.00", listed.DiscountAmount)
	}
}

func TestCreateInvoiceAmountDiscountPersists(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	svc := service.NewWorkspaceService(repository.NewWorkspaceRepository(db))
	in := models.CreateInvoiceInput{
		CustomerID: customer.ID, InvoiceType: "credit", DiscountType: "amount", DiscountAmount: "5.00",
		DueDate: models.ColomboBusinessDate(time.Now()),
		Lines: []models.CreateInvoiceLineInput{
			{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		},
	}
	inv, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, in)
	if err != nil {
		t.Fatal(err)
	}
	if inv.TotalAmount != "95.00" || inv.DiscountType != "amount" {
		t.Fatalf("invoice %+v", inv)
	}
	var dtype, pct, amount string
	if err := db.Pool.QueryRow(ctx, `SELECT discount_type, discount_percent::text, discount_amount::text FROM invoices WHERE tenant_id=$1 AND id=$2`, f.tenantID, inv.ID).
		Scan(&dtype, &pct, &amount); err != nil {
		t.Fatal(err)
	}
	// The fixed amount is stored alongside the effective percentage it works out to.
	if dtype != "amount" || pct != "5.00" || amount != "5.00" {
		t.Fatalf("persisted type=%s pct=%s amount=%s", dtype, pct, amount)
	}
	var lineType string
	if err := db.Pool.QueryRow(ctx, `SELECT discount_type FROM invoice_line_items WHERE tenant_id=$1 AND invoice_id=$2`, f.tenantID, inv.ID).Scan(&lineType); err != nil {
		t.Fatal(err)
	}
	if lineType != "percent" {
		t.Fatalf("line discount type %q, want the percent default", lineType)
	}
}

func TestCreateInvoicePayNowRecordsReceipt(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	svc := service.NewWorkspaceService(repository.NewWorkspaceRepository(db))
	// Approval keeps both the sales journal and the receipt on the normal queue.
	if _, err := db.Pool.Exec(ctx, `INSERT INTO branch_workflow_settings (tenant_id,require_journal_approval) VALUES ($1,true) ON CONFLICT (tenant_id) DO UPDATE SET require_journal_approval=true`, f.tenantID); err != nil {
		t.Fatal(err)
	}
	in := models.CreateInvoiceInput{
		CustomerID: customer.ID, InvoiceType: "credit",
		DueDate: models.ColomboBusinessDate(time.Now().AddDate(0, 0, 30)),
		PayNow:  true, PaymentMethod: "bank_transfer", PaymentReference: "BANK-REF-PAYNOW",
		Lines: []models.CreateInvoiceLineInput{
			{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		},
	}
	inv, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, in)
	if err != nil {
		t.Fatal(err)
	}
	if inv.Status != "sent" {
		t.Fatalf("paid-now invoice status %q, want sent", inv.Status)
	}
	var requests int
	if err := db.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM invoice_payment_requests WHERE tenant_id=$1 AND invoice_id=$2 AND amount=100.00`, f.tenantID, inv.ID).Scan(&requests); err != nil {
		t.Fatal(err)
	}
	if requests != 1 {
		t.Fatalf("payment requests=%d, want the receipt created at invoice time", requests)
	}
}

func TestCreateInvoicePayNowRejectsUnknownMethod(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	svc := service.NewWorkspaceService(repository.NewWorkspaceRepository(db))
	in := models.CreateInvoiceInput{
		CustomerID: customer.ID, InvoiceType: "credit",
		DueDate: models.ColomboBusinessDate(time.Now().AddDate(0, 0, 30)),
		PayNow:  true, PaymentMethod: "cheque",
		Lines: []models.CreateInvoiceLineInput{
			{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		},
	}
	if _, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, in); !errors.Is(err, service.ErrInvalidInput) {
		t.Fatalf("want ErrInvalidInput, got %v", err)
	}
}

func TestCreateInvoiceDiscountExceedsCapRejected(t *testing.T) {
	db, f, customer := collectionFixture(t)
	ctx := context.Background()
	svc := service.NewWorkspaceService(repository.NewWorkspaceRepository(db))
	in := models.CreateInvoiceInput{
		CustomerID: customer.ID, InvoiceType: "credit", DiscountPercent: "10",
		DueDate: models.ColomboBusinessDate(time.Now()),
		Lines: []models.CreateInvoiceLineInput{
			{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		},
	}
	if _, err := svc.CreateInvoice(ctx, f.tenantID, f.creatorID, in); !errors.Is(err, service.ErrDiscountExceedsCap) {
		t.Fatalf("want ErrDiscountExceedsCap, got %v", err)
	}
}
