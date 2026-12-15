# ERP RBAC Test Coverage Analysis

**Repository:** `Sahan-gr25/BookKeeper`  
**Analysis date:** 2026-12-15  
**Scope:** Existing source on the current feature branch (`fix/auth-workflow-alignment`)  
**Code-change status:** Read-only analysis; this document reports source behavior and does not assert that unimplemented ERP areas exist.

## 1. Executive Summary

The implementation has:

- Eight persisted RBAC roles.
- A four-type organization hierarchy: owner, firm, business, and branch.
- A primary `users.tenant_id` assignment plus a many-to-many `user_tenant_memberships` table.
- Fifteen permission keys.
- JWT authentication with RS256, database identity revalidation, temporary-password enforcement, MFA, refresh-token rotation, lockout, and tenant-ancestor status checks.
- Permission middleware in the Chi router.
- Tenant-scoped database transactions with PostgreSQL RLS.
- A journal approval state machine and posted-entry immutability.

The role-permission matrix has **48 valid assignments** and **72 unauthorized assignments** in an 8-role x 15-permission matrix.

The router has **71 route operations**: public health/auth routes, authenticated routes, explicit permission-gated routes, and protected resource reads. Among the role-gated routes, the code produces **144 positive role/endpoint authorizations** and **216 negative role/endpoint authorizations** across the 45 endpoints that have an explicit role/permission gate.

This is not proof of full coverage. IDOR, cross-firm scope, stale identity, subscription state, approval state, HTTP method, and multi-tenant RLS combinations must be tested independently.

## 2. Actual Architecture Overview

### 2.1 Authentication

JWT access tokens are signed with RS256 and contain user, tenant, role, email, and permission claims. Permission claims are not trusted for authorization: every request re-fetches the current identity and derives permissions from the database role.

Evidence:

- Access-token claims and RS256 signing: [jwt.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/utils/jwt.go:22), [jwt.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/utils/jwt.go:70)
- Database identity revalidation: [auth.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/middleware/auth.go:71)
- Permissions derived from current role: [auth.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/middleware/auth.go:85)
- Stale identity, role, user status, and tenant-ancestor checks: [auth_repo.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/auth_repo.go:272)
- TOTP and password lockout: [auth_service.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/service/auth_service.go:120)
- Temporary-password route exceptions: [rbac.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/middleware/rbac.go:84)

Refresh, password reset, MFA setup/enable/disable, session listing/revocation, and logout-all are implemented. Password reset and refresh token behavior are described in source and tests.

### 2.2 Authorization

Authorization is implemented with:

- `RequirePermission(permission)` for one required permission.
- `RequireAnyPermission(...)` for resource lists and tenant operations.
- `RequireRoles(...)`, although no current router route uses it as of this analysis.
- `RequirePasswordChangeComplete`.
- `RequireActiveSubscription`.

Evidence:

- Middleware definitions: [rbac.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/middleware/rbac.go:36)
- Password-change middleware: [rbac.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/middleware/rbac.go:84)
- Subscription read-only middleware: [subscription.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/middleware/subscription.go:15)
- Route mounting and permission gates: [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:78)

Authorization also exists again in business services for journal and approval operations, which prevents an HTTP middleware omission from automatically authorizing financial operations.

Evidence:

- Journal service permission checks: [journal_service.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/service/journal_service.go:43)
- Approval permission checks and self-approval rule: [approval_service.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/service/approval_service.go:190)

### 2.3 Organization Hierarchy

Four tenant types are implemented:

| Level | Tenant type | Typical role | Implemented boundary |
|---|---|---|---|
| 1 | `owner` | Product Owner | Ancestor of all tenants |
| 2 | `firm` | Firm Admin | Firm and descendant businesses/branches |
| 3 | `business` | Business Owner | Business and descendant branches |
| 4 | `branch` | Branch Admin and staff | The branch itself |

Evidence:

- Tenant and role constants: [auth.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/models/auth.go:11)
- Tenant hierarchy in the database: [001_init_auth_and_tenants.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/001_init_auth_and_tenants.sql:7)
- Recursive descendant verification: [auth_repo.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/auth_repo.go:115)
- Hierarchy role migration: [012_business_owner_role.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/012_business_owner_role.sql:1)

The owner tenant is a special platform ancestor: any tenant is considered a descendant of `owner` for product-owner operations.

### 2.4 User-to-Tenant Relationships

Each user has exactly one primary `users.tenant_id`. A separate `user_tenant_memberships` table allows a user to be associated with several branch/business tenants.

Evidence:

- Primary assignment and role: [001_init_auth_and_tenants.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/001_init_auth_and_tenants.sql:24)
- Multi-tenant memberships: [015_user_tenant_memberships.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/015_user_tenant_memberships.sql:1)
- Membership listing: [auth_repo.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/auth_repo.go:871)

**Actual current implementation limitation:** there is no membership-switch endpoint or access-identity field that selects an active membership. `/auth/memberships` only lists memberships. All authenticated requests use the JWT `tenant_id`, which is the user's primary tenant. Reassignment changes `users.tenant_id` rather than maintaining simultaneous active scope selection.

Evidence:

- Membership endpoint: [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:102)
- Membership listing handler: [auth_handler.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/handler/auth_handler.go:736)
- Reassignment implementation: [auth_service.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/service/auth_service.go:656)

### 2.5 Tenant Isolation

Application repositories use `DB.WithTenantTx(ctx, tenantID, ...)`, which sets transaction-local `app.tenant_id`. Journal, approval, account, invoice, transaction, audit, subscription, and user data are intended to remain tenant scoped.

Evidence:

- Transaction tenant context: [connection.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/connection.go:97)
- Accounting RLS fail-closed context: [007_accounting_core.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/007_accounting_core.sql:179)
- Customers and business-document isolation: [008_customers_invoices_transactions.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/008_customers_invoices_transactions.sql:263)
- Journal find-by-ID with tenant: [journal_repo.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/journal_repo.go:91)
- Approval find-by-ID with tenant: [approval_repo.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/repository/approval_repo.go:185)

A targeted object lookup must therefore require both:

1. An authorized role.
2. An object ID in the authenticated tenant or an explicitly verified tenant descendant.

The application, rather than arbitrary request `tenant_id`, must supply the tenant scope. The JWT/primary tenant is trusted in workspace, journal, approval, and account handlers.

## 3. Implemented Roles

### 3.1 Role Inventory

| API role | Rank | Primary scope | Permission count |
|---|---:|---|---:|
| `product_owner` | 100 | Platform owner | 11 |
| `firm_admin` | 80 | Firm and descendants | 9 |
| `business_owner` | 70 | Business and descendants | 5 |
| `branch_admin` | 60 | Branch | 11 |
| `accountant` | 40 | Branch | 8 |
| `cashier` | 20 | Branch | 1 |
| `salesperson` | 20 | Branch | 1 |
| `viewer` | 10 | Branch | 2 |

The role-rank hierarchy is strict: a manager may manage only targets with a lower rank. [auth.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/models/auth.go:47)

### 3.2 Complete Permission Inventory

| Permission | Granted to |
|---|---|
| `firms:manage` | Product Owner |
| `businesses:manage` | Product Owner, Firm Admin |
| `branches:manage` | Product Owner, Firm Admin, Business Owner |
| `users:manage` | Product Owner, Firm Admin, Business Owner, Branch Admin |
| `journal:write` | Product Owner, Firm Admin, Branch Admin, Accountant |
| `journal:approve` | Product Owner, Firm Admin, Business Owner, Branch Admin, Accountant |
| `journal:post` | Product Owner, Firm Admin, Branch Admin |
| `cashbook:write` | Branch Admin, Accountant, Cashier |
| `sales:write` | Branch Admin, Accountant, Salesperson |
| `bank:reconcile` | Branch Admin, Accountant |
| `pettycash:manage` | Branch Admin, Accountant |
| `reports:view` | Product Owner, Firm Admin, Business Owner, Branch Admin, Accountant, Viewer |
| `audit:view` | Product Owner, Firm Admin, Business Owner, Branch Admin, Accountant, Viewer |
| `settings:manage` | Product Owner, Branch Admin |
| `subscription:manage` | Product Owner, Firm Admin |

Source: [auth.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/models/auth.go:20)

## 4. ERP Modules and Protected Resources

Implemented backend modules:

1. Authentication, profiles, sessions, MFA, password reset.
2. Tenant hierarchy.
3. Firm, business, and branch administration.
4. User administration.
5. Platform system health/settings/security alerts.
6. Audit logs.
7. Subscriptions, receipts, plans, and payment verification.
8. Approval queue.
9. Journal entries.
10. Accounts and accounting books.
11. Customers.
12. Invoices.
13. Transactions.

The frontend contains additional navigation/pages and workflow controls, but the backend currently does not implement matching dedicated services/API endpoints for every preview UI item. Examples include supplier, bill, bank reconciliation, petty-cash workflow, opening-import, and period-close screens. These are not counted as implemented authorization surfaces without a backend route and service.

## 5. API Endpoint Authorization Inventory

The public and authentication routes are in [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:81).

### 5.1 Public or auth-bootstrap routes

- `GET /health`
- `GET /api/v1/health`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/forgot-password`
- `POST /api/v1/auth/reset-password`

Login, forgot-password, and reset-password are rate-limited.

### 5.2 Authentication-only protected routes

- `GET /api/v1/auth/me`
- `POST /api/v1/auth/change-password`
- `GET /api/v1/auth/sessions`
- `DELETE /api/v1/auth/sessions/{id}`
- `POST /api/v1/auth/logout-all`
- `POST /api/v1/auth/mfa/setup`
- `POST /api/v1/auth/mfa/enable`
- `POST /api/v1/auth/mfa/disable`
- `GET /api/v1/auth/memberships`
- `GET /api/v1/tenants`
- `GET /api/v1/system/banner`
- `GET /api/v1/subscriptions/plans`
- `GET /api/v1/subscriptions/current`
- `GET /api/v1/subscriptions/payments`
- `GET /api/v1/subscriptions/receipts/{filename}`
- `GET /api/v1/approvals`
- `GET /api/v1/approvals/{id}`
- `GET /api/v1/journals/{id}`

These routes require authentication but no explicit permission middleware unless a separate rule is stated in the handler/service.

### 5.3 Permission-gated tenant/user routes

| Route | Required permission |
|---|---|
| `POST/PATCH /tenants` and status | `businesses:manage` OR `branches:manage` |
| `GET/POST/PATCH* /users` | `users:manage` |
| `/admin/firms`, `/admin/users` | `firms:manage` |
| `/admin/tenants/{id}/inspect` and status | `firms:manage` |
| `/system/health`, `/security/alerts`, `/settings` | `firms:manage` |
| `/audit-logs` | `audit:view` |

Evidence: [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:106)

### 5.4 Subscription routes

| Route | Required permission |
|---|---|
| Upload receipt, record payment | `subscription:manage` |
| Global plan definition, all subscriptions, expiring, upsert, verify, reject, status | `firms:manage` |

Evidence: [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:177)

### 5.5 Approval and journal routes

| Action | Required permission |
|---|---|
| Submit, cancel, resubmit | `journal:write` |
| Approve, reject | `journal:approve` |
| Post | `journal:post` |

Evidence:

- [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:205)
- [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:228)

The approval service additionally rejects self-approval for submitter ≠ Product Owner/Firm Admin.

### 5.6 Workspace read routes

| Route | Accepted permissions |
|---|---|
| Accounts | Reports view OR journal write OR cashbook write OR sales write |
| Journals | Reports view OR journal write OR journal approve |
| Customers | Reports view OR sales write OR journal write |
| Invoices | Reports view OR sales write OR journal write |
| Transactions | Reports view OR cashbook write OR journal write OR sales write |

Evidence: [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:247)

## 6. Testing Dimensions

### 6.1 Dimension definitions

| Dimension | Meaningful values |
|---|---|
| Role | 8 implemented roles |
| Permission | 15 permission keys |
| Organization level | 4 tenant types |
| Scope relation | self, descendant, ancestor/cross-business, cross-firm |
| Authentication state | no token, invalid/expired, valid, stale identity, password change, MFA |
| Subscription state | active, past_due/expired/cancelled |
| Record state | draft, pending_approval, approved, posted, rejected, cancelled |
| Endpoint | implemented route operation |
| Target role | 8 roles for role-management tests |

No frontend-only control is part of the positive authorization result. It must be tested against direct API calls.

## 7. Mathematical Calculations

### 7.1 Theoretical role-permission combinations

**Formula:**

`T_role_permission = R × P`

**Calculation:**

`8 × 15 = 120`

This is the Cartesian upper bound, not a count of valid combinations.

### 7.2 Valid role-permission combinations

**Formula:**

`V_role_permission = sum(PermissionsForRole(r)) for r`

**Calculation:**

`11 + 9 + 5 + 11 + 8 + 1 + 1 + 2 = 48`

### 7.3 Unauthorized role-permission combinations

**Formula:**

`U_role_permission = R × P - V_role_permission`

**Calculation:**

`120 - 48 = 72`

### 7.4 Positive static authorization scenarios

**Formula:**

`Positive_static = sum_role count of granted permissions`

**Calculation:**

`48`

### 7.5 Negative static authorization scenarios

**Formula:**

`Negative_static = R × P - Positive_static`

**Calculation:**

`72`

### 7.6 Hierarchy scope combinations

The four tenant types form 16 source-to-target level relations. Excluding same-level/strictly within-self is safer for cross-scope testing:

**Formula:**

`C_scope = R × (T² - T)`

**Calculation:**

`8 × (16 - 4) = 8 × 12 = 96 directed cross-level role/scope combinations`

This is a dimension matrix, not endpoint executions. Combine it with at least a read and a write operation, and product-owner exception rules.

### 7.7 Cross-firm, cross-business, cross-branch tests

For one role, test:

| Scenario | Formula | Count for 8 roles |
|---|---|---:|
| Cross-firm | `R × 1 pair` | 8 |
| Cross-business | `R × 1 pair` | 8 |
| Cross-branch | `R × 1 pair` | 8 |
| Platform-to-firm | `R - 1` non-owner roles | 7 |

For stricter scenario coverage, each role also needs read and write variants:

**Formula:**

`Cross_scope_test = R × 3 cross_scope_categories × 2 operations = 48`

This yields 48 baseline cross-scope tests. Add positive same-hierarchy tests for each management role and two-firm owner access.

### 7.8 Authentication scenarios

**Base formula:**

`Auth_cases = login_cases + refresh_cases + password_cases + MFA_cases + session_cases`

Recommended minimum counts:

| Area | Minimum |
|---|---:|
| Login: valid, bad password, unknown firm, inactive firm, inactive user, inactive branch, locked, stale identity | 8 |
| Refresh: valid, expired, revoked, wrong scope, stale role, inactive user, inactive ancestor | 7 |
| Password change/reset: allowed setup, protected write block, weak password, valid reset, reset token reuse | 5 |
| MFA: required, invalid code, valid code, disable without password | 4 |
| **Total** | **24** |

These are 24 high-priority authentication scenarios, not a claim that all edge state combinations are covered.

### 7.9 Privilege escalation

Strict role-rank management pairs are calculated from:

`Esclation_valid(actor,target) = actor.rank > target.rank AND HasPermission(actor, users:manage)`

Valid pairs:

- Product Owner: 7 lower roles.
- Firm Admin: 6 lower roles.
- Business Owner: 5 lower roles.
- Branch Admin: 4 lower roles.
- Others: 0.

**Calculation:**

`7 + 6 + 5 + 4 = 22`

The theoretical role-target matrix is:

`R × R = 8 × 8 = 64`

Potential escalation/unauthorized pairs:

`64 - 22 = 42`

Test at least create-user, change-status, change-role, reset-password, and reassign-tenant operations for valid and invalid pairs. Status changes have an additional explicit Branch Admin rejection.

### 7.10 API endpoint authorization scenarios

Count of explicit role-gated endpoint groups:

- 3 tenant operations.
- 6 user operations.
- 5 admin firm/user operations.
- 2 tenant-inspect operations.
- 4 system-settings operations.
- 1 audit operation.
- 8 subscription operations.
- 6 approval operations.
- 5 journal operations.
- 5 workspace read operations.

**Formula:**

`E_gated = sum(endpoint counts) = 45`

The explicit role-gated route matrix is:

`Theoretical = E_gated × R = 45 × 8 = 360`

Positive endpoint authorizations:

**Calculation:**

`12 + 24 + 11 + 6 + 10 + 25 + 20 + 36 = 144`

Breakdown:

- Tenant: `3 × 4 = 12`
- Users: `6 × 4 = 24`
- Admin/inspect/system: `5 + 2 + 4 = 11`
- Audit: `1 × 6 = 6`
- Subscription: `(2 × 2) + (6 × 1) = 10`
- Approval: `(3 × 4) + (2 × 5) + (1 × 3) = 25`
- Journal: `(3 × 4) + (1 × 5) + (1 × 3) = 20`
- Workspace: `8 + 6 + 7 + 7 + 8 = 36`

Negative role-endpoint combinations:

`360 - 144 = 216`

Plus **64 protected routes** (19 authentication-only routes and 45 permission-gated routes) should each be tested once without authentication:

`64 unauthenticated route scenarios`

### 7.11 Approval workflow combinations

Approval model:

| State | Valid next states | Count |
|---|---|---:|
| Draft | pending approval, cancelled | 2 |
| Pending approval | approved, rejected, cancelled | 3 |
| Approved | posted, cancelled | 2 |
| Rejected | pending approval, cancelled | 2 |
| Posted | none | 0 |
| Cancelled | none | 0 |

**Formula:**

`Approval_pairs = 6 × 6 = 36`

**Valid transitions:**

`2 + 3 + 2 + 2 = 9`

**Invalid transitions:**

`36 - 9 = 27`

Journal state transitions allow `pending_approval -> draft`, giving 7 valid state pairs:

**Formula:**

`Journal_pairs = 6 × 6 = 36`

`7 valid, 29 invalid`

For role × transition authorization, test each permitted transition with the relevant role and at least one role lacking the required permission.

### 7.12 Pairwise testing

Pairwise is meaningful across dimensions, not across all 8 role x 15 permission x 4 scope x 6 state full Cartesian combinations.

For the six main categorical dimensions:

- Roles: 8 values
- Permissions: 15 values
- Tenant scopes: 4 values
- Authentication states: 3 base values
- Record states: 6 values
- Subscription states: 2 values

Unique value-pair count across dimension categories:

**Formula:**

`Pairwise_requirements = sum(C(v_i, 2))`

**Calculation:**

`C(8,2) + C(15,2) + C(4,2) + C(3,2) + C(6,2) + C(2,2)`

`28 + 105 + 6 + 3 + 15 + 1 = 158`

This is a lower-level count of pair combinations, not the number of generated test rows. An actual pairwise covering array should be generated with PICT, Microsoft all-pairs, or a comparable tool. The covering-array row count depends on constraints and tool implementation and should not be quoted as a mathematical constant.

Exhaustive Cartesian upper bound:

`8 × 15 × 4 × 3 × 6 × 2 = 17,280`

For endpoint, scope, and state combinations separately, not all endpoint operations can combine with every permission or state; that is why flat multiplication is not accepted as a production test-case count.

## 8. Role-by-Role Testing Breakdown

### 8.1 Product Owner

**Allowed permissions**

All 11 granted permissions, including platform firm management and all journal, reporting, audit, settings, and subscription administration.

**Actions**

- Onboard firms.
- Inspect/activate/suspend tenants.
- Create and reset platform users.
- Manage global subscription plans and verify/reject payments.
- Create, submit, approve, and post journals.
- View reports and audit logs.
- Manage system settings.

**Boundaries**

- Platform owner can act on any tenant; `IsTenantDescendantOrSelf(owner, target)` treats owner as ancestor of all tenants.
- Product Owner is exempt from expired-subscription write blocking.

**Must reject**

- Login in workspace is rejected by frontend, and the backoffice uses the admin scope.
- Unexpected role/action combinations should still enforce role rank and permissions.

**Multiple scopes**

No membership-based scope switch is implemented. Product Owner uses the owner tenant token scope.

### 8.2 Firm Admin

**Allowed permissions**

Businesses, branches, users, journal write/approve/post, reports, audit, and subscription management.

**Actions**

- Create/manage descendants.
- Create/manage lower-role users.
- View firm and descendant scopes.
- Submit/approve/post journals.
- Submit or record subscription payments.
- View audit and reports.

**Boundaries**

- Cannot act on sibling/cross-firm tenants.
- Cannot manage an equal Firm Admin or higher Product Owner.
- Cannot manage owner.
- Cannot target a tenant outside the firm descendant tree.

**Must reject**

- Platform-only firm onboarding and system settings.
- Cross-firm tenant/user operations.
- Role escalation to Product Owner or Firm Admin.
- Status changes by Branch Admin do not apply to this role, but this role can change lower-role status.

**Multiple scopes**

Membership listing does not change the JWT scope. The user is firm-scoped unless its primary tenant is reassigned.

### 8.3 Business Owner

**Allowed permissions**

Branches, users, journal approve, reports, audit.

**Actions**

- Create branches under a business.
- Manage lower-role users.
- Approve/reject journals.
- View business/branch reports and audit logs.

**Boundaries**

- Descendant business/branch scope.
- Cannot create firms or post journals.
- Cannot write journals.
- Cannot manage tenants at/above its rank.

**Confirmed frontend inconsistency**

`mapApiRoleToUserRole` maps `business_owner` to `"Firm Administrator"` in the frontend. The backend role is valid and has distinct permissions. The frontend therefore presents a firm-level label/navigation interpretation instead of a business-owner scope.

Evidence: [dashboard-config.ts](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/web/features/workspace/dashboard-config.ts:920)

**Multiple scopes**

No active scope switch. Primary business or reassigned branch tenant determines the JWT scope.

### 8.4 Branch Admin

**Allowed permissions**

Users plus journal write/approve/post, cashbook, sales, bank reconciliation, petty cash, reports, audit, and settings.

**Actions**

- Create/manage lower-role users.
- Manage branch accounting workflows.
- Submit, approve, reject, post, and cancel journals.
- Manage cash/sales/bank/petty-cash operations represented by implemented permissions.
- View branch reports and audit logs.

**Boundaries**

- Branch/primary tenant scope.
- Cannot act on another branch/firm.
- Cannot deactivate users: service explicitly rejects Branch Admin status changes.
- Can manage target roles of lower rank for create/role/reset/reassignment operations, subject to scope.

**Must reject**

- Cross-branch user/record operations.
- Firm or business administration.
- Status deactivation.
- Escalation to higher roles.

**Multiple scopes**

No active scope switch. Membership rows do not change the current branch token.

### 8.5 Accountant

**Allowed permissions**

Journal write/approve, cashbook, sales, bank reconciliation, petty cash, reports, audit.

**Actions**

- Create and submit journals.
- Approve/reject journals.
- Perform reconciliations and cash/sales/petty-cash operations associated with permissions.
- View reports/audit.

**Must reject**

- Journal post.
- User management.
- Tenant management.
- Settings/subscriptions.
- Cross-branch records.

**Multiple scopes**

Only the primary tenant is active. A many-to-many membership row is not an active API scope.

### 8.6 Cashier

**Allowed permissions**

Cashbook write only.

**Actions**

- Cashbook write operations.
- Authenticated reads subject to route permission lists.

**Must reject**

- Journal create/approve/post.
- Sales write (unless another permission route intentionally accepts cash or journal).
- User/firm/branch settings.
- Bank reconciliation and petty-cash management.

**Multiple scopes**

Primary branch only in the JWT.

### 8.7 Salesperson

**Allowed permissions**

Sales write only.

**Actions**

- Customer/invoice/sales operations where implemented and permission-gated.
- Workspace read access for routes that accept sales write.

**Must reject**

- Journal operations.
- Cashbook operations.
- Bank/petty cash operations.
- User or tenant management.
- Reports/audit if reports/audit middleware is strict (salesperson is not in those permission sets).

**Multiple scopes**

Primary branch only in the JWT.

### 8.8 Viewer

**Allowed permissions**

Reports view and audit view.

**Actions**

- Report and audit reads.
- Account/workspace reads only on routes accepting reports view.

**Must reject**

- Every write endpoint.
- User/tenant management.
- Subscription operations.
- Financial transition operations.

**Multiple scopes**

Primary branch only in the JWT.

## 9. Positive and Negative Scenario Templates

### 9.1 Positive authorization

For every positive static assignment:

1. Authenticate as the role.
2. Verify active user and tenant identity.
3. Call every endpoint that grants the permission.
4. Expect success according to HTTP/record state/subscription state.
5. Verify tenant-scoped response.

Static positive count: **48**.

Endpoint positive count: **144** for explicit role-gated route/role combinations.

### 9.2 Negative authorization

For every unauthorized static assignment:

1. Authenticate as the role.
2. Call an endpoint requiring that permission.
3. Expect `403` before financial mutation.
4. Verify no audit data or record state changed.

Static negative count: **72**.

Endpoint negative count: **216** for the role-gated 45-route x 8-role matrix.

Additional negative tests:

- Missing/invalid/expired JWT: `401`.
- Stale role/user/tenant identity: `401`.
- Password change incomplete: `403`.
- Expired subscription on mutation: `402`.
- Missing child-scope authorization: `403`.
- Invalid approval state transition: conflict/error.
- Invalid journal double-entry/balance: `422` or validation error.
- Posted/cancelled transition: rejected.

### 9.3 Frontend-only authorization

Every UI-hidden action must be invoked directly with the API. The UI hide is not a security boundary.

At minimum test:

- Each role × direct route denied/allowed.
- Direct URL/page navigation for hidden dashboard pages.
- Direct POST/PATCH/DELETE calls for hidden workflow actions.
- Attempt stale permission claims from a signed token; server must derive current role.

## 10. Tenant Isolation and Cross-Scope Scenarios

### 10.1 Cross-firm

For every role, attempt:

1. Read a firm A journal with firm B credentials.
2. Read firm A user as firm B user.
3. Change firm A tenant status/subscription.
4. Create a user in firm A from firm B.
5. Fetch firm A object IDs.

Expected:

- Product Owner may access all firms.
- Firm Admin, Business Owner, Branch Admin, staff cannot access sibling/cross-firm tenant data.

Baseline count:

`8 roles × 1 cross-firm pair × 2 read/write = 16`

### 10.2 Cross-business

Test Firm Admin and lower roles:

- Firm A business 1 can access its own descendants.
- Firm A business 1 cannot access firm A business 2.
- Business Owner can access its business and descendants but not sibling business.
- Product Owner can access all.

Baseline count:

`8 roles × 1 cross-business pair × 2 read/write = 16`

### 10.3 Cross-branch

Test journal, approval, account, customer, invoice, transaction, subscription, and user endpoints:

- Branch 1 user cannot read or mutate branch 2 objects.
- Branch membership listing alone must not grant branch 2 access while primary scope remains branch 1.
- Branch reassignment must change `users.tenant_id` and revoke stale refresh permissions.

Baseline count:

`8 roles × 1 cross-branch pair × 2 read/write = 16`

### 10.4 RLS verification

For every tenant-scoped table, verify:

- Context set to tenant A blocks tenant B row read/update/delete.
- Missing/empty context does not unintentionally permit users, refresh tokens, password resets, approvals, audit logs, or subscriptions.
- Product-owner platform operations set or bypass context only by an explicitly authorized repository path.

RLS fail-open detail:

- Several policies permit access if `app.tenant_id` is NULL or empty.
- Tenant accounting RLS uses a stricter context equality.

This creates an operational risk where pool-based queries or omitted transaction context can see more than intended.

## 11. Security Gaps and Risk Assessment

### 11.1 Confirmed implementation gaps

#### 11.1.1 Business Owner UI mapping inconsistency

**Status:** Confirmed.

Backend has a distinct `business_owner` role, but frontend maps it to `Firm Administrator`.

Impact:

- Incorrect navigation/label/scopes.
- The UI may expose or omit actions based on the wrong role.
- Backend remains authoritative, but the user receives inconsistent UX.

Evidence: [dashboard-config.ts](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/web/features/workspace/dashboard-config.ts:920)

#### 11.1.2 Many-scope data model does not implement active scope switching

**Status:** Confirmed.

The memberships table exists and `/auth/memberships` lists it, but the JWT and middleware use only `tenant_id`.

Impact:

- No tested active multi-branch session behavior.
- Reassignment/membership semantics are not complete.
- A future scope switch can become an authorization bypass if membership is not revalidated per request.

Evidence: [015_user_tenant_memberships.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/015_user_tenant_memberships.sql:1)

#### 11.1.3 RLS fail-open behavior on some policy classes

**Status:** Confirmed policy behavior; exploitability depends on repository context.

Several auth/support RLS policies allow access when `app.tenant_id` is missing or empty. Accounting RLS is more strict.

Impact:

- A repository method that forgets `WithTenantTx` or pool query bypass could expose users, refresh tokens, subscriptions, approvals, audit logs, or password reset tokens.
- Risk should be converted to a failed test or migration change before production.

Evidence: [001_init_auth_and_tenants.sql](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/database/migrations/001_init_auth_and_tenants.sql:61)

#### 11.1.4 Read routes lack explicit permission middleware

**Status:** Confirmed missing least-privilege checks.

`GET /tenants`, approval list/get, journal get, and several subscription reads require only authentication, and some have no service-level permission check.

Impact:

- Cashier, salesperson, or viewer may receive hierarchy, approval, journal, or subscription metadata that its role was not granted by the static permission matrix.
- Service-level scope validation may prevent cross-tenant leakage but does not enforce least privilege.

Evidence: [router.go](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/backend/internal/api/router.go:113)

#### 11.1.5 Frontend role/workflow matrix may not match backend permissions

**Status:** Confirmed inconsistency risk.

The frontend `workflowRoles` grants actions to role labels independently from backend permission constants. For example, cash-receipt/cash-payment actions allow Cashier/Accountant/Branch Admin, but the backend currently exposes no dedicated cash workflow endpoints. This is preview UI behavior, not implemented backend authorization.

Evidence: [dashboard-config.ts](/C:/D/Gargantua/Projects/BookKeeper/Book-Keeper-Workspace/web/features/workspace/dashboard-config.ts:825)

### 11.2 Potential vulnerabilities requiring evidence

#### 11.2.1 IDOR

**Status:** Potential, not confirmed.

Journal, approval, workspace, and user lookups often pass tenantID from authenticated context and find IDs in that scope. Direct object tests are still required because a missing repository predicate or a pool query could bypass RLS.

Test:

- Replace object ID with an ID belonging to another branch/firm.
- Replace `tenant_id` in body/query.
- Mutate approval/journal IDs.
- Verify no row or side effect.

#### 11.2.2 Broken access control / overbroad reads

**Status:** Potential for auth-only routes; direct security impact needs data classification.

The auth-only read routes use no static permission check. If hierarchy or approval metadata is sensitive, these are broken-access-control findings.

#### 11.2.3 Privilege escalation

**Status:** Potential, with mitigations present.

Role and tenant scope updates use strict rank and descendant checks. High-risk tests are still necessary for:

- Same-rank role assignment.
- Target role higher than actor.
- Cross-firm role update.
- Branch Admin deactivation.
- Product Owner-only route with a stolen Firm Admin token.
- Stale JWT permission claims after role change.

The middleware rederives permissions from current role, and role updates revoke refresh tokens, reducing risk.

#### 11.2.4 Unauthorized financial operations

**Status:** Potential, with router and service checks present.

Journal create/submit/approve/post/cancel have both middleware and service checks. Self-approval is also checked. Tests must still include:

- Accountant post attempt.
- Viewer approve attempt.
- Salesperson journal submit.
- Cross-tenant journal ID.
- Posted journal cancellation.
- Submitter approving own pending entry.
- Firm/Product Owner self-approval exception.

#### 11.2.5 Subscription bypass

**Status:** Potential.

The router blocks mutations for expired subscriptions, except Product Owner. Direct service/repository calls should also be tested; the service must not allow financial writes if middleware is skipped.

#### 11.2.6 Missing API authorization

**Status:** Potential in front-end-only modules and auth-only routes.

No backend route exists for many workflow labels. Do not count them as exposed backend authorization surfaces until handlers are implemented.

## 12. Testing Strategy

### 12.1 Exhaustive requirements

Exhaustive, per implementation dimension:

| Dimension | Exhaustive count |
|---|---:|
| Static role-permission matrix | 120 theoretical, 48 positive, 72 negative |
| Role x explicit RBAC-gated endpoint matrix | 360 |
| Protected unauthenticated route matrix | 64 |
| Cross-scope baseline | 96 directed role/scope combinations |
| Authentication | 24 minimum |
| Role-target privilege | 64 theoretical, 22 valid, 42 invalid |
| Approval state pairs | 36 |
| Journal state pairs | 36 |

Exhaustive full endpoint × scope × state × subscription × record-state Cartesian testing is not practical and would duplicate route behavior. Use exhaustive static matrix plus targeted integration state combinations.

### 12.2 Pairwise requirements

Use generated pairwise tests for:

- Role x permission x scope
- Authentication state x role x tenant state
- Subscription state x mutation
- Record state x role x action
- Target role x actor role x scope relation

Pairwise does not replace explicit negative tests for Product Owner billing, self-approval, stale role, RLS, or posted-record immutability.

### 12.3 Risk-based priority

**P0 — release blocking**

1. All role-permission matrix negative/positive.
2. Cross-firm/cross-business/cross-branch read and write.
3. JWT stale identity and role-change revocation.
4. Journal create/submit/approve/post/cancel.
5. Self-approval exception.
6. Posted-entry immutability.
7. RLS missing-context behavior.
8. Role-management escalation.
9. Subscription 402 behavior.
10. MFA/password-change enforcement.

**P1 — release candidate**

1. All 45 explicit gated route role combinations.
2. Auth-only read route least-privilege decisions.
3. Refresh/session/logout.
4. Membership/reassignment.
5. Audit trail action and tenant attribution.
6. Subscription target-scope validation.

**P2 — coverage**

1. Unimplemented frontend preview actions.
2. CSV/export behavior.
3. Pagination/search/status filtering.
4. Header/cookie scope mismatch.
5. UI labels/navigation consistency.

## 13. Role-By-Role Test Matrix Summary

| Role | Positive permission areas | Negative areas | Scope boundary |
|---|---|---|---|
| Product Owner | Firms, businesses, branches, users, journals, reports, audit, settings, subscriptions | Cross-role abuse outside its platform role is not expected; verify platform route isolation | Any tenant via owner ancestry |
| Firm Admin | Descendant tenant/user/admin, journals, reports, audit, subscription | Firm settings/product-owner-only routes, sibling/cross-firm, escalation | Firm descendants |
| Business Owner | Branch/user, approval, reports, audit | Write/post journal, firm/subscription management, sibling business | Business descendants |
| Branch Admin | Users, all journal actions, all branch accounting permissions, settings | Cross-branch, cross-firm, status deactivation, higher-role escalation | One branch |
| Accountant | Journal write/approve, cash/sales/bank/petty, reports/audit | Journal post, users, tenants, settings/subscription | One branch |
| Cashier | Cashbook | Journal/sales/bank/petty/users/settings/subscription | One branch |
| Salesperson | Sales | Journal/cash/bank/petty/users/settings/audit/report | One branch |
| Viewer | Reports/audit | Every mutation and management resource | One branch |

## 14. Recommended Final Test-Case Count

Recommended production-readiness suite:

| Suite block | Recommended cases |
|---|---:|
| Static role-permission matrix | 120 |
| Pairwise risk-oriented endpoint matrix | 180 |
| Unauthenticated protected routes | 64 |
| Cross-firm/business/branch scope matrix | 48 |
| Authentication/MFA/password/session | 24 |
| Privilege escalation and role target matrix | 44 |
| Journal and approval state transitions | 36 |
| RLS/IDOR targeted scenarios | 24 |
| Frontend/backend consistency and UI-direct-API | 16 |
| **Total recommended** | **555** |

This is a recommended suite, not exhaustive proof:

- The 120 static cases cover all theoretical role-permission combinations.
- The 180 endpoint cases cover a pairwise reduction of the 360 explicit route-role combinations and must retain all P0 positive/negative route pairs.
- The 63 unauthenticated cases cover every protected route category.
- The 48 cross-scope cases cover cross-firm, cross-business, and cross-branch read/write per role.
- The 44 escalation cases cover 22 valid and 22 highest-risk invalid role-target pairs.
- The 36 state cases cover a critical subset of journal/approval transitions and role actions.
- The 24 RLS/IDOR cases cover cross-tenant object operations.
- The 16 frontend consistency cases cover direct-API bypass of UI hiding.

For a smaller continuous-integration gate, the suite can be split into:

- **Unit/static:** 120–150 cases.
- **API integration:** 300–350 cases.
- **Browser/security E2E:** 80–100 cases.
- **Manual adversarial sign-off:** 24–30 exploratory cases.

Do not claim 100% coverage solely from these counts. Coverage depends on assertions for state, side effects, audit logs, RLS, and response confidentiality, not only HTTP status codes.
