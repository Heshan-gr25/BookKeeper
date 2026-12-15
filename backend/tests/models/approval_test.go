package models_test

import (
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

func TestApprovalWorkflowAcceptsOnlyJournalEntries(t *testing.T) {
	tests := []struct {
		entityType string
		want       bool
	}{
		{entityType: "journal_entry", want: true},
		{entityType: "invoice", want: false},
		{entityType: "petty_cash", want: false},
		{entityType: "adjustment", want: false},
	}

	for _, test := range tests {
		t.Run(test.entityType, func(t *testing.T) {
			if got := models.IsValidApprovalEntity(test.entityType); got != test.want {
				t.Fatalf("IsValidApprovalEntity(%q) = %t, want %t", test.entityType, got, test.want)
			}
		})
	}
}

func TestRejectedJournalCanReturnToDraft(t *testing.T) {
	if !models.CanTransitionJournal(models.JournalStatePendingApproval, models.JournalStateDraft) {
		t.Fatal("a rejected pending journal must return to draft for corrections")
	}
}
