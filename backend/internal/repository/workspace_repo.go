package repository

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

// WorkspaceRepository reads the tenant-scoped datasets that back the workspace screens.
type WorkspaceRepository struct {
	db *database.DB
}

func NewWorkspaceRepository(db *database.DB) *WorkspaceRepository {
	return &WorkspaceRepository{db: db}
}

// ListAccounts returns the tenant's posting accounts with their chart type.
func (r *WorkspaceRepository) ListAccounts(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceAccount, models.PageMeta, error) {
	filter, args := buildListFilter("a.tenant_id = $1", []any{tenantID}, []string{"a.name", "a.account_code"}, "", "a.is_active", params)
	items := make([]models.WorkspaceAccount, 0, params.Limit)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM accounts a"+filter, args...).Scan(&total); err != nil {
			return err
		}

		query := `SELECT a.id, a.account_code, a.name, COALESCE(c.type, ''), a.opening_balance::text, a.is_active
			FROM accounts a
			LEFT JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id` +
			filter + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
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

	return items, params.Meta(total), err
}

// ListJournals returns journal entries with their book and total debit amount.
func (r *WorkspaceRepository) ListJournals(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceJournal, models.PageMeta, error) {
	filter, args := buildListFilter("j.tenant_id = $1", []any{tenantID}, []string{"j.description", "j.reference"}, "j.state", "", params)
	items := make([]models.WorkspaceJournal, 0, params.Limit)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM journal_entries j"+filter, args...).Scan(&total); err != nil {
			return err
		}

		query := `SELECT j.id, j.reference, j.description, to_char(j.entry_date, 'YYYY-MM-DD'), j.state, b.book_type,
				COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit = 'debit'), 0)::text
			FROM journal_entries j
			JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = j.tenant_id
			LEFT JOIN journal_line_items l ON l.journal_entry_id = j.id AND l.tenant_id = j.tenant_id` +
			filter + ` GROUP BY j.id, j.reference, j.description, j.entry_date, j.state, b.book_type, j.created_at
			ORDER BY j.entry_date DESC, j.created_at DESC` + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceJournal
			if err := rows.Scan(
				&item.ID, &item.Reference, &item.Description, &item.EntryDate,
				&item.State, &item.BookType, &item.Amount,
			); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})

	return items, params.Meta(total), err
}

// ListCustomers returns firm-level customers with branch credit terms and open invoice exposure.
func (r *WorkspaceRepository) ListCustomers(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceCustomer, models.PageMeta, error) {
	items := make([]models.WorkspaceCustomer, 0, params.Limit)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		firmID, err := resolveFirmTenant(ctx, tx, tenantID)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "SELECT set_config('app.firm_tenant_id', $1, true)", firmID.String()); err != nil {
			return err
		}

		filter, args := buildListFilter("c.firm_tenant_id = $1", []any{firmID}, []string{"c.name", "c.code"}, "", "c.archived_at IS NULL", params)
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM customers c"+filter, args...).Scan(&total); err != nil {
			return err
		}

		query := `SELECT c.id, c.code, c.name, c.email, c.phone,
				COALESCE(MAX(cb.credit_limit), 0)::text,
				COUNT(DISTINCT i.id) FILTER (WHERE i.status IN ('sent', 'partial')),
				COALESCE(SUM(i.total_amount - i.paid_amount) FILTER (WHERE i.status IN ('sent', 'partial')), 0)::text,
				(c.archived_at IS NULL)
			FROM customers c
			LEFT JOIN customer_branches cb ON cb.customer_id = c.id AND cb.firm_tenant_id = c.firm_tenant_id
			LEFT JOIN invoices i ON i.customer_id = c.id AND i.tenant_id = cb.tenant_id` +
			filter + ` GROUP BY c.id, c.code, c.name, c.email, c.phone, c.archived_at
			ORDER BY c.name ASC` + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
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

	return items, params.Meta(total), err
}

// ListInvoices returns branch invoices with their customer name and derived outstanding balance.
func (r *WorkspaceRepository) ListInvoices(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceInvoice, models.PageMeta, error) {
	filter, args := buildListFilter("i.tenant_id = $1", []any{tenantID}, []string{"i.invoice_number", "c.name"}, "i.status", "", params)
	items := make([]models.WorkspaceInvoice, 0, params.Limit)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM invoices i
			LEFT JOIN customer_branches cb ON cb.tenant_id = i.tenant_id AND cb.customer_id = i.customer_id
			LEFT JOIN customers c ON c.id = i.customer_id AND c.firm_tenant_id = cb.firm_tenant_id`+filter, args...).Scan(&total); err != nil {
			return err
		}

		query := `SELECT i.id, i.invoice_number, COALESCE(c.name, ''), to_char(i.invoice_date, 'YYYY-MM-DD'),
				to_char(i.due_date, 'YYYY-MM-DD'), i.status, i.total_amount::text, i.paid_amount::text,
				(i.total_amount - i.paid_amount)::text
			FROM invoices i
			LEFT JOIN customer_branches cb ON cb.tenant_id = i.tenant_id AND cb.customer_id = i.customer_id
			LEFT JOIN customers c ON c.id = i.customer_id AND c.firm_tenant_id = cb.firm_tenant_id` +
			filter + ` ORDER BY i.invoice_date DESC, i.created_at DESC` + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceInvoice
			if err := rows.Scan(
				&item.ID, &item.InvoiceNumber, &item.CustomerName, &item.InvoiceDate, &item.DueDate,
				&item.Status, &item.TotalAmount, &item.PaidAmount, &item.Outstanding,
			); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})

	return items, params.Meta(total), err
}

// ListTransactions returns transaction batches with their journal state, book and debit total.
func (r *WorkspaceRepository) ListTransactions(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceTransaction, models.PageMeta, error) {
	base, values := "t.tenant_id = $1", []any{tenantID}
	if params.BookScope != "" {
		base += " AND EXISTS (SELECT 1 FROM accounting_books scoped WHERE scoped.tenant_id=j.tenant_id AND scoped.id=j.book_id AND scoped.book_type=$2)"
		values = append(values, params.BookScope)
	}
	filter, args := buildListFilter(base, values, []string{"t.description", "t.reference", "t.batch_number"}, "j.state", "", params)
	items := make([]models.WorkspaceTransaction, 0, params.Limit)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		countQuery := `SELECT COUNT(*) FROM transactions t
			JOIN journal_entries j ON j.id = t.journal_entry_id AND j.tenant_id = t.tenant_id` + filter
		if err := tx.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
			return err
		}

		query := `SELECT t.id, t.reference, t.description, to_char(t.transaction_date, 'YYYY-MM-DD'),
				b.book_type, j.state,
				COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit = 'debit'), 0)::text
			FROM transactions t
			JOIN journal_entries j ON j.id = t.journal_entry_id AND j.tenant_id = t.tenant_id
			JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = j.tenant_id
			LEFT JOIN journal_line_items l ON l.journal_entry_id = j.id AND l.tenant_id = j.tenant_id` +
			filter + ` GROUP BY t.id, t.reference, t.description, t.transaction_date, b.book_type, j.state, t.created_at
			ORDER BY t.transaction_date DESC, t.created_at DESC` + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceTransaction
			if err := rows.Scan(
				&item.ID, &item.Reference, &item.Description, &item.TransactionDate,
				&item.BookType, &item.State, &item.Amount,
			); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})

	return items, params.Meta(total), err
}

// buildListFilter assembles a shared WHERE clause from the tenant scope, an optional
// search across the given columns, a status column and an optional boolean active column.
func buildListFilter(
	scope string,
	args []any,
	searchColumns []string,
	statusColumn string,
	activeExpression string,
	params models.PageParams,
) (string, []any) {
	clauses := []string{scope}

	if params.Search != "" {
		args = append(args, "%"+params.Search+"%")
		pattern := fmt.Sprintf("$%d", len(args))
		search := make([]string, 0, len(searchColumns))
		for _, column := range searchColumns {
			search = append(search, fmt.Sprintf("%s ILIKE %s", column, pattern))
		}
		clauses = append(clauses, "("+strings.Join(search, " OR ")+")")
	}

	if params.Status != "" {
		switch params.Status {
		case "active":
			if activeExpression != "" {
				clauses = append(clauses, activeExpression)
			} else if statusColumn != "" {
				args = append(args, params.Status)
				clauses = append(clauses, fmt.Sprintf("%s = $%d", statusColumn, len(args)))
			}
		case "inactive":
			if activeExpression != "" {
				clauses = append(clauses, "NOT ("+activeExpression+")")
			} else if statusColumn != "" {
				args = append(args, params.Status)
				clauses = append(clauses, fmt.Sprintf("%s = $%d", statusColumn, len(args)))
			}
		default:
			if statusColumn != "" {
				args = append(args, params.Status)
				clauses = append(clauses, fmt.Sprintf("%s = $%d", statusColumn, len(args)))
			}
		}
	}

	return " WHERE " + strings.Join(clauses, " AND "), args
}

func paginateClause(argCount int) string {
	return fmt.Sprintf(" LIMIT $%d OFFSET $%d", argCount+1, argCount+2)
}

func paginateArgs(args []any, params models.PageParams) []any {
	pageArgs := make([]any, len(args), len(args)+2)
	copy(pageArgs, args)
	return append(pageArgs, params.Limit, params.Offset)
}

// resolveFirmTenant walks up the tenant hierarchy to the owning firm, falling back to the
// tenant itself for platform-level or already-firm accounts.
func resolveFirmTenant(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) (uuid.UUID, error) {
	var firmID uuid.UUID
	err := tx.QueryRow(ctx, `
		WITH RECURSIVE chain AS (
			SELECT id, type, parent_id FROM tenants WHERE id = $1
			UNION ALL
			SELECT t.id, t.type, t.parent_id FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
		)
		SELECT id FROM chain WHERE type = 'firm' LIMIT 1`, tenantID).Scan(&firmID)
	if errors.Is(err, pgx.ErrNoRows) {
		return tenantID, nil
	}
	if err != nil {
		return tenantID, err
	}
	return firmID, nil
}
