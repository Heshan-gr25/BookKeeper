package repository

import (
	"context"
	"errors"
	"fmt"
	"github.com/shopspring/decimal"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// JournalRepository persists journal entries and their lines atomically in an RLS-scoped transaction.
type JournalRepository struct {
	db *database.DB
}

func NewJournalRepository(db *database.DB) *JournalRepository {
	return &JournalRepository{db: db}
}

// Create inserts a balanced draft journal entry and all lines in one transaction.
func (r *JournalRepository) Create(ctx context.Context, entry *models.JournalEntry) error {
	return r.create(ctx, entry, nil)
}

// CreateWithAudit persists a journal entry and its required audit event atomically.
func (r *JournalRepository) CreateWithAudit(ctx context.Context, entry *models.JournalEntry, audit *models.AuditLog) error {
	if audit == nil {
		return errors.New("journal audit entry is required")
	}
	return r.create(ctx, entry, audit)
}

func (r *JournalRepository) create(ctx context.Context, entry *models.JournalEntry, audit *models.AuditLog) error {
	if err := entry.ValidateForSubmission(); err != nil {
		return err
	}
	debits, credits := entry.CalculateTotals()
	entry.TotalDebits, entry.TotalCredits = debits, credits
	entry.State = models.JournalStateDraft

	return r.db.WithTenantTx(ctx, entry.TenantID, func(tx pgx.Tx) error {
		if err := createJournalWithAuditTx(ctx, tx, entry, audit); err != nil {
			return err
		}
		// Internal Create callers retain their explicit lifecycle; API creates carry an audit.
		if audit == nil || entry.ReversalOf != nil {
			return nil
		}
		keepDraft := true
		err := tx.QueryRow(ctx, `SELECT keep_manual_journal_drafts FROM branch_workflow_settings WHERE tenant_id=$1`, entry.TenantID).Scan(&keepDraft)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if keepDraft {
			return nil
		}
		event := *audit
		event.Action = "POST"
		event.EventType = "JOURNAL.POST"
		posted := false
		if entry.CanPostOnCreate {
			if err := directPostDraftTx(ctx, tx, entry.TenantID, entry.ID, entry.CreatedBy, &event, &posted); err != nil && !errors.Is(err, ErrJournalApprovalRequired) {
				return err
			}
		}
		if posted {
			entry.State = models.JournalStatePosted
			return nil
		}
		event.Action = "SUBMIT"
		event.EventType = "JOURNAL.SUBMIT"
		if err := submitJournalApprovalTx(ctx, tx, entry.TenantID, entry.ID, entry.CreatedBy, &models.ApprovalRequest{}, &event); err != nil {
			return err
		}
		entry.State = models.JournalStatePendingApproval
		return nil
	})
}

// Shared by journal creation and atomic drawer opening with funding.
func createJournalWithAuditTx(ctx context.Context, tx pgx.Tx, entry *models.JournalEntry, audit *models.AuditLog) error {
	if entry.ReversalOf != nil {
		var paymentReversal bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM invoice_payment_reversals WHERE tenant_id=$1 AND journal_entry_id=$2)`, entry.TenantID, *entry.ReversalOf).Scan(&paymentReversal); err != nil {
			return err
		}
		if paymentReversal {
			return chequeError("a payment dishonour/reversal cannot be reversed independently; re-present the cheque or record a new receipt")
		}

		var billAccrual bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM bills WHERE tenant_id=$1 AND accrual_journal_entry_id=$2)`, entry.TenantID, *entry.ReversalOf).Scan(&billAccrual); err != nil {
			return err
		}
		if billAccrual {
			return errors.New("supplier bill accrual cannot be reversed independently; reconcile the bill first")
		}
	}
	var activeBook bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (
			SELECT 1 FROM accounting_books WHERE id = $1 AND tenant_id = $2 AND is_active
		)`, entry.BookID, entry.TenantID).Scan(&activeBook); err != nil {
		return err
	}
	if !activeBook {
		return errors.New("book is missing, inactive, or belongs to another tenant")
	}

	var activeAccountCount int
	if err := tx.QueryRow(ctx, `
			SELECT COUNT(DISTINCT id) FROM accounts
			WHERE tenant_id = $1 AND is_active AND id = ANY($2)
		`, entry.TenantID, accountIDs(entry.LineItems)).Scan(&activeAccountCount); err != nil {
		return err
	}
	if activeAccountCount != len(uniqueAccountIDs(entry.LineItems)) {
		return errors.New("one or more accounts are missing, inactive, or belong to another tenant")
	}

	// Enforce Period Lock Date (Branch -> Business -> Firm).
	var lockDate string
	_ = tx.QueryRow(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
			)
			SELECT to_char(gp.period_lock_date, 'YYYY-MM-DD')
			FROM chain c JOIN governance_policies gp ON gp.tenant_id = c.id
			WHERE gp.period_lock_date IS NOT NULL
			ORDER BY c.depth ASC LIMIT 1`, entry.TenantID).Scan(&lockDate)
	if lockDate != "" && entry.Date.Format("2006-01-02") <= lockDate {
		return errors.New("accounting period is locked on or before " + lockDate)
	}

	if err := createJournalEntry(ctx, tx, entry); err != nil {
		return err
	}
	if err := checkCashJournalDateTx(ctx, tx, entry.TenantID, entry.ID); err != nil {
		return err
	}
	if audit == nil {
		return nil
	}
	audit.TenantID = entry.TenantID
	audit.ResourceID = entry.ID.String()
	return appendAuditTx(ctx, tx, audit)
}

func createJournalEntry(ctx context.Context, tx pgx.Tx, entry *models.JournalEntry) error {
	err := tx.QueryRow(ctx, `
		INSERT INTO journal_entries (tenant_id, book_id, entry_date, reference, description, state, created_by, reversal_of)
		VALUES ($1, $2, $3, $4, $5, 'draft', $6, $7)
		RETURNING id, created_at, updated_at
	`, entry.TenantID, entry.BookID, entry.Date, entry.Reference, entry.Description, entry.CreatedBy, entry.ReversalOf).
		Scan(&entry.ID, &entry.CreatedAt, &entry.UpdatedAt)
	if err != nil {
		return err
	}

	for i := range entry.LineItems {
		line := &entry.LineItems[i]
		line.ID = uuid.Nil
		line.TenantID = entry.TenantID
		line.JournalEntryID = entry.ID
		line.SortOrder = i
		err := tx.QueryRow(ctx, `
			INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			RETURNING id, created_at
		`, line.TenantID, line.JournalEntryID, line.AccountID, line.Amount, line.DebitCredit, line.Description, line.SortOrder).
			Scan(&line.ID, &line.CreatedAt)
		if err != nil {
			return err
		}
	}
	return nil
}

// FindByID fetches an entry and its ordered lines under the requested tenant's RLS context.
func (r *JournalRepository) FindByID(ctx context.Context, tenantID, id uuid.UUID) (*models.JournalEntry, error) {
	entry := &models.JournalEntry{}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			SELECT id, tenant_id, book_id, entry_date, reference, description, state,
			       created_by, approved_by, posted_by, reversal_of, created_at, updated_at, approved_at, posted_at
			FROM journal_entries WHERE id = $1
		`, id).Scan(&entry.ID, &entry.TenantID, &entry.BookID, &entry.Date, &entry.Reference, &entry.Description,
			&entry.State, &entry.CreatedBy, &entry.ApprovedBy, &entry.PostedBy, &entry.ReversalOf,
			&entry.CreatedAt, &entry.UpdatedAt, &entry.ApprovedAt, &entry.PostedAt)
		if err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT id, tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order, created_at
			FROM journal_line_items WHERE journal_entry_id = $1 ORDER BY sort_order
		`, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var line models.JournalLineItem
			if err := rows.Scan(&line.ID, &line.TenantID, &line.JournalEntryID, &line.AccountID,
				&line.Amount, &line.DebitCredit, &line.Description, &line.SortOrder, &line.CreatedAt); err != nil {
				return err
			}
			entry.LineItems = append(entry.LineItems, line)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		entry.TotalDebits, entry.TotalCredits = entry.CalculateTotals()
		return nil
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return entry, nil
}

func accountIDs(lines []models.JournalLineItem) []uuid.UUID {
	ids := make([]uuid.UUID, len(lines))
	for i, line := range lines {
		ids[i] = line.AccountID
	}
	return ids
}

func uniqueAccountIDs(lines []models.JournalLineItem) []uuid.UUID {
	seen := make(map[uuid.UUID]struct{}, len(lines))
	ids := make([]uuid.UUID, 0, len(lines))
	for _, line := range lines {
		if _, ok := seen[line.AccountID]; ok {
			continue
		}
		seen[line.AccountID] = struct{}{}
		ids = append(ids, line.AccountID)
	}
	return ids
}

// DirectPostDraftIfAllowed posts a draft journal entry directly when the branch has
// require_journal_approval = false AND the entry does not trigger mandatory governance controls
// (amount >= approval_threshold_lkr [default LKR 1,000,000], cheque approval, or outgoing threshold).
func (r *JournalRepository) DirectPostDraftIfAllowed(
	ctx context.Context,
	tenantID, entryID, actorID uuid.UUID,
	audit *models.AuditLog,
) (bool, error) {
	var posted bool
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		return directPostDraftTx(ctx, tx, tenantID, entryID, actorID, audit, &posted)
	})
	return posted, err
}

var ErrJournalApprovalRequired = errors.New("journal approval required")

// postRules relaxes direct-post controls for system entries already backed by a source document.
// Amount thresholds, petty cash caps, outgoing limits and period locks always apply.
type postRules struct {
	// skipBranchApproval ignores the branch "approve every journal" toggle.
	skipBranchApproval bool
	// skipChequeRule ignores the cheque keyword rule (for bank-confirmed clearance/dishonour).
	skipChequeRule bool
}

// Reuse direct-post controls inside an existing atomic tenant transaction.
func directPostDraftTx(ctx context.Context, tx pgx.Tx, tenantID, entryID, actorID uuid.UUID, audit *models.AuditLog, posted *bool) error {
	return directPostDraftRulesTx(ctx, tx, tenantID, entryID, actorID, audit, posted, postRules{})
}

func directPostDraftRulesTx(ctx context.Context, tx pgx.Tx, tenantID, entryID, actorID uuid.UUID, audit *models.AuditLog, posted *bool, rules postRules) error {
	if !rules.skipBranchApproval {
		var requireApproval bool
		err := tx.QueryRow(ctx, `
			SELECT require_journal_approval FROM branch_workflow_settings WHERE tenant_id = $1`,
			tenantID,
		).Scan(&requireApproval)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if requireApproval {
			return nil
		}
	}

	// Resolve effective governance policy (Branch -> Business -> Firm -> Default LKR 1,000,000).
	threshold := decimal.NewFromInt(1000000)
	outgoingThreshold := decimal.NewFromInt(100000)
	pettyCashCap := decimal.NewFromInt(10000)
	var requireCheque bool = true
	var requireOutgoing bool = true
	var lockDate string
	_ = tx.QueryRow(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
			)
			SELECT gp.approval_threshold_lkr::text, gp.outgoing_threshold_lkr::text,
			       gp.petty_cash_voucher_cap_lkr::text, gp.require_cheque_approval,
			       gp.require_outgoing_approval, COALESCE(to_char(gp.period_lock_date, 'YYYY-MM-DD'), '')
			FROM chain c
			JOIN governance_policies gp ON gp.tenant_id = c.id
			ORDER BY c.depth ASC
			LIMIT 1`, tenantID).Scan(&threshold, &outgoingThreshold, &pettyCashCap, &requireCheque, &requireOutgoing, &lockDate)

	// Check entry total, date, book type, cheque keywords, and outgoing/expense lines.
	var totalDebits decimal.Decimal
	var refDesc, entryDate, bookType string
	var hasOutgoing bool
	if err := tx.QueryRow(ctx, `
			SELECT COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit = 'debit'), 0)::text,
			       LOWER(COALESCE(j.reference,'') || ' ' || COALESCE(j.description,'')),
			       to_char(j.entry_date, 'YYYY-MM-DD'),
			       b.book_type,
			       BOOL_OR(c.type IN ('expense', 'cogs') AND l.debit_credit = 'debit')
			FROM journal_entries j
			JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = j.tenant_id
			JOIN journal_line_items l ON l.journal_entry_id = j.id AND l.tenant_id = j.tenant_id
			JOIN accounts a ON a.id = l.account_id AND a.tenant_id = j.tenant_id
			LEFT JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
			WHERE j.id = $1 AND j.tenant_id = $2
			GROUP BY j.id, j.reference, j.description, j.entry_date, b.book_type`,
		entryID, tenantID,
	).Scan(&totalDebits, &refDesc, &entryDate, &bookType, &hasOutgoing); err != nil {
		return err
	}

	if lockDate != "" && entryDate <= lockDate {
		return errors.New("accounting period is locked on or before " + lockDate)
	}
	if totalDebits.GreaterThanOrEqual(threshold) {
		return fmt.Errorf("%w: entries at or above the approval threshold (LKR %s) must go through the approval workflow", ErrJournalApprovalRequired, threshold.StringFixed(2))
	}
	if bookType == "petty_cash" && totalDebits.GreaterThan(pettyCashCap) {
		return fmt.Errorf("%w: petty cash voucher exceeds the branch imprest cap and must go through the approval workflow", ErrJournalApprovalRequired)
	}
	if requireCheque && !rules.skipChequeRule && (containsAny(refDesc, "cheque", "chq", "check")) {
		return fmt.Errorf("%w: cheque entries must go through the approval workflow", ErrJournalApprovalRequired)
	}
	if requireOutgoing && hasOutgoing && totalDebits.GreaterThanOrEqual(outgoingThreshold) {
		return fmt.Errorf("%w: outgoing/expense entries at or above the outgoing threshold must go through the approval workflow", ErrJournalApprovalRequired)
	}

	if err := checkCashJournalDateTx(ctx, tx, tenantID, entryID); err != nil {
		return err
	}

	tag, err := tx.Exec(ctx, `
			UPDATE journal_entries
			SET state = 'posted', posted_by = $3, posted_at = NOW(), updated_at = NOW()
			WHERE id = $1 AND tenant_id = $2 AND state = 'draft'`,
		entryID, tenantID, actorID,
	)
	if err != nil {
		return err
	}
	*posted = tag.RowsAffected() > 0
	if *posted {
		if err := settleReceiptJournalTx(ctx, tx, tenantID, entryID, models.JournalStatePosted); err != nil {
			return err
		}
	}
	if *posted && audit != nil {
		if err := appendAuditTx(ctx, tx, audit); err != nil {
			return err
		}
	}
	return nil
}

func containsAny(s string, needles ...string) bool {
	for _, n := range needles {
		for i := 0; i+len(n) <= len(s); i++ {
			if s[i:i+len(n)] == n {
				return true
			}
		}
	}
	return false
}
