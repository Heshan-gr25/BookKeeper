package models

import (
	"time"

	"github.com/google/uuid"
)

// AuditLog represents an immutable, append-only record of a security or business action.
type AuditLog struct {
	ID           uuid.UUID      `json:"id"`
	TenantID     uuid.UUID      `json:"tenant_id"`
	EventType    string         `json:"event_type"`
	ActorID      *uuid.UUID     `json:"actor_id,omitempty"`
	ActorEmail   string         `json:"actor_email"`
	ActorRole    string         `json:"actor_role"`
	ResourceType string         `json:"resource_type"`
	ResourceID   string         `json:"resource_id"`
	Action       string         `json:"action"`
	Status       string         `json:"status"`
	IPAddress    string         `json:"ip_address,omitempty"`
	UserAgent    string         `json:"user_agent,omitempty"`
	BeforeJSON   map[string]any `json:"before,omitempty"`
	AfterJSON    map[string]any `json:"after,omitempty"`
	Metadata     map[string]any `json:"metadata,omitempty"`
	CreatedAt    time.Time      `json:"created_at"`
}

// AuditFilter controls pagination and filtering for GET /api/v1/audit-logs.
type AuditFilter struct {
	EventType    string
	ResourceType string
	Limit        int
	Offset       int
}
