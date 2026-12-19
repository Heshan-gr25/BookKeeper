package models_test

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/google/uuid"
	"testing"
	"time"
)

func TestDailyCashOpeningValidation(t *testing.T) {
	now := time.Date(2026, 12, 17, 20, 0, 0, 0, time.UTC)
	for _, amount := range []string{"0", "0.01", "9999999999999.99"} {
		in := models.SubmitDailyCashOpeningInput{CountedCash: amount}
		if err := in.Normalize(now); err != nil {
			t.Fatal(err)
		}
		if in.OpenDate != "2026-12-18" {
			t.Fatalf("Colombo date = %s", in.OpenDate)
		}
	}
	for _, amount := range []string{"", "-1", "1.001", "1e2", "10000000000000", "NaN"} {
		in := models.SubmitDailyCashOpeningInput{CountedCash: amount}
		if err := in.Normalize(now); err == nil {
			t.Errorf("accepted %q", amount)
		}
	}
	for _, date := range []string{"2026-02-30", "2026-12-19", "18/12/2026"} {
		in := models.SubmitDailyCashOpeningInput{OpenDate: date, CountedCash: "0"}
		if err := in.Normalize(now); err == nil {
			t.Errorf("accepted date %q", date)
		}
	}
}

func TestOpeningFundingRequiresValidSourceAndDistinctAccounts(t *testing.T) {
	now := time.Now()
	cash, source := uuid.New(), uuid.New()
	for _, kind := range []string{"opening", "transfer", "recorded"} {
		in := models.SubmitDailyCashOpeningInput{Source: kind, CountedCash: "10.01", CashAccountID: cash, SourceAccountID: source}
		if err := in.Normalize(now); err != nil {
			t.Fatalf("%s: %v", kind, err)
		}
	}
	for _, in := range []models.SubmitDailyCashOpeningInput{
		{Source: "income", CountedCash: "10"},
		{Source: "opening", CountedCash: "10"},
		{Source: "transfer", CountedCash: "10", CashAccountID: cash, SourceAccountID: cash},
		{Source: "opening", CountedCash: "0", CashAccountID: cash, SourceAccountID: source},
		{Source: "opening", CountedCash: "10", FundingAmount: "11", CashAccountID: cash, SourceAccountID: source},
		{Source: "opening", CountedCash: "10", FundingAmount: "-1", CashAccountID: cash, SourceAccountID: source},
		{Source: "opening", CountedCash: "10", FundingAmount: "1.001", CashAccountID: cash, SourceAccountID: source},
		{Source: "opening", CountedCash: "10", OpenDate: "2026-01-02", FundingDate: "2026-01-03", CashAccountID: cash, SourceAccountID: source},
	} {
		if err := in.Normalize(now); err == nil {
			t.Fatalf("accepted invalid funding: %+v", in)
		}
	}
}
