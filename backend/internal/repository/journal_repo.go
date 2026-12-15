package repository

import (
	"context"
	"errors"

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
	if err := entry.ValidateForSubmission(); err != nil {
		return err
	}
	debits, credits := entry.CalculateTotals()
	entry.TotalDebits, entry.TotalCredits = debits, credits
	entry.State = models.JournalStateDraft

	return r.db.WithTenantTx(ctx, entry.TenantID, func(tx pgx.Tx) error {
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

		return createJournalEntry(ctx, tx, entry)
	})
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

// Transition applies one legal lifecycle transition. PostgreSQL rechecks balance at
// transaction commit when the state enters pending_approval, approved, or posted.
func (r *JournalRepository) Transition(
	ctx context.Context,
	tenantID, id uuid.UUID,
	from, to models.JournalState,
	actorID uuid.UUID,
) error {
	if !models.CanTransitionJournal(from, to) {
		return errors.New("invalid journal state transition")
	}
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var approvedBy, postedBy *uuid.UUID
		if to == models.JournalStateApproved {
			approvedBy = &actorID
		}
		if to == models.JournalStatePosted {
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
		`, id, tenantID, to, approvedBy, postedBy, from)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		if to == models.JournalStatePosted {
			var payment models.InvoicePaymentRequest
			err := tx.QueryRow(ctx, `SELECT id,invoice_id,payment_date,amount,payment_method,reference,created_by FROM invoice_payment_requests WHERE tenant_id=$1 AND journal_entry_id=$2 AND status='pending' FOR UPDATE`, tenantID, id).
				Scan(&payment.ID, &payment.InvoiceID, &payment.PaymentDate, &payment.Amount, &payment.PaymentMethod, &payment.Reference, &payment.CreatedBy)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			if err == nil {
				if _, err := tx.Exec(ctx, `INSERT INTO invoice_payments(tenant_id,invoice_id,journal_entry_id,payment_date,amount,payment_method,reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, tenantID, payment.InvoiceID, id, payment.PaymentDate, payment.Amount, payment.PaymentMethod, payment.Reference, payment.CreatedBy); err != nil {
					return err
				}
				if _, err := tx.Exec(ctx, `UPDATE invoices SET paid_amount=paid_amount+$3,status=CASE WHEN paid_amount+$3>=total_amount THEN 'paid' ELSE 'partial' END,updated_at=NOW() WHERE tenant_id=$1 AND id=$2`, tenantID, payment.InvoiceID, payment.Amount); err != nil {
					return err
				}
				if _, err := tx.Exec(ctx, `UPDATE invoice_payment_requests SET status='applied' WHERE tenant_id=$1 AND id=$2`, tenantID, payment.ID); err != nil {
					return err
				}
			}
		}
		if to == models.JournalStateCancelled {
			if _, err := tx.Exec(ctx, `UPDATE invoice_payment_requests SET status='cancelled' WHERE tenant_id=$1 AND journal_entry_id=$2 AND status='pending'`, tenantID, id); err != nil {
				return err
			}
		}
		return nil
	})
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
