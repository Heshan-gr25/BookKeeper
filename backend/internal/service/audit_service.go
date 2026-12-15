package service

import (
	"context"
	"strings"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

type AuditLogger interface {
	Log(context.Context, *models.AuditLog) error
}

// AuditService provides append-only audit logging and filtered querying for compliance dashboards.
type AuditService struct {
	repo *repository.AuditRepository
}

func NewAuditService(repo *repository.AuditRepository) *AuditService {
	return &AuditService{repo: repo}
}

// Log records an audit event with safe defaults (status="success") so any module can log in one call.
func (s *AuditService) Log(ctx context.Context, entry *models.AuditLog) error {
	if entry == nil || entry.TenantID == uuid.Nil || strings.TrimSpace(entry.EventType) == "" {
		return ErrInvalidInput
	}
	if entry.Status == "" {
		entry.Status = "success"
	}
	return s.repo.Append(ctx, entry)
}

// List returns paginated audit logs for tenantID (used by Kavishaka's Audit Logs UI).
func (s *AuditService) List(ctx context.Context, tenantID uuid.UUID, filter models.AuditFilter) ([]*models.AuditLog, error) {
	return s.repo.List(ctx, tenantID, filter)
}
