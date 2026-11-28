# Book-Keeper: Login & Authentication

## Overview

This document describes the login and authentication flow for Book-Keeper, a multi-tenant SaaS accounting platform for Sri Lanka.

---

## Authentication Flow

### 1. User Registration

**Endpoint:** `POST /auth/register`

**Flow:**
1. Client submits registration data with company details and admin credentials
2. API validates:
   - Email format and availability
   - Domain uniqueness
   - Password complexity (min 8 chars, uppercase, lowercase, number, special char)
   - Company name length
3. System creates tenant record with default settings (LKR currency, 15% VAT rate)
4. Creates admin user with `product_owner` role
5. Sends verification email with token
6. Returns verification token to client

**Response (201 Created):**
```json
{
  "tenant": {
    "id": "uuid-v4",
    "name": "Company Name",
    "domain": "company",
    "type": "firm",
    "status": "active",
    "created_at": "2024-01-15T10:30:00Z"
  },
  "user": {
    "id": "uuid-v4",
    "email": "admin@company.com",
    "role": "product_owner",
    "status": "pending"
  },
  "verification_token": "verification-token-string"
}
```

### 2. Email Verification

**Endpoint:** `POST /auth/verify`

**Flow:**
1. User clicks email verification link
2. Client submits verification token
3. API validates token and expiration
4. Updates user status to `verified`
5. Returns success message

**Response (200 OK):**
```json
{
  "status": "verified",
  "message": "Email verified successfully"
}
```

### 3. Login

**Endpoint:** `POST /auth/login`

**Request:**
```json
{
  "email": "admin@company.com",
  "password": "SecurePassword123!",
  "tenant_domain": "company-bookkeeper"  // subdomain
}
```

**Flow:**
1. API validates request payload
2. Looks up tenant by domain
3. Authenticates user with bcrypt password verification
4. Checks tenant is active
5. Generates JWT access token (RS256, 24h expiry)
6. Generates refresh token (30 days, one-time use)
7. Sets tenant context in session
8. Returns tokens

**Response (200 OK):**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "Bearer",
  "expires_in": 86400,
  "user": {
    "id": "uuid-v4",
    "email": "admin@company.com",
    "tenant_id": "uuid-v4",
    "role": "product_owner",
    "permissions": ["read", "write", "approve"]
  },
  "tenant": {
    "id": "uuid-v4",
    "name": "Company Name",
    "currency": "LKR",
    "tax_rate": 15.0
  }
}
```

---

## Token Management

### Token Types

**Access Token:**
- Algorithm: RS256 (asymmetric signing)
- Expiration: 24 hours
- Contains claims: `tenant_id`, `user_id`, `role`, `permissions`, `exp`, `iat`, `jti`

**Refresh Token:**
- Expiration: 30 days
- Stored in database with revocation support
- One-time use: deleted after each use

### JWT Claims Structure

```json
{
  "tenant_id": "uuid-v4",
  "user_id": "uuid-v4",
  "role": "accountant",
  "permissions": ["journal:post", "invoice:create", "report:view"],
  "exp": 1705382400,
  "iat": 1705296000,
  "jti": "unique-token-id"
}
```

### Token Validation

On each request:
1. Extract Bearer token from Authorization header
2. Verify signature with public key
3. Check expiration (`exp` claim)
4. Validate `tenant_id` and `user_id`
5. Set session context: `app.tenant_id`, `app.user_id`, `app.user_role`

---

## Session Management

### Session Context

Tenant isolation is enforced via PostgreSQL session variables:

```go
// Set on each authenticated request
db.ExecContext(ctx, "SET app.tenant_id = $1", tenantID)
db.ExecContext(ctx, "SET app.user_id = $1", userID)
db.ExecContext(ctx, "SET app.user_role = $1", userRole)
```

### Row-Level Security Policies

All tenant-scoped tables enforce RLS:

```sql
CREATE POLICY tenant_isolation ON journal_entries
  USING (tenant_id = current_setting('app.tenant_id')::UUID)
  WITH CHECK (tenant_id = current_setting('app.tenant_id')::UUID);
```

---

## Logout

**Endpoint:** `POST /auth/logout`

**Flow:**
1. Valid JWT access token required
2. Invalidate current access token (via token blacklist)
3. Delete associated refresh token
4. Clear session state
5. Return success message

**Response (200 OK):**
```json
{
  "status": "logged_out",
  "message": "Session terminated successfully"
}
```

---

## Password Management

### Password Requirements

- Minimum length: 8 characters
- Must include at least:
  - One uppercase letter
  - One lowercase letter
  - One number
  - One special character
- Hashed with bcrypt cost factor 12

### Password Reset Flow

1. **Request Reset** (`POST /auth/request-password-reset`):
   - User provides email
   - System generates reset token (24h expiry)
   - Sends email with reset link
   - Generic response to prevent enumeration

2. **Reset Password** (`POST /auth/reset-password`):
   - User provides token and new password
   - Token validation and expiry check
   - Password validation and hashing
   - Update user password
   - Invalidate all other sessions for user

---

## Rate Limiting & Security

### Login Rate Limiting

- **Threshold:** 5 failed attempts
- **Lockout Duration:** 15 minutes
- **Enforcement:** Per IP + per tenant + per email combination

**Error Response (429 Too Many Requests):**
```json
{
  "error": "RATE_LIMITED",
  "message": "Too many failed login attempts. Please try again in 15 minutes.",
  "details": {
    "retry_after_seconds": 900,
    "reason": "brute_force_protection",
    "attempts_remaining": 0
  }
}
```

### Token Security

- Access tokens are stateless (JWT verification only)
- Refresh tokens enable revocation
- Token introspection endpoint for validation
- `jti` (JWT ID) for token tracking and revocation

---

## Error Scenarios

### Invalid Credentials

**Response (401 Unauthorized):**
```json
{
  "error": "INVALID_CREDENTIALS",
  "message": "Invalid email or password"
}
```

Note: Generic message prevents user enumeration.

### Tenant Not Found

**Response (404 Not Found):**
```json
{
  "error": "TENANT_NOT_FOUND",
  "message": "Tenant not found or inactive"
}
```

### Account Locked

**Response (401 Unauthorized with lockout info):**
```json
{
  "error": "ACCOUNT_LOCKED",
  "message": "Account temporarily locked due to too many failed login attempts",
  "details": {
    "locked_until": "2024-01-15T10:15:00Z",
    "reason": "brute_force_protection"
  }
}
```

---

## Multi-Factor Authentication (Future)

When MFA is enabled:

**Response (401 with MFA required):**
```json
{
  "error": "MFA_REQUIRED",
  "message": "Multi-factor authentication required",
  "details": {
    "mfa_method": "totp",
    "user_id": "uuid-v4"
  }
}
```

Client flow:
1. Collect TOTP code from user
2. Submit to `POST /auth/login-mfa`
3. Verify TOTP and return tokens

---

## Passwordless/SSO (Future)

For enterprise tenants:

1. **Initiate SSO** (`GET /auth/sso/initiate`):
   - Redirect to Identity Provider
   - OIDC/OAuth2 flow

2. **Handle Callback** (`GET /auth/sso/callback`):
   - Receive ID token from IdP
   - Map to Book-Keeper user
   - Create session

---

## Security Considerations

### Token Storage

**Client Responsibilities:**
- Store access tokens in memory (not localStorage)
- Use HttpOnly, Secure cookies for refresh tokens
- Never expose tokens in URLs or logs

### Token Rotation

- Access tokens: No rotation (stateless)
- Refresh tokens: Rotate on each use
- Invalid rotation attempts: Re-authentication required

### Session Hijacking Prevention

- Short-lived access tokens (24h)
- HTTPS-only communication
- Secure cookie attributes
- IP binding (optional for high-security tenants)

---

## References

- OpenAPI spec: [openapi.yaml](./openapi.yaml)
- API documentation: [api-documentation.md](./api-documentation.md)
- Security design: [security.md](./security.md)
- Error handling: [error-handling.md](./error-handling.md)