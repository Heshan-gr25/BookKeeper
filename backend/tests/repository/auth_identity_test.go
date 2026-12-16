package repository_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
)

func TestVerifyAccessIdentityChecksCurrentUserAndTenantHierarchy(t *testing.T) {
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
	t.Cleanup(db.Close)
	if err := db.RunMigrations(ctx); err != nil {
		t.Fatalf("run test database migrations: %v", err)
	}

	firmID, businessID, branchID, userID := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	t.Cleanup(func() {
		queries := []struct {
			query string
			id    uuid.UUID
		}{
			{"DELETE FROM users WHERE id = $1", userID},
			{"DELETE FROM tenants WHERE id = $1", branchID},
			{"DELETE FROM tenants WHERE id = $1", businessID},
			{"DELETE FROM tenants WHERE id = $1", firmID},
		}
		for _, cleanup := range queries {
			if _, err := db.Pool.Exec(ctx, cleanup.query, cleanup.id); err != nil {
				t.Errorf("clean up identity fixture: %v", err)
			}
		}
	})

	_, err = db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, status) VALUES ($1, 'firm', 'Identity Test Firm', 'active')
	`, firmID)
	if err != nil {
		t.Fatalf("create firm fixture: %v", err)
	}
	_, err = db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, parent_id, status) VALUES ($1, 'business', 'Identity Test Business', $2, 'active')
	`, businessID, firmID)
	if err != nil {
		t.Fatalf("create business fixture: %v", err)
	}
	_, err = db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, parent_id, status) VALUES ($1, 'branch', 'Identity Test Branch', $2, 'active')
	`, branchID, businessID)
	if err != nil {
		t.Fatalf("create branch fixture: %v", err)
	}
	_, err = db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status, must_change_password)
		VALUES ($1, $2, $3, 'test-hash', $4, 'active', TRUE)
	`, userID, branchID, "identity-"+userID.String()+"@example.test", models.RoleBranchAdmin)
	if err != nil {
		t.Fatalf("create user fixture: %v", err)
	}

	repo := repository.NewAuthRepository(db)
	identity, err := repo.VerifyAccessIdentity(ctx, userID, branchID, models.RoleBranchAdmin)
	if err != nil {
		t.Fatalf("verify active identity: %v", err)
	}
	if identity.Role != models.RoleBranchAdmin || !identity.MustChangePassword {
		t.Fatalf("identity = %#v, want branch_admin with password change required", identity)
	}

	if _, err := repo.VerifyAccessIdentity(ctx, userID, branchID, models.RoleAccountant); err != models.ErrStaleAccessIdentity {
		t.Fatalf("verify stale role error = %v, want %v", err, models.ErrStaleAccessIdentity)
	}

	if _, err := db.Pool.Exec(ctx, "UPDATE tenants SET status = 'suspended' WHERE id = $1", businessID); err != nil {
		t.Fatalf("suspend ancestor tenant: %v", err)
	}
	if _, err := repo.VerifyAccessIdentity(ctx, userID, branchID, models.RoleBranchAdmin); err != models.ErrStaleAccessIdentity {
		t.Fatalf("verify suspended ancestor error = %v, want %v", err, models.ErrStaleAccessIdentity)
	}
}
