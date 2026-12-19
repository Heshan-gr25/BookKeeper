package utils

import (
	"bytes"
	"fmt"
	"image"
	"strings"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/phpdave11/gofpdf"
	"github.com/shopspring/decimal"
)

// InvoicePDFData holds the fields rendered onto a branch invoice PDF.
type InvoicePDFData struct {
	InvoiceNumber  string
	CustomerName   string
	InvoiceType    string
	InvoiceDate    string
	DueDate        string
	Status         string
	Subtotal       string
	DiscountAmount string
	TaxAmount      string
	TotalAmount    string
	PaidAmount     string
	Outstanding    string
	Company        models.VoucherIdentity
	Branch         models.VoucherIdentity
	Lines          []InvoicePDFLine
}

// InvoicePDFLine is a single line item rendered on the invoice PDF.
type InvoicePDFLine struct {
	Description string
	Quantity    string
	UnitPrice   string
	LineTotal   string
}

const (
	invoiceMargin      = 16.0
	invoiceContentW    = voucherPageWidth - 2*invoiceMargin
	invoiceBottomSpace = 24.0
)

var (
	invoiceInk    = [3]int{33, 41, 37}
	invoiceMuted  = [3]int{104, 114, 108}
	invoiceBrand  = [3]int{28, 73, 54}
	invoiceTint   = [3]int{240, 245, 242}
	invoiceRule   = [3]int{218, 224, 220}
	invoiceColumn = []float64{10, 92, 18, 29, invoiceContentW - 149}
)

// BuildInvoicePDF renders a branded A4 invoice. logo may be nil.
func BuildInvoicePDF(data InvoicePDFData, logo []byte) ([]byte, error) {
	pdf := gofpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(invoiceMargin, invoiceMargin, invoiceMargin)
	pdf.SetAutoPageBreak(true, invoiceBottomSpace)
	pdf.SetTitle("Invoice "+data.InvoiceNumber, true)
	pdf.AliasNbPages("{nb}")
	pdf.AddUTF8FontFromBytes("VoucherUnicode", "", voucherUnicodeFont)
	if err := pdf.Error(); err != nil {
		return nil, fmt.Errorf("register invoice fonts: %w", err)
	}
	logoName, err := registerInvoiceLogo(pdf, logo)
	if err != nil {
		return nil, err
	}

	status := strings.ToLower(strings.TrimSpace(data.Status))
	pdf.SetHeaderFunc(func() { drawInvoiceWatermark(pdf, status) })
	pdf.SetFooterFunc(func() { drawInvoiceFooter(pdf, data) })
	pdf.AddPage()

	drawInvoiceHeader(pdf, data, logoName, status)
	drawInvoiceParties(pdf, data, status)
	drawInvoiceItems(pdf, data.Lines)
	drawInvoiceSummary(pdf, data, status)

	if err := pdf.Error(); err != nil {
		return nil, fmt.Errorf("render invoice: %w", err)
	}
	var output bytes.Buffer
	if err := pdf.Output(&output); err != nil {
		return nil, fmt.Errorf("write invoice PDF: %w", err)
	}
	return output.Bytes(), nil
}

func registerInvoiceLogo(pdf *gofpdf.Fpdf, logo []byte) (string, error) {
	if len(logo) == 0 {
		return "", nil
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(logo))
	if err != nil {
		return "", fmt.Errorf("decode invoice logo: %w", err)
	}
	if config.Width < 1 || config.Height < 1 || config.Width > 4096 || config.Height > 4096 || int64(config.Width)*int64(config.Height) > 4000000 {
		return "", fmt.Errorf("invoice logo dimensions exceed limits")
	}
	if format != "png" && format != "jpeg" {
		return "", fmt.Errorf("unsupported invoice logo format %q", format)
	}
	name := "invoice-logo." + format
	pdf.RegisterImageOptionsReader(name, gofpdf.ImageOptions{ImageType: strings.ToUpper(format)}, bytes.NewReader(logo))
	if err := pdf.Error(); err != nil {
		return "", fmt.Errorf("register invoice logo: %w", err)
	}
	return name, nil
}

func drawInvoiceHeader(pdf *gofpdf.Fpdf, data InvoicePDFData, logoName, status string) {
	setFill(pdf, invoiceBrand)
	pdf.Rect(0, 0, voucherPageWidth, 4, "F")

	top := 14.0
	textX := invoiceMargin
	if logoName != "" {
		pdf.ImageOptions(logoName, invoiceMargin, top, 0, 20, false, gofpdf.ImageOptions{}, 0, "")
		textX += 25
	}
	issuer := data.Company
	if issuer.Name == "" {
		issuer = data.Branch
	}
	pdf.SetXY(textX, top)
	setText(pdf, invoiceInk)
	setVoucherFont(pdf, issuer.Name, "B", 15)
	pdf.MultiCell(100, 6.5, cleanVoucherText(orDefault(issuer.Name, "Book-Keeper")), "", "L", false)
	setText(pdf, invoiceMuted)
	if issuer.LegalName != "" && issuer.LegalName != issuer.Name {
		writeInvoiceBlock(pdf, textX, 100, issuer.LegalName, "", 8.5)
	}
	if data.Branch.Name != "" && data.Branch.Name != issuer.Name {
		writeInvoiceBlock(pdf, textX, 100, data.Branch.Name+" branch", "B", 8.5)
	}
	contact := data.Branch
	if contact.Address == "" && contact.Phone == "" && contact.Email == "" {
		contact = data.Company
	}
	for _, line := range []string{contact.Address, joinNonEmpty("  |  ", contact.Phone, contact.Email)} {
		writeInvoiceBlock(pdf, textX, 100, line, "", 8.5)
	}
	if taxID := orDefault(data.Company.TaxID, data.Branch.TaxID); taxID != "" {
		writeInvoiceBlock(pdf, textX, 100, "Tax ID: "+taxID, "", 8.5)
	}
	headerBottom := max(pdf.GetY(), top+20)

	right := voucherPageWidth - invoiceMargin
	pdf.SetXY(right-70, top-1)
	setText(pdf, invoiceBrand)
	pdf.SetFont("Arial", "B", 26)
	pdf.CellFormat(70, 11, "INVOICE", "", 2, "R", false, 0, "")
	setText(pdf, invoiceMuted)
	setVoucherFont(pdf, data.InvoiceNumber, "", 10)
	pdf.CellFormat(70, 5.5, "No. "+cleanVoucherText(data.InvoiceNumber), "", 2, "R", false, 0, "")
	drawInvoiceBadge(pdf, right, pdf.GetY()+2.5, status)

	pdf.SetY(max(headerBottom, pdf.GetY()+12) + 6)
	setDraw(pdf, invoiceRule)
	pdf.SetLineWidth(0.3)
	pdf.Line(invoiceMargin, pdf.GetY(), right, pdf.GetY())
	pdf.SetY(pdf.GetY() + 7)
}

func drawInvoiceBadge(pdf *gofpdf.Fpdf, right, y float64, status string) {
	label := strings.ToUpper(orDefault(status, "unknown"))
	fg, bg := invoiceStatusColors(status)
	pdf.SetFont("Arial", "B", 8.5)
	width := pdf.GetStringWidth(label) + 9
	setFill(pdf, bg)
	setDraw(pdf, fg)
	pdf.SetLineWidth(0.35)
	pdf.RoundedRect(right-width, y, width, 7, 3.5, "1234", "FD")
	setText(pdf, fg)
	pdf.SetXY(right-width, y)
	pdf.CellFormat(width, 7, label, "", 0, "C", false, 0, "")
}

func drawInvoiceParties(pdf *gofpdf.Fpdf, data InvoicePDFData, status string) {
	y := pdf.GetY()
	boxH := 30.0
	leftW := 88.0
	setFill(pdf, invoiceTint)
	pdf.Rect(invoiceMargin, y, leftW, boxH, "F")
	setFill(pdf, invoiceBrand)
	pdf.Rect(invoiceMargin, y, 1.2, boxH, "F")
	pdf.SetXY(invoiceMargin+6, y+5)
	invoiceLabel(pdf, "BILL TO")
	pdf.SetX(invoiceMargin + 6)
	setText(pdf, invoiceInk)
	setVoucherFont(pdf, data.CustomerName, "B", 12)
	pdf.MultiCell(leftW-10, 6, cleanVoucherText(data.CustomerName), "", "L", false)
	if data.InvoiceType != "" {
		pdf.SetX(invoiceMargin + 6)
		setText(pdf, invoiceMuted)
		pdf.SetFont("Arial", "", 8.5)
		terms := "Credit invoice"
		if strings.EqualFold(data.InvoiceType, "cash") {
			terms = "Due on receipt"
		}
		pdf.CellFormat(leftW-10, 5, terms, "", 1, "L", false, 0, "")
	}

	x := invoiceMargin + leftW + 10
	w := voucherPageWidth - invoiceMargin - x
	rows := [][2]string{
		{"Invoice date", data.InvoiceDate},
		{"Due date", data.DueDate},
		{"Status", strings.Title(orDefault(status, "unknown"))},
	}
	rowY := y + 1
	for _, row := range rows {
		pdf.SetXY(x, rowY)
		setText(pdf, invoiceMuted)
		pdf.SetFont("Arial", "", 9)
		pdf.CellFormat(w/2, 6, row[0], "", 0, "L", false, 0, "")
		setText(pdf, invoiceInk)
		pdf.SetFont("Arial", "B", 9)
		pdf.CellFormat(w/2, 6, row[1], "", 0, "R", false, 0, "")
		rowY += 6.5
	}
	setFill(pdf, invoiceBrand)
	pdf.Rect(x, y+boxH-9, w, 9, "F")
	pdf.SetXY(x+3, y+boxH-9)
	pdf.SetTextColor(255, 255, 255)
	pdf.SetFont("Arial", "B", 9)
	pdf.CellFormat(w/2-3, 9, "Amount due", "", 0, "L", false, 0, "")
	pdf.SetFont("Arial", "B", 11)
	pdf.CellFormat(w/2-3, 9, "LKR "+formatInvoiceAmount(data.Outstanding), "", 0, "R", false, 0, "")
	pdf.SetY(y + boxH + 10)
}

func drawInvoiceTableHeader(pdf *gofpdf.Fpdf) {
	labels := []string{"#", "DESCRIPTION", "QTY", "UNIT PRICE", "AMOUNT (LKR)"}
	setFill(pdf, invoiceBrand)
	pdf.SetTextColor(255, 255, 255)
	pdf.SetFont("Arial", "B", 8)
	pdf.SetX(invoiceMargin)
	for i, label := range labels {
		align := "R"
		if i == 1 {
			align = "L"
		} else if i == 0 {
			align = "C"
		}
		pdf.CellFormat(invoiceColumn[i], 8.5, invoicePad(label, align), "", 0, align, true, 0, "")
	}
	pdf.Ln(8.5)
}

func drawInvoiceItems(pdf *gofpdf.Fpdf, lines []InvoicePDFLine) {
	drawInvoiceTableHeader(pdf)
	if len(lines) == 0 {
		setText(pdf, invoiceMuted)
		pdf.SetFont("Arial", "I", 9)
		pdf.CellFormat(invoiceContentW, 10, "No line items.", "B", 1, "C", false, 0, "")
		return
	}
	lineH := 4.6
	for index, line := range lines {
		description := strings.TrimSpace(line.Description)
		rowH := float64(voucherTextLineCount(pdf, description, invoiceColumn[1]-4, 9))*lineH + 4.5
		startY := pdf.GetY()
		if startY+rowH > voucherPageHeight-invoiceBottomSpace {
			pdf.AddPage()
			pdf.SetY(invoiceMargin + 4)
			drawInvoiceTableHeader(pdf)
			startY = pdf.GetY()
		}
		if index%2 == 1 {
			setFill(pdf, invoiceTint)
			pdf.Rect(invoiceMargin, startY, invoiceContentW, rowH, "F")
		}
		setText(pdf, invoiceMuted)
		pdf.SetFont("Arial", "", 8.5)
		pdf.SetXY(invoiceMargin, startY)
		pdf.CellFormat(invoiceColumn[0], rowH, fmt.Sprint(index+1), "", 0, "C", false, 0, "")
		setText(pdf, invoiceInk)
		pdf.SetXY(invoiceMargin+invoiceColumn[0]+2, startY+2.2)
		setVoucherFont(pdf, description, "", 9)
		pdf.MultiCell(invoiceColumn[1]-4, lineH, cleanVoucherText(description), "", "L", false)
		pdf.SetFont("Arial", "", 9)
		pdf.SetXY(invoiceMargin+invoiceColumn[0]+invoiceColumn[1], startY)
		pdf.CellFormat(invoiceColumn[2], rowH, invoicePad(formatInvoiceQuantity(line.Quantity), "R"), "", 0, "R", false, 0, "")
		pdf.CellFormat(invoiceColumn[3], rowH, invoicePad(formatInvoiceAmount(line.UnitPrice), "R"), "", 0, "R", false, 0, "")
		pdf.SetFont("Arial", "B", 9)
		pdf.CellFormat(invoiceColumn[4], rowH, invoicePad(formatInvoiceAmount(line.LineTotal), "R"), "", 0, "R", false, 0, "")
		setDraw(pdf, invoiceRule)
		pdf.SetLineWidth(0.2)
		pdf.Line(invoiceMargin, startY+rowH, invoiceMargin+invoiceContentW, startY+rowH)
		pdf.SetXY(invoiceMargin, startY+rowH)
	}
}

func drawInvoiceSummary(pdf *gofpdf.Fpdf, data InvoicePDFData, status string) {
	rows := [][2]string{{"Subtotal", data.Subtotal}}
	if data.DiscountAmount != "" && formatInvoiceAmount(data.DiscountAmount) != "0.00" {
		rows = append(rows, [2]string{"Discount", "- " + formatInvoiceAmount(data.DiscountAmount)})
	}
	rows = append(rows, [2]string{"Tax", data.TaxAmount})

	needed := float64(len(rows))*7 + 42
	if pdf.GetY()+8+needed > voucherPageHeight-invoiceBottomSpace {
		pdf.AddPage()
		pdf.SetY(invoiceMargin + 4)
	}
	top := pdf.GetY() + 8
	boxW := 78.0
	boxX := voucherPageWidth - invoiceMargin - boxW

	y := top
	for _, row := range rows {
		invoiceSummaryRow(pdf, boxX, y, boxW, row[0], row[1], false)
		y += 7
	}
	setFill(pdf, invoiceBrand)
	pdf.Rect(boxX, y+1, boxW, 10, "F")
	pdf.SetTextColor(255, 255, 255)
	pdf.SetXY(boxX+3, y+1)
	pdf.SetFont("Arial", "B", 10)
	pdf.CellFormat(boxW/2-3, 10, "Total", "", 0, "L", false, 0, "")
	pdf.SetFont("Arial", "B", 11)
	pdf.CellFormat(boxW/2-3, 10, "LKR "+formatInvoiceAmount(data.TotalAmount), "", 0, "R", false, 0, "")
	y += 14
	invoiceSummaryRow(pdf, boxX, y, boxW, "Paid", data.PaidAmount, false)
	y += 7
	setDraw(pdf, invoiceInk)
	pdf.SetLineWidth(0.4)
	pdf.Line(boxX, y+0.5, boxX+boxW, y+0.5)
	invoiceSummaryRow(pdf, boxX, y+1.5, boxW, "Balance due", data.Outstanding, true)
	summaryBottom := y + 10

	notesW := boxX - invoiceMargin - 10
	pdf.SetXY(invoiceMargin, top)
	invoiceLabel(pdf, "PAYMENT NOTES")
	setText(pdf, invoiceInk)
	for _, note := range invoiceNotes(data, status) {
		pdf.SetX(invoiceMargin)
		setVoucherFont(pdf, note, "", 8.5)
		pdf.MultiCell(notesW, 4.6, cleanVoucherText(note), "", "L", false)
		pdf.Ln(1.2)
	}
	pdf.SetY(max(pdf.GetY(), summaryBottom))
}

func invoiceSummaryRow(pdf *gofpdf.Fpdf, x, y, w float64, label, amount string, strong bool) {
	style, size := "", 9.0
	if strong {
		style, size = "B", 10.5
	}
	text := "LKR " + formatInvoiceAmount(amount)
	if rest, ok := strings.CutPrefix(amount, "- "); ok {
		text = "- LKR " + rest
	}
	pdf.SetXY(x+3, y)
	setText(pdf, invoiceMuted)
	if strong {
		setText(pdf, invoiceInk)
	}
	pdf.SetFont("Arial", style, size)
	pdf.CellFormat(w/2-3, 7, label, "", 0, "L", false, 0, "")
	setText(pdf, invoiceInk)
	pdf.CellFormat(w/2-3, 7, text, "", 0, "R", false, 0, "")
}

func invoiceNotes(data InvoicePDFData, status string) []string {
	switch status {
	case "cancelled":
		return []string{"This invoice has been cancelled and is not payable. Please disregard any balance shown."}
	case "paid":
		return []string{"This invoice has been paid in full. Thank you for your payment."}
	case "draft":
		return []string{"Draft invoice. Amounts may change before the invoice is issued."}
	}
	return []string{
		"Please pay the balance due by " + orDefault(data.DueDate, "the due date") + ".",
		"Quote invoice number " + data.InvoiceNumber + " as the payment reference.",
	}
}

func drawInvoiceWatermark(pdf *gofpdf.Fpdf, status string) {
	if status != "cancelled" && status != "draft" {
		return
	}
	pdf.TransformBegin()
	pdf.TransformRotate(35, voucherPageWidth/2, voucherPageHeight/2)
	pdf.SetFont("Arial", "B", 80)
	pdf.SetTextColor(246, 230, 230)
	if status == "draft" {
		pdf.SetTextColor(236, 238, 237)
	}
	label := strings.ToUpper(status)
	pdf.Text(voucherPageWidth/2-pdf.GetStringWidth(label)/2, voucherPageHeight/2+10, label)
	pdf.TransformEnd()
}

func drawInvoiceFooter(pdf *gofpdf.Fpdf, data InvoicePDFData) {
	pdf.SetY(-18)
	setDraw(pdf, invoiceRule)
	pdf.SetLineWidth(0.3)
	pdf.Line(invoiceMargin, pdf.GetY(), voucherPageWidth-invoiceMargin, pdf.GetY())
	pdf.SetY(pdf.GetY() + 2.5)
	setText(pdf, invoiceBrand)
	pdf.SetFont("Arial", "B", 9)
	pdf.CellFormat(invoiceContentW, 5, "Thank you for your business.", "", 1, "C", false, 0, "")
	setText(pdf, invoiceMuted)
	pdf.SetFont("Arial", "", 7)
	issuer := orDefault(data.Company.Name, data.Branch.Name)
	pdf.SetX(invoiceMargin)
	setVoucherFont(pdf, issuer, "", 7)
	pdf.CellFormat(invoiceContentW/2, 4, cleanVoucherText(joinNonEmpty("  |  ", issuer, "Invoice "+data.InvoiceNumber)), "", 0, "L", false, 0, "")
	pdf.SetFont("Arial", "", 7)
	pdf.CellFormat(invoiceContentW/2, 4, fmt.Sprintf("Page %d of {nb}", pdf.PageNo()), "", 0, "R", false, 0, "")
}

func invoiceStatusColors(status string) (fg, bg [3]int) {
	switch status {
	case "paid":
		return [3]int{30, 104, 72}, [3]int{228, 243, 235}
	case "partial":
		return [3]int{150, 98, 12}, [3]int{252, 242, 219}
	case "sent":
		return [3]int{36, 84, 150}, [3]int{230, 238, 250}
	case "cancelled":
		return [3]int{168, 40, 40}, [3]int{252, 233, 233}
	}
	return [3]int{90, 98, 94}, [3]int{238, 240, 239}
}

func writeInvoiceBlock(pdf *gofpdf.Fpdf, x, w float64, text, style string, size float64) {
	if strings.TrimSpace(text) == "" {
		return
	}
	pdf.SetX(x)
	setVoucherFont(pdf, text, style, size)
	pdf.MultiCell(w, 4.3, cleanVoucherText(text), "", "L", false)
}

func invoiceLabel(pdf *gofpdf.Fpdf, label string) {
	setText(pdf, invoiceMuted)
	pdf.SetFont("Arial", "B", 7.5)
	pdf.CellFormat(60, 5, label, "", 2, "L", false, 0, "")
}

func invoicePad(text, align string) string {
	if align == "R" {
		return text + "  "
	}
	if align == "L" {
		return "  " + text
	}
	return text
}

// formatInvoiceAmount adds thousands separators; unparseable input is shown as-is.
func formatInvoiceAmount(raw string) string {
	value, err := decimal.NewFromString(strings.TrimSpace(raw))
	if err != nil {
		return raw
	}
	return formatVoucherAmount(value)
}

func formatInvoiceQuantity(raw string) string {
	value, err := decimal.NewFromString(strings.TrimSpace(raw))
	if err != nil {
		return raw
	}
	return value.String()
}

func joinNonEmpty(sep string, parts ...string) string {
	kept := make([]string, 0, len(parts))
	for _, part := range parts {
		if strings.TrimSpace(part) != "" {
			kept = append(kept, part)
		}
	}
	return strings.Join(kept, sep)
}

func orDefault(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func setText(pdf *gofpdf.Fpdf, c [3]int) { pdf.SetTextColor(c[0], c[1], c[2]) }
func setFill(pdf *gofpdf.Fpdf, c [3]int) { pdf.SetFillColor(c[0], c[1], c[2]) }
func setDraw(pdf *gofpdf.Fpdf, c [3]int) { pdf.SetDrawColor(c[0], c[1], c[2]) }
