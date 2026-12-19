package models

import (
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"
)

type VoucherType string

const (
	VoucherTypeReceipt        VoucherType = "receipt"
	VoucherTypePayment        VoucherType = "payment"
	VoucherTypeTransfer       VoucherType = "transfer"
	VoucherTypeJournalVoucher VoucherType = "journal_voucher"
)

type VoucherLine struct {
	AccountID      uuid.UUID       `json:"account_id"`
	AccountCode    string          `json:"account_code"`
	AccountName    string          `json:"account_name"`
	AccountPurpose string          `json:"account_purpose"`
	Description    string          `json:"description"`
	Debit          decimal.Decimal `json:"debit"`
	Credit         decimal.Decimal `json:"credit"`
}

type VoucherActor struct {
	Email   string    `json:"email"`
	EventAt time.Time `json:"event_at"`
}

type VoucherIdentity struct {
	Name      string `json:"name"`
	LegalName string `json:"legal_name"`
	TaxID     string `json:"tax_id,omitempty"`
	Email     string `json:"email,omitempty"`
	Phone     string `json:"phone,omitempty"`
	Address   string `json:"address,omitempty"`
}

type VoucherSource struct {
	Kind             string    `json:"kind"`
	InvoiceNumber    string    `json:"invoice_number,omitempty"`
	Counterparty     string    `json:"counterparty,omitempty"`
	PaymentMethod    string    `json:"payment_method,omitempty"`
	PaymentReference string    `json:"payment_reference,omitempty"`
	PaymentDate      time.Time `json:"payment_date,omitempty"`
}

type VoucherDocument struct {
	ID           uuid.UUID       `json:"id"`
	TenantID     uuid.UUID       `json:"tenant_id"`
	Reference    string          `json:"reference"`
	Description  string          `json:"description"`
	State        JournalState    `json:"state"`
	BookType     BookType        `json:"book_type"`
	EntryDate    time.Time       `json:"entry_date"`
	VoucherType  VoucherType     `json:"voucher_type"`
	Company      VoucherIdentity `json:"company"`
	Branch       VoucherIdentity `json:"branch"`
	Lines        []VoucherLine   `json:"lines"`
	TotalDebits  decimal.Decimal `json:"total_debits"`
	TotalCredits decimal.Decimal `json:"total_credits"`
	Creator      *VoucherActor   `json:"creator,omitempty"`
	Approver     *VoucherActor   `json:"approver,omitempty"`
	Poster       *VoucherActor   `json:"poster,omitempty"`
	Source       *VoucherSource  `json:"source,omitempty"`
	LogoKey      string          `json:"-"`
}

func ClassifyVoucher(lines []VoucherLine) VoucherType {
	moneyDebits := make([]VoucherLine, 0, len(lines))
	moneyCredits := make([]VoucherLine, 0, len(lines))
	debitTotal, creditTotal := decimal.Zero, decimal.Zero

	for _, line := range lines {
		if !isMoneyAccountPurpose(line.AccountPurpose) {
			continue
		}
		if line.Debit.IsPositive() {
			moneyDebits = append(moneyDebits, line)
			debitTotal = debitTotal.Add(line.Debit)
		}
		if line.Credit.IsPositive() {
			moneyCredits = append(moneyCredits, line)
			creditTotal = creditTotal.Add(line.Credit)
		}
	}

	switch {
	case debitTotal.IsPositive() && creditTotal.IsZero():
		return VoucherTypeReceipt
	case creditTotal.IsPositive() && debitTotal.IsZero():
		return VoucherTypePayment
	case len(lines) == 2 && len(moneyDebits) == 1 && len(moneyCredits) == 1:
		debitLine, creditLine := moneyDebits[0], moneyCredits[0]
		if debitLine.AccountID != creditLine.AccountID &&
			debitLine.Debit.Equal(creditLine.Credit) &&
			debitLine.Credit.IsZero() &&
			creditLine.Debit.IsZero() {
			return VoucherTypeTransfer
		}
	}
	return VoucherTypeJournalVoucher
}

func isMoneyAccountPurpose(purpose string) bool {
	switch strings.ToLower(strings.TrimSpace(purpose)) {
	case "cash", "bank", "petty_cash":
		return true
	default:
		return false
	}
}
