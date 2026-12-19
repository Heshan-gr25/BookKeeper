package models_test

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"testing"
)

func TestOptionalCreditLimitValidation(t *testing.T) {
	for input, want := range map[string]string{"": "", "  ": "", "0": "0.00", "123.45": "123.45", "9999999999999.99": "9999999999999.99"} {
		got, err := models.NormalizeOptionalCreditLimit(input)
		if err != nil || got != want {
			t.Errorf("%q => %q, %v", input, got, err)
		}
	}
	for _, input := range []string{"-1", "1.001", "1e2", "10000000000000", "NaN"} {
		if _, err := models.NormalizeOptionalCreditLimit(input); err == nil {
			t.Errorf("accepted %q", input)
		}
	}
}
