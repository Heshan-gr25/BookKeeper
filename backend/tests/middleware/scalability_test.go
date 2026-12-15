package middleware_test

import (
	"context"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
)

func TestRateLimitBlocksAfterLimit(t *testing.T) {
	resetAt := time.Now().Add(10*time.Minute + 750*time.Millisecond)
	store := fixedRateLimitStore{resetAt: resetAt}
	handler := middleware.RateLimit(store, 2, time.Minute)(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		t.Fatal("rejected request reached downstream handler")
	}))

	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", nil)
	req.RemoteAddr = "192.0.2.10:12345"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("rejected request expected 429, got %d", rec.Code)
	}
	if got := rec.Header().Get("X-RateLimit-Limit"); got != "2" {
		t.Fatalf("X-RateLimit-Limit = %q, want %q", got, "2")
	}
	if rec.Header().Get("X-RateLimit-Remaining") != "0" {
		t.Fatalf("expected X-RateLimit-Remaining=0, got %q", rec.Header().Get("X-RateLimit-Remaining"))
	}
	if got := rec.Header().Get("X-RateLimit-Reset"); got != strconv.FormatInt(resetAt.Unix(), 10) {
		t.Fatalf("X-RateLimit-Reset = %q, want %q", got, strconv.FormatInt(resetAt.Unix(), 10))
	}
	wantRetryAfter := int(math.Ceil(time.Until(resetAt).Seconds()))
	retryAfter, err := strconv.Atoi(rec.Header().Get("Retry-After"))
	if err != nil || retryAfter != wantRetryAfter {
		t.Fatalf("Retry-After = %q, want rounded-up reset interval %d", rec.Header().Get("Retry-After"), wantRetryAfter)
	}
}

type fixedRateLimitStore struct {
	resetAt time.Time
}

func (s fixedRateLimitStore) Allow(_ string, _ int, _ time.Duration) (bool, int, time.Time) {
	return false, 0, s.resetAt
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

	for i := 0; i < 3; i++ {
		ok, err := cached.IsWriteAllowed(context.Background(), tenantID)
		if err != nil || !ok {
			t.Fatalf("expected active=true, err=nil; got %v, %v", ok, err)
		}
	}
	if got := stub.calls.Load(); got != 1 {
		t.Fatalf("expected 1 underlying DB call due to cache, got %d", got)
	}

	cached.Invalidate(tenantID)
	stub.active = false
	ok, err := cached.IsWriteAllowed(context.Background(), tenantID)
	if err != nil || ok {
		t.Fatalf("expected active=false after invalidate, got %v, %v", ok, err)
	}
	if got := stub.calls.Load(); got != 2 {
		t.Fatalf("expected 2 underlying DB calls after invalidate, got %d", got)
	}
}
