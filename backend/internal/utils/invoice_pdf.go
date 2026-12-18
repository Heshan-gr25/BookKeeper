package utils

import (
	"bytes"
	"fmt"
	"strings"
)

// InvoicePDFData holds the fields rendered onto a branch invoice PDF.
type InvoicePDFData struct {
	InvoiceNumber  string
	CustomerName   string
	InvoiceDate    string
	DueDate        string
	Status         string
	Subtotal       string
	DiscountAmount string
	TaxAmount      string
	TotalAmount    string
	PaidAmount     string
	Outstanding    string
	Lines          []InvoicePDFLine
}

// InvoicePDFLine is a single line item rendered on the invoice PDF.
type InvoicePDFLine struct {
	Description string
	Quantity    string
	UnitPrice   string
	LineTotal   string
}

func escapePDFText(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `(`, `\(`)
	s = strings.ReplaceAll(s, `)`, `\)`)
	return s
}

// BuildInvoicePDF generates a valid single-page PDF 1.4 invoice document without external dependencies.
func BuildInvoicePDF(data InvoicePDFData) []byte {
	var stream bytes.Buffer
	writeLine := func(x, y int, font string, size int, text string) {
		fmt.Fprintf(&stream, "BT /%s %d Tf %d %d Td (%s) Tj ET\n", font, size, x, y, escapePDFText(text))
	}

	writeLine(50, 770, "F2", 20, "INVOICE")
	writeLine(50, 745, "F1", 11, fmt.Sprintf("Invoice #: %s", data.InvoiceNumber))
	writeLine(50, 728, "F1", 11, fmt.Sprintf("Customer: %s", data.CustomerName))
	writeLine(350, 745, "F1", 11, fmt.Sprintf("Date: %s", data.InvoiceDate))
	writeLine(350, 728, "F1", 11, fmt.Sprintf("Due Date: %s", data.DueDate))
	writeLine(350, 711, "F1", 11, fmt.Sprintf("Status: %s", strings.ToUpper(data.Status)))

	// Table header
	writeLine(50, 675, "F2", 10, "Description")
	writeLine(310, 675, "F2", 10, "Qty")
	writeLine(375, 675, "F2", 10, "Unit Price (LKR)")
	writeLine(475, 675, "F2", 10, "Total (LKR)")

	y := 655
	for _, line := range data.Lines {
		if y < 140 {
			break
		}
		desc := line.Description
		if len(desc) > 42 {
			desc = desc[:42]
		}
		writeLine(50, y, "F1", 10, desc)
		writeLine(310, y, "F1", 10, line.Quantity)
		writeLine(375, y, "F1", 10, line.UnitPrice)
		writeLine(475, y, "F1", 10, line.LineTotal)
		y -= 18
	}

	summaryY := y - 20
	if summaryY > 200 {
		summaryY = 200
	}
	writeLine(350, summaryY, "F1", 11, fmt.Sprintf("Subtotal: LKR %s", data.Subtotal))
	rowY := summaryY - 18
	if data.DiscountAmount != "" && data.DiscountAmount != "0.00" {
		writeLine(350, rowY, "F1", 11, fmt.Sprintf("Discount: LKR %s", data.DiscountAmount))
		rowY -= 18
	}
	writeLine(350, rowY, "F1", 11, fmt.Sprintf("Tax: LKR %s", data.TaxAmount))
	writeLine(350, rowY-18, "F2", 12, fmt.Sprintf("Total: LKR %s", data.TotalAmount))
	writeLine(350, rowY-38, "F1", 11, fmt.Sprintf("Paid: LKR %s", data.PaidAmount))
	writeLine(350, rowY-56, "F2", 11, fmt.Sprintf("Outstanding: LKR %s", data.Outstanding))

	content := stream.Bytes()
	var pdf bytes.Buffer
	pdf.WriteString("%PDF-1.4\n")

	offsets := make([]int, 7)
	writeObj := func(num int, body string) {
		offsets[num] = pdf.Len()
		fmt.Fprintf(&pdf, "%d 0 obj\n%s\nendobj\n", num, body)
	}

	writeObj(1, "<< /Type /Catalog /Pages 2 0 R >>")
	writeObj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
	writeObj(3, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>")
	writeObj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
	writeObj(5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")
	writeObj(6, fmt.Sprintf("<< /Length %d >>\nstream\n%sendstream", len(content), content))

	xrefOffset := pdf.Len()
	pdf.WriteString("xref\n0 7\n0000000000 65535 f \n")
	for i := 1; i <= 6; i++ {
		fmt.Fprintf(&pdf, "%010d 00000 n \n", offsets[i])
	}
	fmt.Fprintf(&pdf, "trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", xrefOffset)
	return pdf.Bytes()
}
