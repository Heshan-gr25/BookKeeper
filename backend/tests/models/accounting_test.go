package models_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

func TestJournalEntryDoubleEntryValidation(t *testing.T) {
	balanced := &models.JournalEntry{
		TenantID:    uuid.New(),
		BookID:      uuid.New(),
		CreatedBy:   uuid.New(),
		Date:        time.Now().UTC(),
		Description: "Cash sale",
		LineItems: []models.JournalLineItem{
			{AccountID: uuid.New(), Amount: decimal.RequireFromString("12500.00"), DebitCredit: models.DebitCreditDebit},
			{AccountID: uuid.New(), Amount: decimal.RequireFromString("12500.00"), DebitCredit: models.DebitCreditCredit},
		},
	}
	if err := balanced.ValidateForSubmission(); err != nil {
		t.Fatalf("expected balanced journal entry to pass, got %v", err)
	}

	unbalanced := &models.JournalEntry{
		TenantID:    uuid.New(),
		BookID:      uuid.New(),
		CreatedBy:   uuid.New(),
		Date:        time.Now().UTC(),
		Description: "Unbalanced sale",
		LineItems: []models.JournalLineItem{
			{AccountID: uuid.New(), Amount: decimal.RequireFromString("12500.00"), DebitCredit: models.DebitCreditDebit},
			{AccountID: uuid.New(), Amount: decimal.RequireFromString("10000.00"), DebitCredit: models.DebitCreditCredit},
		},
	}
	if err := unbalanced.ValidateForSubmission(); err == nil {
		t.Fatal("expected unbalanced journal entry to fail validation")
	}
}
