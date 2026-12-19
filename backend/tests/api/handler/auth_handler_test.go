package handler_test

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestCreateTenantRejectsBranchAdminBeforePersistence(t *testing.T) {
	defer func() {
		if recovered := recover(); recovered != nil {
			t.Fatalf("unauthorized tenant creation reached persistence: %v", recovered)
		}
	}()

	authService := service.NewAuthService(nil, nil, nil, 30, "test")
	authHandler := handler.NewAuthHandler(authService)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/tenants",
		strings.NewReader(`{"type":"branch","name":"Unauthorized Branch"}`))
	req = req.WithContext(middleware.WithAuthContext(req.Context(), &middleware.AuthContext{
		UserID:   uuid.New(),
		TenantID: uuid.New(),
		Role:     models.RoleBranchAdmin,
	}))
	rec := httptest.NewRecorder()

	authHandler.CreateTenant(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("CreateTenant status = %d, want %d", rec.Code, http.StatusForbidden)
	}
}

func TestHandleServiceErrorStatusMapping(t *testing.T) {
	cases := []struct {
		err        error
		wantStatus int
	}{
		{service.ErrInvalidInput, http.StatusBadRequest},
		{utils.ErrWeakPassword, http.StatusBadRequest},
		{utils.ErrPasswordTooLong, http.StatusBadRequest},
		{service.ErrInvalidCredentials, http.StatusUnauthorized},
		{service.ErrForbiddenRole, http.StatusForbidden},
		{service.ErrForbiddenTenant, http.StatusForbidden},
		{service.ErrTenantInactive, http.StatusForbidden},
		{service.ErrSelfApproval, http.StatusForbidden},
		{repository.ErrNotFound, http.StatusNotFound},
		{repository.ErrConflict, http.StatusConflict},
		{service.ErrInvalidTransition, http.StatusConflict},
		{service.ErrAccountLocked, http.StatusTooManyRequests},
		{errors.New("unexpected"), http.StatusInternalServerError},
	}

	for _, tc := range cases {
		rec := httptest.NewRecorder()
		handler.HandleServiceError(rec, tc.err)
		if rec.Code != tc.wantStatus {
			t.Errorf("HandleServiceError(%v) = %d, want %d", tc.err, rec.Code, tc.wantStatus)
		}
	}
}

func TestLogoutWritesAuditEvent(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	db, err := database.Connect(ctx, dsn)
	if err != nil {
		t.Fatalf("connect test database: %v", err)
	}
	t.Cleanup(func() { db.Close() })
	if err := db.RunMigrations(ctx); err != nil {
		t.Fatalf("run test database migrations: %v", err)
	}

	tenantID, userID := uuid.New(), uuid.New()
	domain := "logout-" + tenantID.String() + ".test"
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', 'Logout Test', $2, 'active')
	`, tenantID, domain); err != nil {
		t.Fatalf("create tenant fixture: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanupCancel()
		// Audited fixtures must survive until the disposable test database is removed.
		// Deleting their users or tenants would mutate append-only audit history.
		var hasAudit bool
		if err := db.Pool.QueryRow(cleanupCtx, "SELECT EXISTS (SELECT 1 FROM audit_logs WHERE tenant_id = $1)", tenantID).Scan(&hasAudit); err != nil {
			t.Errorf("check fixture audit history: %v", err)
			return
		}
		if hasAudit {
			return
		}
		if _, err := db.Pool.Exec(cleanupCtx, "DELETE FROM tenants WHERE id = $1", tenantID); err != nil {
			t.Errorf("clean up logout tenant: %v", err)
		}
	})
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, 'logout@example.test', 'test-hash', $3, 'active')
	`, userID, tenantID, models.RoleBranchAdmin); err != nil {
		t.Fatalf("create user fixture: %v", err)
	}

	rawToken := "logout-audit-test-token-" + uuid.NewString()
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, expires_at)
		VALUES ($1, $2, $3, NOW() + INTERVAL '1 day')
	`, userID, tenantID, utils.HashToken(rawToken)); err != nil {
		t.Fatalf("create refresh token fixture: %v", err)
	}
	authService := service.NewAuthService(
		repository.NewAuthRepository(db), nil, service.NewAuditService(repository.NewAuditRepository(db)), 30, "test",
	)
	authHandler := handler.NewAuthHandler(authService)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	req.Header.Set("X-Auth-Scope", "workspace")
	req.AddCookie(&http.Cookie{Name: "bk_workspace_refresh_token", Value: rawToken})
	rec := httptest.NewRecorder()

	authHandler.Logout(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("logout status = %d, want %d: %s", rec.Code, http.StatusOK, rec.Body.String())
	}

	var count int
	if err := db.Pool.QueryRow(ctx, `
		SELECT COUNT(*) FROM audit_logs
		WHERE tenant_id = $1 AND actor_id = $2 AND event_type = 'AUTH.LOGOUT' AND action = 'LOGOUT'
	`, tenantID, userID).Scan(&count); err != nil {
		t.Fatalf("query logout audit event: %v", err)
	}
	if count != 1 {
		t.Fatalf("logout audit event count = %d, want 1", count)
	}
}

func TestLogoutPreservesCookieWhenRevocationFails(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	poolConfig, err := pgxpool.ParseConfig("postgres://test:test@127.0.0.1:1/bookkeeper?sslmode=disable&connect_timeout=1")
	if err != nil {
		t.Fatalf("parse test database config: %v", err)
	}
	poolConfig.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		t.Fatalf("create test database pool: %v", err)
	}
	defer pool.Close()

	authService := service.NewAuthService(repository.NewAuthRepository(&database.DB{Pool: pool}), nil, nil, 30, "test")
	authHandler := handler.NewAuthHandler(authService)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	req.Header.Set("X-Auth-Scope", "workspace")
	req.AddCookie(&http.Cookie{Name: "bk_workspace_refresh_token", Value: "logout-failure-token"})
	rec := httptest.NewRecorder()

	authHandler.Logout(rec, req)
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("logout status = %d, want %d", rec.Code, http.StatusInternalServerError)
	}
	for _, cookie := range rec.Result().Cookies() {
		if cookie.Name == "bk_workspace_refresh_token" && cookie.MaxAge < 0 {
			t.Fatal("logout failure cleared the refresh cookie before revocation completed")
		}
	}
}

func TestDecodeJSONRejectsOversizedBody(t *testing.T) {
	oversized := bytes.Repeat([]byte("a"), handler.MaxRequestBodyBytes+1024)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(oversized))
	rec := httptest.NewRecorder()

	var dst map[string]any
	if err := handler.DecodeJSON(rec, req, &dst); err == nil {
		t.Fatal("expected error for body larger than 1 MiB")
	}
}
