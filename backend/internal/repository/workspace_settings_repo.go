package repository

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// WorkspaceSettingsRecord holds the tenant identity and persisted JSONB settings payload.
type WorkspaceSettingsRecord struct {
	TenantID   uuid.UUID              `json:"tenant_id"`
	TenantType string                 `json:"tenant_type"`
	TenantName string                 `json:"tenant_name"`
	Domain     string                 `json:"domain"`
	Settings   map[string]interface{} `json:"settings"`
}

// GetWorkspaceSettings loads the tenant's basic identity and metadata JSONB settings.
func (r *WorkspaceRepository) GetWorkspaceSettings(
	ctx context.Context,
	tenantID uuid.UUID,
) (*WorkspaceSettingsRecord, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var rec WorkspaceSettingsRecord
	var rawMeta []byte
	err = tx.QueryRow(ctx, `
		SELECT id, type, name, COALESCE(domain, ''), COALESCE(metadata, '{}'::jsonb)
		FROM tenants
		WHERE id = $1
	`, tenantID).Scan(&rec.TenantID, &rec.TenantType, &rec.TenantName, &rec.Domain, &rawMeta)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errors.New("tenant not found")
	}
	if err != nil {
		return nil, err
	}

	meta := map[string]interface{}{}
	if len(rawMeta) > 0 {
		_ = json.Unmarshal(rawMeta, &meta)
	}
	rec.Settings = meta
	return &rec, nil
}

// UpdateWorkspaceSettings merges the provided settings keys into tenants.metadata and optionally updates tenants.name.
func (r *WorkspaceRepository) UpdateWorkspaceSettings(
	ctx context.Context,
	tenantID uuid.UUID,
	newName string,
	patch map[string]interface{},
) (*WorkspaceSettingsRecord, error) {
	tx, err := r.db.BeginIdentityTx(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)

	var existingName string
	var rawMeta []byte
	err = tx.QueryRow(ctx, `
		SELECT name, COALESCE(metadata, '{}'::jsonb)
		FROM tenants
		WHERE id = $1
		FOR UPDATE
	`, tenantID).Scan(&existingName, &rawMeta)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, errors.New("tenant not found")
	}
	if err != nil {
		return nil, err
	}

	meta := map[string]interface{}{}
	if len(rawMeta) > 0 {
		_ = json.Unmarshal(rawMeta, &meta)
	}
	for k, v := range patch {
		meta[k] = v
	}

	encoded, err := json.Marshal(meta)
	if err != nil {
		return nil, err
	}

	finalName := existingName
	if newName != "" {
		finalName = newName
	}

	var rec WorkspaceSettingsRecord
	err = tx.QueryRow(ctx, `
		UPDATE tenants
		SET name = $2,
			metadata = $3::jsonb,
			updated_at = NOW()
		WHERE id = $1
		RETURNING id, type, name, COALESCE(domain, '')
	`, tenantID, finalName, encoded).Scan(&rec.TenantID, &rec.TenantType, &rec.TenantName, &rec.Domain)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}

	rec.Settings = meta
	return &rec, nil
}

func (r *WorkspaceRepository) GetWorkspaceLogoKey(ctx context.Context, tenantID uuid.UUID) (string, error) {
	var key string
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT COALESCE(metadata ->> 'workspace_logo_key', '')
			FROM tenants
			WHERE id = $1
		`, tenantID).Scan(&key); errors.Is(err, pgx.ErrNoRows) {
			return errors.New("tenant not found")
		} else {
			return err
		}
	})
	return key, err
}

func (r *WorkspaceRepository) SetWorkspaceLogoKey(ctx context.Context, tenantID uuid.UUID, key string) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE tenants
			SET metadata = jsonb_set(
				COALESCE(metadata, '{}'::jsonb),
				'{workspace_logo_key}',
				to_jsonb($2::text),
				true
			),
			updated_at = NOW()
			WHERE id = $1
		`, tenantID, key)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return errors.New("tenant not found")
		}
		return nil
	})
}
