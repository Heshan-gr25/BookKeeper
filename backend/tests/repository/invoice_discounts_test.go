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
