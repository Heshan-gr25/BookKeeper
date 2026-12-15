package middleware_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
)

func TestRateLimitBlocksAfterLimit(t *testing.T) {
	store := middleware.NewMemoryRateLimitStore()
	handler := middleware.RateLimit(store, 2, time.Minute)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
		req.RemoteAddr = "192.0.2.10:12345"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("request %d expected 200, got %d", i+1, rec.Code)
		}
	}

	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	req.RemoteAddr = "192.0.2.10:12345"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("3rd request expected 429, got %d", rec.Code)
	}
	if rec.Header().Get("X-RateLimit-Remaining") != "0" {
		t.Fatalf("expected X-RateLimit-Remaining=0, got %q", rec.Header().Get("X-RateLimit-Remaining"))
	}
}

type stubSubChecker struct {
	calls  atomic.Int32
	active bool
}

func (s *stubSubChecker) IsWriteAllowed(_ context.Context, _ uuid.UUID) (bool, error) {
	s.calls.Add(1)
	return s.active, nil
}

func TestCachedSubscriptionCheckerCachesAndInvalidates(t *testing.T) {
	stub := &stubSubChecker{active: true}
	cached := middleware.NewCachedSubscriptionChecker(stub, time.Minute)
	tenantID := uuid.New()
	descendantTenantID := uuid.New()

	for i := 0; i < 3; i++ {
		ok, err := cached.IsWriteAllowed(context.Background(), tenantID)
		if err != nil || !ok {
			t.Fatalf("expected active=true, err=nil; got %v, %v", ok, err)
		}
	}
	if got := stub.calls.Load(); got != 1 {
		t.Fatalf("expected 1 underlying DB call due to cache, got %d", got)
	}
	if ok, err := cached.IsWriteAllowed(context.Background(), descendantTenantID); err != nil || !ok {
		t.Fatalf("expected inherited tenant access to be active, got %v, %v", ok, err)
	}

	cached.Invalidate(tenantID)
	stub.active = false
	ok, err := cached.IsWriteAllowed(context.Background(), tenantID)
	if err != nil || ok {
		t.Fatalf("expected active=false after invalidate, got %v, %v", ok, err)
	}
	if got := stub.calls.Load(); got != 3 {
		t.Fatalf("expected 3 underlying DB calls after refreshing the changed tenant, got %d", got)
	}
	ok, err = cached.IsWriteAllowed(context.Background(), descendantTenantID)
	if err != nil || ok {
		t.Fatalf("expected inherited tenant access to refresh after invalidation, got %v, %v", ok, err)
	}
	if got := stub.calls.Load(); got != 4 {
		t.Fatalf("expected 4 underlying DB calls after refreshing inherited access, got %d", got)
	}
}
