# Frontend API Integration Guide (Next.js → Go API)

**Audience:** Kavishaka (Frontend Dev 1) & Shehan (Frontend Dev 2)  
**Base URL (Local):** `http://localhost:8080/api/v1` (`NEXT_PUBLIC_API_URL`)

---

## 1. Standard Headers & Error Format

- Send `Content-Type: application/json` on all `POST`/`PUT`/`PATCH` requests (1 MiB max body).
- Send `Authorization: Bearer <access_token>` on all protected endpoints.
- All errors return consistent JSON:
  ```json
  { "error": "human-readable message" }
  ```

### HTTP Status Codes to Handle in Frontend

| Status | Meaning | Recommended UI Action |
|---|---|---|
| `401` | Access token missing or expired (15m) | Call `POST /api/v1/auth/refresh` once; if refresh fails, redirect to `/login`. |
| `402` | Branch subscription expired/suspended | Show **"Subscription Expired — Read-Only Mode"** banner and disable Create/Edit/Submit buttons (`GET` still works). |
| `403` | Missing RBAC permission, role escalation, or self-approval | Show permission denied toast; hide unauthorized menu items using `user.permissions`. |
| `409` | Duplicate email/domain or invalid approval state transition | Display inline validation error from `error`. |
| `429` | 5 failed login attempts (15-min lockout) | Show lockout countdown message on Login screen. |

---

## 2. Authentication & Session Flow

### Register Firm + Initial Admin — `POST /api/v1/auth/register`
```json
// Request
{
  "company_name": "Acme Lanka Pvt Ltd",
  "domain": "acme",
  "email": "admin@acme.lk",
  "password": "BookKeeper#2026"
}

// Response (201 Created)
{
  "access_token": "eyJhbGciOiJSUzI1NiIs...",
  "refresh_token": "opaque-base64url-token",
  "token_type": "Bearer",
  "expires_in": 900,
  "user": {
    "id": "uuid",
    "tenant_id": "uuid",
    "email": "admin@acme.lk",
    "role": "firm_admin",
    "status": "active",
    "permissions": ["businesses:manage", "branches:manage", "users:manage", "journal:approve", "reports:view", "audit:view", "subscription:manage"]
  },
  "tenant": {
    "id": "uuid",
    "type": "firm",
    "name": "Acme Lanka Pvt Ltd",
    "domain": "acme",
    "status": "active",
    "metadata": { "currency": "LKR", "vat_rate": 15.0 }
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
```json
{ "refresh_token": "<current_refresh_token>" }
```
Returns a **new** `access_token` + **new** `refresh_token` (old token is immediately revoked; always replace both in client storage).

### Logout / Password Flows
- `POST /api/v1/auth/logout` → `{ "refresh_token": "..." }` → `200 OK`
- `GET /api/v1/auth/me` (Bearer) → `{ "user": {...}, "tenant": {...} }`
- `POST /api/v1/auth/change-password` (Bearer) → `{ "current_password": "...", "new_password": "..." }`
- `POST /api/v1/auth/forgot-password` → `{ "tenant_domain": "acme", "email": "..." }` *(returns `dev_reset_token` in local dev)*
- `POST /api/v1/auth/reset-password` → `{ "token": "...", "new_password": "..." }`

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
- `GET /api/v1/approvals?state=pending_approval` → `{ "approvals": [...] }`
- `GET /api/v1/approvals/{id}` → single approval object
- `POST /api/v1/approvals` → `{ "entity_type": "journal_entry", "entity_id": "uuid", "summary": "Rent payment", "amount_lkr": "45000.00" }`
- `POST /api/v1/approvals/{id}/approve` *(no body; `403` if submitter tries to self-approve)*
- `POST /api/v1/approvals/{id}/reject` → `{ "reason": "Missing invoice reference" }`
- `POST /api/v1/approvals/{id}/resubmit` *(moves `rejected` → `pending_approval`)*
- `POST /api/v1/approvals/{id}/post` *(requires `journal:post` — `branch_admin`)*
- `POST /api/v1/approvals/{id}/cancel`

### Audit Logs (`/api/v1/audit-logs`)
- `GET /api/v1/audit-logs?event_type=AUTH.LOGIN&resource_type=users&limit=50&offset=0` → `{ "audit_logs": [...] }`
- **CSV Export:** `GET /api/v1/audit-logs?format=csv` → triggers `audit-logs.csv` download.

### Subscriptions (`/api/v1/subscriptions`)
- `GET /api/v1/subscriptions/current?tenant_id=<optional>` → returns subscription with **`read_only: boolean`**
- `PUT /api/v1/subscriptions` → `{ "plan": "professional", "period_days": 30, "tenant_id": "<optional>" }`
- `POST /api/v1/subscriptions/payments` → `{ "amount_lkr": "15000.00", "payment_method": "bank_transfer", "reference_number": "BOC-9921", "period_months": 1 }`
- `GET /api/v1/subscriptions/payments` → `{ "payments": [...] }`
- `GET /api/v1/subscriptions/expiring?days=7` → `{ "subscriptions": [...] }`
- `PATCH /api/v1/subscriptions/status` → `{ "status": "active" | "past_due" | "expired" | "cancelled" | "suspended" }`
