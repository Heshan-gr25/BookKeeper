// Package main seeds realistic Sri Lankan accounting data for Serendib Holdings
// (firm, business, branch, users, subscriptions, chart of accounts, customers,
// invoices, balanced journal entries, transactions, and pending approvals).
// Safe to run multiple times (idempotent).
package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"time"

	"golang.org/x/crypto/bcrypt"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
)

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	cfg := config.Load()
	if err := cfg.ValidateMigration(); err != nil {
		log.Fatalf("database configuration rejected: %v", err)
	}
	db, err := database.Connect(ctx, cfg.MigrationDatabaseURL)
	if err != nil {
		log.Fatalf("database connect failed: %v", err)
	}
	defer db.Close()

	if err := db.RunMigrations(ctx); err != nil {
		log.Fatalf("migrations failed: %v", err)
	}

	pwHashBytes, err := bcrypt.GenerateFromPassword([]byte("Serendib#2026!"), 12)
	if err != nil {
		log.Fatalf("bcrypt failed: %v", err)
	}
	pwHash := string(pwHashBytes)

	tx, err := db.Pool.Begin(ctx)
	if err != nil {
		log.Fatalf("begin tx failed: %v", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// 1. Tenants: Firm -> Business -> Branch
	var firmID, bizID, branchID string
	err = tx.QueryRow(ctx, `
		INSERT INTO tenants (type, name, domain, status)
		VALUES ('firm', 'Serendib Holdings', 'serendib', 'active')
		ON CONFLICT (domain) DO UPDATE SET name = EXCLUDED.name
		RETURNING id
	`).Scan(&firmID)
	if err != nil {
		log.Fatalf("seed firm failed: %v", err)
	}

	err = tx.QueryRow(ctx, `
		INSERT INTO tenants (type, name, parent_id, domain, status)
		VALUES ('business', 'Serendib Traders', $1, 'serendib-traders', 'active')
		ON CONFLICT (domain) DO UPDATE SET name = EXCLUDED.name
		RETURNING id
	`, firmID).Scan(&bizID)
	if err != nil {
		log.Fatalf("seed business failed: %v", err)
	}

	err = tx.QueryRow(ctx, `
		INSERT INTO tenants (type, name, parent_id, domain, status)
		VALUES ('branch', 'Colombo · Main', $1, 'serendib-colombo', 'active')
		ON CONFLICT (domain) DO UPDATE SET name = EXCLUDED.name
		RETURNING id
	`, bizID).Scan(&branchID)
	if err != nil {
		log.Fatalf("seed branch failed: %v", err)
	}

	// 2. Users across firm & branch roles
	type seedUser struct {
		tenantID string
		email    string
		role     string
	}
	usersToSeed := []seedUser{
		{firmID, "admin@serendib.lk", "firm_admin"},
		{bizID, "owner@serendib.lk", "business_owner"},
		{branchID, "branch@serendib.lk", "branch_admin"},
		{branchID, "accountant@serendib.lk", "accountant"},
		{branchID, "cashier@serendib.lk", "cashier"},
		{branchID, "sales@serendib.lk", "salesperson"},
		{branchID, "viewer@serendib.lk", "viewer"},
	}
	userIDs := make(map[string]string)
	for _, u := range usersToSeed {
		var uid string
		err = tx.QueryRow(ctx, `
			INSERT INTO users (tenant_id, email, password_hash, role, status)
			VALUES ($1, $2, $3, $4, 'active')
			ON CONFLICT (tenant_id, email) DO UPDATE SET role = EXCLUDED.role
			RETURNING id
		`, u.tenantID, u.email, pwHash, u.role).Scan(&uid)
		if err != nil {
			log.Fatalf("seed user %s failed: %v", u.email, err)
		}
		userIDs[u.email] = uid
	}
	branchAdminID := userIDs["branch@serendib.lk"]
	firmAdminID := userIDs["admin@serendib.lk"]

	// 3. Subscriptions for Firm & Branch
	now := time.Now().UTC()
	periodEnd := now.AddDate(0, 1, 0)
	for _, tid := range []string{firmID, branchID} {
		var subID string
		err = tx.QueryRow(ctx, `
			INSERT INTO subscriptions (tenant_id, plan, status, monthly_price_lkr, current_period_start, current_period_end)
			VALUES ($1, 'professional', 'active', 15000.00, $2, $3)
			ON CONFLICT (tenant_id) DO UPDATE SET status = 'active', current_period_end = EXCLUDED.current_period_end
			RETURNING id
		`, tid, now, periodEnd).Scan(&subID)
		if err != nil {
			log.Fatalf("seed subscription failed: %v", err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO subscription_payments (subscription_id, tenant_id, amount_lkr, payment_method, reference_number, period_months, status, verified_at, paid_at)
			SELECT $1, $2, 15000.00, 'bank_transfer', 'BOC-2026-0091', 1, 'verified', $3, $3
			WHERE NOT EXISTS (
				SELECT 1 FROM subscription_payments WHERE tenant_id = $2 AND reference_number = 'BOC-2026-0091'
			)
		`, subID, tid, now)
		if err != nil {
			log.Fatalf("seed subscription payment failed: %v", err)
		}
		if tid == firmID {
			_, err = tx.Exec(ctx, `
				INSERT INTO subscription_payments (subscription_id, tenant_id, amount_lkr, payment_method, reference_number, period_months, status, recorded_by, paid_at)
				SELECT $1, $2, 15000.00, 'bank_transfer', 'COM-2026-0104', 1, 'pending', $3, $4
				WHERE NOT EXISTS (
					SELECT 1 FROM subscription_payments WHERE tenant_id = $2 AND reference_number = 'COM-2026-0104'
				)
			`, subID, tid, firmAdminID, now)
			if err != nil {
				log.Fatalf("seed pending subscription payment failed: %v", err)
			}
		}
	}

	// 4. Chart of Accounts & Ledger Accounts for Colombo · Main branch
	type seedAcc struct {
		code    string
		name    string
		accType string
		opening float64
	}
	coaList := []seedAcc{
		{"1000", "Cash on hand", "asset", 248500.00},
		{"1010", "Commercial Bank", "asset", 1245600.00},
		{"1020", "Sampath Bank", "asset", 862450.00},
		{"1030", "Petty cash", "asset", 35400.00},
		{"1200", "Accounts receivable", "asset", 0.00},
		{"2000", "Accounts payable", "liability", 0.00},
		{"3000", "Owner equity", "equity", 2391950.00},
		{"4000", "Sales income", "income", 0.00},
		{"5000", "Office expenses", "expense", 0.00},
		{"5100", "Utilities", "expense", 0.00},
	}
	accountIDs := make(map[string]string)
	for _, a := range coaList {
		var coaID, accID string
		err = tx.QueryRow(ctx, `
			INSERT INTO chart_of_accounts (tenant_id, code, name, type, is_active)
			VALUES ($1, $2, $3, $4, TRUE)
			ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
			RETURNING id
		`, branchID, a.code, a.name, a.accType).Scan(&coaID)
		if err != nil {
			log.Fatalf("seed coa %s failed: %v", a.code, err)
		}
		err = tx.QueryRow(ctx, `
			INSERT INTO accounts (tenant_id, chart_account_id, account_code, name, opening_balance, is_active)
			VALUES ($1, $2, $3, $4, $5, TRUE)
			ON CONFLICT (tenant_id, account_code) DO UPDATE SET name = EXCLUDED.name
			RETURNING id
		`, branchID, coaID, a.code, a.name, a.opening).Scan(&accID)
		if err != nil {
			log.Fatalf("seed account %s failed: %v", a.code, err)
		}
		accountIDs[a.code] = accID
	}

	// 5. Look up auto-created accounting books for Colombo · Main
	bookIDs := make(map[string]string)
	rows, err := tx.Query(ctx, `SELECT id, book_type FROM accounting_books WHERE tenant_id = $1`, branchID)
	if err != nil {
		log.Fatalf("query books failed: %v", err)
	}
	for rows.Next() {
		var bid, btype string
		if err := rows.Scan(&bid, &btype); err != nil {
			log.Fatalf("scan book failed: %v", err)
		}
		bookIDs[btype] = bid
	}
	rows.Close()

	// 6. Customers (Firm-level) + Customer Branches (Colombo · Main)
	type seedCust struct {
		code        string
		name        string
		email       string
		phone       string
		creditLimit float64
	}
	custList := []seedCust{
		{"CUST-001", "Nimal Stores", "accounts@nimalstores.lk", "077 123 4567", 500000.00},
		{"CUST-002", "Greenline Solutions", "billing@greenline.lk", "011 234 5678", 1000000.00},
		{"CUST-003", "Kandy Fresh Market", "finance@kandyfresh.lk", "081 222 3344", 250000.00},
	}
	custIDs := make(map[string]string)
	for _, c := range custList {
		var cid string
		err = tx.QueryRow(ctx, `
			INSERT INTO customers (firm_tenant_id, code, name, legal_name, email, phone, created_by)
			VALUES ($1, $2, $3, $3, $4, $5, $6)
			ON CONFLICT (firm_tenant_id, code) DO UPDATE SET name = EXCLUDED.name
			RETURNING id
		`, firmID, c.code, c.name, c.email, c.phone, firmAdminID).Scan(&cid)
		if err != nil {
			log.Fatalf("seed customer %s failed: %v", c.code, err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO customer_branches (tenant_id, firm_tenant_id, customer_id, branch_code, credit_limit, payment_terms_days, receivable_account_id)
			VALUES ($1, $2, $3, $4, $5, 14, $6)
			ON CONFLICT (tenant_id, customer_id) DO NOTHING
		`, branchID, firmID, cid, c.code, c.creditLimit, accountIDs["1200"])
		if err != nil {
			log.Fatalf("seed customer_branch %s failed: %v", c.code, err)
		}
		custIDs[c.code] = cid
	}

	// 7. Balanced Journal Entries & Transactions
	ensureJournal := func(ref, bookType, entryDate, desc, state, debitCode, creditCode string, amount float64) string {
		var existingID string
		err := tx.QueryRow(ctx, `
			SELECT id FROM journal_entries WHERE tenant_id = $1 AND reference = $2 AND state <> 'cancelled'
		`, branchID, ref).Scan(&existingID)
		if err == nil && existingID != "" {
			return existingID
		}
		var jeID string
		var approvedBy, postedBy *string
		var approvedAt, postedAt *time.Time
		if state == "posted" {
			approvedBy = &branchAdminID
			postedBy = &branchAdminID
			approvedAt = &now
			postedAt = &now
		}
		err = tx.QueryRow(ctx, `
			INSERT INTO journal_entries (tenant_id, book_id, entry_date, reference, description, state, created_by, approved_by, posted_by, approved_at, posted_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
			RETURNING id
		`, branchID, bookIDs[bookType], entryDate, ref, desc, state, branchAdminID, approvedBy, postedBy, approvedAt, postedAt).Scan(&jeID)
		if err != nil {
			log.Fatalf("seed journal %s failed: %v", ref, err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO journal_line_items (tenant_id, journal_entry_id, account_id, amount, debit_credit, description, sort_order)
			VALUES
				($1, $2, $3, $5, 'debit', $6, 0),
				($1, $2, $4, $5, 'credit', $6, 1)
		`, branchID, jeID, accountIDs[debitCode], accountIDs[creditCode], amount, desc)
		if err != nil {
			log.Fatalf("seed journal lines %s failed: %v", ref, err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO transactions (tenant_id, journal_entry_id, transaction_date, batch_number, reference, description)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, branchID, jeID, entryDate, "BATCH-2026-12", ref, desc)
		if err != nil {
			log.Fatalf("seed transaction %s failed: %v", ref, err)
		}
		return jeID
	}

	jePaymentID := ensureJournal("JE-2026-1048", "cash", "2026-12-13", "Customer payment · Nimal Stores", "posted", "1010", "1200", 125000.00)
	jePendingID := ensureJournal("JE-2026-1047", "cash", "2026-12-13", "Office supplies · Metro Stationery", "pending_approval", "5000", "1000", 18750.00)
	_ = ensureJournal("JE-2026-1045", "bank", "2026-12-12", "Cash deposit to Sampath Bank", "posted", "1020", "1000", 85000.00)
	_ = ensureJournal("JE-2026-1044", "cash", "2026-12-11", "Monthly internet · Lanka Bell", "posted", "5100", "1000", 12500.00)

	// 8. Pending Approval Request for JE-2026-1047
	_, err = tx.Exec(ctx, `
		INSERT INTO approval_requests (tenant_id, entity_type, entity_id, summary, amount_lkr, state, submitted_by, submitted_at)
		SELECT $1, 'journal_entry', $2, 'Office supplies · Metro Stationery (JE-2026-1047)', 18750.00, 'pending_approval', $3, $4
		WHERE NOT EXISTS (
			SELECT 1 FROM approval_requests WHERE tenant_id = $1 AND entity_id = $2
		)
	`, branchID, jePendingID, userIDs["accountant@serendib.lk"], now)
	if err != nil {
		log.Fatalf("seed approval request failed: %v", err)
	}

	// 9. Invoices + Line Items + Payment linked to posted JE-2026-1048
	ensureInvoice := func(invNum, custCode, invDate, dueDate, status, itemDesc string, subtotal, paid float64, paymentJE string) {
		var existingID string
		err := tx.QueryRow(ctx, `SELECT id FROM invoices WHERE tenant_id = $1 AND invoice_number = $2`, branchID, invNum).Scan(&existingID)
		if err == nil && existingID != "" {
			return
		}
		var invID string
		err = tx.QueryRow(ctx, `
			INSERT INTO invoices (tenant_id, invoice_number, customer_id, invoice_date, due_date, status, subtotal, tax_amount, total_amount, paid_amount, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $7, $8, $9)
			RETURNING id
		`, branchID, invNum, custIDs[custCode], invDate, dueDate, status, subtotal, paid, branchAdminID).Scan(&invID)
		if err != nil {
			log.Fatalf("seed invoice %s failed: %v", invNum, err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO invoice_line_items (tenant_id, invoice_id, item_description, quantity, unit_price, discount_amount, line_total, tax_rate, tax_amount, sort_order)
			VALUES ($1, $2, $3, 1, $4, 0, $4, 0, 0, 0)
		`, branchID, invID, itemDesc, subtotal)
		if err != nil {
			log.Fatalf("seed invoice line %s failed: %v", invNum, err)
		}
		if paid > 0 && paymentJE != "" {
			_, err = tx.Exec(ctx, `
				INSERT INTO invoice_payments (tenant_id, invoice_id, journal_entry_id, payment_date, amount, payment_method, reference, created_by)
				VALUES ($1, $2, $3, $4, $5, 'bank_transfer', 'TRX-87291', $6)
			`, branchID, invID, paymentJE, invDate, paid, branchAdminID)
			if err != nil {
				log.Fatalf("seed invoice payment %s failed: %v", invNum, err)
			}
		}
	}

	ensureInvoice("INV-2026-048", "CUST-001", "2026-12-13", "2026-12-27", "partial", "Wholesale trading supply", 185000.00, 125000.00, jePaymentID)
	ensureInvoice("INV-2026-047", "CUST-002", "2026-12-12", "2026-12-26", "sent", "Annual accounting & advisory package", 248000.00, 0.00, "")
	ensureInvoice("INV-2026-046", "CUST-003", "2026-12-10", "2026-12-24", "sent", "Retail inventory supply", 96500.00, 0.00, "")

	if err := tx.Commit(ctx); err != nil {
		log.Fatalf("commit seed tx failed: %v", err)
	}

	fmt.Fprintln(os.Stdout, "Seed completed successfully for Serendib Holdings (domain: serendib, branch domain: serendib-colombo).")
}
