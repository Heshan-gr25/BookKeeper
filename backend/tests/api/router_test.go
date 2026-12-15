package api_test

import (
	"context"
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

type routerIdentityVerifier struct{}

func (routerIdentityVerifier) VerifyAccessIdentity(_ context.Context, _ uuid.UUID, _ uuid.UUID, role string) (middleware.AccessIdentity, error) {
	return middleware.AccessIdentity{Role: role, MustChangePassword: true}, nil
}

func TestHealthEndpoint(t *testing.T) {
	router := api.NewRouter(config.Load(), nil)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rec.Code)
	}
}

func TestRouterBlocksProtectedWriteUntilPasswordChanges(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}
	token, err := jwtMgr.SignAccessToken(
		uuid.New(), uuid.New(), "admin@example.com", models.RoleFirmAdmin,
		models.PermissionsForRole(models.RoleFirmAdmin),
	)
	if err != nil {
		t.Fatalf("sign access token: %v", err)
	}

	router := api.NewRouter(config.Load(), &api.Dependencies{
		JWTManager:             jwtMgr,
		AccessIdentityVerifier: routerIdentityVerifier{},
		AuthHandler:            handler.NewAuthHandler(service.NewAuthService(nil, nil, nil, 30, "test")),
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/tenants", strings.NewReader(`{"type":"business","name":"Blocked"}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("protected write status = %d, want %d", rec.Code, http.StatusForbidden)
	}
}
