# Book-Keeper: Security Design

## Overview

This document describes the security architecture for Book-Keeper, a multi-tenant SaaS accounting platform for Sri Lanka. Security is designed as a defense-in-depth system with multiple layers of protection.

---

## Threat Model

### Trust Boundaries

| Boundary | Inside | Outside |
|----------|--------|-----------|
| Database | Application servers, Admins | Application users, External systems |
| Application | Authenticated users | Unauthenticated users, API consumers |
| Tenant | Single tenant data | Other tenants, System |
| API | API clients | End users, Internal systems |

### Threat Actors & Attack Vectors

| Actor | Motivation | Attack Vector | Impact |
|-------|------------|-----------------|--------|
| Malicious Tenant | Data extraction | SQL injection, API abuse | Cross-tenant data access |
| Compromised User | Financial fraud | Auth token theft, journal manipulation | Unauthorized transactions |
| External Attacker | System access | Brute force, XSS, CSRF | Account takeover |
| Insider | Data exfiltration | Query manipulation, export abuse | Sensitive data theft |
| API Consumer | Service disruption | DDoS, quota abuse | Service unavailability |

---

## Security Controls by Layer

### 1. Network Security

#### API Gateway Protection
- Rate limiting: 60-1000 requests/minute based on tier
- DDoS protection via cloud provider infrastructure
- IP allowlisting for admin access (optional)

#### TLS Configuration
```
Protocol: TLS 1.3 (with TLS 1.2 fallback)
Cipher suites: ECDHE+AESGCM, ChaCha20-Poly1305
Certificate: ACME/Let's Encrypt with automated renewal
HSTS: max-age=31536000; includeSubDomains
```

### 2. Authentication

#### Password Security
- Algorithm: bcrypt with cost factor 12
- Minimum length: 8 characters
- Complexity requirements:
  - At least one uppercase letter
  - At least one lowercase letter
  - At least one number
  - At least one special character
- Rate limiting: 5 failed attempts triggers 15-minute lockout

#### Token Management
```
JWT Algorithm: RS256 (asymmetric signing)
Access Token:
  - Expiration: 24 hours
  - Algorithm: RS256
  - Claims: tenant_id, user_id, role, permissions, exp, iat, jti

Refresh Token:
  - Expiration: 30 days
  - Stored in database with revocation support
  - One-time use: deleted after each use
```

#### Session Handling
- Stateless authentication via JWT
- Tenants set via `app.tenant_id` session variable
- RLS policies enforce tenant isolation
- Token introspection endpoint for validation

### 3. Authorization

#### Role-Based Access Control (RBAC)

| Role | Permissions |
|------|-------------|
| `product_owner` | Full tenant management, all read/write, system settings |
| `firm_admin` | All operations within tenant, user management |
| `branch_admin` | Local operations, reports viewing |
| `accountant` | Journal approval, posting, reports |
| `cashier` | Invoice creation, payment recording |
| `salesperson` | Customer/invoice creation |
| `viewer` | Read-only access |

#### Permission Model
```json
{
  "permissions": {
    "journal:create": ["product_owner", "accountant", "cashier"],
    "journal:approve": ["product_owner", "firm_admin", "accountant"],
    "journal:post": ["product_owner", "firm_admin", "accountant"],
    "invoice:create": ["product_owner", "firm_admin", "accountant", "cashier", "salesperson"],
    "account:create": ["product_owner", "firm_admin", "accountant"],
    "report:view": ["product_owner", "firm_admin", "branch_admin", "accountant", "viewer"]
  }
}
```

### 4. Database Security

#### Row-Level Security (RLS)

All tenant-scoped tables enforce RLS policies:

```sql
-- Enable RLS on all sensitive tables
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal_line_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;

-- Tenant isolation policy
CREATE POLICY tenant_isolation ON journal_entries
  USING (tenant_id = current_setting('app.tenant_id')::UUID)
  WITH CHECK (tenant_id = current_setting('app.tenant_id')::UUID);
```

#### Connection Security
```
Connection Flow: Pool → PgBouncer → PostgreSQL

pgxpool settings:
  - MinConns: 5
  - MaxConns: 50
  - MaxConnLifeTime: 1h
  - MaxConnIdleTime: 30m
  - HealthCheckPeriod: 1m

PgBouncer settings:
  - Pool mode: transaction
  - Pool size: 50
  - Reserve pool: 10
```

#### Column-Level Security
- Sensitive columns encrypted at rest:
  - `users.email` (partial encryption)
  - `customers.email`, `phone`, `address` (field-level)
  - `tenants.vat_number`, `tax_id`

### 5. Input Validation & Injection Prevention

#### SQL Injection Prevention
- All queries use parameterized statements via pgx
- No dynamic SQL generation
- Database functions for complex operations

#### XSS Prevention
```
Frontend:
- React's built-in XSS protection via JSX escaping
- CSP header: default-src 'self'; script-src 'self' 'unsafe-inline'
- Content-Type: application/json for API responses
```

#### CSRF Protection
- JWT-based authentication eliminates CSRF surface
- For cookie-based sessions (future):
  - SameSite: Strict
  - Anti-CSRF tokens for state-changing operations

### 6. Data Protection

#### Encryption at Rest
- AWS RDS/Azure PostgreSQL: Transparent Data Encryption (TDE)
- Field-level encryption for PII:
  - Customer email, phone, address
  - Tenant tax identification numbers

#### Encryption in Transit
- All API communication via HTTPS
- Database connections via TLS
- Internal service communication secured

#### Backup Security
- Encrypted backups (AES-256)
- Backup retention: 30 days
- Point-in-time recovery enabled

### 7. Audit Logging

#### Events Logged
| Category | Events |
|----------|--------|
| Auth | Login, logout, failed login, password change |
| Data Access | View/create/update/delete operations |
| Financial | Journal entry lifecycle, invoice status changes |
| System | Configuration changes, tenant settings |

#### Audit Log Schema
```sql
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  user_id UUID,
  event_type VARCHAR(100) NOT NULL,
  resource_type VARCHAR(100),
  resource_id UUID,
  ip_address INET,
  user_agent TEXT,
  request_id UUID,
  details JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

---

## Multi-Tenant Security

### Tenant Isolation Guarantees

1. **Database Isolation**
   - RLS policies on all tenant-scoped tables
   - No JOINs across tenant boundaries without explicit tenant filter
   - All queries include tenant context

2. **Application Isolation**
   - Tenant ID extracted from JWT claims
   - Session context set on every request
   - Middleware enforces tenant context

3. **Data Partitioning**
   - All user data scoped by tenant_id
   - Search indexes partitioned by tenant
   - Export operations tenant-scoped

### Cross-Tenant Attack Prevention

#### Query Construction
```go
// All queries include tenant filter
query := `SELECT * FROM journal_entries 
          WHERE tenant_id = $1 AND date BETWEEN $2 AND $3`
rows, err := db.QueryContext(ctx, query, tenantID, fromDate, toDate)
```

#### Data Export Security
- Exports limited to authenticated users
- Maximum export size: 10,000 records
- Export logs audited
- No global data aggregation across tenants

---

## API Security

### Request Validation

```yaml
# OpenAPI security requirements
security:
  - bearerAuth: []

# Per-endpoint authorization
/journal-entries/{entryId}/approve:
  security:
    - bearerAuth: []
  x-role-required: accountant
```

### Rate Limiting

| Tier | Requests/Minute | Burst |
|------|-----------------|-------|
| Free | 60 | 10 |
| Pro | 300 | 50 |
| Enterprise | 1000 | 200 |

Rate limit headers in responses:
```
X-RateLimit-Limit: 300
X-RateLimit-Remaining: 299
X-RateLimit-Reset: 1640995200
```

### Error Handling

Error responses never expose internal details:
```json
{
  "error": "VALIDATION_ERROR",
  "message": "Request validation failed",
  "timestamp": "2024-01-15T10:00:00Z",
  "request_id": "uuid-v4"
}
```

Sensitive errors:
```json
{
  "error": "INVALID_CREDENTIALS",
  "message": "Invalid email or password"
}
```

---

## Compliance & Regulatory

### Sri Lankan Compliance

| Requirement | Implementation |
|-------------|----------------|
| VAT 15% default | Tenant configuration with override |
| Tax filing | Export reports in required formats |
| Data residency | Default to LKR currency/culture |

### GDPR Considerations

- Data retention: Configurable per tenant (max 7 years financial)
- Right to erasure: Tenant deletion removes all associated data
- Data portability: CSV/PDF export available
- Breach notification: 72-hour requirement for EU tenants

---

## Security Testing

### Automated Security Tests

| Test Type | Frequency | Tools |
|-----------|-----------|-------|
| Dependency scan | Daily | Dependabot, Snyk |
| Static analysis | PR | SonarQube, Bandit |
| Dynamic scan | Weekly | OWASP ZAP, Burp |
| Penetration test | Quarterly | External vendor |

### Security Review Checklist

Before production deployment:
- [ ] All tenant queries include tenant_id filter
- [ ] RLS policies applied to all sensitive tables
- [ ] Password hashing uses bcrypt cost factor 12
- [ ] TLS 1.3 enabled with strong ciphers
- [ ] Rate limiting configured
- [ ] Audit logging enabled
- [ ] No sensitive data in logs
- [ ] Input validation on all endpoints
- [ ] Authorization checks on all write operations

---

## Incident Response

### Security Incident Flow

```
Detection → Triage → Investigation → Containment → Eradication → Recovery → Lessons Learned
```

### Critical Security Events

| Event | Response Time | Action |
|-------|---------------|--------|
| Unauthorized tenant access | 1 hour | Block IP, rotate credentials |
| Data breach | 72 hours | Notification, investigation |
| Ransomware | Immediate | Isolate, restore from backup |

### Contact Points

- Security Team: security@bookkeeper.com
- Emergency: +94 11 123 4567 (24/7)
- Bug Bounty: via HackerOne program

---

## References

- OpenAPI spec: [openapi.yaml](./openapi.yaml)
- Database schema: ../03.Architecture/DDL/ddl.md
- Role definitions: ../03.Architecture/system-architecture.md
- API endpoints: [api-documentation.md](./api-documentation.md)