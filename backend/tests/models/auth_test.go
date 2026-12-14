package models_test

import "testing"

import "github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"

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
