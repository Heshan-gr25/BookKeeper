package models

import (
	"testing"
	"time"
)

func TestApprovalStateMachine(t *testing.T) {
	cases := []struct {
		from string
		to   string
		want bool
	}{
		{ApprovalStateDraft, ApprovalStatePendingApproval, true},
		{ApprovalStateDraft, ApprovalStatePosted, false},
		{ApprovalStatePendingApproval, ApprovalStateApproved, true},
		{ApprovalStatePendingApproval, ApprovalStateRejected, true},
		{ApprovalStateRejected, ApprovalStatePendingApproval, true},
		{ApprovalStateRejected, ApprovalStateApproved, false},
		{ApprovalStatePendingApproval, ApprovalStatePosted, false},
		{ApprovalStateApproved, ApprovalStatePosted, true},
		{ApprovalStateApproved, ApprovalStateCancelled, true},
		{ApprovalStatePosted, ApprovalStateCancelled, false},
		{ApprovalStatePosted, ApprovalStateDraft, false},
		{ApprovalStateCancelled, ApprovalStateApproved, false},
	}

	for _, tc := range cases {
		if got := CanTransitionApproval(tc.from, tc.to); got != tc.want {
			t.Errorf("CanTransitionApproval(%q -> %q) = %v, want %v", tc.from, tc.to, got, tc.want)
		}
	}
}

func TestSubscriptionWriteAccess(t *testing.T) {
	now := time.Now().UTC()

	active := &Subscription{Status: SubStatusActive, CurrentPeriodEnd: now.Add(24 * time.Hour)}
	if !active.IsWriteAllowed(now) {
		t.Fatal("expected active future subscription to allow writes")
	}

	expiredByDate := &Subscription{Status: SubStatusActive, CurrentPeriodEnd: now.Add(-1 * time.Hour)}
	if expiredByDate.IsWriteAllowed(now) {
		t.Fatal("expected past-period subscription to be read-only")
	}

	suspended := &Subscription{Status: SubStatusSuspended, CurrentPeriodEnd: now.Add(24 * time.Hour)}
	if suspended.IsWriteAllowed(now) {
		t.Fatal("expected suspended subscription to be read-only")
	}
}
