package repository

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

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
			filter + " ORDER BY a.is_active DESC, a.account_code, a.id" + paginateClause(len(args))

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
	filter, args := buildListFilter("j.tenant_id = $1", []any{tenantID}, []string{"j.description", "j.reference", "j.id::text"}, "j.state", "", params)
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

		filter, args := buildListFilter("c.firm_tenant_id = $1 AND c.archived_at IS NULL", []any{firmID, tenantID}, []string{"c.name", "c.code"}, "", "cb.is_active", params)
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM customers c JOIN customer_branches cb ON cb.customer_id=c.id AND cb.firm_tenant_id=c.firm_tenant_id AND cb.tenant_id=$2"+filter, args...).Scan(&total); err != nil {
			return err
		}

		query := `WITH exposure AS (
            SELECT customer_id, COUNT(*) AS open_count, SUM(total_amount-paid_amount) AS outstanding
            FROM invoices WHERE tenant_id = $2 AND status IN ('sent','partial') GROUP BY customer_id
        ) SELECT c.id,c.code,c.name,COALESCE(c.email,''),COALESCE(c.phone,''),cb.credit_limit::text,
            COALESCE(e.open_count,0),COALESCE(e.outstanding,0)::text,cb.is_active
            FROM customers c JOIN customer_branches cb ON cb.customer_id=c.id AND cb.firm_tenant_id=c.firm_tenant_id AND cb.tenant_id=$2
            LEFT JOIN exposure e ON e.customer_id=c.id` + filter + ` ORDER BY c.name ASC` + paginateClause(len(args))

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

		query := `WITH reserved AS (SELECT invoice_id,SUM(amount) AS amount FROM invoice_payment_requests WHERE tenant_id=$1 AND status='pending' GROUP BY invoice_id)
            SELECT i.id, i.invoice_number, COALESCE(c.name, ''), to_char(i.invoice_date, 'YYYY-MM-DD'),
				to_char(i.due_date, 'YYYY-MM-DD'), i.status, i.total_amount::text, i.paid_amount::text,
				(i.total_amount - i.paid_amount)::text,i.invoice_type,COALESCE(r.amount,0)::text,GREATEST(i.total_amount-i.paid_amount-COALESCE(r.amount,0),0)::text
            FROM invoices i LEFT JOIN reserved r ON r.invoice_id=i.id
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
				&item.Status, &item.TotalAmount, &item.PaidAmount, &item.Outstanding, &item.InvoiceType, &item.PendingAmount, &item.AvailableToCollect,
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
		base += ` AND EXISTS (SELECT 1 FROM journal_line_items scoped_l
            JOIN accounts scoped_a ON scoped_a.id=scoped_l.account_id AND scoped_a.tenant_id=scoped_l.tenant_id
            JOIN chart_of_accounts scoped_c ON scoped_c.id=scoped_a.chart_account_id AND scoped_c.tenant_id=scoped_a.tenant_id
            WHERE scoped_l.journal_entry_id=j.id AND scoped_l.tenant_id=j.tenant_id AND (
                ($2='sales' AND scoped_c.type='income') OR
                (scoped_c.type='asset' AND CASE WHEN lower(scoped_a.name) LIKE '%petty%' THEN 'petty_cash'
                    WHEN lower(scoped_a.name) LIKE '%bank%' THEN 'bank'
                    WHEN lower(scoped_a.name) LIKE '%cash%' THEN 'cash' END=$2)))`
		values = append(values, params.BookScope)
	}
	// One register row per journal, including journals created without a transaction wrapper.
	registerCTE := `WITH registers AS (
        SELECT DISTINCT ON (j.id) COALESCE(t.id,j.id) AS id,j.id AS journal_entry_id,j.tenant_id,
            COALESCE(t.reference,j.reference) AS reference,COALESCE(t.description,j.description) AS description,
            COALESCE(t.batch_number,'') AS batch_number,j.entry_date AS transaction_date,
            COALESCE(t.created_at,j.created_at) AS created_at
        FROM journal_entries j LEFT JOIN transactions t ON t.journal_entry_id=j.id AND t.tenant_id=j.tenant_id
        WHERE j.tenant_id=$1 ORDER BY j.id,t.created_at,t.id
    ) `
	filter, args := buildListFilter(base, values, []string{"t.description", "t.reference", "t.batch_number"}, "j.state", "", params)
	items := make([]models.WorkspaceTransaction, 0, params.Limit)
	var total int

	scopePredicate := "TRUE"
	if params.BookScope != "" {
		scopePredicate = `(($2='sales' AND c.type='income') OR (c.type='asset' AND CASE
          WHEN lower(a.name) LIKE '%petty%' THEN 'petty_cash' WHEN lower(a.name) LIKE '%bank%' THEN 'bank'
          WHEN lower(a.name) LIKE '%cash%' THEN 'cash' END=$2))`
	}
	debitExpr := "COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit='debit' AND " + scopePredicate + "),0)"
	creditExpr := "COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit='credit' AND " + scopePredicate + "),0)"
	scopedDebits, scopedCredits := "''", "''"
	if params.BookScope != "" {
		scopedDebits, scopedCredits = debitExpr+"::text", creditExpr+"::text"
	}

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		countQuery := registerCTE + `SELECT COUNT(*) FROM registers t
            JOIN journal_entries j ON j.id=t.journal_entry_id AND j.tenant_id=t.tenant_id` + filter
		if err := tx.QueryRow(ctx, countQuery, args...).Scan(&total); err != nil {
			return err
		}

		query := registerCTE + `SELECT t.id, t.journal_entry_id, t.reference, t.description, to_char(t.transaction_date, 'YYYY-MM-DD'),
				b.book_type, j.state,
				GREATEST(` + debitExpr + `,` + creditExpr + `)::text,
				to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),` + scopedDebits + `,` + scopedCredits + `
			FROM registers t
			JOIN journal_entries j ON j.id = t.journal_entry_id AND j.tenant_id = t.tenant_id
			JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = j.tenant_id
			LEFT JOIN journal_line_items l ON l.journal_entry_id = j.id AND l.tenant_id = j.tenant_id
            LEFT JOIN accounts a ON a.id=l.account_id AND a.tenant_id=j.tenant_id
            LEFT JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=j.tenant_id` +
			filter + ` GROUP BY t.id, t.journal_entry_id, t.reference, t.description, t.transaction_date, b.book_type, j.state, t.created_at
			ORDER BY t.transaction_date DESC, t.created_at DESC` + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var item models.WorkspaceTransaction
			if err := rows.Scan(
				&item.ID, &item.JournalEntryID, &item.Reference, &item.Description, &item.TransactionDate,
				&item.BookType, &item.State, &item.Amount, &item.CreatedAt, &item.BookDebits, &item.BookCredits,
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

// ListBooks returns the branch's active and inactive accounting books.
func (r *WorkspaceRepository) ListBooks(
	ctx context.Context,
	tenantID uuid.UUID,
) ([]models.WorkspaceBook, error) {
	books := make([]models.WorkspaceBook, 0, 4)
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, book_type, name, is_active
			FROM accounting_books
			WHERE tenant_id = $1
			ORDER BY book_type ASC`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()

		for rows.Next() {
			var b models.WorkspaceBook
			if err := rows.Scan(&b.ID, &b.BookType, &b.Name, &b.IsActive); err != nil {
				return err
			}
			books = append(books, b)
		}
		return rows.Err()
	})
	return books, err
}

// CreateAccount creates a chart_of_accounts entry and its linked posting account in one transaction.
func (r *WorkspaceRepository) CreateAccount(
	ctx context.Context,
	tenantID uuid.UUID,
	in models.CreateAccountInput,
) (*models.WorkspaceAccount, error) {
	var created models.WorkspaceAccount
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var chartID uuid.UUID
		err := tx.QueryRow(ctx, `
			INSERT INTO chart_of_accounts (tenant_id, code, name, type, is_active)
			VALUES ($1, $2, $3, $4, TRUE)
			ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name, type = EXCLUDED.type, updated_at = NOW()
			RETURNING id`,
			tenantID, in.Code, in.Name, in.Type,
		).Scan(&chartID)
		if err != nil {
			return err
		}

		return tx.QueryRow(ctx, `
			INSERT INTO accounts (tenant_id, chart_account_id, account_code, name, opening_balance, is_active)
			VALUES ($1, $2, $3, $4, $5::numeric(15,2), TRUE)
			RETURNING id, account_code, name, $6, opening_balance::text, is_active`,
			tenantID, chartID, in.Code, in.Name, in.OpeningBalance, in.Type,
		).Scan(&created.ID, &created.Code, &created.Name, &created.Type, &created.OpeningBalance, &created.IsActive)
	})
	if err != nil {
		return nil, err
	}
	return &created, nil
}

// UpdateAccount updates a posting account's name and/or active flag.
func (r *WorkspaceRepository) UpdateAccount(
	ctx context.Context,
	tenantID, accountID uuid.UUID,
	in models.UpdateAccountInput,
) (*models.WorkspaceAccount, error) {
	var updated models.WorkspaceAccount
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var chartID uuid.UUID
		err := tx.QueryRow(ctx, `
			UPDATE accounts
			SET name = COALESCE($3, name),
			    is_active = COALESCE($4, is_active),
			    updated_at = NOW()
			WHERE tenant_id = $1 AND id = $2
			RETURNING id, chart_account_id, account_code, name, opening_balance::text, is_active`,
			tenantID, accountID, in.Name, in.IsActive,
		).Scan(&updated.ID, &chartID, &updated.Code, &updated.Name, &updated.OpeningBalance, &updated.IsActive)
		if err != nil {
			return err
		}

		return tx.QueryRow(ctx, `
			UPDATE chart_of_accounts
			SET name = COALESCE($3, name),
			    is_active = COALESCE($4, is_active),
			    updated_at = NOW()
			WHERE tenant_id = $1 AND id = $2
			RETURNING type`,
			tenantID, chartID, in.Name, in.IsActive,
		).Scan(&updated.Type)
	})
	if err != nil {
		return nil, err
	}
	return &updated, nil
}

// CreateTransaction atomically creates a balanced draft journal entry and its linked transaction row.
func (r *WorkspaceRepository) CreateTransaction(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateTransactionInput,
) (*models.WorkspaceTransaction, error) {
	var created models.WorkspaceTransaction
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var bookID uuid.UUID
		if err := tx.QueryRow(ctx, `
			SELECT id FROM accounting_books
			WHERE tenant_id = $1 AND book_type = $2 AND is_active = TRUE`,
			tenantID, in.BookType,
		).Scan(&bookID); err != nil {
			return errors.New("accounting book is missing or inactive")
		}
		if in.BookType == "bank" {
			var includesBankAccount bool
			if err := tx.QueryRow(ctx, `
				SELECT EXISTS (
					SELECT 1
					FROM accounts a
					JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
					WHERE a.tenant_id = $1
					  AND a.id IN ($2, $3)
					  AND a.is_active = TRUE
					  AND c.is_active = TRUE
					  AND c.type = 'asset'
					  AND LOWER(a.name) LIKE '%bank%'
				)`, tenantID, in.DebitAccountID, in.CreditAccountID).Scan(&includesBankAccount); err != nil {
				return err
			}
			if !includesBankAccount {
				return fmt.Errorf("%w: bank book transactions must include a bank asset account", models.ErrInvalidTransaction)
			}
		}

		// Enforce hierarchical period lock date, petty cash cap, and governance approval threshold.
		var lockDate string
		var pettyCashCap float64 = 10000
		var approvalThreshold float64 = 1000000.00
		var outgoingThreshold float64 = 100000.00
		var requireCheque bool = true
		var requireOutgoing bool = true
		_ = tx.QueryRow(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
			)
			SELECT COALESCE(to_char(gp.period_lock_date, 'YYYY-MM-DD'), ''),
			       gp.petty_cash_voucher_cap_lkr::float8,
			       gp.approval_threshold_lkr::float8,
			       gp.outgoing_threshold_lkr::float8,
			       gp.require_cheque_approval,
			       gp.require_outgoing_approval
			FROM chain c JOIN governance_policies gp ON gp.tenant_id = c.id
			ORDER BY c.depth ASC LIMIT 1`, tenantID).Scan(
			&lockDate, &pettyCashCap, &approvalThreshold, &outgoingThreshold, &requireCheque, &requireOutgoing,
		)
		if lockDate != "" && in.TransactionDate <= lockDate {
			return fmt.Errorf("%w: period is locked through %s; backdated transactions are not allowed", ErrReceiptPeriodLocked, lockDate)
		}
		if in.Reference != "" {
			var referenceInUse bool
			if err := tx.QueryRow(ctx, `
				SELECT EXISTS (
					SELECT 1 FROM journal_entries
					WHERE tenant_id = $1 AND reference = $2 AND state <> 'cancelled'
				)`, tenantID, in.Reference).Scan(&referenceInUse); err != nil {
				return err
			}
			if referenceInUse {
				return fmt.Errorf("%w: reference is already used; enter a different reference", ErrConflict)
			}
		}
		if in.BookType == "cash" {
			var isClosed bool
			_ = tx.QueryRow(ctx, `
				SELECT EXISTS(
					SELECT 1 FROM daily_cash_closes
					WHERE tenant_id = $1 AND close_date = $2::date AND status = 'closed'
				)`, tenantID, in.TransactionDate).Scan(&isClosed)
			if isClosed {
				return fmt.Errorf("%w: cash book for %s is already closed; cannot record new cash transactions", ErrReceiptDayLocked, in.TransactionDate)
			}
		}
		var amt float64
		_, _ = fmt.Sscanf(in.Amount, "%f", &amt)
		if in.BookType == "petty_cash" && pettyCashCap > 0 {
			// Only enforce the per-voucher expense cap when spending FROM petty cash (crediting petty cash),
			// not when replenishing/topping up the petty cash imprest fund (debiting petty cash).
			var isReplenishment bool
			_ = tx.QueryRow(ctx, `
				SELECT EXISTS(
					SELECT 1 FROM accounts
					WHERE id = $1 AND tenant_id = $2 AND LOWER(name) LIKE '%petty%'
				)`, in.DebitAccountID, tenantID).Scan(&isReplenishment)
			if !isReplenishment && amt > pettyCashCap {
				return fmt.Errorf("%w: petty cash voucher exceeds branch cap of LKR %.2f", models.ErrInvalidTransaction, pettyCashCap)
			}
		}

		var journalID uuid.UUID
		if err := tx.QueryRow(ctx, `
			INSERT INTO journal_entries (tenant_id, book_id, entry_date, reference, description, state, created_by)
			VALUES ($1, $2, $3::date, $4, $5, 'draft', $6)
			RETURNING id`,
			tenantID, bookID, in.TransactionDate, in.Reference, in.Description, actorID,
		).Scan(&journalID); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
			VALUES ($1, $2, $3, $4::numeric(15,2), 'debit', $5, 0),
			       ($1, $2, $6, $4::numeric(15,2), 'credit', $5, 1)`,
			tenantID, journalID, in.DebitAccountID, in.Amount, in.Description, in.CreditAccountID,
		); err != nil {
			return err
		}

		if err := checkCashJournalDateTx(ctx, tx, tenantID, journalID); err != nil {
			return err
		}

		batch := "TXN-" + uuid.New().String()[:8]
		created.JournalEntryID = journalID
		if err := tx.QueryRow(ctx, `
			INSERT INTO transactions (tenant_id, journal_entry_id, transaction_date, batch_number, reference, description)
			VALUES ($1, $2, $3::date, $4, $5, $6)
			RETURNING id, reference, description, to_char(transaction_date, 'YYYY-MM-DD')`,
			tenantID, journalID, in.TransactionDate, batch, in.Reference, in.Description,
		).Scan(&created.ID, &created.Reference, &created.Description, &created.TransactionDate); err != nil {
			return err
		}

		// Determine whether this entry requires approval or auto-posts under governance thresholds.
		var requireApproval bool = false
		_ = tx.QueryRow(ctx, `
			SELECT require_journal_approval FROM branch_workflow_settings WHERE tenant_id = $1`,
			tenantID,
		).Scan(&requireApproval)

		var hasOutgoing bool
		_ = tx.QueryRow(ctx, `
			SELECT EXISTS(
				SELECT 1 FROM accounts a
				JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
				WHERE a.id = $1 AND a.tenant_id = $2 AND c.type IN ('expense', 'cogs')
			)`, in.DebitAccountID, tenantID).Scan(&hasOutgoing)

		refDesc := strings.ToLower(in.Reference + " " + in.Description)
		needsApproval := requireApproval ||
			amt >= approvalThreshold ||
			(requireCheque && containsAny(refDesc, "cheque", "chq", "check")) ||
			(requireOutgoing && hasOutgoing && amt >= outgoingThreshold)

		if !needsApproval {
			if _, err := tx.Exec(ctx, `
				UPDATE journal_entries
				SET state = 'posted', posted_by = $3, posted_at = NOW(), updated_at = NOW()
				WHERE id = $1 AND tenant_id = $2 AND state = 'draft'`,
				journalID, tenantID, actorID,
			); err != nil {
				return err
			}
			created.State = string(models.JournalStatePosted)
		} else {
			req := &models.ApprovalRequest{}
			if err := submitJournalApprovalTx(ctx, tx, tenantID, journalID, actorID, req, nil); err != nil {
				return err
			}
			created.State = string(models.JournalStatePendingApproval)
		}
		return nil
	})
	if err != nil {
		return nil, mapPGError(err)
	}
	created.BookType = in.BookType
	created.Amount = in.Amount
	return &created, nil
}

// CreateCustomer creates a firm-level customer and links it to the current branch atomically.
func (r *WorkspaceRepository) CreateCustomer(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateCustomerInput,
) (*models.WorkspaceCustomer, error) {
	var created models.WorkspaceCustomer
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		firmID, err := resolveFirmTenant(ctx, tx, tenantID)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT set_config('app.firm_tenant_id',$1,true), set_config('app.user_id',$2,true)`, firmID.String(), actorID.String()); err != nil {
			return err
		}

		custID := uuid.New()
		code := strings.ToUpper(strings.TrimSpace(in.Code))
		if code == "" {
			firmCode := resolveTenantShortCode(ctx, tx, firmID)
			var seqErr error
			code, seqErr = nextDocumentNumber(ctx, tx, firmID, "customer", "all", fmt.Sprintf("CUST-%s", firmCode))
			if seqErr != nil {
				return seqErr
			}
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO customers (id, firm_tenant_id, code, name, legal_name, email, phone, address, created_by)
			VALUES ($1, $2, $3, $4, $4, $5, $6, '{}'::jsonb, $7)
			RETURNING id, code, name, COALESCE(email,''), COALESCE(phone,'')`,
			custID, firmID, code, in.Name, in.Email, in.Phone, actorID,
		).Scan(&created.ID, &created.Code, &created.Name, &created.Email, &created.Phone); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO customer_branches (tenant_id, firm_tenant_id, customer_id, branch_code, is_active, credit_limit, payment_terms_days)
			VALUES ($1, $2, $3, $4, TRUE, $5::numeric(15,2), 30)`,
			tenantID, firmID, custID, code, optionalCreditValue(in.CreditLimit),
		); err != nil {
			return err
		}
		if in.CreditLimit != "" {
			created.CreditLimit = &in.CreditLimit
		}
		created.Outstanding = "0.00"
		created.IsActive = true
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &created, nil
}

// UpdateCustomer updates customer contact details and branch credit/active status.
func (r *WorkspaceRepository) UpdateCustomer(
	ctx context.Context,
	tenantID, customerID uuid.UUID,
	in models.UpdateCustomerInput,
) (*models.WorkspaceCustomer, error) {
	var updated models.WorkspaceCustomer
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		firmID, err := resolveFirmTenant(ctx, tx, tenantID)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT set_config('app.firm_tenant_id',$1,true)`, firmID.String()); err != nil {
			return err
		}

		if err := tx.QueryRow(ctx, `
			UPDATE customers
			SET name = COALESCE($3, name),
			    email = COALESCE($4, email),
			    phone = COALESCE($5, phone),
			    updated_at = NOW()
			WHERE firm_tenant_id = $1 AND id = $2
			RETURNING id, code, name, COALESCE(email,''), COALESCE(phone,'')`,
			firmID, customerID, in.Name, in.Email, in.Phone,
		).Scan(&updated.ID, &updated.Code, &updated.Name, &updated.Email, &updated.Phone); err != nil {
			return err
		}

		return tx.QueryRow(ctx, `
			UPDATE customer_branches
			SET credit_limit = CASE WHEN $5 THEN NULLIF($3,'')::numeric(15,2) ELSE credit_limit END,
			    is_active = COALESCE($4, is_active),
			    updated_at = NOW()
			WHERE tenant_id = $1 AND customer_id = $2
			RETURNING credit_limit::text, is_active`,
			tenantID, customerID, in.CreditLimit, in.IsActive, in.CreditLimit != nil,
		).Scan(&updated.CreditLimit, &updated.IsActive)
	})
	if err != nil {
		return nil, err
	}
	updated.Outstanding = "0.00"
	return &updated, nil
}

// CreateInvoice creates a draft invoice and its line items atomically.
func (r *WorkspaceRepository) CreateInvoice(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateInvoiceInput,
	subtotal, taxAmount, totalAmount string,
	lineTotals, lineTaxes []string,
) (*models.WorkspaceInvoice, error) {
	var created models.WorkspaceInvoice
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		invID := uuid.New()
		total, err := decimal.NewFromString(totalAmount)
		if err != nil {
			return err
		}
		customerName, err := checkCustomerCreditTx(ctx, tx, tenantID, in.CustomerID, uuid.Nil, total, in.InvoiceType != "cash")
		if err != nil {
			return err
		}

		invoiceNumber := strings.TrimSpace(in.InvoiceNumber)
		if invoiceNumber == "" {
			year := time.Now().Format("2006")
			branchCode := resolveTenantShortCode(ctx, tx, tenantID)
			var seqErr error
			invoiceNumber, seqErr = nextDocumentNumber(ctx, tx, tenantID, "invoice", year, fmt.Sprintf("INV-%s-%s", branchCode, year))
			if seqErr != nil {
				return seqErr
			}
		}

		if err := tx.QueryRow(ctx, `
			INSERT INTO invoices (id, tenant_id, invoice_number, customer_id, invoice_date, due_date, status, subtotal, tax_amount, total_amount, paid_amount, created_by, invoice_type)
			VALUES ($1, $2, $3, $4, $5::date, $6::date, 'draft', $7::numeric(15,2), $8::numeric(15,2), $9::numeric(15,2), 0, $10, $11)
			RETURNING id, invoice_number, to_char(invoice_date,'YYYY-MM-DD'), to_char(due_date,'YYYY-MM-DD'), status, total_amount::text, paid_amount::text`,
			invID, tenantID, invoiceNumber, in.CustomerID, in.InvoiceDate, in.DueDate, subtotal, taxAmount, totalAmount, actorID, in.InvoiceType,
		).Scan(&created.ID, &created.InvoiceNumber, &created.InvoiceDate, &created.DueDate, &created.Status, &created.TotalAmount, &created.PaidAmount); err != nil {
			return err
		}

		for i, line := range in.Lines {
			taxRate := line.TaxRate
			if strings.TrimSpace(taxRate) == "" {
				taxRate = "0.00"
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO invoice_line_items (id, tenant_id, invoice_id, item_description, quantity, unit_price, discount_amount, line_total, tax_rate, tax_amount, sort_order)
				VALUES ($1, $2, $3, $4, $5::numeric(15,2), $6::numeric(15,2), 0, $7::numeric(15,2), $8::numeric(5,2), $9::numeric(15,2), $10)`,
				uuid.New(), tenantID, invID, line.Description, line.Quantity, line.UnitPrice, lineTotals[i], taxRate, lineTaxes[i], i,
			); err != nil {
				return err
			}
		}
		created.InvoiceType = in.InvoiceType
		created.CustomerName = customerName
		created.Outstanding = created.TotalAmount
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &created, nil
}

// TransitionInvoiceStatus transitions an invoice from expectedFrom -> toStatus.
// When transitioning to "sent", it atomically posts a balanced Sales Journal entry
// (Dr Accounts Receivable / Cr Sales Revenue) respecting the branch approval threshold.
func (r *WorkspaceRepository) TransitionInvoiceStatus(
	ctx context.Context,
	tenantID, invoiceID uuid.UUID,
	allowedFrom []string,
	toStatus string,
	actorAudit ...*models.AuditLog,
) (*models.WorkspaceInvoice, error) {
	var updated models.WorkspaceInvoice
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var actorID uuid.UUID
		var prevStatus, subtotalStr, taxAmountStr string
		var customerID uuid.UUID
		var invoiceType string
		var invoiceTotal decimal.Decimal
		if err := tx.QueryRow(ctx, `SELECT customer_id,invoice_type,total_amount FROM invoices WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, tenantID, invoiceID).Scan(&customerID, &invoiceType, &invoiceTotal); err != nil {
			return err
		}
		if toStatus == "sent" {
			if _, err := checkCustomerCreditTx(ctx, tx, tenantID, customerID, invoiceID, invoiceTotal, invoiceType != "cash"); err != nil {
				return err
			}
		}
		if toStatus == "cancelled" {
			var hasPayments bool
			if err := tx.QueryRow(ctx, `SELECT paid_amount>0 OR EXISTS(SELECT 1 FROM invoice_payment_requests WHERE tenant_id=$1 AND invoice_id=$2 AND status='pending') FROM invoices WHERE tenant_id=$1 AND id=$2`, tenantID, invoiceID).Scan(&hasPayments); err != nil {
				return err
			}
			if hasPayments {
				return ErrConflict
			}
		}
		_ = tx.QueryRow(ctx, `SELECT status FROM invoices WHERE id = $1 AND tenant_id = $2`, invoiceID, tenantID).Scan(&prevStatus)
		err := tx.QueryRow(ctx, `
			UPDATE invoices i
			SET status = $3, updated_at = NOW()
			FROM customers c
			WHERE i.id = $1 AND i.tenant_id = $2 AND i.customer_id = c.id AND i.status = ANY($4)
			RETURNING i.id, i.invoice_number, c.name, to_char(i.invoice_date,'YYYY-MM-DD'), to_char(i.due_date,'YYYY-MM-DD'),
			          i.status, i.total_amount::text, i.paid_amount::text, (i.total_amount - i.paid_amount)::text,
			          i.subtotal::text, i.tax_amount::text, i.created_by`,
			invoiceID, tenantID, toStatus, allowedFrom,
		).Scan(&updated.ID, &updated.InvoiceNumber, &updated.CustomerName, &updated.InvoiceDate, &updated.DueDate,
			&updated.Status, &updated.TotalAmount, &updated.PaidAmount, &updated.Outstanding,
			&subtotalStr, &taxAmountStr, &actorID)
		if len(actorAudit) > 0 && actorAudit[0] != nil && actorAudit[0].ActorID != nil {
			actorID = *actorAudit[0].ActorID
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}

		// Auto-post balanced Sales Journal entry when an invoice is issued/sent,
		// or auto-reverse when a previously sent invoice is cancelled.
		if toStatus == "sent" || (toStatus == "cancelled" && prevStatus == "sent") {
			// Enforce hierarchical period lock date before posting into the ledger.
			var lockDate string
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
			if lockDate != "" && updated.InvoiceDate <= lockDate {
				return fmt.Errorf("accounting period is locked through %s; cannot post invoice dated %s", lockDate, updated.InvoiceDate)
			}

			var salesBookID, arAccountID, revAccountID, taxAccountID uuid.UUID
			_ = tx.QueryRow(ctx, `
				SELECT id FROM accounting_books
				WHERE tenant_id = $1 AND book_type = 'sales' AND is_active = TRUE
				LIMIT 1`, tenantID).Scan(&salesBookID)

			_ = tx.QueryRow(ctx, `
				SELECT a.id FROM accounts a
				JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
				WHERE a.tenant_id = $1 AND a.is_active = TRUE AND c.type = 'asset'
				ORDER BY CASE WHEN LOWER(a.name) LIKE '%receivable%' THEN 0 WHEN c.code LIKE '12%' THEN 1 ELSE 2 END, a.created_at ASC
				LIMIT 1`, tenantID).Scan(&arAccountID)

			_ = tx.QueryRow(ctx, `
				SELECT a.id FROM accounts a
				JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
				WHERE a.tenant_id = $1 AND a.is_active = TRUE AND c.type = 'income'
				ORDER BY CASE WHEN LOWER(a.name) LIKE '%sales%' THEN 0 ELSE 1 END, a.created_at ASC
				LIMIT 1`, tenantID).Scan(&revAccountID)

			_ = tx.QueryRow(ctx, `
				SELECT a.id FROM accounts a
				JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
				WHERE a.tenant_id = $1 AND a.is_active = TRUE AND c.type = 'liability'
				ORDER BY CASE WHEN LOWER(a.name) LIKE '%vat%' OR LOWER(a.name) LIKE '%tax%' THEN 0 ELSE 1 END, a.created_at ASC
				LIMIT 1`, tenantID).Scan(&taxAccountID)

			var amt, taxAmt float64
			_, _ = fmt.Sscanf(updated.TotalAmount, "%f", &amt)
			_, _ = fmt.Sscanf(taxAmountStr, "%f", &taxAmt)

			if amt > 0 {
				if salesBookID == uuid.Nil || arAccountID == uuid.Nil || revAccountID == uuid.Nil || arAccountID == revAccountID {
					return errors.New("cannot post invoice to ledger: branch is missing an active Sales book, Accounts Receivable, or Sales Income account")
				}

				isReversal := toStatus == "cancelled"
				desc := fmt.Sprintf("Sales invoice %s — %s", updated.InvoiceNumber, updated.CustomerName)
				batch := "INV-" + updated.InvoiceNumber
				journalRef := "SALE-" + updated.InvoiceNumber
				if isReversal {
					desc = fmt.Sprintf("Reversal of cancelled invoice %s — %s", updated.InvoiceNumber, updated.CustomerName)
					batch = "REV-" + updated.InvoiceNumber
					journalRef = "REV-" + updated.InvoiceNumber
				}
				var journalID uuid.UUID
				if err := tx.QueryRow(ctx, `
					INSERT INTO journal_entries (tenant_id, book_id, entry_date, reference, description, state, created_by)
					VALUES ($1, $2, $3::date, $4, $5, 'draft', $6)
					RETURNING id`,
					tenantID, salesBookID, updated.InvoiceDate, journalRef, desc, actorID,
				).Scan(&journalID); err != nil {
					return err
				}

				useTaxSplit := taxAmt > 0 && taxAccountID != uuid.Nil && taxAccountID != arAccountID && taxAccountID != revAccountID
				if useTaxSplit {
					if !isReversal {
						// Issue: Dr AR (total), Cr Sales Income (subtotal), Cr Tax/VAT Payable (tax)
						if _, err := tx.Exec(ctx, `
							INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
							VALUES ($1, $2, $3, $4::numeric(15,2), 'debit', $5, 0),
							       ($1, $2, $6, $7::numeric(15,2), 'credit', $5, 1),
							       ($1, $2, $8, $9::numeric(15,2), 'credit', $5, 2)`,
							tenantID, journalID, arAccountID, updated.TotalAmount, desc,
							revAccountID, subtotalStr, taxAccountID, taxAmountStr,
						); err != nil {
							return err
						}
					} else {
						// Reversal: Dr Sales Income (subtotal), Dr Tax/VAT Payable (tax), Cr AR (total)
						if _, err := tx.Exec(ctx, `
							INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
							VALUES ($1, $2, $3, $4::numeric(15,2), 'debit', $5, 0),
							       ($1, $2, $6, $7::numeric(15,2), 'debit', $5, 1),
							       ($1, $2, $8, $9::numeric(15,2), 'credit', $5, 2)`,
							tenantID, journalID, revAccountID, subtotalStr, desc,
							taxAccountID, taxAmountStr, arAccountID, updated.TotalAmount,
						); err != nil {
							return err
						}
					}
				} else {
					debitAcc, creditAcc := arAccountID, revAccountID
					if isReversal {
						debitAcc, creditAcc = revAccountID, arAccountID
					}
					if _, err := tx.Exec(ctx, `
						INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
						VALUES ($1, $2, $3, $4::numeric(15,2), 'debit', $5, 0),
						       ($1, $2, $6, $4::numeric(15,2), 'credit', $5, 1)`,
						tenantID, journalID, debitAcc, updated.TotalAmount, desc, creditAcc,
					); err != nil {
						return err
					}
				}

				if _, err := tx.Exec(ctx, `
					INSERT INTO transactions (tenant_id, journal_entry_id, transaction_date, batch_number, reference, description)
					VALUES ($1, $2, $3::date, $4, $5, $6)`,
					tenantID, journalID, updated.InvoiceDate, batch, updated.InvoiceNumber, desc,
				); err != nil {
					return err
				}

				var requireApproval bool = false
				_ = tx.QueryRow(ctx, `
					SELECT require_journal_approval FROM branch_workflow_settings WHERE tenant_id = $1`,
					tenantID,
				).Scan(&requireApproval)

				var approvalThreshold float64 = 1000000.00
				_ = tx.QueryRow(ctx, `
					WITH RECURSIVE chain AS (
						SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
						UNION ALL
						SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
					)
					SELECT gp.approval_threshold_lkr::float8
					FROM chain c JOIN governance_policies gp ON gp.tenant_id = c.id
					ORDER BY c.depth ASC LIMIT 1`, tenantID).Scan(&approvalThreshold)

				if !requireApproval && amt < approvalThreshold {
					if _, err := tx.Exec(ctx, `
						UPDATE journal_entries
						SET state = 'posted', posted_by = $3, posted_at = NOW(), updated_at = NOW()
						WHERE id = $1 AND tenant_id = $2 AND state = 'draft'`,
						journalID, tenantID, actorID,
					); err != nil {
						return err
					}
				} else {
					req := &models.ApprovalRequest{}
					if err := submitJournalApprovalTx(ctx, tx, tenantID, journalID, actorID, req, invoiceIssueAudit(tenantID, actorID, invoiceID, actorAudit)); err != nil {
						return err
					}
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &updated, nil
}

// GetInvoicePDFData fetches an invoice and its line items for PDF rendering.
func (r *WorkspaceRepository) GetInvoicePDFData(
	ctx context.Context,
	tenantID, invoiceID uuid.UUID,
) (models.WorkspaceInvoice, string, string, []struct {
	Description string
	Quantity    string
	UnitPrice   string
	LineTotal   string
}, error) {
	var inv models.WorkspaceInvoice
	var subtotal, taxAmount string
	var lines []struct {
		Description string
		Quantity    string
		UnitPrice   string
		LineTotal   string
	}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			SELECT i.id, i.invoice_number, c.name, to_char(i.invoice_date,'YYYY-MM-DD'), to_char(i.due_date,'YYYY-MM-DD'),
			       i.status, i.subtotal::text, i.tax_amount::text, i.total_amount::text, i.paid_amount::text, (i.total_amount - i.paid_amount)::text
			FROM invoices i
			JOIN customers c ON c.id = i.customer_id
			WHERE i.id = $1 AND i.tenant_id = $2`,
			invoiceID, tenantID,
		).Scan(&inv.ID, &inv.InvoiceNumber, &inv.CustomerName, &inv.InvoiceDate, &inv.DueDate,
			&inv.Status, &subtotal, &taxAmount, &inv.TotalAmount, &inv.PaidAmount, &inv.Outstanding); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT item_description, quantity::text, unit_price::text, line_total::text
			FROM invoice_line_items
			WHERE tenant_id = $1 AND invoice_id = $2
			ORDER BY sort_order ASC`, tenantID, invoiceID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var l struct {
				Description string
				Quantity    string
				UnitPrice   string
				LineTotal   string
			}
			if err := rows.Scan(&l.Description, &l.Quantity, &l.UnitPrice, &l.LineTotal); err != nil {
				return err
			}
			lines = append(lines, l)
		}
		return rows.Err()
	})
	return inv, subtotal, taxAmount, lines, err
}

// QueryPostedAccountBalances aggregates posted journal lines per account over an optional date range.
func (r *WorkspaceRepository) QueryPostedAccountBalances(
	ctx context.Context,
	tenantID uuid.UUID,
	fromDate, toDate string,
) ([]models.ReportAccountLine, error) {
	lines := make([]models.ReportAccountLine, 0)
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT a.id, a.account_code, a.name, COALESCE(c.type, ''),
			       COALESCE(SUM(l.amount) FILTER (WHERE j.id IS NOT NULL AND l.debit_credit = 'debit'), 0)::text AS debit_total,
			       COALESCE(SUM(l.amount) FILTER (WHERE j.id IS NOT NULL AND l.debit_credit = 'credit'), 0)::text AS credit_total
			FROM accounts a
			LEFT JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
			LEFT JOIN journal_line_items l ON l.account_id = a.id AND l.tenant_id = a.tenant_id
			LEFT JOIN journal_entries j ON j.id = l.journal_entry_id AND j.tenant_id = a.tenant_id
			       AND j.state = 'posted'
			       AND ($2 = '' OR j.entry_date >= $2::date)
			       AND ($3 = '' OR j.entry_date <= $3::date)
			WHERE a.tenant_id = $1
			GROUP BY a.id, a.account_code, a.name, c.type
			ORDER BY a.account_code ASC`,
			tenantID, fromDate, toDate,
		)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item models.ReportAccountLine
			if err := rows.Scan(&item.AccountID, &item.Code, &item.Name, &item.Type, &item.DebitTotal, &item.CreditTotal); err != nil {
				return err
			}
			lines = append(lines, item)
		}
		return rows.Err()
	})
	return lines, err
}

// QueryPostedCashFlow aggregates posted debit/credit totals for cash, petty_cash, and bank books.
func (r *WorkspaceRepository) QueryPostedCashFlow(
	ctx context.Context,
	tenantID uuid.UUID,
	fromDate, toDate string,
) ([]models.CashFlowBookLine, error) {
	books := make([]models.CashFlowBookLine, 0, 3)
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
            WITH scoped_accounts AS (
                SELECT a.id, a.opening_balance,
                    CASE WHEN lower(a.name) LIKE '%petty%' THEN 'petty_cash'
                         WHEN lower(a.name) LIKE '%bank%' THEN 'bank'
                         WHEN lower(a.name) LIKE '%cash%' THEN 'cash' END AS book_type
                FROM accounts a JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id
                WHERE a.tenant_id=$1 AND c.type='asset'
            ), openings AS (
                SELECT book_type, SUM(opening_balance) AS amount FROM scoped_accounts GROUP BY book_type
            ), movements AS (
                SELECT a.book_type,
                    COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit='debit' AND ($2='' OR j.entry_date >= NULLIF($2,'')::date)),0) AS inflows,
                    COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit='credit' AND ($2='' OR j.entry_date >= NULLIF($2,'')::date)),0) AS outflows,
                    COALESCE(SUM(CASE WHEN l.debit_credit='debit' THEN l.amount ELSE -l.amount END) FILTER (WHERE $2<>'' AND j.entry_date < NULLIF($2,'')::date),0) AS prior
                FROM scoped_accounts a
                JOIN journal_line_items l ON l.account_id=a.id AND l.tenant_id=$1
                JOIN journal_entries j ON j.id=l.journal_entry_id AND j.tenant_id=$1
                WHERE j.state='posted' AND ($3='' OR j.entry_date <= NULLIF($3,'')::date)
                GROUP BY a.book_type
            )
            SELECT b.book_type,b.name,COALESCE(m.inflows,0)::text,COALESCE(m.outflows,0)::text,
                   (COALESCE(o.amount,0)+COALESCE(m.prior,0))::text,
                   (COALESCE(o.amount,0)+COALESCE(m.prior,0)+COALESCE(m.inflows,0)-COALESCE(m.outflows,0))::text
            FROM accounting_books b
            LEFT JOIN openings o ON o.book_type=b.book_type
            LEFT JOIN movements m ON m.book_type=b.book_type
            WHERE b.tenant_id=$1 AND b.book_type IN ('cash','petty_cash','bank')
            ORDER BY b.book_type`, tenantID, fromDate, toDate)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var b models.CashFlowBookLine
			if err := rows.Scan(&b.BookType, &b.BookName, &b.Inflows, &b.Outflows, &b.OpeningBalance, &b.ClosingBalance); err != nil {
				return err
			}
			books = append(books, b)
		}
		return rows.Err()
	})
	return books, err
}

// GetBranchCapabilitiesOverrides returns saved role-permission overrides and workflow settings for a branch.
func (r *WorkspaceRepository) GetBranchCapabilitiesOverrides(
	ctx context.Context,
	tenantID uuid.UUID,
) (map[string]map[string]bool, models.BranchWorkflowSettings, error) {
	overrides := make(map[string]map[string]bool)
	settings := models.BranchWorkflowSettings{
		RequireJournalApproval:       true,
		AllowBranchAdminSelfApproval: false,
	}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT role, permission, granted
			FROM branch_role_capabilities
			WHERE tenant_id = $1`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var role, perm string
			var granted bool
			if err := rows.Scan(&role, &perm, &granted); err != nil {
				return err
			}
			if overrides[role] == nil {
				overrides[role] = make(map[string]bool)
			}
			overrides[role][perm] = granted
		}
		if err := rows.Err(); err != nil {
			return err
		}

		err = tx.QueryRow(ctx, `
			SELECT require_journal_approval, allow_branch_admin_self_approval
			FROM branch_workflow_settings
			WHERE tenant_id = $1`, tenantID).
			Scan(&settings.RequireJournalApproval, &settings.AllowBranchAdminSelfApproval)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	})
	return overrides, settings, err
}

// SaveBranchCapabilities upserts branch-level role capability overrides and workflow settings atomically.
func (r *WorkspaceRepository) SaveBranchCapabilities(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	matrix models.BranchCapabilitiesMatrix,
) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		for _, row := range matrix.Roles {
			for perm, granted := range row.Permissions {
				if _, err := tx.Exec(ctx, `
					INSERT INTO branch_role_capabilities (tenant_id, role, permission, granted, updated_by, updated_at)
					VALUES ($1, $2, $3, $4, $5, NOW())
					ON CONFLICT (tenant_id, role, permission)
					DO UPDATE SET granted = EXCLUDED.granted, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
					tenantID, row.Role, perm, granted, actorID,
				); err != nil {
					return err
				}
			}
		}

		_, err := tx.Exec(ctx, `
			INSERT INTO branch_workflow_settings (tenant_id, require_journal_approval, allow_branch_admin_self_approval, updated_by, updated_at)
			VALUES ($1, $2, $3, $4, NOW())
			ON CONFLICT (tenant_id)
			DO UPDATE SET require_journal_approval = EXCLUDED.require_journal_approval,
			              allow_branch_admin_self_approval = EXCLUDED.allow_branch_admin_self_approval,
			              updated_by = EXCLUDED.updated_by,
			              updated_at = NOW()`,
			tenantID,
			matrix.WorkflowSettings.RequireJournalApproval,
			matrix.WorkflowSettings.AllowBranchAdminSelfApproval,
			actorID,
		)
		return err
	})
}

// ResetBranchCapabilities clears all branch-level role overrides and resets workflow settings to defaults.
func (r *WorkspaceRepository) ResetBranchCapabilities(ctx context.Context, tenantID uuid.UUID) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `DELETE FROM branch_role_capabilities WHERE tenant_id = $1`, tenantID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `DELETE FROM branch_workflow_settings WHERE tenant_id = $1`, tenantID)
		return err
	})
}

// ListSuppliers returns branch suppliers with open bill counts and outstanding payables.
func (r *WorkspaceRepository) ListSuppliers(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceSupplier, models.PageMeta, error) {
	filter, args := buildListFilter("s.tenant_id = $1", []any{tenantID}, []string{"s.name", "s.code", "s.email"}, "", "s.is_active", params)
	items := make([]models.WorkspaceSupplier, 0, params.Limit)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM suppliers s"+filter, args...).Scan(&total); err != nil {
			return err
		}
		query := `SELECT s.id, s.code, s.name, s.email, s.phone,
				COUNT(b.id) FILTER (WHERE b.status IN ('open', 'partial'))::int,
				COALESCE(SUM(b.total_amount - b.paid_amount) FILTER (WHERE b.status IN ('open', 'partial')), 0)::text,
				s.is_active
			FROM suppliers s
			LEFT JOIN bills b ON b.supplier_id = s.id AND b.tenant_id = s.tenant_id` +
			filter + ` GROUP BY s.id, s.code, s.name, s.email, s.phone, s.is_active
			ORDER BY s.name ASC` + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item models.WorkspaceSupplier
			if err := rows.Scan(&item.ID, &item.Code, &item.Name, &item.Email, &item.Phone, &item.OpenBills, &item.Outstanding, &item.IsActive); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, params.Meta(total), err
}

func (r *WorkspaceRepository) CreateSupplier(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateSupplierInput,
) (*models.WorkspaceSupplier, error) {
	var created models.WorkspaceSupplier
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		code := strings.ToUpper(strings.TrimSpace(in.Code))
		if code == "" {
			branchCode := resolveTenantShortCode(ctx, tx, tenantID)
			var seqErr error
			code, seqErr = nextDocumentNumber(ctx, tx, tenantID, "supplier", "all", fmt.Sprintf("SUP-%s", branchCode))
			if seqErr != nil {
				return seqErr
			}
		}
		return tx.QueryRow(ctx, `
			INSERT INTO suppliers (tenant_id, code, name, email, phone, created_by)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id, code, name, email, phone, is_active`,
			tenantID, code, in.Name, in.Email, in.Phone, actorID,
		).Scan(&created.ID, &created.Code, &created.Name, &created.Email, &created.Phone, &created.IsActive)
	})
	if err != nil {
		return nil, err
	}
	created.Outstanding = "0.00"
	return &created, nil
}

func (r *WorkspaceRepository) UpdateSupplier(
	ctx context.Context,
	tenantID, supplierID uuid.UUID,
	in models.UpdateSupplierInput,
) (*models.WorkspaceSupplier, error) {
	var updated models.WorkspaceSupplier
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			UPDATE suppliers
			SET name = COALESCE($3, name),
			    email = COALESCE($4, email),
			    phone = COALESCE($5, phone),
			    is_active = COALESCE($6, is_active),
			    updated_at = NOW()
			WHERE tenant_id = $1 AND id = $2
			RETURNING id, code, name, email, phone, is_active`,
			tenantID, supplierID, in.Name, in.Email, in.Phone, in.IsActive,
		).Scan(&updated.ID, &updated.Code, &updated.Name, &updated.Email, &updated.Phone, &updated.IsActive)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	updated.Outstanding = "0.00"
	return &updated, nil
}

func (r *WorkspaceRepository) ListBills(
	ctx context.Context,
	tenantID uuid.UUID,
	params models.PageParams,
) ([]models.WorkspaceBill, models.PageMeta, error) {
	filter, args := buildListFilter("b.tenant_id = $1", []any{tenantID}, []string{"b.bill_number", "s.name", "b.description"}, "b.status", "", params)
	items := make([]models.WorkspaceBill, 0, params.Limit)
	var total int

	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM bills b JOIN suppliers s ON s.id = b.supplier_id AND s.tenant_id = b.tenant_id"+filter, args...).Scan(&total); err != nil {
			return err
		}
		query := `SELECT b.id, b.bill_number, s.name, to_char(b.bill_date,'YYYY-MM-DD'), to_char(b.due_date,'YYYY-MM-DD'),
				b.description, b.status, b.total_amount::text, b.paid_amount::text, (b.total_amount - b.paid_amount)::text
			FROM bills b
			JOIN suppliers s ON s.id = b.supplier_id AND s.tenant_id = b.tenant_id` +
			filter + ` ORDER BY b.bill_date DESC, b.created_at DESC` + paginateClause(len(args))

		rows, err := tx.Query(ctx, query, paginateArgs(args, params)...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item models.WorkspaceBill
			if err := rows.Scan(&item.ID, &item.BillNumber, &item.SupplierName, &item.BillDate, &item.DueDate,
				&item.Description, &item.Status, &item.TotalAmount, &item.PaidAmount, &item.Outstanding); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, params.Meta(total), err
}

func (r *WorkspaceRepository) CreateBill(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.CreateBillInput,
) (*models.WorkspaceBill, error) {
	var created models.WorkspaceBill
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var supplierName string
		if err := tx.QueryRow(ctx, `SELECT name FROM suppliers WHERE tenant_id = $1 AND id = $2 AND is_active`, tenantID, in.SupplierID).Scan(&supplierName); err != nil {
			return errors.New("supplier is inactive or not found")
		}
		// Enforce hierarchical period lock date on supplier bills.
		var lockDate string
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
		if lockDate != "" && in.BillDate <= lockDate {
			return fmt.Errorf("period is locked through %s; backdated bills are not allowed", lockDate)
		}
		err := tx.QueryRow(ctx, `
			INSERT INTO bills (tenant_id, supplier_id, bill_number, bill_date, due_date, description, status, total_amount, paid_amount, created_by)
			VALUES ($1, $2, $3, $4::date, $5::date, $6, 'open', $7::numeric(15,2), 0, $8)
			RETURNING id, bill_number, to_char(bill_date,'YYYY-MM-DD'), to_char(due_date,'YYYY-MM-DD'),
			          description, status, total_amount::text, paid_amount::text, (total_amount - paid_amount)::text`,
			tenantID, in.SupplierID, in.BillNumber, in.BillDate, in.DueDate, in.Description, in.TotalAmount, actorID,
		).Scan(&created.ID, &created.BillNumber, &created.BillDate, &created.DueDate,
			&created.Description, &created.Status, &created.TotalAmount, &created.PaidAmount, &created.Outstanding)
		if err != nil {
			return err
		}
		created.SupplierName = supplierName

		// Auto-post Supplier Bill accrual (Dr Operating Expense / Cr Accounts Payable).
		var bookID, expAccountID, apAccountID uuid.UUID
		_ = tx.QueryRow(ctx, `
			SELECT id FROM accounting_books
			WHERE tenant_id = $1 AND is_active = TRUE
			ORDER BY CASE WHEN book_type = 'cash' THEN 0 ELSE 1 END, created_at ASC
			LIMIT 1`, tenantID).Scan(&bookID)

		_ = tx.QueryRow(ctx, `
			SELECT a.id FROM accounts a
			JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
			WHERE a.tenant_id = $1 AND a.is_active = TRUE AND c.type IN ('expense', 'cogs')
			ORDER BY CASE WHEN c.type = 'expense' THEN 0 ELSE 1 END, a.created_at ASC
			LIMIT 1`, tenantID).Scan(&expAccountID)

		_ = tx.QueryRow(ctx, `
			SELECT a.id FROM accounts a
			JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
			WHERE a.tenant_id = $1 AND a.is_active = TRUE AND c.type = 'liability'
			ORDER BY CASE WHEN LOWER(a.name) LIKE '%payable%' THEN 0 WHEN c.code LIKE '20%' THEN 1 ELSE 2 END, a.created_at ASC
			LIMIT 1`, tenantID).Scan(&apAccountID)

		var billAmt float64
		_, _ = fmt.Sscanf(created.TotalAmount, "%f", &billAmt)

		if bookID != uuid.Nil && expAccountID != uuid.Nil && apAccountID != uuid.Nil && expAccountID != apAccountID && billAmt > 0 {
			desc := fmt.Sprintf("Supplier bill %s — %s", created.BillNumber, supplierName)
			var journalID uuid.UUID
			if err := tx.QueryRow(ctx, `
				INSERT INTO journal_entries (tenant_id, book_id, entry_date, reference, description, state, created_by)
				VALUES ($1, $2, $3::date, $4, $5, 'draft', $6)
				RETURNING id`,
				tenantID, bookID, created.BillDate, created.BillNumber, desc, actorID,
			).Scan(&journalID); err != nil {
				return err
			}

			if _, err := tx.Exec(ctx, `
				INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
				VALUES ($1, $2, $3, $4::numeric(15,2), 'debit', $5, 0),
				       ($1, $2, $6, $4::numeric(15,2), 'credit', $5, 1)`,
				tenantID, journalID, expAccountID, created.TotalAmount, desc, apAccountID,
			); err != nil {
				return err
			}

			batch := "BILL-" + created.BillNumber
			if _, err := tx.Exec(ctx, `
				INSERT INTO transactions (tenant_id, journal_entry_id, transaction_date, batch_number, reference, description)
				VALUES ($1, $2, $3::date, $4, $5, $6)`,
				tenantID, journalID, created.BillDate, batch, created.BillNumber, desc,
			); err != nil {
				return err
			}

			var requireApproval bool = false
			_ = tx.QueryRow(ctx, `
				SELECT require_journal_approval FROM branch_workflow_settings WHERE tenant_id = $1`,
				tenantID,
			).Scan(&requireApproval)

			var approvalThreshold float64 = 1000000.00
			_ = tx.QueryRow(ctx, `
				WITH RECURSIVE chain AS (
					SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
					UNION ALL
					SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
				)
				SELECT gp.approval_threshold_lkr::float8
				FROM chain c JOIN governance_policies gp ON gp.tenant_id = c.id
				ORDER BY c.depth ASC LIMIT 1`, tenantID).Scan(&approvalThreshold)

			if !requireApproval && billAmt < approvalThreshold {
				if _, err := tx.Exec(ctx, `
					UPDATE journal_entries
					SET state = 'posted', posted_by = $3, posted_at = NOW(), updated_at = NOW()
					WHERE id = $1 AND tenant_id = $2 AND state = 'draft'`,
					journalID, tenantID, actorID,
				); err != nil {
					return err
				}
			} else {
				req := &models.ApprovalRequest{}
				if err := submitJournalApprovalTx(ctx, tx, tenantID, journalID, actorID, req, nil); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &created, nil
}

func (r *WorkspaceRepository) RecordBillPayment(
	ctx context.Context,
	tenantID, billID uuid.UUID,
	amount string,
) (*models.WorkspaceBill, error) {
	var updated models.WorkspaceBill
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var isClosed bool
		_ = tx.QueryRow(ctx, `
			SELECT EXISTS(
				SELECT 1 FROM daily_cash_closes
				WHERE tenant_id = $1 AND close_date = CURRENT_DATE AND status = 'closed'
			)`, tenantID).Scan(&isClosed)
		if isClosed {
			return errors.New("cash book for today is already closed; cannot record new bill payments")
		}
		var actorID uuid.UUID
		err := tx.QueryRow(ctx, `
			UPDATE bills b
			SET paid_amount = b.paid_amount + $3::numeric(15,2),
			    status = CASE WHEN b.paid_amount + $3::numeric(15,2) >= b.total_amount THEN 'paid' ELSE 'partial' END,
			    updated_at = NOW()
			FROM suppliers s
			WHERE b.id = $1 AND b.tenant_id = $2 AND s.id = b.supplier_id
			  AND b.status IN ('open', 'partial')
			  AND b.paid_amount + $3::numeric(15,2) <= b.total_amount
			RETURNING b.id, b.bill_number, s.name, to_char(b.bill_date,'YYYY-MM-DD'), to_char(b.due_date,'YYYY-MM-DD'),
			          b.description, b.status, b.total_amount::text, b.paid_amount::text, (b.total_amount - b.paid_amount)::text, b.created_by`,
			billID, tenantID, amount,
		).Scan(&updated.ID, &updated.BillNumber, &updated.SupplierName, &updated.BillDate, &updated.DueDate,
			&updated.Description, &updated.Status, &updated.TotalAmount, &updated.PaidAmount, &updated.Outstanding, &actorID)
		if errors.Is(err, pgx.ErrNoRows) {
			return errors.New("bill is not payable or payment exceeds outstanding balance")
		}
		if err != nil {
			return err
		}

		// Auto-post Cash Book outflow (Dr Accounts Payable / Cr Cash on Hand).
		var cashBookID, apAccountID, cashAccountID uuid.UUID
		_ = tx.QueryRow(ctx, `
			SELECT id FROM accounting_books
			WHERE tenant_id = $1 AND book_type = 'cash' AND is_active = TRUE
			LIMIT 1`, tenantID).Scan(&cashBookID)

		_ = tx.QueryRow(ctx, `
			SELECT a.id FROM accounts a
			JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
			WHERE a.tenant_id = $1 AND a.is_active = TRUE AND c.type = 'liability'
			ORDER BY CASE WHEN LOWER(a.name) LIKE '%payable%' THEN 0 WHEN c.code LIKE '20%' THEN 1 ELSE 2 END, a.created_at ASC
			LIMIT 1`, tenantID).Scan(&apAccountID)

		_ = tx.QueryRow(ctx, `
			SELECT a.id FROM accounts a
			JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
			WHERE a.tenant_id = $1 AND a.is_active = TRUE AND c.type = 'asset'
			ORDER BY CASE WHEN LOWER(a.name) LIKE '%cash on hand%' THEN 0 WHEN LOWER(a.name) LIKE '%cash%' THEN 1 ELSE 2 END, a.created_at ASC
			LIMIT 1`, tenantID).Scan(&cashAccountID)

		var payAmt float64
		_, _ = fmt.Sscanf(amount, "%f", &payAmt)

		if cashBookID != uuid.Nil && apAccountID != uuid.Nil && cashAccountID != uuid.Nil && apAccountID != cashAccountID && payAmt > 0 {
			desc := fmt.Sprintf("Bill payment %s — %s", updated.BillNumber, updated.SupplierName)
			var journalID uuid.UUID
			if err := tx.QueryRow(ctx, `
				INSERT INTO journal_entries (tenant_id, book_id, entry_date, reference, description, state, created_by)
				VALUES ($1, $2, CURRENT_DATE, $3, $4, 'draft', $5)
				RETURNING id`,
				tenantID, cashBookID, updated.BillNumber, desc, actorID,
			).Scan(&journalID); err != nil {
				return err
			}

			if _, err := tx.Exec(ctx, `
				INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
				VALUES ($1, $2, $3, $4::numeric(15,2), 'debit', $5, 0),
				       ($1, $2, $6, $4::numeric(15,2), 'credit', $5, 1)`,
				tenantID, journalID, apAccountID, amount, desc, cashAccountID,
			); err != nil {
				return err
			}

			batch := "BPAY-" + updated.BillNumber + "-" + uuid.New().String()[:4]
			if _, err := tx.Exec(ctx, `
				INSERT INTO transactions (tenant_id, journal_entry_id, transaction_date, batch_number, reference, description)
				VALUES ($1, $2, CURRENT_DATE, $3, $4, $5)`,
				tenantID, journalID, batch, updated.BillNumber, desc,
			); err != nil {
				return err
			}

			var requireApproval bool = false
			_ = tx.QueryRow(ctx, `
				SELECT require_journal_approval FROM branch_workflow_settings WHERE tenant_id = $1`,
				tenantID,
			).Scan(&requireApproval)

			var approvalThreshold float64 = 1000000.00
			_ = tx.QueryRow(ctx, `
				WITH RECURSIVE chain AS (
					SELECT id, parent_id, 0 AS depth FROM tenants WHERE id = $1
					UNION ALL
					SELECT t.id, t.parent_id, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
				)
				SELECT gp.approval_threshold_lkr::float8
				FROM chain c JOIN governance_policies gp ON gp.tenant_id = c.id
				ORDER BY c.depth ASC LIMIT 1`, tenantID).Scan(&approvalThreshold)

			if !requireApproval && payAmt < approvalThreshold {
				if _, err := tx.Exec(ctx, `
					UPDATE journal_entries
					SET state = 'posted', posted_by = $3, posted_at = NOW(), updated_at = NOW()
					WHERE id = $1 AND tenant_id = $2 AND state = 'draft'`,
					journalID, tenantID, actorID,
				); err != nil {
					return err
				}
			} else {
				req := &models.ApprovalRequest{}
				if err := submitJournalApprovalTx(ctx, tx, tenantID, journalID, actorID, req, nil); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &updated, nil
}

// GetEffectiveGovernancePolicy resolves the effective financial control policy walking Branch -> Business -> Firm -> Default.
func (r *WorkspaceRepository) GetEffectiveGovernancePolicy(
	ctx context.Context,
	tenantID uuid.UUID,
) (*models.GovernancePolicy, error) {
	policy := &models.GovernancePolicy{
		TenantID:                       tenantID,
		EffectiveSource:                "default",
		ApprovalThresholdLKR:           "1000000.00",
		RequireChequeApproval:          true,
		RequireOutgoingApproval:        true,
		OutgoingThresholdLKR:           "100000.00",
		BusinessCanApproveLimitChanges: true,
		PeriodLockDate:                 "",
		PettyCashVoucherCapLKR:         "10000.00",
		MaxDiscountPercent:             "5.00",
		EnforceCreditLimit:             true,
		CashVarianceToleranceLKR:       "500.00",
	}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, parent_id, type, 0 AS depth FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.parent_id, t.type, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
			)
			SELECT gp.tenant_id, c.type, gp.approval_threshold_lkr::text, gp.require_cheque_approval,
			       gp.require_outgoing_approval, gp.outgoing_threshold_lkr::text, gp.business_can_approve_limit_changes,
			       COALESCE(to_char(gp.period_lock_date, 'YYYY-MM-DD'), ''),
			       gp.petty_cash_voucher_cap_lkr::text, gp.max_discount_percent::text,
			       gp.enforce_credit_limit, gp.cash_variance_tolerance_lkr::text
			FROM chain c
			JOIN governance_policies gp ON gp.tenant_id = c.id
			ORDER BY c.depth ASC
			LIMIT 1`, tenantID).Scan(
			&policy.TenantID, &policy.EffectiveSource, &policy.ApprovalThresholdLKR,
			&policy.RequireChequeApproval, &policy.RequireOutgoingApproval,
			&policy.OutgoingThresholdLKR, &policy.BusinessCanApproveLimitChanges,
			&policy.PeriodLockDate, &policy.PettyCashVoucherCapLKR, &policy.MaxDiscountPercent,
			&policy.EnforceCreditLimit, &policy.CashVarianceToleranceLKR,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	})
	return policy, err
}

// UpsertGovernancePolicy saves a governance policy directly for tenantID (used by Firm Admin / Business Owner / approved requests).
func (r *WorkspaceRepository) UpsertGovernancePolicy(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	p models.GovernancePolicy,
) (*models.GovernancePolicy, error) {
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var lockDate any
		if strings.TrimSpace(p.PeriodLockDate) != "" {
			lockDate = strings.TrimSpace(p.PeriodLockDate)
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO governance_policies (
				tenant_id, approval_threshold_lkr, require_cheque_approval,
				require_outgoing_approval, outgoing_threshold_lkr, business_can_approve_limit_changes,
				period_lock_date, petty_cash_voucher_cap_lkr, max_discount_percent,
				enforce_credit_limit, cash_variance_tolerance_lkr,
				updated_by, updated_at
			) VALUES ($1, $2::numeric(15,2), $3, $4, $5::numeric(15,2), $6, $7::date, $8::numeric(15,2), $9::numeric(5,2), $10, $11::numeric(15,2), $12, NOW())
			ON CONFLICT (tenant_id) DO UPDATE SET
				approval_threshold_lkr = EXCLUDED.approval_threshold_lkr,
				require_cheque_approval = EXCLUDED.require_cheque_approval,
				require_outgoing_approval = EXCLUDED.require_outgoing_approval,
				outgoing_threshold_lkr = EXCLUDED.outgoing_threshold_lkr,
				business_can_approve_limit_changes = EXCLUDED.business_can_approve_limit_changes,
				period_lock_date = EXCLUDED.period_lock_date,
				petty_cash_voucher_cap_lkr = EXCLUDED.petty_cash_voucher_cap_lkr,
				max_discount_percent = EXCLUDED.max_discount_percent,
				enforce_credit_limit = EXCLUDED.enforce_credit_limit,
				cash_variance_tolerance_lkr = EXCLUDED.cash_variance_tolerance_lkr,
				updated_by = EXCLUDED.updated_by,
				updated_at = NOW()`,
			tenantID, p.ApprovalThresholdLKR, p.RequireChequeApproval,
			p.RequireOutgoingApproval, p.OutgoingThresholdLKR, p.BusinessCanApproveLimitChanges,
			lockDate, p.PettyCashVoucherCapLKR, p.MaxDiscountPercent,
			p.EnforceCreditLimit, p.CashVarianceToleranceLKR, actorID,
		)
		return err
	})
	if err != nil {
		return nil, err
	}
	return r.GetEffectiveGovernancePolicy(ctx, tenantID)
}

// CreatePolicyChangeRequest creates a branch limit-change request routed to Business Owner (or escalated to Firm Admin).
func (r *WorkspaceRepository) CreatePolicyChangeRequest(
	ctx context.Context,
	branchTenantID, actorID uuid.UUID,
	in models.CreatePolicyChangeRequestInput,
) (*models.PolicyChangeRequest, error) {
	var created models.PolicyChangeRequest
	err := r.db.WithTenantTx(ctx, branchTenantID, func(tx pgx.Tx) error {
		initialState := "pending_business"
		var businessCanApprove bool = true
		_ = tx.QueryRow(ctx, `
			WITH RECURSIVE chain AS (
				SELECT id, parent_id, type, 0 AS depth FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.parent_id, t.type, c.depth + 1 FROM tenants t INNER JOIN chain c ON t.id = c.parent_id
			)
			SELECT gp.business_can_approve_limit_changes
			FROM chain c JOIN governance_policies gp ON gp.tenant_id = c.id
			WHERE c.type = 'firm' LIMIT 1`, branchTenantID).Scan(&businessCanApprove)
		if !businessCanApprove {
			initialState = "escalated_to_firm"
		}

		var branchName string
		_ = tx.QueryRow(ctx, `SELECT name FROM tenants WHERE id = $1`, branchTenantID).Scan(&branchName)
		created.BranchName = branchName

		return tx.QueryRow(ctx, `
			INSERT INTO policy_change_requests (
				branch_tenant_id, requested_by, state, proposed_threshold_lkr,
				proposed_outgoing_threshold_lkr, proposed_require_cheque_approval,
				proposed_require_outgoing_approval, reason
			) VALUES ($1, $2, $3, $4::numeric(15,2), $5::numeric(15,2), $6, $7, $8)
			RETURNING id, branch_tenant_id, requested_by, state, proposed_threshold_lkr::text,
			          proposed_outgoing_threshold_lkr::text, proposed_require_cheque_approval,
			          proposed_require_outgoing_approval, reason, review_note, to_char(created_at,'YYYY-MM-DD HH24:MI')`,
			branchTenantID, actorID, initialState, in.ProposedThresholdLKR,
			in.ProposedOutgoingThresholdLKR, in.ProposedRequireChequeApproval,
			in.ProposedRequireOutgoingApproval, in.Reason,
		).Scan(
			&created.ID, &created.BranchTenantID, &created.RequestedBy, &created.State,
			&created.ProposedThresholdLKR, &created.ProposedOutgoingThresholdLKR,
			&created.ProposedRequireChequeApproval, &created.ProposedRequireOutgoingApproval,
			&created.Reason, &created.ReviewNote, &created.CreatedAt,
		)
	})
	if err != nil {
		return nil, err
	}
	return &created, nil
}

// ListPolicyChangeRequests lists requests visible to the actor's tenant subtree.
func (r *WorkspaceRepository) ListPolicyChangeRequests(
	ctx context.Context,
	actorTenantID uuid.UUID,
) ([]models.PolicyChangeRequest, error) {
	items := make([]models.PolicyChangeRequest, 0)
	err := r.db.WithTenantTx(ctx, actorTenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			WITH RECURSIVE subtree AS (
				SELECT id, name FROM tenants WHERE id = $1
				UNION ALL
				SELECT t.id, t.name FROM tenants t INNER JOIN subtree s ON t.parent_id = s.id
			)
			SELECT r.id, r.branch_tenant_id, s.name, r.requested_by, r.state,
			       r.proposed_threshold_lkr::text, r.proposed_outgoing_threshold_lkr::text,
			       r.proposed_require_cheque_approval, r.proposed_require_outgoing_approval,
			       r.reason, r.review_note, to_char(r.created_at,'YYYY-MM-DD HH24:MI')
			FROM policy_change_requests r
			JOIN subtree s ON s.id = r.branch_tenant_id
			ORDER BY r.created_at DESC
			LIMIT 50`, actorTenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item models.PolicyChangeRequest
			if err := rows.Scan(
				&item.ID, &item.BranchTenantID, &item.BranchName, &item.RequestedBy, &item.State,
				&item.ProposedThresholdLKR, &item.ProposedOutgoingThresholdLKR,
				&item.ProposedRequireChequeApproval, &item.ProposedRequireOutgoingApproval,
				&item.Reason, &item.ReviewNote, &item.CreatedAt,
			); err != nil {
				return err
			}
			items = append(items, item)
		}
		return rows.Err()
	})
	return items, err
}

// ReviewPolicyChangeRequest transitions a request (approve -> applies policy, escalate -> escalated_to_firm, reject -> rejected).
func (r *WorkspaceRepository) ReviewPolicyChangeRequest(
	ctx context.Context,
	actorTenantID, actorID, reqID uuid.UUID,
	actorRole, decision, note string,
) (*models.PolicyChangeRequest, error) {
	var updated models.PolicyChangeRequest
	err := r.db.WithTenantTx(ctx, actorTenantID, func(tx pgx.Tx) error {
		var branchID uuid.UUID
		var currentState string
		var thr, outThr string
		var reqChq, reqOut bool
		err := tx.QueryRow(ctx, `
			SELECT branch_tenant_id, state, proposed_threshold_lkr::text, proposed_outgoing_threshold_lkr::text,
			       proposed_require_cheque_approval, proposed_require_outgoing_approval
			FROM policy_change_requests WHERE id = $1`, reqID).
			Scan(&branchID, &currentState, &thr, &outThr, &reqChq, &reqOut)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if currentState != "pending_business" && currentState != "escalated_to_firm" {
			return errors.New("policy change request is already finalized")
		}
		if currentState == "escalated_to_firm" && actorRole != models.RoleFirmAdmin && actorRole != models.RoleProductOwner {
			return errors.New("only Firm Admin can review escalated requests")
		}

		nextState := decision
		if err := tx.QueryRow(ctx, `
			UPDATE policy_change_requests
			SET state = $2, reviewed_by = $3, review_note = $4, reviewed_at = NOW(), updated_at = NOW()
			WHERE id = $1
			RETURNING id, branch_tenant_id, requested_by, state, proposed_threshold_lkr::text,
			          proposed_outgoing_threshold_lkr::text, proposed_require_cheque_approval,
			          proposed_require_outgoing_approval, reason, review_note, to_char(created_at,'YYYY-MM-DD HH24:MI')`,
			reqID, nextState, actorID, note,
		).Scan(
			&updated.ID, &updated.BranchTenantID, &updated.RequestedBy, &updated.State,
			&updated.ProposedThresholdLKR, &updated.ProposedOutgoingThresholdLKR,
			&updated.ProposedRequireChequeApproval, &updated.ProposedRequireOutgoingApproval,
			&updated.Reason, &updated.ReviewNote, &updated.CreatedAt,
		); err != nil {
			return err
		}

		if nextState == "approved" {
			_, err = tx.Exec(ctx, `
				INSERT INTO governance_policies (
					tenant_id, approval_threshold_lkr, require_cheque_approval,
					require_outgoing_approval, outgoing_threshold_lkr, updated_by, updated_at
				) VALUES ($1, $2::numeric(15,2), $3, $4, $5::numeric(15,2), $6, NOW())
				ON CONFLICT (tenant_id) DO UPDATE SET
					approval_threshold_lkr = EXCLUDED.approval_threshold_lkr,
					require_cheque_approval = EXCLUDED.require_cheque_approval,
					require_outgoing_approval = EXCLUDED.require_outgoing_approval,
					outgoing_threshold_lkr = EXCLUDED.outgoing_threshold_lkr,
					updated_by = EXCLUDED.updated_by,
					updated_at = NOW()`,
				branchID, thr, reqChq, reqOut, outThr, actorID,
			)
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return &updated, nil
}

// GetBankReconciliation loads statement lines and Bank Book transactions for a branch.
func (r *WorkspaceRepository) GetBankReconciliation(
	ctx context.Context,
	tenantID uuid.UUID,
) ([]models.BankStatementLine, []models.WorkspaceTransaction, error) {
	lines := make([]models.BankStatementLine, 0)
	txns := make([]models.WorkspaceTransaction, 0)
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, to_char(statement_date,'YYYY-MM-DD'), description, reference,
			       amount::text, direction, status, matched_transaction_id
			FROM bank_statement_lines
			WHERE tenant_id = $1
			ORDER BY statement_date DESC, created_at DESC
			LIMIT 200`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var l models.BankStatementLine
			if err := rows.Scan(&l.ID, &l.StatementDate, &l.Description, &l.Reference,
				&l.Amount, &l.Direction, &l.Status, &l.MatchedTransactionID); err != nil {
				return err
			}
			lines = append(lines, l)
		}
		if err := rows.Err(); err != nil {
			return err
		}

		tRows, err := tx.Query(ctx, `
			SELECT t.id, t.journal_entry_id, t.reference, t.description, to_char(t.transaction_date,'YYYY-MM-DD'),
			       b.book_type, j.state, COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit = 'debit'), 0)::text
			FROM transactions t
			JOIN journal_entries j ON j.id = t.journal_entry_id AND j.tenant_id = t.tenant_id
			JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = j.tenant_id
			LEFT JOIN journal_line_items l ON l.journal_entry_id = j.id AND l.tenant_id = j.tenant_id
			WHERE t.tenant_id = $1 AND b.book_type = 'bank' AND j.state <> 'cancelled'
			GROUP BY t.id, t.journal_entry_id, t.reference, t.description, t.transaction_date, b.book_type, j.state, t.created_at
			ORDER BY t.transaction_date DESC, t.created_at DESC
			LIMIT 200`, tenantID)
		if err != nil {
			return err
		}
		defer tRows.Close()
		for tRows.Next() {
			var item models.WorkspaceTransaction
			if err := tRows.Scan(&item.ID, &item.JournalEntryID, &item.Reference, &item.Description,
				&item.TransactionDate, &item.BookType, &item.State, &item.Amount); err != nil {
				return err
			}
			txns = append(txns, item)
		}
		return tRows.Err()
	})
	return lines, txns, err
}

// CreateBankStatementLines inserts one or more bank statement lines atomically.
func (r *WorkspaceRepository) CreateBankStatementLines(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	inputs []models.CreateBankStatementLineInput,
) ([]models.BankStatementLine, error) {
	created := make([]models.BankStatementLine, 0, len(inputs))
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		for _, in := range inputs {
			var l models.BankStatementLine
			if err := tx.QueryRow(ctx, `
				INSERT INTO bank_statement_lines (tenant_id, statement_date, description, reference, amount, direction, status, created_by)
				VALUES ($1, $2::date, $3, $4, $5::numeric(15,2), $6, 'unmatched', $7)
				RETURNING id, to_char(statement_date,'YYYY-MM-DD'), description, reference, amount::text, direction, status, matched_transaction_id`,
				tenantID, in.StatementDate, in.Description, in.Reference, in.Amount, in.Direction, actorID,
			).Scan(&l.ID, &l.StatementDate, &l.Description, &l.Reference, &l.Amount, &l.Direction, &l.Status, &l.MatchedTransactionID); err != nil {
				return err
			}
			created = append(created, l)
		}
		return nil
	})
	return created, err
}

// SetBankStatementLineMatch updates a statement line's matched status and optional transaction link.
func (r *WorkspaceRepository) SetBankStatementLineMatch(
	ctx context.Context,
	tenantID, lineID, actorID uuid.UUID,
	matched bool,
	txnID *uuid.UUID,
) (*models.BankStatementLine, error) {
	var updated models.BankStatementLine
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		status := "unmatched"
		var recBy *uuid.UUID
		if matched {
			if txnID == nil || *txnID == uuid.Nil {
				return errors.New("a posted bank transaction must be selected to match a statement line")
			}
			var isValidBankTxn bool
			if err := tx.QueryRow(ctx, `
				SELECT EXISTS(
					SELECT 1
					FROM transactions t
					JOIN journal_entries je ON je.id = t.journal_entry_id AND je.tenant_id = t.tenant_id
					JOIN accounting_books b ON b.id = je.book_id AND b.tenant_id = je.tenant_id
					WHERE t.id = $1 AND t.tenant_id = $2
					  AND je.state = 'posted'
					  AND b.book_type = 'bank'
				)`, *txnID, tenantID).Scan(&isValidBankTxn); err != nil {
				return err
			}
			if !isValidBankTxn {
				return errors.New("selected transaction must be a posted bank book entry")
			}
			var alreadyMatched bool
			if err := tx.QueryRow(ctx, `
				SELECT EXISTS(
					SELECT 1 FROM bank_statement_lines
					WHERE tenant_id = $1 AND matched_transaction_id = $2 AND id <> $3 AND status = 'matched'
				)`, tenantID, *txnID, lineID).Scan(&alreadyMatched); err != nil {
				return err
			}
			if alreadyMatched {
				return errors.New("selected transaction is already matched to another statement line")
			}
			status = "matched"
			recBy = &actorID
		} else {
			txnID = nil
		}
		err := tx.QueryRow(ctx, `
			UPDATE bank_statement_lines
			SET status = $3,
			    matched_transaction_id = $4,
			    reconciled_by = $5,
			    reconciled_at = CASE WHEN $3 = 'matched' THEN NOW() ELSE NULL END
			WHERE tenant_id = $1 AND id = $2
			RETURNING id, to_char(statement_date,'YYYY-MM-DD'), description, reference, amount::text, direction, status, matched_transaction_id`,
			tenantID, lineID, status, txnID, recBy,
		).Scan(&updated.ID, &updated.StatementDate, &updated.Description, &updated.Reference,
			&updated.Amount, &updated.Direction, &updated.Status, &updated.MatchedTransactionID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	if err != nil {
		return nil, err
	}
	return &updated, nil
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

// nextDocumentNumber atomically increments and returns the next formatted document number
// (e.g., INV-2026-0001, CUST-0001, SUP-0001) inside the caller's transaction.
func nextDocumentNumber(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, docType, periodKey, prefix string) (string, error) {
	var nextVal int64
	err := tx.QueryRow(ctx, `
		INSERT INTO tenant_document_sequences (tenant_id, doc_type, period_key, last_value, updated_at)
		VALUES ($1, $2, $3, 1, NOW())
		ON CONFLICT (tenant_id, doc_type, period_key)
		DO UPDATE SET last_value = tenant_document_sequences.last_value + 1, updated_at = NOW()
		RETURNING last_value`,
		tenantID, docType, periodKey,
	).Scan(&nextVal)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%s-%04d", prefix, nextVal), nil
}

// PeekNextDocumentNumber returns the next formatted document number without incrementing the sequence.
func (r *WorkspaceRepository) PeekNextDocumentNumber(ctx context.Context, tenantID uuid.UUID, docType string) (string, error) {
	var result string
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		scopeID := tenantID
		periodKey := "all"
		prefix := ""
		switch docType {
		case "customer":
			firmID, err := resolveFirmTenant(ctx, tx, tenantID)
			if err != nil {
				return err
			}
			scopeID = firmID
			prefix = fmt.Sprintf("CUST-%s", resolveTenantShortCode(ctx, tx, firmID))
		case "supplier":
			prefix = fmt.Sprintf("SUP-%s", resolveTenantShortCode(ctx, tx, tenantID))
		case "invoice":
			year := time.Now().Format("2006")
			periodKey = year
			prefix = fmt.Sprintf("INV-%s-%s", resolveTenantShortCode(ctx, tx, tenantID), year)
		default:
			return ErrNotFound
		}

		var lastVal int64
		err := tx.QueryRow(ctx, `
			SELECT last_value FROM tenant_document_sequences
			WHERE tenant_id = $1 AND doc_type = $2 AND period_key = $3`,
			scopeID, docType, periodKey,
		).Scan(&lastVal)
		if errors.Is(err, pgx.ErrNoRows) {
			lastVal = 0
		} else if err != nil {
			return err
		}
		result = fmt.Sprintf("%s-%04d", prefix, lastVal+1)
		return nil
	})
	return result, err
}

// resolveTenantShortCode derives a concise 3-letter uppercase code from the tenant's name
// (e.g., "Colombo Main Branch" -> "CMB", "Kandy Branch" -> "KAB", "Serendib" -> "SER")
// so document numbers are human-identifiable across firms, businesses, and branches.
func resolveTenantShortCode(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID) string {
	var name string
	if err := tx.QueryRow(ctx, `SELECT name FROM tenants WHERE id = $1`, tenantID).Scan(&name); err != nil {
		return "BRN"
	}
	rawWords := strings.FieldsFunc(strings.ToUpper(name), func(r rune) bool {
		return !((r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9'))
	})
	words := make([]string, 0, len(rawWords))
	for _, w := range rawWords {
		if w != "" {
			words = append(words, w)
		}
	}
	if len(words) == 0 {
		return "BRN"
	}
	if len(words) >= 3 {
		return string([]byte{words[0][0], words[1][0], words[2][0]})
	}
	if len(words) == 2 {
		if len(words[0]) >= 2 {
			return words[0][:2] + words[1][:1]
		}
		if len(words[1]) >= 2 {
			return words[0][:1] + words[1][:2]
		}
		return words[0] + words[1]
	}
	if len(words[0]) >= 3 {
		return words[0][:3]
	}
	return words[0]
}

// GetARAgingReport aggregates unpaid customer invoices into aging buckets as of a given date.
func (r *WorkspaceRepository) GetARAgingReport(ctx context.Context, tenantID uuid.UUID, asOf string) (*models.ARAgingReport, error) {
	if strings.TrimSpace(asOf) == "" {
		asOf = time.Now().Format("2006-01-02")
	}
	report := &models.ARAgingReport{
		AsOf:             asOf,
		TotalCurrent:     "0.00",
		TotalOverdue:     "0.00",
		TotalOutstanding: "0.00",
		Customers:        []models.ARAgingCustomerRow{},
	}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			WITH inv_as_of AS (
				SELECT
					i.customer_id,
					i.due_date,
					GREATEST(
						i.total_amount - COALESCE((
							SELECT SUM(p.amount)
							FROM invoice_payments p
							WHERE p.tenant_id = i.tenant_id AND p.invoice_id = i.id AND p.payment_date <= $2::date
						), 0),
						0
					) AS outstanding_as_of
				FROM invoices i
				WHERE i.tenant_id = $1
				  AND i.status IN ('sent', 'partial', 'paid', 'overdue')
				  AND i.invoice_date <= $2::date
			)
			SELECT
				c.id,
				c.code,
				c.name,
				COALESCE(SUM(CASE WHEN ($2::date - ia.due_date) <= 0 THEN ia.outstanding_as_of ELSE 0 END), 0)::numeric(15,2)::text AS current_amt,
				COALESCE(SUM(CASE WHEN ($2::date - ia.due_date) BETWEEN 1 AND 30 THEN ia.outstanding_as_of ELSE 0 END), 0)::numeric(15,2)::text AS d1_30,
				COALESCE(SUM(CASE WHEN ($2::date - ia.due_date) BETWEEN 31 AND 60 THEN ia.outstanding_as_of ELSE 0 END), 0)::numeric(15,2)::text AS d31_60,
				COALESCE(SUM(CASE WHEN ($2::date - ia.due_date) BETWEEN 61 AND 90 THEN ia.outstanding_as_of ELSE 0 END), 0)::numeric(15,2)::text AS d61_90,
				COALESCE(SUM(CASE WHEN ($2::date - ia.due_date) > 90 THEN ia.outstanding_as_of ELSE 0 END), 0)::numeric(15,2)::text AS d90_plus,
				COALESCE(SUM(ia.outstanding_as_of), 0)::numeric(15,2)::text AS total_out
			FROM inv_as_of ia
			JOIN customers c ON c.id = ia.customer_id
			WHERE ia.outstanding_as_of > 0
			GROUP BY c.id, c.code, c.name
			ORDER BY SUM(ia.outstanding_as_of) DESC, c.name ASC`,
			tenantID, asOf,
		)
		if err != nil {
			return err
		}
		defer rows.Close()

		var totalCur, totalAll float64
		for rows.Next() {
			var row models.ARAgingCustomerRow
			if err := rows.Scan(
				&row.CustomerID, &row.CustomerCode, &row.CustomerName,
				&row.Current, &row.Days1To30, &row.Days31To60, &row.Days61To90, &row.Days90Plus,
				&row.TotalOutstanding,
			); err != nil {
				return err
			}
			report.Customers = append(report.Customers, row)
			var cVal, tVal float64
			_, _ = fmt.Sscanf(row.Current, "%f", &cVal)
			_, _ = fmt.Sscanf(row.TotalOutstanding, "%f", &tVal)
			totalCur += cVal
			totalAll += tVal
		}
		if err := rows.Err(); err != nil {
			return err
		}
		report.TotalCurrent = fmt.Sprintf("%.2f", totalCur)
		report.TotalOverdue = fmt.Sprintf("%.2f", totalAll-totalCur)
		report.TotalOutstanding = fmt.Sprintf("%.2f", totalAll)
		return nil
	})
	return report, err
}

// Daily drawer metrics keep operational starting cash separate from ledger assets.
func queryDailyCashMetrics(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, closeDate string) (opening, inflows, outflows, tolerance decimal.Decimal, unposted int, err error) {
	tolerance = decimal.NewFromInt(500)
	openingSummary, err := cashOpeningSummary(ctx, tx, tenantID, closeDate)
	if err != nil {
		return opening, inflows, outflows, tolerance, unposted, err
	}
	opening, err = decimal.NewFromString(openingSummary.ExpectedCash)
	if err != nil {
		return opening, inflows, outflows, tolerance, unposted, err
	}
	if openingSummary.Current != nil && openingSummary.Current.Status != "rejected" {
		opening, err = decimal.NewFromString(openingSummary.Current.CountedCash)
		if err != nil {
			return opening, inflows, outflows, tolerance, unposted, err
		}
	}
	err = tx.QueryRow(ctx, `WITH RECURSIVE chain AS (
        SELECT id,parent_id,0 AS depth FROM tenants WHERE id=$1
        UNION ALL SELECT t.id,t.parent_id,c.depth+1 FROM tenants t JOIN chain c ON t.id=c.parent_id
    ) SELECT COALESCE((SELECT gp.cash_variance_tolerance_lkr FROM chain c JOIN governance_policies gp ON gp.tenant_id=c.id ORDER BY c.depth LIMIT 1),500)`, tenantID).Scan(&tolerance)
	if err != nil {
		return opening, inflows, outflows, tolerance, unposted, err
	}
	err = tx.QueryRow(ctx, `SELECT
        COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit='debit'),0),
        COALESCE(SUM(l.amount) FILTER (WHERE l.debit_credit='credit'),0)
        FROM journal_entries j
        JOIN journal_line_items l ON l.journal_entry_id=j.id AND l.tenant_id=j.tenant_id
        JOIN accounts a ON a.id=l.account_id AND a.tenant_id=j.tenant_id
        JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id
        WHERE j.tenant_id=$1 AND j.state='posted' AND j.entry_date=$2::date
          AND NOT EXISTS(SELECT 1 FROM daily_cash_openings d WHERE d.tenant_id=j.tenant_id AND d.open_date=$2::date AND d.status<>'rejected' AND d.funding_journal_id=j.id)
          AND c.type='asset' AND lower(a.name) LIKE '%cash%' AND lower(a.name) NOT LIKE '%petty%' AND lower(a.name) NOT LIKE '%bank%'`, tenantID, closeDate).Scan(&inflows, &outflows)
	if err != nil {
		return opening, inflows, outflows, tolerance, unposted, err
	}
	err = tx.QueryRow(ctx, `SELECT COUNT(*) FROM journal_entries j
        WHERE j.tenant_id=$1 AND j.state IN ('draft','pending_approval','approved')
        AND (j.entry_date=$2::date OR EXISTS(SELECT 1 FROM daily_cash_openings d WHERE d.tenant_id=j.tenant_id AND d.open_date=$2::date AND d.funding_journal_id=j.id AND d.status<>'rejected'))
        AND EXISTS (SELECT 1 FROM journal_line_items l JOIN accounts a ON a.id=l.account_id AND a.tenant_id=l.tenant_id
            JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id
            WHERE l.journal_entry_id=j.id AND l.tenant_id=j.tenant_id AND c.type='asset'
            AND lower(a.name) LIKE '%cash%' AND lower(a.name) NOT LIKE '%petty%' AND lower(a.name) NOT LIKE '%bank%')`, tenantID, closeDate).Scan(&unposted)
	return
}

// GetDailyCloseSummary loads expected cash, tolerance, current close, and recent history for a date.
func (r *WorkspaceRepository) GetDailyCloseSummary(ctx context.Context, tenantID uuid.UUID, closeDate string) (*models.DailyCloseSummary, error) {
	if strings.TrimSpace(closeDate) == "" {
		closeDate = models.ColomboBusinessDate(time.Now())
	}
	summary := &models.DailyCloseSummary{
		CloseDate: closeDate,
		History:   []models.DailyCashClose{},
	}
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		opening, inflows, outflows, tolerance, unposted, err := queryDailyCashMetrics(ctx, tx, tenantID, closeDate)
		if err != nil {
			return err
		}
		expected := opening.Add(inflows).Sub(outflows)
		summary.OpeningCash = opening.StringFixed(2)
		summary.CashInflows = inflows.StringFixed(2)
		summary.CashOutflows = outflows.StringFixed(2)
		summary.ExpectedCash = expected.StringFixed(2)
		openingContext, err := cashOpeningSummary(ctx, tx, tenantID, closeDate)
		if err != nil {
			return err
		}
		summary.OpeningSource = "ledger"
		if openingContext.Current != nil && openingContext.Current.Status != "rejected" {
			summary.OpeningSource = "drawer"
		}

		if err := tx.QueryRow(ctx, `
			WITH cash_entries AS (
				SELECT j.id,
				       SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE -l.amount END) AS movement
				FROM journal_entries j
				JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = j.tenant_id
				JOIN journal_line_items l ON l.journal_entry_id = j.id AND l.tenant_id = j.tenant_id
				JOIN accounts a ON a.id = l.account_id AND a.tenant_id = j.tenant_id
				JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = j.tenant_id
				WHERE j.tenant_id = $1 AND j.state = 'posted'
				  AND j.entry_date = $2::date
                  AND NOT EXISTS(SELECT 1 FROM daily_cash_openings d WHERE d.tenant_id=j.tenant_id AND d.open_date=$2::date AND d.status<>'rejected' AND d.funding_journal_id=j.id) AND c.type = 'asset'
				  AND LOWER(a.name) LIKE '%cash%' AND LOWER(a.name) NOT LIKE '%petty%' AND LOWER(a.name) NOT LIKE '%bank%'
				GROUP BY j.id
			)
			SELECT COALESCE(SUM(movement), 0)::text,
			       COUNT(*) FILTER (WHERE movement > 0)::int,
			       COUNT(*) FILTER (WHERE movement < 0)::int
			FROM cash_entries`, tenantID, closeDate,
		).Scan(&summary.NetCashMovement, &summary.CashReceiptCount, &summary.CashPaymentCount); err != nil {
			return err
		}
		summary.ToleranceLKR = tolerance.StringFixed(2)
		summary.UnpostedCount = unposted
		if err := tx.QueryRow(ctx, `
			WITH petty_accounts AS (
				SELECT a.id, a.opening_balance
				FROM accounts a
			JOIN chart_of_accounts c ON c.id = a.chart_account_id AND c.tenant_id = a.tenant_id
			WHERE a.tenant_id = $1 AND c.type = 'asset' AND LOWER(a.name) LIKE '%petty%'
			), opening AS (
				SELECT COALESCE(SUM(opening_balance), 0) AS amount FROM petty_accounts
			), movement AS (
				SELECT COALESCE(SUM(CASE WHEN l.debit_credit = 'debit' THEN l.amount ELSE -l.amount END), 0) AS amount
				FROM petty_accounts a
				JOIN journal_line_items l ON l.account_id = a.id AND l.tenant_id = $1
				JOIN journal_entries j ON j.id = l.journal_entry_id AND j.tenant_id = $1 AND j.state = 'posted'
				JOIN accounting_books b ON b.id = j.book_id AND b.tenant_id = $1
				WHERE j.entry_date <= $2::date
			)
			SELECT (opening.amount + movement.amount)::text FROM opening CROSS JOIN movement`, tenantID, closeDate,
		).Scan(&summary.PettyCashBalance); err != nil {
			return err
		}

		rows, err := tx.Query(ctx, `
			SELECT d.id, d.tenant_id, to_char(d.close_date,'YYYY-MM-DD'),
			       d.opening_cash::text, d.cash_inflows::text, d.cash_outflows::text,
			       d.expected_cash::text, d.counted_cash::text, d.variance::text,
			       d.tolerance_lkr::text, d.status, d.notes, d.closed_by,
			       COALESCE(u.email, ''), d.approved_by, to_char(d.created_at,'YYYY-MM-DD HH24:MI')
			FROM daily_cash_closes d
			LEFT JOIN users u ON u.id = d.closed_by
			WHERE d.tenant_id = $1 AND (d.close_date=$2::date OR d.id IN (SELECT recent.id FROM daily_cash_closes recent WHERE recent.tenant_id=$1 ORDER BY recent.close_date DESC LIMIT 14))
			ORDER BY d.close_date DESC`, tenantID, closeDate)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var item models.DailyCashClose
			if err := rows.Scan(
				&item.ID, &item.TenantID, &item.CloseDate,
				&item.OpeningCash, &item.CashInflows, &item.CashOutflows,
				&item.ExpectedCash, &item.CountedCash, &item.Variance,
				&item.ToleranceLKR, &item.Status, &item.Notes, &item.ClosedBy,
				&item.ClosedByMail, &item.ApprovedBy, &item.CreatedAt,
			); err != nil {
				return err
			}
			if len(summary.History) < 14 {
				summary.History = append(summary.History, item)
			}
			if item.CloseDate == closeDate {
				copyItem := item
				summary.CurrentClose = &copyItem
				if item.Status == "closed" || item.Status == "pending_approval" {
					summary.OpeningCash, summary.CashInflows, summary.CashOutflows, summary.ExpectedCash = item.OpeningCash, item.CashInflows, item.CashOutflows, item.ExpectedCash
					summary.ToleranceLKR = item.ToleranceLKR
					summary.OpeningSource = "closed_snapshot"
				}
			}
		}
		return rows.Err()
	})
	return summary, err
}

// SubmitDailyClose records a day-end physical cash count and enforces variance tolerance.
func (r *WorkspaceRepository) SubmitDailyClose(
	ctx context.Context,
	tenantID, actorID uuid.UUID,
	in models.SubmitDailyCloseInput,
) (*models.DailyCashClose, error) {
	if strings.TrimSpace(in.CloseDate) == "" {
		in.CloseDate = models.ColomboBusinessDate(time.Now())
	}
	var created models.DailyCashClose
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		if err := lockCashDay(ctx, tx, tenantID); err != nil {
			return err
		}
		var pendingReceipts bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM invoice_payment_requests p JOIN journal_entries j ON j.id=p.journal_entry_id AND j.tenant_id=p.tenant_id WHERE p.tenant_id=$1 AND p.payment_method='cash' AND p.status='pending' AND p.payment_date=$2::date AND j.state<>'cancelled')`, tenantID, in.CloseDate).Scan(&pendingReceipts); err != nil {
			return err
		}
		if pendingReceipts {
			return ErrReceiptDayLocked
		}
		opening, inflows, outflows, tolerance, unposted, err := queryDailyCashMetrics(ctx, tx, tenantID, in.CloseDate)
		if err != nil {
			return err
		}
		if unposted > 0 {
			return ErrCashEntriesUnposted
		}
		expected := opening.Add(inflows).Sub(outflows)
		counted, err := decimal.NewFromString(in.CountedCash)
		if err != nil || counted.IsNegative() || !counted.Equal(counted.Round(2)) {
			return models.ErrInvalidJournalEntry
		}
		variance := counted.Sub(expected)
		absVar := variance.Abs()

		status := "closed"
		if absVar.GreaterThan(tolerance) {
			if strings.TrimSpace(in.Notes) == "" {
				return fmt.Errorf("variance of LKR %s exceeds tolerance of LKR %s; an explanation note is required", absVar.StringFixed(2), tolerance.StringFixed(2))
			}
			status = "pending_approval"
		}

		err = tx.QueryRow(ctx, `
			INSERT INTO daily_cash_closes (
				tenant_id, close_date, opening_cash, cash_inflows, cash_outflows,
				expected_cash, counted_cash, variance, tolerance_lkr, status, notes, closed_by
			) VALUES ($1, $2::date, $3::numeric(15,2), $4::numeric(15,2), $5::numeric(15,2),
			          $6::numeric(15,2), $7::numeric(15,2), $8::numeric(15,2), $9::numeric(15,2), $10, $11, $12)
			ON CONFLICT (tenant_id, close_date) DO UPDATE SET
				opening_cash = EXCLUDED.opening_cash,
				cash_inflows = EXCLUDED.cash_inflows,
				cash_outflows = EXCLUDED.cash_outflows,
				expected_cash = EXCLUDED.expected_cash,
				counted_cash = EXCLUDED.counted_cash,
				variance = EXCLUDED.variance,
				tolerance_lkr = EXCLUDED.tolerance_lkr,
				status = EXCLUDED.status,
				notes = EXCLUDED.notes,
				closed_by = EXCLUDED.closed_by,
				approved_by = NULL,
				approved_at = NULL,
				created_at = NOW()
			WHERE daily_cash_closes.status = 'rejected'
			RETURNING id, tenant_id, to_char(close_date,'YYYY-MM-DD'),
			          opening_cash::text, cash_inflows::text, cash_outflows::text,
			          expected_cash::text, counted_cash::text, variance::text,
			          tolerance_lkr::text, status, notes, closed_by, approved_by, to_char(created_at,'YYYY-MM-DD HH24:MI')`,
			tenantID, in.CloseDate,
			opening.StringFixed(2), inflows.StringFixed(2), outflows.StringFixed(2),
			expected.StringFixed(2), counted.StringFixed(2), variance.StringFixed(2),
			tolerance.StringFixed(2), status, strings.TrimSpace(in.Notes), actorID,
		).Scan(
			&created.ID, &created.TenantID, &created.CloseDate,
			&created.OpeningCash, &created.CashInflows, &created.CashOutflows,
			&created.ExpectedCash, &created.CountedCash, &created.Variance,
			&created.ToleranceLKR, &created.Status, &created.Notes, &created.ClosedBy,
			&created.ApprovedBy, &created.CreatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("day-end close for %s is already closed or pending approval", in.CloseDate)
		}
		return err
	})
	return &created, err
}

// ApproveDailyClose approves a pending_approval day-end cash close variance with segregation of duties.
func (r *WorkspaceRepository) ApproveDailyClose(ctx context.Context, tenantID, closeID, actorID uuid.UUID, actorRole string) (*models.DailyCashClose, error) {
	var updated models.DailyCashClose
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var closedBy uuid.UUID
		if err := tx.QueryRow(ctx, `
			SELECT closed_by FROM daily_cash_closes
			WHERE tenant_id = $1 AND id = $2 AND status = 'pending_approval'`,
			tenantID, closeID,
		).Scan(&closedBy); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if closedBy == actorID {
			var allowSelf bool
			_ = tx.QueryRow(ctx, `SELECT allow_branch_admin_self_approval FROM branch_approval_settings WHERE tenant_id = $1`, tenantID).Scan(&allowSelf)
			if !(actorRole == models.RoleBranchAdmin && allowSelf) {
				return errors.New("segregation of duties: you cannot approve your own cash variance")
			}
		}
		err := tx.QueryRow(ctx, `
			UPDATE daily_cash_closes
			SET status = 'closed', approved_by = $3, approved_at = NOW()
			WHERE tenant_id = $1 AND id = $2 AND status = 'pending_approval'
			RETURNING id, tenant_id, to_char(close_date,'YYYY-MM-DD'),
			          opening_cash::text, cash_inflows::text, cash_outflows::text,
			          expected_cash::text, counted_cash::text, variance::text,
			          tolerance_lkr::text, status, notes, closed_by, approved_by, to_char(created_at,'YYYY-MM-DD HH24:MI')`,
			tenantID, closeID, actorID,
		).Scan(
			&updated.ID, &updated.TenantID, &updated.CloseDate,
			&updated.OpeningCash, &updated.CashInflows, &updated.CashOutflows,
			&updated.ExpectedCash, &updated.CountedCash, &updated.Variance,
			&updated.ToleranceLKR, &updated.Status, &updated.Notes, &updated.ClosedBy,
			&updated.ApprovedBy, &updated.CreatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return &updated, err
}

// RejectDailyClose marks a pending_approval day-end close as rejected so the cashier can recount.
func (r *WorkspaceRepository) RejectDailyClose(ctx context.Context, tenantID, closeID, actorID uuid.UUID) (*models.DailyCashClose, error) {
	var updated models.DailyCashClose
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			UPDATE daily_cash_closes
			SET status = 'rejected', approved_by = $3, approved_at = NOW()
			WHERE tenant_id = $1 AND id = $2 AND status = 'pending_approval'
			RETURNING id, tenant_id, to_char(close_date,'YYYY-MM-DD'),
			          opening_cash::text, cash_inflows::text, cash_outflows::text,
			          expected_cash::text, counted_cash::text, variance::text,
			          tolerance_lkr::text, status, notes, closed_by, approved_by, to_char(created_at,'YYYY-MM-DD HH24:MI')`,
			tenantID, closeID, actorID,
		).Scan(
			&updated.ID, &updated.TenantID, &updated.CloseDate,
			&updated.OpeningCash, &updated.CashInflows, &updated.CashOutflows,
			&updated.ExpectedCash, &updated.CountedCash, &updated.Variance,
			&updated.ToleranceLKR, &updated.Status, &updated.Notes, &updated.ClosedBy,
			&updated.ApprovedBy, &updated.CreatedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return &updated, err
}
