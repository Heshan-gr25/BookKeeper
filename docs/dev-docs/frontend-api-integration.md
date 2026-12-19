# Frontend API Integration Guide (Next.js → Go API)

**Audience:** Kavishaka (Frontend Dev 1) & Shehan (Frontend Dev 2)  
**Base URL (Local):** `http://localhost:8080/api/v1` (`NEXT_PUBLIC_API_URL`)

> Active behavior is defined in [Authentication and Workflow Contracts](./auth-workflow-contracts.md).

---

## 1. Standard Headers & Error Format

- Send `Content-Type: application/json` on JSON `POST`/`PUT`/`PATCH` requests (1 MiB max body); multipart uploads must let the browser set the content type.
- Send `Authorization: Bearer <access_token>` on all protected endpoints.
- Send `X-Auth-Scope: workspace` or `admin` to select the matching refresh-cookie scope. The header does not determine the authenticated role.
- All errors return consistent JSON:
  ```json
  { "error": "human-readable message" }
  ```

### HTTP Status Codes to Handle in Frontend

| Status | Meaning | Recommended UI Action |
|---|---|---|
| `401` | Access token missing or expired (15m default) | For a request with a scoped access token, the shared client refreshes once using the matching HttpOnly cookie and retries once. If no token exists or refresh fails, it surfaces the error and clears that scope's in-memory token. |
| `402` | Tenant is unassigned, past due, expired, cancelled, suspended, or outside its billing period | Show read-only state and disable affected writes. Safe reads and billing renewal/payment-review routes remain available. |
| `403` | Missing RBAC permission, disallowed self-approval, or unavailable plan feature | Show permission/feature feedback; hide role-inaccessible items using `user.permissions`. |
| `409` | Duplicate email/domain or invalid approval state transition | Display inline validation error from `error`. |
| `429` | 5 failed login attempts (15-min lockout) | Show lockout countdown message on Login screen. |

---

## 2. Authentication & Session Flow

### Onboard Firm + Initial Admin (Product Owner Only) — `POST /api/v1/admin/firms`
*(Public self-registration is disabled. Product Owner signs in at `/admin` — local dev default: domain `platform`, `owner@bookkeeper.lk` / `Owner#2026!` — and calls `POST /api/v1/admin/firms` with Bearer token.)*
```json
// Request (Authorization: Bearer <product_owner_token>)
{
  "company_name": "Acme Lanka Pvt Ltd",
  "domain": "acme",
  "email": "admin@acme.lk",
  "password": "BookKeeper#2026"
}

// Response (201 Created)
{
  "tenant": {
    "id": "uuid",
    "type": "firm",
    "name": "Acme Lanka Pvt Ltd",
    "domain": "acme",
    "status": "active",
    "metadata": { "currency": "LKR", "vat_rate": 15.0 }
  },
  "user": {
    "id": "uuid",
    "tenant_id": "uuid",
    "email": "admin@acme.lk",
    "role": "firm_admin",
    "status": "active"
  }
}
```

### Login — `POST /api/v1/auth/login`
*(Works for both Firm Admins and child Branch staff using the Firm's `tenant_domain`.)*
```json
{ "tenant_domain": "acme", "email": "cashier@acme.lk", "password": "BookKeeper#2026" }
```
Returns the exact same shape as `Register` (`200 OK`).

### Refresh Token — `POST /api/v1/auth/refresh`

Send no request body. Include browser credentials and the selected
`X-Auth-Scope`; the server reads and rotates the corresponding HttpOnly cookie.
The response contains a new access token, not a refresh token. Keep access
tokens in memory, separately for workspace and admin scopes.

### Logout / Password Flows
- `POST /api/v1/auth/logout` → no request body; include credentials and `X-Auth-Scope` → `200 OK`
- `GET /api/v1/auth/me` (Bearer) → `{ "user": {...}, "tenant": {...} }`
- `POST /api/v1/auth/change-password` (Bearer) → `{ "current_password": "...", "new_password": "..." }`
- `POST /api/v1/auth/forgot-password` → `{ "tenant_domain": "acme", "email": "..." }` *(returns `dev_reset_token` in local dev)*
- `POST /api/v1/auth/reset-password` → `{ "token": "...", "new_password": "..." }`

Access tokens are held in memory only. Do not store access or refresh tokens in
`localStorage`, `sessionStorage`, or JSON refresh-token fields.

---

## 3. Company, Branch & Staff Management (Kavishaka)

- **List Firm/Business/Branch Tree:** `GET /api/v1/tenants` → `{ "tenants": [...] }`
- **Create Business or Branch:** `POST /api/v1/tenants`
  ```json
  { "type": "branch", "name": "Colombo Main Branch", "parent_id": "<optional-business-uuid>" }
  ```
- **Update Tenant Name / Metadata:** `PATCH /api/v1/tenants/{id}`
  ```json
  { "name": "Colombo Fort Branch", "metadata": { "vat_rate": 18.0 } }
  ```
- **Activate / Deactivate / Suspend Tenant:** `PATCH /api/v1/tenants/{id}/status` → `{ "status": "active" | "inactive" | "suspended" }`
- **List Users:** `GET /api/v1/users?tenant_id=<optional-branch-uuid>` → `{ "users": [...] }`
- **Create Staff User:** `POST /api/v1/users`
  ```json
  { "email": "acc@acme.lk", "password": "BookKeeper#2026", "role": "accountant", "tenant_id": "<optional-branch-uuid>" }
  ```
- **Update User Status / Role:**
  - `PATCH /api/v1/users/{id}/status` → `{ "status": "active" | "inactive" }`
  - `PATCH /api/v1/users/{id}/role` → `{ "role": "branch_admin" }`
- **Product Owner Backoffice (`firms:manage`):** `GET /api/v1/admin/firms`, `GET /api/v1/admin/users`

---

## 4. Approval Queue, Audit Logs & Subscriptions (Kavishaka)

### Approval Queue (`/api/v1/approvals`)
- The queue currently supports journal entries only. Approval request state and journal state are transitioned atomically.
- `GET /api/v1/approvals?state=pending_approval` → `{ "approvals": [...] }` (`journal:approve` and the `approval_workflow` entitlement required)
- `GET /api/v1/approvals/{id}` → single approval object
- `POST /api/v1/approvals` → `{ "entity_type": "journal_entry", "entity_id": "uuid", "summary": "Rent payment", "amount_lkr": "45000.00" }`
- `POST /api/v1/approvals/{id}/approve` *(no body; `403` if a submitter self-approves, except `firm_admin` and `product_owner`)*
- `POST /api/v1/approvals/{id}/reject` → `{ "reason": "Missing invoice reference" }`
- `POST /api/v1/approvals/{id}/resubmit` *(moves `rejected` → `pending_approval`)*
- `POST /api/v1/approvals/{id}/post` *(requires `journal:post` — `product_owner`, `firm_admin`, or `branch_admin`)*
- `POST /api/v1/approvals/{id}/cancel`
- Approval routes require the `approval_workflow` entitlement. A missing entitlement returns `403`; read-only subscription writes return `402`.

### Audit Logs (`/api/v1/audit-logs`)
- `GET /api/v1/audit-logs?event_type=AUTH.LOGIN&resource_type=users&limit=50&offset=0` → `{ "audit_logs": [...] }`
- **CSV Export:** `GET /api/v1/audit-logs?format=csv` → triggers `audit-logs.csv` download.

### Subscriptions (`/api/v1/subscriptions`)
- `GET /api/v1/subscriptions/current?tenant_id=<optional>` → returns subscription with **`read_only: boolean`**; no assigned subscription is returned as `404`.
- `PUT /api/v1/subscriptions` → `{ "plan": "professional", "period_days": 30, "tenant_id": "<optional>" }`
- `POST /api/v1/subscriptions/payments` → `{ "amount_lkr": "15000.00", "payment_method": "bank_transfer", "reference_number": "BOC-9921", "period_months": 1 }`
- `GET /api/v1/subscriptions/payments` → `{ "payments": [...] }`
- `GET /api/v1/subscriptions/expiring?days=7` → `{ "subscriptions": [...] }`
- `PATCH /api/v1/subscriptions/status` → `{ "status": "active" | "past_due" | "expired" | "cancelled" | "suspended" }`
- `approval_workflow` is disabled for `starter` and `standard`, enabled for `professional`, `business`, and `enterprise`. Missing/inactive plans fail closed.
- A `402` read-only state does not disable renewal and payment-review paths.
