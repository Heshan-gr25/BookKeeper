package repository_test

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/google/uuid"
)

type rejectedUserAudit struct{}

func (rejectedUserAudit) Log(context.Context, *models.AuditLog) error {
	return errors.New("audit unavailable")
}

func TestInvitationLifecycle(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.RunMigrations(ctx); err != nil {
		t.Fatal(err)
	}
	tenant, actor := uuid.New(), uuid.New()
	if _, err = db.Pool.Exec(ctx, "INSERT INTO tenants (id,type,name) VALUES ($1,'firm','Invitation test')", tenant); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := db.Pool.Exec(ctx, "DELETE FROM tenants WHERE id=$1", tenant); err != nil {
			t.Error(err)
		}
	}()
	business, branch := uuid.New(), uuid.New()
	if _, err = db.Pool.Exec(ctx, "INSERT INTO tenants(id,parent_id,type,name) VALUES ($1,$3,'business','Test'),($2,$1,'branch','Test')", business, branch, tenant); err != nil {
		t.Fatal(err)
	}
	defer db.Pool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1,$2)", branch, business)
	repo := repository.NewAuthRepository(db)
	user, err := repo.CreateUser(ctx, branch, uuid.NewString()+"@example.test", "disabled", models.RoleViewer)
	if err != nil {
		t.Fatal(err)
	}
	auth := service.NewAuthService(repo, nil, nil, 30, "test")
	otherFirm, otherBusiness, sibling, otherBranch := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	if _, err = db.Pool.Exec(ctx, "INSERT INTO tenants(id,parent_id,type,name) VALUES ($1,NULL,'firm','Other'),($2,$5,'business','Sibling'),($3,$2,'branch','Sibling branch'),($4,$6,'branch','Same business')", otherFirm, otherBusiness, sibling, otherBranch, tenant, business); err != nil {
		t.Fatal(err)
	}
	defer db.Pool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1,$2,$3,$4)", otherFirm, otherBusiness, sibling, otherBranch)
	if err = auth.CheckApprovalBranch(ctx, business, otherBranch, models.RoleBusinessOwner); err != nil {
		t.Fatal(err)
	}
	if err = auth.CheckApprovalBranch(ctx, business, sibling, models.RoleBusinessOwner); !errors.Is(err, service.ErrForbiddenTenant) {
		t.Fatalf("sibling access: %v", err)
	}
	if err = auth.CheckApprovalBranch(ctx, otherFirm, branch, models.RoleFirmAdmin); !errors.Is(err, service.ErrForbiddenTenant) {
		t.Fatalf("foreign branch: %v", err)
	}
	denied := service.NewAuthService(repo, nil, rejectedUserAudit{}, 30, "test")
	if _, err = denied.UpdateUserRole(ctx, actor, "admin@example.test", models.RoleFirmAdmin, tenant, user.ID, models.RoleAccountant); err == nil || err.Error() != "audit unavailable" {
		t.Fatalf("expected audit failure, got %v", err)
	}
	if _, role, e := repo.GetUserScope(ctx, user.ID); e != nil || role != models.RoleViewer {
		t.Fatalf("role committed despite audit failure: %s %v", role, e)
	}
	email := uuid.NewString() + "@example.test"
	create := func(dest uuid.UUID) (*models.User, error) {
		return auth.CreateUser(ctx, actor, "admin@example.test", models.RoleFirmAdmin, tenant, service.CreateUserInput{Email: email, Password: "Initial#Test4321", Role: models.RoleViewer, TargetTenantID: &dest, SendInvitation: true})
	}
	created, e := create(branch)
	if e != nil || created.Status != "pending" || created.CreationToken == "" {
		t.Fatalf("pending creation failed: %v", e)
	}
	if _, e = create(sibling); !errors.Is(e, repository.ErrConflict) {
		t.Fatalf("duplicate in firm: %v", e)
	}
	if e = auth.TenantReassignUserBranch(ctx, actor, tenant, "admin@example.test", models.RoleFirmAdmin, created.ID, business, models.RoleBusinessOwner); e != nil {
		t.Fatal(e)
	}
	if dest, role, e := repo.GetUserScope(ctx, created.ID); e != nil || dest != business || role != models.RoleBusinessOwner {
		t.Fatalf("combined move failed: %v", e)
	}
	if e = auth.ResetPassword(ctx, created.CreationToken, "Activate#2026Test"); !errors.Is(e, service.ErrInvalidCredentials) {
		t.Fatalf("old invite after move: %v", e)
	}
	if _, e = repo.CreateUser(ctx, sibling, email, "disabled", models.RoleViewer); e != nil {
		t.Fatal(e)
	}
	if _, e = repo.FindUserByEmailInHierarchy(ctx, tenant, email); !errors.Is(e, repository.ErrNotFound) {
		t.Fatalf("ambiguous login: %v", e)
	}
	if found, e := repo.FindUserByEmailInHierarchy(ctx, business, email); e != nil || found.ID != created.ID {
		t.Fatalf("exact scope login: %v", e)
	}
	invite := func(scope uuid.UUID, role string) (string, error) {
		raw, _, err := auth.Invite(ctx, actor, scope, user.ID, "admin@example.test", role)
		return raw, err
	}
	if _, err = invite(tenant, models.RoleViewer); !errors.Is(err, service.ErrForbiddenRole) {
		t.Fatalf("viewer invite: %v", err)
	}
	if _, err = invite(uuid.New(), models.RoleFirmAdmin); !errors.Is(err, service.ErrForbiddenTenant) {
		t.Fatalf("unrelated tenant: %v", err)
	}
	first, err := invite(tenant, models.RoleFirmAdmin)
	if err != nil {
		t.Fatal(err)
	}
	second, err := invite(tenant, models.RoleFirmAdmin)
	if err != nil {
		t.Fatal(err)
	}
	accept := func(token string) error { return auth.ResetPassword(ctx, token, "Activate#2026Test") }
	if err = accept(first); !errors.Is(err, service.ErrInvalidCredentials) {
		t.Fatalf("replaced invitation: %v", err)
	}
	if _, err = db.Pool.Exec(ctx, "UPDATE tenants SET status='suspended' WHERE id=$1", business); err != nil {
		t.Fatal(err)
	}
	if err = accept(second); err == nil {
		t.Fatal("accepted under suspended parent")
	}
	if _, err = db.Pool.Exec(ctx, "UPDATE tenants SET status='active' WHERE id=$1", business); err != nil {
		t.Fatal(err)
	}
	if err = accept(second); err != nil {
		t.Fatal(err)
	}
	if err = accept(second); !errors.Is(err, service.ErrInvalidCredentials) {
		t.Fatalf("reused invitation: %v", err)
	}
	if _, err = invite(tenant, models.RoleFirmAdmin); !errors.Is(err, repository.ErrConflict) {
		t.Fatalf("activated user: %v", err)
	}
}
