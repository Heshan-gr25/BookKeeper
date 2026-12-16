# 4-Tier Role Hierarchy & Tenant-Scoped User Management

> For the full permission contract, see [Authentication and Workflow Contracts](./auth-workflow-contracts.md).

Book-Keeper has four management roles aligned with the tenant tree
(`Platform -> Firm -> Business -> Branch`), plus four operational roles scoped
to their assigned tenant:

| Level | Role (`code`) | Rank | Scope | Key User & Branch Capabilities |
|-------|---------------|------|-------|--------------------------------|
| 1 | **Product Owner** (`product_owner`) | 100 | Platform-wide | Firms, all lower roles, platform administration, audit, and subscriptions |
| 2 | **Firm Administrator** (`firm_admin`) | 80 | Firm + descendants | Businesses, branches, subordinate users, journal write/approve/post, firm audit and reports |
| 3 | **Business Owner** (`business_owner`) | 70 | Business + descendants | Child branches, subordinate users, journal approval, business audit and reports |
| 4 | **Branch Admin** (`branch_admin`) | 60 | Single Branch | Branch users, journal write/approve/post, cash, sales, bank reconciliation, petty cash, settings |

## Operational Roles

| Role (`code`) | Rank | Permissions |
|---|---:|---|
| Accountant (`accountant`) | 40 | Journal write/approve, cash book, sales, bank reconciliation, petty cash, reports, audit; no journal post |
| Cashier (`cashier`) | 20 | Cash book write |
| Salesperson (`salesperson`) | 20 | Sales write |
| Viewer (`viewer`) | 10 | Reports and audit read |

Role capabilities are enforced by the API permission map, not by navigation
visibility alone. User-management operations require a strictly lower-ranked
target role and a tenant equal to or descended from the actor's authenticated
tenant. Child tenants can be created only as Firm → Business or
Business → Branch.

Approval self-review is blocked for all roles except Firm Administrators and
Product Owners. Business Owners and Accountants have `journal:approve`, but
only Product Owners, Firm Administrators, and Branch Administrators have
`journal:post`.

## Tenant-Scoped User Endpoints (`PermUsersManage`)

- `GET /api/v1/users`: Recursive CTE listing of users across the actor's tenant and all descendant businesses/branches, enriched with `tenant_name`, `tenant_domain`, `locked_until`, and `last_login_at`.
- `POST /api/v1/users`: Creates a user inside the actor's tenant or a verified descendant `tenant_id` (bcrypt cost 12, strict role rank enforcement, `CREATE` audit log).
- `PATCH /api/v1/users/{id}/status`: Activates or deactivates a subordinate user within scope.
- `PATCH /api/v1/users/{id}/role`: Updates a subordinate user's role (strictly below actor's rank).
- `PATCH /api/v1/users/{id}/tenant`: Reassigns a subordinate user to another business/branch within the actor's tenant hierarchy (`UPDATE` audit log).
- `POST /api/v1/users/{id}/reset-password`: Resets a subordinate user's temporary password, clears lockouts, and revokes active refresh tokens (`UPDATE` audit log).
