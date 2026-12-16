package models_test

import (
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
)

func TestCanCreateChildTenant(t *testing.T) {
	tests := []struct {
		name       string
		actorRole  string
		parentType string
		childType  string
		want       bool
	}{
		{"firm admin creates a business under a firm", models.RoleFirmAdmin, models.TenantTypeFirm, models.TenantTypeBusiness, true},
		{"product owner creates a business under a firm", models.RoleProductOwner, models.TenantTypeFirm, models.TenantTypeBusiness, true},
		{"firm admin creates a branch under a business", models.RoleFirmAdmin, models.TenantTypeBusiness, models.TenantTypeBranch, true},
		{"business owner creates a branch under a business", models.RoleBusinessOwner, models.TenantTypeBusiness, models.TenantTypeBranch, true},
		{"firm cannot directly contain a branch", models.RoleFirmAdmin, models.TenantTypeFirm, models.TenantTypeBranch, false},
		{"branch cannot contain a business", models.RoleFirmAdmin, models.TenantTypeBranch, models.TenantTypeBusiness, false},
		{"branch admin cannot create a child branch", models.RoleBranchAdmin, models.TenantTypeBusiness, models.TenantTypeBranch, false},
		{"accountant cannot create a child branch", models.RoleAccountant, models.TenantTypeBusiness, models.TenantTypeBranch, false},
		{"product owner firm onboarding uses its dedicated route", models.RoleProductOwner, models.TenantTypeOwner, models.TenantTypeFirm, false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := models.CanCreateChildTenant(test.actorRole, test.parentType, test.childType)
			if got != test.want {
				t.Errorf("CanCreateChildTenant(%q, %q, %q) = %v, want %v",
					test.actorRole, test.parentType, test.childType, got, test.want)
			}
		})
	}
}

func TestRolePermissionMatrix(t *testing.T) {
	tests := []struct {
		role    string
		write   bool
		approve bool
		post    bool
	}{
		{models.RoleProductOwner, true, true, true},
		{models.RoleFirmAdmin, true, true, true},
		{models.RoleBranchAdmin, true, true, true},
		{models.RoleAccountant, true, true, false},
	}

	for _, test := range tests {
		t.Run(test.role, func(t *testing.T) {
			if got := models.HasPermission(test.role, models.PermJournalWrite); got != test.write {
				t.Errorf("journal write permission = %v, want %v", got, test.write)
			}
			if got := models.HasPermission(test.role, models.PermJournalApprove); got != test.approve {
				t.Errorf("journal approve permission = %v, want %v", got, test.approve)
			}
			if got := models.HasPermission(test.role, models.PermJournalPost); got != test.post {
				t.Errorf("journal post permission = %v, want %v", got, test.post)
			}
		})
	}
}

func TestRoleEscalationGuard(t *testing.T) {
	cases := []struct {
		actor  string
		target string
		want   bool
	}{
		{models.RoleProductOwner, models.RoleFirmAdmin, true},
		{models.RoleFirmAdmin, models.RoleBranchAdmin, true},
		{models.RoleFirmAdmin, models.RoleFirmAdmin, false},
		{models.RoleFirmAdmin, models.RoleProductOwner, false},
		{models.RoleBranchAdmin, models.RoleAccountant, true},
		{models.RoleBranchAdmin, models.RoleCashier, true},
		{models.RoleBranchAdmin, models.RoleBranchAdmin, false},
		{models.RoleBranchAdmin, models.RoleFirmAdmin, false},
		{models.RoleAccountant, models.RoleCashier, false},
		{models.RoleViewer, models.RoleViewer, false},
	}

	for _, tc := range cases {
		got := models.CanManageRole(tc.actor, tc.target)
		if got != tc.want {
			t.Errorf("CanManageRole(%q, %q) = %v, want %v", tc.actor, tc.target, got, tc.want)
		}
	}
}
