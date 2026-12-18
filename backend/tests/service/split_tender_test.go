package service_test

import (
	"errors"
	"testing"

	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

func TestNormalizeTendersSingleFromTopLevel(t *testing.T) {
	got, err := service.NormalizeTenders(decimal.RequireFromString("50.00"), "cash", nil)
	if err != nil || len(got) != 1 || got[0].Method != "cash" || !got[0].Amount.Equal(decimal.RequireFromString("50")) {
		t.Fatalf("got %+v err %v", got, err)
	}
}

func TestNormalizeTendersRejectsSumMismatch(t *testing.T) {
	_, err := service.NormalizeTenders(decimal.RequireFromString("100.00"), "cash", []models.InvoicePaymentTender{
		{Method: "cash", Amount: decimal.RequireFromString("60.00")},
		{Method: "card", Amount: decimal.RequireFromString("30.00")},
	})
	if !errors.Is(err, service.ErrInvalidInput) {
		t.Fatalf("want ErrInvalidInput, got %v", err)
	}
}

func TestNormalizeTendersRejectsChequeAndTooMany(t *testing.T) {
	if _, err := service.NormalizeTenders(decimal.RequireFromString("10.00"), "cheque", nil); !errors.Is(err, service.ErrChequeRegisterRequired) {
		t.Fatalf("want ErrChequeRegisterRequired, got %v", err)
	}
	many := make([]models.InvoicePaymentTender, 6)
	for i := range many {
		many[i] = models.InvoicePaymentTender{Method: "cash", Amount: decimal.RequireFromString("1.00")}
	}
	if _, err := service.NormalizeTenders(decimal.RequireFromString("6.00"), "cash", many); !errors.Is(err, service.ErrInvalidInput) {
		t.Fatalf("want ErrInvalidInput for >5 tenders, got %v", err)
	}
}

func TestNormalizeTendersCashAndCardAccepted(t *testing.T) {
	got, err := service.NormalizeTenders(decimal.RequireFromString("100.00"), "", []models.InvoicePaymentTender{
		{Method: "cash", Amount: decimal.RequireFromString("60.00")},
		{Method: "card", Amount: decimal.RequireFromString("40.00")},
	})
	if err != nil || len(got) != 2 {
		t.Fatalf("got %+v err %v", got, err)
	}
}
