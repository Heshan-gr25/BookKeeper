# 4-Tier Role Hierarchy & Tenant-Scoped User Management

Book-Keeper enforces a 4-tier management hierarchy aligned 1:1 with the tenant tree (`Platform -> Firm -> Business -> Branch`):

| Level | Role (`code`) | Rank | Scope | Key User & Branch Capabilities |
|-------|---------------|------|-------|--------------------------------|
| 1 | **Product Owner** (`product_owner`) | 100 | Platform-wide | All firms, Firm Admins, platform subscriptions, global audit (`/admin`) |
| 2 | **Firm Administrator** (`firm_admin`) | 80 | Single Firm | Businesses, Business Owners, Branches, all firm users, firm reports (`/`) |
| 3 | **Business Owner** (`business_owner`) | 70 | Single Business | Child Branches, Branch Admins & branch staff, business reports (isolated from sibling businesses) |
| 4 | **Branch Admin** (`branch_admin`) | 60 | Single Branch | Day-to-day accounting operations and branch staff (`accountant`, `cashier`, `salesperson`, `viewer`) |

## Tenant-Scoped User Endpoints (`PermUsersManage`)

- `GET /api/v1/users`: Recursive CTE listing of users across the actor's tenant and all descendant businesses/branches, enriched with `tenant_name`, `tenant_domain`, `locked_until`, and `last_login_at`.
- `POST /api/v1/users`: Creates a user inside the actor's tenant or a verified descendant `tenant_id` (bcrypt cost 12, strict role rank enforcement, `CREATE` audit log).
- `PATCH /api/v1/users/{id}/status`: Activates or deactivates a subordinate user within scope.
- `PATCH /api/v1/users/{id}/role`: Updates a subordinate user's role (strictly below actor's rank).
- `PATCH /api/v1/users/{id}/tenant`: Reassigns a subordinate user to another business/branch within the actor's tenant hierarchy (`UPDATE` audit log).
- `POST /api/v1/users/{id}/reset-password`: Resets a subordinate user's temporary password, clears lockouts, and revokes active refresh tokens (`UPDATE` audit log).
