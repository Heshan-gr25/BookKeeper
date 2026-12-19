package utils_test

import (
	"bytes"
	"compress/zlib"
	"image"
	"image/color"
	"image/png"
	"io"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestBuildVoucherPDFIncludesTypeLinesAndExactTotals(t *testing.T) {
	for _, test := range []struct {
		voucherType models.VoucherType
		label       string
	}{
		{models.VoucherTypeReceipt, "RECEIPT VOUCHER"},
		{models.VoucherTypePayment, "PAYMENT VOUCHER"},
		{models.VoucherTypeTransfer, "TRANSFER VOUCHER"},
		{models.VoucherTypeJournalVoucher, "JOURNAL VOUCHER"},
	} {
		t.Run(string(test.voucherType), func(t *testing.T) {
			document := sampleVoucherDocument()
			document.VoucherType = test.voucherType
			pdf, err := utils.BuildVoucherPDF(document, nil)
			if err != nil {
				t.Fatalf("BuildVoucherPDF() error = %v", err)
			}
			if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
				t.Fatalf("PDF signature = %q, want %%PDF-", pdf[:min(len(pdf), 8)])
			}
			content := voucherPDFStreamContents(t, pdf)
			for _, text := range []string{
				test.label,
				"VCH-2026-01",
				"Cash on Hand",
				"Accounts Receivable",
				"DEBIT (LKR)",
				"CREDIT (LKR)",
				"1,250.50",
				"creator@example.test",
				"Example Customer",
			} {
				if !strings.Contains(content, text) {
					t.Errorf("PDF does not contain %q", text)
				}
			}
			if test.voucherType == models.VoucherTypeReceipt && !strings.Contains(content, "POSTED - OFFICIAL FINANCIAL RECORD") {
				t.Error("posted PDF does not identify itself as an official record")
			}
		})
	}
}

func TestBuildVoucherPDFMarksNonPostedStates(t *testing.T) {
	for _, test := range []struct {
		name        string
		state       models.JournalState
		wantMarkers []string
	}{
		{name: "draft", state: models.JournalStateDraft, wantMarkers: []string{"NOT POSTED", "NOT AN OFFICIAL FINANCIAL RECORD"}},
		{name: "pending approval", state: models.JournalStatePendingApproval, wantMarkers: []string{"NOT POSTED", "NOT AN OFFICIAL FINANCIAL RECORD"}},
		{name: "approved but not posted", state: models.JournalStateApproved, wantMarkers: []string{"NOT POSTED", "NOT AN OFFICIAL FINANCIAL RECORD"}},
		{name: "cancelled", state: models.JournalStateCancelled, wantMarkers: []string{"NOT POSTED", "NOT AN OFFICIAL FINANCIAL RECORD", "CANCELLED"}},
	} {
		t.Run(test.name, func(t *testing.T) {
			document := sampleVoucherDocument()
			document.State = test.state
			pdf, err := utils.BuildVoucherPDF(document, nil)
			if err != nil {
				t.Fatalf("BuildVoucherPDF() error = %v", err)
			}
			content := voucherPDFStreamContents(t, pdf)
			for _, marker := range test.wantMarkers {
				if !strings.Contains(content, marker) {
					t.Errorf("PDF does not contain status marker %q", marker)
				}
			}
		})
	}
}

func TestBuildVoucherPDFAddsLogoAndPaginatesLongJournals(t *testing.T) {
	document := sampleVoucherDocument()
	for index := 0; index < 60; index++ {
		line := document.Lines[index%2]
		line.Description = strings.Repeat("Long journal description ", 4)
		document.Lines = append(document.Lines, line)
	}

	pdf, err := utils.BuildVoucherPDF(document, sampleVoucherLogo(t))
	if err != nil {
		t.Fatalf("BuildVoucherPDF() error = %v", err)
	}
	if !bytes.Contains(pdf, []byte("/Subtype /Image")) {
		t.Fatal("PDF does not contain the configured logo image")
	}
	pages := regexp.MustCompile(`/Type /Page(?:\s|/)`).FindAll(pdf, -1)
	if len(pages) < 2 {
		t.Fatalf("PDF page count = %d, want multiple pages", len(pages))
	}
}

func TestBuildVoucherPDFSupportsSinhalaAndTamilText(t *testing.T) {
	document := sampleVoucherDocument()
	document.Company.Name = "අපේ සමාගම"
	document.Branch.Name = "தமிழ் கிளை"
	document.Description = "ගෙවීම් மற்றும் கணக்கு"

	pdf, err := utils.BuildVoucherPDF(document, nil)
	if err != nil {
		t.Fatalf("BuildVoucherPDF() with Sinhala and Tamil text error = %v", err)
	}
	if !bytes.Contains(pdf, []byte("/FontFile2")) {
		t.Fatal("PDF does not embed Unicode font data")
	}
	content := voucherPDFStreamContents(t, pdf)
	// gofpdf uses an identity UTF-16 CMap; glyph codes are binary in text streams.
	if !strings.Contains(content, "<0000> <FFFF> <0000>") || !strings.Contains(content, "\\r\x85") || !strings.Contains(content, "\x0b\xa4") {
		t.Fatal("PDF does not preserve Sinhala and Tamil UTF-16 glyph codes")
	}
}

func voucherPDFStreamContents(t *testing.T, pdf []byte) string {
	t.Helper()
	var content strings.Builder
	offset := 0
	for offset < len(pdf) {
		streamOffset := bytes.Index(pdf[offset:], []byte("stream\n"))
		if streamOffset < 0 {
			break
		}
		streamOffset += offset + len("stream\n")
		endOffset := bytes.Index(pdf[streamOffset:], []byte("\nendstream"))
		if endOffset < 0 {
			t.Fatal("PDF contains an unterminated stream")
		}
		streamEnd := streamOffset + endOffset
		objectStart := bytes.LastIndex(pdf[:streamOffset], []byte("<<"))
		objectHeader := pdf[objectStart:streamOffset]
		stream := pdf[streamOffset:streamEnd]
		if bytes.Contains(objectHeader, []byte("/FlateDecode")) {
			reader, err := zlib.NewReader(bytes.NewReader(stream))
			if err != nil {
				t.Fatalf("open compressed PDF stream: %v", err)
			}
			decoded, err := io.ReadAll(reader)
			if err != nil {
				t.Fatalf("read compressed PDF stream: %v", err)
			}
			if err := reader.Close(); err != nil {
				t.Fatalf("close compressed PDF stream: %v", err)
			}
			content.Write(decoded)
		} else {
			content.Write(stream)
		}
		offset = streamEnd + len("\nendstream")
	}
	return strings.NewReplacer(`\(`, "(", `\)`, ")", `\\`, `\`).Replace(content.String())
}

func sampleVoucherDocument() models.VoucherDocument {
	createdAt := time.Date(2026, 12, 18, 9, 30, 0, 0, time.UTC)
	return models.VoucherDocument{
		ID:          uuid.New(),
		TenantID:    uuid.New(),
		Reference:   "VCH-2026-01",
		Description: "Invoice payment received",
		State:       models.JournalStatePosted,
		BookType:    models.BookCash,
		EntryDate:   createdAt,
		Company:     models.VoucherIdentity{Name: "Example Holdings", LegalName: "Example Holdings (Pvt) Ltd"},
		Branch:      models.VoucherIdentity{Name: "Colombo Branch", Address: "42 Galle Road, Colombo"},
		Lines: []models.VoucherLine{
			{AccountCode: "CASH-01", AccountName: "Cash on Hand", AccountPurpose: "cash", Description: "Cash received", Debit: decimal.RequireFromString("1250.50")},
			{AccountCode: "AR-01", AccountName: "Accounts Receivable", Description: "Customer invoice", Credit: decimal.RequireFromString("1250.50")},
		},
		TotalDebits:  decimal.RequireFromString("1250.50"),
		TotalCredits: decimal.RequireFromString("1250.50"),
		Creator:      &models.VoucherActor{Email: "creator@example.test", EventAt: createdAt},
		Approver:     &models.VoucherActor{Email: "approver@example.test", EventAt: createdAt.Add(time.Minute)},
		Poster:       &models.VoucherActor{Email: "poster@example.test", EventAt: createdAt.Add(2 * time.Minute)},
		Source: &models.VoucherSource{
			Kind: "invoice_payment", InvoiceNumber: "INV-2026-01", Counterparty: "Example Customer",
			PaymentMethod: "cash", PaymentReference: "RCPT-01", PaymentDate: createdAt,
		},
	}
}

func sampleVoucherLogo(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			img.Set(x, y, color.RGBA{R: 32, G: 96, B: 64, A: 255})
		}
	}
	var data bytes.Buffer
	if err := png.Encode(&data, img); err != nil {
		t.Fatalf("encode test logo: %v", err)
	}
	return data.Bytes()
}

func TestBuildVoucherPDFSupportsOrdinaryUnicodePunctuation(t *testing.T) {
	data := sampleVoucherDocument()
	data.Description = "Payment \u2014 office supplies"
	if _, err := utils.BuildVoucherPDF(data, nil); err != nil {
		t.Fatal(err)
	}
}

func TestVoucherActorLabelsShareOneBaseline(t *testing.T) {
	for _, longEmail := range []bool{false, true} {
		data := sampleVoucherDocument()
		if longEmail {
			data.Creator.Email = strings.Repeat("long-address", 12) + "@example.test"
		}
		pdf, err := utils.BuildVoucherPDF(data, nil)
		if err != nil {
			t.Fatal(err)
		}
		content := voucherPDFStreamContents(t, pdf)
		baseline := ""
		for _, label := range []string{"PREPARED BY", "APPROVED BY", "POSTED BY"} {
			pattern := regexp.MustCompile(`([0-9.]+) ([0-9.]+) Td \(` + label + `\)Tj`)
			position := pattern.FindStringSubmatch(content)
			if len(position) != 3 {
				t.Fatalf("missing positioned label %s", label)
			}
			if baseline == "" {
				baseline = position[2]
			} else if position[2] != baseline {
				t.Fatalf("%s baseline %s differs from %s", label, position[2], baseline)
			}
		}
	}
}
