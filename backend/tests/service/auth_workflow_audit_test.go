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
