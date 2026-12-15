package service_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

func TestAuthServiceRefreshRejectsInactiveTenantAncestor(t *testing.T) {
	db := connectAuthWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	firmID, businessID, _, userID := createAuthWorkflowFixture(t, ctx, db)
	passwordHash, err := utils.HashPassword("CorrectHorseBattery9!")
	if err != nil {
		t.Fatalf("hash fixture password: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, "UPDATE users SET password_hash = $2 WHERE id = $1", userID, passwordHash); err != nil {
		t.Fatalf("set fixture password: %v", err)
	}

	jwtManager, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("create JWT manager: %v", err)
	}
	auth := service.NewAuthService(repository.NewAuthRepository(db), jwtManager, nil, 30, "test")
	login, err := auth.Login(ctx, service.LoginInput{
		TenantDomain: "auth-workflow-" + firmID.String(), Email: "auth-workflow-" + userID.String() + "@example.test",
		Password: "CorrectHorseBattery9!",
	})
	if err != nil {
		t.Fatalf("login before ancestor suspension: %v", err)
	}

	if _, err := db.Pool.Exec(ctx, "UPDATE tenants SET status = 'suspended' WHERE id = $1", businessID); err != nil {
		t.Fatalf("suspend business ancestor: %v", err)
	}
	if refreshed, err := auth.Refresh(ctx, login.RefreshToken); err != service.ErrTenantInactive {
		t.Fatalf("refresh result for inactive tenant ancestor = (%v, %v), want ErrTenantInactive", refreshed, err)
	}
}

func TestAuthServiceCreateUserRollsBackWhenAuditFails(t *testing.T) {
	db := connectAuthWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	firmID, _, _, _ := createAuthWorkflowFixture(t, ctx, db)

	authRepo := repository.NewAuthRepository(db)
	auth := service.NewAuthService(
		authRepo, nil,
		service.NewAuditService(repository.NewAuditRepository(db), authRepo),
		30, "test",
	)
	actorID := uuid.New()
	email := "created-" + uuid.NewString() + "@example.test"
	if _, err := auth.CreateUser(ctx, actorID, "missing-actor@example.test", models.RoleFirmAdmin, firmID,
		service.CreateUserInput{Email: email, Password: "CorrectHorseBattery9!", Role: models.RoleAccountant}); err == nil {
		t.Fatal("user creation succeeded despite the audit actor foreign-key failure")
	}
	var users int
	if err := db.Pool.QueryRow(ctx, "SELECT COUNT(*) FROM users WHERE tenant_id = $1 AND email = $2", firmID, email).Scan(&users); err != nil {
		t.Fatalf("count created user: %v", err)
	}
	if users != 0 {
		t.Fatalf("created user count = %d after audit failure, want 0", users)
	}
}

func TestAuthServiceUpdateUserStatusRollsBackWhenAuditFails(t *testing.T) {
	db := connectAuthWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	firmID, _, branchID, targetUserID := createAuthWorkflowFixture(t, ctx, db)

	authRepo := repository.NewAuthRepository(db)
	auth := service.NewAuthService(
		authRepo, nil,
		service.NewAuditService(repository.NewAuditRepository(db), authRepo),
		30, "test",
	)
	tokenHash := "status-audit-rollback-" + uuid.NewString()
	if err := authRepo.SaveRefreshToken(ctx, branchID, targetUserID, tokenHash, time.Now().Add(time.Hour)); err != nil {
		t.Fatalf("create target refresh token: %v", err)
	}

	if _, err := auth.UpdateUserStatus(ctx, uuid.New(), "missing-actor@example.test", models.RoleFirmAdmin,
		firmID, targetUserID, "inactive"); err == nil {
		t.Fatal("status update succeeded despite audit actor foreign-key failure")
	}
	var status string
	if err := db.Pool.QueryRow(ctx, "SELECT status FROM users WHERE id = $1", targetUserID).Scan(&status); err != nil {
		t.Fatalf("read user status after audit failure: %v", err)
	}
	if status != "active" {
		t.Fatalf("user status = %q after audit failure, want active", status)
	}
	assertRefreshTokenUnrevoked(t, ctx, db, tokenHash)
}

func TestAuthServiceUpdateUserRoleAuditsBeforeRevokingRefreshTokens(t *testing.T) {
	db := connectAuthWorkflowTestDB(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	firmID, _, branchID, targetUserID := createAuthWorkflowFixture(t, ctx, db)

	authRepo := repository.NewAuthRepository(db)
	auth := service.NewAuthService(
		authRepo, nil,
		service.NewAuditService(repository.NewAuditRepository(db), authRepo),
		30, "test",
	)
	tokenHash := "role-audit-rollback-" + uuid.NewString()
	if err := authRepo.SaveRefreshToken(ctx, branchID, targetUserID, tokenHash, time.Now().Add(time.Hour)); err != nil {
		t.Fatalf("create target refresh token: %v", err)
	}

	if _, err := auth.UpdateUserRole(ctx, uuid.New(), "missing-actor@example.test", models.RoleFirmAdmin,
		firmID, targetUserID, models.RoleAccountant); err == nil {
		t.Fatal("role update succeeded despite audit actor foreign-key failure")
	}
	var role string
	if err := db.Pool.QueryRow(ctx, "SELECT role FROM users WHERE id = $1", targetUserID).Scan(&role); err != nil {
		t.Fatalf("read user role after audit failure: %v", err)
	}
	if role != models.RoleBranchAdmin {
		t.Fatalf("user role = %q after audit failure, want %q", role, models.RoleBranchAdmin)
	}
	assertRefreshTokenUnrevoked(t, ctx, db, tokenHash)

	actorID := uuid.New()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, 'test-hash', $4, 'active')
	`, actorID, firmID, "firm-admin-"+actorID.String()+"@example.test", models.RoleFirmAdmin); err != nil {
		t.Fatalf("create firm admin actor: %v", err)
	}
	t.Cleanup(func() {
		_, _ = db.Pool.Exec(context.Background(), "DELETE FROM users WHERE id = $1", actorID)
	})
	updated, err := auth.UpdateUserRole(ctx, actorID, "firm-admin@example.test", models.RoleFirmAdmin,
		firmID, targetUserID, models.RoleAccountant)
	if err != nil {
		t.Fatalf("update user role with valid audit actor: %v", err)
	}
	if updated.Role != models.RoleAccountant {
		t.Fatalf("updated role = %q, want %q", updated.Role, models.RoleAccountant)
	}
	assertRefreshTokenRevoked(t, ctx, db, tokenHash)
}

func assertRefreshTokenUnrevoked(t *testing.T, ctx context.Context, db *database.DB, tokenHash string) {
	t.Helper()
	var revokedAt *time.Time
	if err := db.Pool.QueryRow(ctx, "SELECT revoked_at FROM refresh_tokens WHERE token_hash = $1", tokenHash).Scan(&revokedAt); err != nil {
		t.Fatalf("read refresh token revocation: %v", err)
	}
	if revokedAt != nil {
		t.Fatalf("refresh token revoked at %s after failed mutation, want unrevoked", revokedAt)
	}
}

func assertRefreshTokenRevoked(t *testing.T, ctx context.Context, db *database.DB, tokenHash string) {
	t.Helper()
	var revokedAt *time.Time
	if err := db.Pool.QueryRow(ctx, "SELECT revoked_at FROM refresh_tokens WHERE token_hash = $1", tokenHash).Scan(&revokedAt); err != nil {
		t.Fatalf("read refresh token revocation: %v", err)
	}
	if revokedAt == nil {
		t.Fatal("refresh token was not revoked after successful role change")
	}
}

func connectAuthWorkflowTestDB(t *testing.T) *database.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect test database: %v", err)
	}
	if err := db.RunMigrations(ctx); err != nil {
		db.Close()
		t.Fatalf("run test database migrations: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func createAuthWorkflowFixture(t *testing.T, ctx context.Context, db *database.DB) (uuid.UUID, uuid.UUID, uuid.UUID, uuid.UUID) {
	t.Helper()
	firmID, businessID, branchID, userID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', 'Auth Workflow Firm', $2, 'active')
	`, firmID, "auth-workflow-"+firmID.String()); err != nil {
		t.Fatalf("create firm fixture: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, parent_id, status)
		VALUES ($1, 'business', 'Auth Workflow Business', $2, 'active')
	`, businessID, firmID); err != nil {
		t.Fatalf("create business fixture: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, parent_id, status)
		VALUES ($1, 'branch', 'Auth Workflow Branch', $2, 'active')
	`, branchID, businessID); err != nil {
		t.Fatalf("create branch fixture: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, 'test-hash', $4, 'active')
	`, userID, branchID, "auth-workflow-"+userID.String()+"@example.test", models.RoleBranchAdmin); err != nil {
		t.Fatalf("create user fixture: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM refresh_tokens WHERE user_id = $1", userID)
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM audit_logs WHERE tenant_id = ANY($1::uuid[])", []uuid.UUID{firmID, businessID, branchID})
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM users WHERE id = $1", userID)
		_, _ = db.Pool.Exec(cleanupCtx, "DELETE FROM tenants WHERE id = ANY($1::uuid[])", []uuid.UUID{branchID, businessID, firmID})
	})
	return firmID, businessID, branchID, userID
}
