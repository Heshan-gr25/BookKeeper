package repository

import (
	"context"
	"errors"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

type InvoiceRepository struct{ db *database.DB }

func NewInvoiceRepository(db *database.DB) *InvoiceRepository { return &InvoiceRepository{db: db} }

// CreateDraft persists an invoice and its lines in one transaction; totals are derived from supplied line values.
func (r *InvoiceRepository) CreateDraft(ctx context.Context, invoice *models.Invoice) error {
	if err := invoice.ValidateDraft(); err != nil {
		return err
	}
	if invoice.ID == uuid.Nil {
		invoice.ID = uuid.New()
	}
	return r.db.WithTenantTx(ctx, invoice.TenantID, func(tx pgx.Tx) error {
		var customerActive bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM customer_branches cb JOIN customers c ON c.id=cb.customer_id AND c.firm_tenant_id=cb.firm_tenant_id WHERE cb.tenant_id=$1 AND cb.customer_id=$2 AND cb.is_active AND c.archived_at IS NULL)`, invoice.TenantID, invoice.CustomerID).Scan(&customerActive); err != nil {
			return err
		}
		if !customerActive {
			return errors.New("customer is inactive or not available to this branch")
		}
		invoice.Status = models.InvoiceStatusDraft
		err := tx.QueryRow(ctx, `INSERT INTO invoices(id,tenant_id,invoice_number,customer_id,invoice_date,due_date,status,subtotal,tax_amount,total_amount,paid_amount,created_by)
			VALUES($1,$2,$3,$4,$5,$6,'draft',$7,$8,$9,0,$10) RETURNING created_at,updated_at`, invoice.ID, invoice.TenantID, strings.TrimSpace(invoice.InvoiceNumber), invoice.CustomerID, invoice.Date, invoice.DueDate, invoice.Subtotal, invoice.TaxAmount, invoice.TotalAmount, invoice.CreatedBy).Scan(&invoice.CreatedAt, &invoice.UpdatedAt)
		if err != nil {
			return err
		}
		for index := range invoice.Lines {
			line := &invoice.Lines[index]
			line.ID = uuid.New()
			line.TenantID = invoice.TenantID
			line.InvoiceID = invoice.ID
			line.SortOrder = index
			if err := tx.QueryRow(ctx, `INSERT INTO invoice_line_items(id,tenant_id,invoice_id,item_description,quantity,unit_price,discount_amount,line_total,tax_rate,tax_amount,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING created_at`, line.ID, line.TenantID, line.InvoiceID, strings.TrimSpace(line.ItemDescription), line.Quantity, line.UnitPrice, line.DiscountAmount, line.LineTotal, line.TaxRate, line.TaxAmount, index).Scan(&line.CreatedAt); err != nil {
				return err
			}
		}
		return nil
	})
}

// MarkSent permits payment collection only after an invoice has been issued.
func (r *InvoiceRepository) MarkSent(ctx context.Context, tenantID, id uuid.UUID) error {
	return r.setStatus(ctx, tenantID, id, models.InvoiceStatusDraft, models.InvoiceStatusSent)
}
func (r *InvoiceRepository) setStatus(ctx context.Context, tenantID, id uuid.UUID, from, to models.InvoiceStatus) error {
	return r.db.WithTenantTx(ctx, tenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE invoices SET status=$3,updated_at=NOW() WHERE id=$1 AND tenant_id=$2 AND status=$4`, id, tenantID, to, from)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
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
		err := tx.QueryRow(ctx, `SELECT id,tenant_id,invoice_number,customer_id,invoice_date,due_date,status,subtotal,tax_amount,total_amount,paid_amount,created_by,created_at,updated_at FROM invoices WHERE id=$1`, id).Scan(&invoice.ID, &invoice.TenantID, &invoice.InvoiceNumber, &invoice.CustomerID, &invoice.Date, &invoice.DueDate, &invoice.Status, &invoice.Subtotal, &invoice.TaxAmount, &invoice.TotalAmount, &invoice.PaidAmount, &invoice.CreatedBy, &invoice.CreatedAt, &invoice.UpdatedAt)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id,tenant_id,invoice_id,item_description,quantity,unit_price,discount_amount,line_total,tax_rate,tax_amount,sort_order,created_at FROM invoice_line_items WHERE invoice_id=$1 ORDER BY sort_order`, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var line models.InvoiceLineItem
			if err := rows.Scan(&line.ID, &line.TenantID, &line.InvoiceID, &line.ItemDescription, &line.Quantity, &line.UnitPrice, &line.DiscountAmount, &line.LineTotal, &line.TaxRate, &line.TaxAmount, &line.SortOrder, &line.CreatedAt); err != nil {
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
