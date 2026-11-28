# Book-Keeper: Backup & Recovery

## Overview

This document defines the backup and disaster recovery strategy for Book-Keeper's multi-tenant SaaS accounting platform. The strategy ensures business continuity, data durability, and compliance with financial record retention requirements.

---

## Backup Strategy

### Data Classification

| Data Type | Backup Frequency | Retention | Storage Location |
|-----------|------------------|-----------|------------------|
| **Financial Data** | Continuous (WAL archiving) | 10 years | Encrypted S3 Bucket |
| **Transaction Data** | Continuous (WAL archiving) | 10 years | Encrypted S3 Bucket |
| **User Data** | Incremental (daily) | 7 years | Encrypted S3 Bucket |
| **System Configuration** | Daily incremental | 2 years | Encrypted S3 Bucket |
| **Audit Trails** | Incremental (daily) | 10 years | Encrypted S3 Bucket |
| **Application Logs** | Daily | 90 days | Log Aggregation |
| **Database Snapshots** | Daily full, hourly WAL | 30 days | Encrypted S3 Bucket |

### Backup Types

#### 1. Physical Backups (Base Backups)

Created using `pg_basebackup` for point-in-time recovery:

```bash
#!/bin/bash
# Daily base backup script
DATE=$(date -u +%Y%m%d_%H%M%S)
BACKUP_DIR="/backups/base"
TARGET_DIR="${BACKUP_DIR}/${DATE}"

pg_basebackup \
  -h $DB_HOST \
  -U replication_user \
  -D $TARGET_DIR \
  -Fp \
  -Xs on \
  -R \
  -P
```

#### 2. WAL Archiving

Continuous WAL archiving for point-in-time recovery:

```bash
# postgresql.conf
archive_mode = on
archive_command = 'test ! -f /archive/%f && cp %p /archive/%f'
archive_timeout = 300
slot_type = physical
```

#### 3. Logical Backups

Schema and data exports for cross-version compatibility:

```bash
#!/bin/bash
# Daily logical backup
DATE=$(date -u +%Y%m%d_%H%M%S)
BACKUP_DIR="/backups/logical"

pg_dump \
  -h $DB_HOST \
  -U backup_user \
  -d bookkeeper \
  --format=custom \
  --compress=9 \
  --no-owner \
  --no-privileges \
  -f "${BACKUP_DIR}/bookkeeper_${DATE}.dump"

# Compress and encrypt
tar -czf "${BACKUP_DIR}/bookkeeper_${DATE}.tar.gz" -C /backups/logical "bookkeeper_${DATE}.dump"
gpg --encrypt --recipient backup@bookkeeper.com "${BACKUP_DIR}/bookkeeper_${DATE}.tar.gz"
```

### Backup Storage

#### Primary Storage (Hot Backup)

- **Provider**: AWS S3 Standard-IA
- **Encryption**: AES-256 server-side encryption
- **Bucket Policy**: 
  - MFA delete enabled
  - Cross-region replication to secondary region
  - S3 Object Lock for compliance (WORM)

#### Secondary Storage (Cold Backup)

- **Provider**: AWS Glacier Deep Archive
- **Lifecycle**: Move from S3 Standard-IA → S3 Glacier → Glacier Deep Archive
- **Retention**: Configured via S3 Object Lock

```yaml
# CloudFormation backup bucket configuration
Resources:
  BackupBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: !Sub "bookkeeper-backups-${AWS::AccountId}"
      VersioningConfiguration:
        Status: Enabled
      ObjectLockConfiguration:
        ObjectLockEnabled: Enabled
        Rule:
          DefaultRetention:
            Mode: GOVERNANCE
            Days: 3650
      ReplicationConfiguration:
        Role: !GetAtt ReplicationRole.Arn
        Rules:
          - Destination:
              Bucket: !Sub "bookkeeper-backups-dr-${AWS::AccountId}"
```

---

## Disaster Recovery Plan

### Recovery Time Objectives (RTO)

| Scenario | RTO Target | RPO Target |
|----------|------------|------------|
| Minor outage (single AZ) | 15 minutes | 5 minutes |
| Major outage (single region) | 2 hours | 15 minutes |
| Complete disaster | 24 hours | 1 hour |
| Data corruption | 4 hours | Point-in-time |

### Recovery Point Objectives (RPO)

- **Financial/Transaction Data**: 5 minutes (continuous WAL archiving)
- **User Data**: 24 hours (daily logical backups)
- **Configuration Data**: 24 hours (daily backups)

### Recovery Scenarios

#### Scenario 1: Primary Database Failure

**Detection:**
- RDS health check fails
- Application health checks fail
- PagerDuty alert triggered

**Recovery Steps:**

```bash
#!/bin/bash
# Recovery script - Primary database failover
# Step 1: Promote read replica
aws rds promote-read-replica \
  --db-instance-identifier bookkeeper-db-promoted

# Step 2: Update DNS to point to promoted instance
aws route53 change-resource-record-sets \
  --hosted-zone-id Z123456789 \
  --change-batch file://recovery-dns.json

# Step 3: Update application configuration
kubectl patch secret bookkeeper-db \
  -n production -p '{"data":{"host":"bookkeeper-db-promoted.c123456789012.ap-southeast-1.rds.amazonaws.com"}}'

# Step 4: Verify application health
kubectl rollout status deployment/bookkeeper-api -n production
```

**Timeline:**
- 0-5 min: Detection and alerting
- 5-20 min: Promote replica and update DNS
- 20-30 min: Verify and monitor

#### Scenario 2: Complete Region Outage

**Preparation:**

Infrastructure deployed across multiple regions:

```yaml
# terraform DR configuration
provider "aws" {
  alias  = "primary"
  region = "ap-southeast-1"
}

provider "aws" {
  alias  = "dr"
  region = "ap-south-1"
}

module "primary_infrastructure" {
  source     = "./modules/infrastructure"
  providers  = { aws = aws.primary }
  region     = "ap-southeast-1"
}

module "dr_infrastructure" {
  source     = "./modules/infrastructure"
  providers  = { aws = aws.dr }
  region     = "ap-south-1"
  standby    = true
}
```

**Recovery Steps:**

1. **DNS Failover** (automated via Route 53 health checks)
   ```bash
   # Health check fails for 30 seconds
   # Route 53 automatically fails over to DR region
   ```

2. **DR Environment Activation**
   ```bash
   # Activate DR cluster
   terraform workspace select dr
   terraform apply -var='environment=dr-active'
   
   # Restore from latest backup
   aws s3 cp s3://bookkeeper-backups-dr/latest/ /restore/
   ```

3. **Data Restoration**
   ```bash
   # Restore database from backup
   pg_restore \
     -h $DR_DB_HOST \
     -U dr_user \
     -d bookkeeper_dr \
     /restore/bookkeeper_latest.dump
   ```

**Timeline:**
- 0-30 min: Detection and automatic failover
- 30-60 min: DR environment validation
- 1-4 hours: Full traffic redirect

#### Scenario 3: Data Corruption Recovery

**Detection via Audit Trail:**
```sql
-- Detect corruption by comparing audit trail
SELECT 
    event_type,
    COUNT(*) as count,
    MAX(timestamp) as last_event
FROM audit_trails
WHERE timestamp > NOW() - INTERVAL '1 hour'
GROUP BY event_type
HAVING COUNT(*) = 0;
```

**Recovery Steps:**

```bash
#!/bin/bash
# Point-in-time recovery from WAL archive
# 1. Find the corruption timestamp
CORRUPTION_TIME="2024-01-15 14:30:00"

# 2. Stop application
kubectl scale deployment bookkeeper-api --replicas=0 -n production

# 3. Restore base backup
pg_restore \
  -h $DR_DB_HOST \
  -U dr_user \
  -d bookkeeper \
  /backups/base/latest.dump

# 4. Apply WAL archives up to corruption point minus 5 minutes
wal-g recover \
  --target-time="2024-01-15 14:25:00" \
  --wal-path=/wal-archive \
  /var/lib/postgresql/data
```

---

## Backup Validation

### Regular Restore Testing

**Monthly Restore Test Procedure:**

```bash
#!/bin/bash
# Test restore to isolated environment
TEST_ENV="restore-test-$(date +%s)"

# Create test database
createdb -T template0 $TEST_ENV

# Restore backup
pg_restore \
  -h $TEST_DB_HOST \
  -U test_user \
  -d $TEST_ENV \
  /backups/latest/bookskeeper_latest.dump

# Validate data integrity
psql -d $TEST_ENV -c "
SELECT 
  COUNT(*) as journal_entries,
  COUNT(DISTINCT tenant_id) as tenants
FROM journal_entries;
"

# Run data validation checks
go test ./internal/validators/... -test.restore-validation
```

### Backup Integrity Verification

```bash
#!/bin/bash
# Verify backup integrity
BACKUP_FILE="/backups/logical/bookkeeper_$(date +%Y%m%d).tar.gz"

# Verify backup can be extracted
tar -tzf $BACKUP_FILE > /dev/null || echo "Backup corrupted"

# Verify PostgreSQL dump integrity
pg_restore --list $BACKUP_FILE | head -20 > /dev/null || echo "Dump metadata corrupted"

# Send verification report
echo "Backup verification: $(date)" | \
  mail -s "Backup Verification Report" ops@bookkeeper.com
```

### Automated Monitoring

```go
// Backup verification job
func VerifyBackup(ctx context.Context) error {
    // 1. Check backup file exists
    exists, err := checkLatestBackupExists()
    if err != nil {
        return err
    }
    if !exists {
        return fmt.Errorf("no backup found")
    }

    // 2. Verify backup is recent (within 24 hours)
    recent, err := checkBackupAge()
    if err != nil {
        return err
    }
    if !recent {
        return fmt.Errorf("backup is stale")
    }

    // 3. Verify backup integrity
    checksumValid, err := verifyBackupChecksum()
    if err != nil || !checksumValid {
        return fmt.Errorf("backup integrity check failed")
    }

    return nil
}
```

---

## Security Controls for Backups

### Encryption at Rest

All backups are encrypted both in transit and at rest:

```bash
# Generate encryption key (stored in AWS KMS)
aws kms create-key \
  --description "Backup encryption key" \
  --key-usage ENCRYPT_DECRYPT \
  --origin AWS_KMS

# Encrypt backup files
aws s3 cp backup.tar.gz s3://bookkeeper-backups/ \
  --sse aws:kms \
  --sse-kms-key-id alias/bookkeeper-backup-key
```

### Access Control

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Deny",
      "Principal": "*",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::bookkeeper-backups/*",
      "Condition": {
        "StringNotEquals": {
          "s3:ExistingObjectTag/BackupSource": "authorized"
        }
      }
    }
  ]
}
```

### Backup Access Logging

All backup access is logged via CloudTrail and S3 access logs:

```json
{
  "eventName": "GetObject",
  "eventSource": "s3.amazonaws.com",
  "bucket": "bookkeeper-backups",
  "key": "base/20240115_000000.dump",
  "userAgent": "restore-script/1.0",
  "sourceIPAddress": "10.0.1.50",
  "userIdentity": {
    "type": "IAMUser",
    "userName": "backup-restore-user"
  }
}
```

---

## Operational Procedures

### Daily Backup Verification

Run at 02:00 UTC after backup completion:

```bash
#!/bin/bash
# Daily backup verification script
set -e

# 1. Verify latest backup exists
LATEST_BACKUP=$(ls -t /backups/logical/*.dump | head -1)
echo "Latest backup: $LATEST_BACKUP"

# 2. Run pg_verifybackup on base backup
pg_verifybackup /backups/base/latest/

# 3. Test restore small dataset
createdb -T template0 backup_test_db
pg_restore -d backup_test_db --list $LATEST_BACKUP | head -100

# 4. Send notification
if [ $? -eq 0 ]; then
  echo "Backup verification passed" | mail -s "Backup OK" ops@bookkeeper.com
else
  echo "Backup verification FAILED!" | mail -s "CRITICAL: Backup Issue" ops@bookkeeper.com
  exit 1
fi

# 5. Cleanup test database
dropdb backup_test_db
```

### Weekly Backup Review

Every Monday, review backup status:

```bash
#!/bin/bash
# Weekly backup review
echo "=== Weekly Backup Review ==="
echo "Date: $(date)"

# 1. List all backups with sizes
echo -e "\n--- Backup Files ---"
find /backups -name "*.dump" -mtime -7 -exec ls -lh {} \;

# 2. Check storage usage
echo -e "\n--- Storage Usage ---"
du -sh /backups/*

# 3. Verify retention policy compliance
echo -e "\n--- Retention Check ---"
echo "Base backups (keep 30 days): $(find /backups/base -type d -mtime +30 | wc -l) expired"
echo "Logical backups (keep 7 days): $(find /backups/logical -name '*.dump' -mtime +7 | wc -l) expired"

# 4. Send report
./scripts/send-backup-report.sh
```

---

## Recovery Testing Exercises

### Quarterly DR Exercise

**Exercise 1: Failover Test**

1. Simulate primary database failure
2. Measure failover time
3. Verify data consistency
4. Document lessons learned

**Exercise 2: Complete Restore Test**

1. Spin up isolated test environment
2. Restore from latest backup
3. Run comprehensive validation suite
4. Measure restore duration

### Annual Full DR Drill

Perform full disaster recovery simulation:

```bash
#!/bin/bash
# Annual DR drill script
echo "Starting Annual DR Drill"

# 1. Announce drill start
echo "DR DRILL STARTED" | wall

# 2. Simulate region outage
echo "Simulating region outage..." 
# (Actually tests failover to DR region)

# 3. Execute full restore
terraform apply -var='dr_drill=true'

# 4. Verify all services
./scripts/health-check.sh --dr

# 5. Document and report
./scripts/dr-drill-report.sh

# 6. Restore primary configuration
terraform apply -var='dr_drill=false'

echo "DR DRILL COMPLETED" | wall
```

---

## Compliance and Auditing

### Financial Record Retention

Per Sri Lankan accounting standards (LRS 1):

| Record Type | Minimum Retention | Backup Storage |
|-------------|-------------------|----------------|
| Financial Statements | 10 years | Encrypted S3 (GLACIER) |
| Transaction Records | 10 years | Encrypted S3 (GLACIER) |
| Audit Trails | 10 years | Encrypted S3 (GLACIER) |
| Tax Records | 7 years | Encrypted S3 |

### Backup Audit Trail

All backup operations generate audit events:

```json
{
  "event_type": "SYS.BACKUP",
  "resource_type": "backup",
  "action": "CREATE",
  "status": "success",
  "metadata": {
    "backup_type": "base_full",
    "size_bytes": 12456789012,
    "duration_seconds": 1800,
    "storage_location": "s3://bookkeeper-backups/base/20240115_000000.dump",
    "encryption_algorithm": "AES-256"
  }
}
```

---

## Monitoring and Alerting

### Backup Health Metrics

```yaml
# Prometheus metrics for backup monitoring
- name: backup_file_age_hours
  help: Age of latest backup file in hours
  type: gauge

- name: backup_storage_used_bytes
  help: Total backup storage used in bytes
  type: gauge

- name: backup_verification_success
  help: Whether last backup verification succeeded
  type: gauge

- name: wal_archiving_success
  help: Whether WAL archiving is working
  type: gauge
```

### Alert Rules

```yaml
groups:
- name: backup.rules
  rules:
  - alert: BackupFailed
    expr: backup_verification_success == 0
    for: 30m
    labels:
      severity: critical
    annotations:
      summary: "Backup verification failed"
      description: "Last backup verification failed for bookkeeper"

  - alert: BackupTooOld
    expr: backup_file_age_hours > 24
    for: 1h
    labels:
      severity: critical
    annotations:
      summary: "Backup is too old"
      description: "Latest backup is {{ $value }} hours old"

  - alert: WALArchivingFailed
    expr: wal_archiving_success == 0
    for: 5m
    labels:
      severity: warning
    annotations:
      summary: "WAL archiving failed"
      description: "WAL archiving is not working"
```

### Incident Response

```markdown
## Backup Incident Response Runbook

### CRITICAL: Backup Failed

1. Check backup logs: `/var/log/backup/*.log`
2. Verify disk space: `df -h /backups`
3. Check S3 connectivity: `aws s3 ls s3://bookkeeper-backups/`
4. Check replication slot: `SELECT * FROM pg_replication_slots;`
5. Restart backup service: `systemctl restart bookkeeper-backup`
6. Send notification to on-call team
```

---

## References

- PostgreSQL Backup Documentation: https://www.postgresql.org/docs/current/backup.html
- AWS S3 Best Practices: https://docs.aws.amazon.com/AmazonS3/latest/userguide/best-practices.html
- Disaster Recovery Checklist: ../06.Operations/incident-response.md
- Subscription Lifecycle: subscription-lifecycle.md