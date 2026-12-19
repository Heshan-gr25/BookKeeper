package service

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
)

func (s *WorkspaceService) ListInvoiceCollections(ctx context.Context, tenantID, invoiceID uuid.UUID, params models.PageParams) ([]models.InvoiceCollection, models.PageMeta, error) {
	if tenantID == uuid.Nil || invoiceID == uuid.Nil {
		return nil, models.PageMeta{}, ErrInvalidInput
	}
	return s.repo.ListInvoiceCollections(ctx, tenantID, invoiceID, params)
}

func workspaceInvoiceActor(ctx context.Context) *models.AuditLog {
	if ac, ok := middleware.FromContext(ctx); ok {
		return &models.AuditLog{ActorID: &ac.UserID, ActorEmail: ac.Email, ActorRole: ac.Role}
	}
	return nil
}
