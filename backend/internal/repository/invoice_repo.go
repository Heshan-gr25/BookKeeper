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

type InvoiceRepository struct{ db *database.DB }

var (
	ErrInvoiceNotDraft       = errors.New("invoice is not in draft status")
	ErrInvoiceNotOpen        = errors.New("invoice is not open for payment")
	ErrPaymentExceedsBalance = errors.New("payment exceeds available invoice balance")
)

func NewInvoiceRepository(db *database.DB) *InvoiceRepository { return &InvoiceRepository{db: db} }

// hasCashTender reports whether any receipt leg settles into the cash book, which
// requires the cash day to be locked and the receipt dated no earlier than other cash activity.
func hasCashTender(tenders []models.InvoicePaymentTender) bool {
	for _, tender := range tenders {
		if tender.Method == "cash" {
			return true
		}
	}
	return false
}

// requestHasCashTenderTx reports whether a stored receipt reserves any cash leg;
// the tenders table is authoritative once a request no longer carries its legs.
func requestHasCashTenderTx(ctx context.Context, tx pgx.Tx, tenantID, requestID uuid.UUID) (bool, error) {
	var hasCash bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM invoice_payment_tenders WHERE tenant_id=$1 AND payment_request_id=$2 AND method='cash')`, tenantID, requestID).Scan(&hasCash)
	return hasCash, err
}

// CreateDraft persists an invoice and its lines in one transaction; totals are derived from supplied line values.
func (r *InvoiceRepository) CreateDraft(ctx context.Context, invoice *models.Invoice) error {
	if invoice == nil {
		return models.ErrInvalidInvoice
	}
	if invoice.ID == uuid.Nil {
		invoice.ID = uuid.New()
	}
	invoice.InvoiceNumber = strings.TrimSpace(invoice.InvoiceNumber)
	return r.db.WithTenantTx(ctx, invoice.TenantID, func(tx pgx.Tx) error {
		var creditLimit *decimal.Decimal
		var customerActive bool
		var paymentTermsDays int
		if err := tx.QueryRow(ctx, `SELECT cb.credit_limit,cb.is_active,cb.payment_terms_days
			FROM customer_branches cb JOIN customers c ON c.id=cb.customer_id AND c.firm_tenant_id=cb.firm_tenant_id
			WHERE cb.tenant_id=$1 AND cb.customer_id=$2 AND c.archived_at IS NULL FOR UPDATE OF cb`,
			invoice.TenantID, invoice.CustomerID).Scan(&creditLimit, &customerActive, &paymentTermsDays); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if !customerActive {
			return ErrNotFound
		}
		if invoice.DueDate.IsZero() {
			if invoice.InvoiceType == models.InvoiceTypeCash {
				invoice.DueDate = invoice.Date
			} else {
				invoice.DueDate = invoice.Date.AddDate(0, 0, paymentTermsDays)
			}
		}
		if err := invoice.ValidateDraft(); err != nil {
			return err
		}

		if _, err := checkCustomerCreditTx(ctx, tx, invoice.TenantID, invoice.CustomerID, uuid.Nil, invoice.TotalAmount, invoice.InvoiceType == models.InvoiceTypeCredit); err != nil {
			return err
		}

		if invoice.InvoiceNumber == "" {
			year := invoice.Date.Year()
			if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,
				fmt.Sprintf("invoice-number:%s:%d", invoice.TenantID, year)); err != nil {
				return err
			}
			sequencePattern := fmt.Sprintf("^INV-%04d-([0-9]+)$", year)
			matchPattern := fmt.Sprintf("^INV-%04d-[0-9]+$", year)
			var next int64
			if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(substring(invoice_number FROM $2)::bigint),0)+1
				FROM invoices WHERE tenant_id=$1 AND invoice_number ~ $3`,
				invoice.TenantID, sequencePattern, matchPattern).Scan(&next); err != nil {
				return err
			}
			invoice.InvoiceNumber = fmt.Sprintf("INV-%04d-%03d", year, next)
		}
		invoice.Status = models.InvoiceStatusDraft
		err := tx.QueryRow(ctx, `INSERT INTO invoices(id,tenant_id,invoice_number,invoice_type,customer_id,invoice_date,due_date,status,subtotal,tax_amount,total_amount,paid_amount,created_by)
			VALUES($1,$2,$3,$4,$5,$6,$7,'draft',$8,$9,$10,0,$11) RETURNING created_at,updated_at`,
			invoice.ID, invoice.TenantID, invoice.InvoiceNumber, invoice.InvoiceType, invoice.CustomerID,
			invoice.Date, invoice.DueDate, invoice.Subtotal, invoice.TaxAmount, invoice.TotalAmount, invoice.CreatedBy).
			Scan(&invoice.CreatedAt, &invoice.UpdatedAt)
		if err != nil {
			return mapPGError(err)
		}
		for index := range invoice.Lines {
			line := &invoice.Lines[index]
			line.ID = uuid.New()
			line.TenantID = invoice.TenantID
			line.InvoiceID = invoice.ID
			line.SortOrder = index
			if err := tx.QueryRow(ctx, `INSERT INTO invoice_line_items(id,tenant_id,invoice_id,item_description,quantity,unit_price,discount_amount,line_total,tax_rate,tax_amount,tax_inclusive,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING created_at`, line.ID, line.TenantID, line.InvoiceID, strings.TrimSpace(line.ItemDescription), line.Quantity, line.UnitPrice, line.DiscountAmount, line.LineTotal, line.TaxRate, line.TaxAmount, line.TaxInclusive, index).Scan(&line.CreatedAt); err != nil {
				return err
			}
		}
		return nil
	})
}

// MarkSent permits payment collection only after an invoice has been issued.
func (r *InvoiceRepository) MarkSent(ctx context.Context, tenantID, id uuid.UUID) (time.Time, error) {
	var sentAt time.Time
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		var customerID uuid.UUID
		var total decimal.Decimal
		var kind string
		if err := tx.QueryRow(ctx, `SELECT customer_id,total_amount,invoice_type FROM invoices WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, tenantID, id).Scan(&customerID, &total, &kind); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if _, err := checkCustomerCreditTx(ctx, tx, tenantID, customerID, id, total, kind != "cash"); err != nil {
			return err
		}

		err := tx.QueryRow(ctx, `UPDATE invoices SET status='sent',updated_at=NOW() WHERE id=$1 AND tenant_id=$2 AND status='draft' RETURNING updated_at`, id, tenantID).Scan(&sentAt)
		if errors.Is(err, pgx.ErrNoRows) {
			var exists bool
			if checkErr := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM invoices WHERE id=$1 AND tenant_id=$2)`, id, tenantID).Scan(&exists); checkErr != nil {
				return checkErr
			}
			if !exists {
				return ErrNotFound
			}
			return ErrInvoiceNotDraft
		}
		return err
	})
	return sentAt, err
}

// CreatePaymentRequest reserves balance and creates its receipt journal atomically.
func (r *InvoiceRepository) CreatePaymentRequest(ctx context.Context, payment *models.InvoicePaymentRequest, autoSubmit bool, audit *models.AuditLog) error {
	if audit == nil || payment == nil || payment.TenantID == uuid.Nil || payment.InvoiceID == uuid.Nil || payment.CreatedBy == uuid.Nil || !payment.Amount.IsPositive() || !payment.Amount.Round(2).Equal(payment.Amount) || payment.PaymentDate.IsZero() {
		return models.ErrInvalidInvoice
	}
	if payment.PaymentMethod == "cheque" {
		return chequeError("record incoming cheques in the cheque register; receivables settle on clearance")
	}
	if payment.ID == uuid.Nil {
		payment.ID = uuid.New()
	}
	// Direct callers may supply one method without an explicit tender list; build
	// the single leg here so the journal and tender writes below share one source.
	if len(payment.Tenders) == 0 {
		payment.Tenders = []models.InvoicePaymentTender{{Method: payment.PaymentMethod, Amount: payment.Amount, Reference: payment.Reference}}
	}
	return r.db.WithTenantTx(ctx, payment.TenantID, func(tx pgx.Tx) error {
		var total, paid decimal.Decimal
		var invoiceStatus string
		var customerID uuid.UUID
		var invoiceNumber string
		if hasCashTender(payment.Tenders) {
			if err := lockCashDay(ctx, tx, payment.TenantID); err != nil {
				return err
			}
		}
		if err := tx.QueryRow(ctx, `SELECT total_amount,paid_amount,status,customer_id,invoice_number FROM invoices WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, payment.TenantID, payment.InvoiceID).Scan(&total, &paid, &invoiceStatus, &customerID, &invoiceNumber); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if replay, err := receiptReplayTx(ctx, tx, payment); err != nil || replay {
			return err
		}
		if err := checkReceiptDateTx(ctx, tx, payment.TenantID, payment.PaymentDate.Format("2006-01-02"), hasCashTender(payment.Tenders)); err != nil {
			return err
		}
		if invoiceStatus != "sent" && invoiceStatus != "partial" && invoiceStatus != "overdue" {
			return ErrInvoiceNotOpen
		}
		reserved, err := reservedInvoiceAmountTx(ctx, tx, payment.TenantID, payment.InvoiceID)
		if err != nil {
			return err
		}
		if payment.Amount.GreaterThan(total.Sub(paid).Sub(reserved)) {
			return ErrPaymentExceedsBalance
		}

		bookType := "bank"
		if hasCashTender(payment.Tenders) {
			bookType = "cash"
		}
		var bookID uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT id FROM accounting_books WHERE tenant_id=$1 AND book_type=$2 AND is_active`, payment.TenantID, bookType).Scan(&bookID); err != nil {
			return err
		}
		debitAccountIDs := make([]uuid.UUID, len(payment.Tenders))
		for i, tg := range payment.Tenders {
			// Card and bank-transfer receipts settle into the tenant's bank account
			// (e.g. "Commercial Bank"), cash into cash on hand. Accounts are resolved
			// by book purpose so custom codes such as 1011 work; the legacy default
			// codes remain a fallback.
			purpose, legacyCode := "bank", "1010"
			if tg.Method == "cash" {
				purpose, legacyCode = "cash", "1000"
			}
			if err := tx.QueryRow(ctx, `SELECT a.id FROM accounts a JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id
				WHERE a.tenant_id=$1 AND a.is_active AND c.type='asset' AND (a.book_purpose=$2::text OR a.account_code=$3::text)
				ORDER BY (a.book_purpose=$2::text) DESC, (a.account_code=$3::text) DESC, a.account_code LIMIT 1`, payment.TenantID, purpose, legacyCode).Scan(&debitAccountIDs[i]); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return ErrReceiptAccountNotConfigured
				}
				return err
			}
		}
		var receivableAccountID uuid.UUID
		if err := tx.QueryRow(ctx, `SELECT COALESCE(customer_ar.id, default_ar.id, '00000000-0000-0000-0000-000000000000'::uuid)
			FROM customer_branches cb
			LEFT JOIN accounts customer_ar ON customer_ar.tenant_id=cb.tenant_id AND customer_ar.id=cb.receivable_account_id AND customer_ar.is_active
			LEFT JOIN accounts default_ar ON default_ar.tenant_id=cb.tenant_id AND default_ar.account_code='1200' AND default_ar.is_active
			WHERE cb.tenant_id=$1 AND cb.customer_id=$2`, payment.TenantID, customerID).Scan(&receivableAccountID); err != nil {
			return err
		}
		if receivableAccountID == uuid.Nil {
			return errors.New("customer receivable account is not configured")
		}
		for _, debitAccountID := range debitAccountIDs {
			if receivableAccountID == debitAccountID {
				return errors.New("customer receivable account is not configured")
			}
		}
		var validReceivable bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM accounts a JOIN chart_of_accounts c ON c.id=a.chart_account_id AND c.tenant_id=a.tenant_id WHERE a.tenant_id=$1 AND a.id=$2 AND a.is_active AND c.type='asset')`, payment.TenantID, receivableAccountID).Scan(&validReceivable); err != nil {
			return err
		}
		if !validReceivable {
			return errors.New("customer receivable account must be an active asset account")
		}

		state := models.JournalStateDraft
		journalID := uuid.New()
		description := fmt.Sprintf("Invoice %s payment (%s)", invoiceNumber, payment.PaymentMethod)
		internalReference := "RCPT-" + payment.ID.String()

		if _, err := tx.Exec(ctx, `INSERT INTO journal_entries(id,tenant_id,book_id,entry_date,reference,description,state,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, journalID, payment.TenantID, bookID, payment.PaymentDate, internalReference, description, state, payment.CreatedBy); err != nil {
			return err
		}
		for i, tg := range payment.Tenders {
			if _, err := tx.Exec(ctx, `INSERT INTO journal_line_items(tenant_id,journal_entry_id,account_id,amount,debit_credit,description,sort_order) VALUES($1,$2,$3,$4,'debit',$5,$6)`, payment.TenantID, journalID, debitAccountIDs[i], tg.Amount, description, i); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO journal_line_items(tenant_id,journal_entry_id,account_id,amount,debit_credit,description,sort_order) VALUES($1,$2,$3,$4,'credit',$5,$6)`, payment.TenantID, journalID, receivableAccountID, payment.Amount, description, len(payment.Tenders)); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO transactions (tenant_id,journal_entry_id,transaction_date,batch_number,reference,description) VALUES ($1,$2,$3,$4,$4,$5)`, payment.TenantID, journalID, payment.PaymentDate, internalReference, description); err != nil {
			return err
		}
		payment.JournalEntryID, payment.JournalState = journalID, state
		if err := tx.QueryRow(ctx, `INSERT INTO invoice_payment_requests(id,tenant_id,invoice_id,journal_entry_id,payment_date,amount,payment_method,reference,notes,created_by,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending') RETURNING created_at`, payment.ID, payment.TenantID, payment.InvoiceID, payment.JournalEntryID, payment.PaymentDate, payment.Amount, payment.PaymentMethod, payment.Reference, payment.Notes, payment.CreatedBy).Scan(&payment.CreatedAt); err != nil {
			return err
		}
		for i, tg := range payment.Tenders {
			if _, err := tx.Exec(ctx, `INSERT INTO invoice_payment_tenders(tenant_id,payment_request_id,method,amount,reference,sort_order) VALUES($1,$2,$3,$4,$5,$6)`, payment.TenantID, payment.ID, tg.Method, tg.Amount, tg.Reference, i); err != nil {
				return err
			}
		}
		// The invoice backs the receipt, so it posts at once below the amount threshold.
		posted, err := postBackedJournalTx(ctx, tx, payment.TenantID, journalID, payment.CreatedBy, postRules{skipBranchApproval: true})
		if err != nil {
			return err
		}
		if posted {
			payment.JournalState = models.JournalStatePosted
		} else if autoSubmit {
			submitAudit := &models.AuditLog{
				TenantID: payment.TenantID, ActorID: &payment.CreatedBy, ActorEmail: audit.ActorEmail, ActorRole: audit.ActorRole,
				EventType: "ACC.JOURNAL_SUBMITTED", ResourceType: "journal_entry", Action: "SUBMIT", Status: "success",
			}
			if err := submitJournalApprovalTx(ctx, tx, payment.TenantID, journalID, payment.CreatedBy, &models.ApprovalRequest{}, submitAudit); err != nil {
				return err
			}
			payment.JournalState = models.JournalStatePendingApproval
		}
		audit.TenantID, audit.ResourceID = payment.TenantID, payment.InvoiceID.String()
		if audit.Metadata == nil {
			audit.Metadata = make(map[string]any)
		}
		audit.Metadata["payment_request_id"] = payment.ID.String()
		audit.Metadata["journal_entry_id"] = payment.JournalEntryID.String()
		audit.Metadata["journal_state"] = payment.JournalState
		return appendAuditTx(ctx, tx, audit)
	})
}

// RecordPayment links a payment to its already posted journal entry and updates the invoice balance atomically.
func (r *InvoiceRepository) RecordPayment(ctx context.Context, payment *models.InvoicePayment) error {
	if payment == nil || payment.TenantID == uuid.Nil || payment.InvoiceID == uuid.Nil || payment.JournalEntryID == uuid.Nil || payment.CreatedBy == uuid.Nil || !payment.Amount.IsPositive() || !payment.Amount.Round(2).Equal(payment.Amount) || payment.PaymentDate.IsZero() {
		return models.ErrInvalidInvoice
	}
	if payment.ID == uuid.Nil {
		payment.ID = uuid.New()
	}
	return r.db.WithTenantTx(ctx, payment.TenantID, func(tx pgx.Tx) error {
		var total, paid decimal.Decimal
		var status string
		if err := tx.QueryRow(ctx, `SELECT total_amount,paid_amount,status FROM invoices WHERE id=$1 FOR UPDATE`, payment.InvoiceID).Scan(&total, &paid, &status); err != nil {
			return err
		}
		if status != "sent" && status != "partial" {
			return errors.New("invoice is not open for payment")
		}
		if payment.Amount.GreaterThan(total.Sub(paid)) {
			return errors.New("payment exceeds invoice balance")
		}
		var posted bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM journal_entries WHERE tenant_id=$1 AND id=$2 AND state='posted')`, payment.TenantID, payment.JournalEntryID).Scan(&posted); err != nil {
			return err
		}
		if !posted {
			return errors.New("payment journal entry must be posted")
		}
		if err := tx.QueryRow(ctx, `INSERT INTO invoice_payments(id,tenant_id,invoice_id,journal_entry_id,payment_date,amount,payment_method,reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING created_at`, payment.ID, payment.TenantID, payment.InvoiceID, payment.JournalEntryID, payment.PaymentDate, payment.Amount, payment.PaymentMethod, payment.Reference, payment.CreatedBy).Scan(&payment.CreatedAt); err != nil {
			return err
		}
		paid = paid.Add(payment.Amount)
		next := "partial"
		if paid.Equal(total) {
			next = "paid"
		}
		_, err := tx.Exec(ctx, `UPDATE invoices SET paid_amount=$3,status=$4,updated_at=NOW() WHERE id=$1 AND tenant_id=$2`, payment.InvoiceID, payment.TenantID, paid, next)
		return err
	})
}

// ReversePayment records a partial or full payment reversal using its posted reversing journal entry.
func (r *InvoiceRepository) ReversePayment(ctx context.Context, reversal *models.InvoicePaymentReversal) error {
	if reversal == nil || reversal.TenantID == uuid.Nil || reversal.InvoicePaymentID == uuid.Nil || reversal.JournalEntryID == uuid.Nil || reversal.CreatedBy == uuid.Nil || !reversal.Amount.IsPositive() || !reversal.Amount.Round(2).Equal(reversal.Amount) || reversal.ReversalDate.IsZero() || strings.TrimSpace(reversal.Reason) == "" {
		return models.ErrInvalidInvoice
	}
	if reversal.ID == uuid.Nil {
		reversal.ID = uuid.New()
	}
	return r.db.WithTenantTx(ctx, reversal.TenantID, func(tx pgx.Tx) error {
		var invoiceID uuid.UUID
		var original, reversed, paid decimal.Decimal
		var status string
		if err := tx.QueryRow(ctx, `SELECT p.invoice_id,p.amount,i.paid_amount,i.status,
			COALESCE((SELECT SUM(r.amount) FROM invoice_payment_reversals r WHERE r.tenant_id=p.tenant_id AND r.invoice_payment_id=p.id),0)
			FROM invoice_payments p JOIN invoices i ON i.tenant_id=p.tenant_id AND i.id=p.invoice_id
			WHERE p.tenant_id=$1 AND p.id=$2 FOR UPDATE OF i`, reversal.TenantID, reversal.InvoicePaymentID).
			Scan(&invoiceID, &original, &paid, &status, &reversed); err != nil {
			return err
		}
		if reversal.Amount.GreaterThan(original.Sub(reversed)) || reversal.Amount.GreaterThan(paid) {
			return errors.New("reversal exceeds unreversed payment or invoice paid amount")
		}
		var posted bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM journal_entries WHERE tenant_id=$1 AND id=$2 AND state='posted')`, reversal.TenantID, reversal.JournalEntryID).Scan(&posted); err != nil {
			return err
		}
		if !posted {
			return errors.New("reversal journal entry must be posted")
		}
		if err := tx.QueryRow(ctx, `INSERT INTO invoice_payment_reversals(id,tenant_id,invoice_payment_id,journal_entry_id,reversal_date,amount,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING created_at`, reversal.ID, reversal.TenantID, reversal.InvoicePaymentID, reversal.JournalEntryID, reversal.ReversalDate, reversal.Amount, strings.TrimSpace(reversal.Reason), reversal.CreatedBy).Scan(&reversal.CreatedAt); err != nil {
			return err
		}
		paid = paid.Sub(reversal.Amount)
		next := "partial"
		if paid.IsZero() {
			next = "sent"
		} else if status == string(models.InvoiceStatusPaid) {
			next = "partial"
		}
		_, err := tx.Exec(ctx, `UPDATE invoices SET paid_amount=$3,status=$4,updated_at=NOW() WHERE id=$1 AND tenant_id=$2`, invoiceID, reversal.TenantID, paid, next)
		return err
	})
}

func (r *InvoiceRepository) FindByID(ctx context.Context, tenantID, id uuid.UUID) (*models.Invoice, error) {
	var invoice models.Invoice
	err := r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `SELECT id,tenant_id,invoice_number,invoice_type,customer_id,invoice_date,due_date,status,subtotal,tax_amount,total_amount,paid_amount,created_by,created_at,updated_at FROM invoices WHERE id=$1`, id).Scan(
			&invoice.ID, &invoice.TenantID, &invoice.InvoiceNumber, &invoice.InvoiceType, &invoice.CustomerID,
			&invoice.Date, &invoice.DueDate, &invoice.Status, &invoice.Subtotal, &invoice.TaxAmount,
			&invoice.TotalAmount, &invoice.PaidAmount, &invoice.CreatedBy, &invoice.CreatedAt, &invoice.UpdatedAt)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id,tenant_id,invoice_id,item_description,quantity,unit_price,discount_amount,line_total,tax_rate,tax_amount,tax_inclusive,sort_order,created_at FROM invoice_line_items WHERE invoice_id=$1 ORDER BY sort_order`, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var line models.InvoiceLineItem
			if err := rows.Scan(&line.ID, &line.TenantID, &line.InvoiceID, &line.ItemDescription, &line.Quantity, &line.UnitPrice, &line.DiscountAmount, &line.LineTotal, &line.TaxRate, &line.TaxAmount, &line.TaxInclusive, &line.SortOrder, &line.CreatedAt); err != nil {
				return err
			}
			invoice.Lines = append(invoice.Lines, line)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		payments, err := tx.Query(ctx, `SELECT p.id,p.tenant_id,p.invoice_id,p.journal_entry_id,p.payment_date,p.amount,p.payment_method,p.reference,p.created_by,p.created_at,
			COALESCE((SELECT SUM(r.amount) FROM invoice_payment_reversals r WHERE r.tenant_id=p.tenant_id AND r.invoice_payment_id=p.id),0)
			FROM invoice_payments p WHERE p.invoice_id=$1 ORDER BY p.payment_date,p.created_at`, id)
		if err != nil {
			return err
		}
		defer payments.Close()
		for payments.Next() {
			var payment models.InvoicePayment
			if err := payments.Scan(&payment.ID, &payment.TenantID, &payment.InvoiceID, &payment.JournalEntryID, &payment.PaymentDate, &payment.Amount, &payment.PaymentMethod, &payment.Reference, &payment.CreatedBy, &payment.CreatedAt, &payment.ReversedAmount); err != nil {
				return err
			}
			invoice.Payments = append(invoice.Payments, payment)
		}
		return payments.Err()
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &invoice, nil
}

// settleReceiptJournalTx applies or releases a linked payment reservation on the
// only approved journal transition path. Ordinary journals have no linked request.
func settleReceiptJournalTx(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID, to models.JournalState) error {
	if err := settleChequeJournalTx(ctx, tx, tenantID, id, to); err != nil {
		return err
	}
	if err := billPaymentSettlementTx(ctx, tx, tenantID, id, to); err != nil {
		return err
	}
	if to == models.JournalStateCancelled {
		_, err := tx.Exec(ctx, `UPDATE invoice_payment_requests SET status='cancelled' WHERE tenant_id=$1 AND journal_entry_id=$2 AND status='pending'`, tenantID, id)
		return err
	}
	if to != models.JournalStatePosted {
		return nil
	}
	var payment models.InvoicePaymentRequest
	err := tx.QueryRow(ctx, `SELECT id,invoice_id,payment_date,amount,payment_method,reference,created_by FROM invoice_payment_requests WHERE tenant_id=$1 AND journal_entry_id=$2 AND status='pending' FOR UPDATE`, tenantID, id).
		Scan(&payment.ID, &payment.InvoiceID, &payment.PaymentDate, &payment.Amount, &payment.PaymentMethod, &payment.Reference, &payment.CreatedBy)
	if errors.Is(err, pgx.ErrNoRows) {
		return settleReceiptReversalTx(ctx, tx, tenantID, id)
	}
	if err != nil {
		return err
	}
	if payment.PaymentMethod == "cheque" {
		var linked bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM cheques WHERE tenant_id=$1 AND payment_request_id=$2)`, tenantID, payment.ID).Scan(&linked); err != nil {
			return err
		}
		if !linked {
			return chequeError("cancel this legacy pending cheque receipt and receive it through the cheque register")
		}
	}
	var journalDate string
	if err := tx.QueryRow(ctx, `SELECT to_char(entry_date,'YYYY-MM-DD') FROM journal_entries WHERE tenant_id=$1 AND id=$2`, tenantID, id).Scan(&journalDate); err != nil {
		return err
	}
	if journalDate != payment.PaymentDate.Format("2006-01-02") || journalDate > models.ColomboBusinessDate(time.Now()) {
		return chequeError("receipt journal date must match the reserved payment date and cannot be future dated")
	}
	var dr, cr decimal.Decimal
	if err := tx.QueryRow(ctx, `SELECT COALESCE(SUM(amount) FILTER(WHERE debit_credit='debit'),0),COALESCE(SUM(amount) FILTER(WHERE debit_credit='credit'),0) FROM journal_line_items WHERE tenant_id=$1 AND journal_entry_id=$2`, tenantID, id).Scan(&dr, &cr); err != nil {
		return err
	}
	if !dr.Equal(payment.Amount) || !cr.Equal(payment.Amount) {
		return chequeError("receipt journal amount must match its reserved invoice payment")
	}
	hasCashLeg, err := requestHasCashTenderTx(ctx, tx, tenantID, payment.ID)
	if err != nil {
		return err
	}
	if err := checkReceiptDateTx(ctx, tx, tenantID, payment.PaymentDate.Format("2006-01-02"), hasCashLeg); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE invoices SET paid_amount=paid_amount+$3,status=CASE WHEN paid_amount+$3=total_amount THEN 'paid' ELSE 'partial' END,updated_at=NOW() WHERE tenant_id=$1 AND id=$2 AND status IN ('sent','partial','overdue') AND paid_amount+$3<=total_amount`, tenantID, payment.InvoiceID, payment.Amount)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrPaymentExceedsBalance
	}
	if _, err := tx.Exec(ctx, `INSERT INTO invoice_payments(tenant_id,invoice_id,journal_entry_id,payment_date,amount,payment_method,reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, tenantID, payment.InvoiceID, id, payment.PaymentDate, payment.Amount, payment.PaymentMethod, payment.Reference, payment.CreatedBy); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE invoice_payment_requests SET status='applied' WHERE tenant_id=$1 AND id=$2 AND status='pending'`, tenantID, payment.ID)
	return err
}

// settleReceiptReversalTx runs within the posting transaction, preserving the
// receipt subsidiary ledger alongside the reversing general ledger entry.
func settleReceiptReversalTx(ctx context.Context, tx pgx.Tx, tenantID, id uuid.UUID) error {
	var paymentID, invoiceID, actorID uuid.UUID
	var amount, paid, reversed decimal.Decimal
	var date time.Time
	var reason string
	err := tx.QueryRow(ctx, `SELECT p.id,p.invoice_id,p.amount,i.paid_amount,j.created_by,j.entry_date,j.description,
 COALESCE((SELECT SUM(r.amount) FROM invoice_payment_reversals r WHERE r.tenant_id=p.tenant_id AND r.invoice_payment_id=p.id),0)
 FROM journal_entries j JOIN invoice_payments p ON p.tenant_id=j.tenant_id AND p.journal_entry_id=j.reversal_of
 JOIN invoices i ON i.tenant_id=p.tenant_id AND i.id=p.invoice_id
 WHERE j.tenant_id=$1 AND j.id=$2 AND j.state='posted' FOR UPDATE OF i`, tenantID, id).Scan(&paymentID, &invoiceID, &amount, &paid, &actorID, &date, &reason, &reversed)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM invoice_payment_reversals WHERE tenant_id=$1 AND journal_entry_id=$2)`, tenantID, id).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	var exact bool
	if err := tx.QueryRow(ctx, `WITH original AS(SELECT l.account_id,SUM(CASE WHEN l.debit_credit='debit' THEN l.amount ELSE -l.amount END) net FROM journal_entries j JOIN journal_line_items l ON l.tenant_id=j.tenant_id AND l.journal_entry_id=j.reversal_of WHERE j.tenant_id=$1 AND j.id=$2 GROUP BY l.account_id),combined AS(SELECT account_id,net FROM original UNION ALL SELECT account_id,SUM(CASE WHEN debit_credit='debit' THEN amount ELSE -amount END) FROM journal_line_items WHERE tenant_id=$1 AND journal_entry_id=$2 GROUP BY account_id) SELECT NOT EXISTS(SELECT 1 FROM combined GROUP BY account_id HAVING SUM(net)<>0) AND (SELECT COALESCE(SUM(amount) FILTER(WHERE debit_credit='debit'),0)=$3 AND COALESCE(SUM(amount) FILTER(WHERE debit_credit='credit'),0)=$3 FROM journal_line_items WHERE tenant_id=$1 AND journal_entry_id=$2)`, tenantID, id, amount).Scan(&exact); err != nil {
		return err
	}
	if !exact {
		return chequeError("payment reversal must exactly reverse its original receipt")
	}
	if amount.GreaterThan(paid) || reversed.IsPositive() {
		return errors.New("receipt reversal exceeds unreversed settlement")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO invoice_payment_reversals(tenant_id,invoice_payment_id,journal_entry_id,reversal_date,amount,reason,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)`, tenantID, paymentID, id, date, amount, reason, actorID); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE invoices SET paid_amount=paid_amount-$3,status=CASE WHEN paid_amount=$3 THEN 'sent' ELSE 'partial' END,updated_at=NOW() WHERE tenant_id=$1 AND id=$2`, tenantID, invoiceID, amount)
	return err
}
