# Authentication and Workflow Contracts

**Status:** Active development contract for the current API and web client.

This document records behavior verified in the Go API and Next.js client. It
does not replace the frozen specifications under `docs/01.*`–`docs/06.*`.
Update this contract and the linked development guides when implementation
changes.

## Authorization and roles

The tenant tree is **Firm → Business → Branch**. The Product Owner is a
platform-level role. API authorization uses the authenticated token identity,
the role's permission set, and tenant-scoped queries; `X-Auth-Scope` only
selects the workspace or admin refresh cookie.

| Role | Rank | Tenant scope | Permissions |
|---|---:|---|---|
| `product_owner` | 100 | Platform | `firms:manage`, `businesses:manage`, `branches:manage`, `users:manage`, `journal:write`, `journal:approve`, `journal:post`, `reports:view`, `audit:view`, `settings:manage`, `subscription:manage` |
| `firm_admin` | 80 | Firm and descendants | `businesses:manage`, `branches:manage`, `users:manage`, `journal:write`, `journal:approve`, `journal:post`, `reports:view`, `audit:view`, `subscription:manage` |
| `business_owner` | 70 | Business and descendants | `branches:manage`, `users:manage`, `journal:approve`, `reports:view`, `audit:view` |
| `branch_admin` | 60 | Branch | `users:manage`, `journal:write`, `journal:approve`, `journal:post`, `cashbook:write`, `sales:write`, `bank:reconcile`, `pettycash:manage`, `reports:view`, `audit:view`, `settings:manage` |
| `accountant` | 40 | Assigned tenant | `journal:write`, `journal:approve`, `cashbook:write`, `sales:write`, `bank:reconcile`, `pettycash:manage`, `reports:view` |
| `cashier` | 20 | Assigned tenant | `cashbook:write` |
| `salesperson` | 20 | Assigned tenant | `sales:write` |
| `viewer` | 10 | Assigned tenant | `reports:view` |

User-management operations may target only the actor's tenant or a verified
descendant, and role assignment requires a strictly lower rank than the actor.
Child tenant creation is limited to Firm → Business and Business → Branch.

Submitters cannot approve their own journal request unless their role is
`firm_admin` or `product_owner`. Posting requires `journal:post`; accountants
may approve but do not receive that permission.

## Authentication and token handling

- Access tokens are RS256 JWTs with a 15-minute default lifetime, configurable
  with `JWT_ACCESS_TTL_MINUTES`.
- Login and refresh responses contain the access token; the refresh token is
  not included in JSON. The server sets a rotating, 30-day refresh token in an
  HttpOnly cookie.
- Workspace and admin refresh cookies are separate. Cookies use the
  `/api/v1/auth` path, `SameSite=Lax`, and `Secure` on HTTPS.
- The client keeps access tokens in memory, separately by scope. It does not
  persist refresh tokens or access tokens in browser storage.
- Protected requests send `X-Auth-Scope: workspace` or `admin`. Refresh and
  logout requests include credentials and send no refresh-token request body.
  The scope header selects a cookie; it does not grant authorization.
- On a 401, the API client attempts one refresh for the selected scope and
  retries the request once. If refresh fails, that scope's in-memory access
  token is cleared and the original API error is surfaced with its status and
  parsed details.
- Logout of a known refresh token revokes it and records `AUTH.LOGOUT` in the
  same tenant transaction. An absent or unknown token is an idempotent no-op.
  Password changes revoke active refresh sessions.

## Approval workflow and ledger state

The approval queue currently supports **journal entries only**. The journal
entry is the accounting source of truth; `approval_requests` represents its
queue state. Submit, approve, reject, resubmit, cancel, and post transitions
update the queue and journal together in a tenant transaction. The matching
audit event is written in that transaction as well.

Only posted journal entries affect the general ledger. A posted entry is
immutable; correct it with a reversing entry. A failed or unsupported workflow
transition returns an API error and must not be shown as successful.

## Audit logs

General audit access is restricted to Product Owner, Firm Administrator, Business Owner, and Branch Admin. Accountant, Cashier, Salesperson, and Viewer are excluded, including through branch permission overrides. See [Audit access policy](./audit-access-policy.md).

- `GET /api/v1/audit-logs` requires `audit:view`, includes events for the
  authenticated tenant and its descendants, and supports the same
  authorization for JSON and `?format=csv`. Product Owner scope includes the
  platform tenant hierarchy.
- Audit action values use uppercase verbs such as `CREATE`, `UPDATE`,
  `APPROVE`, `POST`, `CANCEL`, `LOGIN`, and `LOGOUT`.
- Successful critical state changes must surface audit persistence failures
  rather than report an unaudited success. Journal creation, journal workflow
  transitions, single-session logout, user creation/status/role changes, and
  subscription plan, payment, and status mutations append their audit events
  atomically with the state change; an audit failure rolls back the mutation.
  Role changes revoke the user's outstanding refresh tokens in that same
  transaction.
- Failed-login and failed-MFA audit events are best-effort in the current
  implementation; their absence does not prove that no failed attempt
  occurred.

## Subscription access

The `approval_workflow` entitlement is false for `starter` and `standard`,
and true for `professional`, `business`, and `enterprise`. Missing or inactive
plans fail closed. The backend checks entitlements independently from
subscription write access.

| Condition | API behavior |
|---|---|
| Missing, past-due, expired, cancelled, suspended, or out-of-period subscription | Non-feature-gated read methods remain available; tenant writes return `402 Payment Required`. |
| Approval workflow is not enabled for the effective plan | Approval reads and writes return `403 Forbidden`. |
| Required RBAC permission is missing | The request returns `403 Forbidden`. |
| Subscription renewal or payment review | Billing routes remain available while tenant writes are read-only. |

The Product Owner is exempt from the active-subscription write middleware.
Frontend access state must preserve the distinction between read-only (`402`)
and feature/permission denial (`403`), disable affected workflow actions, and
show request failures instead of substituting empty data.

## Related development guides

- [Frontend API integration](./frontend-api-integration.md)
- [Four-tier role hierarchy](./four-tier-role-hierarchy.md)
- [Spec-vs-implementation log](./spec-vs-implementation.md)
