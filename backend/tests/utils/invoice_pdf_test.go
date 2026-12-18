package utils_test

import (
	"bytes"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

func TestBuildInvoicePDFDiscountRow(t *testing.T) {
	base := utils.InvoicePDFData{
		InvoiceNumber: "INV-1",
		CustomerName:  "Acme",
		InvoiceDate:   "2026-12-18",
		DueDate:       "2026-12-18",
		Status:        "draft",
		Subtotal:      "95.00",
		TaxAmount:     "0.00",
		TotalAmount:   "95.00",
		PaidAmount:    "0.00",
		Outstanding:   "95.00",
		Lines: []utils.InvoicePDFLine{
			{Description: "A", Quantity: "1", UnitPrice: "100.00", LineTotal: "95.00"},
		},
	}

	t.Run("renders discount row for non-zero discount", func(t *testing.T) {
		data := base
		data.DiscountAmount = "5.00"
		pdf := utils.BuildInvoicePDF(data)
		if !bytes.Contains(pdf, []byte("Discount: LKR 5.00")) {
			t.Fatal("expected discount row in PDF")
		}
	})

	t.Run("omits discount row when zero", func(t *testing.T) {
		data := base
		data.DiscountAmount = "0.00"
		pdf := utils.BuildInvoicePDF(data)
		if bytes.Contains(pdf, []byte("Discount")) {
			t.Fatal("did not expect discount row in PDF")
		}
	})

	t.Run("omits discount row when empty", func(t *testing.T) {
		data := base
		data.DiscountAmount = ""
		pdf := utils.BuildInvoicePDF(data)
		if bytes.Contains(pdf, []byte("Discount")) {
			t.Fatal("did not expect discount row in PDF")
		}
	})
}
