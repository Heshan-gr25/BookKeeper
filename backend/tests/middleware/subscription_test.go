package middleware_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
)

type stubSubscriptionChecker struct {
	allowed bool
}

func (s stubSubscriptionChecker) IsWriteAllowed(_ context.Context, _ uuid.UUID) (bool, error) {
	return s.allowed, nil
}

func TestRequireActiveSubscriptionMiddleware(t *testing.T) {
	okHandler := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	expiredMW := middleware.RequireActiveSubscription(stubSubscriptionChecker{allowed: false})(okHandler)

	// 1. GET (read-only) must still succeed when expired.
	reqGet := httptest.NewRequest(http.MethodGet, "/api/v1/approvals", nil)
	recGet := httptest.NewRecorder()
	expiredMW.ServeHTTP(recGet, reqGet)
	if recGet.Code != http.StatusOK {
		t.Fatalf("expected 200 for GET on expired branch, got %d", recGet.Code)
	}

	// 2. POST (mutating) must return 402 Payment Required when expired.
	ac := &middleware.AuthContext{UserID: uuid.New(), TenantID: uuid.New(), Role: "branch_admin"}
	reqPost := httptest.NewRequest(http.MethodPost, "/api/v1/approvals", nil)
	reqPost = reqPost.WithContext(middleware.WithAuthContext(reqPost.Context(), ac))
	recPost := httptest.NewRecorder()
	expiredMW.ServeHTTP(recPost, reqPost)
	if recPost.Code != http.StatusPaymentRequired {
		t.Fatalf("expected 402 for POST on expired branch, got %d", recPost.Code)
	}

	// 3. POST must succeed when subscription is active.
	activeMW := middleware.RequireActiveSubscription(stubSubscriptionChecker{allowed: true})(okHandler)
	recActive := httptest.NewRecorder()
	activeMW.ServeHTTP(recActive, reqPost)
	if recActive.Code != http.StatusOK {
		t.Fatalf("expected 200 for POST on active branch, got %d", recActive.Code)
	}
}
