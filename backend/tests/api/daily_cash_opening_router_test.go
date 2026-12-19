package api_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
)

func TestDailyCashOpeningRoutesEnforcePermissionsAndSubscription(t *testing.T) {
	jwt, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		role, method, path string
		active             bool
		want               int
	}{
		{models.RoleViewer, "POST", "/api/v1/daily-opening", true, 403},
		{models.RoleCashier, "POST", "/api/v1/daily-opening/not-a-uuid/approve", true, 403},
		{models.RoleCashier, "POST", "/api/v1/daily-opening/not-a-uuid/reject", true, 403},
		{models.RoleCashier, "POST", "/api/v1/daily-opening", false, 402},
		{models.RoleCashier, "POST", "/api/v1/daily-opening", true, 400},
		{models.RoleCashier, "GET", "/api/v1/daily-opening?date=invalid", true, 400},
		{models.RoleBranchAdmin, "POST", "/api/v1/daily-opening/not-a-uuid/approve", true, 400},
	} {
		t.Run(tc.role+tc.path+http.StatusText(tc.want), func(t *testing.T) {
			token, err := jwt.SignAccessToken(uuid.New(), uuid.New(), "cash@example.test", tc.role, models.PermissionsForRole(tc.role))
			if err != nil {
				t.Fatal(err)
			}
			router := api.NewRouter(config.Load(), &api.Dependencies{JWTManager: jwt, AccessIdentityVerifier: routerActiveIdentityVerifier{}, SubscriptionChecker: routerSubscriptionChecker{allowed: tc.active}, AuthHandler: handler.NewAuthHandler(nil), WorkspaceHandler: handler.NewWorkspaceHandler(service.NewWorkspaceService(nil))})
			req := httptest.NewRequest(tc.method, tc.path, strings.NewReader(`{"counted_cash":""}`))
			req.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, req)
			if response.Code != tc.want {
				t.Fatalf("status=%d want=%d body=%s", response.Code, tc.want, response.Body)
			}
		})
	}
}

func TestOpeningNewFundingRequiresJournalPermission(t *testing.T) {
	for _, source := range []string{"opening", "transfer"} {
		req := httptest.NewRequest("POST", "/api/v1/daily-opening", strings.NewReader(`{"source":"`+source+`","counted_cash":"5000"}`))
		req = req.WithContext(middleware.WithAuthContext(req.Context(), &middleware.AuthContext{UserID: uuid.New(), TenantID: uuid.New(), Permissions: []string{"cashbook:write"}}))
		response := httptest.NewRecorder()
		handler.NewWorkspaceHandler(service.NewWorkspaceService(nil)).SubmitDailyCashOpening(response, req)
		if response.Code != http.StatusForbidden {
			t.Fatalf("funding without permission: %d %s", response.Code, response.Body)
		}
	}
}
