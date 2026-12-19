// Package database manages the PostgreSQL connection pool, embedded SQL migrations,
// and tenant-scoped transactions for Row-Level Security (RLS).
package database

import (
	"context"
	"embed"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

// DB wraps a pgxpool.Pool for safe concurrent PostgreSQL access.
type DB struct {
	Pool *pgxpool.Pool
}

// Connect parses dsn, opens a configured connection pool, and verifies connectivity with a ping.
func Connect(ctx context.Context, dsn string) (*DB, error) {
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}
	cfg.MaxConns = 25
	cfg.MinConns = 2
	cfg.MaxConnLifetime = time.Hour

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("connect database: %w", err)
	}

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}

	return &DB{Pool: pool}, nil
}

// Close releases all pooled database connections on server shutdown.
func (db *DB) Close() {
	if db != nil && db.Pool != nil {
		db.Pool.Close()
	}
}

const migrationAdvisoryLockID int64 = 842901731

// RunMigrations applies version-tracked embedded SQL migrations via goose,
// guarded by a PostgreSQL advisory lock so concurrent multi-replica starts never race.
func (db *DB) RunMigrations(ctx context.Context) error {
	lockConn, err := db.Pool.Acquire(ctx)
	if err != nil {
		return fmt.Errorf("acquire migration lock connection: %w", err)
	}
	defer lockConn.Release()

	if _, err := lockConn.Exec(ctx, "SELECT pg_advisory_lock($1)", migrationAdvisoryLockID); err != nil {
		return fmt.Errorf("acquire migration advisory lock: %w", err)
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = lockConn.Exec(unlockCtx, "SELECT pg_advisory_unlock($1)", migrationAdvisoryLockID)
	}()

	// Ensure the public schema exists (handles freshly reset cloud Postgres/Neon instances).
	_, _ = lockConn.Exec(ctx, "CREATE SCHEMA IF NOT EXISTS public")

	// Wrap the pgxpool as a standard *sql.DB so Goose can track applied versions in `goose_db_version`.
	sqlDB := stdlib.OpenDBFromPool(db.Pool)
	defer func() { _ = sqlDB.Close() }()
	_, _ = sqlDB.ExecContext(ctx, "SET search_path TO public")

	// Point Goose at our embedded `migrations/*.sql` filesystem and apply any pending Up migrations.
	goose.SetBaseFS(migrationsFS)
	if err := goose.SetDialect("postgres"); err != nil {
		return fmt.Errorf("set goose dialect: %w", err)
	}
	if err := goose.UpContext(ctx, sqlDB, "migrations"); err != nil {
		return fmt.Errorf("apply migrations: %w", err)
	}
	return nil
}

// An administration change and its audit event share a short outer transaction.
// Existing tenant/identity transactions use savepoints inside that operation.
type operationKey struct{ db *DB }

func (db *DB) begin(ctx context.Context) (pgx.Tx, error) {
	if tx, ok := ctx.Value(operationKey{db}).(pgx.Tx); ok {
		return tx.Begin(ctx)
	}
	return db.Pool.Begin(ctx)
}

func (db *DB) Atomic(ctx context.Context, fn func(context.Context) error) error {
	tx, err := db.begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err = fn(context.WithValue(ctx, operationKey{db}, tx)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (db *DB) QueryRow(ctx context.Context, query string, args ...any) pgx.Row {
	if tx, ok := ctx.Value(operationKey{db}).(pgx.Tx); ok {
		return tx.QueryRow(ctx, query, args...)
	}
	return db.Pool.QueryRow(ctx, query, args...)
}

// WithTenantTx starts a transaction with PostgreSQL RLS app.tenant_id set locally.
func (db *DB) WithTenantTx(ctx context.Context, tenantID uuid.UUID, fn func(pgx.Tx) error) error {
	// Begin a PostgreSQL transaction; defer Rollback so any error or panic cleans up safely.
	tx, err := db.begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Set transaction-local session variable `app.tenant_id` (the `true` 3rd arg scopes it to this tx only).
	// PostgreSQL Row-Level Security (RLS) policies read this variable to block cross-tenant reads/writes.
	if _, err := tx.Exec(ctx, "SELECT set_config('app.tenant_id', $1, true)", tenantID.String()); err != nil {
		return fmt.Errorf("set tenant context: %w", err)
	}

	// Run caller's SQL inside the tenant-isolated transaction; commit only if fn returns nil.
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// BeginIdentityTx allows explicit cross-tenant identity operations such as
// hierarchy login and platform administration. Never use it for tenant CRUD.
func (db *DB) BeginIdentityTx(ctx context.Context) (pgx.Tx, error) {
	tx, err := db.begin(ctx)
	if err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, "SET LOCAL app.identity_access = 'on'"); err != nil {
		_ = tx.Rollback(ctx)
		return nil, err
	}
	return tx, nil
}
