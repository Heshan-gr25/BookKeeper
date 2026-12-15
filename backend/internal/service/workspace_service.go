package service

import (
	"context"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// WorkspaceStore defines the repository contract for WorkspaceService.
type WorkspaceStore interface {
	ListAccounts(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceAccount, int, error)
	ListJournals(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceJournal, int, error)
	ListCustomers(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceCustomer, int, error)
	ListInvoices(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceInvoice, int, error)
	ListTransactions(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceTransaction, int, error)
}

// WorkspaceService orchestrates paginated tenant-scoped accounting reads.
type WorkspaceService struct {
	store WorkspaceStore
}

func NewWorkspaceService(store WorkspaceStore) *WorkspaceService {
	return &WorkspaceService{store: store}
}

func (s *WorkspaceService) ListAccounts(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceAccount, models.PageMeta, error) {
	items, total, err := s.store.ListAccounts(ctx, tenantID, p)
	return items, models.NewPageMeta(p, total), err
}

func (s *WorkspaceService) ListJournals(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceJournal, models.PageMeta, error) {
	items, total, err := s.store.ListJournals(ctx, tenantID, p)
	return items, models.NewPageMeta(p, total), err
}

func (s *WorkspaceService) ListCustomers(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceCustomer, models.PageMeta, error) {
	items, total, err := s.store.ListCustomers(ctx, tenantID, p)
	return items, models.NewPageMeta(p, total), err
}

func (s *WorkspaceService) ListInvoices(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceInvoice, models.PageMeta, error) {
	items, total, err := s.store.ListInvoices(ctx, tenantID, p)
	return items, models.NewPageMeta(p, total), err
}

func (s *WorkspaceService) ListTransactions(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceTransaction, models.PageMeta, error) {
	items, total, err := s.store.ListTransactions(ctx, tenantID, p)
	return items, models.NewPageMeta(p, total), err
}
