package models_test

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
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
