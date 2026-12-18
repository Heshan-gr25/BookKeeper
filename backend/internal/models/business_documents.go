package models

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

var (
	ErrInvalidCustomer    = errors.New("invalid customer")
	ErrInvalidInvoice     = errors.New("invalid invoice")
	ErrInvalidTransaction = errors.New("invalid transaction")
)

// Customer is shared within a firm. CustomerBranch carries branch-local terms and state.
type Customer struct {
	ID           uuid.UUID       `json:"id"`
	FirmTenantID uuid.UUID       `json:"firm_tenant_id"`
	Code         string          `json:"code"`
	Name         string          `json:"name"`
	LegalName    string          `json:"legal_name,omitempty"`
	Email        string          `json:"email,omitempty"`
	Phone        string          `json:"phone,omitempty"`
	Address      map[string]any  `json:"address"`
	CreatedBy    uuid.UUID       `json:"created_by"`
	CreatedAt    time.Time       `json:"created_at"`
	UpdatedAt    time.Time       `json:"updated_at"`
	ArchivedAt   *time.Time      `json:"archived_at,omitempty"`
	Branch       *CustomerBranch `json:"branch,omitempty"`
}

type CustomerBranch struct {
	ID                  uuid.UUID        `json:"id"`
	TenantID            uuid.UUID        `json:"tenant_id"`
	FirmTenantID        uuid.UUID        `json:"firm_tenant_id"`
	CustomerID          uuid.UUID        `json:"customer_id"`
	BranchCode          string           `json:"branch_code"`
	IsActive            bool             `json:"is_active"`
	CreditLimit         *decimal.Decimal `json:"credit_limit"`
	PaymentTermsDays    int              `json:"payment_terms_days"`
	ReceivableAccountID *uuid.UUID       `json:"receivable_account_id,omitempty"`
	CreatedAt           time.Time        `json:"created_at"`
	UpdatedAt           time.Time        `json:"updated_at"`
}

func (c *Customer) Validate() error {
	if c == nil || c.FirmTenantID == uuid.Nil || c.CreatedBy == uuid.Nil ||
		strings.TrimSpace(c.Code) == "" || strings.TrimSpace(c.Name) == "" || len(strings.TrimSpace(c.Name)) > 200 {
		return ErrInvalidCustomer
	}
	if c.Address == nil {
		c.Address = map[string]any{}
	}
	return nil
}

func (b *CustomerBranch) Validate() error {
	if b == nil || b.TenantID == uuid.Nil || b.FirmTenantID == uuid.Nil ||
		strings.TrimSpace(b.BranchCode) == "" || b.PaymentTermsDays < 0 || (b.CreditLimit != nil && (b.CreditLimit.IsNegative() ||
		!b.CreditLimit.Round(2).Equal(*b.CreditLimit))) {
		return ErrInvalidCustomer
	}
	return nil
}

type InvoiceStatus string

const (
	InvoiceStatusDraft     InvoiceStatus = "draft"
	InvoiceStatusSent      InvoiceStatus = "sent"
	InvoiceStatusPartial   InvoiceStatus = "partial"
	InvoiceStatusPaid      InvoiceStatus = "paid"
	InvoiceStatusCancelled InvoiceStatus = "cancelled"
)

func (s InvoiceStatus) Valid() bool {
	switch s {
	case InvoiceStatusDraft, InvoiceStatusSent, InvoiceStatusPartial, InvoiceStatusPaid, InvoiceStatusCancelled:
		return true
	default:
		return false
	}
}

type InvoiceType string

const (
	InvoiceTypeCredit InvoiceType = "credit"
	InvoiceTypeCash   InvoiceType = "cash"
)

func (t InvoiceType) Valid() bool {
	return t == InvoiceTypeCredit || t == InvoiceTypeCash
}

// InvoiceCreditLimitError reports the values needed to explain a rejected credit invoice.
type InvoiceCreditLimitError struct {
	CreditLimit        decimal.Decimal
	CurrentOutstanding decimal.Decimal
	ProposedTotal      decimal.Decimal
	AvailableCredit    decimal.Decimal
}

func (e *InvoiceCreditLimitError) Error() string {
	return "customer has exceeded credit limit"
}

type InvoiceLineItem struct {
	ID              uuid.UUID       `json:"id"`
	TenantID        uuid.UUID       `json:"tenant_id,omitempty"`
	InvoiceID       uuid.UUID       `json:"invoice_id,omitempty"`
	ItemDescription string          `json:"item_description"`
	Quantity        decimal.Decimal `json:"quantity"`
	UnitPrice       decimal.Decimal `json:"unit_price"`
	DiscountAmount  decimal.Decimal `json:"discount_amount"`
	LineTotal       decimal.Decimal `json:"line_total"`
	TaxRate         decimal.Decimal `json:"tax_rate"`
	TaxAmount       decimal.Decimal `json:"tax_amount"`
	TaxInclusive    bool            `json:"tax_inclusive"`
	SortOrder       int             `json:"sort_order"`
	CreatedAt       time.Time       `json:"created_at,omitempty"`
}

type InvoicePayment struct {
	ID             uuid.UUID                `json:"id"`
	TenantID       uuid.UUID                `json:"tenant_id"`
	InvoiceID      uuid.UUID                `json:"invoice_id"`
	JournalEntryID uuid.UUID                `json:"journal_entry_id"`
	PaymentDate    time.Time                `json:"payment_date"`
	Amount         decimal.Decimal          `json:"amount"`
	ReversedAmount decimal.Decimal          `json:"reversed_amount"`
	PaymentMethod  string                   `json:"payment_method"`
	Reference      string                   `json:"reference,omitempty"`
	CreatedBy      uuid.UUID                `json:"created_by"`
	CreatedAt      time.Time                `json:"created_at"`
	Reversals      []InvoicePaymentReversal `json:"reversals,omitempty"`
}

// InvoicePaymentRequest reserves an invoice balance while its receipt journal
// follows the accounting approval and posting workflow.
type InvoicePaymentRequest struct {
	ID             uuid.UUID              `json:"id"`
	TenantID       uuid.UUID              `json:"tenant_id"`
	InvoiceID      uuid.UUID              `json:"invoice_id"`
	JournalEntryID uuid.UUID              `json:"journal_entry_id"`
	PaymentDate    time.Time              `json:"payment_date"`
	Amount         decimal.Decimal        `json:"amount"`
	PaymentMethod  string                 `json:"payment_method"`
	Reference      string                 `json:"reference,omitempty"`
	Notes          string                 `json:"notes,omitempty"`
	CreatedBy      uuid.UUID              `json:"created_by"`
	JournalState   JournalState           `json:"journal_state"`
	CreatedAt      time.Time              `json:"created_at"`
	Tenders        []InvoicePaymentTender `json:"tenders,omitempty"`
}

// InvoicePaymentTender is one method+amount leg of a (possibly split) collection.
type InvoicePaymentTender struct {
	Method    string          `json:"payment_method"`
	Amount    decimal.Decimal `json:"amount"`
	Reference string          `json:"reference,omitempty"`
}

type InvoicePaymentReversal struct {
	ID               uuid.UUID       `json:"id"`
	TenantID         uuid.UUID       `json:"tenant_id"`
	InvoicePaymentID uuid.UUID       `json:"invoice_payment_id"`
	JournalEntryID   uuid.UUID       `json:"journal_entry_id"`
	ReversalDate     time.Time       `json:"reversal_date"`
	Amount           decimal.Decimal `json:"amount"`
	Reason           string          `json:"reason"`
	CreatedBy        uuid.UUID       `json:"created_by"`
	CreatedAt        time.Time       `json:"created_at"`
}

type Invoice struct {
	ID            uuid.UUID         `json:"id"`
	TenantID      uuid.UUID         `json:"tenant_id"`
	InvoiceNumber string            `json:"invoice_number"`
	InvoiceType   InvoiceType       `json:"invoice_type"`
	CustomerID    uuid.UUID         `json:"customer_id"`
	Date          time.Time         `json:"date"`
	DueDate       time.Time         `json:"due_date"`
	Status        InvoiceStatus     `json:"status"`
	Subtotal      decimal.Decimal   `json:"subtotal"`
	TaxAmount     decimal.Decimal   `json:"tax_amount"`
	TotalAmount   decimal.Decimal   `json:"total_amount"`
	PaidAmount    decimal.Decimal   `json:"paid_amount"`
	CreatedBy     uuid.UUID         `json:"created_by"`
	CreatedAt     time.Time         `json:"created_at"`
	UpdatedAt     time.Time         `json:"updated_at"`
	Lines         []InvoiceLineItem `json:"line_items"`
	Payments      []InvoicePayment  `json:"payments,omitempty"`
}

func (i *Invoice) CalculateTotals() (subtotal, tax, total decimal.Decimal) {
	for _, line := range i.Lines {
		subtotal = subtotal.Add(line.LineTotal)
		tax = tax.Add(line.TaxAmount)
	}
	return subtotal, tax, subtotal.Add(tax)
}

func (i *Invoice) ValidateDraft() error {
	if i == nil || i.TenantID == uuid.Nil || i.CustomerID == uuid.Nil || i.CreatedBy == uuid.Nil ||
		len(strings.TrimSpace(i.InvoiceNumber)) > 50 || i.Date.IsZero() || i.DueDate.Before(i.Date) {
		return ErrInvalidInvoice
	}
	if i.InvoiceType == "" {
		i.InvoiceType = InvoiceTypeCredit
	}
	if !i.InvoiceType.Valid() {
		return ErrInvalidInvoice
	}
	if i.Status == "" {
		i.Status = InvoiceStatusDraft
	}
	if i.Status != InvoiceStatusDraft || len(i.Lines) == 0 || i.PaidAmount.IsPositive() {
		return ErrInvalidInvoice
	}
	for _, line := range i.Lines {
		gross := line.Quantity.Mul(line.UnitPrice).Round(2)
		net := gross.Sub(line.DiscountAmount)
		if strings.TrimSpace(line.ItemDescription) == "" || len(strings.TrimSpace(line.ItemDescription)) > 500 ||
			!line.Quantity.IsPositive() || !line.Quantity.Round(3).Equal(line.Quantity) || line.UnitPrice.IsNegative() ||
			!line.UnitPrice.Round(2).Equal(line.UnitPrice) || line.DiscountAmount.IsNegative() ||
			!line.DiscountAmount.Round(2).Equal(line.DiscountAmount) || line.DiscountAmount.GreaterThan(gross) ||
			line.LineTotal.IsNegative() || !line.LineTotal.Round(2).Equal(line.LineTotal) ||
			!line.TaxRate.Round(2).Equal(line.TaxRate) || line.TaxRate.IsNegative() ||
			line.TaxRate.GreaterThan(decimal.NewFromInt(100)) || line.TaxAmount.IsNegative() ||
			!line.TaxAmount.Round(2).Equal(line.TaxAmount) {
			return ErrInvalidInvoice
		}
		expectedTax := net.Mul(line.TaxRate).Div(decimal.NewFromInt(100)).Round(2)
		if line.TaxInclusive {
			expectedTax = net.Mul(line.TaxRate).Div(decimal.NewFromInt(100).Add(line.TaxRate)).Round(2)
		}
		validTax := line.TaxAmount.Equal(expectedTax)
		if line.TaxInclusive {
			validTax = validTax && line.LineTotal.Add(line.TaxAmount).Equal(net)
		} else {
			validTax = validTax && line.LineTotal.Equal(net)
		}
		if !validTax {
			return ErrInvalidInvoice
		}
	}
	i.Subtotal, i.TaxAmount, i.TotalAmount = i.CalculateTotals()
	if i.PaidAmount.IsNegative() {
		return ErrInvalidInvoice
	}
	return nil
}

// Transaction describes a tenant-scoped transaction batch linked to a journal.
// Debit/credit amounts remain canonical in the journal lines.
type Transaction struct {
	ID             uuid.UUID `json:"id"`
	TenantID       uuid.UUID `json:"tenant_id"`
	JournalEntryID uuid.UUID `json:"journal_entry_id"`
	Date           time.Time `json:"date"`
	BatchNumber    string    `json:"batch_number"`
	Reference      string    `json:"reference,omitempty"`
	Description    string    `json:"description"`
	CreatedAt      time.Time `json:"created_at"`
}

func (t *Transaction) Validate() error {
	if t == nil || t.TenantID == uuid.Nil || t.JournalEntryID == uuid.Nil || t.Date.IsZero() || strings.TrimSpace(t.BatchNumber) == "" {
		return fmt.Errorf("%w: tenant, journal, date, and batch number are required", ErrInvalidTransaction)
	}
	return nil
}
