package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// ApprovalRepository persists and transitions approval_requests inside tenant-isolated RLS transactions.
type ApprovalRepository struct {
	db *database.DB
}

func NewApprovalRepository(db *database.DB) *ApprovalRepository {
	return &ApprovalRepository{db: db}
}

// Create inserts a new approval request in pending_approval state.
func (r *ApprovalRepository) Create(ctx context.Context, req *models.ApprovalRequest) error {
	return r.db.WithTenantTx(ctx, req.TenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO approval_requests (
				tenant_id, entity_type, entity_id, state, summary, amount_lkr, submitted_by
			)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			RETURNING id, submitted_at, created_at, updated_at
		`, req.TenantID, req.EntityType, req.EntityID, req.State, req.Summary, req.AmountLKR, req.SubmittedBy).
			Scan(&req.ID, &req.SubmittedAt, &req.CreatedAt, &req.UpdatedAt)
	})
}

// FindByID fetches a single approval request within tenantID.
func (r *ApprovalRepository) FindByID(ctx context.Context, tenantID, id uuid.UUID) (*models.ApprovalRequest, error) {
	req := &models.ApprovalRequest{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT id, tenant_id, entity_type, entity_id, state, summary, amount_lkr,
			       submitted_by, approved_by, posted_by, rejection_reason,
			       submitted_at, approved_at, posted_at, created_at, updated_at
			FROM approval_requests
			WHERE id = $1
		`, id).Scan(
			&req.ID, &req.TenantID, &req.EntityType, &req.EntityID, &req.State, &req.Summary, &req.AmountLKR,
			&req.SubmittedBy, &req.ApprovedBy, &req.PostedBy, &req.RejectionReason,
			&req.SubmittedAt, &req.ApprovedAt, &req.PostedAt, &req.CreatedAt, &req.UpdatedAt,
		)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return req, err
}

// List returns approval requests for tenantID filtered optionally by state (e.g., pending_approval).
func (r *ApprovalRepository) List(ctx context.Context, tenantID uuid.UUID, state string) ([]*models.ApprovalRequest, error) {
	var items []*models.ApprovalRequest
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, tenant_id, entity_type, entity_id, state, summary, amount_lkr,
			       submitted_by, approved_by, posted_by, rejection_reason,
			       submitted_at, approved_at, posted_at, created_at, updated_at
			FROM approval_requests
			WHERE ($1 = '' OR state = $1)
			ORDER BY created_at DESC
			LIMIT 100
		`, state)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			req := &models.ApprovalRequest{}
			if err := rows.Scan(
				&req.ID, &req.TenantID, &req.EntityType, &req.EntityID, &req.State, &req.Summary, &req.AmountLKR,
				&req.SubmittedBy, &req.ApprovedBy, &req.PostedBy, &req.RejectionReason,
				&req.SubmittedAt, &req.ApprovedAt, &req.PostedAt, &req.CreatedAt, &req.UpdatedAt,
			); err != nil {
				return err
			}
			items = append(items, req)
		}
		return rows.Err()
	})
	return items, err
}

// Transition updates an approval request's state, actor timestamps, and optional rejection reason.
func (r *ApprovalRepository) Transition(
	ctx context.Context,
	tenantID, id uuid.UUID,
	newState string,
	approvedBy, postedBy *uuid.UUID,
	rejectionReason string,
) (*models.ApprovalRequest, error) {
	req := &models.ApprovalRequest{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			UPDATE approval_requests
			SET state = $2,
			    approved_by = COALESCE($3, approved_by),
			    approved_at = CASE WHEN $3 IS NOT NULL THEN NOW() ELSE approved_at END,
			    posted_by = COALESCE($4, posted_by),
			    posted_at = CASE WHEN $4 IS NOT NULL THEN NOW() ELSE posted_at END,
			    rejection_reason = CASE WHEN $5 <> '' THEN $5 ELSE rejection_reason END,
			    updated_at = NOW()
			WHERE id = $1
			RETURNING id, tenant_id, entity_type, entity_id, state, summary, amount_lkr,
			          submitted_by, approved_by, posted_by, rejection_reason,
			          submitted_at, approved_at, posted_at, created_at, updated_at
		`, id, newState, approvedBy, postedBy, rejectionReason).Scan(
			&req.ID, &req.TenantID, &req.EntityType, &req.EntityID, &req.State, &req.Summary, &req.AmountLKR,
			&req.SubmittedBy, &req.ApprovedBy, &req.PostedBy, &req.RejectionReason,
			&req.SubmittedAt, &req.ApprovedAt, &req.PostedAt, &req.CreatedAt, &req.UpdatedAt,
		)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return req, err
}
