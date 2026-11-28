# Book-Keeper: Error Handling

## Overview

This document defines the error handling strategy for the Book-Keeper API, ensuring consistent error responses that are secure, informative for debugging, and do not expose sensitive system information.

---

## Error Response Format

All error responses follow a standardized JSON format:

```json
{
  "error": "ERROR_CODE",
  "message": "Human readable error message",
  "details": {
    "field": "description of validation error",
    "value": "provided_value"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Response Headers

- `X-Request-ID`: Unique identifier for the request (for tracing)
- `X-RateLimit-*` (when rate limited): Rate limit status headers

---

## HTTP Status Codes

| Range | Meaning | Usage |
|-------|---------|-------|
| 2xx | Success | Operation completed successfully |
| 4xx | Client Error | Invalid request, authentication issue, or permission problem |
| 5xx | Server Error | Unexpected server-side failure |

---

## Error Codes Reference

| Code | HTTP Status | Description |
|------|-------------|-------------|
| `VALIDATION_ERROR` | 400 | Request validation failed |
| `UNAUTHORIZED` | 401 | Invalid or missing authentication |
| `TOKEN_EXPIRED` | 401 | JWT token has expired |
| `ACCESS_REVOKED` | 401 | Refresh token has been revoked |
| `FORBIDDEN` | 403 | Insufficient permissions |
| `RESOURCE_NOT_FOUND` | 404 | Requested resource does not exist |
| `TENANT_NOT_FOUND` | 404 | Tenant subdomain not registered |
| `CONFLICT` | 409 | Resource already exists or state conflict |
| `BUSINESS_RULE_VIOLATION` | 422 | Business constraint violated |
| `RATE_LIMITED` | 429 | Too many requests |
| `INTERNAL_ERROR` | 500 | Unexpected server error |
| `SERVICE_UNAVAILABLE` | 503 | External service unavailable |

---

## Authentication Errors

### Login Failure

**Endpoint:** `POST /auth/login`

**Error Response (401 Unauthorized):**
```json
{
  "error": "UNAUTHORIZED",
  "message": "Invalid email or password",
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

**Rate Limited Response (429 Too Many Requests):**
```json
{
  "error": "RATE_LIMITED",
  "message": "Too many login attempts. Please try again later.",
  "details": {
    "retry_after_seconds": 900,
    "reason": "brute_force_protection"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Token Validation Failure

**Error Response (401 Unauthorized):**
```json
{
  "error": "TOKEN_EXPIRED",
  "message": "Authentication token has expired",
  "details": {
    "expired_at": "2024-01-15T09:00:00Z"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Invalid Token Format

**Error Response (401 Unauthorized):**
```json
{
  "error": "UNAUTHORIZED",
  "message": "Invalid authentication token format",
  "details": {
    "provided_token_prefix": "BEARER"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Login Flow Error Handling

### Registration Errors

**Email Already Registered:**
```json
{
  "error": "CONFLICT",
  "message": "Email address is already registered",
  "details": {
    "field": "admin_email",
    "value": "existing@example.com"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

**Domain Already Taken:**
```json
{
  "error": "CONFLICT",
  "message": "Domain is already registered",
  "details": {
    "field": "domain",
    "value": "existing-domain"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

**Validation Error:**
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "details": {
    "password": "Must be at least 8 characters with uppercase, lowercase, number, and special character",
    "domain": "Must be 3-50 characters, lowercase alphanumeric and hyphens only"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Email Verification Errors

**Invalid or Expired Token:**
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Invalid or expired verification token",
  "details": {
    "reason": "token_expired"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

**Already Verified:**
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Email is already verified",
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Password Management Errors

### Password Reset Request

**Rate Limited (to prevent enumeration):**
```json
{
  "error": "VALIDATION_ERROR",
  "message": "If the email exists and a reset is not pending, a reset link will be sent",
  "details": {
    "rate_limited": true
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Invalid Reset Token
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Invalid or expired password reset token",
  "details": {
    "reason": "token_invalid_or_expired"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Password Policy Violation
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Password does not meet security requirements",
  "details": {
    "password": "Must be at least 8 characters, include uppercase, lowercase, number, and special character"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Resource Not Found Errors

### Generic Not Found
```json
{
  "error": "RESOURCE_NOT_FOUND",
  "message": "The requested resource was not found",
  "details": {
    "resource_type": "journal_entry",
    "resource_id": "uuid-v4"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Tenant Not Found (during login)
**Endpoint:** `POST /auth/login`

```json
{
  "error": "TENANT_NOT_FOUND",
  "message": "Tenant not found or inactive",
  "details": {
    "domain": "nonexistent-bookkeeper"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Authorization Errors

### Insufficient Permissions
```json
{
  "error": "FORBIDDEN",
  "message": "You do not have permission to access this resource",
  "details": {
    "required_permission": "journal:post",
    "user_role": "cashier"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Role Required Violation
```json
{
  "error": "FORBIDDEN",
  "message": "This action requires accountant role or higher",
  "details": {
    "endpoint": "POST /journal-entries/{entryId}/approve",
    "user_role": "viewer"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Business Rule Violations

### Unbalanced Journal Entry
```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Journal entry must be balanced",
  "details": {
    "total_debits": 5000.00,
    "total_credits": 4500.00,
    "difference": 500.00
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Invalid State Transition
```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Cannot cancel a posted journal entry",
  "details": {
    "current_state": "posted"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Invoice Already Closed
```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Cannot modify a posted journal entry",
  "details": {
    "entry_state": "posted",
    "allowed_states": ["draft", "pending_approval"]
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Overdue Approval
```json
{
  "error": "BUSINESS_RULE_VIOLATION",
  "message": "Journal entry requires approval before posting",
  "details": {
    "entry_id": "uuid-v4",
    "current_state": "draft"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Validation Errors

### Request Body Validation
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "details": {
    "email": "Must be a valid email address",
    "company_name": "Must be between 2 and 100 characters"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Field Validation Examples

**Account Creation:**
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Account code must be unique within tenant",
  "details": {
    "account_code": "1000",
    "already_exists_for_account_type": "asset"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

**Invoice Creation:**
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Customer has exceeded credit limit",
  "details": {
    "credit_limit": 500000.00,
    "current_outstanding": 475000.00,
    "proposed_total": 86250.00,
    "available_credit": 25000.00
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Rate Limiting Errors

### API Rate Limit Exceeded
```json
{
  "error": "RATE_LIMITED",
  "message": "Too many requests. Please slow down.",
  "details": {
    "limit": 300,
    "window": "minute",
    "retry_after_seconds": 45
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Response Headers on Rate Limited Requests
```
HTTP/1.1 429 Too Many Requests
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1640995245
Retry-After: 45
```

---

## Server Error Handling

### Internal Server Error
```json
{
  "error": "INTERNAL_ERROR",
  "message": "An unexpected error occurred. Our team has been notified.",
  "details": {
    "error_id": "uuid-v4"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Service Unavailable
```json
{
  "error": "SERVICE_UNAVAILABLE",
  "message": "An external service is temporarily unavailable. Please try again later.",
  "details": {
    "service": "tax_authority_api",
    "retry_after_seconds": 120
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Login Error Handling Details

### Failed Login Tracking

Failed login attempts are tracked per:
- IP address
- Email/username combination
- Tenant

After 5 failed attempts:
- Account is temporarily locked for 15 minutes
- User receives notification email (if provided)
- Event logged in audit trail

### Brute Force Protection

```json
{
  "error": "RATE_LIMITED",
  "message": "Too many failed login attempts. Please try again in 15 minutes.",
  "details": {
    "retry_after_seconds": 900,
    "reason": "brute_force_protection",
    "attempts_remaining": 0
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

### Multi-Factor Authentication Required

For users with MFA enabled and failed password:
```json
{
  "error": "UNAUTHORIZED",
  "message": "Invalid credentials",
  "details": {
    "mfa_required": true,
    "mfa_method": "totp"
  },
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

---

## Security Considerations

### Information Disclosure Prevention

Error messages should:
- Never expose password hashes or internal identifiers
- Never reveal whether an email exists in the system
- Use generic messages for authentication failures

**Example - Password Reset:**
```json
{
  "error": "VALIDATION_ERROR",
  "message": "If the email exists and a reset is not pending, a reset link will be sent"
}
```

This prevents user enumeration attacks while still providing useful feedback.

### Debug Mode

In development environment only:
- Stack traces may be included in `details` field
- Additional context about internal errors
- Never enabled in production

---

## Error Logging

All errors are logged with:
- Request ID for tracing
- Timestamp (ISO 8601 with timezone)
- Error code and message
- Request context (IP, user agent, tenant)
- Sanitized request details

### Audit Trail Events

| Event Type | Fields |
|------------|--------|
| `auth.login.failed` | request_id, ip_address, tenant_id, email_attempted |
| `auth.login.success` | request_id, ip_address, user_id, tenant_id, method |
| `rate_limit.exceeded` | request_id, endpoint, ip_address, rate_limit_type |

---

## Client-Side Error Handling Guidelines

When consuming the API, clients should:

1. **Parse Error Response Structure:**
```javascript
try {
  const response = await fetch('/api/v1/endpoint', options);
  if (!response.ok) {
    const error = await response.json();
    console.error('API Error:', error.error, error.message);
  }
} catch (e) {
  console.error('Network error:', e);
}
```

2. **Handle Specific Error Codes:**
```javascript
switch (error.error) {
  case 'TOKEN_EXPIRED':
    // Redirect to re-authentication
    refreshAccessToken();
    break;
  case 'RATE_LIMITED':
    // Implement backoff
    setTimeout(() => retry(), error.details.retry_after_seconds * 1000);
    break;
  case 'VALIDATION_ERROR':
    // Show field-specific errors
    displayValidationErrors(error.details);
    break;
}
```

3. **Implement Retry Logic with Backoff** for 5xx errors:
```javascript
const maxRetries = 3;
const retryWithBackoff = async (fn, retries = 0) => {
  try {
    return await fn();
  } catch (error) {
    if (retries >= maxRetries || !isRetryable(error)) throw error;
    const delay = Math.pow(2, retries) * 1000;
    await sleep(delay);
    return retryWithBackoff(fn, retries + 1);
  }
};
```

4. **Use Request ID for Support:**
Always include the `X-Request-ID` / `request_id` when reporting issues.

---

## References

- OpenAPI spec: [openapi.yaml](./openapi.yaml)
- API documentation: [api-documentation.md](./api-documentation.md)
- Security design: [security.md](./security.md)