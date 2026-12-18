package service

import (
	"strings"

	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

var splitTenderMethods = map[string]bool{"cash": true, "bank_transfer": true, "card": true}

// NormalizeTenders returns the tender legs for a collection: the caller's
// explicit tenders, or one leg built from method+amount when none are given.
func NormalizeTenders(amount decimal.Decimal, method string, tenders []models.InvoicePaymentTender) ([]models.InvoicePaymentTender, error) {
	if !amount.IsPositive() || !amount.Round(2).Equal(amount) {
		return nil, ErrInvalidInput
	}
	if len(tenders) == 0 {
		m := strings.ToLower(strings.TrimSpace(method))
		if m == "" {
			m = "cash"
		}
		if m == "cheque" {
			return nil, ErrChequeRegisterRequired
		}
		if !splitTenderMethods[m] {
			return nil, ErrInvalidInput
		}
		return []models.InvoicePaymentTender{{Method: m, Amount: amount}}, nil
	}
	if len(tenders) > 5 {
		return nil, ErrInvalidInput
	}
	sum := decimal.Zero
	out := make([]models.InvoicePaymentTender, len(tenders))
	for i, tg := range tenders {
		m := strings.ToLower(strings.TrimSpace(tg.Method))
		if m == "cheque" {
			return nil, ErrChequeRegisterRequired
		}
		if !splitTenderMethods[m] {
			return nil, ErrInvalidInput
		}
		if !tg.Amount.IsPositive() || !tg.Amount.Round(2).Equal(tg.Amount) {
			return nil, ErrInvalidInput
		}
		if len(strings.TrimSpace(tg.Reference)) > 100 {
			return nil, ErrInvalidInput
		}
		out[i] = models.InvoicePaymentTender{Method: m, Amount: tg.Amount, Reference: strings.TrimSpace(tg.Reference)}
		sum = sum.Add(tg.Amount)
	}
	if !sum.Equal(amount) {
		return nil, ErrInvalidInput
	}
	return out, nil
}
