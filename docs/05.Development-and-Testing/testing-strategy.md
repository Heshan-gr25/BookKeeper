# Book-Keeper: Testing Strategy

## Overview

This document defines the testing strategy, testing pyramid, and validation approaches for the Book-Keeper multi-tenant SaaS accounting platform. The testing approach ensures comprehensive coverage while maintaining fast feedback cycles.

---

## Testing Pyramid

```
     ┌─────────────────────────────────────┐
     │          E2E Tests  (5-10%)         │
     │      Real API, Real Database          │
     └─────────────────────────────────────┘
     ┌─────────────────────────────────────┐
     │          Integration (15-20%)       │
     │   Service layer, API endpoints      │
     └─────────────────────────────────────┘
     ┌─────────────────────────────────────┐
     │            Unit Tests (65-80%)      │
     │      Individual functions, models   │
     └─────────────────────────────────────┘
```

### Test Coverage Targets

| Component | Target Coverage | Minimum |
|-----------|-----------------|---------|
| Core Business Logic | 90% | 85% |
| Account Model | 95% | 90% |
| Journal Entry Engine | 90% | 85% |
| API Endpoints | 80% | 75% |
| Utilities | 80% | 70% |

---

## Test Environment Configuration

### Environments

| Environment | Database | API | External Services |
|-------------|----------|-----|-------------------|
| Development | Local SQLite/PostgreSQL | Local | Mocked |
| CI | Docker PostgreSQL | Local | Mocked |
| Staging | RDS/Postgres | Deployed | Real (test) |
| Production | RDS/Postgres | Deployed | Real (prod) |

### Test Database Setup

```bash
# Create test database
createdb bookkeeper_test

# Run migrations
goose -dir migrations postgres "postgres://user:pass@localhost/bookkeeper_test?sslmode=disable" up

# Seed test data
go run cmd/seed_test_data.go
```

### Environment Variables for Tests

```
APP_ENV=test
DB_HOST=localhost
DB_PORT=5432
DB_NAME=bookkeeper_test
DB_USER=test_user
DB_PASSWORD=test_password
JWT_SECRET=test-secret-key-32chars
BCrypt_COST=12
LOG_LEVEL=debug
```

---

## Unit Testing Guidelines

### Test Structure

Go test file organization:

```
account_test.go
├── TestAccount_Constructor
├── TestAccount_Validate
├── TestAccount_CalculateBalance
└── TestAccount_ApplyJournalEntry
```

### Test Cases Template

```go
func TestAccount_CalculateBalance(t *testing.T) {
  tests := []struct {
    name     string
    account  *Account
    expected float64
  }{
    {
      name: "asset account shows debit balance",
      account: &Account{
        Type: "asset",
        Transactions: []Transaction{
          {Debit: 100, Credit: 0},
          {Debit: 50, Credit: 0},
        },
      },
      expected: 150,
    },
    // Edge cases
    {
      name: "zero balance",
      account: &Account{Type: "asset", Transactions: []Transaction{}},
      expected: 0,
    },
  }

  for _, tt := range tests {
    t.Run(tt.name, func(t *testing.T) {
      result := tt.account.CalculateBalance()
      if result != tt.expected {
        t.Errorf("expected %f, got %f", tt.expected, result)
      }
    })
  }
}
```

### Test Data Generation

Use factory pattern for test data:

```go
package factories

type AccountFactory struct{}

func (f *AccountFactory) Create(opts ...AccountOption) *Account {
  account := &Account{
    ID:   uuid.New(),
    Code: fmt.Sprintf("%d", rand.Intn(1000)+1000),
    Name: "Test Account",
    Type: "asset",
  }
  for _, opt := range opts {
    opt(account)
  }
  return account
}

func WithType(accountType string) AccountOption {
  return func(a *Account) {
    a.Type = accountType
  }
}
```

---

## Integration Testing Guidelines

### API Endpoint Testing

```go
func TestJournalEntryAPI_Create(t *testing.T) {
  // Setup
  tenant := createTestTenant(t)
  user := createUser(t, tenant.ID, "accountant")
  db := setupTestDB(t)

  // Middleware setup
  router := setupRouterWithDB(db)

  // Test case
  t.Run("creates valid journal entry", func(t *testing.T) {
    requestBody := createJournalEntryRequest(t)

    resp := makeRequest(t, router, "POST", "/api/v1/journal-entries",
      requestBody, authenticatedHeader(user))

    assert.Equal(t, http.StatusCreated, resp.StatusCode)

    body, _ := io.ReadAll(resp.Body)
    var response CreateJournalEntryResponse
    json.Unmarshal(body, &response)

    assert.Equal(t, tenant.ID, response.TenantID)
    assert.Equal(t, "draft", response.State)
  })
}
```

### Database Integration Tests

```go
func TestJournalEntryRepository_Create(t *testing.T) {
  db := setupTestDB(t)
  repo := NewJournalEntryRepository(db)

  tenant := createTestTenant(t)
  entry := createTestJournalEntry(t, tenant.ID)

  created, err := repo.Create(context.Background(), entry)
  require.NoError(t, err)
  require.NotNil(t, created)

  // Verify stored in database
  fetched, err := repo.GetByID(context.Background(), created.ID)
  require.NoError(t, err)
  assert.Equal(t, entry.Amount, fetched.Amount)
}
```

---

## Database Testing Strategies

### PostgreSQL Test Containers

```go
func setupTestDB(t *testing.T) *pgxpool.Pool {
  ctx := context.Background()

  container, err := testcontainers.GenericContainer(ctx, testcontainers.GenericContainerRequest{
    ContainerRequest: dockertypes.ContainerConfig{
      Image: "postgres:15-alpine",
      Env: map[string]string{
        "POSTGRES_DB":       "bookkeeper_test",
        "POSTGRES_USER":     "test_user",
        "POSTGRES_PASSWORD": "test_password",
      },
      ExposedPorts: []string{"5432/tcp"},
    },
    WaitingFor: wait.ForListeningPort("5432/tcp"),
  })

  require.NoError(t, err)

  host, _ := container.Host(ctx)
  port, _ := container.MappedPort(ctx, "5432")
  dbURL := fmt.Sprintf("postgres://test_user:test_password@%s:%s/bookkeeper_test?sslmode=disable",
    host, port)

  pool, err := pgxpool.New(ctx, dbURL)
  require.NoError(t, err)

  // Run migrations
  runMigrations(t, pool)

  return pool
}
```

### Transaction Rollback Pattern

```go
func withTransaction(t *testing.T, db *pgxpool.Pool, fn func(*pgxpool.Tx)) {
  ctx := context.Background()
  tx, err := db.Begin(ctx)
  require.NoError(t, err)

  defer func() {
    require.NoError(t, tx.Rollback(ctx))
  }()

  fn(&tx)
}
```

---

## API Contract Testing

### OpenAPI Schema Validation

```go
func TestAPISpec_ValidatesAllEndpoints(t *testing.T) {
  spec, err := LoadOpenAPISpec("docs/04.Development-Contracts/openapi.yaml")
  require.NoError(t, err)

  for _, path := range spec.Paths {
    for _, method := range []string{"GET", "POST", "PUT", "DELETE"} {
      t.Run(fmt.Sprintf("%s_%s", method, path), func(t *testing.T) {
        // Validate request/response schemas
        validateSchema(t, spec, method, path)
      })
    }
  }
}
```

### Contract Test Examples

```go
func TestAPI_ContractCompliance(t *testing.T) {
  tests := []struct {
    name           string
    method         string
    endpoint       string
    request        interface{}
    expectedStatus int
    responseKeys   []string
  }{
    {
      name:           "login returns access token",
      method:         "POST",
      endpoint:       "/api/v1/auth/login",
      request:        loginRequest{Email: "test@example.com", Password: "Password123!"},
      expectedStatus: 200,
      responseKeys:   []string{"access_token", "token_type", "expires_in"},
    },
  }

  for _, tt := range tests {
    t.Run(tt.name, func(t *testing.T) {
      resp := makeAPIRequest(t, tt.method, tt.endpoint, tt.request)
      assert.Equal(t, tt.expectedStatus, resp.StatusCode)

      for _, key := range tt.responseKeys {
        assert.True(t, hasKey(resp.Body, key), "missing key: %s", key)
      }
    })
  }
}
```

---

## Multi-Tenant Testing

### Tenant Isolation Tests

```go
func TestTenantIsolation(t *testing.T) {
  db := setupTestDB(t)
  tenant1 := createTestTenant(t)
  tenant2 := createTestTenant(t)

  // Create data for both tenants
  createTestData(t, db, tenant1)
  createTestData(t, db, tenant2)

  t.Run("tenant 1 cannot access tenant 2 data", func(t *testing.T) {
    entries := queryJournalEntries(t, db, tenant1.ID)
    for _, entry := range entries {
      assert.Equal(t, tenant1.ID, entry.TenantID)
    }
  })

  t.Run("tenant queries are scoped", func(t *testing.T) {
    allEntries := getAllEntriesRegardlessOfTenant(t, db)
    tenant1Entries := getEntriesForTenant(t, db, tenant1.ID)

    assert.Less(t, len(tenant1Entries), len(allEntries))
  })
}
```

### Cross-Tenant Attack Prevention Tests

```go
func TestNoCrossTenantDataLeakage(t *testing.T) {
  // Attempt to access another tenant's data
  maliciousUserID := uuid.New()
  tenant1ID := uuid.New()
  tenant2ID := uuid.New()

  // Set tenant context to tenant1
  err := db.ExecContext(context.Background(), "SET app.tenant_id = $1", tenant1ID)
  require.NoError(t, err)

  // Try to query tenant2's tables
  var count int
  err = db.QueryRowContext(context.Background(),
    "SELECT COUNT(*) FROM journal_entries WHERE tenant_id = $1",
    tenant2ID).Scan(&count)

  // Should return 0 or error - no cross-tenant access
  assert.Equal(t, 0, count)
}
```

---

## Performance Testing

### Benchmark Tests

```go
func BenchmarkAccount_CalculateBalance(b *testing.B) {
  account := &Account{
    Type: "asset",
    Transactions: make([]Transaction, 10000),
  }

  for i := range account.Transactions {
    account.Transactions[i] = Transaction{
      Debit:  rand.Float64() * 1000,
      Credit: rand.Float64() * 1000,
    }
  }

  b.ResetTimer()
  for i := 0; i < b.N; i++ {
    account.CalculateBalance()
  }
}
```

### Load Testing Script

```bash
#!/bin/bash
# load_test.sh

echo "Running load test against /api/v1/journal-entries"

for i in {1..100}; do
  curl -X POST http://localhost:8080/api/v1/journal-entries \
    -H "Authorization: Bearer $TOKEN" \
    -H "Content-Type: application/json" \
    -d '{"date":"2024-01-15","description":"Load test entry","line_items":[{"account_id":"'$ACCOUNT_ID'","amount":100.00,"debit_credit":"debit"}]}' \
    &
done

wait
echo "Load test complete"
```

---

## Security Testing

### Authentication Tests

```go
func TestAuth_RateLimiting(t *testing.T) {
  // Make 6 failed login attempts
  for i := 0; i < 6; i++ {
    resp := loginWithInvalidCredentials(t)
    if i < 5 {
      assert.NotEqual(t, http.StatusTooManyRequests, resp.StatusCode)
    } else {
      assert.Equal(t, http.StatusTooManyRequests, resp.StatusCode)
    }
  }

  // Wait for lockout to expire
  time.Sleep(16 * time.Minute)

  // Should work now
  resp := loginWithValidCredentials(t)
  assert.Equal(t, http.StatusOK, resp.StatusCode)
}
```

### SQL Injection Tests

```go
func TestSQLInjection_Prevention(t *testing.T) {
  maliciousInputs := []string{
    "1'; DROP TABLE journal_entries; --",
    "' OR '1'='1",
    "1; DELETE FROM accounts;",
  }

  for _, input := range maliciousInputs {
    t.Run(input, func(t *testing.T) {
      resp := queryWithInput(t, input)
      assert.NotContains(t, resp.Body.String(), "DROP")
      assert.NotContains(t, resp.Body.String(), "DELETE")
    })
  }
}
```

---

## Test Automation

### CI/CD Pipeline

```yaml
# .github/workflows/test.yml
name: Run Tests

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:15-alpine
        env:
          POSTGRES_DB: bookkeeper_test
          POSTGRES_USER: test
          POSTGRES_PASSWORD: test
        ports:
          - 5432:5432

    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-go@v4
        with:
          go-version: '1.21'
      - name: Run unit tests
        run: go test -v -coverprofile=coverage.out ./...
      - name: Run integration tests
        run: go test -v -tags=integration ./...
      - name: Publish coverage
        uses: codecov/codecov-action@v3
```

### Test Coverage Report

```bash
# Generate coverage report
go test -coverprofile=coverage.out ./...
go tool cover -html=coverage.out
go tool cover -func=coverage.out | tail -n1
```

---

## Manual Testing Checklist

### Authentication Flow

- [ ] User registration works
- [ ] Email verification flow
- [ ] Login with valid credentials
- [ ] Login with invalid credentials (blocked)
- [ ] Password reset flow
- [ ] Multi-factor authentication (if enabled)
- [ ] Token refresh
- [ ] Token revocation (logout)

### Multi-Tenant Features

- [ ] Create new tenant
- [ ] Switch between tenants
- [ ] Data isolation (verify no cross-tenant access)
- [ ] Tenant deactivation
- [ ] Tenant deletion cascade

### Accounting Features

- [ ] Create chart of accounts
- [ ] Create journal entry (draft)
- [ ] Submit journal entry for approval
- [ ] Approve journal entry
- [ ] Post journal entry
- [ ] Verify trial balance
- [ ] Cancel journal entry (valid states)
- [ ] Generate income statement
- [ ] Generate balance sheet
- [ ] Create invoice
- [ ] Record payment
- [ ] Apply payment to invoice

### UI/UX Testing

- [ ] Dashboard loads correctly
- [ ] Quick action buttons work
- [ ] Data entry forms validate
- [ ] Error messages display properly
- [ ] Keyboard navigation
- [ ] Mobile responsiveness

---

## Test Data Management

### Test Data Strategy

1. **Static Test Data** - Fixed data used across tests
2. **Random Test Data** - Generated per test for isolation
3. **Snapshot Test Data** - Pre-seeded database states

### Data Generation Rules

```go
func generateTestData(tenantID uuid.UUID) TestData {
  return TestData{
    Accounts: []Account{
      {Code: "1000", Name: "Cash", Type: "asset"},
      {Code: "4000", Name: "Sales", Type: "revenue"},
      {Code: "5000", Name: "Rent", Type: "expense"},
    },
    Customers: []Customer{
      {Code: "CUST-001", Name: "Test Customer"},
    },
  }
}
```

---

## References

- Development Plan: [Development-Plan.md](./Development-Plan.md)
- OpenAPI spec: ../04.Development-Contracts/openapi.yaml
- Error handling: ../04.Development-Contracts/error-handling.md
- Data validation: ../04.Development-Contracts/data-validation.md
- Security testing: ../04.Development-Contracts/security.md