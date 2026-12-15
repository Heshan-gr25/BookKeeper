package middleware

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// RateLimitStore tracks request timestamps per client inside a moving window.
// Implementations must be safe for concurrent use.
type RateLimitStore interface {
	Allow(ctx context.Context, key string, limit int, window time.Duration) bool
}

// MemoryRateLimitStore is an in-process fixed-window counter suitable for a single
// API replica. Swap in a Redis-backed store when running multiple replicas.
type MemoryRateLimitStore struct {
	mu     sync.Mutex
	hits   map[string][]time.Time
	lastGC time.Time
}

func NewMemoryRateLimitStore() *MemoryRateLimitStore {
	return &MemoryRateLimitStore{
		hits:   make(map[string][]time.Time),
		lastGC: time.Now(),
	}
}

// Allow records a request and reports whether the key is still within its limit.
func (s *MemoryRateLimitStore) Allow(_ context.Context, key string, limit int, window time.Duration) bool {
	if limit <= 0 {
		return true
	}

	now := time.Now()
	cutoff := now.Add(-window)

	s.mu.Lock()
	defer s.mu.Unlock()

	kept := s.hits[key][:0]
	for _, hit := range s.hits[key] {
		if hit.After(cutoff) {
			kept = append(kept, hit)
		}
	}
	if len(kept) >= limit {
		s.hits[key] = kept
		return false
	}

	s.hits[key] = append(kept, now)

	// Drop stale keys occasionally so the map does not grow without bound.
	if now.Sub(s.lastGC) > 10*time.Minute {
		for candidate, timestamps := range s.hits {
			if len(timestamps) == 0 || timestamps[len(timestamps)-1].Before(cutoff) {
				delete(s.hits, candidate)
			}
		}
		s.lastGC = now
	}
	return true
}

// RateLimit rejects requests that exceed limit per window for the calling client IP.
func RateLimit(store RateLimitStore, limit int, window time.Duration) func(http.Handler) http.Handler {
	if store == nil || limit <= 0 || window <= 0 {
		return func(next http.Handler) http.Handler { return next }
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !store.Allow(r.Context(), clientIP(r), limit, window) {
				w.Header().Set("Content-Type", "application/json")
				w.Header().Set("Retry-After", strconv.Itoa(int(window.Seconds())))
				w.WriteHeader(http.StatusTooManyRequests)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "too many requests, please try again later"})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func clientIP(r *http.Request) string {
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	if r.RemoteAddr == "" {
		return "unknown"
	}
	return r.RemoteAddr
}
