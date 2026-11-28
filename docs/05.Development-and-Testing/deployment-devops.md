# Book-Keeper: Deployment & DevOps Guide

## Overview

This document defines deployment procedures, infrastructure requirements, and DevOps practices for the Book-Keeper multi-tenant SaaS accounting platform.

---

## Deployment Architecture

### Infrastructure Overview

```
                    ┌─────────────────────────────────┐
                    │         Load Balancer           │
                    │     (AWS ALB / Nginx / Cloudflare)│
                    └─────────────┬───────────────────┘
                                  │
                    ┌─────────────┴─────────────┐
                    │          API Gateway       │
                    │    (Rate Limiting, Auth)    │
                    └─────────────┬─────────────┘
                                  │
          ┌───────────────────────┼───────────────────────┐
          │                       │                       │
    ┌─────▼──────┐         ┌──────▼──────┐         ┌─────▼──────┐
    │  API       │         │  API        │         │   API      │
    │  Service   │         │  Service    │         │  Service   │
    │ (Go)       │         │ (Go)        │         │  (Go)      │
    └─────┬──────┘         └──────┬──────┘         └─────┬──────┘
          │                       │                       │
          │              ┌────────▼────────┐              │
          │              │    Cache        │              │
          │              │   (Redis)       │              │
          │              └────────┬────────┘              │
          │                       │                       │
    ┌─────▼──────┐         ┌──────▼──────┐         ┌─────▼──────┐
    │   DB       │         │   DB        │         │   DB       │
    │ (PostgreSQL) │         │ (PostgreSQL)│         │(PostgreSQL)│
    │  Primary   │         │  Replica    │         │  Replica   │
    └────────────┘         └─────────────┘         └────────────┘
```

### Deployment Environments

| Environment | Purpose | Database | Scaling |
|-------------|---------|----------|---------|
| Development | Local development | SQLite/PostgreSQL | Single instance |
| Staging | Pre-production testing | PostgreSQL | 2-3 instances |
| Production | Live customer traffic | PostgreSQL (RDS) | Auto-scaling |

---

## CI/CD Pipeline

### GitHub Actions Workflow

```yaml
# .github/workflows/deploy.yml
name: Deploy to Production

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

env:
  REGISTRY: ghcr.io
  IMAGE_NAME: bookkeeper-api

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:15-alpine
        env:
          POSTGRES_DB: bookkeeper_test
          POSTGRES_USER: test_user
          POSTGRES_PASSWORD: test_password
        ports: ['5432:5432']
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-go@v5
        with:
          go-version: '1.22'
      - name: Run tests
        run: |
          go test -v -coverprofile=coverage.out ./...
          go tool cover -func=coverage.out | tail -n1
      - name: Upload coverage
        uses: codecov/codecov-action@v3

  build:
    needs: test
    runs-on: ubuntu-latest
    outputs:
      image_tag: ${{ steps.build.outputs.tags }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-go@v5
        with:
          go-version: '1.22'
      - name: Build Docker image
        id: build
        uses: docker/build-push-action@v5
        with:
          context: .
          push: false
          tags: ${{ env.REGISTRY }}/${{ github.repository }}/${{ env.IMAGE_NAME }}:${{ github.sha }}

  deploy:
    needs: build
    runs-on: ubuntu-latest
    if: github.ref == 'refs/heads/main'
    steps:
      - name: Deploy to Kubernetes
        run: |
          echo "${{ secrets.KUBECONFIG }}" | base64 -d > kubeconfig
          kubectl --kubeconfig kubeconfig set image deployment/api api=${{ env.REGISTRY }}/${{ github.repository }}/${{ env.IMAGE_NAME }}:${{ github.sha }}
```

### GitLab CI/CD Pipeline

```yaml
# .gitlab-ci.yml
stages:
  - test
  - build
  - deploy

variables:
  DOCKER_DRIVER: overlay2
  DOCKER_REGISTRY: registry.example.com

test:
  stage: test
  image: golang:1.22
  services:
    - name: postgres:15-alpine
      alias: postgres
  variables:
    POSTGRES_DB: bookkeeper_test
    POSTGRES_USER: test_user
    POSTGRES_PASSWORD: test_password
  script:
    - go test -v -race ./...
    - go test -coverprofile=coverage.out ./...
    - go tool cover -func=coverage.out | grep total | awk '{print $3}'
  coverage: '/total: \d+\.\d+%/'
  only:
    - merge_requests
    - main

build:
  stage: build
  image: docker:latest
  services:
    - docker:dind
  script:
    - docker login -u $CI_REGISTRY_USER -p $CI_REGISTRY_PASSWORD $CI_REGISTRY
    - docker build -t $CI_REGISTRY_IMAGE:$CI_COMMIT_SHA .
    - docker push $CI_REGISTRY_IMAGE:$CI_COMMIT_SHA
  only:
    - tags
    - main

deploy_staging:
  stage: deploy
  image: bitnami/kubectl:latest
  script:
    - kubectl config use-context staging
    - kubectl set image deployment/bookkeeper-api bookkeeper-api=$CI_REGISTRY_IMAGE:$CI_COMMIT_SHA
  environment:
    name: staging
  only:
    - main

deploy_production:
  stage: deploy
  image: bitnami/kubectl:latest
  script:
    - kubectl config use-context production
    - kubectl set image deployment/bookkeeper-api bookkeeper-api=$CI_REGISTRY_IMAGE:$CI_COMMIT_SHA
  environment:
    name: production
  only:
    - tags
```

---

## Kubernetes Deployment Manifests

### Deployment YAML

```yaml
# k8s/deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: bookkeeper-api
  labels:
    app: bookkeeper
spec:
  replicas: 3
  selector:
    matchLabels:
      app: bookkeeper
  template:
    metadata:
      labels:
        app: bookkeeper
    spec:
      containers:
      - name: api
        image: ghcr.io/bookkeeper/api:latest
        ports:
        - containerPort: 8080
        env:
        - name: APP_ENV
          value: "production"
        - name: DB_HOST
          valueFrom:
            secretKeyRef:
              name: bookkeeper-db
              key: host
        - name: DB_PORT
          value: "5432"
        - name: DB_NAME
          valueFrom:
            secretKeyRef:
              name: bookkeeper-db
              key: name
        - name: DB_USER
          valueFrom:
            secretKeyRef:
              name: bookkeeper-db
              key: user
        - name: DB_PASSWORD
          valueFrom:
            secretKeyRef:
              name: bookkeeper-db
              key: password
        - name: JWT_SECRET
          valueFrom:
            secretKeyRef:
              name: bookkeeper-secrets
              key: jwt-secret
        resources:
          requests:
            memory: "256Mi"
            cpu: "250m"
          limits:
            memory: "512Mi"
            cpu: "500m"
        readinessProbe:
          httpGet:
            path: /health
            port: 8080
          initialDelaySeconds: 10
          periodSeconds: 5
        livenessProbe:
          httpGet:
            path: /health
            port: 8080
          initialDelaySeconds: 30
          periodSeconds: 10
---
apiVersion: v1
kind: Service
metadata:
  name: bookkeeper-api
spec:
  selector:
    app: bookkeeper
  ports:
  - port: 80
    targetPort: 8080
  type: ClusterIP
```

### Horizontal Pod Autoscaler

```yaml
# k8s/hpa.yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: bookkeeper-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: bookkeeper-api
  minReplicas: 3
  maxReplicas: 20
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 70
  - type: Resource
    resource:
      name: memory
      target:
        type: Utilization
        averageUtilization: 80
```

---

## Database Migration Strategy

### Migration Tool

Using [golang-migrate](https://github.com/golang-migrate/migrate):

```bash
# Install
go install -tags 'postgres' github.com/mattn/migrate-go-cli/cmd/migrate@latest

# Create migration
migrate create -ext sql -dir migrations create_users_table up

# Up migration
migrate -path migrations -database "$DATABASE_URL" up

# Down migration
migrate -path migrations -database "$DATABASE_URL" down 1

# Version
migrate -path migrations -database "$DATABASE_URL" version
```

### Migration Files

```
migrations/
├── 00000000000000_create_schema.up.sql
├── 00000000000000_create_schema.down.sql
├── 00000000000001_create_tenants.up.sql
├── 00000000000001_create_tenants.down.sql
└── 00000000000002_add_indexes.up.sql
```

### Sample Migration

```sql
-- migrations/00000000000001_create_tenants.up.sql
CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    domain VARCHAR(50) NOT NULL UNIQUE,
    currency VARCHAR(3) NOT NULL DEFAULT 'LKR',
    tax_rate DECIMAL(5,2) NOT NULL DEFAULT 15.00,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_tenants_domain ON tenants(domain);
CREATE INDEX idx_tenants_status ON tenants(status);
```

---

## Secrets Management

### Docker Secrets (for Swarm)

```bash
# Create secrets
docker secret create db_password ./secrets/db_password.txt
docker secret create jwt_secret ./secrets/jwt_secret.txt

# Reference in compose
secrets:
  db_password:
    external: true
  jwt_secret:
    external: true
```

### Kubernetes Secrets

```yaml
# k8s/secrets.yaml
apiVersion: v1
kind: Secret
metadata:
  name: bookkeeper-secrets
type: Opaque
data:
  db-password: <base64-encoded-password>
  jwt-secret: <base64-encoded-jwt-secret>
  redis-password: <base64-encoded-redis-password>
```

### Environment Variables Template

```bash
# .env.example
APP_ENV=development
DB_HOST=localhost
DB_PORT=5432
DB_NAME=bookkeeper
DB_USER=bookkeeper
DB_PASSWORD=secret
DB_SSL_MODE=disable

JWT_SECRET=your-256-bit-secret-here
REDIS_URL=redis://localhost:6379

BCRYPT_COST=12
LOG_LEVEL=debug

MAX_AGE=86400
RATE_LIMIT_RPM=60
```

---

## Monitoring & Alerting

### Health Check Endpoints

```go
// GET /health
func HealthHandler(w http.ResponseWriter, r *http.Request) {
    w.WriteHeader(http.StatusOK)
    json.NewEncoder(w).Encode(map[string]string{
        "status": "healthy",
        "timestamp": time.Now().UTC().ISO8601(),
    })
}

// GET /health/deep
func DeepHealthHandler(w http.ResponseWriter, r *http.Request) {
    // Check database connection
    // Check redis connection
    // Check external services
}
```

### Prometheus Metrics

```go
import "github.com/prometheus/client_golang/prometheus"

var (
    httpRequestsTotal = prometheus.NewCounterVec(
        prometheus.CounterOpts{
            Name: "http_requests_total",
            Help: "Total number of HTTP requests",
        },
        []string{"method", "path", "status"},
    )
    httpRequestDuration = prometheus.NewHistogramVec(
        prometheus.HistogramOpts{
            Name: "http_request_duration_seconds",
            Help: "HTTP request latency in seconds",
        },
        []string{"method", "path"},
    )
)

func init() {
    prometheus.MustRegister(httpRequestsTotal, httpRequestDuration)
}
```

### Alerting Rules

```yaml
# prometheus/rules.yaml
groups:
- name: bookkeeper.rules
  rules:
  - alert: HighErrorRate
    expr: rate(http_requests_total{status=~"5.."}[5m]) > 0.05
    for: 2m
    labels:
      severity: critical
    annotations:
      summary: "High error rate ({{ $value }}%)"
      description: "{{ $labels.method }} {{ $labels.path }}"

  - alert: HighLatency
    expr: histogram_quantile(0.95, http_request_duration_seconds_bucket) > 2
    for: 5m
    labels:
      severity: warning
    annotations:
      summary: "High request latency ({{ $value }}s)"
      description: "95th percentile latency above 2s"

  - alert: DatabaseDown
    expr: up{job="postgres"} == 0
    for: 1m
    labels:
      severity: critical
    annotations:
      summary: "Database is down"
      description: "PostgreSQL database is not responding"
```

---

## Backup & Disaster Recovery

### Database Backup Strategy

```bash
# Daily backup script
#!/bin/bash
DATE=$(date +%Y%m%d_%H%M%S)
pg_dump -h $DB_HOST -U $DB_USER $DB_NAME > backup_$DATE.sql
gzip backup_$DATE.sql
aws s3 cp backup_$DATE.sql.gz s3://bookkeeper-backups/$DATE.sql.gz

# Retention policy: Keep 30 days
find . -name "backup_*.sql.gz" -mtime +30 -delete
```

### Point-in-Time Recovery

Enable WAL-G for PostgreSQL:

```bash
# wal-g configuration
export WALG_S3_PREFIX=s3://bookkeeper-wal-backup
export AWS_ACCESS_KEY_ID=your-key
export AWS_SECRET_ACCESS_KEY=your-secret
export PGUSER=bookkeeper
export PGPASS=your-password

# Base backup
wal-g backup-push /var/lib/postgresql/data

# WAL archiving (in postgresql.conf)
archive_command = 'wal-g wal-push %p'
```

### DR Procedure

1. Identify latest backup
2. Restore base backup to new instance
3. Apply WAL archives up to required point
4. Promote to primary
5. Update DNS to point to new instance

---

## Scaling Strategies

### Horizontal Scaling

Add more pod replicas behind load balancer:

```bash
kubectl scale deployment bookkeeper-api --replicas=10
```

### Vertical Scaling

Change resource limits:

```yaml
resources:
  requests:
    memory: "512Mi"
    cpu: "500m"
  limits:
    memory: "1Gi"
    cpu: "1000m"
```

### Database Scaling

**Read Replicas:**

```bash
# Create replica
kubectl apply -f k8s/postgres-replica.yaml

# Update application to use read replicas
DB_HOST=$PRIMARY_DB_HOST DB_RO_HOST=$REPLICA_DB_HOST
```

**Connection Pooling:**

```yaml
# PgBouncer configuration
pool_mode = transaction
max_client_conn = 1000
default_pool_size = 50
```

---

## Deployment Commands

### Local Development

```bash
# Start local services
docker-compose -f docker-compose.dev.yml up -d

# Run migrations
go run cmd/migrate.go up

# Start development server
air

# Run tests
make test
```

### Staging Deployment

```bash
# Build and push
docker build -t registry.example.com/bookkeeper:staging-$(git rev-parse --short HEAD) .
docker push registry.example.com/bookkeeper:staging-$(git rev-parse --short HEAD)

# Deploy
kubectl --context=staging set image deployment/bookkeeper api=registry.example.com/bookkeeper:staging-$(git rev-parse --short HEAD)

# Monitor rollout
kubectl --context=staging rollout status deployment/bookkeeper
```

### Production Deployment

```bash
# Tag release
git tag -a v1.2.0 -m "Release version 1.2.0"
git push origin v1.2.0

# Run database migrations
kubectl --context=production exec -it $(kubectl --context=production get pods -l app=bookkeeper-migrate -o jsonpath='{.items[0].metadata.name}') -- /app/migrate up

# Deploy
kubectl --context=production set image deployment/bookkeeper api=registry.example.com/bookkeeper:v1.2.0

# Verify
kubectl --context=production rollout status deployment/bookkeeper
kubectl --context=production get pods -l app=bookkeeper
```

### Rollback

```bash
# Rollback to previous version
kubectl --context=production rollout undo deployment/bookkeeper

# Or rollback to specific revision
kubectl --context=production rollout undo deployment/bookkeeper --to-revision=5
```

---

## Environment Configuration Matrix

| Setting | Development | Staging | Production |
|---------|-------------|---------|------------|
| App Port | 8080 | 8080 | 8080 |
| DB Connection | Single instance | Primary + Replica | Primary + 2+ Replicas |
| Replicas | 1 | 3 | 3-20 (auto) |
| Bcrypt Cost | 12 | 12 | 12 |
| JWT Expiry | 24h | 24h | 24h |
| Rate Limit | 100 RPM | 60 RPM/user | 60 RPM/user |
| Log Level | debug | info | warn |
| SSL | None | Let's Encrypt | ALB SSL cert |
| Monitoring | Basic | Full | Full + Alerts |

---

## Zero-Downtime Deployment

### Blue-Green Deployment

```bash
# Deploy new version
kubectl apply -f k8s/deployment-blue.yaml

# Wait for readiness
kubectl wait --for=condition=available deployment/bookkeeper-blue

# Switch traffic
kubectl patch service bookkeeper -p '{"spec":{"selector":{"version":"blue"}}}'

# Scale down old
kubectl scale deployment bookkeeper-green --replicas=0
```

### Canary Deployment

```yaml
# k8s/canary-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: bookkeeper-canary
spec:
  replicas: 1
  template:
    spec:
      containers:
      - name: api
        image: bookkeeper:v1.2.0
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: bookkeeper-canary
  annotations:
    nginx.ingress.kubernetes.io/canary: "true"
    nginx.ingress.kubernetes.io/canary-weight: "10"
```

---

## Incident Response

### Runbook: High CPU Usage

1. Check current metrics: `kubectl top pods -l app=bookkeeper`
2. Check for runaway processes: `kubectl exec -it <pod> -- top`
3. Check logs for errors: `kubectl logs -l app=bookkeeper --tail=100`
4. Scale up temporarily: `kubectl scale deployment bookkeeper --replicas=10`
5. Investigate root cause, then scale back down

### Runbook: Database Connection Exhaustion

1. Check connection pool: `SELECT count(*) FROM pg_stat_activity;`
2. Kill idle connections: `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state = 'idle' AND backend_start < NOW() - INTERVAL '1 hour';`
3. Increase pool size in application
4. Add connection pooler (PgBouncer)

### Runbook: Deployment Failure

1. Check deployment status: `kubectl rollout status deployment/bookkeeper`
2. Check pod logs: `kubectl logs -l app=bookkeeper`
3. Check events: `kubectl describe deployment bookkeeper`
4. Rollback: `kubectl rollout undo deployment/bookkeeper`

---

## References

- Testing Strategy: [testing-strategy.md](./testing-strategy.md)
- E2E Test Scenarios: [e2e-test-scenarios.md](./e2e-test-scenarios.md)
- OpenAPI Spec: ../04.Development-Contracts/openapi.yaml
- Security: ../04.Development-Contracts/security.md