package middleware

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

type ctxKey string

const authContextKey ctxKey = "auth_context"

// AuthContext holds the verified identity and tenant claims extracted from a JWT.
type AuthContext struct {
	UserID             uuid.UUID
	TenantID           uuid.UUID
	Email              string
	Role               string
	Permissions        []string
	MustChangePassword bool
}

type AccessIdentity = models.AccessIdentity

type AccessIdentityVerifier interface {
	VerifyAccessIdentity(ctx context.Context, userID, tenantID uuid.UUID, claimedRole string) (AccessIdentity, error)
}

// FromContext retrieves the authenticated user's claims from r.Context().
// Downstream handlers should always trust TenantID and UserID from here rather than request bodies.
func FromContext(ctx context.Context) (*AuthContext, bool) {
	val, ok := ctx.Value(authContextKey).(*AuthContext)
	return val, ok && val != nil
}

// HasPermission checks the effective permissions attached to AuthContext, falling back
// to static role defaults only when Permissions is nil (e.g. in unit tests).
// An explicit empty non-nil slice means all permissions were revoked.
func (ac *AuthContext) HasPermission(permission string) bool {
	if ac == nil {
		return false
	}
	// Audit access cannot be escalated through branch overrides or stale claims.
	if permission == models.PermAuditView && !models.HasPermission(ac.Role, permission) {
		return false
	}
	if ac.Permissions == nil {
		return models.HasPermission(ac.Role, permission)
	}
	for _, p := range ac.Permissions {
		if p == permission {
			return true
		}
	}
	return false
}

// ContextHasPermission checks effective branch permissions from ctx if present,
// falling back to static role defaults when called outside an HTTP request or when nil.
func ContextHasPermission(ctx context.Context, role, permission string) bool {
	if ac, ok := FromContext(ctx); ok && ac != nil && ac.Permissions != nil {
		return ac.HasPermission(permission)
	}
	return models.HasPermission(role, permission)
}

// WithAuthContext attaches an AuthContext to ctx (used by Authenticate and unit tests).
func WithAuthContext(ctx context.Context, ac *AuthContext) context.Context {
	return context.WithValue(ctx, authContextKey, ac)
}

// Authenticate validates the Bearer RS256 JWT and its current database identity.
func Authenticate(jwtMgr *utils.JWTManager, identityVerifier AccessIdentityVerifier) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// Step 1: Expect standard "Authorization: Bearer <jwt>" header.
			header := strings.TrimSpace(r.Header.Get("Authorization"))
			if !strings.HasPrefix(header, "Bearer ") {
				writeAuthError(w, http.StatusUnauthorized, "missing or invalid Authorization header")
				return
			}

			// Step 2: Verify the RS256 signature and expiration timestamp (`exp` claim).
			tokenStr := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
			claims, err := jwtMgr.VerifyAccessToken(tokenStr)
			if err != nil {
				writeAuthError(w, http.StatusUnauthorized, "invalid or expired token")
				return
			}

			if identityVerifier == nil {
				writeAuthError(w, http.StatusServiceUnavailable, "authentication identity verification is unavailable")
				return
			}
			identity, err := identityVerifier.VerifyAccessIdentity(r.Context(), claims.UserID, claims.TenantID, claims.Role)
			if errors.Is(err, models.ErrStaleAccessIdentity) {
				writeAuthError(w, http.StatusUnauthorized, "invalid or expired token")
				return
			}
			if err != nil {
				writeAuthError(w, http.StatusServiceUnavailable, "authentication identity could not be verified")
				return
			}
			if identity.Role != claims.Role || !models.IsValidRole(identity.Role) {
				writeAuthError(w, http.StatusUnauthorized, "invalid or expired token")
				return
			}
			if identity.Role != models.RoleProductOwner && identity.ActiveSessionID != "" && claims.SessionID != identity.ActiveSessionID {
				writeAuthError(w, http.StatusUnauthorized, "Your session ended because you signed in on another device.")
				return
			}

			// Derive effective permissions from the verified role + any branch capability overrides.
			// Only fall back to role defaults when Permissions is nil (unresolved); an explicit empty
			// slice means all permissions were revoked.
			perms := identity.Permissions
			if perms == nil {
				perms = models.PermissionsForRole(identity.Role)
			}
			ac := &AuthContext{
				UserID:             claims.UserID,
				TenantID:           claims.TenantID,
				Email:              claims.Email,
				Role:               identity.Role,
				Permissions:        perms,
				MustChangePassword: identity.MustChangePassword,
			}

			next.ServeHTTP(w, r.WithContext(WithAuthContext(r.Context(), ac)))
		})
	}
}

func writeAuthError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}
