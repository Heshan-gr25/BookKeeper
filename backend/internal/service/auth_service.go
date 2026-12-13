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
	ErrForbiddenRole      = errors.New("cannot assign a role equal to or higher than your own")
	ErrForbiddenTenant    = errors.New("target tenant is outside your hierarchy")
)

type RegisterInput struct {
	CompanyName string `json:"company_name"`
	Domain      string `json:"domain"`
	Email       string `json:"email"`
	Password    string `json:"password"`
}

type LoginInput struct {
	TenantDomain string `json:"tenant_domain"`
	Email        string `json:"email"`
	Password     string `json:"password"`
}

type CreateUserInput struct {
	Email          string     `json:"email"`
	Password       string     `json:"password"`
	Role           string     `json:"role"`
	TargetTenantID *uuid.UUID `json:"tenant_id,omitempty"`
}

type AuthTokensResponse struct {
	AccessToken  string         `json:"access_token"`
	RefreshToken string         `json:"refresh_token"`
	TokenType    string         `json:"token_type"`
	ExpiresIn    int64          `json:"expires_in"`
	User         *models.User   `json:"user"`
	Tenant       *models.Tenant `json:"tenant"`
}

type AuthService struct {
	repo       *repository.AuthRepository
	jwtMgr     *utils.JWTManager
	refreshTTL time.Duration
	appEnv     string
}

func NewAuthService(repo *repository.AuthRepository, jwtMgr *utils.JWTManager, refreshDays int, appEnv string) *AuthService {
	return &AuthService{
		repo:       repo,
		jwtMgr:     jwtMgr,
		refreshTTL: time.Duration(refreshDays) * 24 * time.Hour,
		appEnv:     appEnv,
	}
}

func (s *AuthService) Register(ctx context.Context, in RegisterInput) (*AuthTokensResponse, error) {
	in.CompanyName = strings.TrimSpace(in.CompanyName)
	in.Domain = strings.ToLower(strings.TrimSpace(in.Domain))
	in.Email = strings.ToLower(strings.TrimSpace(in.Email))

	if in.CompanyName == "" || in.Domain == "" || !strings.Contains(in.Email, "@") {
		return nil, ErrInvalidInput
	}
	if err := utils.ValidatePasswordStrength(in.Password); err != nil {
		return nil, err
	}

	hash, err := utils.HashPassword(in.Password)
	if err != nil {
		return nil, err
	}

	tenant, user, err := s.repo.RegisterFirmAndAdmin(ctx, in.CompanyName, in.Domain, in.Email, hash)
	if err != nil {
		return nil, err
	}

	return s.issueTokens(ctx, tenant, user)
}

func (s *AuthService) Login(ctx context.Context, in LoginInput) (*AuthTokensResponse, error) {
	domain := strings.ToLower(strings.TrimSpace(in.TenantDomain))
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if domain == "" || email == "" || in.Password == "" {
		return nil, ErrInvalidInput
	}

	rootTenant, err := s.repo.FindTenantByDomain(ctx, domain)
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	if rootTenant.Status != "active" {
		return nil, ErrTenantInactive
	}

	user, err := s.repo.FindUserByEmailInHierarchy(ctx, rootTenant.ID, email)
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	userTenant := rootTenant
	if user.TenantID != rootTenant.ID {
		userTenant, err = s.repo.FindTenantByID(ctx, user.TenantID)
		if err != nil || userTenant.Status != "active" {
			return nil, ErrTenantInactive
		}
	}
	if user.Status != "active" {
		return nil, ErrUserInactive
	}
	if user.LockedUntil != nil && user.LockedUntil.After(time.Now().UTC()) {
		return nil, ErrAccountLocked
	}
	if !utils.VerifyPassword(user.PasswordHash, in.Password) {
		_ = s.repo.RecordFailedLogin(ctx, user.TenantID, user.ID, maxFailedLoginAttempts, loginLockoutDuration)
		return nil, ErrInvalidCredentials
	}

	_ = s.repo.ResetLoginFailuresAndTouchLastLogin(ctx, user.TenantID, user.ID)
	return s.issueTokens(ctx, userTenant, user)
}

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

	return s.issueTokens(ctx, tenant, user)
}

func (s *AuthService) Logout(ctx context.Context, rawRefreshToken string) error {
	if strings.TrimSpace(rawRefreshToken) == "" {
		return nil
	}
	return s.repo.RevokeRefreshToken(ctx, utils.HashToken(rawRefreshToken))
}

func (s *AuthService) ChangePassword(ctx context.Context, tenantID, userID uuid.UUID, currentPassword, newPassword string) error {
	if currentPassword == "" || newPassword == "" {
		return ErrInvalidInput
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
	return s.repo.UpdatePasswordHashAndRevokeTokens(ctx, tenantID, userID, newHash)
}

// RequestPasswordReset generates a one-time reset token. In development it returns the raw token for testing.
func (s *AuthService) RequestPasswordReset(ctx context.Context, tenantDomain, email string) (devToken string, err error) {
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

	raw, hash, err := utils.GenerateRefreshToken()
	if err != nil {
		return "", err
	}
	if err := s.repo.SavePasswordResetToken(ctx, user.TenantID, user.ID, hash, time.Now().UTC().Add(passwordResetTTL)); err != nil {
		return "", err
	}

	if s.appEnv == "development" {
		log.Printf("[DEV] Password reset token for %s (%s): %s", email, domain, raw)
		return raw, nil
	}
	return "", nil
}

func (s *AuthService) ResetPassword(ctx context.Context, rawToken, newPassword string) error {
	rawToken = strings.TrimSpace(rawToken)
	if rawToken == "" {
		return ErrInvalidCredentials
	}
	if err := utils.ValidatePasswordStrength(newPassword); err != nil {
		return err
	}

	prt, err := s.repo.ConsumePasswordResetToken(ctx, utils.HashToken(rawToken))
	if err != nil {
		return ErrInvalidCredentials
	}

	newHash, err := utils.HashPassword(newPassword)
	if err != nil {
		return err
	}
	return s.repo.UpdatePasswordHashAndRevokeTokens(ctx, prt.TenantID, prt.UserID, newHash)
}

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

func (s *AuthService) ListTenants(ctx context.Context, rootTenantID uuid.UUID) ([]*models.Tenant, error) {
	return s.repo.ListTenantsInHierarchy(ctx, rootTenantID)
}

func (s *AuthService) CreateChildTenant(ctx context.Context, actorTenantID uuid.UUID, parentID *uuid.UUID, tenantType, name string) (*models.Tenant, error) {
	name = strings.TrimSpace(name)
	if name == "" || (tenantType != models.TenantTypeBusiness && tenantType != models.TenantTypeBranch) {
		return nil, ErrInvalidInput
	}

	effectiveParent := actorTenantID
	if parentID != nil {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, *parentID)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrForbiddenTenant
		}
		effectiveParent = *parentID
	}

	return s.repo.CreateChildTenant(ctx, effectiveParent, tenantType, name)
}

func (s *AuthService) ListUsers(ctx context.Context, actorTenantID uuid.UUID, targetTenantID *uuid.UUID) ([]*models.User, error) {
	effectiveTenant := actorTenantID
	if targetTenantID != nil {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, *targetTenantID)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrForbiddenTenant
		}
		effectiveTenant = *targetTenantID
	}
	return s.repo.ListUsers(ctx, effectiveTenant)
}

func (s *AuthService) CreateUser(ctx context.Context, actorRole string, actorTenantID uuid.UUID, in CreateUserInput) (*models.User, error) {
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

	targetTenant := actorTenantID
	if in.TargetTenantID != nil {
		allowed, err := s.repo.IsTenantDescendantOrSelf(ctx, actorTenantID, *in.TargetTenantID)
		if err != nil {
			return nil, err
		}
		if !allowed {
			return nil, ErrForbiddenTenant
		}
		targetTenant = *in.TargetTenantID
	}

	hash, err := utils.HashPassword(in.Password)
	if err != nil {
		return nil, err
	}
	return s.repo.CreateUser(ctx, targetTenant, email, hash, in.Role)
}

func (s *AuthService) UpdateUserStatus(ctx context.Context, actorRole string, actorTenantID, targetUserID uuid.UUID, status string) (*models.User, error) {
	if status != "active" && status != "inactive" {
		return nil, ErrInvalidInput
	}

	target, err := s.repo.FindUserByIDInHierarchy(ctx, actorTenantID, targetUserID)
	if err != nil {
		return nil, err
	}
	if !models.CanManageRole(actorRole, target.Role) {
		return nil, ErrForbiddenRole
	}

	return s.repo.UpdateUserStatus(ctx, target.TenantID, targetUserID, status)
}

func (s *AuthService) issueTokens(ctx context.Context, tenant *models.Tenant, user *models.User) (*AuthTokensResponse, error) {
	perms := models.PermissionsForRole(user.Role)
	accessToken, err := s.jwtMgr.SignAccessToken(user.ID, tenant.ID, user.Email, user.Role, perms)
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
