package middleware

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

type ctxKey string

const authContextKey ctxKey = "auth_context"

// AuthContext holds the verified identity and tenant claims extracted from a JWT.
type AuthContext struct {
	UserID      uuid.UUID
	TenantID    uuid.UUID
	Email       string
	Role        string
	Permissions []string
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

// Authenticate validates the Bearer RS256 JWT on incoming requests and injects AuthContext into r.Context().
func Authenticate(jwtMgr *utils.JWTManager) func(http.Handler) http.Handler {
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

			// Step 3: Attach verified identity to r.Context() so RBAC middleware and handlers
			// can trust TenantID, UserID, and Role without re-parsing the token.
			ac := &AuthContext{
				UserID:      claims.UserID,
				TenantID:    claims.TenantID,
				Email:       claims.Email,
				Role:        claims.Role,
				Permissions: claims.Permissions,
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
