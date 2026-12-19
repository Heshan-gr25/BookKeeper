package service

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"strings"
	"time"
	"unicode"
)

type ChequeDocumentService struct {
	repo  *repository.WorkspaceRepository
	store storage.ReceiptStore
}

func NewChequeDocumentService(repo *repository.WorkspaceRepository, store storage.ReceiptStore) *ChequeDocumentService {
	return &ChequeDocumentService{repo, store}
}
func (s *ChequeDocumentService) PDF(ctx context.Context, tenant, actor, id uuid.UUID, kind string) ([]byte, string, error) {
	ch, err := s.repo.GetCheque(ctx, tenant, id)
	if err != nil {
		return nil, "", err
	}
	if kind != "receipt" && kind != "deposit" {
		return nil, "", ErrInvalidInput
	}
	if kind == "deposit" && ch.DepositedDate == "" {
		return nil, "", fmt.Errorf("%w: deposit the cheque before downloading a deposit record", repository.ErrFinancialOperation)
	}
	branch, err := s.repo.ChequeBranchName(ctx, tenant)
	if err != nil {
		return nil, "", err
	}
	pdf, err := utils.BuildChequePDF(*ch, branch, kind)
	if err != nil {
		return nil, "", err
	}
	if err := s.repo.RecordChequeDocumentRead(ctx, tenant, actor, id); err != nil {
		return nil, "", err
	}
	return pdf, "Cheque-" + kind + "-" + id.String()[:8] + ".pdf", nil
}
func ValidateChequeEvidence(data []byte) (string, string, error) {
	if len(data) == 0 || len(data) > 5<<20 {
		return "", "", ErrInvalidInput
	}
	media := http.DetectContentType(data)
	if media == "application/pdf" && bytes.HasSuffix(bytes.TrimSpace(data), []byte("%%EOF")) {
		return media, ".pdf", nil
	}
	if media != "image/png" && media != "image/jpeg" {
		return "", "", ErrInvalidInput
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 4096 || cfg.Height > 4096 || int64(cfg.Width)*int64(cfg.Height) > 4000000 {
		return "", "", ErrInvalidInput
	}
	if _, _, err := image.Decode(bytes.NewReader(data)); err != nil {
		return "", "", ErrInvalidInput
	}
	if media == "image/png" {
		return media, ".png", nil
	}
	return media, ".jpg", nil
}
func (s *ChequeDocumentService) Upload(ctx context.Context, tenant, actor, id uuid.UUID, name, kind string, data []byte) error {
	if _, err := s.repo.GetCheque(ctx, tenant, id); err != nil {
		return err
	}
	switch kind {
	case "cheque", "deposit", "return", "other":
	default:
		return ErrInvalidInput
	}
	media, extension, err := ValidateChequeEvidence(data)
	if err != nil {
		return fmt.Errorf("%w: upload a PDF, PNG or JPEG up to 5 MiB; images must be at most 4096 pixels per side and 4 million pixels", ErrInvalidInput)
	}
	name = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune(`/\\<>:"|?*`, r) {
			return '-'
		}
		return r
	}, name)
	if characters := []rune(name); len(characters) > 150 {
		name = string(characters[:150])
	}
	if strings.TrimSpace(name) == "" {
		name = "evidence" + extension
	}
	if dot := strings.LastIndex(name, "."); dot > 0 {
		name = name[:dot]
	}
	name += extension
	evidenceID := uuid.New()
	key := tenant.String() + "-" + id.String() + "-" + evidenceID.String() + extension
	if _, err := s.store.Save(ctx, key, bytes.NewReader(data)); err != nil {
		return err
	}
	item := models.ChequeEvidence{ID: evidenceID, Name: name, Kind: kind, MediaType: media, Size: len(data), StorageKey: key}
	if err := s.repo.AddChequeEvidence(ctx, tenant, actor, id, item); err != nil {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		cleanup := s.store.Delete(cleanupCtx, key)
		return errors.Join(err, cleanup)
	}
	return nil
}
func (s *ChequeDocumentService) List(ctx context.Context, tenant, id uuid.UUID) ([]models.ChequeEvidence, error) {
	return s.repo.ListChequeEvidence(ctx, tenant, id)
}
func (s *ChequeDocumentService) Download(ctx context.Context, tenant, actor, cheque, id uuid.UUID) ([]byte, *models.ChequeEvidence, error) {
	item, err := s.repo.GetChequeEvidence(ctx, tenant, cheque, id)
	if err != nil {
		return nil, nil, err
	}
	file, err := s.store.Open(ctx, item.StorageKey)
	if err != nil {
		return nil, nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, (5<<20)+1))
	if err != nil || len(data) > 5<<20 {
		return nil, nil, errors.New("could not read evidence")
	}
	if err := s.repo.RecordChequeDocumentRead(ctx, tenant, actor, cheque); err != nil {
		return nil, nil, err
	}
	return data, item, nil
}

func (s *WorkspaceService) ExportCheques(ctx context.Context, tenant uuid.UUID, params models.PageParams) ([]byte, error) {
	params.Limit = 10001
	params.Offset = 0
	result, err := s.ListCheques(ctx, tenant, params)
	if err != nil {
		return nil, err
	}
	if result.Pagination.Total > 10000 {
		return nil, fmt.Errorf("%w: export supports 10,000 cheques; narrow the filters", repository.ErrFinancialOperation)
	}
	var output bytes.Buffer
	writer := csv.NewWriter(&output)
	_ = writer.Write([]string{"Cheque", "Issuing bank", "Customer", "Invoice", "Amount LKR", "Received date", "Cheque date", "Deposit date", "Clearance date", "Receiving account", "Status", "Journal state", "Approval state", "Bank code", "Branch code"})
	for _, ch := range result.Cheques {
		row := []string{ch.ChequeNumber, ch.BankName, ch.CustomerName, ch.InvoiceNumber, ch.Amount, ch.ReceivedDate, ch.ChequeDate, ch.DepositedDate, ch.ClearedDate, ch.BankAccountName, ch.Status, ch.JournalState, ch.ApprovalState, ch.BankCode, ch.BranchCode}
		for i, value := range row {
			trimmed := strings.TrimLeftFunc(value, unicode.IsSpace)
			if len(trimmed) > 0 && strings.ContainsRune("=+-@", rune(trimmed[0])) {
				row[i] = "'" + value
			}
		}
		if err := writer.Write(row); err != nil {
			return nil, err
		}
	}
	writer.Flush()
	return output.Bytes(), writer.Error()
}
