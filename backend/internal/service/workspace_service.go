package service

import (
	"context"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

// WorkspaceService exposes tenant-scoped read models for the workspace screens.
type WorkspaceService struct {
	repo *repository.WorkspaceRepository
}

func NewWorkspaceService(repo *repository.WorkspaceRepository) *WorkspaceService {
	return &WorkspaceService{repo: repo}
}

func (s *WorkspaceService) ListAccounts(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceAccount, models.PageMeta, error) {
	return s.repo.ListAccounts(ctx, tenantID, params)
}

func (s *WorkspaceService) ListJournals(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceJournal, models.PageMeta, error) {
	return s.repo.ListJournals(ctx, tenantID, params)
}

func (s *WorkspaceService) ListCustomers(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceCustomer, models.PageMeta, error) {
	return s.repo.ListCustomers(ctx, tenantID, params)
}

func (s *WorkspaceService) ListInvoices(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceInvoice, models.PageMeta, error) {
	return s.repo.ListInvoices(ctx, tenantID, params)
}

func (s *WorkspaceService) ListTransactions(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceTransaction, models.PageMeta, error) {
	return s.repo.ListTransactions(ctx, tenantID, params)
}
