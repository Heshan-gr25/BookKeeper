package service_test

import (
	"errors"
	"testing"

	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

func TestComputeInvoiceTotalsLineDiscountTaxesNet(t *testing.T) {
	in := models.CreateInvoiceInput{Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "2", UnitPrice: "100.00", TaxRate: "15", DiscountPercent: "10"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("5"))
	if err == nil {
		t.Fatal("10% line discount must exceed the 5% cap")
	}
	if !errors.Is(err, service.ErrDiscountExceedsCap) {
		t.Fatalf("want ErrDiscountExceedsCap, got %v", err)
	}

	in.Lines[0].DiscountPercent = "5"
	got, err = service.ComputeInvoiceTotals(in, decimal.RequireFromString("5"))
	if err != nil {
		t.Fatal(err)
	}
	// gross 200.00, line disc 10.00, net 190.00, tax 28.50
	if got.Subtotal != "190.00" || got.DiscountAmount != "10.00" || got.TaxAmount != "28.50" || got.TotalAmount != "218.50" {
		t.Fatalf("totals %+v", got)
	}
}

func TestComputeInvoiceTotalsInvoiceDiscountDistributionResidue(t *testing.T) {
	in := models.CreateInvoiceInput{DiscountPercent: "5", Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		{Description: "B", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		{Description: "C", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("100"))
	if err != nil {
		t.Fatal(err)
	}
	// S=300, invoice disc=15.00 distributed 5/5/5; subtotal 285, no tax
	if got.Subtotal != "285.00" || got.DiscountAmount != "15.00" || got.TotalAmount != "285.00" {
		t.Fatalf("totals %+v", got)
	}
	sum := decimal.Zero
	for _, l := range got.LineDiscounts {
		sum = sum.Add(decimal.RequireFromString(l))
	}
	if !sum.Equal(decimal.RequireFromString("15.00")) {
		t.Fatalf("line discounts %v do not sum to invoice discount", got.LineDiscounts)
	}
}

func TestComputeInvoiceTotalsZeroDiscountBackCompat(t *testing.T) {
	in := models.CreateInvoiceInput{Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "3", UnitPrice: "10.00", TaxRate: "15"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("5"))
	if err != nil {
		t.Fatal(err)
	}
	// gross 30.00 taxed at 15% => 4.50; matches today's undiscounted output
	if got.Subtotal != "30.00" || got.DiscountAmount != "0.00" || got.TaxAmount != "4.50" || got.TotalAmount != "34.50" {
		t.Fatalf("totals %+v", got)
	}
}

func TestComputeInvoiceTotalsInvoicePercentOnZeroNet(t *testing.T) {
	in := models.CreateInvoiceInput{DiscountPercent: "100", Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0", DiscountPercent: "0"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("100"))
	if err != nil {
		t.Fatal(err)
	}
	if got.Subtotal != "0.00" {
		t.Fatalf("want 0.00 net, got %s", got.Subtotal)
	}
}

func TestComputeInvoiceTotalsLineAmountDiscount(t *testing.T) {
	in := models.CreateInvoiceInput{Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "15", DiscountType: "amount", DiscountAmount: "5.00"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("5"))
	if err != nil {
		t.Fatal(err)
	}
	// gross 100.00, fixed 5.00 discount, net 95.00, tax 14.25; the effective
	// percentage is reported back so the UI can render the toggle either way.
	if got.Subtotal != "95.00" || got.DiscountAmount != "5.00" || got.DiscountPercent != "0.00" || got.TaxAmount != "14.25" || got.TotalAmount != "109.25" {
		t.Fatalf("totals %+v", got)
	}
	if len(got.LineDiscountTypes) != 1 || got.LineDiscountTypes[0] != "amount" || got.LineDiscountPercents[0] != "5.00" {
		t.Fatalf("line discounts %v / %v", got.LineDiscountTypes, got.LineDiscountPercents)
	}
}

func TestComputeInvoiceTotalsInvoiceAmountDiscountDistribution(t *testing.T) {
	in := models.CreateInvoiceInput{DiscountType: "amount", DiscountAmount: "15.00", Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		{Description: "B", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
		{Description: "C", Quantity: "1", UnitPrice: "100.00", TaxRate: "0"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("100"))
	if err != nil {
		t.Fatal(err)
	}
	// S=300, fixed invoice discount 15.00 split 5/5/5; subtotal 285, no tax.
	if got.DiscountType != "amount" || got.Subtotal != "285.00" || got.DiscountAmount != "15.00" || got.DiscountPercent != "5.00" || got.TotalAmount != "285.00" {
		t.Fatalf("totals %+v", got)
	}
	sum := decimal.Zero
	for _, l := range got.LineDiscounts {
		sum = sum.Add(decimal.RequireFromString(l))
	}
	if !sum.Equal(decimal.RequireFromString("15.00")) {
		t.Fatalf("line discounts %v do not sum to invoice discount", got.LineDiscounts)
	}
}

// A fixed amount is capped through its effective percentage, so a discount that
// is small in rupees but large relative to the goods is still rejected.
func TestComputeInvoiceTotalsAmountOverCapRejected(t *testing.T) {
	in := models.CreateInvoiceInput{Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", DiscountType: "amount", DiscountAmount: "10.00"},
	}}
	if _, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("5")); !errors.Is(err, service.ErrDiscountExceedsCap) {
		t.Fatalf("want ErrDiscountExceedsCap, got %v", err)
	}
}

func TestComputeInvoiceTotalsAmountOverGrossRejected(t *testing.T) {
	in := models.CreateInvoiceInput{Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", DiscountType: "amount", DiscountAmount: "150.00"},
	}}
	if _, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("100")); !errors.Is(err, models.ErrInvalidInvoice) {
		t.Fatalf("want ErrInvalidInvoice, got %v", err)
	}
}

// The only line is fully discounted by its own line %, so S=0 and the invoice %
// must short-circuit without dividing by zero; DiscountAmount equals the line discount.
func TestComputeInvoiceTotalsInvoicePercentOnZeroSum(t *testing.T) {
	in := models.CreateInvoiceInput{DiscountPercent: "50", Lines: []models.CreateInvoiceLineInput{
		{Description: "A", Quantity: "1", UnitPrice: "100.00", TaxRate: "0", DiscountPercent: "100"},
	}}
	got, err := service.ComputeInvoiceTotals(in, decimal.RequireFromString("100"))
	if err != nil {
		t.Fatal(err)
	}
	if got.DiscountAmount != "100.00" {
		t.Fatalf("want line discount 100.00, got %s", got.DiscountAmount)
	}
}
