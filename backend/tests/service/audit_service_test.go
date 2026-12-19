package service_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

type scopedAuditRepository struct {
	tenantIDs []uuid.UUID
}

func TestAuditListForRoleRejectsUnauthorizedRolesBeforeQuery(t *testing.T) {
	for _, role := range []string{models.RoleAccountant, models.RoleCashier, models.RoleSalesperson, models.RoleViewer, "unknown"} {
		t.Run(role, func(t *testing.T) {
			audit := service.NewAuditService(nil)
			_, err := audit.ListForRole(context.Background(), uuid.New(), role, models.AuditFilter{})
			if !errors.Is(err, service.ErrAccountingForbidden) {
				t.Fatalf("got %v, want forbidden", err)
			}
		})
	}
}

func TestBranchCapabilitiesCannotGrantAuditAccessToOperationalRoles(t *testing.T) {
	for _, role := range []string{models.RoleAccountant, models.RoleCashier, models.RoleSalesperson, models.RoleViewer} {
		t.Run(role, func(t *testing.T) {
			workspace := service.NewWorkspaceService(nil)
			_, err := workspace.SaveBranchCapabilities(context.Background(), uuid.New(), uuid.New(), models.BranchCapabilitiesMatrix{
				Roles: []models.BranchRoleCapabilityRow{{Role: role, Permissions: map[string]bool{models.PermAuditView: true}}},
			})
			if !errors.Is(err, service.ErrAccountingForbidden) {
				t.Fatalf("got %v, want forbidden", err)
			}
		})
	}
}

func (r *scopedAuditRepository) Append(context.Context, *models.AuditLog) error { return nil }

func (r *scopedAuditRepository) List(
	context.Context,
	uuid.UUID,
	models.AuditFilter,
) ([]*models.AuditLog, error) {
	return nil, nil
}

func (r *scopedAuditRepository) ListForTenants(
	_ context.Context,
	_ uuid.UUID,
	tenantIDs []uuid.UUID,
	_ models.AuditFilter,
) ([]*models.AuditLog, error) {
	r.tenantIDs = tenantIDs
	return nil, nil
}

type scopedAuditTenantTree struct {
	tenants []*models.Tenant
}

func (tree scopedAuditTenantTree) ListTenantsInHierarchy(
	context.Context,
	uuid.UUID,
) ([]*models.Tenant, error) {
	return tree.tenants, nil
}

func TestAuditListUsesAuthenticatedTenantHierarchy(t *testing.T) {
	rootID := uuid.New()
	childID := uuid.New()
	unrelatedID := uuid.New()
	repo := &scopedAuditRepository{}
	tenants := scopedAuditTenantTree{tenants: []*models.Tenant{
		{ID: rootID},
		{ID: childID},
	}}
	audit := service.NewAuditService(repo, tenants)

	_, err := audit.ListForActor(context.Background(), rootID, models.AuditFilter{})
	if err != nil {
		t.Fatalf("list scoped audit logs: %v", err)
	}
	if len(repo.tenantIDs) != 2 || repo.tenantIDs[0] != rootID || repo.tenantIDs[1] != childID {
		t.Fatalf("audit scope = %v, want only actor tenant hierarchy [%s %s]; unrelated %s",
			repo.tenantIDs, rootID, childID, unrelatedID)
	}
}

func TestAuditListFailsWhenTenantHierarchyCannotBeVerified(t *testing.T) {
	tenantID := uuid.New()
	repo := &scopedAuditRepository{}
	audit := service.NewAuditService(repo, failingAuditTenantTree{})

	_, err := audit.ListForActor(context.Background(), tenantID, models.AuditFilter{})
	if err == nil {
		t.Fatal("listed audit logs without verifying tenant hierarchy")
	}
	if len(repo.tenantIDs) != 0 {
		t.Fatalf("queried audit logs with unverified tenant IDs: %v", repo.tenantIDs)
	}
}

type failingAuditTenantTree struct{}

func (failingAuditTenantTree) ListTenantsInHierarchy(
	context.Context,
	uuid.UUID,
) ([]*models.Tenant, error) {
	return nil, repository.ErrNotFound
}

type auditMutationJournalStore struct {
	created  bool
	auditErr error
}

func (s *auditMutationJournalStore) Create(context.Context, *models.JournalEntry) error {
	s.created = true
	return nil
}

func (s *auditMutationJournalStore) CreateWithAudit(
	_ context.Context,
	_ *models.JournalEntry,
	_ *models.AuditLog,
) error {
	if s.auditErr != nil {
		return s.auditErr
	}
	s.created = true
	return nil
}

func (auditMutationJournalStore) FindByID(context.Context, uuid.UUID, uuid.UUID) (*models.JournalEntry, error) {
	return nil, errors.New("not found")
}

func TestCriticalMutationReturnsAuditFailure(t *testing.T) {
	auditErr := errors.New("audit persistence failed")
	store := &auditMutationJournalStore{auditErr: auditErr}
	journals := service.NewJournalService(store, nil)
	entry := &models.JournalEntry{
		BookID:      uuid.New(),
		Date:        time.Now().UTC(),
		Description: "Audit failure test",
		LineItems: []models.JournalLineItem{
			{AccountID: uuid.New(), Amount: decimal.NewFromInt(10), DebitCredit: models.DebitCreditDebit},
			{AccountID: uuid.New(), Amount: decimal.NewFromInt(10), DebitCredit: models.DebitCreditCredit},
		},
	}

	_, err := journals.CreateJournalEntry(
		context.Background(), uuid.New(), uuid.New(), "actor@example.test", models.RoleBranchAdmin, entry,
	)
	if !errors.Is(err, auditErr) {
		t.Fatalf("critical journal mutation error = %v, want audit failure", err)
	}
	if store.created {
		t.Fatal("journal was persisted despite its required audit write failing")
	}
}
