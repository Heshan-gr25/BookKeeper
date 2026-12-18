package repository

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

var (
	ErrNotFound = errors.New("record not found")
	ErrConflict = errors.New("record already exists")
)

// AuthRepository handles PostgreSQL persistence for tenants, users, refresh tokens, and password resets.
type AuthRepository struct {
	db *database.DB
}

func NewAuthRepository(db *database.DB) *AuthRepository {
	return &AuthRepository{db: db}
}

// mapPGError translates PostgreSQL unique-constraint violations (SQLSTATE 23505)
// into domain-level ErrConflict so HTTP handlers return 409 Conflict instead of 500.
func mapPGError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return ErrConflict
	}
	return err
}

// RegisterFirmAndAdmin atomically inserts a new firm tenant and its initial firm_admin user.
func (r *AuthRepository) RegisterFirmAndAdmin(
	ctx context.Context,
	firmName, domain, email, passwordHash string,
) (*models.Tenant, *models.User, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	tenant := &models.Tenant{}
	var metaBytes []byte
	err = tx.QueryRow(ctx, `
		INSERT INTO tenants (type, name, domain, status)
		VALUES ('firm', $1, $2, 'active')
		RETURNING id, type, name, parent_id, domain, status, metadata, created_at, updated_at
	`, firmName, domain).Scan(
		&tenant.ID, &tenant.Type, &tenant.Name, &tenant.ParentID,
		&tenant.Domain, &tenant.Status, &metaBytes, &tenant.CreatedAt, &tenant.UpdatedAt,
	)
	if err != nil {
		return nil, nil, mapPGError(fmt.Errorf("insert tenant: %w", err))
	}
	_ = json.Unmarshal(metaBytes, &tenant.Metadata)

	user := &models.User{}
	err = tx.QueryRow(ctx, `
		INSERT INTO users (tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, $4, 'active')
		RETURNING id, tenant_id, email, password_hash, role, status, failed_login_attempts, locked_until, created_at, last_login_at
	`, tenant.ID, email, passwordHash, models.RoleFirmAdmin).Scan(
		&user.ID, &user.TenantID, &user.Email, &user.PasswordHash,
		&user.Role, &user.Status, &user.FailedLoginAttempts, &user.LockedUntil,
		&user.CreatedAt, &user.LastLoginAt,
	)
	if err != nil {
		return nil, nil, mapPGError(fmt.Errorf("insert admin user: %w", err))
	}
	if err := saveAssignment(ctx, tx, user.ID, tenant.ID, user.Role); err != nil {
		return nil, nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, nil, err
	}
	user.Permissions = models.PermissionsForRole(user.Role)
	return tenant, user, nil
}

// FindTenantByDomain looks up a Firm tenant by its unique login subdomain/slug.
func (r *AuthRepository) FindTenantByDomain(ctx context.Context, domain string) (*models.Tenant, error) {
	tenant := &models.Tenant{}
	var metaBytes []byte
	err := r.db.QueryRow(ctx, `
		SELECT id, type, name, parent_id, domain, status, metadata, created_at, updated_at
		FROM tenants
		WHERE domain = $1
	`, domain).Scan(
		&tenant.ID, &tenant.Type, &tenant.Name, &tenant.ParentID,
		&tenant.Domain, &tenant.Status, &metaBytes, &tenant.CreatedAt, &tenant.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(metaBytes, &tenant.Metadata)
	return tenant, nil
}

// FindTenantByID fetches a single tenant node (firm, business, or branch) by UUID.
func (r *AuthRepository) FindTenantByID(ctx context.Context, id uuid.UUID) (*models.Tenant, error) {
	tenant := &models.Tenant{}
	var metaBytes []byte
	err := r.db.QueryRow(ctx, `
		SELECT id, type, name, parent_id, domain, status, metadata, created_at, updated_at
		FROM tenants
		WHERE id = $1
	`, id).Scan(
		&tenant.ID, &tenant.Type, &tenant.Name, &tenant.ParentID,
		&tenant.Domain, &tenant.Status, &metaBytes, &tenant.CreatedAt, &tenant.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(metaBytes, &tenant.Metadata)
	return tenant, nil
}

// ListTenantsInHierarchy returns the root tenant and all descendant businesses/branches.
func (r *AuthRepository) ListTenantsInHierarchy(ctx context.Context, rootTenantID uuid.UUID) ([]*models.Tenant, error) {
	rows, err := r.db.Pool.Query(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id, type, name, parent_id, domain, status, metadata, created_at, updated_at
			FROM tenants
 WHERE id=$1 OR (type='firm' AND EXISTS(SELECT 1 FROM tenants root WHERE root.id=$1 AND root.type='owner'))
			UNION ALL
			SELECT t.id, t.type, t.name, t.parent_id, t.domain, t.status, t.metadata, t.created_at, t.updated_at
			FROM tenants t
			INNER JOIN tree p ON t.parent_id = p.id
		)
		SELECT id, type, name, parent_id, domain, status, metadata, created_at, updated_at
		FROM tree
		ORDER BY created_at ASC
	`, rootTenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []*models.Tenant
	for rows.Next() {
		t := &models.Tenant{}
		var metaBytes []byte
		if err := rows.Scan(
			&t.ID, &t.Type, &t.Name, &t.ParentID,
			&t.Domain, &t.Status, &metaBytes, &t.CreatedAt, &t.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(metaBytes, &t.Metadata)
		result = append(result, t)
	}
	return result, rows.Err()
}

// IsTenantDescendantOrSelf checks whether targetID is equal to or nested under ancestorID.
// The platform root tenant (type = 'owner') is treated as the ancestor of all existing tenants.
func (r *AuthRepository) IsTenantDescendantOrSelf(ctx context.Context, ancestorID, targetID uuid.UUID) (bool, error) {
	if ancestorID == targetID {
		return true, nil
	}
	var exists bool
	err := r.db.QueryRow(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id FROM tenants t INNER JOIN tree p ON t.parent_id = p.id
		)
		SELECT (
			EXISTS(SELECT 1 FROM tenants WHERE id = $1 AND type = 'owner')
			AND EXISTS(SELECT 1 FROM tenants WHERE id = $2)
		) OR EXISTS(SELECT 1 FROM tree WHERE id = $2)
	`, ancestorID, targetID).Scan(&exists)
	return exists, err
}

// FindUserByEmailInHierarchy locates a user by email within rootTenantID or any descendant business/branch.
func (r *AuthRepository) FindUserByEmailInHierarchy(ctx context.Context, rootTenantID uuid.UUID, email string) (*models.User, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)
	user := &models.User{}
	err := tx.QueryRow(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id FROM tenants t INNER JOIN tree p ON t.parent_id = p.id
		)
		SELECT u.id, u.tenant_id, u.email, u.password_hash, u.role, u.status, u.failed_login_attempts, u.locked_until, u.must_change_password, u.mfa_enabled, u.created_at, u.last_login_at
		FROM users u
		INNER JOIN tree ON tree.id = u.tenant_id
		WHERE lower(u.email) = lower($2) AND 1 = (SELECT count(*) FROM users candidate JOIN tree scope ON scope.id=candidate.tenant_id WHERE lower(candidate.email)=lower($2))
	`, rootTenantID, email).Scan(
		&user.ID, &user.TenantID, &user.Email, &user.PasswordHash,
		&user.Role, &user.Status, &user.FailedLoginAttempts, &user.LockedUntil,
		&user.MustChangePassword, &user.MFAEnabled, &user.CreatedAt, &user.LastLoginAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	user.Permissions = models.PermissionsForRole(user.Role)
	return user, nil
}

// FindUserByIDInHierarchy locates a user by ID within rootTenantID or any descendant business/branch.
func (r *AuthRepository) FindUserByIDInHierarchy(ctx context.Context, rootTenantID, userID uuid.UUID) (*models.User, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)
	user := &models.User{}
	err := tx.QueryRow(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id FROM tenants t INNER JOIN tree p ON t.parent_id = p.id
		)
		SELECT u.id, u.tenant_id, u.email, u.password_hash, u.role, u.status, u.failed_login_attempts, u.locked_until, u.must_change_password, u.mfa_enabled, u.created_at, u.last_login_at
		FROM users u
		WHERE u.id=$2 AND (u.tenant_id IN (SELECT id FROM tree) OR EXISTS(SELECT 1 FROM tenants WHERE id=$1 AND type='owner'))
	`, rootTenantID, userID).Scan(
		&user.ID, &user.TenantID, &user.Email, &user.PasswordHash,
		&user.Role, &user.Status, &user.FailedLoginAttempts, &user.LockedUntil,
		&user.MustChangePassword, &user.MFAEnabled, &user.CreatedAt, &user.LastLoginAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	user.Permissions = models.PermissionsForRole(user.Role)
	return user, nil
}

// FindUserByID fetches a user within tenantID using an RLS-scoped transaction.
func (r *AuthRepository) FindUserByID(ctx context.Context, tenantID, userID uuid.UUID) (*models.User, error) {
	user := &models.User{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT id, tenant_id, email, password_hash, role, status, failed_login_attempts, locked_until, must_change_password, mfa_enabled, created_at, last_login_at
			FROM users
			WHERE id = $1
		`, userID).Scan(
			&user.ID, &user.TenantID, &user.Email, &user.PasswordHash,
			&user.Role, &user.Status, &user.FailedLoginAttempts, &user.LockedUntil,
			&user.MustChangePassword, &user.MFAEnabled, &user.CreatedAt, &user.LastLoginAt,
		)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	user.Permissions = models.PermissionsForRole(user.Role)
	return user, nil
}

// RotateActiveSession revokes all existing refresh tokens for a user and sets a fresh active_session_id
// so only one device session remains valid at a time.
func (r *AuthRepository) RotateActiveSession(ctx context.Context, tenantID, userID uuid.UUID) (uuid.UUID, error) {
	sessionID := uuid.New()
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			UPDATE refresh_tokens
			SET revoked_at = NOW()
			WHERE user_id = $1 AND revoked_at IS NULL
		`, userID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			UPDATE users
			SET active_session_id = $2
			WHERE id = $1
		`, userID, sessionID)
		return err
	})
	if err != nil {
		return uuid.Nil, err
	}
	return sessionID, nil
}

// VerifyAccessIdentity returns current access state only while the user and every tenant ancestor are active.
func (r *AuthRepository) VerifyAccessIdentity(ctx context.Context, userID, tenantID uuid.UUID, claimedRole string) (models.AccessIdentity, error) {
	var identity models.AccessIdentity
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			WITH RECURSIVE tenant_ancestors AS (
				SELECT id, parent_id, status
				FROM tenants
				WHERE id = $2
				UNION ALL
				SELECT parent.id, parent.parent_id, parent.status
				FROM tenants parent
				INNER JOIN tenant_ancestors child ON child.parent_id = parent.id
			)
			SELECT u.role, u.must_change_password, COALESCE(u.active_session_id::text, '')
			FROM users u
			WHERE u.id = $1
				AND u.tenant_id = $2
				AND u.status = 'active'
				AND u.role = $3 AND EXISTS (SELECT 1 FROM tenants WHERE id=$2 AND type=$4)
				AND NOT EXISTS (
					SELECT 1 FROM tenant_ancestors WHERE status <> 'active'
				)
		`, userID, tenantID, claimedRole, models.RoleTenantType(claimedRole)).Scan(&identity.Role, &identity.MustChangePassword, &identity.ActiveSessionID); err != nil {
			return err
		}

		// Merge any branch-level role capability overrides into the role's default permissions.
		permSet := make(map[string]bool)
		for _, p := range models.PermissionsForRole(identity.Role) {
			permSet[p] = true
		}
		rows, err := tx.Query(ctx, `
			SELECT permission, granted
			FROM branch_role_capabilities
			WHERE tenant_id = $1 AND role = $2`, tenantID, identity.Role)
		if err == nil {
			defer rows.Close()
			for rows.Next() {
				var perm string
				var granted bool
				if scanErr := rows.Scan(&perm, &granted); scanErr == nil {
					if perm == models.PermAuditView && !models.HasPermission(identity.Role, perm) {
						continue
					}
					if granted {
						permSet[perm] = true
					} else {
						delete(permSet, perm)
					}
				}
			}
		}
		effective := make([]string, 0, len(permSet))
		for p := range permSet {
			effective = append(effective, p)
		}
		identity.Permissions = effective
		return nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return models.AccessIdentity{}, models.ErrStaleAccessIdentity
	}
	if err != nil {
		return models.AccessIdentity{}, err
	}
	return identity, nil
}

// ListUsers returns all users belonging to tenantID inside an RLS-scoped transaction.
func (r *AuthRepository) ListUsers(ctx context.Context, tenantID uuid.UUID) ([]*models.User, error) {
	var users []*models.User
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, tenant_id, email, password_hash, role, status, failed_login_attempts, locked_until, created_at, last_login_at
			FROM users
			ORDER BY created_at ASC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			u := &models.User{}
			if err := rows.Scan(
				&u.ID, &u.TenantID, &u.Email, &u.PasswordHash,
				&u.Role, &u.Status, &u.FailedLoginAttempts, &u.LockedUntil,
				&u.CreatedAt, &u.LastLoginAt,
			); err != nil {
				return err
			}
			u.Permissions = models.PermissionsForRole(u.Role)
			users = append(users, u)
		}
		return rows.Err()
	})
	return users, err
}

// UpdateUserStatus updates a user's active/inactive status and revokes refresh tokens on deactivation.
func (r *AuthRepository) UpdateUserStatus(ctx context.Context, tenantID, userID uuid.UUID, status string) (*models.User, error) {
	return r.updateUserStatus(ctx, tenantID, userID, status, nil)
}

// UpdateUserStatusWithAudit updates a user's status and writes its audit event atomically.
func (r *AuthRepository) UpdateUserStatusWithAudit(ctx context.Context, tenantID, userID uuid.UUID, status string, audit *models.AuditLog) (*models.User, error) {
	if audit == nil {
		return nil, errors.New("audit entry is required")
	}
	return r.updateUserStatus(ctx, tenantID, userID, status, audit)
}

func (r *AuthRepository) updateUserStatus(ctx context.Context, tenantID, userID uuid.UUID, status string, audit *models.AuditLog) (*models.User, error) {
	user := &models.User{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			UPDATE users
			SET status = $2
 WHERE id = $1 AND status <> 'pending'
			RETURNING id, tenant_id, email, password_hash, role, status, failed_login_attempts, locked_until, created_at, last_login_at
		`, userID, status).Scan(
			&user.ID, &user.TenantID, &user.Email, &user.PasswordHash,
			&user.Role, &user.Status, &user.FailedLoginAttempts, &user.LockedUntil,
			&user.CreatedAt, &user.LastLoginAt,
		); err != nil {
			return err
		}
		if status == "inactive" {
			_, err := tx.Exec(ctx, `
				UPDATE refresh_tokens SET revoked_at = NOW()
				WHERE user_id = $1 AND revoked_at IS NULL
			`, userID)
			if err != nil {
				return err
			}
		}
		if audit == nil {
			return nil
		}
		audit.TenantID = tenantID
		audit.ResourceID = user.ID.String()
		return appendAuditTx(ctx, tx, audit)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	user.Permissions = models.PermissionsForRole(user.Role)
	return user, nil
}

// RecordFailedLogin increments the failed login counter and locks the account once maxAttempts is reached.
func (r *AuthRepository) RecordFailedLogin(ctx context.Context, tenantID, userID uuid.UUID, maxAttempts int, lockDuration time.Duration) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			UPDATE users
			SET failed_login_attempts = failed_login_attempts + 1,
				locked_until = CASE
					WHEN failed_login_attempts + 1 >= $2 THEN NOW() + ($3 * INTERVAL '1 second')
					ELSE locked_until
				END
			WHERE id = $1
		`, userID, maxAttempts, int(lockDuration.Seconds()))
		return err
	})
}

// ResetLoginFailuresAndTouchLastLogin clears lockout counters and stamps last_login_at after a valid login.
func (r *AuthRepository) ResetLoginFailuresAndTouchLastLogin(ctx context.Context, tenantID, userID uuid.UUID) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			UPDATE users
			SET failed_login_attempts = 0, locked_until = NULL, last_login_at = NOW()
			WHERE id = $1
		`, userID)
		return err
	})
}

// UpdatePasswordHashAndRevokeTokens replaces a user's bcrypt hash and invalidates all active refresh and password-reset tokens.
func (r *AuthRepository) UpdatePasswordHashAndRevokeTokens(ctx context.Context, tenantID, userID uuid.UUID, newHash string) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			UPDATE users
			SET password_hash = $2, failed_login_attempts = 0, locked_until = NULL, must_change_password = FALSE
			WHERE id = $1
		`, userID, newHash); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			UPDATE refresh_tokens SET revoked_at = NOW()
			WHERE user_id = $1 AND revoked_at IS NULL
		`, userID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			UPDATE password_reset_tokens SET used_at = NOW()
			WHERE user_id = $1 AND used_at IS NULL
		`, userID)
		return err
	})
}

// SaveRefreshToken stores a SHA-256 hashed refresh token with its expiration timestamp.
func (r *AuthRepository) SaveRefreshToken(ctx context.Context, tenantID, userID uuid.UUID, tokenHash string, expiresAt time.Time) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4)
		`, userID, tenantID, tokenHash, expiresAt)
		return err
	})
}

// ConsumeRefreshToken atomically revokes a valid, unexpired refresh token (one-time use rotation).
// The lookup runs in an identity transaction because the token is resolved before any tenant is
// known and refresh_tokens enforces FORCE ROW LEVEL SECURITY.
func (r *AuthRepository) ConsumeRefreshToken(ctx context.Context, tokenHash string) (*models.RefreshToken, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)
	// Atomic UPDATE ... RETURNING prevents race conditions where two concurrent requests
	// try to reuse the same one-time refresh token simultaneously.
	rt := &models.RefreshToken{}
	err := tx.QueryRow(ctx, `
		UPDATE refresh_tokens
		SET revoked_at = NOW()
		WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()
		RETURNING id, user_id, tenant_id, token_hash, expires_at, revoked_at, created_at
	`, tokenHash).Scan(
		&rt.ID, &rt.UserID, &rt.TenantID, &rt.TokenHash,
		&rt.ExpiresAt, &rt.RevokedAt, &rt.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return rt, nil
}

// RevokeRefreshToken revokes a refresh token and records the logout in the same tenant transaction.
func (r *AuthRepository) RevokeRefreshToken(ctx context.Context, tokenHash string) error {
	var tenantID, userID uuid.UUID
	// Resolve the token owner first (identity scope, since refresh_tokens enforces RLS and the
	// tenant is not yet known), then revoke and audit inside the owning tenant's transaction.
	lookup, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return beginErr
	}
	err := lookup.QueryRow(ctx, `
		SELECT tenant_id, user_id
		FROM refresh_tokens
		WHERE token_hash = $1 AND revoked_at IS NULL
	`, tokenHash).Scan(&tenantID, &userID)
	_ = lookup.Rollback(ctx)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}

	audit := &models.AuditLog{
		TenantID:     tenantID,
		EventType:    "AUTH.LOGOUT",
		ActorID:      &userID,
		ResourceType: "users",
		ResourceID:   userID.String(),
		Action:       "LOGOUT",
		Status:       "success",
	}
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE refresh_tokens SET revoked_at = NOW()
			WHERE token_hash = $1 AND tenant_id = $2 AND user_id = $3 AND revoked_at IS NULL
		`, tokenHash, tenantID, userID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return nil
		}
		return appendAuditTx(ctx, tx, audit)
	})
}

// SavePasswordResetToken stores a SHA-256 hashed one-time password reset token.
func (r *AuthRepository) SavePasswordResetToken(ctx context.Context, tenantID, userID uuid.UUID, tokenHash string, expiresAt time.Time) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO password_reset_tokens (user_id, tenant_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4)
		`, userID, tenantID, tokenHash, expiresAt)
		return err
	})
}

// ResetPasswordWithToken consumes a one-time reset token and replaces the owner's password hash in a
// single identity-scoped transaction. Consuming and updating atomically means a failure can neither
// burn the token without changing the password nor change the password while leaving the token reusable.
// Identity scope is required because the token is resolved before any tenant is known and
// password_reset_tokens enforces FORCE ROW LEVEL SECURITY.
func (r *AuthRepository) ResetPasswordWithToken(ctx context.Context, tokenHash, newHash string) (*models.PasswordResetToken, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)

	prt := &models.PasswordResetToken{}
	err := tx.QueryRow(ctx, `
		UPDATE password_reset_tokens
		SET used_at = NOW()
		WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
		RETURNING id, user_id, tenant_id, token_hash, expires_at, used_at, created_at
	`, tokenHash).Scan(
		&prt.ID, &prt.UserID, &prt.TenantID, &prt.TokenHash,
		&prt.ExpiresAt, &prt.UsedAt, &prt.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}

	if _, err := tx.Exec(ctx, `
		UPDATE users
		SET password_hash = $2, failed_login_attempts = 0, locked_until = NULL, must_change_password = FALSE
		WHERE id = $1 AND tenant_id = $3
	`, prt.UserID, newHash, prt.TenantID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE refresh_tokens SET revoked_at = NOW()
		WHERE user_id = $1 AND revoked_at IS NULL
	`, prt.UserID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `
		UPDATE password_reset_tokens SET used_at = NOW()
		WHERE user_id = $1 AND used_at IS NULL
	`, prt.UserID); err != nil {
		return nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return prt, nil
}

func (r *AuthRepository) Atomic(ctx context.Context, fn func(context.Context) error) error {
	return r.db.Atomic(ctx, fn)
}

// SetFirmQuotaLimits updates the negotiated max_businesses, max_branches, and max_users limits on a firm tenant.
func (r *AuthRepository) SetFirmQuotaLimits(ctx context.Context, firmID uuid.UUID, maxBusinesses, maxBranches, maxUsers *int) error {
	_, err := r.db.Pool.Exec(ctx, `
		UPDATE tenants
		SET max_businesses = $2, max_branches = $3, max_users = $4, updated_at = NOW()
		WHERE id = $1 AND type = 'firm'`,
		firmID, maxBusinesses, maxBranches, maxUsers,
	)
	return mapPGError(err)
}

// CreateChildTenant inserts a new business or branch under parentID, enforcing any firm-level quota limits.
func (r *AuthRepository) CreateChildTenant(ctx context.Context, parentID uuid.UUID, tenantType, name string) (*models.Tenant, error) {
	// Resolve root firm and check quota limits if configured.
	var firmID uuid.UUID
	var maxBiz, maxBr *int
	if err := r.db.Pool.QueryRow(ctx, `
		WITH RECURSIVE chain AS (
			SELECT id, type, parent_id, max_businesses, max_branches FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.type, t.parent_id, t.max_businesses, t.max_branches FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
		)
		SELECT id, max_businesses, max_branches FROM chain WHERE type = 'firm' LIMIT 1`,
		parentID,
	).Scan(&firmID, &maxBiz, &maxBr); err == nil {
		if tenantType == models.TenantTypeBusiness && maxBiz != nil && *maxBiz > 0 {
			var cur int
			_ = r.db.Pool.QueryRow(ctx, `SELECT COUNT(*) FROM tenants WHERE parent_id = $1 AND type = 'business'`, firmID).Scan(&cur)
			if cur >= *maxBiz {
				return nil, fmt.Errorf("business limit reached (%d/%d); contact BookKeeper support to upgrade your plan", cur, *maxBiz)
			}
		}
		if tenantType == models.TenantTypeBranch && maxBr != nil && *maxBr > 0 {
			var cur int
			_ = r.db.Pool.QueryRow(ctx, `
				SELECT COUNT(*) FROM tenants b
				JOIN tenants biz ON biz.id = b.parent_id
				WHERE biz.parent_id = $1 AND b.type = 'branch'`, firmID).Scan(&cur)
			if cur >= *maxBr {
				return nil, fmt.Errorf("branch limit reached (%d/%d); contact BookKeeper support to upgrade your plan", cur, *maxBr)
			}
		}
	}

	tenant := &models.Tenant{}
	var metaBytes []byte
	// The branch trigger creates its books under the new tenant RLS scope.
	id := uuid.New()
	err := r.db.WithTenantTx(ctx, id, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
		INSERT INTO tenants (id, type, name, parent_id, status)
		VALUES ($4,$1, $2, $3, 'active')
		RETURNING id, type, name, parent_id, domain, status, metadata, created_at, updated_at
	`, tenantType, name, parentID, id).Scan(
			&tenant.ID, &tenant.Type, &tenant.Name, &tenant.ParentID,
			&tenant.Domain, &tenant.Status, &metaBytes, &tenant.CreatedAt, &tenant.UpdatedAt,
		)
	})
	if err != nil {
		return nil, mapPGError(err)
	}
	_ = json.Unmarshal(metaBytes, &tenant.Metadata)
	return tenant, nil
}

func invitationDigest(hashes []string) any {
	if len(hashes) == 0 || hashes[0] == "" {
		return nil
	}
	return hashes[0]
}

const validInvitationScope = `EXISTS (
 SELECT 1 FROM tenants t
 LEFT JOIN tenants p ON p.id=t.parent_id AND p.status='active'
 LEFT JOIN tenants g ON g.id=p.parent_id AND g.status='active'
 WHERE t.id=users.tenant_id AND t.status='active' AND (
 (users.role='firm_admin' AND t.type='firm') OR
 (users.role='business_owner' AND t.type='business' AND p.type='firm') OR
 (users.role IN ('branch_admin','accountant','cashier','salesperson','viewer') AND t.type='branch' AND p.type='business' AND g.type='firm')
 ))`

// CreateUser inserts a new staff user with a bcrypt password hash inside tenantID, enforcing the firm's max_users quota.
func (r *AuthRepository) CreateUser(ctx context.Context, tenantID uuid.UUID, email, passwordHash, role string, invite ...string) (*models.User, error) {
	var firmID uuid.UUID
	var maxUsers *int
	if err := r.db.Pool.QueryRow(ctx, `
		WITH RECURSIVE chain AS (
			SELECT id, type, parent_id, max_users FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.type, t.parent_id, t.max_users FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
		)
		SELECT id, max_users FROM chain WHERE type = 'firm' LIMIT 1`,
		tenantID,
	).Scan(&firmID, &maxUsers); err == nil && maxUsers != nil && *maxUsers > 0 {
		var cur int
		_ = r.db.Pool.QueryRow(ctx, `
			WITH RECURSIVE tree AS (
				SELECT id FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id FROM tenants t INNER JOIN tree tr ON t.parent_id = tr.id
			)
			SELECT COUNT(*) FROM users u WHERE u.tenant_id IN (SELECT id FROM tree)`,
			firmID,
		).Scan(&cur)
		if cur >= *maxUsers {
			return nil, fmt.Errorf("user limit reached (%d/%d); contact BookKeeper support to upgrade your plan", cur, *maxUsers)
		}
	}

	user := &models.User{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			INSERT INTO users (tenant_id, email, password_hash, role, status, must_change_password, invitation_hash, invitation_expires_at)
 VALUES ($1,$2,$3,$4, CASE WHEN $5::text IS NULL THEN 'active' ELSE 'pending' END, TRUE,$5,CASE WHEN $5 IS NOT NULL THEN now()+interval '24 hours' END)
			RETURNING id, tenant_id, email, password_hash, role, status, failed_login_attempts, locked_until, must_change_password, mfa_enabled, created_at, last_login_at
		`, tenantID, email, passwordHash, role, invitationDigest(invite)).Scan(
			&user.ID, &user.TenantID, &user.Email, &user.PasswordHash,
			&user.Role, &user.Status, &user.FailedLoginAttempts, &user.LockedUntil,
			&user.MustChangePassword, &user.MFAEnabled, &user.CreatedAt, &user.LastLoginAt,
		); err != nil {
			return err
		}
		return saveAssignment(ctx, tx, user.ID, tenantID, role)
	})
	if err != nil {
		return nil, mapPGError(err)
	}
	user.Permissions = models.PermissionsForRole(user.Role)
	return user, nil
}

// UpdateUserRole changes a user's RBAC role and revokes active refresh tokens so new permissions take effect immediately.
func (r *AuthRepository) UpdateUserRole(ctx context.Context, tenantID, userID uuid.UUID, newRole string) (*models.User, error) {
	return r.updateUserRole(ctx, tenantID, userID, newRole, nil)
}

// UpdateUserRoleWithAudit changes a user's role, revokes refresh tokens, and audits atomically.
func (r *AuthRepository) UpdateUserRoleWithAudit(ctx context.Context, tenantID, userID uuid.UUID, newRole string, audit *models.AuditLog) (*models.User, error) {
	if audit == nil {
		return nil, errors.New("audit entry is required")
	}
	return r.updateUserRole(ctx, tenantID, userID, newRole, audit)
}

func (r *AuthRepository) updateUserRole(ctx context.Context, tenantID, userID uuid.UUID, newRole string, audit *models.AuditLog) (*models.User, error) {
	user := &models.User{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			UPDATE users
			SET role = $2
			WHERE id = $1 AND tenant_id=$3
			RETURNING id, tenant_id, email, password_hash, role, status, failed_login_attempts, locked_until, created_at, last_login_at
		`, userID, newRole, tenantID).Scan(
			&user.ID, &user.TenantID, &user.Email, &user.PasswordHash,
			&user.Role, &user.Status, &user.FailedLoginAttempts, &user.LockedUntil,
			&user.CreatedAt, &user.LastLoginAt,
		); err != nil {
			return err
		}
		if err := saveAssignment(ctx, tx, userID, tenantID, newRole); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `
			UPDATE refresh_tokens SET revoked_at = NOW()
			WHERE user_id = $1 AND revoked_at IS NULL
		`, userID)
		if err != nil {
			return err
		}
		if audit == nil {
			return nil
		}
		audit.TenantID = tenantID
		audit.ResourceID = user.ID.String()
		return appendAuditTx(ctx, tx, audit)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	user.Permissions = models.PermissionsForRole(user.Role)
	return user, nil
}

// UpdateTenant updates a tenant's display name and/or JSONB metadata (e.g., VAT rate, branch settings).
func (r *AuthRepository) UpdateTenant(ctx context.Context, tenantID uuid.UUID, name string, metadata map[string]any) (*models.Tenant, error) {
	var metaBytes []byte
	if metadata != nil {
		metaBytes, _ = json.Marshal(metadata)
	}
	tenant := &models.Tenant{}
	var outMeta []byte
	err := r.db.QueryRow(ctx, `
		UPDATE tenants
		SET name = CASE WHEN $2 <> '' THEN $2 ELSE name END,
		    metadata = CASE WHEN $3::jsonb IS NOT NULL THEN metadata || $3::jsonb ELSE metadata END,
		    updated_at = NOW()
		WHERE id = $1
		RETURNING id, type, name, parent_id, domain, status, metadata, created_at, updated_at
	`, tenantID, name, metaBytes).Scan(
		&tenant.ID, &tenant.Type, &tenant.Name, &tenant.ParentID,
		&tenant.Domain, &tenant.Status, &outMeta, &tenant.CreatedAt, &tenant.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(outMeta, &tenant.Metadata)
	return tenant, nil
}

// UpdateTenantStatus updates a tenant's status (active, inactive, suspended).
func (r *AuthRepository) UpdateTenantStatus(ctx context.Context, tenantID uuid.UUID, status string) (*models.Tenant, error) {
	tenant := &models.Tenant{}
	var outMeta []byte
	err := r.db.QueryRow(ctx, `
		UPDATE tenants
		SET status = $2, updated_at = NOW()
		WHERE id = $1
		RETURNING id, type, name, parent_id, domain, status, metadata, created_at, updated_at
	`, tenantID, status).Scan(
		&tenant.ID, &tenant.Type, &tenant.Name, &tenant.ParentID,
		&tenant.Domain, &tenant.Status, &outMeta, &tenant.CreatedAt, &tenant.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(outMeta, &tenant.Metadata)
	return tenant, nil
}

// ListAllTenants returns all tenants across the platform (owner, firms, businesses, branches) for Product Owner.
func (r *AuthRepository) ListAllTenants(ctx context.Context) ([]*models.Tenant, error) {
	rows, err := r.db.Pool.Query(ctx, `
		SELECT id, type, name, parent_id, domain, status, metadata, created_at, updated_at
		FROM tenants
		ORDER BY created_at ASC
		LIMIT 1000
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tenants []*models.Tenant
	for rows.Next() {
		t := &models.Tenant{}
		var metaBytes []byte
		if err := rows.Scan(
			&t.ID, &t.Type, &t.Name, &t.ParentID,
			&t.Domain, &t.Status, &metaBytes, &t.CreatedAt, &t.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(metaBytes, &t.Metadata)
		tenants = append(tenants, t)
	}
	return tenants, rows.Err()
}

// FindUserByIDPlatform looks up any user across all tenants (used by Product Owner).
func (r *AuthRepository) FindUserByIDPlatform(ctx context.Context, userID uuid.UUID) (*models.User, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)
	u := &models.User{}
	err := tx.QueryRow(ctx, `
		SELECT id, tenant_id, email, password_hash, role, status,
		       failed_login_attempts, locked_until, must_change_password, created_at, last_login_at
		FROM users
		WHERE id = $1
	`, userID).Scan(
		&u.ID, &u.TenantID, &u.Email, &u.PasswordHash, &u.Role, &u.Status,
		&u.FailedLoginAttempts, &u.LockedUntil, &u.MustChangePassword, &u.CreatedAt, &u.LastLoginAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	u.Permissions = models.PermissionsForRole(u.Role)
	return u, nil
}

// ListAllFirms returns all Firm-level tenants across the platform (Product Owner backoffice).
func (r *AuthRepository) ListAllFirms(ctx context.Context) ([]*models.Tenant, error) {
	rows, err := r.db.Pool.Query(ctx, `
		SELECT id, type, name, parent_id, domain, status, metadata, created_at, updated_at
		FROM tenants
		WHERE type = 'firm'
		ORDER BY created_at DESC
		LIMIT 200
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var firms []*models.Tenant
	for rows.Next() {
		t := &models.Tenant{}
		var metaBytes []byte
		if err := rows.Scan(
			&t.ID, &t.Type, &t.Name, &t.ParentID,
			&t.Domain, &t.Status, &metaBytes, &t.CreatedAt, &t.UpdatedAt,
		); err != nil {
			return nil, err
		}
		_ = json.Unmarshal(metaBytes, &t.Metadata)
		firms = append(firms, t)
	}
	return firms, rows.Err()
}

// ListAllPlatformUsers returns users across all tenants joined with firm info for Product Owner monitoring.
func (r *AuthRepository) ListAllPlatformUsers(ctx context.Context) ([]*models.User, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `
		SELECT u.id, u.tenant_id, COALESCE(t.name, ''), COALESCE(t.domain, ''),
		       u.email, u.password_hash, u.role, u.status, CASE WHEN u.status <> 'pending' THEN '' WHEN u.invitation_hash IS NULL OR u.invitation_expires_at IS NULL THEN 'replacement_required' WHEN u.invitation_expires_at <= now() THEN 'expired' ELSE 'valid' END,
 u.failed_login_attempts, u.locked_until, u.must_change_password, u.created_at, u.last_login_at
		FROM users u
		LEFT JOIN tenants t ON t.id = u.tenant_id
		ORDER BY u.created_at DESC
		LIMIT 500
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []*models.User
	for rows.Next() {
		u := &models.User{}
		if err := rows.Scan(
			&u.ID, &u.TenantID, &u.TenantName, &u.TenantDomain,
			&u.Email, &u.PasswordHash, &u.Role, &u.Status, &u.InvitationState,
			&u.FailedLoginAttempts, &u.LockedUntil,
			&u.MustChangePassword, &u.CreatedAt, &u.LastLoginAt,
		); err != nil {
			return nil, err
		}
		u.Permissions = models.PermissionsForRole(u.Role)
		users = append(users, u)
	}
	return users, rows.Err()
}

// AdminResetPassword updates a user's password hash, clears lockouts, and revokes active refresh tokens.
func (r *AuthRepository) AdminResetPassword(ctx context.Context, userID uuid.UUID, passwordHash string) error {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return beginErr
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `
		UPDATE users
		SET password_hash = $1,
		    failed_login_attempts = 0,
		    locked_until = NULL,
		    must_change_password = TRUE,
		    status = CASE WHEN status = 'locked' THEN 'active' ELSE status END
		WHERE id = $2
	`, passwordHash, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	_, err = tx.Exec(ctx, `
		UPDATE refresh_tokens
		SET revoked_at = NOW()
		WHERE user_id = $1 AND revoked_at IS NULL
	`, userID)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ListDescendantUsers returns all users in rootTenantID and its recursive child tenants.
func (r *AuthRepository) ListDescendantUsers(ctx context.Context, rootTenantID uuid.UUID) ([]*models.User, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `
		WITH RECURSIVE tree AS (
			SELECT id, name, domain FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.name, t.domain FROM tenants t
			INNER JOIN tree tr ON t.parent_id = tr.id
		)
		SELECT u.id, u.tenant_id, COALESCE(tr.name, ''), COALESCE(tr.domain, ''),
		       u.email, u.password_hash, u.role, u.status, CASE WHEN u.status <> 'pending' THEN '' WHEN u.invitation_hash IS NULL OR u.invitation_expires_at IS NULL THEN 'replacement_required' WHEN u.invitation_expires_at <= now() THEN 'expired' ELSE 'valid' END,
 u.failed_login_attempts, u.locked_until, u.must_change_password, u.created_at, u.last_login_at
		FROM users u
		INNER JOIN tree tr ON tr.id = u.tenant_id
		ORDER BY u.created_at DESC
		LIMIT 500
	`, rootTenantID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []*models.User
	for rows.Next() {
		u := &models.User{}
		if err := rows.Scan(
			&u.ID, &u.TenantID, &u.TenantName, &u.TenantDomain,
			&u.Email, &u.PasswordHash, &u.Role, &u.Status, &u.InvitationState,
			&u.FailedLoginAttempts, &u.LockedUntil,
			&u.MustChangePassword, &u.CreatedAt, &u.LastLoginAt,
		); err != nil {
			return nil, err
		}
		u.Permissions = models.PermissionsForRole(u.Role)
		users = append(users, u)
	}
	return users, rows.Err()
}

// CheckAssignmentWrite runs inside the service's atomic change. Serialize
// competing invitations/moves for a login and recheck the original role.
func (r *AuthRepository) CheckAssignmentWrite(ctx context.Context, userID, original uuid.UUID, role string, destination uuid.UUID, email string) error {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if userID != uuid.Nil {
		err = tx.QueryRow(ctx, "SELECT email FROM users WHERE id=$1 AND tenant_id=$2 AND role=$3 FOR UPDATE", userID, original, role).Scan(&email)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConflict
		}
		if err != nil {
			return err
		}
	}
	if destination != uuid.Nil {
		if _, err = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended(lower($1), 0))", email); err != nil {
			return err
		}
		var duplicate bool
		err = tx.QueryRow(ctx, `WITH RECURSIVE ancestors AS (
 SELECT id,parent_id,type FROM tenants WHERE id=$1
 UNION ALL SELECT t.id,t.parent_id,t.type FROM tenants t JOIN ancestors a ON a.parent_id=t.id WHERE a.type<>'firm'
 ), family AS (
 SELECT id FROM ancestors WHERE type='firm'
 UNION ALL SELECT t.id FROM tenants t JOIN family f ON t.parent_id=f.id
 )
 SELECT EXISTS(SELECT 1 FROM users u JOIN family f ON u.tenant_id=f.id WHERE lower(u.email)=lower($2) AND u.id<>$3)`, destination, email, userID).Scan(&duplicate)
		if err != nil {
			return err
		}
		if duplicate {
			return ErrConflict
		}
	}
	if _, err = tx.Exec(ctx, "SET LOCAL app.identity_access = 'off'"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// GetUserScope returns a user's tenant_id and role for authorization checks.
func (r *AuthRepository) GetUserScope(ctx context.Context, userID uuid.UUID) (uuid.UUID, string, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return uuid.Nil, "", beginErr
	}
	defer tx.Rollback(ctx)
	var tenantID uuid.UUID
	var role string
	err := tx.QueryRow(ctx, `SELECT tenant_id, role FROM users WHERE id = $1`, userID).Scan(&tenantID, &role)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, "", ErrNotFound
	}
	return tenantID, role, err
}

// ReassignUserTenant moves a user to a different branch/business tenant.
func (r *AuthRepository) ReassignUserTenant(ctx context.Context, userID, currentTenantID, targetTenantID uuid.UUID, role string, previous ...string) error {
	oldRole := role
	if len(previous) > 0 {
		oldRole = previous[0]
	}
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return beginErr
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `UPDATE users SET tenant_id = $1,role=$5 WHERE id = $2 AND tenant_id=$3 AND role=$4`, targetTenantID, userID, currentTenantID, oldRole, role)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	if _, err := tx.Exec(ctx, `UPDATE refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, userID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL`, userID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM user_tenant_memberships WHERE user_id=$1 AND tenant_id=$2`, userID, currentTenantID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO user_tenant_memberships(user_id,tenant_id,role) VALUES($1,$2,$3) ON CONFLICT(user_id,tenant_id) DO UPDATE SET role=excluded.role`, userID, targetTenantID, role); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// ActiveSession represents a non-revoked refresh token session for a user.
type ActiveSession struct {
	ID        uuid.UUID `json:"id"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

// ListActiveSessions returns active non-revoked sessions for userID.
func (r *AuthRepository) ListActiveSessions(ctx context.Context, userID uuid.UUID) ([]ActiveSession, error) {
	rows, err := r.db.Pool.Query(ctx, `
		SELECT id, created_at, expires_at
		FROM refresh_tokens
		WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
		ORDER BY created_at DESC
		LIMIT 50
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var sessions []ActiveSession
	for rows.Next() {
		var s ActiveSession
		if err := rows.Scan(&s.ID, &s.CreatedAt, &s.ExpiresAt); err != nil {
			return nil, err
		}
		sessions = append(sessions, s)
	}
	return sessions, rows.Err()
}

// RevokeSession revokes a single refresh token session owned by userID.
func (r *AuthRepository) RevokeSession(ctx context.Context, userID, sessionID uuid.UUID) error {
	tag, err := r.db.Pool.Exec(ctx, `
		UPDATE refresh_tokens
		SET revoked_at = NOW()
		WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
	`, sessionID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// RevokeAllSessions revokes every active refresh token for userID.
func (r *AuthRepository) RevokeAllSessions(ctx context.Context, userID uuid.UUID) error {
	_, err := r.db.Pool.Exec(ctx, `
		UPDATE refresh_tokens
		SET revoked_at = NOW()
		WHERE user_id = $1 AND revoked_at IS NULL
	`, userID)
	return err
}

// SetMFASecret stores a TOTP secret and enabled flag on users.
func (r *AuthRepository) SetMFASecret(ctx context.Context, userID uuid.UUID, secret string, enabled bool) error {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return beginErr
	}
	defer tx.Rollback(ctx)
	_, err := tx.Exec(ctx, `
		UPDATE users SET mfa_secret = $1, mfa_enabled = $2 WHERE id = $3
	`, secret, enabled, userID)
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// GetMFAState returns the user's current mfa_enabled flag and mfa_secret.
func (r *AuthRepository) GetMFAState(ctx context.Context, userID uuid.UUID) (bool, string, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return false, "", beginErr
	}
	defer tx.Rollback(ctx)
	var enabled bool
	var secret string
	err := tx.QueryRow(ctx, `SELECT mfa_enabled, mfa_secret FROM users WHERE id = $1`, userID).Scan(&enabled, &secret)
	return enabled, secret, err
}

// UserMembership represents a branch/business tenant a user belongs to.
type UserMembership struct {
	TenantID   uuid.UUID `json:"tenant_id"`
	TenantName string    `json:"tenant_name"`
	TenantType string    `json:"tenant_type"`
	Role       string    `json:"role"`
}

// ListUserMemberships returns the current primary assignment for userID.
func (r *AuthRepository) ListUserMemberships(ctx context.Context, userID uuid.UUID) ([]UserMembership, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `
 SELECT m.tenant_id, t.name, t.type, m.role
 FROM users m
		INNER JOIN tenants t ON t.id = m.tenant_id
		WHERE m.id = $1 AND t.status = 'active' AND m.status='active'
		ORDER BY t.name ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []UserMembership
	for rows.Next() {
		var item UserMembership
		if err := rows.Scan(&item.TenantID, &item.TenantName, &item.TenantType, &item.Role); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// EnsureProductOwner idempotently creates the platform 'owner' tenant and initial product_owner account.
func (r *AuthRepository) EnsureProductOwner(ctx context.Context, domain, email, passwordHash string) error {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var ownerTenantID uuid.UUID
	err = tx.QueryRow(ctx, `SELECT id FROM tenants WHERE type = 'owner' LIMIT 1`).Scan(&ownerTenantID)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, `
			INSERT INTO tenants (type, name, domain, status)
			VALUES ('owner', 'Book-Keeper Platform', $1, 'active')
			RETURNING id
		`, domain).Scan(&ownerTenantID)
	}
	if err != nil {
		return fmt.Errorf("ensure owner tenant: %w", err)
	}

	_, err = tx.Exec(ctx, `
		INSERT INTO users (tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, $4, 'active')
		ON CONFLICT (tenant_id, email) DO NOTHING
	`, ownerTenantID, email, passwordHash, models.RoleProductOwner)
	if err != nil {
		return fmt.Errorf("ensure product owner user: %w", err)
	}

	return tx.Commit(ctx)
}

func (r *AuthRepository) IssueInvitation(ctx context.Context, tenant, id uuid.UUID, role, hash string) (string, error) {
	var email string
	err := r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
 UPDATE users SET status='pending', invitation_hash=$4, invitation_expires_at=now()+interval '24 hours'
 WHERE tenant_id=$1 AND id=$2 AND role=$3 AND last_login_at IS NULL AND must_change_password
 AND status IN ('active','pending') AND `+validInvitationScope+` RETURNING email`, tenant, id, role, hash).Scan(&email)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrConflict
	}
	return email, err
}

func (r *AuthRepository) AcceptInvitation(ctx context.Context, hash, password string) (*models.User, error) {
	tx, beginErr := r.db.BeginIdentityTx(ctx)
	if beginErr != nil {
		return nil, beginErr
	}
	defer tx.Rollback(ctx)
	u := &models.User{}
	err := tx.QueryRow(ctx, `
 UPDATE users SET password_hash=$2,status='active',must_change_password=false,failed_login_attempts=0,locked_until=NULL
 WHERE invitation_hash=$1 AND invitation_expires_at>now() AND status='pending' AND must_change_password
 AND last_login_at IS NULL AND `+validInvitationScope+` RETURNING id,tenant_id,email,role`, hash, password).Scan(&u.ID, &u.TenantID, &u.Email, &u.Role)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return u, tx.Commit(ctx)
}

func saveAssignment(ctx context.Context, tx pgx.Tx, userID, tenantID uuid.UUID, role string) error {
	_, err := tx.Exec(ctx, `INSERT INTO user_tenant_memberships(user_id,tenant_id,role) VALUES($1,$2,$3)
 ON CONFLICT(user_id,tenant_id) DO UPDATE SET role=excluded.role`, userID, tenantID, role)
	return err
}

// CancelPendingUserInvitation cancels a pending user invitation and clears its invitation token.
func (r *AuthRepository) CancelPendingUserInvitation(ctx context.Context, tenantID, userID uuid.UUID) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE users
			SET status = 'inactive',
			    invitation_hash = NULL,
			    invitation_expires_at = NULL
			WHERE id = $1 AND tenant_id = $2 AND status = 'pending'
		`, userID, tenantID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		_, err = tx.Exec(ctx, `
			UPDATE password_reset_tokens SET used_at = NOW()
			WHERE user_id = $1 AND used_at IS NULL
		`, userID)
		return err
	})
}
