# Book-Keeper: Backend Structure

## Overview

This document defines the Go backend architecture for Book-Keeper, a multi-tenant SaaS accounting platform.

---

## Project Structure

```
backend/
├── cmd/
│   └── server/
│       └── main.go              # Application entry point
├── internal/
│   ├── api/
│   │   ├── handler/             # HTTP handlers
│   │   │   ├── auth_handler.go
│   │   │   ├── journal_handler.go
│   │   │   ├── transaction_handler.go
│   │   │   └── report_handler.go
│   │   └── router.go            # Route registration
│   ├── config/
│   │   └── config.go            # Environment variables
│   ├── database/
│   │   ├── connection.go        # DB connection pool
│   │   └── migrations/          # Database migrations
│   ├── middleware/
│   │   ├── auth.go              # JWT validation
│   │   ├── tenant.go            # Tenant context
│   │   ├── logging.go           # Request logging
│   │   └── cors.go              # CORS handling
│   ├── models/
│   │   ├── user.go              # User model
│   │   ├── journal.go           # Journal entry model
│   │   ├── transaction.go       # Transaction model
│   │   └── account.go           # Chart of accounts model
│   ├── repository/
│   │   ├── user_repo.go         # User data access
│   │   ├── journal_repo.go      # Journal data access
│   │   └── transaction_repo.go  # Transaction data access
│   ├── service/
│   │   ├── auth_service.go      # Authentication logic
│   │   ├── journal_service.go   # Journal business logic
│   │   └── report_service.go    # Report generation
│   ├── utils/
│   │   ├── errors.go            # Error handling
│   │   ├── pagination.go        # Pagination helpers
│   │   └── validation.go        # Input validation
│   └── context/
│       └── context.go           # Request context types
├── pkg/
│   └── errors/
│       └── errors.go            # Error types
├── sql/
│   ├── migrations/              # SQL migration files
│   └── queries/                 # SQLC query files
├── migrations/
│   └── *.sql                    # Database schema migrations
├── Dockerfile
├── go.mod
├── go.sum
└── Makefile
```

---

## Key Components

### 1. Entry Point (`cmd/server/main.go`)

```go
func main() {
    cfg := config.Load()
    db := database.Connect(cfg.DatabaseDSN)
    redis := redis.Connect(cfg.RedisURL)

    router := chi.NewRouter()

    // Register middleware
    router.Use(middleware.Logger)
    router.Use(middleware.Recoverer)
    router.Use(middleware.CORS)

    // Register routes
    api.RegisterRoutes(router, db, redis)

    // Start server
    addr := fmt.Sprintf(":%d", cfg.Port)
    log.Fatal(http.ListenAndServe(addr, router))
}
```

### 2. Database Connection (`internal/database/connection.go`)

```go
type Database struct {
    *sql.DB
    poolSize int
}

func Connect(dsn string) (*Database, error) {
    db, err := pgxpool.New(context.Background(), dsn)
    if err != nil {
        return nil, fmt.Errorf("failed to connect to database: %w", err)
    }

    return &Database{
        DB:       db,
        poolSize: 10,
    }, nil
}

// Connection pool configuration
// PoolMaxConns: 50
// PoolMinConns: 5
// MaxLifetime: 1h
```

### 3. Middleware (`internal/middleware/`)

#### Auth Middleware (`auth.go`)

```go
type ContextKey string

const (
    TenantIDKey ContextKey = "tenant_id"
    UserIDKey   ContextKey = "user_id"
    RoleKey     ContextKey = "role"
)

func Auth(jwtSecret string) chi.MiddlewareFunc {
    return func(next http.Handler) http.Handler {
        return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            tokenString := r.Header.Get("Authorization")
            if tokenString == "" {
                http.Error(w, "missing authorization header", http.StatusUnauthorized)
                return
            }

            token, err := jwt.Parse(tokenString, func(token *jwt.Token) (interface{}, error) {
                return []byte(jwtSecret), nil
            })

            if err != nil || !token.Valid {
                http.Error(w, "invalid token", http.StatusUnauthorized)
                return
            }

            claims := token.Claims.(jwt.MapClaims)

            // Inject context values
            ctx := context.WithValue(r.Context(), TenantIDKey, claims["tenant_id"])
            ctx = context.WithValue(ctx, UserIDKey, claims["user_id"])
            ctx = context.WithValue(ctx, RoleKey, claims["role"])

            next.ServeHTTP(w, r.WithContext(ctx))
        })
    }
}
```

#### Tenant Middleware (`tenant.go`)

```go
func Tenant(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        tenantID := context.Value(r.Context(), TenantIDKey).(string)

        // Set tenant context for database queries
        ctx := pgx.NewContextWithConnection(r.Context(), tenantID)

        next.ServeHTTP(w, r.WithContext(ctx))
    })
}
```

### 4. Repository Pattern (`internal/repository/`)

#### Journal Repository (`journal_repo.go`)

```go
type JournalRepository struct {
    db *database.Database
}

func (r *JournalRepository) Create(ctx context.Context, entry *models.JournalEntry) error {
    query := `
        INSERT INTO journal_entries (
            id, tenant_id, date, description, 
            state, created_by, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, NOW())
    `
    _, err := r.db.Exec(ctx, query, entry.ID, entry.TenantID, entry.Date,
        entry.Description, entry.State, entry.CreatedBy)
    return err
}

func (r *JournalRepository) GetByID(ctx context.Context, id, tenantID string) (*models.JournalEntry, error) {
    query := `
        SELECT id, tenant_id, date, description, state, 
               created_by, approved_by, posted_by, 
               created_at, approved_at, posted_at
        FROM journal_entries
        WHERE id = $1 AND tenant_id = $2
    `
    row := r.db.QueryRow(ctx, query, id, tenantID)

    var entry models.JournalEntry
    err := row.Scan(&entry.ID, &entry.TenantID, &entry.Date, &entry.Description,
        &entry.State, &entry.CreatedBy, &entry.ApprovedBy, &entry.PostedBy,
        &entry.CreatedAt, &entry.ApprovedAt, &entry.PostedAt)

    return &entry, err
}
```

### 5. Service Layer (`internal/service/`)

#### Journal Service (`journal_service.go`)

```go
type JournalService struct {
    repo *JournalRepository
    validator *validation.Validator
}

func (s *JournalService) CreateEntry(ctx context.Context, req *CreateJournalRequest) error {
    // 1. Validate input
    if err := s.validator.Validate(req); err != nil {
        return err
    }

    // 2. Verify tenant authorization
    tenantID := ctx.Value(middleware.TenantIDKey).(string)
    if req.TenantID != tenantID {
        return errors.New("unauthorized")
    }

    // 3. Verify debit = credit
    totalDebit := float64(0)
    totalCredit := float64(0)
    for _, line := range req.LineItems {
        if line.DebitCredit == "debit" {
            totalDebit += line.Amount
        } else {
            totalCredit += line.Amount
        }
    }

    if totalDebit != totalCredit {
        return errors.New("unbalanced journal entry")
    }

    // 4. Create journal entry
    entry := &models.JournalEntry{
        ID:          uuid.NewString(),
        TenantID:    req.TenantID,
        Date:        req.Date,
        Description: req.Description,
        State:       models.StateDraft,
        CreatedBy:   req.CreatedBy,
        CreatedAt:   time.Now(),
    }

    return s.repo.Create(ctx, entry)
}
```

### 6. HTTP Handlers (`internal/api/handler/`)

#### Journal Handler (`journal_handler.go`)

```go
type JournalHandler struct {
    service *service.JournalService
    response *response.Response
}

func (h *JournalHandler) CreateJournalEntry(w http.ResponseWriter, r *http.Request) {
    var req CreateJournalRequest
    if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
        h.response.Error(w, http.StatusBadRequest, "invalid request body")
        return
    }

    // Get tenant context
    tenantID := r.Context().Value(middleware.TenantIDKey).(string)
    userID := r.Context().Value(middleware.UserIDKey).(string)
    req.TenantID = tenantID
    req.CreatedBy = userID

    if err := h.service.CreateEntry(r.Context(), &req); err != nil {
        h.response.Error(w, http.StatusInternalServerError, err.Error())
        return
    }

    h.response.JSON(w, http.StatusCreated, req)
}

func (h *JournalHandler) GetJournalEntry(w http.ResponseWriter, r *http.Request) {
    id := chi.URLParam(r, "id")
    tenantID := r.Context().Value(middleware.TenantIDKey).(string)

    entry, err := h.service.GetByID(r.Context(), id, tenantID)
    if err != nil {
        if errors.Is(err, sql.ErrNoRows) {
            h.response.Error(w, http.StatusNotFound, "journal entry not found")
            return
        }
        h.response.Error(w, http.StatusInternalServerError, err.Error())
        return
    }

    h.response.JSON(w, http.StatusOK, entry)
}
```

### 7. Request Context (`internal/context/context.go`)

```go
type RequestContext struct {
    TenantID    string
    UserID      string
    Role        string
    Permissions []string
}

type Response struct{}

func (r *Response) JSON(w http.ResponseWriter, statusCode int, data interface{}) {
    w.Header().Set("Content-Type", "application/json")
    w.WriteHeader(statusCode)
    json.NewEncoder(w).Encode(data)
}

func (r *Response) Error(w http.ResponseWriter, statusCode int, message string) {
    r.JSON(w, statusCode, map[string]string{"error": message})
}
```

---

## Database Layer

### SQLC Configuration (`sqlc.yaml`)

```yaml
version: "2"
sql_version: "postgresql"
packages:
  - path: "internal/models"
    queries: "sql/queries"
    schema: "sql/schema.sql"
    engine: "pgx"
    emit_json_tags: true
    emit_prepared_queries: false
    emit_interface: false
    emit_eq_valid: true
```

### Migration Structure (`sql/migrations/`)

```sql
-- 001_initial_schema.sql
CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    parent_id UUID REFERENCES tenants(id),
    domain TEXT UNIQUE,
    status TEXT DEFAULT 'active',
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_tenants_parent ON tenants(parent_id);
```

---

## Dependency Injection

### Service Initialization (`cmd/server/main.go`)

```go
func main() {
    cfg := config.Load()

    // Database
    db, err := database.Connect(cfg.DatabaseDSN)
    if err != nil {
        log.Fatal(err)
    }

    // Repositories
    userRepo := repository.NewUserRepository(db)
    journalRepo := repository.NewJournalRepository(db)
    transactionRepo := repository.NewTransactionRepository(db)

    // Services
    authService := service.NewAuthService(userRepo, cfg.JwtSecret)
    journalService := service.NewJournalService(journalRepo)
    reportService := service.NewReportService(db, transactionRepo)

    // Handlers
    authHandler := handler.NewAuthHandler(authService)
    journalHandler := handler.NewJournalHandler(journalService)
    reportHandler := handler.NewReportHandler(reportService)

    // Router
    r := chi.NewRouter()

    // Public routes
    r.Post("/api/v1/auth/login", authHandler.Login)
    r.Post("/api/v1/auth/otp/verify", authHandler.VerifyOtp)

    // Protected routes
    r.Group(func(r *chi.Mux) {
        r.Use(middleware.Auth(cfg.JwtSecret))
        r.Use(middleware.Tenant)

        // Journal routes
        r.Get("/api/v1/journal-entries", journalHandler.List)
        r.Get("/api/v1/journal-entries/{id}", journalHandler.Get)
        r.Post("/api/v1/journal-entries", journalHandler.Create)
        r.Put("/api/v1/journal-entries/{id}/approve", journalHandler.Approve)
        r.Put("/api/v1/journal-entries/{id}/post", journalHandler.Post)
    })

    log.Fatal(http.ListenAndServe(cfg.ServerAddr, r))
}
```

---

## Error Handling

### Custom Error Types (`pkg/errors/errors.go`)

```go
type AppError struct {
    Code    int
    Message string
    Err     error
}

func (e *AppError) Error() string {
    return e.Message
}

func (e *AppError) Unwrap() error {
    return e.Err
}

var (
    ErrUnauthorized   = &AppError{Code: 401, Message: "unauthorized"}
    ErrForbidden      = &AppError{Code: 403, Message: "forbidden"}
    ErrNotFound       = &AppError{Code: 404, Message: "not found"}
    ErrValidationError = &AppError{Code: 400, Message: "validation failed"}
)
```

---

## Testing Strategy

### Unit Tests

```go
func TestJournalService_CreateEntry_Valid(t *testing.T) {
    // Setup
    mockRepo := &MockJournalRepository{}
    service := service.NewJournalService(mockRepo)

    req := &CreateJournalRequest{
        TenantID:    "tenant-1",
        Date:        time.Now(),
        Description: "Test entry",
        LineItems: []LineItem{
            {AccountID: "acc-1", Amount: 100, DebitCredit: "debit"},
            {AccountID: "acc-2", Amount: 100, DebitCredit: "credit"},
        },
    }

    // Execute
    err := service.CreateEntry(context.Background(), req)

    // Verify
    assert.NoError(t, err)
    assert.True(t, mockRepo.CreateCalled)
}
```

### Integration Tests

```go
func TestJournalEndpoint_CreateEntry(t *testing.T) {
    // Setup test database
    db := setupTestDB(t)
    defer db.Close()

    // Setup handler
    repo := repository.NewJournalRepository(db)
    service := service.NewJournalService(repo)
    handler := handler.NewJournalHandler(service)

    // Create test request
    reqBody := `{"date":"2026-11-28","description":"Test","line_items":[...]}`

    // Execute
    w := httptest.NewRecorder()
    req := httptest.NewRequest("POST", "/api/v1/journal-entries", strings.NewReader(reqBody))
    req.Header.Set("Content-Type", "application/json")

    handler.CreateJournalEntry(w, req)

    // Verify
    assert.Equal(t, http.StatusCreated, w.Code)
}
```

---

## Deployment Considerations

### Docker Build

```dockerfile
# Dockerfile
FROM golang:1.22-alpine AS builder

WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download

COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /bookkeeper ./cmd/server

FROM alpine:latest
RUN apk --no-cache add ca-certificates

WORKDIR /app
COPY --from=builder /bookkeeper .

EXPOSE 8080
ENTRYPOINT ["./bookkeeper"]
```

### Health Checks

```go
func HealthCheck(w http.ResponseWriter, r *http.Request) {
    // Check database
    if err := db.Ping(); err != nil {
        http.Error(w, "database unavailable", http.StatusServiceUnavailable)
        return
    }

    // Check redis
    if err := redis.Ping(); err != nil {
        http.Error(w, "redis unavailable", http.StatusServiceUnavailable)
        return
    }

    w.WriteHeader(http.StatusOK)
    json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}
```

---

## Development Commands

### Makefile

```makefile
.PHONY: run test build migrate-up migrate-down

run:
	go run ./cmd/server

test:
	go test -v ./...

build:
	CGO_ENABLED=0 GOOS=linux go build -o /build/bookkeeper ./cmd/server

migrate-up:
	goose -dir sql/migrations postgres "postgres://user:pass@localhost/db" up

migrate-down:
	goose -dir sql/migrations postgres "postgres://user:pass@localhost/db" down

sqlc:
	sqlc generate

swagger:
	swag init -o docs/swagger -g cmd/server/main.go

lint:
	golangci-lint run
```