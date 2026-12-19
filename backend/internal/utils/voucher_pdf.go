package utils

import (
	"bytes"
	_ "embed"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"strings"
	"time"
	"unicode"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/phpdave11/gofpdf"
)

//go:embed voucher_fonts/BookkeeperVoucher.ttf
var voucherUnicodeFont []byte

const (
	voucherPageWidth   = 210.0
	voucherPageHeight  = 297.0
	voucherMargin      = 14.0
	voucherBottomSpace = 19.0
)

func BuildVoucherPDF(data models.VoucherDocument, logo []byte) ([]byte, error) {
	if data.VoucherType == "" {
		data.VoucherType = models.ClassifyVoucher(data.Lines)
	}

	pdf := gofpdf.New("P", "mm", "A4", "")
	pdf.SetMargins(voucherMargin, voucherMargin, voucherMargin)
	pdf.SetAutoPageBreak(true, voucherBottomSpace)
	pdf.SetTitle("Transaction Voucher", true)
	pdf.SetSubject("Book-Keeper transaction voucher", true)
	pdf.AddUTF8FontFromBytes("VoucherUnicode", "", voucherUnicodeFont)
	if err := pdf.Error(); err != nil {
		return nil, fmt.Errorf("register voucher fonts: %w", err)
	}

	logoName := ""
	if len(logo) > 0 {
		config, format, err := image.DecodeConfig(bytes.NewReader(logo))
		if err != nil {
			return nil, fmt.Errorf("decode voucher logo: %w", err)
		}
		if config.Width < 1 || config.Height < 1 || config.Width > 4096 || config.Height > 4096 || int64(config.Width)*int64(config.Height) > 4000000 {
			return nil, fmt.Errorf("voucher logo dimensions exceed limits")
		}
		switch format {
		case "png":
			logoName = "voucher-logo.png"
		case "jpeg":
			logoName = "voucher-logo.jpg"
		default:
			return nil, fmt.Errorf("unsupported voucher logo format %q", format)
		}
		pdf.RegisterImageOptionsReader(logoName, gofpdf.ImageOptions{ImageType: strings.ToUpper(format)}, bytes.NewReader(logo))
		if err := pdf.Error(); err != nil {
			return nil, fmt.Errorf("register voucher logo: %w", err)
		}
	}

	status := voucherStatusLabel(data.State)
	watermark := voucherWatermark(data.State)
	pdf.SetHeaderFunc(func() {
		drawVoucherHeader(pdf, data, logoName, status, watermark)
	})
	pdf.SetFooterFunc(func() {
		pdf.SetY(-12)
		pdf.SetFont("Arial", "", 7)
		pdf.SetTextColor(100, 110, 106)
		pdf.CellFormat(130, 5, "Book-Keeper | Voucher "+data.ID.String(), "", 0, "L", false, 0, "")
		pdf.CellFormat(52, 5, fmt.Sprintf("Page %d", pdf.PageNo()), "", 0, "R", false, 0, "")
	})
	pdf.AddPage()
	drawVoucherBody(pdf, data)
	if err := pdf.Error(); err != nil {
		return nil, fmt.Errorf("render transaction voucher: %w", err)
	}

	var output bytes.Buffer
	if err := pdf.Output(&output); err != nil {
		return nil, fmt.Errorf("write transaction voucher PDF: %w", err)
	}
	return output.Bytes(), nil
}

func drawVoucherHeader(pdf *gofpdf.Fpdf, data models.VoucherDocument, logoName, status, watermark string) {
	if watermark != "" {
		pdf.TransformBegin()
		pdf.TransformRotate(35, voucherPageWidth/2, voucherPageHeight/2)
		pdf.SetFont("Arial", "B", 30)
		pdf.SetTextColor(228, 230, 229)
		pdf.Text(35, voucherPageHeight/2, watermark)
		pdf.TransformEnd()
	}

	pdf.SetXY(voucherMargin, 10)
	pdf.SetFont("Arial", "B", 7.5)
	if data.State == models.JournalStatePosted {
		pdf.SetTextColor(30, 104, 72)
		pdf.SetFillColor(231, 244, 237)
	} else {
		pdf.SetTextColor(145, 44, 44)
		pdf.SetFillColor(252, 235, 235)
	}
	pdf.CellFormat(voucherPageWidth-2*voucherMargin, 6, status, "", 1, "C", true, 0, "")

	nameX, nameWidth := voucherMargin, voucherPageWidth-2*voucherMargin
	if logoName != "" {
		pdf.ImageOptions(logoName, voucherMargin, 19, 17, 17, false, gofpdf.ImageOptions{}, 0, "")
		nameX += 22
		nameWidth -= 22
	}
	pdf.SetXY(nameX, 19)
	setVoucherFont(pdf, data.Company.Name, "B", 11)
	pdf.MultiCell(nameWidth, 5, cleanVoucherText(data.Company.Name), "", "L", false)
	if data.Company.LegalName != "" && data.Company.LegalName != data.Company.Name {
		pdf.SetXY(nameX, 24)
		setVoucherFont(pdf, data.Company.LegalName, "", 8)
		pdf.MultiCell(nameWidth, 4, cleanVoucherText(data.Company.LegalName), "", "L", false)
	}
	pdf.SetXY(nameX, 28)
	setVoucherFont(pdf, data.Branch.Name, "", 8)
	pdf.MultiCell(nameWidth, 4, cleanVoucherText(voucherIdentityLine(data.Branch)), "", "L", false)
	pdf.SetDrawColor(205, 213, 208)
	pdf.Line(voucherMargin, 39, voucherPageWidth-voucherMargin, 39)
	pdf.SetXY(voucherMargin, 43)
	pdf.SetTextColor(35, 44, 40)
}

func drawVoucherBody(pdf *gofpdf.Fpdf, data models.VoucherDocument) {
	pdf.SetXY(voucherMargin, 44)
	pdf.SetFont("Arial", "B", 15)
	pdf.SetTextColor(28, 73, 54)
	pdf.CellFormat(110, 9, voucherTitle(data.VoucherType), "", 0, "L", false, 0, "")
	pdf.SetFont("Arial", "", 8)
	pdf.SetTextColor(60, 67, 63)
	reference := strings.TrimSpace(data.Reference)
	if reference == "" {
		reference = data.ID.String()
	}
	setVoucherFont(pdf, reference, "", 8)
	pdf.CellFormat(72, 9, "REFERENCE: "+cleanVoucherText(reference), "", 1, "R", false, 0, "")

	fieldsY := pdf.GetY() + 1
	leftBottom := drawVoucherField(pdf, voucherMargin, fieldsY, 88, "ENTRY DATE", data.EntryDate.Format("02 Jan 2006"))
	rightBottom := drawVoucherField(pdf, 112, fieldsY, 84, "BOOK", voucherBookLabel(data.BookType))
	fieldsY = max(leftBottom, rightBottom) + 1
	leftBottom = drawVoucherField(pdf, voucherMargin, fieldsY, 88, "STATUS", strings.ToUpper(string(data.State)))
	rightBottom = drawVoucherField(pdf, 112, fieldsY, 84, "DESCRIPTION", data.Description)
	pdf.SetY(max(leftBottom, rightBottom) + 2)

	if data.Source != nil {
		drawVoucherSource(pdf, *data.Source)
	}
	drawVoucherTableHeader(pdf)
	for _, line := range data.Lines {
		drawVoucherLine(pdf, line)
	}
	if len(data.Lines) == 0 {
		pdf.SetFont("Arial", "I", 8)
		pdf.CellFormat(voucherPageWidth-2*voucherMargin, 8, "No journal lines were recorded.", "", 1, "L", false, 0, "")
	}

	if pdf.GetY()+42 > voucherPageHeight-voucherBottomSpace {
		pdf.AddPage()
	}
	pdf.SetDrawColor(140, 153, 145)
	pdf.Line(voucherMargin, pdf.GetY()+2, voucherPageWidth-voucherMargin, pdf.GetY()+2)
	pdf.SetY(pdf.GetY() + 4)
	pdf.SetFont("Arial", "B", 8)
	pdf.SetTextColor(45, 54, 49)
	pdf.CellFormat(91, 7, "TOTAL DEBITS  LKR "+formatVoucherAmount(data.TotalDebits), "", 0, "R", false, 0, "")
	pdf.CellFormat(91, 7, "TOTAL CREDITS  LKR "+formatVoucherAmount(data.TotalCredits), "", 1, "R", false, 0, "")
	drawVoucherActors(pdf, data)
}

func drawVoucherField(pdf *gofpdf.Fpdf, x, y, width float64, label, value string) float64 {
	pdf.SetXY(x, y)
	pdf.SetFont("Arial", "B", 7)
	pdf.SetTextColor(102, 111, 106)
	pdf.CellFormat(width, 4, label, "", 1, "L", false, 0, "")
	pdf.SetX(x)
	setVoucherFont(pdf, value, "", 8)
	pdf.MultiCell(width, 4, cleanVoucherText(value), "", "L", false)
	return pdf.GetY()
}

func drawVoucherSource(pdf *gofpdf.Fpdf, source models.VoucherSource) {
	pdf.SetFont("Arial", "B", 8)
	pdf.SetTextColor(45, 54, 49)
	pdf.CellFormat(voucherPageWidth-2*voucherMargin, 6, "SOURCE DETAILS", "", 1, "L", false, 0, "")
	details := make([]string, 0, 5)
	if source.InvoiceNumber != "" {
		details = append(details, "Invoice: "+source.InvoiceNumber)
	}
	if source.Counterparty != "" {
		details = append(details, "Counterparty: "+source.Counterparty)
	}
	if source.PaymentMethod != "" {
		details = append(details, "Method: "+strings.ReplaceAll(source.PaymentMethod, "_", " "))
	}
	if source.PaymentReference != "" {
		details = append(details, "Payment reference: "+source.PaymentReference)
	}
	if !source.PaymentDate.IsZero() {
		details = append(details, "Payment date: "+source.PaymentDate.Format("02 Jan 2006"))
	}
	for _, detail := range details {
		pdf.SetX(voucherMargin)
		setVoucherFont(pdf, detail, "", 8)
		pdf.MultiCell(voucherPageWidth-2*voucherMargin, 4, cleanVoucherText(detail), "", "L", false)
	}
	pdf.Ln(2)
}

func drawVoucherTableHeader(pdf *gofpdf.Fpdf) {
	widths := []float64{55, 67, 30, 30}
	labels := []string{"ACCOUNT", "DETAILS", "DEBIT (LKR)", "CREDIT (LKR)"}
	pdf.SetFont("Arial", "B", 7)
	pdf.SetTextColor(40, 54, 46)
	pdf.SetFillColor(232, 239, 234)
	for index, label := range labels {
		align := "L"
		if index > 1 {
			align = "R"
		}
		pdf.CellFormat(widths[index], 7, label, "B", 0, align, true, 0, "")
	}
	pdf.Ln(7)
}

func drawVoucherLine(pdf *gofpdf.Fpdf, line models.VoucherLine) {
	account := strings.TrimSpace(line.AccountCode)
	if account != "" && line.AccountName != "" {
		account += " | "
	}
	account += strings.TrimSpace(line.AccountName)
	if account == "" {
		account = "Unspecified account"
	}
	description := strings.TrimSpace(line.Description)
	if description == "" {
		description = account
	}
	widths := []float64{55, 67, 30, 30}
	startY := pdf.GetY()
	lineHeight := 4.2
	accountLines := voucherTextLineCount(pdf, account, widths[0]-2, 8)
	descriptionLines := voucherTextLineCount(pdf, description, widths[1]-2, 8)
	rowHeight := float64(max(accountLines, descriptionLines))*lineHeight + 2
	if rowHeight < 7 {
		rowHeight = 7
	}
	if startY+rowHeight > voucherPageHeight-voucherBottomSpace {
		pdf.AddPage()
		drawVoucherTableHeader(pdf)
		startY = pdf.GetY()
	}

	pdf.SetTextColor(45, 54, 49)
	pdf.SetXY(voucherMargin, startY+1)
	setVoucherFont(pdf, account, "", 8)
	pdf.MultiCell(widths[0], lineHeight, cleanVoucherText(account), "", "L", false)
	pdf.SetXY(voucherMargin+widths[0], startY+1)
	setVoucherFont(pdf, description, "", 8)
	pdf.MultiCell(widths[1], lineHeight, cleanVoucherText(description), "", "L", false)
	pdf.SetFont("Arial", "", 8)
	pdf.SetXY(voucherMargin+widths[0]+widths[1], startY)
	pdf.CellFormat(widths[2], rowHeight, formatVoucherAmount(line.Debit), "", 0, "R", false, 0, "")
	pdf.CellFormat(widths[3], rowHeight, formatVoucherAmount(line.Credit), "", 0, "R", false, 0, "")
	pdf.SetDrawColor(225, 230, 226)
	pdf.Line(voucherMargin, startY+rowHeight, voucherPageWidth-voucherMargin, startY+rowHeight)
	pdf.SetXY(voucherMargin, startY+rowHeight)
}

func drawVoucherActors(pdf *gofpdf.Fpdf, data models.VoucherDocument) {
	width := (voucherPageWidth - 2*voucherMargin) / 3
	actors := []struct {
		label string
		actor *models.VoucherActor
	}{
		{"PREPARED BY", data.Creator},
		{"APPROVED BY", data.Approver},
		{"POSTED BY", data.Poster},
	}
	// Reserve the entire row before drawing any column. Every actor uses the
	// same origin and timestamp position even when one address wraps.
	emailHeight := 4.0
	for _, item := range actors {
		if item.actor != nil {
			emailHeight = max(emailHeight, float64(voucherTextLineCount(pdf, item.actor.Email, width-4, 7))*4)
		}
	}
	rowHeight := 16 + emailHeight
	if pdf.GetY()+8+rowHeight > voucherPageHeight-voucherBottomSpace {
		pdf.AddPage()
	}
	rowY := pdf.GetY() + 8
	for index, item := range actors {
		x := voucherMargin + float64(index)*width
		pdf.SetXY(x, rowY)
		pdf.SetDrawColor(150, 159, 153)
		pdf.Line(x+2, rowY+7, x+width-5, rowY+7)
		pdf.SetXY(x, rowY+8)
		pdf.SetFont("Arial", "B", 7)
		pdf.SetTextColor(90, 100, 94)
		pdf.CellFormat(width-4, 4, item.label, "", 1, "L", false, 0, "")
		if item.actor != nil {
			pdf.SetX(x)
			setVoucherFont(pdf, item.actor.Email, "", 7)
			pdf.MultiCell(width-4, 4, cleanVoucherText(item.actor.Email), "", "L", false)
			pdf.SetXY(x, rowY+12+emailHeight)
			pdf.SetFont("Arial", "", 7)
			pdf.CellFormat(width-4, 4, item.actor.EventAt.Format("02 Jan 2006 15:04 UTC"), "", 1, "L", false, 0, "")
		} else {
			pdf.SetX(x)
			pdf.SetFont("Arial", "", 7)
			pdf.CellFormat(width-4, 4, "Not recorded", "", 1, "L", false, 0, "")
		}
	}
	pdf.SetXY(voucherMargin, rowY+rowHeight)
}

func voucherTextLineCount(pdf *gofpdf.Fpdf, text string, width, size float64) int {
	setVoucherFont(pdf, text, "", size)
	lines := pdf.SplitText(cleanVoucherText(text), width)
	if len(lines) == 0 {
		return 1
	}
	return len(lines)
}

func setVoucherFont(pdf *gofpdf.Fpdf, text, style string, size float64) {
	family := "Arial"
	for _, character := range text {
		if character > unicode.MaxASCII {
			family = "VoucherUnicode"
			style = ""
			break
		}
	}
	pdf.SetFont(family, style, size)
}

func cleanVoucherText(text string) string {
	return strings.ToValidUTF8(text, "?")
}

func voucherIdentityLine(identity models.VoucherIdentity) string {
	parts := make([]string, 0, 4)
	if identity.Name != "" {
		parts = append(parts, identity.Name)
	}
	if identity.Address != "" {
		parts = append(parts, identity.Address)
	}
	if identity.Phone != "" {
		parts = append(parts, identity.Phone)
	}
	if identity.Email != "" {
		parts = append(parts, identity.Email)
	}
	return strings.Join(parts, " | ")
}

func voucherTitle(voucherType models.VoucherType) string {
	switch voucherType {
	case models.VoucherTypeReceipt:
		return "RECEIPT VOUCHER"
	case models.VoucherTypePayment:
		return "PAYMENT VOUCHER"
	case models.VoucherTypeTransfer:
		return "TRANSFER VOUCHER"
	default:
		return "JOURNAL VOUCHER"
	}
}

func voucherStatusLabel(state models.JournalState) string {
	if state == models.JournalStatePosted {
		return "POSTED - OFFICIAL FINANCIAL RECORD"
	}
	if state == models.JournalStateCancelled {
		return "CANCELLED - NOT POSTED - NOT AN OFFICIAL FINANCIAL RECORD"
	}
	if state == models.JournalStateDraft {
		return "DRAFT - NOT POSTED - NOT AN OFFICIAL FINANCIAL RECORD"
	}
	if state == models.JournalStatePendingApproval {
		return "PENDING APPROVAL - NOT POSTED - NOT AN OFFICIAL FINANCIAL RECORD"
	}
	if state == models.JournalStateApproved {
		return "APPROVED - NOT POSTED - NOT AN OFFICIAL FINANCIAL RECORD"
	}
	return "NOT POSTED - NOT AN OFFICIAL FINANCIAL RECORD"
}

func voucherWatermark(state models.JournalState) string {
	if state == models.JournalStatePosted {
		return ""
	}
	if state == models.JournalStateCancelled {
		return "CANCELLED"
	}
	return "NOT POSTED"
}

func voucherBookLabel(bookType models.BookType) string {
	switch bookType {
	case models.BookCash:
		return "Cash"
	case models.BookPettyCash:
		return "Petty Cash"
	case models.BookBank:
		return "Bank"
	case models.BookSales:
		return "Sales"
	default:
		return strings.ToUpper(string(bookType))
	}
}

func formatVoucherAmount(amount interface{ StringFixed(int32) string }) string {
	raw := amount.StringFixed(2)
	parts := strings.SplitN(raw, ".", 2)
	integer := parts[0]
	start := 0
	if strings.HasPrefix(integer, "-") {
		start = 1
	}
	for position := len(integer) - 3; position > start; position -= 3 {
		integer = integer[:position] + "," + integer[position:]
	}
	if len(parts) == 1 {
		return integer
	}
	return integer + "." + parts[1]
}

func formatVoucherEventTime(value time.Time) string {
	if value.IsZero() {
		return ""
	}
	return value.Format("02 Jan 2006 15:04 UTC")
}
