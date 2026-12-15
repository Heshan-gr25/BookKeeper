package middleware

import (
	"net/http"
	"strings"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// RequireRoles allows the request to proceed only if the authenticated user's role is in allowed.
// Must be chained after Authenticate.
func RequireRoles(allowed ...string) func(http.Handler) http.Handler {
	roleSet := make(map[string]struct{}, len(allowed))
	for _, r := range allowed {
		roleSet[r] = struct{}{}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// 401 if Authenticate middleware was not run or failed to attach AuthContext.
			ac, ok := FromContext(r.Context())
			if !ok {
				writeAuthError(w, http.StatusUnauthorized, "authentication required")
				return
			}
			// 403 if the user is logged in, but their role is not in the allowed list.
			if _, permitted := roleSet[ac.Role]; !permitted {
				writeAuthError(w, http.StatusForbidden, "insufficient role permissions")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequirePermission allows the request only if the authenticated user's role grants permission.
// Must be chained after Authenticate.
func RequirePermission(permission string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			// 401 if unauthenticated; 403 if the user's role does not grant `permission` in models.rolePermissions.
			ac, ok := FromContext(r.Context())
			if !ok {
				writeAuthError(w, http.StatusUnauthorized, "authentication required")
				return
			}
			if !models.HasPermission(ac.Role, permission) {
				writeAuthError(w, http.StatusForbidden, "missing required permission: "+permission)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireAnyPermission allows the request if the authenticated user's role grants at least one listed permission.
// Must be chained after Authenticate.
func RequireAnyPermission(permissions ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ac, ok := FromContext(r.Context())
			if !ok {
				writeAuthError(w, http.StatusUnauthorized, "authentication required")
				return
			}
			for _, perm := range permissions {
				if models.HasPermission(ac.Role, perm) {
					next.ServeHTTP(w, r)
					return
				}
			}
			writeAuthError(w, http.StatusForbidden, "missing required permission")
		})
	}
}

// RequirePasswordChangeComplete blocks protected routes until the user's temporary password is changed.
func RequirePasswordChangeComplete(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ac, ok := FromContext(r.Context())
		if !ok {
			writeAuthError(w, http.StatusUnauthorized, "authentication required")
			return
		}
		if !ac.MustChangePassword || isPasswordSetupRoute(r.Method, r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		writeAuthError(w, http.StatusForbidden, "password change required")
	})
}

func isPasswordSetupRoute(method, path string) bool {
	switch {
	case method == http.MethodGet && (path == "/api/v1/auth/me" || path == "/api/v1/auth/sessions" || path == "/api/v1/auth/memberships"):
		return true
	case method == http.MethodPost && (path == "/api/v1/auth/change-password" || path == "/api/v1/auth/logout" || path == "/api/v1/auth/logout-all"):
		return true
	case method == http.MethodDelete && strings.HasPrefix(path, "/api/v1/auth/sessions/"):
		sessionID := strings.TrimPrefix(path, "/api/v1/auth/sessions/")
		return sessionID != "" && !strings.Contains(sessionID, "/")
	default:
		return false
	}
}
