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

			// Derive permissions from the verified role, not from stale JWT permission claims.
			ac := &AuthContext{
				UserID:             claims.UserID,
				TenantID:           claims.TenantID,
				Email:              claims.Email,
				Role:               identity.Role,
				Permissions:        models.PermissionsForRole(identity.Role),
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
