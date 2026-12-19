# Book-Keeper: Audit Trail Design

## Overview

This document defines the audit trail system for Book-Keeper's multi-tenant SaaS accounting platform. The audit trail captures all significant user actions, data modifications, and system events to ensure compliance, security, and operational visibility.

---

## Investigating sign-ins and password resets

In **Admin → Audit log**, clear **My Activity** and enter the account email. Use the firm filter to include its businesses and branches. Search for `AUTH.LOGIN` to include failed attempts, or `PASSWORD_RESET` for requests, delivery failures, resets and administrator resets. A request identifies the account being recovered. It does not establish who requested it. For an administrator reset the actor is the administrator and the resource ID identifies the target user.

The platform endpoint `GET /api/v1/admin/audit-logs` requires `platform:audit:view` and a Product Owner identity in an owner tenant. Workspace clients continue using `GET /api/v1/audit-logs`. The platform endpoint accepts `actor`, `mine`, `firm`, `resource_type`, `event_type`, `status`, inclusive `from` and exclusive `until` timestamps. JSON uses `limit` (1–100), `offset` and `has_more`. CSV uses `format=csv` and returns the entire filtered result in UTC.

### Sign-in country estimates

By default the IP is the direct connection address and may identify a proxy. To record a country, set `AUDIT_LOCATION_PROXY_IP` to the exact address of a trusted immediate reverse proxy. Configure that proxy to replace both `X-Real-IP` and `X-Audit-Country` with the client address and a two-letter country code from its IP lookup. Strip incoming values even when lookup fails. Never trust a shared Docker gateway that forwards client-supplied headers. Leave the setting unset when this guarantee is unavailable.

The service stores country codes only for sign-in events. The admin filter `country=LK` also applies to CSV. A change compares the current estimate with the same account’s most recent earlier successful login with a known country. It is a review prompt only. Mobile networks and VPNs can affect the result. No GPS data is requested. No historical values are inferred.

 The user agent is self-reported. Older records may have neither. Invalid or expired reset tokens with no resolved account cannot be attributed to a tenant. Reset request and failure logging is best effort. Platform responses exclude event metadata and before/after snapshots.

## Audit Trail Requirements

### Regulatory Compliance

Book-Keeper operates under Sri Lankan accounting standards (LRS 1 to LRS 25) and must support:

- **LRS 1**: Record keeping requirements - all financial transactions must be auditable
- **LRS 17**: Internal control requirements - change logging and approval trails
- **Income Tax Ordinance**: Transaction traceability for tax audit purposes
- **Data Protection Act (DPA)**: User activity logging for security investigations

### Audit Scope

| Category | Events Logged | Retention |
|----------|---------------|-----------|
| **User Authentication** | Login, logout, password change, MFA | 2 years |
| **Data Creation** | Record creation, bulk imports | 10 years |
| **Data Modification** | Updates, edits, corrections | 10 years |
| **Data Deletion** | Soft deletes, hard deletes, reversals | 10 years |
| **Approval Actions** | Approve, reject, cancel | 10 years |
| **System Events** | Backups, migrations, errors | 2 years |
| **Security Events** | Failed logins, access denied, anomalies | 5 years |

---

## Audit Log Schema

### Core Structure

```json
{
  "id": "uuid-v4",
  "tenant_id": "uuid",
  "timestamp": "ISO8601 UTC",
  "event_type": "string",
  "actor_type": "user|system",
  "actor_id": "uuid|string",
  "actor_email": "string (masked)",
  "actor_role": "role_name",
  "resource_type": "table_name",
  "resource_id": "uuid|string",
  "action": "CREATE|READ|UPDATE|DELETE|APPROVE|CANCEL|POST|SUBMIT",
  "status": "success|failed|pending",
  "ip_address": "string",
  "user_agent": "string",
  "request_id": "uuid",
  "before": {
    // JSON snapshot before change (UPDATE only)
  },
  "after": {
    // JSON snapshot after change (UPDATE only)
  },
  "metadata": {
    // Additional context
  }
}
```

### Event Type Categories

| Prefix | Category | Examples |
|--------|----------|----------|
| `AUTH.` | Authentication | AUTH.LOGIN, AUTH.LOGOUT, AUTH.PASSWORD_CHANGE |
| `DATA.` | Data Operations | DATA.CREATE, DATA.UPDATE, DATA.DELETE |
| `BUS.` | Business Actions | BUS.APPROVE, BUS.CANCEL, BUS.POST |
| `INV.` | Invoicing | INV.CREATE, INV.SEND, INV.PAY |
| `REP.` | Reporting | REP.GENERATE, REP.EXPORT |
| `SYS.` | System Events | SYS.BACKUP, SYS.MIGRATION, SYS.ERROR |
| `SEC.` | Security | SEC.ACCESS_DENIED, SEC.FEATURED_ACCESS |

---

## Critical Audit Events

### Authentication Events

| Event | Conditions |
|-------|------------|
| `AUTH.LOGIN` | Successful login with tenant context |
| `AUTH.LOGIN_FAILED` | Invalid credentials, IP, or tenant |
| `AUTH.LOGOUT` | Explicit logout or token expiry |
| `AUTH.PASSWORD_CHANGE` | Password updated successfully |
| `AUTH.MFA_ENABLED` | 2FA enabled/disabled |
| `AUTH.TOKEN_REFRESH` | JWT/Refresh token refreshed |

### Journal Entry Events

| Event | Pre-conditions | Notes |
|-------|----------------|-------|
| `DATA.CREATE` | Accountant creates draft entry | Before: null, After: entry data |
| `BUS.SUBMIT` | Entry submitted for approval | Changes: state = pending_approval |
| `BUS.APPROVE` | Entry approved by authorized user | Entry locked from further edits |
| `BUS.POST` | Entry posted to ledger | Balances updated in real-time |
| `BUS.CANCEL` | Draft/approved entry cancelled | State = cancelled, no balance impact |
| `DATA.DELETE` | Entry removed (soft delete) | Marked deleted_at, recoverable |

### Invoice Events

| Event | Impact | Auditable Fields |
|-------|--------|------------------|
| `DATA.CREATE` | New draft created | customer_id, amount, due_date |
| `BUS.SEND` | Email sent to customer | invoice_number, sent_at |
| `INV.PAYMENT_PARTIAL` | Partial payment recorded | amount, payment_method |
| `INV.PAYMENT_FULL` | Invoice marked paid | total_paid, payment_reference |
| `DATA.CANCEL` | Invoice voided before posting | reason, voided_at |

### User Management Events

| Event | Actor | Target |
|-------|-------|--------|
| `USER.CREATE` | Admin/product_owner | New user account |
| `USER.UPDATE_ROLE` | Admin/firm_admin | Role change |
| `USER.UPDATE_EMAIL` | User (with verification) | Email change |
| `USER.DELETE` | Admin | User deactivated |

### Tenant Events

| Event | Description | Required Context |
|-------|-------------|------------------|
| `TENANT.CREATE` | New tenant registered | Company name, admin email, domain |
| `TENANT.UPDATE` | Settings changed | Updated fields |
| `TENANT.SUSPEND` | Access suspended | Reason, duration |
| `TENANT.DELETE` | Tenant terminated | Data export status |

---

## Audit Trail Implementation

### Database Table Design

```sql
CREATE TABLE audit_trails (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL,
    timestamp TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    event_type VARCHAR(50) NOT NULL,
    actor_type VARCHAR(20) NOT NULL,
    actor_id UUID,
    actor_email VARCHAR(255),
    actor_role VARCHAR(50),
    resource_type VARCHAR(100) NOT NULL,
    resource_id UUID,
    action VARCHAR(50) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'success',
    ip_address INET,
    user_agent TEXT,
    request_id UUID,
    before JSONB,
    after JSONB,
    metadata JSONB,

    INDEX idx_audit_tenant_timestamp (tenant_id, timestamp),
    INDEX idx_audit_event_type (event_type, timestamp),
    INDEX idx_audit_resource (resource_type, resource_id),
    INDEX idx_audit_actor (actor_id, timestamp)
);
```

### Write Strategy: Async Event Logging

```go
type AuditEvent struct {
    TenantID    uuid.UUID
    EventType   string
    ActorType   string
    ActorID     uuid.UUID
    ActorRole   string
    ResourceType string
    ResourceID  uuid.UUID
    Action      string
    Status      string
    Before      interface{}
    After       interface{}
    Metadata    map[string]interface{}
}

func (h *Handler) logAuditEvent(ctx context.Context, event AuditEvent) {
    go func() {
        auditRepo.Create(ctx, event)
    }()
}
```

### Read Strategy: Tenant-Scoped Queries

All audit queries enforce tenant isolation:

```sql
SELECT * FROM audit_trails
WHERE tenant_id = $1
  AND timestamp BETWEEN $2 AND $3
ORDER BY timestamp DESC
LIMIT $4 OFFSET $5;
```

---

## Data Change Tracking

### Before/After Snapshots

For UPDATE operations, capture granular changes:

```json
{
  "event_type": "DATA.UPDATE",
  "resource_type": "journal_entries",
  "resource_id": "je_123...",
  "before": {
    "description": "Office supplies - March",
    "status": "draft",
    "total_amount": 5000.00
  },
  "after": {
    "description": "Office supplies - Stationery March",
    "status": "pending_approval",
    "total_amount": 5000.00
  },
  "changed_fields": ["description", "status"]
}
```

### Delta Detection

For bulk updates, generate change set:

```go
func detectChanges(before, after interface{}) []string {
    // Use json comparison to find changed fields
    // Returns list of field paths that differ
}
```

---

## Audit Trail Retention Policy

### Automated Archival

```bash
#!/bin/bash
# Archive audit logs older than 2 years to cold storage

ARCHIVE_DATE=$(date -d "2 years ago" +%Y-%m-%d)

# Export to compressed file
psql -c "
COPY (
    SELECT * FROM audit_trails 
    WHERE timestamp < '$ARCHIVE_DATE'
) TO PROGRAM 'gzip > /var/backups/audit-${ARCHIVE_DATE}.gz'
"

# Move to S3 Glacier
aws s3 cp /var/backups/audit-${ARCHIVE_DATE}.gz \
    s3://bookkeeper-audit-archive/ \
    --storage-class GLACIER

# Delete archived records
psql -c "DELETE FROM audit_trails WHERE timestamp < '$ARCHIVE_DATE'"
```

### Retention Schedule

| Data Type | Active Storage | Cold Storage | Legal Hold |
|-----------|----------------|--------------|------------|
| User Actions | 2 years | 5 years (compressed) | Indefinite |
| Financial Data | 10 years | Archive | Indefinite |
| System Events | 2 years | 3 years | Indefinite |
| Debug Logs | 30 days | N/A | N/A |

---

## Security Controls for Audit Trail

### Access Control Matrix

| Role | Read Own Tenant | Read All Tenant | Modify | Export |
|------|-----------------|-----------------|--------|--------|
| Accountant | ✓ | ✗ | ✗ | ✗ |
| Admin | ✓ | ✗ | ✗ | Limited |
| Firm Admin | ✓ | ✓ | ✗ | With approval |
| Product Owner | ✓ | ✓ | ✗ | Full |

### Audit Trail for Audit Trail

```sql
-- System admin access is logged separately
CREATE TABLE audit_access_log (
    id UUID PRIMARY KEY,
    admin_id UUID,
    accessed_table VARCHAR(100),
    tenant_scope VARCHAR(50),
    purpose TEXT,
    approved_by UUID,
    approved_at TIMESTAMP WITH TIME ZONE,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

### Tamper Detection

```go
// HMAC signature for audit entries
func signEntry(entry AuditEvent) string {
    data, _ := json.Marshal(entry)
    return hmac.New(sha256.New, []byte(secretKey)).
           Sum(data)
}

// Verify signature during retrieval
func verifySignature(entry AuditEvent, signature string) bool {
    expected := signEntry(entry)
    return hmac.Equal([]byte(signature), []byte(expected))
}
```

---

## Query Patterns

### Security Investigation Query

```sql
-- Find all actions by suspect user in tenant
SELECT timestamp, event_type, resource_type, action, status
FROM audit_trails
WHERE tenant_id = 'tenant-uuid'
  AND actor_id = 'user-uuid'
  AND timestamp >= '2024-01-01'
ORDER BY timestamp DESC;
```

### Financial Audit Trail

```sql
-- Get all changes to specific journal entry
SELECT *
FROM audit_trails
WHERE resource_type = 'journal_entries'
  AND resource_id = 'je-entry-id'
ORDER BY timestamp;
```

### Compliance Report

```sql
-- Generate audit report for regulatory compliance
SELECT 
    event_type,
    COUNT(*) as count,
    MIN(timestamp) as first_occurrence,
    MAX(timestamp) as last_occurrence
FROM audit_trails
WHERE tenant_id = 'tenant-uuid'
  AND timestamp >= '2024-01-01'
GROUP BY event_type
ORDER BY event_type;
```

---

## Audit Trail API

### Export Endpoints

```http
GET /api/v1/audit/export?types=DATA.UPDATE,BUS.APPROVE&from=2024-01-01&to=2024-01-31&format=json
GET /api/v1/audit/export?format=csv&zip=true

POST /api/v1/audit/search
{
  "tenant_id": "uuid",
  "event_types": ["AUTH.LOGIN", "DATA.UPDATE"],
  "date_range": {"from": "2024-01-01", "to": "2024-01-31"},
  "actor_id": "uuid (optional)",
  "resource_type": "journal_entries"
}
```

### Response Format

```json
{
  "data": [
    {
      "id": "audit-1",
      "timestamp": "2024-01-15T10:30:00Z",
      "event_type": "DATA.UPDATE",
      "actor": {
        "id": "user-1",
        "email": "a***@company.lk",
        "role": "accountant"
      },
      "action": "Updated journal entry description",
      "resource": {
        "type": "journal_entries",
        "id": "je-123"
      },
      "change_summary": {
        "fields": ["description"],
        "before": "Office supplies - March",
        "after": "Office supplies - Stationery March"
      }
    }
  ],
  "total": 1,
  "exported_at": "2024-01-15T10:35:00Z"
}
```

---

## Monitoring & Alerting

### Audit Trail Health Checks

```yaml
# Prometheus alerts
- alert: AuditTrailWriteFailure
  expr: rate(audit_trail_write_errors[5m]) > 0
  for: 1m
  labels:
    severity: critical
  annotations:
    summary: "Audit trail write failures detected"

- alert: AuditTrailMissingTenantContext
  expr: rate(audit_missing_tenant[5m]) > 0
  for: 1m
  labels:
    severity: warning
  annotations:
    summary: "Audit events missing tenant context"
```

### Anomaly Detection

```sql
-- Detect unusual access patterns
WITH user_actions AS (
    SELECT 
        actor_id,
        actor_email,
        DATE_TRUNC('hour', timestamp) as hour,
        COUNT(*) as actions
    FROM audit_trails
    WHERE timestamp >= NOW() - INTERVAL '24 hours'
    GROUP BY actor_id, actor_email, hour
)
SELECT 
    actor_id,
    actor_email,
    hour,
    actions,
    AVG(actions) OVER (PARTITION BY actor_id) as avg_hourly
FROM user_actions
WHERE actions > 3 * avg_hourly  -- 3x normal rate
ORDER BY actions DESC;
```

---

## Audit Trail Testing

### Validation Tests

```go
func TestAuditTrail_CoversAllCriticalEvents(t *testing.T) {
    criticalEvents := []string{
        "DATA.CREATE", "DATA.UPDATE", "DATA.DELETE",
        "BUS.APPROVE", "BUS.CANCEL", "BUS.POST",
        "AUTH.LOGIN", "AUTH.LOGIN_FAILED",
        "USER.CREATE", "USER.UPDATE_ROLE",
    }

    for _, event := range criticalEvents {
        t.Run(event, func(t *testing.T) {
            exists := checkAuditDefinitionExists(event)
            assert.True(t, exists, "Missing audit definition for %s", event)
        })
    }
}

func TestAuditTrail_TenantIsolation(t *testing.T) {
    // Create audit events in tenant A
    // Query from tenant B
    // Verify no data returned
}
```

### Performance Testing

```go
func BenchmarkAuditTrail_Write(b *testing.B) {
    event := AuditEvent{
        TenantID:    uuid.New(),
        EventType:   "DATA.UPDATE",
        ActorType:   "user",
        ActorID:     uuid.New(),
        ResourceType: "journal_entries",
        ResourceID:  uuid.New(),
        Action:      "Update description",
        Status:      "success",
    }

    b.ResetTimer()
    for i := 0; i < b.N; i++ {
        auditRepo.Create(context.Background(), event)
    }
}
```

---

## Recovery & Forensics

### Point-in-Time Recovery

```sql
-- Retrieve audit record at specific timestamp
SELECT * FROM audit_trails
WHERE tenant_id = 'uuid'
  AND timestamp <= '2024-01-15 10:30:00'
ORDER BY timestamp DESC
LIMIT 1;
```

### Rollback Scenario

When a user requests data correction:

```
1. Find the audit record for original entry
2. Review all dependent transactions
3. Create reversal entry
4. Create corrected entry
5. Update audit trail with reversal context
```

---

## References

- Security Framework: ../04.Development-Contracts/security.md
- Data Validation: ../04.Development-Contracts/data-validation.md
- Error Handling: ../04.Development-Contracts/error-handling.md
- Subscription Lifecycle: subscription-lifecycle.md