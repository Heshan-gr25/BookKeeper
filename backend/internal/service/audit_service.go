package service

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

type AuditLogger interface {
	Log(context.Context, *models.AuditLog) error
}

type auditStore interface {
	Append(context.Context, *models.AuditLog) error
	List(context.Context, uuid.UUID, models.AuditFilter) ([]*models.AuditLog, error)
	ListForTenants(context.Context, uuid.UUID, []uuid.UUID, models.AuditFilter) ([]*models.AuditLog, error)
}

type auditTenantHierarchy interface {
	ListTenantsInHierarchy(context.Context, uuid.UUID) ([]*models.Tenant, error)
}

var ErrAuditScopeUnavailable = errors.New("audit tenant scope is not configured")

// AuditService provides append-only audit logging and filtered querying for compliance dashboards.
type AuditService struct {
	repo      auditStore
	hierarchy auditTenantHierarchy
}

func NewAuditService(repo auditStore, hierarchy ...auditTenantHierarchy) *AuditService {
	svc := &AuditService{repo: repo}
	if len(hierarchy) > 0 {
		svc.hierarchy = hierarchy[0]
	}
	return svc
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

// ListForRole returns audit events across all tenants for product_owner, or the actor's subtree otherwise.
func (s *AuditService) ListForRole(
	ctx context.Context,
	tenantID uuid.UUID,
	role string,
	filter models.AuditFilter,
) ([]*models.AuditLog, error) {
	if !models.HasPermission(role, models.PermAuditView) {
		return nil, ErrAccountingForbidden
	}
	if role == models.RoleProductOwner {
		if allLister, ok := s.hierarchy.(interface {
			ListAllTenants(context.Context) ([]*models.Tenant, error)
		}); ok {
			tenants, err := allLister.ListAllTenants(ctx)
			if err != nil {
				return nil, err
			}
			tenantIDs := make([]uuid.UUID, 0, len(tenants))
			for _, tenant := range tenants {
				if tenant != nil {
					tenantIDs = append(tenantIDs, tenant.ID)
				}
			}
			if len(tenantIDs) == 0 {
				return []*models.AuditLog{}, nil
			}
			return s.repo.ListForTenants(ctx, tenantID, tenantIDs, filter)
		}
	}
	return s.ListForActor(ctx, tenantID, filter)
}

// ListForActor returns audit events for the authenticated tenant and its descendants.
func (s *AuditService) ListForActor(
	ctx context.Context,
	tenantID uuid.UUID,
	filter models.AuditFilter,
) ([]*models.AuditLog, error) {
	if s.hierarchy == nil {
		return nil, ErrAuditScopeUnavailable
	}
	tenants, err := s.hierarchy.ListTenantsInHierarchy(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	tenantIDs := make([]uuid.UUID, 0, len(tenants))
	for _, tenant := range tenants {
		if tenant != nil {
			tenantIDs = append(tenantIDs, tenant.ID)
		}
	}
	if len(tenantIDs) == 0 {
		return nil, ErrAuditScopeUnavailable
	}
	return s.repo.ListForTenants(ctx, tenantID, tenantIDs, filter)
}

type platformAuditStore interface {
	PlatformEvents(context.Context, uuid.UUID, models.PlatformAuditFilter, func(models.AuditLog) error) error
}

func (s *AuditService) PlatformEvents(ctx context.Context, root uuid.UUID, role string, filter models.PlatformAuditFilter, emit func(models.AuditLog) error) error {
	if role != models.RoleProductOwner || root == uuid.Nil {
		return ErrForbiddenTenant
	}
	store, ok := s.repo.(platformAuditStore)
	if !ok {
		return ErrAuditScopeUnavailable
	}
	return store.PlatformEvents(ctx, root, filter, emit)
}
