package repository

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func (r *WorkspaceRepository) ChequeBranchName(ctx context.Context, tenant uuid.UUID) (string, error) {
	var name string
	err := r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT name FROM tenants WHERE id=$1`, tenant).Scan(&name)
	})
	return name, err
}
func (r *WorkspaceRepository) RecordChequeDocumentRead(ctx context.Context, tenant, actor, id uuid.UUID) error {
	return r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		if _, err := chequeTx(ctx, tx, tenant, id, false); err != nil {
			return err
		}
		return chequeAudit(ctx, tx, tenant, actor, id, "READ")
	})
}
func (r *WorkspaceRepository) AddChequeEvidence(ctx context.Context, tenant, actor, cheque uuid.UUID, item models.ChequeEvidence) error {
	return r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		ch, err := chequeTx(ctx, tx, tenant, cheque, true)
		if err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM cheque_evidence WHERE tenant_id=$1 AND cheque_id=$2`, tenant, cheque).Scan(&count); err != nil {
			return err
		}
		if count >= 10 {
			return chequeError("a cheque supports up to 10 evidence files")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO cheque_evidence(id,tenant_id,cheque_id,storage_key,original_name,media_type,kind,size_bytes,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, item.ID, tenant, cheque, item.StorageKey, item.Name, item.MediaType, item.Kind, item.Size, actor); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO cheque_events(tenant_id,cheque_id,action,event_date,actor_id,payload) VALUES($1,$2,'evidence_added',$3::date,$4,jsonb_build_object('Input',jsonb_build_object('reason',$5::text)))`, tenant, cheque, ch.ReceivedDate, actor, item.Kind+": "+item.Name); err != nil {
			return err
		}
		return chequeAudit(ctx, tx, tenant, actor, cheque, "CREATE")
	})
}
func (r *WorkspaceRepository) ListChequeEvidence(ctx context.Context, tenant, cheque uuid.UUID) ([]models.ChequeEvidence, error) {
	items := []models.ChequeEvidence{}
	err := r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		if _, err := chequeTx(ctx, tx, tenant, cheque, false); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT e.id,e.original_name,e.media_type,e.kind,e.size_bytes,e.created_at::text,COALESCE(u.email,'') FROM cheque_evidence e LEFT JOIN users u ON u.id=e.created_by WHERE e.tenant_id=$1 AND e.cheque_id=$2 ORDER BY e.created_at DESC,e.id`, tenant, cheque)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item models.ChequeEvidence
			if err := rows.Scan(&item.ID, &item.Name, &item.MediaType, &item.Kind, &item.Size, &item.CreatedAt, &item.ActorEmail); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, err
}
func (r *WorkspaceRepository) GetChequeEvidence(ctx context.Context, tenant, cheque, id uuid.UUID) (*models.ChequeEvidence, error) {
	var item models.ChequeEvidence
	err := r.db.WithTenantTx(ctx, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT id,original_name,media_type,kind,size_bytes,storage_key FROM cheque_evidence WHERE tenant_id=$1 AND cheque_id=$2 AND id=$3`, tenant, cheque, id).Scan(&item.ID, &item.Name, &item.MediaType, &item.Kind, &item.Size, &item.StorageKey)
	})
	if err == pgx.ErrNoRows {
		return nil, ErrNotFound
	}
	return &item, err
}
