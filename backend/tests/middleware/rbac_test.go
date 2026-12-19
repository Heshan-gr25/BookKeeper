package middleware_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

type accessIdentityVerifierFunc func(context.Context, uuid.UUID, uuid.UUID, string) (middleware.AccessIdentity, error)

func (f accessIdentityVerifierFunc) VerifyAccessIdentity(ctx context.Context, userID, tenantID uuid.UUID, claimedRole string) (middleware.AccessIdentity, error) {
	return f(ctx, userID, tenantID, claimedRole)
}

func TestAuthenticateAndRBACMiddleware(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}

	verifier := accessIdentityVerifierFunc(func(_ context.Context, _, _ uuid.UUID, role string) (middleware.AccessIdentity, error) {
		return middleware.AccessIdentity{Role: role}, nil
	})
	postHandler := middleware.Authenticate(jwtMgr, verifier)(
		middleware.RequirePermission(models.PermJournalPost)(
			http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(http.StatusOK)
			}),
		),
	)

	// 1. Missing token -> 401
	rec := httptest.NewRecorder()
	postHandler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/journals/post", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec.Code)
	}

	// 2. Cashier cannot post journals -> 403
	cashierToken, _ := jwtMgr.SignAccessToken(uuid.New(), uuid.New(), "cashier@firm.lk", models.RoleCashier, models.PermissionsForRole(models.RoleCashier))
	reqCashier := httptest.NewRequest(http.MethodPost, "/api/v1/journals/post", nil)
	reqCashier.Header.Set("Authorization", "Bearer "+cashierToken)
	recCashier := httptest.NewRecorder()
	postHandler.ServeHTTP(recCashier, reqCashier)
	if recCashier.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cashier posting journal, got %d", recCashier.Code)
	}

	// 3. Branch Admin can post journals -> 200
	adminToken, _ := jwtMgr.SignAccessToken(uuid.New(), uuid.New(), "admin@firm.lk", models.RoleBranchAdmin, models.PermissionsForRole(models.RoleBranchAdmin))
	reqAdmin := httptest.NewRequest(http.MethodPost, "/api/v1/journals/post", nil)
	reqAdmin.Header.Set("Authorization", "Bearer "+adminToken)
	recAdmin := httptest.NewRecorder()
	postHandler.ServeHTTP(recAdmin, reqAdmin)
	if recAdmin.Code != http.StatusOK {
		t.Fatalf("expected 200 for branch_admin posting journal, got %d", recAdmin.Code)
	}
}

func TestAuthenticateRejectsStaleIdentity(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}

	tests := []struct {
		name       string
		identity   middleware.AccessIdentity
		verifyErr  error
		wantStatus int
		wantRole   string
	}{
		{name: "inactive user", verifyErr: models.ErrStaleAccessIdentity, wantStatus: http.StatusUnauthorized},
		{name: "inactive tenant ancestor", verifyErr: models.ErrStaleAccessIdentity, wantStatus: http.StatusUnauthorized},
		{name: "role changed", identity: middleware.AccessIdentity{Role: models.RoleFirmAdmin}, wantStatus: http.StatusUnauthorized},
		{name: "active current identity", identity: middleware.AccessIdentity{Role: models.RoleBranchAdmin, MustChangePassword: true}, wantStatus: http.StatusOK, wantRole: models.RoleBranchAdmin},
		{name: "identity store unavailable", verifyErr: errors.New("database unavailable"), wantStatus: http.StatusServiceUnavailable},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			userID, tenantID := uuid.New(), uuid.New()
			token, err := jwtMgr.SignAccessToken(userID, tenantID, "user@example.com", models.RoleBranchAdmin, nil)
			if err != nil {
				t.Fatalf("sign access token: %v", err)
			}
			verifier := accessIdentityVerifierFunc(func(context.Context, uuid.UUID, uuid.UUID, string) (middleware.AccessIdentity, error) {
				return test.identity, test.verifyErr
			})

			var gotIdentity *middleware.AuthContext
			next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotIdentity, _ = middleware.FromContext(r.Context())
				w.WriteHeader(http.StatusOK)
			})
			authenticated := middleware.Authenticate(jwtMgr, verifier)(next)
			req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
			req.Header.Set("Authorization", "Bearer "+token)
			rec := httptest.NewRecorder()

			authenticated.ServeHTTP(rec, req)

			if rec.Code != test.wantStatus {
				t.Fatalf("Authenticate status = %d, want %d", rec.Code, test.wantStatus)
			}
			if test.wantStatus == http.StatusOK {
				if gotIdentity == nil || gotIdentity.Role != test.wantRole || !gotIdentity.MustChangePassword {
					t.Fatalf("authenticated identity = %#v, want role %q and password change required", gotIdentity, test.wantRole)
				}
				if models.HasPermission(gotIdentity.Role, models.PermJournalPost) != true {
					t.Fatal("permissions were not derived from the verified role")
				}
			}
		})
	}
}

func TestMustChangePasswordBlocksProtectedWrites(t *testing.T) {
	tests := []struct {
		name       string
		method     string
		path       string
		mustChange bool
		wantStatus int
	}{
		{"password change is allowed", http.MethodPost, "/api/v1/auth/change-password", true, http.StatusOK},
		{"profile is allowed", http.MethodGet, "/api/v1/auth/me", true, http.StatusOK},
		{"session listing is allowed", http.MethodGet, "/api/v1/auth/sessions", true, http.StatusOK},
		{"session revocation is allowed", http.MethodDelete, "/api/v1/auth/sessions/" + uuid.NewString(), true, http.StatusOK},
		{"logout is allowed", http.MethodPost, "/api/v1/auth/logout", true, http.StatusOK},
		{"logout all is allowed", http.MethodPost, "/api/v1/auth/logout-all", true, http.StatusOK},
		{"membership selection is allowed", http.MethodGet, "/api/v1/auth/memberships", true, http.StatusOK},
		{"protected write is blocked", http.MethodPost, "/api/v1/tenants", true, http.StatusForbidden},
		{"ordinary identity can write", http.MethodPost, "/api/v1/tenants", false, http.StatusOK},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusOK)
			})
			req := httptest.NewRequest(test.method, test.path, nil)
			req = req.WithContext(middleware.WithAuthContext(req.Context(), &middleware.AuthContext{
				UserID:             uuid.New(),
				TenantID:           uuid.New(),
				Role:               models.RoleFirmAdmin,
				MustChangePassword: test.mustChange,
			}))
			rec := httptest.NewRecorder()

			middleware.RequirePasswordChangeComplete(next).ServeHTTP(rec, req)

			if rec.Code != test.wantStatus {
				t.Fatalf("password-change middleware status = %d, want %d", rec.Code, test.wantStatus)
			}
		})
	}
}
