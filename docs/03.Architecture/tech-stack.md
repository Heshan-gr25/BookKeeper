# Book-Keeper: Technology Stack

## Overview

This document defines the technology choices for Book-Keeper, a multi-tenant SaaS accounting platform for Sri Lanka.

---

## Frontend Stack

### Primary: Next.js 14 (App Router)

**Version**: 14.2.0+
**TypeScript Support**: Yes

| Package | Purpose | Version |
|---------|---------|---------|
| React | UI library | 19.x |
| Next.js | Framework | 14.x |
| Tailwind CSS | Styling | 3.4.x |
| React Hook Form | Form handling | 7.50.x |
| Zod | Schema validation | 3.22.x |
| Recharts | Charts and graphs | 2.12.x |
| React Query | Data fetching | 5.31.x |
| Lucide React | Icons | 0.370.x |

**Key Configuration** (`next.config.js`):
```javascript
{
  reactStrictMode: true,
  swcMinify: true,
  experimental: {
    serverActions: {
      bodySizeLimit: '4mb'
    }
  },
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL
  }
}
```

### Development Tools

| Tool | Purpose |
|------|---------|
| ESLint | Code linting |
| Prettier | Code formatting |
| Storybook | Component documentation |
| Vitest | Testing framework |

---

## Backend Stack

### Primary: Go 1.22+

**Version**: 1.22.0+
**Go Modules**: Enabled

| Package | Purpose | Version |
|---------|---------|---------|
| Chi Router | HTTP routing | 5.8.x |
| pgx | PostgreSQL driver | 5.6.x |
| sqlc | Type-safe SQL | 1.24.x |
| bcrypt | Password hashing | 1.1.x |
| golang-jwt | JWT handling | 5.0.x |
| go-playground/validator | Input validation | 10.13.x |
| Google UUID | UUID generation | 1.4.x |
| Shopspring Decimal | Financial calculations | 1.3.x |
| Go Redis | Redis client | 9.0.x |
| Zap | Logging | 1.26.x |

**Project Structure**:
```
cmd/
├── server/           # Application entry point
internal/
├── api/              # HTTP handlers
├── database/         # DB connection & migrations
├── middleware/       # Auth, logging, CORS
├── models/           # SQLC-generated models
├── repository/       # Data access layer
├── service/          # Business logic
└── utils/            # Helpers
pkg/
└── errors/           # Error handling
```

### Development Tools

| Tool | Purpose |
|------|---------|
| Go Mockery | Mocking |
| Testify | Testing assertions |
| Goose | Database migrations |
| Swag | API documentation |

---

## Database: PostgreSQL 15+

**Version**: 15.0+

| Extension | Purpose |
|-----------|---------|
| pgcrypto | UUID generation, encryption |
| pg_trgm | Fuzzy search |
| btree_gist | Check constraints |

**Key Features**:
- JSONB for semi-structured data
- Window functions for reporting
- Materialized views for caches
- Row-Level Security for multi-tenancy

---

## Infrastructure Stack

### Container Runtime

| Component | Version | Purpose |
|-----------|---------|---------|
| Docker | 24.x | Containerization |
| Docker Compose | 2.20.x | Local development |
| Nginx | 1.24.x | Reverse proxy, SSL |
| Prometheus | 2.45.x | Metrics collection |
| Grafana | 10.x | Dashboard visualization |
| Redis | 7.x | Caching, job queue |

### Environment Configuration

**Production (.env.production)**:
```bash
# Database
DB_HOST=postgres
DB_PORT=5432
DB_NAME=bookkeeper
DB_USER=bookkeeper
DB_PASSWORD=<from-secrets-manager>

# Redis
REDIS_URL=redis://redis:6379

# JWT
JWT_SECRET=<32-char-secret>
JWT_EXPIRY=900

# bcrypt
BCRYPT_COST=12

# App
PORT=8080
ENV=production
```

### CI/CD Platforms

| Platform | Purpose |
|----------|---------|
| GitHub Actions | CI/CD pipeline |
| Docker Hub | Image registry |
| Fly.io / AWS ECS | Deployment target |

---

## External Dependencies

### Payment Processing (Future)

| Provider | Purpose | Integration |
|----------|---------|-------------|
| Stripe | Subscription billing | PaymentIntents, Webhooks |

### Communication (Future)

| Provider | Purpose | Integration |
|----------|---------|-------------|
| Twilio | SMS notifications | Verify API |
| SendGrid | Email delivery | Transactional emails |

### File Storage

| Option | Purpose |
|--------|---------|
| MinIO | Local S3-compatible storage |
| AWS S3 | Production file storage |
| Cloudinary | Image optimization |

---

## Development Environment

### Local Stack (`docker-compose.yml`)

```yaml
version: '3.9'
services:
  postgres:
    image: postgres:15-alpine
    environment:
      POSTGRES_DB: bookkeeper_dev
      POSTGRES_USER: bookkeeper
      POSTGRES_PASSWORD: bookkeeper
    volumes:
      - ./postgres_data:/var/lib/postgresql/data
    ports: ["5432:5432"]

  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]

  minio:
    image: minio/minio:latest
    command: server /data
    ports: ["9000:9000"]
    environment:
      MINIO_ROOT_USER: minioadmin
      MINIO_ROOT_PASSWORD: minioadmin
```

### Required Tools

| Tool | Version | Install |
|------|---------|---------|
| Go | 1.22+ | `brew install go` |
| Node.js | 20.x | `nvm install 20` |
| Docker | 24.x | `brew install --cask docker` |
| SQLC CLI | 1.24.x | `brew install sqlc` |
| Swag | 1.16.x | `go install github.com/swaggo/swag/cmd/swag@latest` |

---

## Stack Rationale

### Why Go for Accounting Backend?

1. **Performance**: Compiled language, fast for financial calculations
2. **Concurrency**: Goroutines for report generation jobs
3. **Type Safety**: Catches errors at compile time
4. **Deployability**: Single binary, easy containerization
5. **Ecosystem**: Mature PostgreSQL drivers and libraries

### Why Next.js for Accounting Frontend?

1. **SEO/Performance**: SSR for faster initial loads
2. **Type Safety**: Full TypeScript support
3. **Developer Experience**: Component-based, hot reload
4. **Bundle Optimization**: Automatic code splitting
5. **Form Handling**: React Hook Form + Zod for complex validation

### Why PostgreSQL for Multi-Tenant Accounting?

1. **ACID Compliance**: Required for financial systems
2. **RLS Support**: Built-in tenant isolation
3. **JSONB**: Flexible schema for audit logs
4. **Window Functions**: Powerful reporting capabilities
5. **Maturity**: Proven at scale for financial applications