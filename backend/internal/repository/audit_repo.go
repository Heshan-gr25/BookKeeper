package repository

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// AuditRepository persists and queries append-only audit trail entries inside RLS transactions.
type AuditRepository struct {
	db *database.DB
}

func NewAuditRepository(db *database.DB) *AuditRepository {
	return &AuditRepository{db: db}
}

// Append inserts a single immutable audit event into audit_logs.
func (r *AuditRepository) Append(ctx context.Context, entry *models.AuditLog) error {
	if entry == nil {
		return errors.New("audit entry is required")
	}
	return r.db.WithTenantTx(ctx, entry.TenantID, func(tx pgx.Tx) error {
		return appendAuditTx(ctx, tx, entry)
	})
}

func appendAuditTx(ctx context.Context, tx pgx.Tx, entry *models.AuditLog) error {
	entry.AttachClient(ctx)
	beforeBytes, err := marshalOptionalJSON(entry.BeforeJSON)
	if err != nil {
		return err
	}
	afterBytes, err := marshalOptionalJSON(entry.AfterJSON)
	if err != nil {
		return err
	}
	metaBytes, err := json.Marshal(entry.Metadata)
	if err != nil {
		return err
	}
	if len(metaBytes) == 0 || string(metaBytes) == "null" {
		metaBytes = []byte("{}")
	}
	return tx.QueryRow(ctx, `
		INSERT INTO audit_logs (
			tenant_id, event_type, actor_id, actor_email, actor_role,
			resource_type, resource_id, action, status,
			ip_address, user_agent, before_json, after_json, metadata
		)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
		RETURNING id, created_at
	`,
		entry.TenantID, entry.EventType, entry.ActorID, entry.ActorEmail, entry.ActorRole,
		entry.ResourceType, entry.ResourceID, entry.Action, entry.Status,
		entry.IPAddress, entry.UserAgent, beforeBytes, afterBytes, metaBytes,
	).Scan(&entry.ID, &entry.CreatedAt)
}

// List returns tenant-scoped audit logs ordered newest-first with optional filters.
func (r *AuditRepository) List(ctx context.Context, tenantID uuid.UUID, filter models.AuditFilter) ([]*models.AuditLog, error) {
	var logs []*models.AuditLog
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var err error
		logs, err = listAuditRows(ctx, tx, []uuid.UUID{tenantID}, filter)
		return err
	})
	return logs, err
}

// ListForTenants queries only tenant IDs resolved from the authenticated actor's hierarchy.
func (r *AuditRepository) ListForTenants(
	ctx context.Context,
	rootTenantID uuid.UUID,
	tenantIDs []uuid.UUID,
	filter models.AuditFilter,
) ([]*models.AuditLog, error) {
	if len(tenantIDs) == 0 {
		return nil, errors.New("audit tenant scope is required")
	}
	values := make([]string, 0, len(tenantIDs))
	for _, tenantID := range tenantIDs {
		if tenantID == uuid.Nil {
			return nil, errors.New("audit tenant scope contains an invalid tenant")
		}
		values = append(values, tenantID.String())
	}

	var logs []*models.AuditLog
	err := r.db.WithTenantTx(ctx, rootTenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('app.audit_tenant_ids', $1, true)", "{"+strings.Join(values, ",")+"}"); err != nil {
			return err
		}
		var err error
		logs, err = listAuditRows(ctx, tx, tenantIDs, filter)
		return err
	})
	return logs, err
}

func listAuditRows(
	ctx context.Context,
	tx pgx.Tx,
	tenantIDs []uuid.UUID,
	filter models.AuditFilter,
) ([]*models.AuditLog, error) {
	limit := filter.Limit
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	offset := filter.Offset
	if offset < 0 {
		offset = 0
	}

	query := `
			SELECT id, tenant_id, event_type, actor_id, actor_email, actor_role,
			       resource_type, resource_id, action, status,
			       ip_address, user_agent, before_json, after_json, metadata, created_at
			FROM audit_logs
			WHERE tenant_id = ANY($1)
			  AND ($2 = '' OR event_type = $2)
			  AND ($3 = '' OR resource_type = $3)
			ORDER BY created_at DESC
			LIMIT $4 OFFSET $5
	`
	rows, err := tx.Query(ctx, query, tenantIDs, filter.EventType, filter.ResourceType, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var logs []*models.AuditLog
	for rows.Next() {
		item := &models.AuditLog{}
		var beforeBytes, afterBytes, metaBytes []byte
		if err := rows.Scan(
			&item.ID, &item.TenantID, &item.EventType, &item.ActorID, &item.ActorEmail, &item.ActorRole,
			&item.ResourceType, &item.ResourceID, &item.Action, &item.Status,
			&item.IPAddress, &item.UserAgent, &beforeBytes, &afterBytes, &metaBytes, &item.CreatedAt,
		); err != nil {
			return nil, err
		}
		if len(beforeBytes) > 0 {
			_ = json.Unmarshal(beforeBytes, &item.BeforeJSON)
		}
		if len(afterBytes) > 0 {
			_ = json.Unmarshal(afterBytes, &item.AfterJSON)
		}
		if len(metaBytes) > 0 {
			_ = json.Unmarshal(metaBytes, &item.Metadata)
		}
		logs = append(logs, item)
	}
	return logs, rows.Err()
}

func marshalOptionalJSON(v map[string]any) ([]byte, error) {
	if len(v) == 0 {
		return nil, nil
	}
	return json.Marshal(v)
}

// PlatformEvents selects only display fields. Keep snapshots and metadata out of cross-firm responses.
func (r *AuditRepository) PlatformEvents(ctx context.Context, root uuid.UUID, f models.PlatformAuditFilter, emit func(models.AuditLog) error) error {
	rows, err := r.db.Pool.Query(ctx, `
 WITH RECURSIVE firms AS (
 SELECT id,name FROM tenants WHERE type='firm'
 UNION ALL SELECT t.id,f.name FROM tenants t JOIN firms f ON t.parent_id=f.id WHERE t.type<>'firm'
 )
 SELECT a.id,a.tenant_id,t.name,coalesce(f.name,''),a.event_type,a.actor_id,a.actor_email,a.actor_role,
 a.resource_type,a.resource_id,a.action,a.status,a.ip_address,a.user_agent,a.created_at,
 coalesce(a.metadata->>'login_country',''),
 CASE WHEN a.metadata ? 'login_country' THEN coalesce((
 SELECT prev.metadata->>'login_country' FROM audit_logs prev
 WHERE prev.actor_id=a.actor_id AND prev.event_type='AUTH.LOGIN' AND prev.status='success'
 AND prev.created_at<a.created_at AND prev.metadata ? 'login_country'
 ORDER BY prev.created_at DESC,prev.id DESC LIMIT 1),'') ELSE '' END
 FROM audit_logs a JOIN tenants t ON t.id=a.tenant_id LEFT JOIN firms f ON f.id=t.id
 WHERE EXISTS(SELECT 1 FROM tenants WHERE id=$1 AND type='owner')
 AND strpos(lower(a.actor_email || ' ' || coalesce(a.actor_id::text,'')),lower($2))>0
 AND strpos(lower(t.name || ' ' || coalesce(f.name,'') || ' ' || coalesce(t.domain,'') || ' ' || t.id::text),lower($3))>0
 AND strpos(lower(a.event_type),lower($4))>0
 AND ($5='' OR lower(a.resource_type)=lower($5))
 AND ($6='' OR a.status=$6)
 AND ($7::timestamptz IS NULL OR a.created_at >= $7)
 AND ($8::timestamptz IS NULL OR a.created_at < $8)
 AND ($11='' OR a.metadata->>'login_country'=$11)
 ORDER BY a.created_at DESC,a.id DESC LIMIT NULLIF($9::int,0) OFFSET $10`,
		root, f.Actor, f.Firm, f.Event, f.Resource, f.Status, f.From, f.Until, f.Limit, f.Offset, f.Country)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var a models.AuditLog
		if err := rows.Scan(&a.ID, &a.TenantID, &a.TenantName, &a.FirmName, &a.EventType, &a.ActorID, &a.ActorEmail, &a.ActorRole, &a.ResourceType, &a.ResourceID, &a.Action, &a.Status, &a.IPAddress, &a.UserAgent, &a.CreatedAt, &a.Country, &a.PreviousCountry); err != nil {
			return err
		}
		if err := emit(a); err != nil {
			return err
		}
	}
	return rows.Err()
}
