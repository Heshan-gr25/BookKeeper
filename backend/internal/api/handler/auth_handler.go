package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

const MaxRequestBodyBytes = 1 << 20 // 1 MiB

// AuthHandler exposes HTTP endpoints for authentication, tenant hierarchy, and user management.
type AuthHandler struct {
	authService *service.AuthService
}

func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, MaxRequestBodyBytes)
	dec := json.NewDecoder(r.Body)
	return dec.Decode(dst)
}

func NewAuthHandler(authService *service.AuthService) *AuthHandler {
	return &AuthHandler{authService: authService}
}

// Register handles POST /api/v1/auth/register to create a new Firm and its initial firm_admin.
func (h *AuthHandler) Register(w http.ResponseWriter, r *http.Request) {
	var in service.RegisterInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	resp, err := h.authService.Register(r.Context(), in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

// Login handles POST /api/v1/auth/login and returns an RS256 access token + HttpOnly refresh cookie.
func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var in service.LoginInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	scope, err := authScopeFromRequest(r, true)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid authentication scope"})
		return
	}

	resp, err := h.authService.Login(r.Context(), in)
	if err != nil {
		if errors.Is(err, service.ErrMFARequired) {
			writeJSON(w, http.StatusForbidden, map[string]any{
				"error":        err.Error(),
				"mfa_required": true,
			})
			return
		}
		HandleServiceError(w, err)
		return
	}
	setRefreshCookie(w, r, scope, resp.RefreshToken)
	writeJSON(w, http.StatusOK, resp)
}

// Refresh handles POST /api/v1/auth/refresh, rotating the scope-specific HttpOnly refresh cookie.
func (h *AuthHandler) Refresh(w http.ResponseWriter, r *http.Request) {
	scope, err := authScopeFromRequest(r, false)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid authentication scope"})
		return
	}
	rawToken := readRefreshCookie(r, scope)
	if rawToken == "" {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "missing refresh token"})
		return
	}

	resp, err := h.authService.Refresh(r.Context(), rawToken)
	if err != nil {
		// A stale concurrent refresh must not clear a cookie rotated by another request.
		HandleServiceError(w, err)
		return
	}
	setRefreshCookie(w, r, scope, resp.RefreshToken)
	writeJSON(w, http.StatusOK, resp)
}

// Logout handles POST /api/v1/auth/logout and revokes the scope-specific refresh cookie.
func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	scope, err := authScopeFromRequest(r, false)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid authentication scope"})
		return
	}

	rawToken := readRefreshCookie(r, scope)
	if err := h.authService.Logout(r.Context(), rawToken); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to logout"})
		return
	}
	clearRefreshCookie(w, r, scope)
	writeJSON(w, http.StatusOK, map[string]string{"status": "logged_out"})
}

// ChangePassword handles POST /api/v1/auth/change-password for authenticated users.
func (h *AuthHandler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var body struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	if err := h.authService.ChangePassword(r.Context(), ac.TenantID, ac.UserID, body.CurrentPassword, body.NewPassword); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "password_updated"})
}

// ForgotPassword handles POST /api/v1/auth/forgot-password without revealing whether an email exists.
func (h *AuthHandler) ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		TenantDomain string `json:"tenant_domain"`
		Email        string `json:"email"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	manualToken, err := h.authService.RequestPasswordReset(r.Context(), body.TenantDomain, body.Email)
	if err != nil {
		HandleServiceError(w, err)
		return
	}

	resp := map[string]string{"message": "if the account exists, a password reset link has been sent"}
	if manualToken != "" {
		// Development-only fallback: delivery failed and APP_ENV=development, so hand the token back
		// so the flow can be completed without email. Never reachable in production.
		resp["delivery"] = "manual"
		resp["token"] = manualToken
	}

	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, resp)
}

// ResetPassword handles POST /api/v1/auth/reset-password using a one-time reset token.
func (h *AuthHandler) ResetPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Token       string `json:"token"`
		NewPassword string `json:"new_password"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	if err := h.authService.ResetPassword(r.Context(), body.Token, body.NewPassword); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "password_reset"})
}

// Me handles GET /api/v1/auth/me and returns the current user's profile and tenant.
func (h *AuthHandler) Me(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	user, tenant, err := h.authService.GetProfile(r.Context(), ac.TenantID, ac.UserID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user":   user,
		"tenant": tenant,
	})
}

// ListTenants handles GET /api/v1/tenants and returns the caller's tenant and all child businesses/branches.
func (h *AuthHandler) ListTenants(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	tenants, err := h.authService.ListTenants(r.Context(), ac.Role, ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tenants": tenants})
}

// CreateTenant handles POST /api/v1/tenants to add a child business or branch under the caller's hierarchy.
func (h *AuthHandler) CreateTenant(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var body struct {
		Type              string     `json:"type"`
		Name              string     `json:"name"`
		ParentID          *uuid.UUID `json:"parent_id,omitempty"`
		DefaultBranchName string     `json:"default_branch_name,omitempty"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	tenant, err := h.authService.CreateChildTenant(r.Context(), ac.UserID, ac.Email, ac.Role, ac.TenantID, body.ParentID, body.Type, body.Name, body.DefaultBranchName)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, tenant)
}

// ListUsers handles GET /api/v1/users (optional ?tenant_id= for a descendant branch).
func (h *AuthHandler) ListUsers(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var targetTenantID *uuid.UUID
	if raw := r.URL.Query().Get("tenant_id"); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant_id"})
			return
		}
		targetTenantID = &parsed
	}

	users, err := h.authService.ListUsers(r.Context(), ac.Role, ac.TenantID, targetTenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

// CreateUser handles POST /api/v1/users, enforcing role hierarchy and tenant scope.
func (h *AuthHandler) CreateUser(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in service.CreateUserInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	user, err := h.authService.CreateUser(r.Context(), ac.UserID, ac.Email, ac.Role, ac.TenantID, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	deliverCreatedInvitation(w, user)
	writeJSON(w, http.StatusCreated, user)
}

// UpdateUserStatus handles PATCH /api/v1/users/{id}/status to activate or deactivate a user.
func (h *AuthHandler) UpdateUserStatus(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	userID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid user id"})
		return
	}

	var body struct {
		Status string `json:"status"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	user, err := h.authService.UpdateUserStatus(r.Context(), ac.UserID, ac.Email, ac.Role, ac.TenantID, userID, body.Status)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, user)
}

// UpdateUserRole handles PATCH /api/v1/users/{id}/role to reassign a staff member's RBAC role.
func (h *AuthHandler) UpdateUserRole(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	userID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid user id"})
		return
	}
	var body struct {
		Role string `json:"role"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	user, err := h.authService.UpdateUserRole(r.Context(), ac.UserID, ac.Email, ac.Role, ac.TenantID, userID, body.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, user)
}

// UpdateTenant handles PATCH /api/v1/tenants/{id} to update a tenant's name or settings metadata.
func (h *AuthHandler) UpdateTenant(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	tenantID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant id"})
		return
	}
	var body struct {
		Name     string         `json:"name"`
		Metadata map[string]any `json:"metadata,omitempty"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	tenant, err := h.authService.UpdateTenant(r.Context(), ac.UserID, ac.Email, ac.Role, ac.TenantID, tenantID, body.Name, body.Metadata)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, tenant)
}

// UpdateTenantStatus handles PATCH /api/v1/tenants/{id}/status to activate, deactivate, or suspend a tenant.
func (h *AuthHandler) UpdateTenantStatus(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	tenantID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant id"})
		return
	}
	var body struct {
		Status string `json:"status"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	tenant, err := h.authService.UpdateTenantStatus(r.Context(), ac.UserID, ac.Email, ac.Role, ac.TenantID, tenantID, body.Status)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, tenant)
}

// AdminListFirms handles GET /api/v1/admin/firms for Product Owner platform overview.
func (h *AuthHandler) AdminListFirms(w http.ResponseWriter, r *http.Request) {
	firms, err := h.authService.ListAllFirms(r.Context())
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if firms == nil {
		writeJSON(w, http.StatusOK, map[string]any{"firms": []any{}})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"firms": firms})
}

// AdminCreateFirm handles POST /api/v1/admin/firms so only the Product Owner can onboard a new Firm + initial firm_admin.
func (h *AuthHandler) AdminCreateFirm(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in service.RegisterInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	tenant, user, err := h.authService.AdminCreateFirm(r.Context(), ac.UserID, ac.Email, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"tenant": tenant,
		"user":   user,
	})
}

// AdminUpdateFirmQuotas handles PATCH /api/v1/admin/firms/{id}/quotas.
func (h *AuthHandler) AdminUpdateFirmQuotas(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	firmID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid firm id"})
		return
	}
	var req struct {
		MaxBusinesses *int `json:"max_businesses"`
		MaxBranches   *int `json:"max_branches"`
		MaxUsers      *int `json:"max_users"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}
	if err := h.authService.AdminUpdateFirmQuotas(r.Context(), ac.UserID, ac.Email, ac.Role, firmID, req.MaxBusinesses, req.MaxBranches, req.MaxUsers); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "updated"})
}

// AdminListUsers handles GET /api/v1/admin/users for Product Owner user status monitoring.
func (h *AuthHandler) AdminListUsers(w http.ResponseWriter, r *http.Request) {
	users, err := h.authService.ListAllPlatformUsers(r.Context())
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if users == nil {
		writeJSON(w, http.StatusOK, map[string]any{"users": []any{}})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

// AdminCreateUser handles POST /api/v1/admin/users for Product Owner user creation in any firm.
func (h *AuthHandler) AdminCreateUser(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req struct {
		SendInvitation bool      `json:"send_invitation"`
		TenantID       uuid.UUID `json:"tenant_id"`
		Email          string    `json:"email"`
		Password       string    `json:"password"`
		Role           string    `json:"role"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	user, err := h.authService.AdminCreateUser(r.Context(), claims.UserID, claims.Email, claims.Role, req.TenantID, req.Email, req.Password, req.Role, req.SendInvitation)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	deliverCreatedInvitation(w, user)
	writeJSON(w, http.StatusCreated, map[string]any{"user": user})
}

// ApprovalBranch resolves scope before subscription checks and only for approval routes.
func (h *AuthHandler) ApprovalBranch(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Has("branch_id") {
			ac, ok := middleware.FromContext(r.Context())
			id, err := uuid.Parse(r.URL.Query().Get("branch_id"))
			if !ok || err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid branch"})
				return
			}
			if err = h.authService.CheckApprovalBranch(r.Context(), ac.TenantID, id, ac.Role); err != nil {
				HandleServiceError(w, err)
				return
			}
			scoped := *ac
			scoped.TenantID = id
			r = r.WithContext(middleware.WithAuthContext(r.Context(), &scoped))
		}
		next.ServeHTTP(w, r)
	})
}

func deliverCreatedInvitation(w http.ResponseWriter, user *models.User) {
	if user.CreationToken == "" {
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if service.SendInvitation(user.Email, user.CreationToken) {
		user.Invitation = map[string]string{"delivery": "sent"}
	} else {
		user.Invitation = map[string]string{"delivery": "manual", "token": user.CreationToken}
	}
	user.CreationToken = ""
}

// AdminResetUserPassword handles POST /api/v1/admin/users/{id}/reset-password.
func (h *AuthHandler) AdminResetUserPassword(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid user id"})
		return
	}
	var req struct {
		NewPassword string `json:"new_password"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	if err := h.authService.AdminResetUserPassword(r.Context(), claims.UserID, claims.TenantID, claims.Email, claims.Role, targetID, req.NewPassword); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "password_reset"})
}

// ResetUserPassword handles POST /api/v1/users/{id}/reset-password for Firm Admins, Business Owners, and Branch Admins.
func (h *AuthHandler) ResetUserPassword(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid user id"})
		return
	}
	var req struct {
		NewPassword string `json:"new_password"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	if err := h.authService.TenantResetUserPassword(r.Context(), claims.UserID, claims.TenantID, claims.Email, claims.Role, targetID, req.NewPassword); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "password_reset"})
}

// ReassignUserTenant handles PATCH /api/v1/users/{id}/tenant to move a user to another branch/business within scope.
func (h *AuthHandler) ReassignUserTenant(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid user id"})
		return
	}
	var req struct {
		Role     string    `json:"role"`
		TenantID uuid.UUID `json:"tenant_id"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	if err := h.authService.TenantReassignUserBranch(r.Context(), claims.UserID, claims.TenantID, claims.Email, claims.Role, targetID, req.TenantID, req.Role); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "tenant_reassigned"})
}

const (
	authScopeHeader            = "X-Auth-Scope"
	workspaceRefreshCookieName = "bk_workspace_refresh_token"
	adminRefreshCookieName     = "bk_admin_refresh_token"
)

func authScopeFromRequest(r *http.Request, defaultWorkspace bool) (string, error) {
	scope := strings.TrimSpace(r.Header.Get(authScopeHeader))
	if scope == "" && defaultWorkspace {
		scope = "workspace"
	}
	if scope != "workspace" && scope != "admin" {
		return "", errors.New("invalid authentication scope")
	}
	return scope, nil
}

func cookieNameForScope(scope string) string {
	if scope == "admin" {
		return adminRefreshCookieName
	}
	return workspaceRefreshCookieName
}

func setRefreshCookie(w http.ResponseWriter, r *http.Request, scope, token string) {
	if token == "" {
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     cookieNameForScope(scope),
		Value:    token,
		Path:     "/api/v1/auth",
		HttpOnly: true,
		Secure:   r.TLS != nil || strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")), "https"),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   30 * 24 * 3600,
	})
}

func readRefreshCookie(r *http.Request, scope string) string {
	c, err := r.Cookie(cookieNameForScope(scope))
	if err != nil {
		return ""
	}
	return c.Value
}

func clearRefreshCookie(w http.ResponseWriter, r *http.Request, scope string) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieNameForScope(scope),
		Value:    "",
		Path:     "/api/v1/auth",
		HttpOnly: true,
		Secure:   r.TLS != nil || strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")), "https"),
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
}

// ListSessions handles GET /api/v1/auth/sessions for the authenticated user.
func (h *AuthHandler) ListSessions(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	sessions, err := h.authService.ListActiveSessions(r.Context(), claims.UserID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if sessions == nil {
		sessions = []repository.ActiveSession{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"sessions": sessions})
}

// RevokeSession handles DELETE /api/v1/auth/sessions/{id}.
func (h *AuthHandler) RevokeSession(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	sessionID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid session id"})
		return
	}
	if err := h.authService.RevokeSession(r.Context(), claims.UserID, sessionID); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "session_revoked"})
}

// LogoutAll handles POST /api/v1/auth/logout-all to sign out all devices.
func (h *AuthHandler) LogoutAll(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	scope, err := authScopeFromRequest(r, false)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid authentication scope"})
		return
	}
	if err := h.authService.LogoutAllDevices(r.Context(), claims.TenantID, claims.UserID, claims.Email, claims.Role); err != nil {
		HandleServiceError(w, err)
		return
	}
	clearRefreshCookie(w, r, scope)
	writeJSON(w, http.StatusOK, map[string]string{"status": "logged_out_all"})
}

// CancelInvitation handles DELETE /api/v1/users/{id}/invite.
func (h *AuthHandler) CancelInvitation(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid user id"})
		return
	}
	if err := h.authService.CancelInvitation(r.Context(), claims.UserID, claims.TenantID, claims.Email, claims.Role, targetID); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "invitation_cancelled"})
}

// SetupMFA handles POST /api/v1/auth/mfa/setup.
func (h *AuthHandler) SetupMFA(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req struct {
		CurrentPassword string `json:"current_password"`
		Code            string `json:"code"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		_ = DecodeJSON(w, r, &req)
	}
	secret, uri, err := h.authService.SetupMFA(r.Context(), claims.TenantID, claims.UserID, claims.Email, req.CurrentPassword, req.Code)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"secret": secret, "otpauth_uri": uri})
}

// EnableMFA handles POST /api/v1/auth/mfa/enable.
func (h *AuthHandler) EnableMFA(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req struct {
		Code string `json:"code"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	if err := h.authService.EnableMFA(r.Context(), claims.TenantID, claims.UserID, claims.Email, claims.Role, req.Code); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "mfa_enabled"})
}

// DisableMFA handles POST /api/v1/auth/mfa/disable (requires current_password and TOTP code verification).
func (h *AuthHandler) DisableMFA(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req struct {
		CurrentPassword string `json:"current_password"`
		Code            string `json:"code"`
	}
	if err := DecodeJSON(w, r, &req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "current_password and code are required"})
		return
	}
	if err := h.authService.DisableMFA(r.Context(), claims.TenantID, claims.UserID, claims.Email, claims.Role, req.CurrentPassword, req.Code); err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "mfa_disabled"})
}

// ListMemberships handles GET /api/v1/auth/memberships for multi-branch users.
func (h *AuthHandler) ListMemberships(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	memberships, err := h.authService.ListUserMemberships(r.Context(), claims.UserID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if memberships == nil {
		memberships = []repository.UserMembership{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"memberships": memberships})
}

func HandleServiceError(w http.ResponseWriter, err error) {
	var creditLimitErr *models.InvoiceCreditLimitError
	if errors.As(err, &creditLimitErr) {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":   "VALIDATION_ERROR",
			"message": creditLimitErr.Error(),
			"details": map[string]any{
				"credit_limit":        creditLimitErr.CreditLimit,
				"current_outstanding": creditLimitErr.CurrentOutstanding,
				"proposed_total":      creditLimitErr.ProposedTotal,
				"available_credit":    creditLimitErr.AvailableCredit,
			},
		})
		return
	}
	switch {
	case errors.Is(err, service.ErrUnsupportedApprovalEntity):
		writeJSON(w, http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	case errors.Is(err, service.ErrInvalidInput),
		errors.Is(err, service.ErrDiscountExceedsCap),
		errors.Is(err, service.ErrPasswordUnchanged),
		errors.Is(err, utils.ErrWeakPassword),
		errors.Is(err, utils.ErrPasswordTooLong),
		errors.Is(err, models.ErrInvalidJournalEntry),
		errors.Is(err, models.ErrInvalidCustomer),
		errors.Is(err, models.ErrInvalidInvoice),
		errors.Is(err, models.ErrInvalidTransaction):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
	case errors.Is(err, service.ErrInvalidCredentials):
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": err.Error()})
	case errors.Is(err, service.ErrTenantInactive),
		errors.Is(err, service.ErrUserInactive),
		errors.Is(err, service.ErrForbiddenRole),
		errors.Is(err, service.ErrForbiddenTenant),
		errors.Is(err, service.ErrSelfApproval),
		errors.Is(err, service.ErrAccountingForbidden):
		writeJSON(w, http.StatusForbidden, map[string]string{"error": err.Error()})
	case errors.Is(err, repository.ErrNotFound):
		writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
	case errors.Is(err, repository.ErrInvoiceNotDraft),
		errors.Is(err, repository.ErrInvoiceNotOpen),
		errors.Is(err, repository.ErrPaymentExceedsBalance):
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error()})
	case errors.Is(err, repository.ErrConflict):
		writeJSON(w, http.StatusConflict, map[string]string{"error": "reference or resource already exists; check the register before retrying"})
	case errors.Is(err, service.ErrChequeRegisterRequired), errors.Is(err, repository.ErrFinancialOperation), errors.Is(err, repository.ErrCashOpeningUnresolved), errors.Is(err, repository.ErrCashEntriesUnposted):
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error()})
	case errors.Is(err, repository.ErrReceiptDayLocked), errors.Is(err, repository.ErrReceiptPeriodLocked), errors.Is(err, repository.ErrReceiptAccountNotConfigured):
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error()})
	case errors.Is(err, service.ErrInvalidTransition),
		errors.Is(err, service.ErrInvalidJournalState):
		writeJSON(w, http.StatusConflict, map[string]string{"error": err.Error()})
	case errors.Is(err, service.ErrAccountLocked):
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": err.Error()})
	default:
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal server error"})
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func (h *AuthHandler) Invite(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		HandleServiceError(w, service.ErrInvalidInput)
		return
	}
	token, email, err := h.authService.Invite(r.Context(), ac.UserID, ac.TenantID, id, ac.Email, ac.Role)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if service.SendInvitation(email, token) {
		writeJSON(w, 200, map[string]string{"delivery": "sent"})
		return
	}
	writeJSON(w, 200, map[string]string{"delivery": "manual", "token": token})
}
