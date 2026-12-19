package models_test

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"testing"
)

func TestChequeRoutingCodes(t *testing.T) {
	for _, tc := range []struct {
		bank, branch string
		valid        bool
	}{
		{"", "", true}, {"7010", "001", true}, {"0001", "", true},
		{"701", "001", false}, {"70100", "001", false}, {"7010", "01", false},
		{"7A10", "001", false}, {"7010", "0 1", false},
	} {
		if got := models.ValidChequeRoutingCodes(tc.bank, tc.branch); got != tc.valid {
			t.Errorf("%q/%q: got %v", tc.bank, tc.branch, got)
		}
	}
}
