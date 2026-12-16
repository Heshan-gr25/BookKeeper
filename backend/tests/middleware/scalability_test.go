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

type invalidationRaceChecker struct {
	calls       atomic.Int32
	active      atomic.Bool
	firstLookup chan struct{}
	release     chan struct{}
}

func (s *invalidationRaceChecker) IsWriteAllowed(_ context.Context, _ uuid.UUID) (bool, error) {
	if s.calls.Add(1) == 1 {
		close(s.firstLookup)
		<-s.release
	}
	return s.active.Load(), nil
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

func TestCachedSubscriptionCheckerDoesNotReturnStaleDecisionAfterInvalidation(t *testing.T) {
	stub := &invalidationRaceChecker{
		firstLookup: make(chan struct{}),
		release:     make(chan struct{}),
	}
	stub.active.Store(true)
	cached := middleware.NewCachedSubscriptionChecker(stub, time.Minute)
	tenantID := uuid.New()
	result := make(chan bool, 1)
	errs := make(chan error, 1)

	go func() {
		active, err := cached.IsWriteAllowed(context.Background(), tenantID)
		result <- active
		errs <- err
	}()

	select {
	case <-stub.firstLookup:
	case <-time.After(time.Second):
		t.Fatal("subscription lookup did not start")
	}

	stub.active.Store(false)
	cached.Invalidate(tenantID)
	close(stub.release)

	select {
	case active := <-result:
		if err := <-errs; err != nil {
			t.Fatalf("check subscription: %v", err)
		}
		if active {
			t.Fatal("returned stale write allowance after cache invalidation")
		}
	case <-time.After(time.Second):
		t.Fatal("subscription check did not finish")
	}

	if got := stub.calls.Load(); got != 2 {
		t.Fatalf("expected a fresh lookup after invalidation, got %d calls", got)
	}
}
