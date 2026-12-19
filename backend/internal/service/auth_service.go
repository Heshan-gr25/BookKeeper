package service

import (
	"context"
	"errors"
	"log"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

const (
	maxFailedLoginAttempts = 5
	loginLockoutDuration   = 15 * time.Minute
	passwordResetTTL       = 30 * time.Minute
)

var (
	ErrInvalidInput       = errors.New("invalid input")
	ErrInvalidCredentials = errors.New("invalid credentials")
	ErrTenantInactive     = errors.New("tenant is inactive")
	ErrUserInactive       = errors.New("user is inactive")
	ErrAccountLocked      = errors.New("too many failed login attempts; please try again in 15 minutes")
	ErrMFARequired        = errors.New("two-factor authentication code required")
	ErrForbiddenRole      = errors.New("cannot assign a role equal to or higher than your own")
	ErrForbiddenTenant    = errors.New("target tenant is outside your hierarchy")
	ErrPasswordUnchanged  = errors.New("new password must be different from your current password")
	ErrDiscountExceedsCap = errors.New("discount exceeds the maximum allowed for this business")
)

type OnboardBusinessInput struct {
	Name     string   `json:"name"`
	Branches []string `json:"branches,omitempty"`
}

type RegisterInput struct {
	CompanyName   string                 `json:"company_name"`
	Domain        string                 `json:"domain"`
	Email         string                 `json:"email"`
	Password      string                 `json:"password"`
	MaxBusinesses *int                   `json:"max_businesses,omitempty"`
	MaxBranches   *int                   `json:"max_branches,omitempty"`
	MaxUsers      *int                   `json:"max_users,omitempty"`
	Businesses    []OnboardBusinessInput `json:"businesses,omitempty"`
}

type LoginInput struct {
	TenantDomain string `json:"tenant_domain"`
	Email        string `json:"email"`
	Password     string `json:"password"`
	TOTPCode     string `json:"totp_code,omitempty"`
}

type CreateUserInput struct {
	SendInvitation bool       `json:"send_invitation"`
	Email          string     `json:"email"`
	Password       string     `json:"password"`
	Role           string     `json:"role"`
	TargetTenantID *uuid.UUID `json:"tenant_id,omitempty"`
}

type AuthTokensResponse struct {
	AccessToken  string         `json:"access_token"`
	RefreshToken string         `json:"-"`
	TokenType    string         `json:"token_type"`
	ExpiresIn    int64          `json:"expires_in"`
	User         *models.User   `json:"user"`
	Tenant       *models.Tenant `json:"tenant"`
}

// SubscriptionWriteChecker verifies whether a destination tenant has an active write-allowed subscription.
type SubscriptionWriteChecker interface {
	IsWriteAllowed(ctx context.Context, tenantID uuid.UUID) (bool, error)
}

// AuthService coordinates authentication, token rotation, lockout, audit logging, and tenant/user management rules.
type AuthService struct {
	repo       *repository.AuthRepository
	jwtMgr     *utils.JWTManager
	audit      AuditLogger
	subChecker SubscriptionWriteChecker
	refreshTTL time.Duration
	appEnv     string
}

func (s *AuthService) SetSubscriptionChecker(checker SubscriptionWriteChecker) {
	s.subChecker = checker
}

func NewAuthService(repo *repository.AuthRepository, jwtMgr *utils.JWTManager, audit AuditLogger, refreshDays int, appEnv string) *AuthService {
	return &AuthService{
		repo:       repo,
		jwtMgr:     jwtMgr,
		audit:      audit,
		refreshTTL: time.Duration(refreshDays) * 24 * time.Hour,
		appEnv:     appEnv,
	}
}

// Register creates a new Firm tenant and initial firm_admin user, then issues a token pair.
func (s *AuthService) Register(ctx context.Context, in RegisterInput) (*AuthTokensResponse, error) {
	// Step 1: Normalize and validate firm name, unique domain slug, email, and password strength.
	in.CompanyName = strings.TrimSpace(in.CompanyName)
	in.Domain = strings.ToLower(strings.TrimSpace(in.Domain))
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))

	if in.CompanyName == "" || in.Domain == "" || !strings.Contains(in.Email, "@") {
		return nil, ErrInvalidInput
	}
	if err := utils.ValidatePasswordStrength(in.Password); err != nil {
		return nil, err
	}

	// Step 2: Hash password with bcrypt (cost 12); plaintext is never stored or logged.
	hash, err := utils.HashPassword(in.Password)
	if err != nil {
		return nil, err
	}

	// Step 3: Atomically create the Firm tenant and its initial firm_admin user in one SQL tx.
	tenant, user, err := s.repo.RegisterFirmAndAdmin(ctx, in.CompanyName, in.Domain, in.Email, hash)
	if err != nil {
		return nil, err
	}

	// Step 4: Log registration audit event and issue RS256 access token + 30-day rotating refresh token.
	if err := s.logAudit(ctx, tenant.ID, &user.ID, user.Email, user.Role, "AUTH.REGISTER", "tenants", tenant.ID.String(), "CREATE", "success", map[string]any{
		"domain": in.Domain,
	}); err != nil {
		return nil, err
	}
	return s.issueTokens(ctx, tenant, user)
}

// Login authenticates a user across the firm's tenant hierarchy, enforcing active status and 5-attempt lockout.
func (s *AuthService) Login(ctx context.Context, in LoginInput) (*AuthTokensResponse, error) {
	domain := strings.ToLower(strings.TrimSpace(in.TenantDomain))
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if domain == "" || email == "" || in.Password == "" {
		return nil, ErrInvalidInput
	}

	// Step 1: Resolve the Firm tenant by domain; return generic ErrInvalidCredentials if missing.
	rootTenant, err := s.repo.FindTenantByDomain(ctx, domain)
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	if rootTenant.Status != "active" {
		return nil, ErrTenantInactive
	}

	// Step 2: Search for the user across the Firm AND all child Businesses/Branches (recursive CTE),
	// because branch users belong to a branch tenant_id that has no domain of its own.
	user, err := s.repo.FindUserByEmailInHierarchy(ctx, rootTenant.ID, email)
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	// Step 3: Reject login if the account is temporarily locked after 5 failed attempts (before password check to enforce lockout).
	if user.LockedUntil != nil && user.LockedUntil.After(time.Now().UTC()) {
		return nil, ErrAccountLocked
	}
	// Step 4: Verify bcrypt password before exposing inactive status.
	if !utils.VerifyPassword(user.PasswordHash, in.Password) {
		_ = s.repo.RecordFailedLogin(ctx, user.TenantID, user.ID, maxFailedLoginAttempts, loginLockoutDuration)
		_ = s.logAudit(ctx, user.TenantID, &user.ID, user.Email, user.Role, "AUTH.LOGIN_FAILED", "users", user.ID.String(), "LOGIN", "failed", nil)
		return nil, ErrInvalidCredentials
	}
	// Step 5: If the user belongs to a child branch, verify that branch and full ancestor chain are active.
	userTenant := rootTenant
	if user.TenantID != rootTenant.ID {
		userTenant, err = s.repo.FindTenantByID(ctx, user.TenantID)
		if err != nil || userTenant.Status != "active" {
			return nil, ErrTenantInactive
		}
	}
	if user.Role != models.RoleProductOwner {
		if err := s.validateAssignment(ctx, user.TenantID, user.Role); err != nil {
			return nil, err
		}
	}
	if user.Status != "active" {
		return nil, ErrUserInactive
	}

	// Step 5b: Enforce TOTP 2FA if enabled on the account.
	if user.MFAEnabled {
		code := strings.TrimSpace(in.TOTPCode)
		if code == "" {
			return nil, ErrMFARequired
		}
		_, secret, mfaErr := s.repo.GetMFAState(ctx, user.ID)
		if mfaErr != nil || secret == "" || !utils.VerifyTOTPCode(secret, code, time.Now().UTC()) {
			_ = s.repo.RecordFailedLogin(ctx, user.TenantID, user.ID, maxFailedLoginAttempts, loginLockoutDuration)
			_ = s.logAudit(ctx, user.TenantID, &user.ID, user.Email, user.Role, "AUTH.LOGIN_MFA_FAILED", "users", user.ID.String(), "LOGIN", "failed", nil)
			return nil, ErrInvalidCredentials
		}
	}

	// Step 6: Clear any previous failure count, stamp last_login_at, log AUTH.LOGIN, and issue new tokens.
	_ = s.repo.ResetLoginFailuresAndTouchLastLogin(ctx, user.TenantID, user.ID)
	if err := s.logAudit(ctx, user.TenantID, &user.ID, user.Email, user.Role, "AUTH.LOGIN", "users", user.ID.String(), "LOGIN", "success", nil); err != nil {
		return nil, err
	}
	return s.issueTokens(ctx, userTenant, user)
}

// Refresh consumes a one-time refresh token and issues a fresh access + refresh token pair.
func (s *AuthService) Refresh(ctx context.Context, rawRefreshToken string) (*AuthTokensResponse, error) {
	rawRefreshToken = strings.TrimSpace(rawRefreshToken)
	if rawRefreshToken == "" {
		return nil, ErrInvalidCredentials
	}

	rt, err := s.repo.ConsumeRefreshToken(ctx, utils.HashToken(rawRefreshToken))
	if err != nil {
		return nil, ErrInvalidCredentials
	}

	tenant, err := s.repo.FindTenantByID(ctx, rt.TenantID)
	if err != nil || tenant.Status != "active" {
		return nil, ErrTenantInactive
	}

	user, err := s.repo.FindUserByID(ctx, rt.TenantID, rt.UserID)
	if err != nil || user.Status != "active" {
		return nil, ErrUserInactive
	}
	if user.LockedUntil != nil && user.LockedUntil.After(time.Now().UTC()) {
		return nil, ErrAccountLocked
	}
	if user.Role != models.RoleProductOwner {
		if err := s.validateAssignment(ctx, user.TenantID, user.Role); err != nil {
			return nil, err
		}
	}
	if _, err := s.repo.VerifyAccessIdentity(ctx, user.ID, tenant.ID, user.Role); err != nil {
		if errors.Is(err, models.ErrStaleAccessIdentity) {
			return nil, ErrTenantInactive
		}
		return nil, err
	}

	return s.issueTokens(ctx, tenant, user)
}

// Logout revokes the supplied refresh token (no-op if empty).
func (s *AuthService) Logout(ctx context.Context, rawRefreshToken string) error {
	if strings.TrimSpace(rawRefreshToken) == "" {
		return nil
	}
	return s.repo.RevokeRefreshToken(ctx, utils.HashToken(rawRefreshToken))
}

// ChangePassword verifies currentPassword, updates the bcrypt hash, and revokes all active refresh tokens.
func (s *AuthService) ChangePassword(ctx context.Context, tenantID, userID uuid.UUID, currentPassword, newPassword string) error {
	if currentPassword == "" || newPassword == "" {
		return ErrInvalidInput
	}
	if newPassword == currentPassword {
		return ErrPasswordUnchanged
	}
	if err := utils.ValidatePasswordStrength(newPassword); err != nil {
		return err
	}

	user, err := s.repo.FindUserByID(ctx, tenantID, userID)
	if err != nil {
		return err
	}
	if !utils.VerifyPassword(user.PasswordHash, currentPassword) {
		return ErrInvalidCredentials
	}

	newHash, err := utils.HashPassword(newPassword)
	if err != nil {
		return err
	}
	if err := s.repo.UpdatePasswordHashAndRevokeTokens(ctx, tenantID, userID, newHash); err != nil {
		return err
	}
	return s.logAudit(ctx, tenantID, &userID, user.Email, user.Role, "AUTH.PASSWORD_CHANGE", "users", userID.String(), "UPDATE", "success", nil)
}

// RequestPasswordReset issues a one-time reset token and emails it. The returned manualToken is empty
// except in development, where a failed delivery falls back to returning the raw token so a developer
// without working mail can still finish the flow. Production always returns an empty manual token.
func (s *AuthService) RequestPasswordReset(ctx context.Context, tenantDomain, email string) (manualToken string, err error) {
	domain := strings.ToLower(strings.TrimSpace(tenantDomain))
	email = strings.ToLower(strings.TrimSpace(email))
	if domain == "" || !strings.Contains(email, "@") {
		return "", ErrInvalidInput
	}

	tenant, err := s.repo.FindTenantByDomain(ctx, domain)
	if err != nil {
		return "", nil // Avoid user enumeration
	}
	user, err := s.repo.FindUserByEmailInHierarchy(ctx, tenant.ID, email)
	if err != nil {
		return "", nil // Avoid user enumeration
	}

	if user.Role != models.RoleProductOwner && s.validateAssignment(ctx, user.TenantID, user.Role) != nil {
		return "", nil
	}
	if user.Status != "active" {
		return "", nil
	}
	raw, hash, err := utils.GenerateRefreshToken()
	if err != nil {
		return "", err
	}
	if err := s.repo.SavePasswordResetToken(ctx, user.TenantID, user.ID, hash, time.Now().UTC().Add(passwordResetTTL)); err != nil {
		return "", err
	}

	_ = s.logAudit(ctx, user.TenantID, nil, user.Email, "", "AUTH.PASSWORD_RESET_REQUESTED", "users", user.ID.String(), "UPDATE", "pending", nil)
	if sendAccountEmail(user.Email, raw, "Reset your Book-Keeper password", "Choose a new password within 30 minutes. If you did not request this, ignore this email.") {
		return "", nil
	}
	_ = s.logAudit(ctx, user.TenantID, nil, user.Email, "", "AUTH.PASSWORD_RESET_DELIVERY_FAILED", "users", user.ID.String(), "UPDATE", "failed", nil)
	log.Print("Password reset email unavailable. Check SMTP settings and sender permissions.")
	if s.appEnv == "development" {
		return raw, nil
	}
	return "", nil
}

// ResetPassword consumes a one-time reset token, validates password strength, and revokes existing sessions.
func (s *AuthService) ResetPassword(ctx context.Context, rawToken, newPassword string) error {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return ErrInvalidCredentials
	}
	if err := utils.ValidatePasswordStrength(newPassword); err != nil {
		return err
	}

	if strings.HasPrefix(rawToken, "invite_") {
		password, err := utils.HashPassword(newPassword)
		if err != nil {
			return err
		}
		return s.repo.Atomic(ctx, func(ctx context.Context) error {
			user, err := s.repo.AcceptInvitation(ctx, utils.HashToken(rawToken), password)
			if errors.Is(err, repository.ErrNotFound) {
				return ErrInvalidCredentials
			}
			if err != nil {
				return err
			}
			return s.logAudit(ctx, user.TenantID, &user.ID, user.Email, user.Role, "AUTH.INVITATION_ACCEPT", "users", user.ID.String(), "UPDATE", "success", nil)
		})
	}
	prt, err := s.consumeResetToken(ctx, utils.HashToken(rawToken), newPassword)
	if err != nil {
		return err
	}
	actorEmail, actorRole := "", ""
	if user, uErr := s.repo.FindUserByID(ctx, prt.TenantID, prt.UserID); uErr == nil && user != nil {
		actorEmail = user.Email
		actorRole = user.Role
	}
	return s.logAudit(ctx, prt.TenantID, &prt.UserID, actorEmail, actorRole, "AUTH.PASSWORD_RESET", "users", prt.UserID.String(), "UPDATE", "success", nil)
}

// consumeResetToken hashes the new password and applies it atomically with token consumption.
// The token is only spent when the password update succeeds, so a transient failure never burns it.
func (s *AuthService) consumeResetToken(ctx context.Context, tokenHash, newPassword string) (*models.PasswordResetToken, error) {
	newHash, err := utils.HashPassword(newPassword)
	if err != nil {
		return nil, err
	}
	prt, err := s.repo.ResetPasswordWithToken(ctx, tokenHash, newHash)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrInvalidCredentials
	}
	if err != nil {
		return nil, err
	}
	return prt, nil
}

// GetProfile loads the authenticated user and their tenant details for /api/v1/auth/me.
func (s *AuthService) GetProfile(ctx context.Context, tenantID, userID uuid.UUID) (*models.User, *models.Tenant, error) {
	user, err := s.repo.FindUserByID(ctx, tenantID, userID)
	if err != nil {
		return nil, nil, err
	}
	tenant, err := s.repo.FindTenantByID(ctx, tenantID)
	if err != nil {
		return nil, nil, err
	}
	return user, tenant, nil
}

// ListTenants returns all platform tenants for product_owner, or the caller's tenant and descendants otherwise.
func (s *AuthService) ListTenants(ctx context.Context, actorRole string, rootTenantID uuid.UUID) ([]*models.Tenant, error) {
	if actorRole == models.RoleProductOwner {
		return s.repo.ListAllTenants(ctx)
	}
	return s.repo.ListTenantsInHierarchy(ctx, rootTenantID)
}

// CreateChildTenant creates a business or branch under actorTenantID or a verified descendant parentID.
// When creating a business, a default operating branch ("Main Branch" or optional defaultBranchName)
// is automatically provisioned in the same transaction so the business can transact immediately.
func (s *AuthService) CreateChildTenant(ctx context.Context, actorID uuid.UUID, actorEmail, actorRole string, actorTenantID uuid.UUID, parentID *uuid.UUID, tenantType, name string, defaultBranchName ...string) (*models.Tenant, error) {
	name = strings.TrimSpace(name)
	if name == "" || (tenantType != models.TenantTypeBusiness && tenantType != models.TenantTypeBranch) {
		return nil, ErrInvalidInput
	}
	requiredPermission := models.PermBusinessesManage
	if tenantType == models.TenantTypeBranch {
		requiredPermission = models.PermBranchesManage
	}
	if !models.HasPermission(actorRole, requiredPermission) {
		return nil, ErrForbiddenRole
	}

	effectiveParent := actorTenantID
	if parentID != nil {
		effectiveParent = *parentID
	}
	if parentID != nil && actorRole != models.RoleProductOwner {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, effectiveParent)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrForbiddenTenant
		}
	}

	parent, err := s.repo.FindTenantByID(ctx, effectiveParent)
	if err != nil {
		return nil, err
	}
	if parent.Status != "active" {
		return nil, ErrTenantInactive
	}
	if !models.CanCreateChildTenant(actorRole, parent.Type, tenantType) {
		return nil, ErrForbiddenRole
	}

	return auditedChange(ctx, s.repo, func(ctx context.Context) (*models.Tenant, error) {
		created, err := s.repo.CreateChildTenant(ctx, effectiveParent, tenantType, name)
		if err != nil {
			return nil, err
		}
		if err := s.logAudit(ctx, created.ID, &actorID, actorEmail, actorRole, "DATA.TENANT_CREATE", "tenants", created.ID.String(), "CREATE", "success", map[string]any{"parent_id": effectiveParent, "type": tenantType, "name": name}); err != nil {
			return nil, err
		}
		if tenantType == models.TenantTypeBusiness {
			branchName := "Main Branch"
			if len(defaultBranchName) > 0 && strings.TrimSpace(defaultBranchName[0]) != "" {
				branchName = strings.TrimSpace(defaultBranchName[0])
			}
			defaultBranch, bErr := s.repo.CreateChildTenant(ctx, created.ID, models.TenantTypeBranch, branchName)
			if bErr != nil {
				return nil, bErr
			}
			if err := s.logAudit(ctx, defaultBranch.ID, &actorID, actorEmail, actorRole, "DATA.TENANT_CREATE", "tenants", defaultBranch.ID.String(), "CREATE", "success", map[string]any{"parent_id": created.ID, "type": models.TenantTypeBranch, "name": branchName, "auto_provisioned": true}); err != nil {
				return nil, err
			}
		}
		return created, nil
	})
}

// ListUsers lists users in actorTenantID or a verified descendant targetTenantID (or all platform users for product_owner).
func (s *AuthService) ListUsers(ctx context.Context, actorRole string, actorTenantID uuid.UUID, targetTenantID *uuid.UUID) ([]*models.User, error) {
	if actorRole == models.RoleProductOwner {
		if targetTenantID != nil {
			return s.repo.ListDescendantUsers(ctx, *targetTenantID)
		}
		return s.repo.ListAllPlatformUsers(ctx)
	}
	if targetTenantID != nil {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, *targetTenantID)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrForbiddenTenant
		}
		return s.repo.ListDescendantUsers(ctx, *targetTenantID)
	}
	return s.repo.ListDescendantUsers(ctx, actorTenantID)
}

func auditedChange[T any](ctx context.Context, repo *repository.AuthRepository, change func(context.Context) (T, error)) (T, error) {
	var result T
	err := repo.Atomic(ctx, func(ctx context.Context) error {
		var err error
		result, err = change(ctx)
		return err
	})
	if err != nil {
		var zero T
		return zero, err
	}
	return result, nil
}

func (s *AuthService) createAssignedUser(ctx context.Context, tenant uuid.UUID, email, hash, role string, invite bool) (*models.User, error) {
	if err := s.repo.CheckAssignmentWrite(ctx, uuid.Nil, uuid.Nil, "", tenant, email); err != nil {
		return nil, err
	}
	if !invite {
		return s.repo.CreateUser(ctx, tenant, email, hash, role)
	}
	raw, _, err := utils.GenerateRefreshToken()
	if err != nil {
		return nil, err
	}
	raw = "invite_" + raw
	user, err := s.repo.CreateUser(ctx, tenant, email, hash, role, utils.HashToken(raw))
	if err != nil {
		return nil, err
	}
	user.CreationToken = raw
	user.InvitationState = "valid"
	return user, nil
}

// CreateUser creates a new user inside actorTenantID (or a verified child branch) while preventing role escalation.
func (s *AuthService) CreateUser(ctx context.Context, actorID uuid.UUID, actorEmail, actorRole string, actorTenantID uuid.UUID, in CreateUserInput) (*models.User, error) {
	// Step 1: Enforce strict role-rank hierarchy (e.g., branch_admin cannot create firm_admin).
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !strings.Contains(email, "@") || !models.IsValidRole(in.Role) {
		return nil, ErrInvalidInput
	}
	if !models.CanManageRole(actorRole, in.Role) {
		return nil, ErrForbiddenRole
	}
	if err := utils.ValidatePasswordStrength(in.Password); err != nil {
		return nil, err
	}

	// Step 2: Default to the caller's tenant, or verify that a requested child branch belongs to their hierarchy.
	targetTenant := actorTenantID
	if in.TargetTenantID != nil {
		if actorRole != models.RoleProductOwner {
			allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, *in.TargetTenantID)
			if err != nil {
				return nil, err
			}
			if !allowed {
				return nil, ErrForbiddenTenant
			}
		}
		targetTenant = *in.TargetTenantID
	}

	if err := s.validateAssignment(ctx, targetTenant, in.Role); err != nil {
		return nil, err
	}
	if s.subChecker != nil && targetTenant != actorTenantID {
		allowed, err := s.subChecker.IsWriteAllowed(ctx, targetTenant)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrTenantInactive
		}
	}

	if err := s.validateAssignment(ctx, targetTenant, in.Role); err != nil {
		return nil, err
	}
	hash, err := utils.HashPassword(in.Password)
	if err != nil {
		return nil, err
	}
	return auditedChange(ctx, s.repo, func(ctx context.Context) (*models.User, error) {
		created, err := s.createAssignedUser(ctx, targetTenant, email, hash, in.Role, in.SendInvitation)
		if err != nil {
			return nil, err
		}
		if err := s.logAudit(ctx, targetTenant, &actorID, actorEmail, actorRole, "DATA.USER_CREATE", "users", created.ID.String(), "CREATE", "success", map[string]any{
			"email": created.Email,
			"role":  created.Role,
		}); err != nil {
			return nil, err
		}
		return created, nil
	})
}

// UpdateUserStatus toggles a descendant user's status and revokes refresh tokens when deactivated.
func (s *AuthService) UpdateUserStatus(ctx context.Context, actorID uuid.UUID, actorEmail, actorRole string, actorTenantID, targetUserID uuid.UUID, status string) (*models.User, error) {
	if status != "active" && status != "inactive" {
		return nil, ErrInvalidInput
	}
	// Per User-Roles-and-Permissions.md §2.3, Branch Admins cannot deactivate other users.
	if actorID == targetUserID || actorRole == models.RoleBranchAdmin {
		return nil, ErrForbiddenRole
	}

	var target *models.User
	var err error
	if actorRole == models.RoleProductOwner {
		target, err = s.repo.FindUserByIDPlatform(ctx, targetUserID)
	} else {
		target, err = s.repo.FindUserByIDInHierarchy(ctx, actorTenantID, targetUserID)
	}
	if err != nil {
		return nil, err
	}
	if !models.CanManageRole(actorRole, target.Role) {
		return nil, ErrForbiddenRole
	}

	return auditedChange(ctx, s.repo, func(ctx context.Context) (*models.User, error) {
		if err := s.repo.CheckAssignmentWrite(ctx, targetUserID, target.TenantID, target.Role, uuid.Nil, ""); err != nil {
			return nil, err
		}
		updated, err := s.repo.UpdateUserStatus(ctx, target.TenantID, targetUserID, status)
		if err != nil {
			return nil, err
		}
		if err := s.logAudit(ctx, target.TenantID, &actorID, actorEmail, actorRole, "DATA.USER_STATUS_CHANGE", "users", targetUserID.String(), "UPDATE", "success", map[string]any{
			"status": status,
		}); err != nil {
			return nil, err
		}
		return updated, nil
	})
}

// UpdateUserRole reassigns a descendant user's role while enforcing strict role-rank hierarchy.
func (s *AuthService) UpdateUserRole(ctx context.Context, actorID uuid.UUID, actorEmail, actorRole string, actorTenantID, targetUserID uuid.UUID, newRole string) (*models.User, error) {
	if !models.IsValidRole(newRole) {
		return nil, ErrInvalidInput
	}
	if actorID == targetUserID || !models.CanManageRole(actorRole, newRole) {
		return nil, ErrForbiddenRole
	}

	var target *models.User
	var err error
	if actorRole == models.RoleProductOwner {
		target, err = s.repo.FindUserByIDPlatform(ctx, targetUserID)
	} else {
		target, err = s.repo.FindUserByIDInHierarchy(ctx, actorTenantID, targetUserID)
	}
	if err != nil {
		return nil, err
	}
	if !models.CanManageRole(actorRole, target.Role) {
		return nil, ErrForbiddenRole
	}

	if err := s.validateAssignment(ctx, target.TenantID, newRole); err != nil {
		return nil, err
	}
	return auditedChange(ctx, s.repo, func(ctx context.Context) (*models.User, error) {
		if err := s.repo.CheckAssignmentWrite(ctx, targetUserID, target.TenantID, target.Role, uuid.Nil, ""); err != nil {
			return nil, err
		}
		updated, err := s.repo.UpdateUserRole(ctx, target.TenantID, targetUserID, newRole)
		if err != nil {
			return nil, err
		}
		if err := s.logAudit(ctx, target.TenantID, &actorID, actorEmail, actorRole, "DATA.USER_ROLE_CHANGE", "users", targetUserID.String(), "UPDATE", "success", map[string]any{
			"from_role": target.Role,
			"to_role":   newRole,
		}); err != nil {
			return nil, err
		}
		return updated, nil
	})
}

// UpdateTenant updates a tenant's name and/or metadata (verified inside actor's hierarchy, or any tenant for product_owner).
func (s *AuthService) UpdateTenant(ctx context.Context, actorID uuid.UUID, actorEmail, actorRole string, actorTenantID, targetTenantID uuid.UUID, name string, metadata map[string]any) (*models.Tenant, error) {
	name = strings.TrimSpace(name)
	if name == "" && len(metadata) == 0 {
		return nil, ErrInvalidInput
	}
	if actorRole != models.RoleProductOwner {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, targetTenantID)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrForbiddenTenant
		}
	}
	if err := s.checkTenantManagement(ctx, actorRole, targetTenantID); err != nil {
		return nil, err
	}
	return auditedChange(ctx, s.repo, func(ctx context.Context) (*models.Tenant, error) {
		updated, err := s.repo.UpdateTenant(ctx, targetTenantID, name, metadata)
		if err != nil {
			return nil, err
		}
		if err := s.logAudit(ctx, targetTenantID, &actorID, actorEmail, actorRole, "DATA.TENANT_UPDATE", "tenants", targetTenantID.String(), "UPDATE", "success", map[string]any{
			"name": updated.Name,
		}); err != nil {
			return nil, err
		}
		return updated, nil
	})
}

// UpdateTenantStatus activates, deactivates, or suspends a tenant (product_owner can manage any firm; firm_admin manages descendants).
func (s *AuthService) UpdateTenantStatus(ctx context.Context, actorID uuid.UUID, actorEmail, actorRole string, actorTenantID, targetTenantID uuid.UUID, status string) (*models.Tenant, error) {
	status = strings.ToLower(strings.TrimSpace(status))
	if status != "active" && status != "inactive" && status != "suspended" {
		return nil, ErrInvalidInput
	}
	if actorRole != models.RoleProductOwner {
		if targetTenantID == actorTenantID {
			return nil, ErrForbiddenTenant
		}
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, targetTenantID)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrForbiddenTenant
		}
	}
	if err := s.checkTenantManagement(ctx, actorRole, targetTenantID); err != nil {
		return nil, err
	}
	return auditedChange(ctx, s.repo, func(ctx context.Context) (*models.Tenant, error) {
		updated, err := s.repo.UpdateTenantStatus(ctx, targetTenantID, status)
		if err != nil {
			return nil, err
		}
		if err := s.logAudit(ctx, targetTenantID, &actorID, actorEmail, actorRole, "DATA.TENANT_STATUS_CHANGE", "tenants", targetTenantID.String(), "UPDATE", "success", map[string]any{
			"status": status,
		}); err != nil {
			return nil, err
		}
		return updated, nil
	})
}

// ListAllFirms returns all Firm tenants across the platform (Product Owner only).
func (s *AuthService) ListAllFirms(ctx context.Context) ([]*models.Tenant, error) {
	return s.repo.ListAllFirms(ctx)
}

// ListAllPlatformUsers returns all users across all firms for Product Owner monitoring.
func (s *AuthService) ListAllPlatformUsers(ctx context.Context) ([]*models.User, error) {
	return s.repo.ListAllPlatformUsers(ctx)
}

// AdminCreateUser lets a Product Owner create a user in any firm/tenant with bcrypt cost 12.
func (s *AuthService) AdminCreateUser(
	ctx context.Context,
	actorID uuid.UUID,
	actorEmail, actorRole string,
	targetTenantID uuid.UUID,
	email, password, role string, send ...bool,
) (*models.User, error) {
	email = strings.ToLower(strings.TrimSpace(email))
	role = strings.ToLower(strings.TrimSpace(role))
	if actorRole != models.RoleProductOwner || !models.CanManageRole(actorRole, role) {
		return nil, ErrForbiddenRole
	}
	if err := s.validateAssignment(ctx, targetTenantID, role); err != nil {
		return nil, err
	}
	if targetTenantID == uuid.Nil || email == "" || !strings.Contains(email, "@") || !models.IsValidRole(role) {
		return nil, ErrInvalidInput
	}
	if err := utils.ValidatePasswordStrength(password); err != nil {
		return nil, err
	}
	hash, err := utils.HashPassword(password)
	if err != nil {
		return nil, err
	}
	return auditedChange(ctx, s.repo, func(ctx context.Context) (*models.User, error) {
		user, err := s.createAssignedUser(ctx, targetTenantID, email, hash, role, len(send) > 0 && send[0])
		if err != nil {
			return nil, err
		}
		if err := s.logAudit(ctx, targetTenantID, &actorID, actorEmail, actorRole, "USER.ADMIN_CREATE", "users", user.ID.String(), "CREATE", "success", map[string]any{
			"email": user.Email,
			"role":  user.Role,
		}); err != nil {
			return nil, err
		}
		return user, nil
	})
}

// AdminResetUserPassword resets a user's password, clears lockouts, and revokes active refresh tokens.
func (s *AuthService) AdminResetUserPassword(
	ctx context.Context,
	actorID, actorTenantID uuid.UUID,
	actorEmail, actorRole string,
	targetUserID uuid.UUID,
	newPassword string,
) error {
	if targetUserID == uuid.Nil {
		return ErrInvalidInput
	}
	if err := utils.ValidatePasswordStrength(newPassword); err != nil {
		return err
	}
	hash, err := utils.HashPassword(newPassword)
	if err != nil {
		return err
	}
	targetTenant, targetRole, err := s.repo.GetUserScope(ctx, targetUserID)
	if err != nil {
		return err
	}
	if actorRole != models.RoleProductOwner || actorID == targetUserID || !models.CanManageRole(actorRole, targetRole) {
		return ErrForbiddenRole
	}
	return s.repo.Atomic(ctx, func(ctx context.Context) error {
		if err := s.repo.CheckAssignmentWrite(ctx, targetUserID, targetTenant, targetRole, uuid.Nil, ""); err != nil {
			return err
		}
		if err := s.repo.AdminResetPassword(ctx, targetUserID, hash); err != nil {
			return err
		}
		return s.logAudit(ctx, targetTenant, &actorID, actorEmail, actorRole, "USER.PASSWORD_RESET", "users", targetUserID.String(), "UPDATE", "success", nil)
	})
}

// TenantResetUserPassword lets a Firm Admin, Business Owner, or Branch Admin reset a subordinate user's password within their hierarchy.
func (s *AuthService) TenantResetUserPassword(
	ctx context.Context,
	actorID, actorTenantID uuid.UUID,
	actorEmail, actorRole string,
	targetUserID uuid.UUID,
	newPassword string,
) error {
	if targetUserID == uuid.Nil {
		return ErrInvalidInput
	}
	if err := utils.ValidatePasswordStrength(newPassword); err != nil {
		return err
	}
	targetTenantID, targetRole, err := s.repo.GetUserScope(ctx, targetUserID)
	if err != nil {
		return err
	}
	if actorRole != models.RoleProductOwner {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, targetTenantID)
		if err != nil {
			return err
		}
		if !allowed {
			return ErrForbiddenTenant
		}
	}
	if actorID == targetUserID || !models.CanManageRole(actorRole, targetRole) {
		return ErrForbiddenRole
	}
	if targetRole != models.RoleProductOwner {
		if err := s.validateAssignment(ctx, targetTenantID, targetRole); err != nil {
			return err
		}
	}
	hash, err := utils.HashPassword(newPassword)
	if err != nil {
		return err
	}
	return s.repo.Atomic(ctx, func(ctx context.Context) error {
		if err := s.repo.CheckAssignmentWrite(ctx, targetUserID, targetTenantID, targetRole, uuid.Nil, ""); err != nil {
			return err
		}
		if err := s.repo.AdminResetPassword(ctx, targetUserID, hash); err != nil {
			return err
		}
		return s.logAudit(ctx, targetTenantID, &actorID, actorEmail, actorRole, "USER.PASSWORD_RESET", "users", targetUserID.String(), "UPDATE", "success", nil)
	})
}

// TenantReassignUserBranch moves a subordinate user to another business/branch within the actor's tenant hierarchy.
func (s *AuthService) TenantReassignUserBranch(
	ctx context.Context,
	actorID, actorTenantID uuid.UUID,
	actorEmail, actorRole string,
	targetUserID, destTenantID uuid.UUID, desired ...string,
) error {
	if targetUserID == uuid.Nil || destTenantID == uuid.Nil {
		return ErrInvalidInput
	}
	currentTenantID, targetRole, err := s.repo.GetUserScope(ctx, targetUserID)
	if err != nil {
		return err
	}
	if actorRole != models.RoleProductOwner {
		inScopeCurrent, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, currentTenantID)
		if err != nil {
			return err
		}
		inScopeDest, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, destTenantID)
		if err != nil {
			return err
		}
		if !inScopeCurrent || !inScopeDest {
			return ErrForbiddenTenant
		}
	}
	if actorID == targetUserID || !models.CanManageRole(actorRole, targetRole) {
		return ErrForbiddenRole
	}
	previousRole := targetRole
	if len(desired) > 0 && desired[0] != "" {
		targetRole = desired[0]
	}
	if actorID == targetUserID || !models.CanManageRole(actorRole, targetRole) {
		return ErrForbiddenRole
	}
	if err := s.validateAssignment(ctx, destTenantID, targetRole); err != nil {
		return err
	}
	return s.repo.Atomic(ctx, func(ctx context.Context) error {
		if err := s.repo.CheckAssignmentWrite(ctx, targetUserID, currentTenantID, previousRole, destTenantID, ""); err != nil {
			return err
		}
		if err := s.repo.ReassignUserTenant(ctx, targetUserID, currentTenantID, destTenantID, targetRole, previousRole); err != nil {
			return err
		}
		return s.logAudit(ctx, destTenantID, &actorID, actorEmail, actorRole, "USER.REASSIGN_TENANT", "users", targetUserID.String(), "UPDATE", "success", map[string]any{
			"from_role": previousRole, "to_role": targetRole, "from_tenant_id": currentTenantID.String(),
			"to_tenant_id": destTenantID.String(),
		})
	})
}

// ListActiveSessions returns the caller's active non-revoked refresh token sessions.
func (s *AuthService) ListActiveSessions(ctx context.Context, userID uuid.UUID) ([]repository.ActiveSession, error) {
	return s.repo.ListActiveSessions(ctx, userID)
}

// RevokeSession revokes a single active session belonging to userID.
func (s *AuthService) RevokeSession(ctx context.Context, userID, sessionID uuid.UUID) error {
	return s.repo.RevokeSession(ctx, userID, sessionID)
}

// LogoutAllDevices revokes all active refresh token sessions for userID and logs the action.
func (s *AuthService) LogoutAllDevices(ctx context.Context, tenantID, userID uuid.UUID, email, role string) error {
	if err := s.repo.RevokeAllSessions(ctx, userID); err != nil {
		return err
	}
	return s.logAudit(ctx, tenantID, &userID, email, role, "AUTH.LOGOUT_ALL", "users", userID.String(), "LOGOUT", "success", nil)
}

// SetupMFA generates a new TOTP secret and otpauth:// URI for the authenticated user.
// If MFA is already enabled, currentPassword and a valid current TOTP code are required.
func (s *AuthService) SetupMFA(ctx context.Context, tenantID, userID uuid.UUID, email, currentPassword, currentCode string) (string, string, error) {
	enabled, existingSecret, err := s.repo.GetMFAState(ctx, userID)
	if err != nil {
		return "", "", err
	}
	if enabled {
		if strings.TrimSpace(currentPassword) == "" || strings.TrimSpace(currentCode) == "" {
			return "", "", ErrInvalidCredentials
		}
		user, err := s.repo.FindUserByID(ctx, tenantID, userID)
		if err != nil {
			return "", "", err
		}
		if !utils.VerifyPassword(user.PasswordHash, currentPassword) {
			return "", "", ErrInvalidCredentials
		}
		if existingSecret == "" || !utils.VerifyTOTPCode(existingSecret, strings.TrimSpace(currentCode), time.Now().UTC()) {
			return "", "", ErrInvalidCredentials
		}
	}
	secret, err := utils.GenerateTOTPSecret()
	if err != nil {
		return "", "", err
	}
	if err := s.repo.SetMFASecret(ctx, userID, secret, false); err != nil {
		return "", "", err
	}
	return secret, utils.BuildOTPAuthURI("Book-Keeper", email, secret), nil
}

// EnableMFA verifies a 6-digit TOTP code against the pending secret and activates 2FA.
func (s *AuthService) EnableMFA(ctx context.Context, tenantID, userID uuid.UUID, email, role, code string) error {
	_, secret, err := s.repo.GetMFAState(ctx, userID)
	if err != nil {
		return err
	}
	if secret == "" || !utils.VerifyTOTPCode(secret, code, time.Now().UTC()) {
		return ErrInvalidInput
	}
	if err := s.repo.SetMFASecret(ctx, userID, secret, true); err != nil {
		return err
	}
	return s.logAudit(ctx, tenantID, &userID, email, role, "AUTH.MFA_ENABLED", "users", userID.String(), "UPDATE", "success", nil)
}

// DisableMFA disables TOTP 2FA for the authenticated user after verifying their current password and TOTP code,
// then revokes all active refresh token sessions.
func (s *AuthService) DisableMFA(ctx context.Context, tenantID, userID uuid.UUID, email, role, currentPassword, currentCode string) error {
	if strings.TrimSpace(currentPassword) == "" || strings.TrimSpace(currentCode) == "" {
		return ErrInvalidCredentials
	}
	user, err := s.repo.FindUserByID(ctx, tenantID, userID)
	if err != nil {
		return err
	}
	if !utils.VerifyPassword(user.PasswordHash, currentPassword) {
		_ = s.logAudit(ctx, tenantID, &userID, email, role, "AUTH.MFA_DISABLE_FAILED", "users", userID.String(), "UPDATE", "failed", nil)
		return ErrInvalidCredentials
	}
	enabled, existingSecret, err := s.repo.GetMFAState(ctx, userID)
	if err != nil {
		return err
	}
	if enabled && (existingSecret == "" || !utils.VerifyTOTPCode(existingSecret, strings.TrimSpace(currentCode), time.Now().UTC())) {
		_ = s.logAudit(ctx, tenantID, &userID, email, role, "AUTH.MFA_DISABLE_FAILED", "users", userID.String(), "UPDATE", "failed", nil)
		return ErrInvalidCredentials
	}
	if err := s.repo.SetMFASecret(ctx, userID, "", false); err != nil {
		return err
	}
	_ = s.repo.RevokeAllSessions(ctx, userID)
	return s.logAudit(ctx, tenantID, &userID, email, role, "AUTH.MFA_DISABLED", "users", userID.String(), "UPDATE", "success", nil)
}

// ListUserMemberships returns all active branch/business memberships for userID.
func (s *AuthService) ListUserMemberships(ctx context.Context, userID uuid.UUID) ([]repository.UserMembership, error) {
	return s.repo.ListUserMemberships(ctx, userID)
}

func (s *AuthService) logAudit(ctx context.Context, tenantID uuid.UUID, actorID *uuid.UUID, email, role, eventType, resourceType, resourceID, action, status string, meta map[string]any) error {
	if s.audit == nil {
		return nil
	}
	return s.audit.Log(ctx, &models.AuditLog{
		TenantID:     tenantID,
		EventType:    eventType,
		ActorID:      actorID,
		ActorEmail:   email,
		ActorRole:    role,
		ResourceType: resourceType,
		ResourceID:   resourceID,
		Action:       action,
		Status:       status,
		Metadata:     meta,
	})
}

func (s *AuthService) issueTokens(ctx context.Context, tenant *models.Tenant, user *models.User) (*AuthTokensResponse, error) {
	if tenant.ID != user.TenantID || tenant.Type != models.RoleTenantType(user.Role) {
		return nil, ErrForbiddenTenant
	}
	perms := models.PermissionsForRole(user.Role)
	sessionID := ""
	if user.Role != models.RoleProductOwner {
		sid, err := s.repo.RotateActiveSession(ctx, tenant.ID, user.ID)
		if err != nil {
			return nil, err
		}
		sessionID = sid.String()
	}
	accessToken, err := s.jwtMgr.SignAccessTokenWithSession(user.ID, tenant.ID, user.Email, user.Role, perms, sessionID)
	if err != nil {
		return nil, err
	}

	rawRefresh, refreshHash, err := utils.GenerateRefreshToken()
	if err != nil {
		return nil, err
	}

	if err := s.repo.SaveRefreshToken(ctx, tenant.ID, user.ID, refreshHash, time.Now().UTC().Add(s.refreshTTL)); err != nil {
		return nil, err
	}

	return &AuthTokensResponse{
		AccessToken:  accessToken,
		RefreshToken: rawRefresh,
		TokenType:    "Bearer",
		ExpiresIn:    int64(s.jwtMgr.AccessTTL().Seconds()),
		User:         user,
		Tenant:       tenant,
	}, nil
}

// BootstrapProductOwner ensures the initial Product Owner account exists when configured.
func (s *AuthService) BootstrapProductOwner(ctx context.Context, domain, email, password string) error {
	domain = strings.ToLower(strings.TrimSpace(domain))
	email = strings.ToLower(strings.TrimSpace(email))
	if domain == "" || email == "" || password == "" {
		return nil
	}
	if err := utils.ValidatePasswordStrength(password); err != nil {
		return err
	}
	hash, err := utils.HashPassword(password)
	if err != nil {
		return err
	}
	return s.repo.EnsureProductOwner(ctx, domain, email, hash)
}

// AdminCreateFirm creates a new Firm tenant and its initial firm_admin user (Product Owner only).
func (s *AuthService) AdminCreateFirm(ctx context.Context, actorID uuid.UUID, actorEmail, actorRole string, in RegisterInput) (*models.Tenant, *models.User, error) {
	if actorRole != models.RoleProductOwner {
		return nil, nil, ErrForbiddenRole
	}
	in.CompanyName = strings.TrimSpace(in.CompanyName)
	in.Domain = strings.ToLower(strings.TrimSpace(in.Domain))
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))

	if in.CompanyName == "" || in.Domain == "" || !strings.Contains(in.Email, "@") {
		return nil, nil, ErrInvalidInput
	}
	if err := utils.ValidatePasswordStrength(in.Password); err != nil {
		return nil, nil, err
	}

	hash, err := utils.HashPassword(in.Password)
	if err != nil {
		return nil, nil, err
	}

	var tenant *models.Tenant
	var user *models.User
	err = s.repo.Atomic(ctx, func(ctx context.Context) error {
		var err error
		tenant, user, err = s.repo.RegisterFirmAndAdmin(ctx, in.CompanyName, in.Domain, in.Email, hash)
		if err != nil {
			return err
		}

		if in.MaxBusinesses != nil || in.MaxBranches != nil || in.MaxUsers != nil {
			if err := s.repo.SetFirmQuotaLimits(ctx, tenant.ID, in.MaxBusinesses, in.MaxBranches, in.MaxUsers); err != nil {
				return err
			}
		}

		businessCount := 0
		branchCount := 0
		for _, biz := range in.Businesses {
			bizName := strings.TrimSpace(biz.Name)
			if bizName == "" {
				continue
			}
			bizTenant, err := s.repo.CreateChildTenant(ctx, tenant.ID, models.TenantTypeBusiness, bizName)
			if err != nil {
				return err
			}
			businessCount++
			for _, rawBranch := range biz.Branches {
				branchName := strings.TrimSpace(rawBranch)
				if branchName == "" {
					continue
				}
				if _, err := s.repo.CreateChildTenant(ctx, bizTenant.ID, models.TenantTypeBranch, branchName); err != nil {
					return err
				}
				branchCount++
			}
		}

		if err := s.logAudit(ctx, tenant.ID, &actorID, actorEmail, actorRole, "DATA.FIRM_CREATE", "tenants", tenant.ID.String(), "CREATE", "success", map[string]any{
			"firm_name":      tenant.Name,
			"domain":         in.Domain,
			"admin_email":    user.Email,
			"business_count": businessCount,
			"branch_count":   branchCount,
		}); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	return tenant, user, nil
}

// AdminUpdateFirmQuotas updates a firm's negotiated max_businesses, max_branches, and max_users limits.
func (s *AuthService) AdminUpdateFirmQuotas(
	ctx context.Context,
	actorID uuid.UUID,
	actorEmail, actorRole string,
	firmID uuid.UUID,
	maxBusinesses, maxBranches, maxUsers *int,
) error {
	if actorRole != models.RoleProductOwner {
		return ErrForbiddenRole
	}
	if firmID == uuid.Nil {
		return ErrInvalidInput
	}
	if err := s.repo.SetFirmQuotaLimits(ctx, firmID, maxBusinesses, maxBranches, maxUsers); err != nil {
		return err
	}
	_ = s.logAudit(ctx, firmID, &actorID, actorEmail, actorRole, "DATA.FIRM_QUOTA_UPDATE", "tenants", firmID.String(), "UPDATE", "success", map[string]any{
		"max_businesses": maxBusinesses,
		"max_branches":   maxBranches,
		"max_users":      maxUsers,
	})
	return nil
}

func (s *AuthService) checkTenantManagement(ctx context.Context, role string, id uuid.UUID) error {
	if models.HasPermission(role, models.PermBusinessesManage) {
		return nil
	}
	if !models.HasPermission(role, models.PermBranchesManage) {
		return ErrForbiddenRole
	}
	target, err := s.repo.FindTenantByID(ctx, id)
	if err != nil {
		return err
	}
	if target == nil || target.Type != models.TenantTypeBranch {
		return ErrForbiddenRole
	}
	return nil
}

func (s *AuthService) Invite(ctx context.Context, actor, tenant, id uuid.UUID, email, role string) (string, string, error) {
	target, subrole, err := s.repo.GetUserScope(ctx, id)
	if err != nil {
		return "", "", err
	}
	if actor == id || !models.CanManageRole(role, subrole) {
		return "", "", ErrForbiddenRole
	}
	if role != models.RoleProductOwner {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, tenant, target)
		if err != nil {
			return "", "", err
		}
		if !allowed {
			return "", "", ErrForbiddenTenant
		}
	}
	raw, _, err := utils.GenerateRefreshToken()
	if err != nil {
		return "", "", err
	}
	if err := s.validateAssignment(ctx, target, subrole); err != nil {
		return "", "", err
	}
	raw = "invite_" + raw
	var recipient string
	err = s.repo.Atomic(ctx, func(ctx context.Context) error {
		var issueErr error
		recipient, issueErr = s.repo.IssueInvitation(ctx, target, id, subrole, utils.HashToken(raw))
		if issueErr != nil {
			return issueErr
		}
		return s.logAudit(ctx, target, &actor, email, role, "USER.INVITE", "users", id.String(), "UPDATE", "success", nil)
	})
	if err != nil {
		return "", "", err
	}
	return raw, recipient, nil
}

func (s *AuthService) CheckApprovalBranch(ctx context.Context, root, branch uuid.UUID, role string) error {
	if role != models.RoleFirmAdmin && role != models.RoleBusinessOwner {
		return ErrForbiddenRole
	}
	allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, root, branch)
	if err != nil {
		return err
	}
	if !allowed {
		return ErrForbiddenTenant
	}
	return s.validateAssignment(ctx, branch, models.RoleBranchAdmin)
}

func (s *AuthService) validateAssignment(ctx context.Context, id uuid.UUID, role string) error {
	if id == uuid.Nil || !models.IsValidRole(role) || role == models.RoleProductOwner {
		return ErrInvalidInput
	}
	for expected := models.RoleTenantType(role); expected != ""; {
		tenant, err := s.repo.FindTenantByID(ctx, id)
		if err != nil {
			return err
		}
		if tenant.Type != expected {
			return ErrForbiddenTenant
		}
		if tenant.Status != "active" {
			return ErrTenantInactive
		}
		if expected == models.TenantTypeFirm {
			return nil
		}
		if tenant.ParentID == nil {
			return ErrForbiddenTenant
		}
		id = *tenant.ParentID
		if expected == models.TenantTypeBranch {
			expected = models.TenantTypeBusiness
		} else {
			expected = models.TenantTypeFirm
		}
	}
	return ErrForbiddenTenant
}

// CancelInvitation cancels a pending user invitation and invalidates its tokens.
func (s *AuthService) CancelInvitation(ctx context.Context, actorID, actorTenantID uuid.UUID, actorEmail, actorRole string, targetUserID uuid.UUID) error {
	if targetUserID == uuid.Nil {
		return ErrInvalidInput
	}
	targetTenantID, targetRole, err := s.repo.GetUserScope(ctx, targetUserID)
	if err != nil {
		return err
	}
	if actorRole != models.RoleProductOwner {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, targetTenantID)
		if err != nil {
			return err
		}
		if !allowed {
			return ErrForbiddenTenant
		}
	}
	if actorID == targetUserID || !models.CanManageRole(actorRole, targetRole) {
		return ErrForbiddenRole
	}
	return s.repo.Atomic(ctx, func(ctx context.Context) error {
		if err := s.repo.CancelPendingUserInvitation(ctx, targetTenantID, targetUserID); err != nil {
			return err
		}
		return s.logAudit(ctx, targetTenantID, &actorID, actorEmail, actorRole, "USER.INVITE_CANCELLED", "users", targetUserID.String(), "UPDATE", "success", nil)
	})
}
