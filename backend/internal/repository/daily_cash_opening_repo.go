package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

var ErrCashOpeningNoteRequired = errors.New("an explanation is required when opening cash differs from the ledger")
var ErrCashOpeningUnresolved = errors.New("confirm the opening cash count before closing the day")

const openingColumns = `id, tenant_id, to_char(open_date,'YYYY-MM-DD'), expected_cash::text, counted_cash::text, variance::text, status, notes, opened_by, reviewed_by, created_at, reviewed_at, funding_journal_id`

func scanCashOpening(row pgx.Row) (*models.DailyCashOpening, error) {
	out := &models.DailyCashOpening{}
	err := row.Scan(&out.ID, &out.TenantID, &out.OpenDate, &out.ExpectedCash, &out.CountedCash, &out.Variance, &out.Status, &out.Notes, &out.OpenedBy, &out.ReviewedBy, &out.CreatedAt, &out.ReviewedAt, &out.FundingJournalID)
	return out, err
}

func cashOpeningSummary(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, date string) (*models.DailyCashOpeningSummary, error) {
	out := &models.DailyCashOpeningSummary{OpenDate: date}
	err := tx.QueryRow(ctx, `
 WITH cash_accounts AS (
  SELECT a.id, a.opening_balance FROM accounts a
  JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id
  WHERE a.tenant_id=$1 AND c.type='asset'
    AND lower(a.name) LIKE '%cash%' AND lower(a.name) NOT LIKE '%petty%' AND lower(a.name) NOT LIKE '%bank%'
 ), movements AS (
  SELECT j.entry_date, l.amount, l.debit_credit
  FROM journal_entries j
  JOIN journal_line_items l ON l.journal_entry_id=j.id AND l.tenant_id=j.tenant_id
  JOIN cash_accounts a ON a.id=l.account_id
  WHERE j.tenant_id=$1 AND j.state='posted' AND j.entry_date <= $2::date
 )
 SELECT ((SELECT COALESCE(SUM(opening_balance),0) FROM cash_accounts) + COALESCE(SUM(CASE WHEN debit_credit='debit' THEN amount ELSE -amount END),0))::text,
 ((SELECT COALESCE(SUM(opening_balance),0) FROM cash_accounts) +
   COALESCE(SUM(CASE WHEN entry_date < $2::date THEN CASE WHEN debit_credit='debit' THEN amount ELSE -amount END ELSE 0 END),0))::text,
   COALESCE(BOOL_OR(entry_date=$2::date),false),
   EXISTS(SELECT 1 FROM daily_cash_closes WHERE tenant_id=$1 AND close_date=$2::date AND status IN ('closed','pending_approval'))
 FROM movements`, tenantID, date).Scan(&out.LedgerCashBalance, &out.ExpectedCash, &out.HasPostedMovements, &out.DayClosed)
	if err != nil {
		return nil, err
	}
	current, err := scanCashOpening(tx.QueryRow(ctx, `SELECT `+openingColumns+` FROM daily_cash_openings WHERE tenant_id=$1 AND open_date=$2::date`, tenantID, date))
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, err
	}
	if err == nil {
		if current.FundingJournalID != nil {
			if err := tx.QueryRow(ctx, `SELECT state FROM journal_entries WHERE tenant_id=$1 AND id=$2`, tenantID, *current.FundingJournalID).Scan(&current.FundingJournalState); err != nil {
				return nil, err
			}
		}
		out.Current = current
	}
	return out, nil
}

func (r *WorkspaceRepository) GetDailyCashOpening(ctx context.Context, tenantID uuid.UUID, date string) (*models.DailyCashOpeningSummary, error) {
	var out *models.DailyCashOpeningSummary
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var err error
		out, err = cashOpeningSummary(ctx, tx, tenantID, date)
		return err
	})
	return out, err
}

// Serialize opening/review with day close using the tenant row as the lock.
func lockCashDay(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) error {
	var id uuid.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM tenants WHERE id=$1 FOR UPDATE`, tenantID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

func openingAudit(ctx context.Context, tx pgx.Tx, out *models.DailyCashOpening, actorID uuid.UUID, action string, actor *models.AuditLog) error {
	if actor == nil {
		return errors.New("cash opening requires an audit actor")
	}
	audit := *actor
	audit.TenantID, audit.ActorID = out.TenantID, &actorID
	audit.EventType, audit.ResourceType, audit.ResourceID = "CASH_OPENING."+action, "daily_cash_opening", out.ID.String()
	audit.Action, audit.Status = action, "success"
	audit.AfterJSON = map[string]any{"open_date": out.OpenDate, "expected_cash": out.ExpectedCash, "counted_cash": out.CountedCash, "variance": out.Variance, "status": out.Status, "notes": out.Notes, "funding_journal_id": out.FundingJournalID}
	return appendAuditTx(ctx, tx, &audit)
}

func (r *WorkspaceRepository) SubmitDailyCashOpening(ctx context.Context, tenantID, actorID uuid.UUID, in models.SubmitDailyCashOpeningInput, audit *models.AuditLog) (*models.DailyCashOpening, error) {
	var out *models.DailyCashOpening
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := lockCashDay(ctx, tx, tenantID); err != nil {
			return err
		}
		summary, err := cashOpeningSummary(ctx, tx, tenantID, in.OpenDate)
		if err != nil {
			return err
		}
		if summary.DayClosed || (summary.Current != nil && summary.Current.Status != "rejected") {
			return fmt.Errorf("%w: opening already recorded or day closed", ErrConflict)
		}
		expected, err := decimal.NewFromString(summary.ExpectedCash)
		if err != nil {
			return err
		}
		counted, err := decimal.NewFromString(in.CountedCash)
		if err != nil {
			return err
		}
		var fundingID *uuid.UUID
		if in.Source == "opening" || in.Source == "transfer" {
			id := uuid.Nil
			if err := createOpeningFunding(ctx, tx, tenantID, actorID, in, audit, &id); err != nil {
				return err
			}
			fundingID = &id
		}
		variance := counted.Sub(expected)
		status := "confirmed"
		out, err = scanCashOpening(tx.QueryRow(ctx, `INSERT INTO daily_cash_openings (tenant_id,open_date,expected_cash,counted_cash,variance,status,notes,opened_by,funding_journal_id)
   VALUES ($1,$2::date,$3::numeric,$4::numeric,$5::numeric,$6,$7,$8,$9)
   ON CONFLICT (tenant_id,open_date) DO UPDATE SET expected_cash=EXCLUDED.expected_cash,counted_cash=EXCLUDED.counted_cash,variance=EXCLUDED.variance,status=EXCLUDED.status,notes=EXCLUDED.notes,opened_by=EXCLUDED.opened_by,funding_journal_id=EXCLUDED.funding_journal_id,reviewed_by=NULL,reviewed_at=NULL,created_at=NOW()
   WHERE daily_cash_openings.status='rejected' RETURNING `+openingColumns, tenantID, in.OpenDate, expected.StringFixed(2), in.CountedCash, variance.StringFixed(2), status, in.Notes, actorID, fundingID))
		if err != nil {
			return err
		}
		if fundingID != nil {
			if err := completeOpeningFundingTx(ctx, tx, out, actorID, in.CanPostFunding, audit); err != nil {
				return err
			}
		}
		return openingAudit(ctx, tx, out, actorID, "CREATE", audit)
	})
	return out, err
}

func (r *WorkspaceRepository) ReviewDailyCashOpening(ctx context.Context, tenantID, actorID, id uuid.UUID, approve bool, audit *models.AuditLog) (*models.DailyCashOpening, error) {
	var out *models.DailyCashOpening
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := lockCashDay(ctx, tx, tenantID); err != nil {
			return err
		}
		current, err := scanCashOpening(tx.QueryRow(ctx, `SELECT `+openingColumns+` FROM daily_cash_openings WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, tenantID, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if current.Status != "pending_approval" || current.OpenedBy == actorID {
			return ErrConflict
		}
		var closed bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM daily_cash_closes WHERE tenant_id=$1 AND close_date=$2::date AND status IN ('closed','pending_approval'))`, tenantID, current.OpenDate).Scan(&closed); err != nil {
			return err
		}
		if closed {
			return ErrConflict
		}
		status, action := "rejected", "REJECT"
		if approve {
			status, action = "confirmed", "APPROVE"
		}
		out, err = scanCashOpening(tx.QueryRow(ctx, `UPDATE daily_cash_openings SET status=$3,reviewed_by=$4,reviewed_at=NOW() WHERE tenant_id=$1 AND id=$2 RETURNING `+openingColumns, tenantID, id, status, actorID))
		if err != nil {
			return err
		}
		return openingAudit(ctx, tx, out, actorID, action, audit)
	})
	return out, err
}

// Linked funding is already included in the physical count, and is excluded from operational day movements.
func createOpeningFunding(ctx context.Context, tx pgx.Tx, tenantID, actorID uuid.UUID, in models.SubmitDailyCashOpeningInput, audit *models.AuditLog, id *uuid.UUID) error {
	if audit == nil {
		return errors.New("cash opening requires an audit actor")
	}
	var valid bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (
 SELECT 1 FROM accounts cash
 JOIN chart_of_accounts cc ON cc.id=cash.chart_account_id AND cc.tenant_id=cash.tenant_id
 JOIN accounts source ON source.tenant_id=cash.tenant_id AND source.id=$3
 JOIN chart_of_accounts sc ON sc.id=source.chart_account_id AND sc.tenant_id=source.tenant_id
 WHERE cash.tenant_id=$1 AND cash.id=$2 AND cash.is_active AND source.is_active
 AND cash.id<>source.id AND cc.type='asset' AND lower(cash.name) LIKE '%cash%' AND lower(cash.name) NOT LIKE '%petty%' AND lower(cash.name) NOT LIKE '%bank%'
 AND (($4='opening' AND sc.type='equity') OR ($4='transfer' AND sc.type='asset' AND (lower(source.name) LIKE '%cash%' OR lower(source.name) LIKE '%bank%')))
 )`, tenantID, in.CashAccountID, in.SourceAccountID, in.Source).Scan(&valid)
	if err != nil {
		return err
	}
	if !valid {
		return fmt.Errorf("%w: invalid cash funding accounts", ErrConflict)
	}
	var bookID uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT id FROM accounting_books WHERE tenant_id=$1 AND book_type='cash' AND is_active ORDER BY id LIMIT 1`, tenantID).Scan(&bookID); err != nil {
		return err
	}
	fundingDate := in.FundingDate
	if fundingDate == "" {
		fundingDate = in.OpenDate
	}
	date, err := time.Parse("2006-01-02", fundingDate)
	if err != nil || fundingDate > in.OpenDate {
		return fmt.Errorf("%w: invalid funding date", ErrConflict)
	}
	fundingAmount := in.FundingAmount
	if fundingAmount == "" {
		fundingAmount = in.CountedCash
	}
	amount, err := decimal.NewFromString(fundingAmount)
	if err != nil || !amount.IsPositive() || amount.GreaterThan(decimal.RequireFromString(in.CountedCash)) || !amount.Equal(amount.Round(2)) {
		return errors.New("funding amount must be positive")
	}
	entry := &models.JournalEntry{TenantID: tenantID, BookID: bookID, Date: date, Reference: "OPEN-" + in.OpenDate, Description: "Opening cash from " + in.Source, CreatedBy: actorID, State: models.JournalStateDraft, LineItems: []models.JournalLineItem{
		{AccountID: in.CashAccountID, Amount: amount, DebitCredit: models.DebitCreditDebit},
		{AccountID: in.SourceAccountID, Amount: amount, DebitCredit: models.DebitCreditCredit},
	}}
	if err := entry.ValidateForSubmission(); err != nil {
		return err
	}
	journalAudit := *audit
	journalAudit.ActorID = &actorID
	journalAudit.EventType = "JOURNAL.CREATE"
	journalAudit.ResourceType = "journal_entry"
	journalAudit.Action = "CREATE"
	journalAudit.Status = "success"
	journalAudit.AfterJSON = map[string]any{"source": in.Source, "open_date": in.OpenDate, "amount": fundingAmount, "funding_date": fundingDate}
	if err := createJournalWithAuditTx(ctx, tx, entry, &journalAudit); err != nil {
		return err
	}
	*id = entry.ID
	return nil
}

// Completed opening funding is posted or submitted for approval; never left as an unattended draft.
func completeOpeningFundingTx(ctx context.Context, tx pgx.Tx, opening *models.DailyCashOpening, actorID uuid.UUID, canPost bool, actor *models.AuditLog) error {
	if actor == nil || opening.FundingJournalID == nil {
		return errors.New("opening funding requires an audit actor and journal")
	}
	id := *opening.FundingJournalID
	audit := *actor
	audit.TenantID = opening.TenantID
	audit.ActorID = &actorID
	audit.ResourceID = id.String()
	audit.ResourceType = "journal_entry"
	audit.Status = "success"
	audit.Action = "POST"
	audit.EventType = "JOURNAL.POST"
	posted := false
	if canPost {
		if err := directPostDraftTx(ctx, tx, opening.TenantID, id, actorID, &audit, &posted); err != nil && !errors.Is(err, ErrJournalApprovalRequired) {
			return err
		}
	}
	if posted {
		opening.FundingJournalState = "posted"
		return nil
	}
	audit.Action = "SUBMIT"
	audit.EventType = "JOURNAL.SUBMIT"
	if err := submitJournalApprovalTx(ctx, tx, opening.TenantID, id, actorID, &models.ApprovalRequest{}, &audit); err != nil {
		return err
	}
	opening.FundingJournalState = "pending_approval"
	return nil
}
