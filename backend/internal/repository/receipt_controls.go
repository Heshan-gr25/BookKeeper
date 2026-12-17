package repository

import (
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

var ErrReceiptDayLocked = errors.New("cash day is closed or has pending receipts; resolve receipts before closing")
var ErrReceiptPeriodLocked = errors.New("receipt date is in a locked accounting period")

func checkReceiptDateTx(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, date string, cash bool) error {
	if cash {
		if err := lockCashDay(ctx, tx, tenantID); err != nil {
			return err
		}
		var closed bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM daily_cash_closes WHERE tenant_id=$1 AND close_date=$2::date AND status IN ('closed','pending_approval'))`, tenantID, date).Scan(&closed); err != nil {
			return err
		}
		if closed {
			return ErrReceiptDayLocked
		}
	}
	var locked bool
	if err := tx.QueryRow(ctx, `WITH RECURSIVE chain AS (
 SELECT id,parent_id FROM tenants WHERE id=$1 UNION ALL SELECT t.id,t.parent_id FROM tenants t JOIN chain c ON t.id=c.parent_id
 ) SELECT EXISTS(SELECT 1 FROM governance_policies gp JOIN chain c ON c.id=gp.tenant_id WHERE gp.period_lock_date >= $2::date)`, tenantID, date).Scan(&locked); err != nil {
		return err
	}
	if locked {
		return ErrReceiptPeriodLocked
	}
	return nil
}

func cancelUnsubmittedReceiptTx(ctx context.Context, tx pgx.Tx, tenantID, entryID, actorID uuid.UUID, audit *models.AuditLog) (*models.ApprovalRequest, error) {
	if audit == nil {
		return nil, errors.New("receipt cancellation requires audit")
	}
	tag, err := tx.Exec(ctx, `UPDATE journal_entries j SET state='cancelled',updated_at=NOW() WHERE j.tenant_id=$1 AND j.id=$2 AND j.state='draft' AND EXISTS(SELECT 1 FROM invoice_payment_requests p WHERE p.tenant_id=j.tenant_id AND p.journal_entry_id=j.id AND p.status='pending')`, tenantID, entryID)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, ErrNotFound
	}
	if err := settleReceiptJournalTx(ctx, tx, tenantID, entryID, models.JournalStateCancelled); err != nil {
		return nil, err
	}
	audit.ResourceID = entryID.String()
	if err := appendAuditTx(ctx, tx, audit); err != nil {
		return nil, err
	}
	return &models.ApprovalRequest{TenantID: tenantID, EntityID: entryID, EntityType: "journal_entry", State: models.ApprovalStateCancelled, SubmittedBy: actorID}, nil
}
