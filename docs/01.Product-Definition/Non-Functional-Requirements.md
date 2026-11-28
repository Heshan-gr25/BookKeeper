# Book-Keeper: Non-Functional Requirements

## 1. Security Requirements

### 1.1 Authentication Security
- **Password Storage:** All user passwords must be hashed using bcrypt with cost factor 12 or Argon2id before storage. Plaintext passwords must never be persisted in any form.
- **Plaintext Exposure:** Zero tolerance for displaying or exposing credentials in any user interface, admin panel, or API response. This includes eliminating the security vulnerability previously identified in Section 5.2 where firms could view plaintext passwords.
- **Password Reset:** Secure OTP/email-based password reset flow only. Reset tokens must expire after 24 hours and be single-use.
- **Session Security:** JWT access tokens valid for max 15 minutes; refresh tokens valid for max 30 days with rotation on each use.
- **OAuth 2.0:** Support for SSO integration with short-lived access tokens and refresh token rotation.

### 1.2 Data Isolation & Confidentiality
- **Tenant Isolation:** PostgreSQL Row-Level Security (RLS) must be enabled on all tables. Every table must include `tenant_id` discriminator.
- **Cross-Tenant Leaks:** No cross-tenant data visibility possible at any layer (database, application, API).
- **Sensitive Column Encryption:** AES-256 encryption at application layer for bank account numbers, tax IDs, and PII fields.
- **HTTPS Enforcement:** All API endpoints and web interfaces must enforce HTTPS with TLS 1.2 or higher.

### 1.3 Integrity & Audit Security
- **Immutable Ledger:** Posted journal entries must be truly immutable (no UPDATE or DELETE possible via any pathway). Corrections only via reversing entries.
- **Audit Log Integrity:** Audit entries must include user ID, action, timestamp, IP address, and full JSON diffs. Entries must be append-only with cryptographic hashing chain.
- **Access Logging:** All access to financial data must be logged with source identification.

### 1.4 Application Security
- **Input Validation:** All user inputs must be validated and sanitized at the API layer. Parameterized queries only — no string concatenation in SQL.
- **XSS Prevention:** Next.js built-in XSS protection must be verified and extended for custom components.
- **Rate Limiting:** Auth endpoints must have rate limiting (max 5 attempts per 5 minutes per IP). All other endpoints should have configurable limits.
- **SQL Injection Prevention:** Database queries must use parameterized statements or ORM with automatic escaping.

## 2. Performance Requirements

### 2.1 Response Time
- **API Latency:** 95th percentile API response time ≤ 500ms for typical operations (auth, CRUD, report generation).
- **Dashboard Load:** Branch dashboard must load within 2 seconds on standard connections.
- **Report Generation:** Standard financial reports (Trial Balance, P&L) must generate within 3 seconds for single-branch data.

### 2.2 Throughput
- **Concurrent Users:** Support minimum 100 concurrent users per branch without degradation.
- **Transaction Processing:** Support minimum 50 transactions per second per branch.
- **Report Export:** PDF/CSV export must not block other API operations.

### 2.3 Database Performance
- **Query Optimization:** Critical queries (account lookups, balance calculations) must use appropriate indexes.
- **Connection Pooling:** Database connection pool must handle peak load without exhaustion.
- **Serializable Isolation:** Transaction serialization must not cause persistent deadlocks under normal load.

## 3. Reliability & Availability Requirements

### 3.1 System Availability
- **Uptime Target:** 99.5% monthly uptime minimum (accounting for planned maintenance).
- **Graceful Degradation:** Non-critical features (report exports, background analytics) may be temporarily unavailable during high load without affecting core accounting operations.

### 3.2 Fault Tolerance
- **Database Failover:** PostgreSQL replica configuration with automatic failover < 30 seconds.
- **Redis Dependency:** Graceful degradation if Redis background workers are temporarily unavailable (sync fallback mode).
- **S3 Storage:** Bucket redundancy with multi-zone replication; individual file access resilience.

### 3.3 Backup & Recovery
- **Automated Backups:** Daily full backups + incremental every 6 hours.
- **Retention:** Minimum 30 days of point-in-time recovery capable backups.
- **Recovery Time Objective (RTO):** ≤ 4 hours for full system restore from backup.
- **Recovery Point Objective (RPO):** ≤ 1 hour of data loss maximum.

## 4. Scalability Requirements

### 4.1 Horizontal Scaling
- **Stateless Backend:** Go backend must be stateless; all session state in Redis or JWT-signed.
- **Horizontal Pod Auto-Scaling:** Kubernetes or VPS auto-scaling based on CPU/memory metrics.
- **Database Scaling:** Read replicas for report queries; connection pooling to handle growth.

### 4.2 Data Volume Growth
- **Transaction Volume:** Support minimum 10,000 transactions per branch per month without performance degradation.
- **Retention:** Support 7 years of historical data (compliance requirement for Sri Lankan businesses) with archival strategies.
- **Report Size:** Generate reports for firms with 100+ branches without timeout.

## 5. Maintainability Requirements

### 5.1 Code Quality
- **Test Coverage:** Minimum 80% unit test coverage for core accounting engine and auth services.
- **Documentation:** All public APIs must have OpenAPI 3.1 specification documented.
- **Code Standards:** Go code following `gofmt`; TypeScript/React following ESLint/Prettier configurations.

### 5.2 Deployment Maintainability
- **Docker Images:** All services containerized with multi-stage builds; images ≤ 50MB.
- **Infrastructure as Code:** Deployment configuration in Terraform or equivalent; all resources version-controlled.
- **Rolling Updates:** Zero-downtime deployment strategy with health checks.

### 5.3 Technical Debt Management
- **Dependency Updates:** Regular security patching schedule (monthly); critical CVEs patched within 48 hours.
- **Technical Debt Tracking:** Known limitations documented in backlog with resolution target dates.

## 6. Observability Requirements

### 6.1 Logging
- **Structured Logging:** All logs in JSON format with consistent schema: timestamp, level, service, request_id, user_id, action, outcome.
- **Audit Log Separation:** Financial audit logs separated from application debug logs with immutable storage.
- **Log Retention:** 90 days application logs; 1 year audit logs; encrypted at rest.

### 6.2 Metrics
- **Prometheus Metrics:** Export key metrics: request rate, error rate, latency percentiles, active users, database connection pool usage.
- **Health Endpoints:** `/health` and `/ready` endpoints for Kubernetes/orchestration health checks.
- **Business Metrics:** Transaction volume, subscription status, user activation rates.

### 6.3 Alerting
- **Critical Alerts:** System downtime, database connection exhaustion, authentication failures spike.
- **Warning Alerts:** Response time degradation (> 800ms p95), disk usage > 80%, backup failures.
- **Daily Summary:** Email summary of key metrics to product owner.

## 7. Compliance Requirements

### 7.1 Financial Compliance
- **Double-Entry Validation:** System must enforce Σ Dr = Σ Cr invariants for all posted entries.
- **Audit Trail:** Complete, immutable audit trail for all financial transactions per Sri Lankan business compliance requirements.
- **Data Retention:** Minimum 7-year retention of financial records per local regulations.

### 7.2 Data Privacy
- **GDPR/PDPL:** User consent management; right to data export and right to be forgotten (with audit trail preservation).
- **Password Policy:** Minimum 8 characters, encouragement of 12+ with mixed types; no password complexity enforcement that drives users to insecure patterns.
- **Session Management:** Automatic session timeout after 15 minutes of inactivity.

### 7.3 Multi-Tenant Compliance
- **Data Segregation:** Firm-level data completely isolated; no cross-firm data visibility possible.
- **Hierarchy Enforcement:** Product Owner → Firm → Business → Branch hierarchy must be enforced at every API call and database query.