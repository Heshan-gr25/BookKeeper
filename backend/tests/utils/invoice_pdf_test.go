package utils_test

import (
	"bytes"
	"strings"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

func sampleInvoicePDFData() utils.InvoicePDFData {
	return utils.InvoicePDFData{
		InvoiceNumber: "INV-1",
		CustomerName:  "Acme",
		InvoiceDate:   "2026-12-18",
		DueDate:       "2026-12-18",
		Status:        "sent",
		Subtotal:      "1095.00",
		TaxAmount:     "0.00",
		TotalAmount:   "1095.00",
		PaidAmount:    "0.00",
		Outstanding:   "1095.00",
		Company:       models.VoucherIdentity{Name: "Example Traders", Phone: "+94 11 000 0000"},
		Branch:        models.VoucherIdentity{Name: "Colombo Main"},
		Lines: []utils.InvoicePDFLine{
			{Description: "A", Quantity: "1.000", UnitPrice: "1100.00", LineTotal: "1095.00"},
		},
	}
}

func renderInvoiceText(t *testing.T, data utils.InvoicePDFData) string {
	t.Helper()
	pdf, err := utils.BuildInvoicePDF(data, nil)
	if err != nil {
		t.Fatalf("BuildInvoicePDF() error = %v", err)
	}
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatal("missing PDF signature")
	}
	return voucherPDFStreamContents(t, pdf)
}

func TestBuildInvoicePDFContent(t *testing.T) {
	content := renderInvoiceText(t, sampleInvoicePDFData())
	for _, text := range []string{"INVOICE", "INV-1", "BILL TO", "Acme", "Example Traders", "Colombo Main branch", "SENT", "1,095.00", "Balance due", "Page 1 of"} {
		if !strings.Contains(content, text) {
			t.Errorf("PDF does not contain %q", text)
		}
	}
}

func TestBuildInvoicePDFCancelledNote(t *testing.T) {
	data := sampleInvoicePDFData()
	data.Status = "cancelled"
	content := renderInvoiceText(t, data)
	if !strings.Contains(content, "CANCELLED") || !strings.Contains(content, "not payable") {
		t.Fatal("cancelled invoice is not marked as cancelled")
	}
}

func TestBuildInvoicePDFDiscountRow(t *testing.T) {
	for _, test := range []struct {
		name     string
		discount string
		want     bool
	}{
		{"renders discount row for non-zero discount", "5.00", true},
		{"omits discount row when zero", "0.00", false},
		{"omits discount row when empty", "", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			data := sampleInvoicePDFData()
			data.DiscountAmount = test.discount
			content := renderInvoiceText(t, data)
			if got := strings.Contains(content, "Discount"); got != test.want {
				t.Fatalf("discount row present = %v, want %v", got, test.want)
			}
			if test.want && !strings.Contains(content, "- LKR 5.00") {
				t.Fatal("discount amount missing")
			}
		})
	}
}
