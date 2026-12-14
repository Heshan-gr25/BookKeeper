package models_test

import (
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

func TestApprovalStateMachine(t *testing.T) {
	cases := []struct {
		from string
		to   string
		want bool
	}{
		{models.ApprovalStateDraft, models.ApprovalStatePendingApproval, true},
		{models.ApprovalStateDraft, models.ApprovalStatePosted, false},
		{models.ApprovalStatePendingApproval, models.ApprovalStateApproved, true},
		{models.ApprovalStatePendingApproval, models.ApprovalStateRejected, true},
		{models.ApprovalStateRejected, models.ApprovalStatePendingApproval, true},
		{models.ApprovalStateRejected, models.ApprovalStateApproved, false},
		{models.ApprovalStatePendingApproval, models.ApprovalStatePosted, false},
		{models.ApprovalStateApproved, models.ApprovalStatePosted, true},
		{models.ApprovalStateApproved, models.ApprovalStateCancelled, true},
		{models.ApprovalStatePosted, models.ApprovalStateCancelled, false},
		{models.ApprovalStatePosted, models.ApprovalStateDraft, false},
		{models.ApprovalStateCancelled, models.ApprovalStateApproved, false},
	}

	for _, tc := range cases {
		if got := models.CanTransitionApproval(tc.from, tc.to); got != tc.want {
			t.Errorf("CanTransitionApproval(%q -> %q) = %v, want %v", tc.from, tc.to, got, tc.want)
		}
	}
}

func TestSubscriptionWriteAccess(t *testing.T) {
	now := time.Now().UTC()

	active := &models.Subscription{Status: models.SubStatusActive, CurrentPeriodEnd: now.Add(24 * time.Hour)}
	if !active.IsWriteAllowed(now) {
		t.Fatal("expected active future subscription to allow writes")
	}

	expiredByDate := &models.Subscription{Status: models.SubStatusActive, CurrentPeriodEnd: now.Add(-1 * time.Hour)}
	if expiredByDate.IsWriteAllowed(now) {
		t.Fatal("expected past-period subscription to be read-only")
	}

	suspended := &models.Subscription{Status: models.SubStatusSuspended, CurrentPeriodEnd: now.Add(24 * time.Hour)}
	if suspended.IsWriteAllowed(now) {
		t.Fatal("expected suspended subscription to be read-only")
	}
}
