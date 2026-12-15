package repository

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// WorkspaceRepository provides tenant-scoped, paginated read queries for accounting datasets.
type WorkspaceRepository struct {
	db *database.DB
}

func NewWorkspaceRepository(db *database.DB) *WorkspaceRepository {
	return &WorkspaceRepository{db: db}
}

func (r *WorkspaceRepository) ListAccounts(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceAccount, int, error) {
	items := make([]models.WorkspaceAccount, 0)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM accounts a
			JOIN chart_of_accounts c ON c.tenant_id = a.tenant_id AND c.id = a.chart_account_id
			WHERE a.tenant_id = $1
			  AND ($2 = '' OR a.account_code ILIKE '%' || $2 || '%' OR a.name ILIKE '%' || $2 || '%')
			  AND ($3 = '' OR c.type = $3)
		`, tenantID, p.Search, p.Status).Scan(&total); err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT a.id, a.account_code, a.name, c.type, a.opening_balance::text, a.is_active
			FROM accounts a
			JOIN chart_of_accounts c ON c.tenant_id = a.tenant_id AND c.id = a.chart_account_id
			WHERE a.tenant_id = $1
			  AND ($2 = '' OR a.account_code ILIKE '%' || $2 || '%' OR a.name ILIKE '%' || $2 || '%')
			  AND ($3 = '' OR c.type = $3)
			ORDER BY a.account_code ASC
			LIMIT $4 OFFSET $5
		`, tenantID, p.Search, p.Status, p.Limit, p.Offset)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceAccount
			if err := rows.Scan(&item.ID, &item.Code, &item.Name, &item.Type, &item.OpeningBalance, &item.IsActive); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, total, err
}

func (r *WorkspaceRepository) ListJournals(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceJournal, int, error) {
	items := make([]models.WorkspaceJournal, 0)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM journal_entries j
			WHERE j.tenant_id = $1
			  AND ($2 = '' OR j.reference ILIKE '%' || $2 || '%' OR j.description ILIKE '%' || $2 || '%')
			  AND ($3 = '' OR j.state = $3)
		`, tenantID, p.Search, p.Status).Scan(&total); err != nil {
			return err
		}

		// Aggregate debit totals in a single grouped CTE instead of a per-row correlated subquery.
		rows, err := tx.Query(ctx, `
			WITH page_journals AS (
				SELECT j.id, j.tenant_id, j.reference, j.description, j.entry_date, j.created_at, j.state, j.book_id
				FROM journal_entries j
				WHERE j.tenant_id = $1
				  AND ($2 = '' OR j.reference ILIKE '%' || $2 || '%' OR j.description ILIKE '%' || $2 || '%')
				  AND ($3 = '' OR j.state = $3)
				ORDER BY j.entry_date DESC, j.created_at DESC
				LIMIT $4 OFFSET $5
			),
			debit_totals AS (
				SELECT l.journal_entry_id, SUM(l.amount) AS total_amount
				FROM journal_line_items l
				JOIN page_journals pj ON pj.id = l.journal_entry_id AND pj.tenant_id = l.tenant_id
				WHERE l.debit_credit = 'debit'
				GROUP BY l.journal_entry_id
			)
			SELECT
				pj.id,
				pj.reference,
				pj.description,
				to_char(pj.entry_date, 'YYYY-MM-DD'),
				pj.state,
				b.book_type,
				COALESCE(dt.total_amount, 0)::text
			FROM page_journals pj
			JOIN accounting_books b ON b.tenant_id = pj.tenant_id AND b.id = pj.book_id
			LEFT JOIN debit_totals dt ON dt.journal_entry_id = pj.id
			ORDER BY pj.entry_date DESC, pj.created_at DESC
		`, tenantID, p.Search, p.Status, p.Limit, p.Offset)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceJournal
			if err := rows.Scan(&item.ID, &item.Reference, &item.Description, &item.EntryDate, &item.State, &item.BookType, &item.Amount); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, total, err
}

func (r *WorkspaceRepository) ListCustomers(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceCustomer, int, error) {
	items := make([]models.WorkspaceCustomer, 0)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM customer_branches cb
			JOIN customers c ON c.id = cb.customer_id AND c.firm_tenant_id = cb.firm_tenant_id
			WHERE cb.tenant_id = $1
			  AND ($2 = '' OR c.name ILIKE '%' || $2 || '%' OR cb.branch_code ILIKE '%' || $2 || '%' OR c.email ILIKE '%' || $2 || '%')
		`, tenantID, p.Search).Scan(&total); err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			WITH page_customers AS (
				SELECT c.id, cb.tenant_id, cb.branch_code, c.name, c.email, c.phone, cb.credit_limit, cb.is_active
				FROM customer_branches cb
				JOIN customers c ON c.id = cb.customer_id AND c.firm_tenant_id = cb.firm_tenant_id
				WHERE cb.tenant_id = $1
				  AND ($2 = '' OR c.name ILIKE '%' || $2 || '%' OR cb.branch_code ILIKE '%' || $2 || '%' OR c.email ILIKE '%' || $2 || '%')
				ORDER BY c.name ASC
				LIMIT $3 OFFSET $4
			),
			open_inv AS (
				SELECT
					i.customer_id,
					COUNT(*)::int AS open_count,
					SUM(i.total_amount - i.paid_amount) AS outstanding_sum
				FROM invoices i
				JOIN page_customers pc ON pc.id = i.customer_id AND pc.tenant_id = i.tenant_id
				WHERE i.status IN ('sent', 'partial')
				GROUP BY i.customer_id
			)
			SELECT
				pc.id,
				pc.branch_code,
				pc.name,
				pc.email,
				pc.phone,
				pc.credit_limit::text,
				COALESCE(oi.open_count, 0),
				COALESCE(oi.outstanding_sum, 0)::text,
				pc.is_active
			FROM page_customers pc
			LEFT JOIN open_inv oi ON oi.customer_id = pc.id
			ORDER BY pc.name ASC
		`, tenantID, p.Search, p.Limit, p.Offset)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceCustomer
			if err := rows.Scan(
				&item.ID, &item.Code, &item.Name, &item.Email, &item.Phone,
				&item.CreditLimit, &item.OpenInvoices, &item.Outstanding, &item.IsActive,
			); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, total, err
}

func (r *WorkspaceRepository) ListInvoices(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceInvoice, int, error) {
	items := make([]models.WorkspaceInvoice, 0)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM invoices i
			JOIN customers c ON c.id = i.customer_id
			WHERE i.tenant_id = $1
			  AND ($2 = '' OR i.invoice_number ILIKE '%' || $2 || '%' OR c.name ILIKE '%' || $2 || '%')
			  AND ($3 = '' OR i.status = $3)
		`, tenantID, p.Search, p.Status).Scan(&total); err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT
				i.id,
				i.invoice_number,
				c.name,
				to_char(i.invoice_date, 'YYYY-MM-DD'),
				to_char(i.due_date, 'YYYY-MM-DD'),
				i.status,
				i.total_amount::text,
				i.paid_amount::text,
				(i.total_amount - i.paid_amount)::text
			FROM invoices i
			JOIN customers c ON c.id = i.customer_id
			WHERE i.tenant_id = $1
			  AND ($2 = '' OR i.invoice_number ILIKE '%' || $2 || '%' OR c.name ILIKE '%' || $2 || '%')
			  AND ($3 = '' OR i.status = $3)
			ORDER BY i.invoice_date DESC, i.created_at DESC
			LIMIT $4 OFFSET $5
		`, tenantID, p.Search, p.Status, p.Limit, p.Offset)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceInvoice
			if err := rows.Scan(
				&item.ID, &item.InvoiceNumber, &item.CustomerName,
				&item.InvoiceDate, &item.DueDate, &item.Status,
				&item.TotalAmount, &item.PaidAmount, &item.Outstanding,
			); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, total, err
}

func (r *WorkspaceRepository) ListTransactions(ctx context.Context, tenantID uuid.UUID, p models.PageParams) ([]models.WorkspaceTransaction, int, error) {
	items := make([]models.WorkspaceTransaction, 0)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*)
			FROM transactions t
			JOIN journal_entries j ON j.tenant_id = t.tenant_id AND j.id = t.journal_entry_id
			WHERE t.tenant_id = $1
			  AND ($2 = '' OR t.reference ILIKE '%' || $2 || '%' OR t.description ILIKE '%' || $2 || '%')
			  AND ($3 = '' OR j.state = $3)
		`, tenantID, p.Search, p.Status).Scan(&total); err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			WITH page_tx AS (
				SELECT t.id, t.tenant_id, t.reference, t.description, t.transaction_date, t.created_at, t.journal_entry_id, j.state, j.book_id
				FROM transactions t
				JOIN journal_entries j ON j.tenant_id = t.tenant_id AND j.id = t.journal_entry_id
				WHERE t.tenant_id = $1
				  AND ($2 = '' OR t.reference ILIKE '%' || $2 || '%' OR t.description ILIKE '%' || $2 || '%')
				  AND ($3 = '' OR j.state = $3)
				ORDER BY t.transaction_date DESC, t.created_at DESC
				LIMIT $4 OFFSET $5
			),
			debit_totals AS (
				SELECT l.journal_entry_id, SUM(l.amount) AS total_amount
				FROM journal_line_items l
				JOIN page_tx pt ON pt.journal_entry_id = l.journal_entry_id AND pt.tenant_id = l.tenant_id
				WHERE l.debit_credit = 'debit'
				GROUP BY l.journal_entry_id
			)
			SELECT
				pt.id,
				pt.reference,
				pt.description,
				to_char(pt.transaction_date, 'YYYY-MM-DD'),
				b.book_type,
				pt.state,
				COALESCE(dt.total_amount, 0)::text
			FROM page_tx pt
			JOIN accounting_books b ON b.tenant_id = pt.tenant_id AND b.id = pt.book_id
			LEFT JOIN debit_totals dt ON dt.journal_entry_id = pt.journal_entry_id
			ORDER BY pt.transaction_date DESC, pt.created_at DESC
		`, tenantID, p.Search, p.Status, p.Limit, p.Offset)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceTransaction
			if err := rows.Scan(
				&item.ID, &item.Reference, &item.Description,
				&item.TransactionDate, &item.BookType, &item.State, &item.Amount,
			); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, total, err
}
