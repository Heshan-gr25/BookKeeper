package middleware

import (
	"context"
	"net/http"

	"github.com/google/uuid"
)

// SubscriptionChecker checks whether a tenant has an active subscription allowing write operations.
type SubscriptionChecker interface {
	IsWriteAllowed(ctx context.Context, tenantID uuid.UUID) (bool, error)
}

// RequireActiveSubscription enforces read-only mode when a branch's subscription has expired.
// Safe read methods (GET, HEAD, OPTIONS) always pass; mutating requests return 402 Payment Required.
func RequireActiveSubscription(checker SubscriptionChecker) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
				next.ServeHTTP(w, r)
				return
			}

			ac, ok := FromContext(r.Context())
			if !ok {
				writeAuthError(w, http.StatusUnauthorized, "authentication required")
				return
			}
			// Platform Product Owners are never blocked by tenant subscription expiry.
			if ac.Role == "product_owner" {
				next.ServeHTTP(w, r)
				return
			}

			allowed, err := checker.IsWriteAllowed(r.Context(), ac.TenantID)
			if err != nil {
				writeAuthError(w, http.StatusInternalServerError, "failed to verify subscription status")
				return
			}
			if !allowed {
				writeAuthError(w, http.StatusPaymentRequired, "subscription expired: branch is in read-only mode")
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}
