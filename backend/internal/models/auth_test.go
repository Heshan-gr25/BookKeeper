package models

import "testing"

func TestRoleEscalationGuard(t *testing.T) {
	cases := []struct {
		actor  string
		target string
		want   bool
	}{
		{RoleProductOwner, RoleFirmAdmin, true},
		{RoleFirmAdmin, RoleBranchAdmin, true},
		{RoleFirmAdmin, RoleFirmAdmin, false},
		{RoleFirmAdmin, RoleProductOwner, false},
		{RoleBranchAdmin, RoleAccountant, true},
		{RoleBranchAdmin, RoleCashier, true},
		{RoleBranchAdmin, RoleBranchAdmin, false},
		{RoleBranchAdmin, RoleFirmAdmin, false},
		{RoleAccountant, RoleCashier, false},
		{RoleViewer, RoleViewer, false},
	}

	for _, tc := range cases {
		got := CanManageRole(tc.actor, tc.target)
		if got != tc.want {
			t.Errorf("CanManageRole(%q, %q) = %v, want %v", tc.actor, tc.target, got, tc.want)
		}
	}
}
