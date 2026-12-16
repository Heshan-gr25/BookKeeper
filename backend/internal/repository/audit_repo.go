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
