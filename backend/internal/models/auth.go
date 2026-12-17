package models

import (
	"errors"
	"time"

	"github.com/google/uuid"
)

var ErrStaleAccessIdentity = errors.New("access identity is no longer valid")

const (
	TenantTypeOwner    = "owner"
	TenantTypeFirm     = "firm"
	TenantTypeBusiness = "business"
	TenantTypeBranch   = "branch"
)

const (
	RoleProductOwner  = "product_owner"
	RoleFirmAdmin     = "firm_admin"
	RoleBusinessOwner = "business_owner"
	RoleBranchAdmin   = "branch_admin"
	RoleAccountant    = "accountant"
	RoleCashier       = "cashier"
	RoleSalesperson   = "salesperson"
	RoleViewer        = "viewer"
)

const (
	PermFirmsManage       = "firms:manage"
	PermBusinessesManage  = "businesses:manage"
	PermBranchesManage    = "branches:manage"
	PermUsersManage       = "users:manage"
	PermJournalWrite      = "journal:write"
	PermJournalApprove    = "journal:approve"
	PermJournalPost       = "journal:post"
	PermJournalReverse    = "journal:reverse"
	PermAccountsManage    = "accounts:manage"
	PermCashBookWrite     = "cashbook:write"
	PermSalesWrite        = "sales:write"
	PermInvoicesCancel    = "invoices:cancel"
	PermInvoicesPayment   = "invoices:payment"
	PermBankReconcile     = "bank:reconcile"
	PermPettyCashManage   = "pettycash:manage"
	PermReportsView       = "reports:view"
	PermPlatformAudit     = "platform:audit:view"
	PermAuditView         = "audit:view"
	PermSettingsManage    = "settings:manage"
	PermSubscriptionAdmin = "subscription:manage"
	PermSuppliersManage   = "suppliers:manage"
	PermBillsWrite        = "bills:write"
	PermBillsPay          = "bills:pay"
	PermCustomersManage   = "customers:manage"
	PermCustomersCredit   = "customers:credit_limit"
	PermBankChequeIssue   = "bank:cheque_issue"
	PermBankStmtImport    = "bank:statement_import"
	PermPeriodClose       = "period:close"
	PermReportsExport     = "reports:export"
)

var roleRank = map[string]int{
	RoleProductOwner:  100,
	RoleFirmAdmin:     80,
	RoleBusinessOwner: 70,
	RoleBranchAdmin:   60,
	RoleAccountant:    40,
	RoleCashier:       20,
	RoleSalesperson:   20,
	RoleViewer:        10,
}

var rolePermissions = map[string][]string{
	RoleProductOwner: {
		PermPlatformAudit, PermFirmsManage, PermBusinessesManage, PermBranchesManage, PermUsersManage,
		PermJournalWrite, PermJournalApprove, PermJournalPost, PermJournalReverse, PermAccountsManage,
		PermCashBookWrite, PermSalesWrite, PermCustomersManage, PermCustomersCredit,
		PermSuppliersManage, PermBillsWrite, PermBillsPay,
		PermInvoicesCancel, PermInvoicesPayment, PermBankReconcile, PermBankChequeIssue, PermBankStmtImport,
		PermPettyCashManage, PermReportsView, PermReportsExport, PermPeriodClose,
		PermAuditView, PermSettingsManage, PermSubscriptionAdmin,
	},
	RoleFirmAdmin: {
		PermBusinessesManage, PermBranchesManage, PermUsersManage,
		PermJournalWrite, PermJournalApprove, PermJournalPost, PermJournalReverse, PermAccountsManage,
		PermCashBookWrite, PermSalesWrite, PermCustomersManage, PermCustomersCredit,
		PermSuppliersManage, PermBillsWrite, PermBillsPay,
		PermInvoicesCancel, PermInvoicesPayment, PermBankReconcile, PermBankChequeIssue, PermBankStmtImport,
		PermPettyCashManage, PermReportsView, PermReportsExport, PermPeriodClose,
		PermAuditView, PermSettingsManage, PermSubscriptionAdmin,
	},
	RoleBusinessOwner: {
		PermBranchesManage, PermUsersManage, PermJournalApprove, PermCustomersCredit,
		PermReportsView, PermReportsExport, PermPeriodClose, PermAuditView, PermSettingsManage,
	},
	RoleBranchAdmin: {
		PermUsersManage, PermJournalWrite, PermJournalApprove, PermJournalPost, PermJournalReverse, PermAccountsManage,
		PermCashBookWrite, PermSalesWrite, PermCustomersManage, PermCustomersCredit,
		PermSuppliersManage, PermBillsWrite, PermBillsPay,
		PermInvoicesCancel, PermInvoicesPayment, PermBankReconcile, PermBankChequeIssue, PermBankStmtImport,
		PermPettyCashManage, PermReportsView, PermReportsExport, PermPeriodClose,
		PermAuditView, PermSettingsManage,
	},
	RoleAccountant: {
		PermJournalWrite, PermJournalApprove, PermJournalPost, PermJournalReverse, PermAccountsManage,
		PermCashBookWrite, PermSalesWrite, PermCustomersManage,
		PermSuppliersManage, PermBillsWrite, PermBillsPay,
		PermInvoicesCancel, PermInvoicesPayment, PermBankReconcile, PermBankChequeIssue, PermBankStmtImport,
		PermPettyCashManage, PermReportsView, PermReportsExport, PermAuditView,
	},
	RoleCashier: {
		PermCashBookWrite, PermCustomersManage, PermInvoicesPayment, PermPettyCashManage,
	},
	RoleSalesperson: {
		PermSalesWrite, PermCustomersManage, PermInvoicesPayment, PermCashBookWrite,
	},
	RoleViewer: {
		PermReportsView, PermAuditView,
	},
}

// IsValidRole reports whether role is one of the 7 supported RBAC roles.
func IsValidRole(role string) bool {
	_, ok := rolePermissions[role]
	return ok
}

// CanManageRole enforces strict hierarchy so lower roles cannot escalate privileges.
func CanManageRole(actorRole, targetRole string) bool {
	if !HasPermission(actorRole, PermUsersManage) || !IsValidRole(targetRole) {
		return false
	}
	return roleRank[actorRole] > roleRank[targetRole]
}

// PermissionsForRole returns a defensive copy of the permissions granted to role.
func PermissionsForRole(role string) []string {
	perms := rolePermissions[role]
	out := make([]string, len(perms))
	copy(out, perms)
	return out
}

// HasPermission reports whether role includes the given permission key.
func HasPermission(role, permission string) bool {
	for _, p := range rolePermissions[role] {
		if p == permission {
			return true
		}
	}
	return false
}

// CanCreateChildTenant reports whether the actor can create a tenant of childType under parentType.
func CanCreateChildTenant(actorRole, parentType, childType string) bool {
	switch {
	case parentType == TenantTypeFirm && childType == TenantTypeBusiness:
		return HasPermission(actorRole, PermBusinessesManage)
	case parentType == TenantTypeBusiness && childType == TenantTypeBranch:
		return HasPermission(actorRole, PermBranchesManage)
	default:
		return false
	}
}

// Tenant represents an organization node in the Firm -> Business -> Branch hierarchy.
type Tenant struct {
	ID        uuid.UUID      `json:"id"`
	Type      string         `json:"type"`
	Name      string         `json:"name"`
	ParentID  *uuid.UUID     `json:"parent_id,omitempty"`
	Domain    *string        `json:"domain,omitempty"`
	Status    string         `json:"status"`
	Metadata  map[string]any `json:"metadata,omitempty"`
	CreatedAt time.Time      `json:"created_at"`
	UpdatedAt time.Time      `json:"updated_at"`
}

// User represents an authenticated staff account scoped to a tenant_id and RBAC role.
// Sensitive fields (PasswordHash, lockout counters) are omitted from JSON serialization.
type User struct {
	InvitationState     string            `json:"invitation_state,omitempty"`
	CreationToken       string            `json:"-"`
	Invitation          map[string]string `json:"invitation,omitempty"`
	ID                  uuid.UUID         `json:"id"`
	TenantID            uuid.UUID         `json:"tenant_id"`
	TenantName          string            `json:"tenant_name,omitempty"`
	TenantDomain        string            `json:"tenant_domain,omitempty"`
	Email               string            `json:"email"`
	PasswordHash        string            `json:"-"`
	Role                string            `json:"role"`
	Status              string            `json:"status"`
	Permissions         []string          `json:"permissions,omitempty"`
	FailedLoginAttempts int               `json:"-"`
	LockedUntil         *time.Time        `json:"locked_until,omitempty"`
	MustChangePassword  bool              `json:"must_change_password"`
	MFAEnabled          bool              `json:"mfa_enabled"`
	CreatedAt           time.Time         `json:"created_at"`
	LastLoginAt         *time.Time        `json:"last_login_at,omitempty"`
}

type AccessIdentity struct {
	Role               string
	MustChangePassword bool
	Permissions        []string
	ActiveSessionID    string
}

type RefreshToken struct {
	ID        uuid.UUID
	UserID    uuid.UUID
	TenantID  uuid.UUID
	TokenHash string
	ExpiresAt time.Time
	RevokedAt *time.Time
	CreatedAt time.Time
}

type PasswordResetToken struct {
	ID        uuid.UUID
	UserID    uuid.UUID
	TenantID  uuid.UUID
	TokenHash string
	ExpiresAt time.Time
	UsedAt    *time.Time
	CreatedAt time.Time
}

// RoleTenantType is the single primary assignment level for a role.
func RoleTenantType(role string) string {
	switch role {
	case RoleProductOwner:
		return TenantTypeOwner
	case RoleFirmAdmin:
		return TenantTypeFirm
	case RoleBusinessOwner:
		return TenantTypeBusiness
	case RoleBranchAdmin, RoleAccountant, RoleCashier, RoleSalesperson, RoleViewer:
		return TenantTypeBranch
	default:
		return ""
	}
}
