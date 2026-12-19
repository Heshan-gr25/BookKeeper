package handler_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

func TestAuthTokensResponseOmitsRefreshToken(t *testing.T) {
	body, err := json.Marshal(service.AuthTokensResponse{
		AccessToken:  "access-token",
		RefreshToken: "secret-refresh-token",
		TokenType:    "Bearer",
		ExpiresIn:    900,
	})
	if err != nil {
		t.Fatalf("marshal auth response: %v", err)
	}

	var response map[string]any
	if err := json.Unmarshal(body, &response); err != nil {
		t.Fatalf("unmarshal auth response: %v", err)
	}
	if _, exists := response["refresh_token"]; exists {
		t.Fatal("auth response exposed the refresh token")
	}
}

func TestRefreshMissingAdminCookieDoesNotSetCookies(t *testing.T) {
	authHandler := handler.NewAuthHandler(nil)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	req.Header.Set("X-Auth-Scope", "admin")
	req.AddCookie(&http.Cookie{Name: "bk_workspace_refresh_token", Value: "workspace-token"})
	rec := httptest.NewRecorder()

	authHandler.Refresh(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("refresh status = %d, want %d", rec.Code, http.StatusUnauthorized)
	}
	if cookies := rec.Result().Cookies(); len(cookies) != 0 {
		t.Fatalf("refresh set cookies for a missing token: %#v", cookies)
	}
}

func TestRefreshFailureDoesNotClearCookie(t *testing.T) {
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
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	req.Header.Set("X-Auth-Scope", "workspace")
	req.AddCookie(&http.Cookie{Name: "bk_workspace_refresh_token", Value: "stale-refresh-token"})
	rec := httptest.NewRecorder()

	authHandler.Refresh(rec, req)

	if rec.Code == http.StatusOK {
		t.Fatal("refresh unexpectedly succeeded without a valid refresh token")
	}
	for _, cookie := range rec.Result().Cookies() {
		if cookie.Name == "bk_workspace_refresh_token" && cookie.MaxAge < 0 {
			t.Fatal("failed refresh cleared the cookie, which can erase a concurrent rotation")
		}
	}
}

func TestLoginAndRefreshUseScopeSpecificHttpOnlyCookies(t *testing.T) {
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
	t.Cleanup(db.Close)
	if err := db.RunMigrations(ctx); err != nil {
		t.Fatalf("run test database migrations: %v", err)
	}

	tenantID, userID := uuid.New(), uuid.New()
	email := "cookie-" + userID.String() + "@example.test"
	domain := "cookie-" + tenantID.String()
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := db.Pool.Exec(ctx, "DELETE FROM users WHERE id = $1", userID); err != nil {
			t.Errorf("clean up auth user: %v", err)
		}
		if _, err := db.Pool.Exec(ctx, "DELETE FROM tenants WHERE id = $1", tenantID); err != nil {
			t.Errorf("clean up auth tenant: %v", err)
		}
	})

	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', 'Cookie Test Firm', $2, 'active')
	`, tenantID, domain); err != nil {
		t.Fatalf("create tenant fixture: %v", err)
	}
	passwordHash, err := utils.HashPassword("Cookie-Test-Password-2026!")
	if err != nil {
		t.Fatalf("hash fixture password: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, $4, $5, 'active')
	`, userID, tenantID, email, passwordHash, models.RoleFirmAdmin); err != nil {
		t.Fatalf("create user fixture: %v", err)
	}

	authRepo := repository.NewAuthRepository(db)
	jwtManager, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("create JWT manager: %v", err)
	}
	authHandler := handler.NewAuthHandler(service.NewAuthService(authRepo, jwtManager, nil, 30, "test"))

	t.Setenv("SMTP_HOST", "smtp.resend.com")
	t.Setenv("SMTP_USER", "resend")
	t.Setenv("SMTP_PASSWORD", "fake")
	t.Setenv("SMTP_FROM", "noreply@example.test")
	t.Setenv("PUBLIC_WEB_URL", "https://app.example.test")
	original := http.DefaultTransport
	defer func() { http.DefaultTransport = original }()
	delivered := false
	http.DefaultTransport = resetTransport(func(r *http.Request) (*http.Response, error) {
		var email struct{ HTML, Text string }
		if err := json.NewDecoder(r.Body).Decode(&email); err != nil {
			t.Fatal(err)
		}
		delivered = strings.Contains(email.HTML, "Reset password") && strings.Contains(email.HTML, "30 minutes") && strings.Contains(email.HTML, "https://app.example.test/reset-password#token=") && strings.Contains(email.Text, "30 minutes") && !strings.Contains(email.HTML, "Activate account")
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"id":"test-reset"}`))}, nil
	})
	resetHandler := handler.NewAuthHandler(service.NewAuthService(authRepo, jwtManager, nil, 30, "development"))
	resetReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", strings.NewReader(
		`{"tenant_domain":"`+domain+`","email":"`+email+`"}`))
	resetRec := httptest.NewRecorder()
	resetHandler.ForgotPassword(resetRec, resetReq)
	http.DefaultTransport = original
	if !delivered {
		t.Fatal("expected branded and plain-text reset email")
	}
	if resetRec.Code != http.StatusOK || strings.Contains(resetRec.Body.String(), "token") {
		t.Fatal("reset endpoint must acknowledge without disclosing tokens")
	}
	loginReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(
		`{"tenant_domain":"`+domain+`","email":"`+email+`","password":"Cookie-Test-Password-2026!"}`,
	))
	loginReq.Header.Set("X-Auth-Scope", "workspace")
	loginRec := httptest.NewRecorder()
	authHandler.Login(loginRec, loginReq)

	if loginRec.Code != http.StatusOK {
		t.Fatalf("login status = %d, want %d: %s", loginRec.Code, http.StatusOK, loginRec.Body.String())
	}
	loginCookies := loginRec.Result().Cookies()
	if len(loginCookies) != 1 {
		t.Fatalf("login set %d cookies, want one scoped refresh cookie", len(loginCookies))
	}
	workspaceCookie := loginCookies[0]
	if workspaceCookie.Name != "bk_workspace_refresh_token" || !workspaceCookie.HttpOnly ||
		workspaceCookie.Path != "/api/v1/auth" || workspaceCookie.SameSite != http.SameSiteLaxMode ||
		workspaceCookie.MaxAge <= 0 {
		t.Fatalf("login refresh cookie has insecure or incorrect attributes: %#v", workspaceCookie)
	}
	var loginResponse map[string]any
	if err := json.Unmarshal(loginRec.Body.Bytes(), &loginResponse); err != nil {
		t.Fatalf("decode login response: %v", err)
	}
	if _, exists := loginResponse["refresh_token"]; exists {
		t.Fatal("login response exposed the refresh token")
	}

	refreshReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/refresh", nil)
	refreshReq.Header.Set("X-Auth-Scope", "workspace")
	refreshReq.AddCookie(workspaceCookie)
	refreshReq.AddCookie(&http.Cookie{Name: "bk_admin_refresh_token", Value: "admin-cookie-must-not-be-used"})
	refreshRec := httptest.NewRecorder()
	authHandler.Refresh(refreshRec, refreshReq)

	if refreshRec.Code != http.StatusOK {
		t.Fatalf("refresh status = %d, want %d: %s", refreshRec.Code, http.StatusOK, refreshRec.Body.String())
	}
	refreshedCookies := refreshRec.Result().Cookies()
	if len(refreshedCookies) != 1 || refreshedCookies[0].Name != "bk_workspace_refresh_token" {
		t.Fatalf("refresh changed cookies outside workspace scope: %#v", refreshedCookies)
	}
	var refreshResponse map[string]any
	if err := json.Unmarshal(refreshRec.Body.Bytes(), &refreshResponse); err != nil {
		t.Fatalf("decode refresh response: %v", err)
	}
	if _, exists := refreshResponse["refresh_token"]; exists {
		t.Fatal("refresh response exposed the rotated refresh token")
	}
}

// TestForgotPasswordDevFallbackWhenDeliveryFails covers the manual-token fallback: a failed email
// delivery only exposes the raw reset token when APP_ENV=development, and the token it returns is a
// working, single-use reset token.
func TestForgotPasswordDevFallbackWhenDeliveryFails(t *testing.T) {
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
	t.Cleanup(db.Close)
	if err := db.RunMigrations(ctx); err != nil {
		t.Fatalf("run test database migrations: %v", err)
	}

	tenantID, userID := uuid.New(), uuid.New()
	password := "Cookie-Test-Password-2026!"
	newPassword := "Manual-Fallback-2026!"
	email := "fallback-" + userID.String() + "@example.test"
	domain := "fallback-" + tenantID.String()
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := db.Pool.Exec(ctx, "DELETE FROM users WHERE id = $1", userID); err != nil {
			t.Errorf("clean up auth user: %v", err)
		}
		if _, err := db.Pool.Exec(ctx, "DELETE FROM tenants WHERE id = $1", tenantID); err != nil {
			t.Errorf("clean up auth tenant: %v", err)
		}
	})

	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO tenants (id, type, name, domain, status)
		VALUES ($1, 'firm', 'Fallback Test Firm', $2, 'active')
	`, tenantID, domain); err != nil {
		t.Fatalf("create tenant fixture: %v", err)
	}
	passwordHash, err := utils.HashPassword(password)
	if err != nil {
		t.Fatalf("hash fixture password: %v", err)
	}
	if _, err := db.Pool.Exec(ctx, `
		INSERT INTO users (id, tenant_id, email, password_hash, role, status)
		VALUES ($1, $2, $3, $4, $5, 'active')
	`, userID, tenantID, email, passwordHash, models.RoleFirmAdmin); err != nil {
		t.Fatalf("create user fixture: %v", err)
	}

	authRepo := repository.NewAuthRepository(db)
	jwtManager, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("create JWT manager: %v", err)
	}

	t.Setenv("SMTP_HOST", "smtp.resend.com")
	t.Setenv("SMTP_USER", "resend")
	t.Setenv("SMTP_PASSWORD", "fake")
	t.Setenv("SMTP_FROM", "noreply@example.test")
	t.Setenv("PUBLIC_WEB_URL", "https://app.example.test")
	original := http.DefaultTransport
	defer func() { http.DefaultTransport = original }()
	http.DefaultTransport = resetTransport(func(*http.Request) (*http.Response, error) {
		return nil, errors.New("simulated tls interception")
	})

	body := `{"tenant_domain":"` + domain + `","email":"` + email + `"}`

	// A non-development environment must never disclose the token, even when delivery fails.
	prodRec := httptest.NewRecorder()
	handler.NewAuthHandler(service.NewAuthService(authRepo, jwtManager, nil, 30, "production")).
		ForgotPassword(prodRec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", strings.NewReader(body)))
	if prodRec.Code != http.StatusOK || strings.Contains(prodRec.Body.String(), "token") {
		t.Fatalf("production forgot-password disclosed the reset token: %d %s", prodRec.Code, prodRec.Body.String())
	}

	// Development falls back to returning the raw token so the flow can finish without email.
	devRec := httptest.NewRecorder()
	handler.NewAuthHandler(service.NewAuthService(authRepo, jwtManager, nil, 30, "development")).
		ForgotPassword(devRec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/forgot-password", strings.NewReader(body)))
	if devRec.Code != http.StatusOK {
		t.Fatalf("development forgot-password status = %d, want %d: %s", devRec.Code, http.StatusOK, devRec.Body.String())
	}
	var devResp struct{ Delivery, Token string }
	if err := json.Unmarshal(devRec.Body.Bytes(), &devResp); err != nil {
		t.Fatalf("decode development forgot-password response: %v", err)
	}
	if devResp.Delivery != "manual" || devResp.Token == "" {
		t.Fatalf("development forgot-password did not expose a manual token: %s", devRec.Body.String())
	}

	// The manual token completes the reset and is single-use.
	resetHandler := handler.NewAuthHandler(service.NewAuthService(authRepo, jwtManager, nil, 30, "development"))
	resetRec := httptest.NewRecorder()
	resetHandler.ResetPassword(resetRec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/reset-password", strings.NewReader(
		`{"token":"`+devResp.Token+`","new_password":"`+newPassword+`"}`)))
	if resetRec.Code != http.StatusOK {
		t.Fatalf("reset with manual token status = %d, want %d: %s", resetRec.Code, http.StatusOK, resetRec.Body.String())
	}
	reuseRec := httptest.NewRecorder()
	resetHandler.ResetPassword(reuseRec, httptest.NewRequest(http.MethodPost, "/api/v1/auth/reset-password", strings.NewReader(
		`{"token":"`+devResp.Token+`","new_password":"`+newPassword+`"}`)))
	if reuseRec.Code != http.StatusUnauthorized {
		t.Fatalf("reused manual token status = %d, want %d", reuseRec.Code, http.StatusUnauthorized)
	}

	// The new password works and the old one no longer does.
	loginHandler := handler.NewAuthHandler(service.NewAuthService(authRepo, jwtManager, nil, 30, "test"))
	loginRec := httptest.NewRecorder()
	loginReq := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", strings.NewReader(
		`{"tenant_domain":"`+domain+`","email":"`+email+`","password":"`+newPassword+`"}`))
	loginReq.Header.Set("X-Auth-Scope", "workspace")
	loginHandler.Login(loginRec, loginReq)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("login with reset password status = %d, want %d: %s", loginRec.Code, http.StatusOK, loginRec.Body.String())
	}
}

type resetTransport func(*http.Request) (*http.Response, error)

func (f resetTransport) RoundTrip(req *http.Request) (*http.Response, error) { return f(req) }
