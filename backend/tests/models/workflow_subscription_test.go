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

func TestSubscriptionPlanFeatureEntitlements(t *testing.T) {
	tests := []struct {
		name    string
		plan    *models.SubscriptionPlan
		feature string
		want    bool
	}{
		{
			name: "starter plan denies approval workflow",
			plan: &models.SubscriptionPlan{
				ID:       models.PlanStarter,
				IsActive: true,
				Features: map[string]bool{"approval_workflow": false},
			},
			feature: "approval_workflow",
			want:    false,
		},
		{
			name: "standard plan denies approval workflow",
			plan: &models.SubscriptionPlan{
				ID:       models.PlanStandard,
				IsActive: true,
				Features: map[string]bool{"approval_workflow": false},
			},
			feature: "approval_workflow",
			want:    false,
		},
		{
			name: "professional plan allows approval workflow",
			plan: &models.SubscriptionPlan{
				ID:       models.PlanProfessional,
				IsActive: true,
				Features: map[string]bool{"approval_workflow": true},
			},
			feature: "approval_workflow",
			want:    true,
		},
		{
			name: "business plan allows approval workflow",
			plan: &models.SubscriptionPlan{
				ID:       models.PlanBusiness,
				IsActive: true,
				Features: map[string]bool{"approval_workflow": true},
			},
			feature: "approval_workflow",
			want:    true,
		},
		{
			name: "enterprise plan allows approval workflow",
			plan: &models.SubscriptionPlan{
				ID:       models.PlanEnterprise,
				IsActive: true,
				Features: map[string]bool{"approval_workflow": true},
			},
			feature: "approval_workflow",
			want:    true,
		},
		{
			name: "inactive plan denies enabled feature",
			plan: &models.SubscriptionPlan{
				ID:       models.PlanProfessional,
				IsActive: false,
				Features: map[string]bool{"approval_workflow": true},
			},
			feature: "approval_workflow",
			want:    false,
		},
		{
			name:    "missing plan denies feature",
			feature: "approval_workflow",
			want:    false,
		},
		{
			name: "unknown feature is denied",
			plan: &models.SubscriptionPlan{
				ID:       models.PlanEnterprise,
				IsActive: true,
				Features: map[string]bool{"approval_workflow": true},
			},
			feature: "bank_feeds",
			want:    false,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.plan.HasFeature(tc.feature); got != tc.want {
				t.Errorf("HasFeature(%q) = %v, want %v", tc.feature, got, tc.want)
			}
		})
	}
}
