package middleware_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
)

func TestAuditAccessRejectsOperationalRolesEvenWithOverride(t *testing.T) {
	jwt, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	for _, role := range []string{models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin, models.RoleAccountant, models.RoleCashier, models.RoleSalesperson, models.RoleViewer} {
		t.Run(role, func(t *testing.T) {
			allowed := role == models.RoleProductOwner || role == models.RoleFirmAdmin || role == models.RoleBusinessOwner || role == models.RoleBranchAdmin
			if models.HasPermission(role, models.PermAuditView) != allowed {
				t.Fatal("incorrect default audit permission")
			}
			// Simulate a pre-existing branch grant and an access token issued before the policy change.
			verifier := accessIdentityVerifierFunc(func(context.Context, uuid.UUID, uuid.UUID, string) (middleware.AccessIdentity, error) {
				return middleware.AccessIdentity{Role: role, Permissions: []string{models.PermAuditView}}, nil
			})
			h := middleware.Authenticate(jwt, verifier)(middleware.RequirePermission(models.PermAuditView)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(http.StatusOK) })))
			token, err := jwt.SignAccessToken(uuid.New(), uuid.New(), "staff@example.test", role, []string{models.PermAuditView})
			if err != nil {
				t.Fatal(err)
			}
			for _, suffix := range []string{"", "?format=csv", "?event_type=AUTH.LOGIN"} {
				r := httptest.NewRequest(http.MethodGet, "/api/v1/audit-logs"+suffix, nil)
				r.Header.Set("Authorization", "Bearer "+token)
				w := httptest.NewRecorder()
				h.ServeHTTP(w, r)
				want := http.StatusForbidden
				if allowed {
					want = http.StatusOK
				}
				if w.Code != want {
					t.Fatalf("%s: got %d, want %d", suffix, w.Code, want)
				}
			}
		})
	}
}

func TestRevokedAllPermissionsStayEmptyWithoutRoleDefaultFallback(t *testing.T) {
	ac := &middleware.AuthContext{
		UserID:      uuid.New(),
		TenantID:    uuid.New(),
		Role:        models.RoleViewer,
		Permissions: []string{},
	}
	if ac.HasPermission(models.PermReportsView) {
		t.Fatal("expected explicit empty permission slice to deny reports:view")
	}
	ctx := middleware.WithAuthContext(context.Background(), ac)
	if middleware.ContextHasPermission(ctx, models.RoleViewer, models.PermReportsView) {
		t.Fatal("expected ContextHasPermission to honor explicit empty permission slice")
	}
}
