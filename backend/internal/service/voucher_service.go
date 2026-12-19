package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
)

const maxVoucherLogoBytes = 2 << 20

type voucherReader interface {
	GetVoucher(context.Context, uuid.UUID, uuid.UUID) (*models.VoucherDocument, error)
}

type VoucherService struct {
	repo  voucherReader
	store storage.ReceiptStore
	audit AuditLogger
}

func NewVoucherService(repo voucherReader, store storage.ReceiptStore, audit AuditLogger) *VoucherService {
	return &VoucherService{repo: repo, store: store, audit: audit}
}

func (s *VoucherService) GeneratePDF(
	ctx context.Context,
	tenantID, journalID, actorID uuid.UUID,
	actorEmail, actorRole string,
) ([]byte, string, error) {
	return s.GenerateAuthorizedPDF(ctx, tenantID, journalID, actorID, actorEmail, actorRole, nil)
}

func (s *VoucherService) GenerateAuthorizedPDF(ctx context.Context, tenantID, journalID, actorID uuid.UUID, actorEmail, actorRole string, authorize func(models.BookType) bool) ([]byte, string, error) {
	if tenantID == uuid.Nil || journalID == uuid.Nil || actorID == uuid.Nil {
		return nil, "", ErrInvalidInput
	}
	if s.repo == nil || s.audit == nil {
		return nil, "", errors.New("voucher service is not fully configured")
	}

	document, err := s.repo.GetVoucher(ctx, tenantID, journalID)
	if err != nil {
		return nil, "", fmt.Errorf("load voucher data: %w", err)
	}
	if document == nil || document.ID != journalID || document.TenantID != tenantID {
		return nil, "", errors.New("voucher repository returned an invalid document")
	}
	if authorize != nil && !authorize(document.BookType) {
		return nil, "", ErrForbiddenRole
	}
	data := *document
	data.VoucherType = models.ClassifyVoucher(data.Lines)

	var logo []byte
	if data.LogoKey != "" {
		if s.store == nil {
			return nil, "", errors.New("voucher logo storage is not configured")
		}
		logo, err = s.readLogo(ctx, data.LogoKey)
		if err != nil {
			return nil, "", err
		}
	}

	pdf, err := utils.BuildVoucherPDF(data, logo)
	if err != nil {
		return nil, "", fmt.Errorf("render voucher PDF: %w", err)
	}
	filename := voucherFilename(data.Reference, data.ID)
	auditActorID := actorID
	auditEntry := &models.AuditLog{
		TenantID:     tenantID,
		ActorID:      &auditActorID,
		ActorEmail:   strings.TrimSpace(actorEmail),
		ActorRole:    strings.TrimSpace(actorRole),
		EventType:    "JOURNAL.VOUCHER.PDF",
		ResourceType: "journal_voucher",
		ResourceID:   journalID.String(),
		Action:       "READ",
		Status:       "success",
		Metadata: map[string]any{
			"voucher_type":  data.VoucherType,
			"book_type":     data.BookType,
			"journal_state": data.State,
		},
	}
	if err := s.audit.Log(ctx, auditEntry); err != nil {
		return nil, "", fmt.Errorf("audit voucher read: %w", err)
	}
	return pdf, filename, nil
}

func (s *VoucherService) readLogo(ctx context.Context, key string) ([]byte, error) {
	return readStoredLogo(ctx, s.store, key)
}

// readStoredLogo loads a workspace logo with a size cap; shared by voucher and invoice PDFs.
func readStoredLogo(ctx context.Context, store storage.ReceiptStore, key string) ([]byte, error) {
	file, err := store.Open(ctx, key)
	if err != nil {
		return nil, fmt.Errorf("open logo: %w", err)
	}
	data, readErr := io.ReadAll(io.LimitReader(file, maxVoucherLogoBytes+1))
	closeErr := file.Close()
	if readErr != nil {
		return nil, fmt.Errorf("read logo: %w", readErr)
	}
	if closeErr != nil {
		return nil, fmt.Errorf("close logo: %w", closeErr)
	}
	if len(data) > maxVoucherLogoBytes {
		return nil, errors.New("stored logo exceeds the maximum supported size")
	}
	return data, nil
}

func voucherFilename(reference string, journalID uuid.UUID) string {
	var safe strings.Builder
	lastHyphen := false
	for _, character := range strings.TrimSpace(reference) {
		allowed := character >= 'a' && character <= 'z' ||
			character >= 'A' && character <= 'Z' ||
			character >= '0' && character <= '9' ||
			character == '_' || character == '-'
		if allowed {
			safe.WriteRune(character)
			lastHyphen = character == '-'
			continue
		}
		if safe.Len() > 0 && !lastHyphen {
			safe.WriteByte('-')
			lastHyphen = true
		}
	}
	value := strings.Trim(safe.String(), "-_")
	if len(value) > 80 {
		value = strings.TrimRight(value[:80], "-_")
	}
	if value == "" {
		value = journalID.String()
	}
	return "voucher-" + value + ".pdf"
}
