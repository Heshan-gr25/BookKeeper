package middleware

import (
	"net/http"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

func RequireRoles(allowed ...string) func(http.Handler) http.Handler {
	roleSet := make(map[string]struct{}, len(allowed))
	for _, r := range allowed {
		roleSet[r] = struct{}{}
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ac, ok := FromContext(r.Context())
			if !ok {
				writeAuthError(w, http.StatusUnauthorized, "authentication required")
				return
			}
			if _, permitted := roleSet[ac.Role]; !permitted {
				writeAuthError(w, http.StatusForbidden, "insufficient role permissions")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func RequirePermission(permission string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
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
