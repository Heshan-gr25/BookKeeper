# Book-Keeper: Claude Code Guide

## Architecture Principles

### Stay Clean, Stay Simple

Book-Keeper follows a clean, sustainable architecture. Guide all work through these principles:

**1. Clean Architecture Layers**
```
┌─────────────────────────────────────┐
│  HTTP Handlers / Controllers        │  ← External Interface
├─────────────────────────────────────┤
│  Application Services / Use Cases   │  ← Business Logic
├─────────────────────────────────────┤
│  Domain Entities / Models           │  ← Core Business Rules
├─────────────────────────────────────┤
│  Repositories / Database            │  ← Data Access
└─────────────────────────────────────┘
```

**2. Keep It Simple, Stupid (KISS)**
- Don't over-engineer solutions
- Use the simplest approach that works
- Prefer obvious code over clever code
- One way to do things, not multiple approaches

**3. Single Responsibility Principle**
- Each function should do one thing well
- Each module should have one reason to change
- Small, focused types and functions

## Code Style & Conventions

### Go Naming Conventions

```go
// Good: Descriptive, concise names
func CalculateTax(amount float64, taxRate float64) float64

// Avoid: Abbreviated or vague names
func CalcTax(a, t float64) float64

// Good: Interfaces with clear intent
type JournalRepository interface {
    Create(ctx context.Context, entry *JournalEntry) error
    FindByID(ctx context.Context, id uuid.UUID) (*JournalEntry, error)
}

// Avoid: "Manager", "Service" suffixes unless context needs them
type JournalManager {} // ❌
type JournalService {}  // ❌
```

### Package Organization

```
internal/
├── api/              # HTTP handlers, request/response types
├── application/      # Use cases, application services
├── domain/           # Core entities, value objects, domain interfaces
├── infrastructure/   # Database, external services, implementations
└── shared/           # Common utilities, helpers
```

### Function Design

**Small Functions (< 50 lines)**
```go
func (h *Handler) CreateJournalEntry(c echo.Context) error {
    tenantID := getTenantFromContext(c)
    entry, err := h.validateRequest(c)
    if err != nil {
        return echo.NewHTTPError(400, err.Error())
    }
    entry.TenantID = tenantID
    if err := hUseCase.Create(c.Request().Context(), entry); err != nil {
        return err
    }
    return c.JSON(201, echo.Map{"id": entry.ID})
}
```

## Multi-Tenant Design

### Tenant Isolation

Every tenant-scoped table must include `tenant_id`:

```sql
CREATE TABLE journal_entries (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    -- ... other fields
    CONSTRAINT fk_tenant FOREIGN KEY (tenant_id) REFERENCES tenants(id)
);

CREATE INDEX idx_journal_entries_tenant ON journal_entries(tenant_id);
```

### Row-Level Security

Use PostgreSQL RLS for defense in depth:

```sql
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON journal_entries
    FOR ALL TO bookkeeper
    USING (tenant_id = current_setting('app.tenant_id')::UUID);
```

## Database Design

### Transactions

One transaction = one use case. Keep transactions short:

```go
func (r *Repository) CreateEntry(ctx context.Context, entry *JournalEntry) error {
    return r.db.WithContext(ctx).Transaction(func(tx *sql.Tx) error {
        // Validate within transaction
        if err := tx.Where("id = ?", entry.ID).First(&JournalEntry{}).Error; err == nil {
            return errors.New("entry already exists")
        }
        return tx.Create(entry).Error
    })
}
```

### Migrations

- One logical change per migration file
- Always include down migration
- Test rollback in CI

## Error Handling

### HTTP Errors

```go
type ErrorResponse struct {
    Code    string `json:"code"`
    Message string `json:"message"`
    Details any     `json:"details,omitempty"`
}

// Usage
return echo.NewHTTPError(400, &ErrorResponse{
    Code:    "VALIDATION_ERROR",
    Message: "Total debits must equal total credits",
    Details: map[string]any{"debits": 5000.00, "credits": 3000.00},
})
```

### Domain Errors

```go
var (
    ErrInsufficientPermissions = errors.New("insufficient permissions")
    ErrAccountLocked             = errors.New("account is locked")
)

// Wrap with context
return fmt.Errorf("%w: user %s cannot approve entry %s", 
    ErrInsufficientPermissions, userID, entryID)
```

## Testing Strategy

### Unit Tests

- Test business logic in isolation
- Use table-driven tests
- Aim for meaningful coverage, not 100%

```go
func TestValidateJournalEntry(t *testing.T) {
    tests := []struct {
        name      string
        entry     JournalEntry
        wantError bool
    }{
        {
            name: "balanced entry passes validation",
            entry: JournalEntry{Debits: 5000, Credits: 5000},
            wantError: false,
        },
        {
            name: "unbalanced entry fails validation",
            entry: JournalEntry{Debits: 5000, Credits: 3000},
            wantError: true,
        },
    }
    // ... test implementation
}
```

### Integration Tests

- Test database interactions
- Use test containers or test databases
- Clean up between tests

### API Tests

- Test through HTTP layer
- Use httptest or similar
- Verify responses match contract

## Security Best Practices

### Authentication

- bcrypt password hashing (cost factor 12)
- RS256 JWT tokens
- 24-hour access token expiry
- 30-day refresh token expiry

### Input Validation

- Validate at API boundary only
- Use validation libraries
- Sanitize HTML in text inputs
- Trim whitespace from strings

### Tenant Security

- Never trust tenant_id from request body
- Always extract from authenticated session
- Use RLS as defense in depth

## Performance Guidelines

### Caching

- Redis for session storage
- Cache computed results (trial balance, reports)
- Cache with appropriate TTL

### Pagination

```go
func (h *Handler) ListEntries(c echo.Context) error {
    limit := 50
    offset := 0
    // Parse from query params with limits
    if l, err := strconv.Atoi(c.QueryParam("limit")); err == nil && l <= 100 {
        limit = l
    }
    // Apply to query
}
```

### Database Optimization

- Use indexes on frequently queried columns
- Avoid N+1 queries with joins
- Use EXPLAIN ANALYZE to identify slow queries
- Consider read replicas for reporting

## Deployment & DevOps

### CI/CD Pipeline

1. Run unit tests
2. Run integration tests
3. Build Docker image
4. Run security scans
5. Deploy to staging
6. Manual verification
7. Deploy to production

### Rollback Strategy

- Always deploy with previous version running
- Database migrations must be backward compatible
- Use blue-green deployments for zero downtime

## Documentation

### Keep Docs Close to Code

- Put design docs alongside code
- Use inline comments sparingly (for WHY, not WHAT)
- Document complex algorithms
- Keep README updated

### ADRs for Architecture Decisions

- Document major decisions
- Include context, options, decision
- Update when superseded

## Code Review Checklist

Before submitting a PR, ensure:

- [ ] Tests written/updated
- [ ] Code follows naming conventions
- [ ] Functions are small and focused
- [ ] No sensitive data in logs
- [ ] Error messages are user-friendly
- [ ] Database migrations tested
- [ ] Documentation updated
- [ ] Performance impact considered

## Common Anti-Patterns to Avoid

### ❌ Anemic Domain Model
```go
// Bad: No business logic in model
type JournalEntry struct {
    ID      uuid.UUID
    Amount  float64
    Status  string
}

func CreateEntry(amount float64) *JournalEntry {
    return &JournalEntry{Amount: amount, Status: "draft"}
}
```

### ✅ Rich Domain Model
```go
// Good: Business logic in model
type JournalEntry struct {
    id      uuid.UUID
    amount  float64
    status  EntryStatus
}

func NewJournalEntry(amount float64) (*JournalEntry, error) {
    if amount <= 0 {
        return nil, ErrInvalidAmount
    }
    return &JournalEntry{
        id:     uuid.New(),
        amount: amount,
        status: EntryStatusDraft,
    }, nil
}

func (e *JournalEntry) Submit() error {
    if e.status != EntryStatusDraft {
        return ErrInvalidState
    }
    e.status = EntryStatusPendingApproval
    return nil
}
```

### ❌ God Objects
```go
// Bad: Many responsibilities
type AccountingService struct {
    db           *sql.DB
    emailService *EmailService
    taxService   *TaxService
    reportCache  *Cache
    // ... 20 more dependencies
}
```

### ✅ Single Responsibility
```go
// Good: Focused on one job
type JournalEntryService struct {
    repo Repository
}
```

## Getting Help

- Check existing documentation first
- Look at similar patterns in codebase
- Ask team members before making major changes
- Document decisions as ADRs

## Frontend & Scalability Architecture Rules

### Frontend Structure (`web/`)
- **Routing:** Always add new views as dedicated Next.js App Router pages (`app/(auth)/`, `app/(dashboard)/`, `app/admin/*`) wrapped by shared layouts (`DashboardShell`, `AdminShell`). Do not expand `components/app-dashboard.tsx` with new `activePage` tabs or inline forms.
- **API & Auth:** Import from domain modules in `lib/api/{auth,admin,workspace,http,tokens,types}.ts` (keeping `lib/api/client.ts` as a barrel only). Pass `authScope` (`"workspace"` or `"admin"`) on protected requests so `apiFetch` handles single-flight `401` token refresh automatically.
- **Data Fetching & State:** Use `@tanstack/react-query` hooks in `hooks/use-*-queries.ts` with structured query keys and mutation invalidation instead of manual `useEffect` + `useState` fetches.
- **Forms, Tables & UI:** Validate forms with `react-hook-form` + Zod schemas in `lib/validation/schemas.ts` (use integer cents via `parseLkrToCents` for LKR balance checks, never floats). Render tabular data with `components/ui/data-table.tsx` (`<DataTable />`) and build UI with Tailwind CSS + `components/ui/primitives.tsx` rather than inline `style={{}}` objects or new `globals.css` rules.

### Backend Scalability (`backend/`)
- **No SQL in Handlers:** Keep HTTP handlers thin (`handler → service → repository → models`).
- **Pagination & Query Shape:** Paginate all list endpoints with `models.ParsePageParams` / `models.PageMeta` and use grouped CTEs or joins rather than correlated subqueries.
- **Stateless Horizontal Scaling:** Store uploaded files through `internal/storage.ReceiptStore` (never raw `os.Create` in handlers), keep migrations guarded by PostgreSQL advisory locks (with `cmd/migrate` + `AUTO_MIGRATE=false` for multi-replica deploys), rate-limit auth endpoints via `middleware.RateLimit`, and wrap hot subscription checks in `middleware.CachedSubscriptionChecker`.

## Git Workflow for AI Agents

- For every completed and verified change:
  1. Create or switch to the appropriate scoped branch from `develop` (e.g., `feat/<topic>`, `fix/<topic>`, `polish/<topic>`, `chore/<topic>`).
  2. Stage and commit only the relevant changes with a clear conventional commit message.
  3. Push the scoped branch to `origin`.
  4. Merge the scoped branch into `develop` and push `develop` to `origin`.
- Never commit or push directly to `main`.
- After every UI change in `web/`, rebuild and restart the `bookkeeper-web` Docker container (`docker compose up -d --build web`) so `localhost:3000` reflects the latest UI.
- Apply all UI styling, animations, transitions, and dropdown upgrades consistently across both the main workspace (`/`, `components/app-dashboard.tsx`) and the Admin Backoffice (`/admin/*`, `components/ui/primitives.tsx`, `components/ui/custom-select.tsx`, `components/admin/admin-shell.tsx`), using the centralized motion tokens in `app/globals.css` and `CustomSelect` instead of native `<select>`.
