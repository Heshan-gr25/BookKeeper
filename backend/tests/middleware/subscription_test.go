package middleware_test

import (
	"context"
	"errors"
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

type stubSubscriptionFeatureChecker struct {
	allowed  bool
	err      error
	tenantID uuid.UUID
	feature  string
	called   bool
}

func (s *stubSubscriptionFeatureChecker) HasFeature(_ context.Context, tenantID uuid.UUID, feature string) (bool, error) {
	s.called = true
	s.tenantID = tenantID
	s.feature = feature
	return s.allowed, s.err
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

func TestRequireSubscriptionFeatureMiddleware(t *testing.T) {
	tenantID := uuid.New()
	okHandler := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	for _, tc := range []struct {
		name          string
		authenticated bool
		allowed       bool
		err           error
		wantStatus    int
		wantCall      bool
	}{
		{name: "unauthenticated", wantStatus: http.StatusUnauthorized},
		{name: "feature denied", authenticated: true, wantStatus: http.StatusForbidden, wantCall: true},
		{name: "feature allowed", authenticated: true, allowed: true, wantStatus: http.StatusOK, wantCall: true},
		{name: "checker error", authenticated: true, err: errors.New("database unavailable"), wantStatus: http.StatusInternalServerError, wantCall: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			checker := &stubSubscriptionFeatureChecker{allowed: tc.allowed, err: tc.err}
			req := httptest.NewRequest(http.MethodGet, "/api/v1/approvals", nil)
			if tc.authenticated {
				ac := &middleware.AuthContext{UserID: uuid.New(), TenantID: tenantID, Role: "branch_admin"}
				req = req.WithContext(middleware.WithAuthContext(req.Context(), ac))
			}
			rec := httptest.NewRecorder()

			middleware.RequireSubscriptionFeature(checker, "approval_workflow")(okHandler).ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("feature middleware status = %d, want %d", rec.Code, tc.wantStatus)
			}
			if checker.called != tc.wantCall {
				t.Fatalf("feature checker called = %v, want %v", checker.called, tc.wantCall)
			}
			if tc.wantCall && (checker.tenantID != tenantID || checker.feature != "approval_workflow") {
				t.Fatalf("feature checker received tenant %s and feature %q", checker.tenantID, checker.feature)
			}
		})
	}
}
