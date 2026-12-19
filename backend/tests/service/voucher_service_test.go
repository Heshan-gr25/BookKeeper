package service_test

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

func TestVoucherServiceGeneratesAndAuditsPDF(t *testing.T) {
	document := serviceVoucherDocument()
	repo := &voucherReaderStub{document: document}
	store := &voucherStoreStub{}
	audit := &voucherAuditStub{}
	voucherService := service.NewVoucherService(repo, store, audit)
	tenantID, actorID := document.TenantID, uuid.New()

	pdf, filename, err := voucherService.GeneratePDF(
		context.Background(), tenantID, document.ID, actorID, "reader@example.test", models.RoleAccountant,
	)
	if err != nil {
		t.Fatalf("GeneratePDF() error = %v", err)
	}
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatal("GeneratePDF() did not return a PDF")
	}
	if filename != "voucher-VCH-2026-01.pdf" {
		t.Fatalf("filename = %q, want sanitized reference-based filename", filename)
	}
	if repo.tenantID != tenantID || repo.journalID != document.ID {
		t.Fatalf("repository scope = %s/%s, want %s/%s", repo.tenantID, repo.journalID, tenantID, document.ID)
	}
	if store.openCount != 0 {
		t.Fatalf("opened %d logos without a configured key, want 0", store.openCount)
	}
	if audit.entry == nil {
		t.Fatal("voucher generation did not write an audit event")
	}
	if audit.entry.TenantID != tenantID || audit.entry.ActorID == nil || *audit.entry.ActorID != actorID ||
		audit.entry.ActorEmail != "reader@example.test" || audit.entry.ActorRole != models.RoleAccountant ||
		audit.entry.EventType != "JOURNAL.VOUCHER.PDF" || audit.entry.ResourceType != "journal_voucher" ||
		audit.entry.ResourceID != document.ID.String() || audit.entry.Action != "READ" {
		t.Fatalf("audit event = %#v, want tenant-scoped voucher READ event", audit.entry)
	}
}

func TestVoucherServiceReturnsAuditErrorsWithoutPDF(t *testing.T) {
	auditErr := errors.New("audit store unavailable")
	document := serviceVoucherDocument()
	voucherService := service.NewVoucherService(
		&voucherReaderStub{document: document},
		&voucherStoreStub{},
		&voucherAuditStub{err: auditErr},
	)

	pdf, filename, err := voucherService.GeneratePDF(
		context.Background(), document.TenantID, document.ID, uuid.New(), "reader@example.test", models.RoleAccountant,
	)
	if !errors.Is(err, auditErr) {
		t.Fatalf("GeneratePDF() error = %v, want audit error", err)
	}
	if len(pdf) != 0 || filename != "" {
		t.Fatalf("GeneratePDF() returned %d bytes and filename %q after audit failure", len(pdf), filename)
	}
}

func TestVoucherServiceReturnsLogoReadErrors(t *testing.T) {
	document := serviceVoucherDocument()
	document.LogoKey = "tenant-logo.png"
	store := &voucherStoreStub{err: errors.New("storage unavailable")}
	voucherService := service.NewVoucherService(&voucherReaderStub{document: document}, store, &voucherAuditStub{})

	pdf, filename, err := voucherService.GeneratePDF(
		context.Background(), document.TenantID, document.ID, uuid.New(), "reader@example.test", models.RoleAccountant,
	)
	if err == nil {
		t.Fatal("GeneratePDF() succeeded after a configured logo could not be opened")
	}
	if len(pdf) != 0 || filename != "" {
		t.Fatalf("GeneratePDF() returned %d bytes and filename %q after logo read failure", len(pdf), filename)
	}
	if store.openCount != 1 {
		t.Fatalf("opened %d logos, want one configured logo read", store.openCount)
	}
}

func TestVoucherServiceEmbedsConfiguredLogo(t *testing.T) {
	document := serviceVoucherDocument()
	document.LogoKey = "tenant-logo.png"
	store := &voucherStoreStub{data: serviceVoucherLogo(t)}
	voucherService := service.NewVoucherService(&voucherReaderStub{document: document}, store, &voucherAuditStub{})

	pdf, _, err := voucherService.GeneratePDF(
		context.Background(), document.TenantID, document.ID, uuid.New(), "reader@example.test", models.RoleAccountant,
	)
	if err != nil {
		t.Fatalf("GeneratePDF() error = %v", err)
	}
	if !bytes.Contains(pdf, []byte("/Subtype /Image")) {
		t.Fatal("generated PDF does not contain the stored logo")
	}
	if store.openCount != 1 {
		t.Fatalf("opened %d logos, want one configured logo read", store.openCount)
	}
}

func TestVoucherServiceUsesJournalIDWhenReferenceIsEmpty(t *testing.T) {
	document := serviceVoucherDocument()
	document.Reference = ""
	voucherService := service.NewVoucherService(
		&voucherReaderStub{document: document},
		&voucherStoreStub{},
		&voucherAuditStub{},
	)

	_, filename, err := voucherService.GeneratePDF(
		context.Background(), document.TenantID, document.ID, uuid.New(), "reader@example.test", models.RoleAccountant,
	)
	if err != nil {
		t.Fatalf("GeneratePDF() error = %v", err)
	}
	if filename != "voucher-"+document.ID.String()+".pdf" {
		t.Fatalf("filename = %q, want stable journal ID fallback", filename)
	}
}

type voucherReaderStub struct {
	document  *models.VoucherDocument
	err       error
	tenantID  uuid.UUID
	journalID uuid.UUID
}

func (s *voucherReaderStub) GetVoucher(_ context.Context, tenantID, journalID uuid.UUID) (*models.VoucherDocument, error) {
	s.tenantID, s.journalID = tenantID, journalID
	return s.document, s.err
}

type voucherStoreStub struct {
	err       error
	openCount int
	data      []byte
}

func (s *voucherStoreStub) Save(context.Context, string, io.Reader) (string, error) {
	return "", errors.New("not implemented")
}

func (s *voucherStoreStub) Open(context.Context, string) (io.ReadCloser, error) {
	s.openCount++
	if s.err != nil {
		return nil, s.err
	}
	return io.NopCloser(bytes.NewReader(s.data)), nil
}

func (s *voucherStoreStub) Delete(context.Context, string) error {
	return errors.New("not implemented")
}

type voucherAuditStub struct {
	entry *models.AuditLog
	err   error
}

func (s *voucherAuditStub) Log(_ context.Context, entry *models.AuditLog) error {
	s.entry = entry
	return s.err
}

func serviceVoucherLogo(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 12, 12))
	for y := 0; y < 12; y++ {
		for x := 0; x < 12; x++ {
			img.Set(x, y, color.RGBA{R: 32, G: 96, B: 64, A: 255})
		}
	}
	var data bytes.Buffer
	if err := png.Encode(&data, img); err != nil {
		t.Fatalf("encode test logo: %v", err)
	}
	return data.Bytes()
}

func serviceVoucherDocument() *models.VoucherDocument {
	now := time.Date(2026, 12, 18, 9, 30, 0, 0, time.UTC)
	return &models.VoucherDocument{
		ID:          uuid.New(),
		TenantID:    uuid.New(),
		Reference:   "VCH/2026:01",
		Description: "Voucher service test",
		State:       models.JournalStatePosted,
		BookType:    models.BookCash,
		EntryDate:   now,
		Lines: []models.VoucherLine{
			{AccountCode: "CASH-01", AccountName: "Cash", AccountPurpose: "cash", Debit: decimal.RequireFromString("10.00")},
			{AccountCode: "AR-01", AccountName: "Receivable", Credit: decimal.RequireFromString("10.00")},
		},
		TotalDebits:  decimal.RequireFromString("10.00"),
		TotalCredits: decimal.RequireFromString("10.00"),
	}
}
