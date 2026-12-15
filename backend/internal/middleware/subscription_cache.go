package middleware

import (
	"context"
	"sync"
	"time"

	"github.com/google/uuid"
)

type cachedSubEntry struct {
	active    bool
	expiresAt time.Time
}

// CachedSubscriptionChecker wraps a SubscriptionChecker with a short in-memory TTL cache
// to avoid hitting PostgreSQL on every mutating API request.
type CachedSubscriptionChecker struct {
	inner SubscriptionChecker
	ttl   time.Duration

	mu      sync.RWMutex
	entries map[uuid.UUID]cachedSubEntry
}

// NewCachedSubscriptionChecker wraps inner with a TTL cache (default 30s).
func NewCachedSubscriptionChecker(inner SubscriptionChecker, ttl time.Duration) *CachedSubscriptionChecker {
	if ttl <= 0 {
		ttl = 30 * time.Second
	}
	return &CachedSubscriptionChecker{
		inner:   inner,
		ttl:     ttl,
		entries: make(map[uuid.UUID]cachedSubEntry),
	}
}

func (c *CachedSubscriptionChecker) IsWriteAllowed(ctx context.Context, tenantID uuid.UUID) (bool, error) {
	now := time.Now()
	c.mu.RLock()
	entry, ok := c.entries[tenantID]
	c.mu.RUnlock()
	if ok && now.Before(entry.expiresAt) {
		return entry.active, nil
	}

	active, err := c.inner.IsWriteAllowed(ctx, tenantID)
	if err != nil {
		return false, err
	}

	c.mu.Lock()
	c.entries[tenantID] = cachedSubEntry{active: active, expiresAt: now.Add(c.ttl)}
	c.mu.Unlock()
	return active, nil
}

// Invalidate evicts a tenant's cached subscription state (e.g., after renewal or suspension).
func (c *CachedSubscriptionChecker) Invalidate(tenantID uuid.UUID) {
	c.mu.Lock()
	delete(c.entries, tenantID)
	c.mu.Unlock()
}
