package models

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// PlatformAuditFilter limits the cross-firm security event query.
type PlatformAuditFilter struct {
	Actor, Firm, Event, Resource, Status, Country string
	From, Until                                   *time.Time
	Limit, Offset                                 int
}

// AuditLog represents an append-only security or business event.
type AuditLog struct {
	Country         string         `json:"country,omitempty"`
	PreviousCountry string         `json:"previous_country,omitempty"`
	TenantName      string         `json:"tenant_name,omitempty"`
	FirmName        string         `json:"firm_name,omitempty"`
	ID              uuid.UUID      `json:"id"`
	TenantID        uuid.UUID      `json:"tenant_id"`
	EventType       string         `json:"event_type"`
	ActorID         *uuid.UUID     `json:"actor_id,omitempty"`
	ActorEmail      string         `json:"actor_email"`
	ActorRole       string         `json:"actor_role"`
	ResourceType    string         `json:"resource_type"`
	ResourceID      string         `json:"resource_id"`
	Action          string         `json:"action"`
	Status          string         `json:"status"`
	IPAddress       string         `json:"ip_address,omitempty"`
	UserAgent       string         `json:"user_agent,omitempty"`
	BeforeJSON      map[string]any `json:"before,omitempty"`
	AfterJSON       map[string]any `json:"after,omitempty"`
	Metadata        map[string]any `json:"metadata,omitempty"`
	CreatedAt       time.Time      `json:"created_at"`
}

// AuditFilter controls pagination and filtering for GET /api/v1/audit-logs.
type AuditFilter struct {
	EventType    string
	ResourceType string
	Limit        int
	Offset       int
}

type auditClientKey struct{}

func WithAuditClient(ctx context.Context, ip, agent, country string) context.Context {
	return context.WithValue(ctx, auditClientKey{}, [3]string{ip, agent, country})
}
func (a *AuditLog) AttachClient(ctx context.Context) {
	if client, ok := ctx.Value(auditClientKey{}).([3]string); ok {
		a.IPAddress = client[0]
		a.UserAgent = client[1]
		if client[2] != "" && (a.EventType == "AUTH.LOGIN" || a.EventType == "AUTH.LOGIN_FAILED" || a.EventType == "AUTH.LOGIN_MFA_FAILED") {
			if a.Metadata == nil {
				a.Metadata = map[string]any{}
			}
			a.Metadata["login_country"] = client[2]
		}
	}
}
