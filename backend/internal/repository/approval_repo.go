package repository

import (
	"context"
	"errors"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

var (
	ErrInvalidApprovalTransition = errors.New("invalid approval workflow transition")
	ErrUnsupportedApprovalEntity = errors.New("approval workflow supports journal entries only")
)

// ApprovalRepository persists and transitions approval_requests inside tenant-isolated RLS transactions.
type ApprovalRepository struct {
	db *database.DB
}

func NewApprovalRepository(db *database.DB) *ApprovalRepository {
	return &ApprovalRepository{db: db}
}

// GetBranchWorkflowSettings returns the branch's approval & solo-branch workflow toggles.
func (r *ApprovalRepository) GetBranchWorkflowSettings(
	ctx context.Context,
	tenantID uuid.UUID,
) (models.BranchWorkflowSettings, error) {
	settings := models.BranchWorkflowSettings{
		KeepManualJournalDrafts:      true,
		RequireJournalApproval:       false,
		AllowBranchAdminSelfApproval: false,
	}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT require_journal_approval, allow_branch_admin_self_approval, keep_manual_journal_drafts, keep_transaction_drafts
			FROM branch_workflow_settings
			WHERE tenant_id = $1`, tenantID).
			Scan(&settings.RequireJournalApproval, &settings.AllowBranchAdminSelfApproval, &settings.KeepManualJournalDrafts, &settings.KeepTransactionDrafts)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	})
	return settings, err
}

// FindByEntity fetches the latest approval request for a tenant-scoped entity.
func (r *ApprovalRepository) FindByEntity(
	ctx context.Context,
	tenantID uuid.UUID,
	entityType string,
	entityID uuid.UUID,
) (*models.ApprovalRequest, error) {
	req := &models.ApprovalRequest{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT id, tenant_id, entity_type, entity_id, state, summary, amount_lkr,
			       submitted_by, approved_by, posted_by, rejection_reason,
			       submitted_at, approved_at, posted_at, created_at, updated_at
			FROM approval_requests
			WHERE tenant_id = $1 AND entity_type = $2 AND entity_id = $3
			ORDER BY created_at DESC
			LIMIT 1
		`, tenantID, entityType, entityID).Scan(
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

// SubmitJournal creates a queue request and moves a draft journal into pending_approval atomically.
func (r *ApprovalRepository) SubmitJournal(
	ctx context.Context,
	tenantID, entryID, actorID uuid.UUID,
	audit *models.AuditLog,
) (*models.ApprovalRequest, error) {
	req := &models.ApprovalRequest{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return submitJournalApprovalTx(ctx, tx, tenantID, entryID, actorID, req, audit)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	return req, err
}

// submitJournalApprovalTx is also used by payment receipts generated inside a tenant transaction.
func submitJournalApprovalTx(ctx context.Context, tx pgx.Tx, tenantID, entryID, actorID uuid.UUID, req *models.ApprovalRequest, audit *models.AuditLog) error {
	var state models.JournalState
	if err := tx.QueryRow(ctx, `
		SELECT state, description
		FROM journal_entries
		WHERE id = $1 AND tenant_id = $2
		FOR UPDATE
	`, entryID, tenantID).Scan(&state, &req.Summary); err != nil {
		return err
	}
	if state != models.JournalStateDraft ||
		!models.CanTransitionJournal(state, models.JournalStatePendingApproval) {
		return ErrInvalidApprovalTransition
	}
	if err := tx.QueryRow(ctx, `
		SELECT COALESCE(SUM(amount) FILTER (WHERE debit_credit = 'debit'), 0)
		FROM journal_line_items
		WHERE tenant_id = $1 AND journal_entry_id = $2
	`, tenantID, entryID).Scan(&req.AmountLKR); err != nil {
		return err
	}

	tag, err := tx.Exec(ctx, `
		UPDATE journal_entries
		SET state = $3, updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND state = $4
	`, entryID, tenantID, models.JournalStatePendingApproval, models.JournalStateDraft)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrInvalidApprovalTransition
	}

	if err := tx.QueryRow(ctx, `
		INSERT INTO approval_requests (
			tenant_id, entity_type, entity_id, state, summary, amount_lkr, submitted_by
		)
		VALUES ($1, 'journal_entry', $2, $3, $4, $5, $6)
		RETURNING id, submitted_at, created_at, updated_at
	`, tenantID, entryID, models.ApprovalStatePendingApproval, req.Summary, req.AmountLKR, actorID).
		Scan(&req.ID, &req.SubmittedAt, &req.CreatedAt, &req.UpdatedAt); err != nil {
		return err
	}
	req.TenantID = tenantID
	req.EntityType = "journal_entry"
	req.EntityID = entryID
	req.State = models.ApprovalStatePendingApproval
	req.SubmittedBy = actorID
	if audit != nil {
		audit.ResourceID = entryID.String()
		if audit.Metadata == nil {
			audit.Metadata = make(map[string]any)
		}
		audit.Metadata["approval_id"] = req.ID.String()
		audit.Metadata["from_state"] = models.JournalStateDraft
		audit.Metadata["to_state"] = models.JournalStatePendingApproval
		return appendAuditTx(ctx, tx, audit)
	}
	return errors.New("journal approval audit entry is required")
}

// TransitionJournalByID atomically changes a journal and its approval request by queue ID.
func (r *ApprovalRepository) TransitionJournalByID(
	ctx context.Context,
	tenantID, approvalID uuid.UUID,
	newState string,
	actorID uuid.UUID,
	rejectionReason string,
	audit *models.AuditLog,
) (*models.ApprovalRequest, error) {
	var req *models.ApprovalRequest
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var err error
		req, err = transitionJournalApprovalTx(ctx, tx, tenantID, approvalID, newState, actorID, rejectionReason, audit)
		return err
	})
	return req, err
}

// TransitionJournalByEntry atomically changes the latest queue request for a journal entry.
func (r *ApprovalRepository) TransitionJournalByEntry(
	ctx context.Context,
	tenantID, entryID uuid.UUID,
	newState string,
	actorID uuid.UUID,
	rejectionReason string,
	audit *models.AuditLog,
) (*models.ApprovalRequest, error) {
	var req *models.ApprovalRequest
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var approvalID uuid.UUID
		err := tx.QueryRow(ctx, `
			SELECT id
			FROM approval_requests
			WHERE tenant_id = $1 AND entity_type = 'journal_entry' AND entity_id = $2
			ORDER BY created_at DESC
			LIMIT 1
			FOR UPDATE
		`, tenantID, entryID).Scan(&approvalID)
		if errors.Is(err, pgx.ErrNoRows) {
			if newState == models.ApprovalStateCancelled {
				req, err = cancelUnsubmittedReceiptTx(ctx, tx, tenantID, entryID, actorID, audit)
				return err
			}
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		req, err = transitionJournalApprovalTx(ctx, tx, tenantID, approvalID, newState, actorID, rejectionReason, audit)
		return err
	})
	return req, err
}

func transitionJournalApprovalTx(
	ctx context.Context,
	tx pgx.Tx,
	tenantID, approvalID uuid.UUID,
	newState string,
	actorID uuid.UUID,
	rejectionReason string,
	audit *models.AuditLog,
) (*models.ApprovalRequest, error) {
	req := &models.ApprovalRequest{}
	err := tx.QueryRow(ctx, `
		SELECT id, tenant_id, entity_type, entity_id, state, summary, amount_lkr,
		       submitted_by, approved_by, posted_by, rejection_reason,
		       submitted_at, approved_at, posted_at, created_at, updated_at
		FROM approval_requests
		WHERE tenant_id = $1 AND id = $2
		FOR UPDATE
	`, tenantID, approvalID).Scan(
		&req.ID, &req.TenantID, &req.EntityType, &req.EntityID, &req.State, &req.Summary, &req.AmountLKR,
		&req.SubmittedBy, &req.ApprovedBy, &req.PostedBy, &req.RejectionReason,
		&req.SubmittedAt, &req.ApprovedAt, &req.PostedAt, &req.CreatedAt, &req.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	if req.EntityType != "journal_entry" {
		return nil, ErrUnsupportedApprovalEntity
	}
	if !models.CanTransitionApproval(req.State, newState) {
		return nil, ErrInvalidApprovalTransition
	}
	fromApprovalState := req.State

	var journalState models.JournalState
	if err := tx.QueryRow(ctx, `
		SELECT state FROM journal_entries WHERE id = $1 AND tenant_id = $2 FOR UPDATE
	`, req.EntityID, tenantID).Scan(&journalState); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	fromJournalState, toJournalState, err := journalTransitionForApproval(req.State, newState)
	if err != nil {
		return nil, err
	}
	if journalState != fromJournalState || !models.CanTransitionJournal(fromJournalState, toJournalState) {
		return nil, ErrInvalidApprovalTransition
	}

	var approvedBy, postedBy *uuid.UUID
	if newState == models.ApprovalStateApproved {
		approvedBy = &actorID
	}
	if newState == models.ApprovalStatePosted {
		if err := checkCashJournalDateTx(ctx, tx, tenantID, req.EntityID); err != nil {
			return nil, err
		}
		var lockDate, entryDate string
		_ = tx.QueryRow(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
			)
			SELECT COALESCE(to_char(gp.period_lock_date, 'YYYY-MM-DD'), '')
			FROM chain c JOIN governance_policies gp ON gp.tenant_id = c.id
			WHERE gp.period_lock_date IS NOT NULL
			ORDER BY c.depth ASC LIMIT 1`, tenantID).Scan(&lockDate)
		_ = tx.QueryRow(ctx, `SELECT to_char(entry_date, 'YYYY-MM-DD') FROM journal_entries WHERE id = $1 AND tenant_id = $2`, req.EntityID, tenantID).Scan(&entryDate)
		if lockDate != "" && entryDate != "" && entryDate <= lockDate {
			return nil, errors.New("accounting period is locked on or before " + lockDate)
		}
		postedBy = &actorID
	}
	tag, err := tx.Exec(ctx, `
		UPDATE journal_entries
		SET state = $3,
		    approved_by = COALESCE($4, approved_by),
		    approved_at = CASE WHEN $4 IS NOT NULL THEN NOW() ELSE approved_at END,
		    posted_by = COALESCE($5, posted_by),
		    posted_at = CASE WHEN $5 IS NOT NULL THEN NOW() ELSE posted_at END,
		    updated_at = NOW()
		WHERE id = $1 AND tenant_id = $2 AND state = $6
	`, req.EntityID, tenantID, toJournalState, approvedBy, postedBy, fromJournalState)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, ErrInvalidApprovalTransition
	}

	err = tx.QueryRow(ctx, `
		UPDATE approval_requests
		SET state = $3,
		    approved_by = COALESCE($4, approved_by),
		    approved_at = CASE WHEN $4 IS NOT NULL THEN NOW() ELSE approved_at END,
		    posted_by = COALESCE($5, posted_by),
		    posted_at = CASE WHEN $5 IS NOT NULL THEN NOW() ELSE posted_at END,
		    rejection_reason = CASE
		        WHEN $3 = 'rejected' THEN $6
		        WHEN $3 = 'pending_approval' THEN ''
		        ELSE rejection_reason
		    END,
		    submitted_by = CASE WHEN $3 = 'pending_approval' THEN $8 ELSE submitted_by END,
		    submitted_at = CASE WHEN $3 = 'pending_approval' THEN NOW() ELSE submitted_at END,
		    updated_at = NOW()
		WHERE tenant_id = $1 AND id = $2 AND state = $7
		RETURNING id, tenant_id, entity_type, entity_id, state, summary, amount_lkr,
		          submitted_by, approved_by, posted_by, rejection_reason,
		          submitted_at, approved_at, posted_at, created_at, updated_at
	`, tenantID, approvalID, newState, approvedBy, postedBy, rejectionReason, req.State, actorID).Scan(
		&req.ID, &req.TenantID, &req.EntityType, &req.EntityID, &req.State, &req.Summary, &req.AmountLKR,
		&req.SubmittedBy, &req.ApprovedBy, &req.PostedBy, &req.RejectionReason,
		&req.SubmittedAt, &req.ApprovedAt, &req.PostedAt, &req.CreatedAt, &req.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrInvalidApprovalTransition
	}
	if err != nil {
		return nil, err
	}

	if err := settleReceiptJournalTx(ctx, tx, tenantID, req.EntityID, toJournalState); err != nil {
		return nil, err
	}

	if audit == nil {
		return nil, errors.New("journal approval audit entry is required")
	}
	audit.ResourceID = req.EntityID.String()
	if audit.Metadata == nil {
		audit.Metadata = make(map[string]any)
	}
	audit.Metadata["approval_id"] = req.ID.String()
	audit.Metadata["from_state"] = fromJournalState
	audit.Metadata["to_state"] = toJournalState
	audit.Metadata["approval_from_state"] = fromApprovalState
	audit.Metadata["approval_to_state"] = newState
	if err := appendAuditTx(ctx, tx, audit); err != nil {
		return nil, err
	}
	return req, nil
}

func journalTransitionForApproval(fromApprovalState, toApprovalState string) (models.JournalState, models.JournalState, error) {
	switch toApprovalState {
	case models.ApprovalStateApproved:
		return models.JournalStatePendingApproval, models.JournalStateApproved, nil
	case models.ApprovalStateRejected:
		return models.JournalStatePendingApproval, models.JournalStateDraft, nil
	case models.ApprovalStatePosted:
		return models.JournalStateApproved, models.JournalStatePosted, nil
	case models.ApprovalStatePendingApproval:
		if fromApprovalState == models.ApprovalStateRejected {
			return models.JournalStateDraft, models.JournalStatePendingApproval, nil
		}
	case models.ApprovalStateCancelled:
		switch fromApprovalState {
		case models.ApprovalStatePendingApproval:
			return models.JournalStatePendingApproval, models.JournalStateCancelled, nil
		case models.ApprovalStateApproved:
			return models.JournalStateApproved, models.JournalStateCancelled, nil
		case models.ApprovalStateRejected:
			return models.JournalStateDraft, models.JournalStateCancelled, nil
		}
	}
	return "", "", ErrInvalidApprovalTransition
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
		if err := rows.Err(); err != nil {
			return err
		}
		rows.Close()
		// shortcut: one query per pending row (list is capped at 100); fold into the list query if the queue grows.
		for _, req := range items {
			if req.State != models.ApprovalStatePendingApproval || req.EntityType != "journal_entry" {
				continue
			}
			if req.SelfApprovable, err = documentBackedBelowThresholdTx(ctx, tx, tenantID, req.EntityID); err != nil {
				return err
			}
		}
		return nil
	})
	return items, err
}

// FindJournalCreator returns the created_by user ID for a journal entry within tenantID.
func (r *ApprovalRepository) FindJournalCreator(ctx context.Context, tenantID, entryID uuid.UUID) (uuid.UUID, error) {
	var creatorID uuid.UUID
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT created_by FROM journal_entries WHERE id = $1 AND tenant_id = $2
		`, entryID, tenantID).Scan(&creatorID)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, ErrNotFound
	}
	return creatorID, err
}

// IsDocumentBackedBelowThreshold reports whether a journal is an invoice receipt or cheque
// clearance/dishonour below the approval threshold: the kind that now posts without a second person.
func (r *ApprovalRepository) IsDocumentBackedBelowThreshold(ctx context.Context, tenantID, entryID uuid.UUID) (bool, error) {
	eligible := false
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var err error
		eligible, err = documentBackedBelowThresholdTx(ctx, tx, tenantID, entryID)
		return err
	})
	return eligible, err
}

func documentBackedBelowThresholdTx(ctx context.Context, tx pgx.Tx, tenantID, entryID uuid.UUID) (bool, error) {
	eligible := false
	err := tx.QueryRow(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t JOIN chain c ON t.id = c.parent_id
			), threshold AS (
				SELECT COALESCE((SELECT gp.approval_threshold_lkr FROM chain c
					JOIN governance_policies gp ON gp.tenant_id = c.id ORDER BY c.depth LIMIT 1), 1000000) AS amount
			)
			SELECT (EXISTS(SELECT 1 FROM invoice_payment_requests WHERE tenant_id = $1 AND journal_entry_id = $2 AND status = 'pending')
			        OR EXISTS(SELECT 1 FROM cheques WHERE tenant_id = $1 AND reversal_journal_id = $2))
			   AND COALESCE((SELECT SUM(amount) FROM journal_line_items
					WHERE tenant_id = $1 AND journal_entry_id = $2 AND debit_credit = 'debit'), 0) < (SELECT amount FROM threshold)`,
		tenantID, entryID).Scan(&eligible)
	return eligible, err
}
