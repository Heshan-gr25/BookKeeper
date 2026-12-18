package models

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type AccountType string

const (
	AccountTypeAsset     AccountType = "asset"
	AccountTypeLiability AccountType = "liability"
	AccountTypeEquity    AccountType = "equity"
	AccountTypeIncome    AccountType = "income"
	AccountTypeExpense   AccountType = "expense"
	AccountTypeCOGS      AccountType = "cogs"
)

func (t AccountType) Valid() bool {
	switch t {
	case AccountTypeAsset, AccountTypeLiability, AccountTypeEquity, AccountTypeIncome, AccountTypeExpense, AccountTypeCOGS:
		return true
	default:
		return false
	}
}

type ChartOfAccount struct {
	ID        uuid.UUID   `json:"id"`
	TenantID  uuid.UUID   `json:"tenant_id"`
	ParentID  *uuid.UUID  `json:"parent_id,omitempty"`
	Code      string      `json:"code"`
	Name      string      `json:"name"`
	Type      AccountType `json:"type"`
	IsActive  bool        `json:"is_active"`
	CreatedAt time.Time   `json:"created_at"`
	UpdatedAt time.Time   `json:"updated_at"`
}

// Account is a tenant-owned posting account mapped to a chart definition. Balance is
// derived from its opening balance and posted journal lines; it is never stored/cached here.
type Account struct {
	ID             uuid.UUID       `json:"id"`
	TenantID       uuid.UUID       `json:"tenant_id"`
	ChartAccountID uuid.UUID       `json:"chart_account_id"`
	AccountCode    string          `json:"account_code"`
	Name           string          `json:"name"`
	Type           AccountType     `json:"type"`
	OpeningBalance decimal.Decimal `json:"opening_balance"`
	IsActive       bool            `json:"is_active"`
	CreatedAt      time.Time       `json:"created_at"`
	UpdatedAt      time.Time       `json:"updated_at"`
}

type BookType string

const (
	BookCash      BookType = "cash"
	BookSales     BookType = "sales"
	BookPettyCash BookType = "petty_cash"
	BookBank      BookType = "bank"
)

func (t BookType) Valid() bool {
	switch t {
	case BookCash, BookSales, BookPettyCash, BookBank:
		return true
	default:
		return false
	}
}

type AccountingBook struct {
	ID        uuid.UUID `json:"id"`
	TenantID  uuid.UUID `json:"tenant_id"`
	Type      BookType  `json:"book_type"`
	Name      string    `json:"name"`
	IsActive  bool      `json:"is_active"`
	CreatedAt time.Time `json:"created_at"`
}

type JournalState string

const (
	JournalStateDraft           JournalState = "draft"
	JournalStatePendingApproval JournalState = "pending_approval"
	JournalStateApproved        JournalState = "approved"
	JournalStatePosted          JournalState = "posted"
	JournalStateCancelled       JournalState = "cancelled"
)

type DebitCredit string

const (
	DebitCreditDebit  DebitCredit = "debit"
	DebitCreditCredit DebitCredit = "credit"
)

type JournalLineItem struct {
	ID             uuid.UUID       `json:"id"`
	TenantID       uuid.UUID       `json:"tenant_id"`
	JournalEntryID uuid.UUID       `json:"journal_entry_id"`
	AccountID      uuid.UUID       `json:"account_id"`
	Amount         decimal.Decimal `json:"amount"`
	DebitCredit    DebitCredit     `json:"debit_credit"`
	Description    string          `json:"description"`
	SortOrder      int             `json:"sort_order"`
	CreatedAt      time.Time       `json:"created_at"`
}

type JournalEntry struct {
	CanPostOnCreate bool              `json:"-"`
	ID              uuid.UUID         `json:"id"`
	TenantID        uuid.UUID         `json:"tenant_id"`
	BookID          uuid.UUID         `json:"book_id"`
	Date            time.Time         `json:"date"`
	Reference       string            `json:"reference,omitempty"`
	Description     string            `json:"description"`
	State           JournalState      `json:"state"`
	TotalDebits     decimal.Decimal   `json:"total_debits"`
	TotalCredits    decimal.Decimal   `json:"total_credits"`
	LineItems       []JournalLineItem `json:"line_items"`
	CreatedBy       uuid.UUID         `json:"created_by"`
	ApprovedBy      *uuid.UUID        `json:"approved_by,omitempty"`
	PostedBy        *uuid.UUID        `json:"posted_by,omitempty"`
	ReversalOf      *uuid.UUID        `json:"reversal_of,omitempty"`
	CreatedAt       time.Time         `json:"created_at"`
	UpdatedAt       time.Time         `json:"updated_at"`
	ApprovedAt      *time.Time        `json:"approved_at,omitempty"`
	PostedAt        *time.Time        `json:"posted_at,omitempty"`
}

var ErrInvalidJournalEntry = errors.New("invalid journal entry")

// CalculateTotals computes exact LKR totals without floating point arithmetic.
func (e *JournalEntry) CalculateTotals() (decimal.Decimal, decimal.Decimal) {
	debits, credits := decimal.Zero, decimal.Zero
	for _, line := range e.LineItems {
		switch line.DebitCredit {
		case DebitCreditDebit:
			debits = debits.Add(line.Amount)
		case DebitCreditCredit:
			credits = credits.Add(line.Amount)
		}
	}
	return debits, credits
}

// ValidateForSubmission enforces the accounting invariants before the entry enters approval.
func (e *JournalEntry) ValidateForSubmission() error {
	if e.TenantID == uuid.Nil || e.BookID == uuid.Nil || e.CreatedBy == uuid.Nil {
		return fmt.Errorf("%w: tenant, book and creator are required", ErrInvalidJournalEntry)
	}
	if e.Date.IsZero() || strings.TrimSpace(e.Description) == "" || len(e.Description) > 500 {
		return fmt.Errorf("%w: date and a description of 1 to 500 characters are required", ErrInvalidJournalEntry)
	}
	if len(e.LineItems) < 2 {
		return fmt.Errorf("%w: at least two lines are required", ErrInvalidJournalEntry)
	}
	for i, line := range e.LineItems {
		if line.AccountID == uuid.Nil || !line.Amount.IsPositive() || !line.Amount.Round(2).Equal(line.Amount) {
			return fmt.Errorf("%w: line %d needs an account and a positive amount with at most two decimal places", ErrInvalidJournalEntry, i+1)
		}
		if line.DebitCredit != DebitCreditDebit && line.DebitCredit != DebitCreditCredit {
			return fmt.Errorf("%w: line %d has an invalid debit/credit direction", ErrInvalidJournalEntry, i+1)
		}
	}
	debits, credits := e.CalculateTotals()
	if !debits.Equal(credits) {
		return fmt.Errorf("%w: debits %s do not equal credits %s", ErrInvalidJournalEntry, debits.StringFixed(2), credits.StringFixed(2))
	}
	return nil
}

func CanTransitionJournal(from, to JournalState) bool {
	switch from {
	case JournalStateDraft:
		return to == JournalStatePendingApproval || to == JournalStateCancelled
	case JournalStatePendingApproval:
		return to == JournalStateDraft || to == JournalStateApproved || to == JournalStateCancelled
	case JournalStateApproved:
		return to == JournalStatePosted || to == JournalStateCancelled
	default:
		return false
	}
}
