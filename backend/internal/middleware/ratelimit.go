package middleware

import (
	"encoding/json"
	"math"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// RateLimitStore abstracts rate-limit counters so in-memory stores can be swapped for Redis.
type RateLimitStore interface {
	Allow(key string, limit int, window time.Duration) (allowed bool, remaining int, resetAt time.Time)
}

type rateBucket struct {
	count   int
	resetAt time.Time
}

// MemoryRateLimitStore is a concurrency-safe fixed-window in-memory rate limiter.
type MemoryRateLimitStore struct {
	mu      sync.Mutex
	buckets map[string]*rateBucket
	lastGC  time.Time
}

func NewMemoryRateLimitStore() *MemoryRateLimitStore {
	return &MemoryRateLimitStore{
		buckets: make(map[string]*rateBucket),
		lastGC:  time.Now(),
	}
}

func (s *MemoryRateLimitStore) Allow(key string, limit int, window time.Duration) (bool, int, time.Time) {
	now := time.Now()
	s.mu.Lock()
	defer s.mu.Unlock()

	if now.Sub(s.lastGC) > window {
		for k, b := range s.buckets {
			if now.After(b.resetAt) {
				delete(s.buckets, k)
			}
		}
		s.lastGC = now
	}

	b, ok := s.buckets[key]
	if !ok || now.After(b.resetAt) {
		b = &rateBucket{count: 0, resetAt: now.Add(window)}
		s.buckets[key] = b
	}
	if b.count >= limit {
		return false, 0, b.resetAt
	}
	b.count++
	return true, limit - b.count, b.resetAt
}

// RateLimit restricts requests per client IP within a fixed time window.
func RateLimit(store RateLimitStore, limit int, window time.Duration) func(http.Handler) http.Handler {
	if store == nil {
		store = NewMemoryRateLimitStore()
	}
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			host, _, err := net.SplitHostPort(r.RemoteAddr)
			if err != nil {
				host = r.RemoteAddr
			}
			key := r.URL.Path + "|" + host

			allowed, remaining, resetAt := store.Allow(key, limit, window)
			w.Header().Set("X-RateLimit-Limit", strconv.Itoa(limit))
			w.Header().Set("X-RateLimit-Remaining", strconv.Itoa(remaining))
			w.Header().Set("X-RateLimit-Reset", strconv.FormatInt(resetAt.Unix(), 10))

			if !allowed {
				retryAfter := int(math.Ceil(time.Until(resetAt).Seconds()))
				if retryAfter < 1 {
					retryAfter = 1
				}
				w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusTooManyRequests)
				_ = json.NewEncoder(w).Encode(map[string]string{
					"error": "too many requests, please try again shortly",
				})
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
