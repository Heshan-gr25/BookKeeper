package middleware_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

func TestAuthenticateAndRBACMiddleware(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}

	postHandler := middleware.Authenticate(jwtMgr)(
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

	// 2. Accountant cannot post journals -> 403
	accToken, _ := jwtMgr.SignAccessToken(uuid.New(), uuid.New(), "acc@firm.lk", models.RoleAccountant, models.PermissionsForRole(models.RoleAccountant))
	reqAcc := httptest.NewRequest(http.MethodPost, "/api/v1/journals/post", nil)
	reqAcc.Header.Set("Authorization", "Bearer "+accToken)
	recAcc := httptest.NewRecorder()
	postHandler.ServeHTTP(recAcc, reqAcc)
	if recAcc.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for accountant posting journal, got %d", recAcc.Code)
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
