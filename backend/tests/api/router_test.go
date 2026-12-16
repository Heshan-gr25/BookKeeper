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

type routerActiveIdentityVerifier struct{}

func (routerActiveIdentityVerifier) VerifyAccessIdentity(_ context.Context, _ uuid.UUID, _ uuid.UUID, role string) (middleware.AccessIdentity, error) {
	return middleware.AccessIdentity{Role: role}, nil
}

type routerSubscriptionFeatureChecker struct {
	enabled bool
}

func (c routerSubscriptionFeatureChecker) HasFeature(context.Context, uuid.UUID, string) (bool, error) {
	return c.enabled, nil
}

type routerSubscriptionChecker struct {
	allowed bool
}

func (c routerSubscriptionChecker) IsWriteAllowed(context.Context, uuid.UUID) (bool, error) {
	return c.allowed, nil
}

type routerApprovalStore struct{}

func (routerApprovalStore) List(context.Context, uuid.UUID, string) ([]*models.ApprovalRequest, error) {
	return []*models.ApprovalRequest{}, nil
}

func (routerApprovalStore) FindByID(_ context.Context, tenantID, approvalID uuid.UUID) (*models.ApprovalRequest, error) {
	return &models.ApprovalRequest{ID: approvalID, TenantID: tenantID}, nil
}

func (routerApprovalStore) FindByEntity(context.Context, uuid.UUID, string, uuid.UUID) (*models.ApprovalRequest, error) {
	return nil, nil
}

func (routerApprovalStore) SubmitJournal(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, *models.AuditLog) (*models.ApprovalRequest, error) {
	return nil, nil
}

func (routerApprovalStore) TransitionJournalByID(context.Context, uuid.UUID, uuid.UUID, string, uuid.UUID, string, *models.AuditLog) (*models.ApprovalRequest, error) {
	return nil, nil
}

func (routerApprovalStore) TransitionJournalByEntry(context.Context, uuid.UUID, uuid.UUID, string, uuid.UUID, string, *models.AuditLog) (*models.ApprovalRequest, error) {
	return nil, nil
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

func TestApprovalQueueReadsRequireJournalApprovalPermission(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}

	approvalID := uuid.New()
	for _, test := range []struct {
		role       string
		wantStatus int
	}{
		{role: models.RoleViewer, wantStatus: http.StatusForbidden},
		{role: models.RoleAccountant, wantStatus: http.StatusOK},
	} {
		for _, path := range []string{
			"/api/v1/approvals",
			"/api/v1/approvals/" + approvalID.String(),
		} {
			t.Run(test.role+"/"+path, func(t *testing.T) {
				token, err := jwtMgr.SignAccessToken(
					uuid.New(), uuid.New(), "viewer@example.com", test.role,
					models.PermissionsForRole(test.role),
				)
				if err != nil {
					t.Fatalf("sign access token: %v", err)
				}

				router := api.NewRouter(config.Load(), &api.Dependencies{
					JWTManager:                 jwtMgr,
					AccessIdentityVerifier:     routerActiveIdentityVerifier{},
					SubscriptionFeatureChecker: routerSubscriptionFeatureChecker{enabled: true},
					AuthHandler:                handler.NewAuthHandler(nil),
					ApprovalHandler: handler.NewApprovalHandler(
						service.NewApprovalService(routerApprovalStore{}),
					),
				})
				req := httptest.NewRequest(http.MethodGet, path, nil)
				req.Header.Set("Authorization", "Bearer "+token)
				rec := httptest.NewRecorder()

				router.ServeHTTP(rec, req)

				if rec.Code != test.wantStatus {
					t.Fatalf("approval read status = %d, want %d", rec.Code, test.wantStatus)
				}
			})
		}
	}
}

func TestApprovalRoutesRequireSubscriptionFeature(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}

	for _, tc := range []struct {
		name       string
		enabled    bool
		wantStatus int
	}{
		{name: "starter plan denied", enabled: false, wantStatus: http.StatusForbidden},
		{name: "eligible plan allowed", enabled: true, wantStatus: http.StatusOK},
	} {
		t.Run(tc.name, func(t *testing.T) {
			token, err := jwtMgr.SignAccessToken(
				uuid.New(), uuid.New(), "admin@example.com", models.RoleBranchAdmin,
				models.PermissionsForRole(models.RoleBranchAdmin),
			)
			if err != nil {
				t.Fatalf("sign access token: %v", err)
			}

			router := api.NewRouter(config.Load(), &api.Dependencies{
				JWTManager:                 jwtMgr,
				AccessIdentityVerifier:     routerActiveIdentityVerifier{},
				SubscriptionFeatureChecker: routerSubscriptionFeatureChecker{enabled: tc.enabled},
				AuthHandler:                handler.NewAuthHandler(nil),
				ApprovalHandler: handler.NewApprovalHandler(
					service.NewApprovalService(routerApprovalStore{}),
				),
			})
			req := httptest.NewRequest(http.MethodGet, "/api/v1/approvals", nil)
			req.Header.Set("Authorization", "Bearer "+token)
			rec := httptest.NewRecorder()

			router.ServeHTTP(rec, req)

			if rec.Code != tc.wantStatus {
				t.Fatalf("approval route status = %d, want %d", rec.Code, tc.wantStatus)
			}
		})
	}
}

func TestJournalWorkflowSubmissionRequiresSubscriptionFeature(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}
	token, err := jwtMgr.SignAccessToken(
		uuid.New(), uuid.New(), "admin@example.com", models.RoleBranchAdmin,
		models.PermissionsForRole(models.RoleBranchAdmin),
	)
	if err != nil {
		t.Fatalf("sign access token: %v", err)
	}

	router := api.NewRouter(config.Load(), &api.Dependencies{
		JWTManager:                 jwtMgr,
		AccessIdentityVerifier:     routerActiveIdentityVerifier{},
		SubscriptionFeatureChecker: routerSubscriptionFeatureChecker{enabled: false},
		AuthHandler:                handler.NewAuthHandler(nil),
		JournalHandler:             handler.NewJournalHandler(nil),
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/journals/"+uuid.NewString()+"/submit", strings.NewReader(`{}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("journal submission without approval entitlement status = %d, want %d", rec.Code, http.StatusForbidden)
	}
}

func TestExpiredSubscriptionReturnsPaymentRequiredBeforeFeatureGate(t *testing.T) {
	jwtMgr, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("jwt manager failed: %v", err)
	}
	token, err := jwtMgr.SignAccessToken(
		uuid.New(), uuid.New(), "admin@example.com", models.RoleBranchAdmin,
		models.PermissionsForRole(models.RoleBranchAdmin),
	)
	if err != nil {
		t.Fatalf("sign access token: %v", err)
	}

	router := api.NewRouter(config.Load(), &api.Dependencies{
		JWTManager:                 jwtMgr,
		AccessIdentityVerifier:     routerActiveIdentityVerifier{},
		SubscriptionChecker:        routerSubscriptionChecker{allowed: false},
		SubscriptionFeatureChecker: routerSubscriptionFeatureChecker{enabled: false},
		AuthHandler:                handler.NewAuthHandler(nil),
		ApprovalHandler: handler.NewApprovalHandler(
			service.NewApprovalService(routerApprovalStore{}),
		),
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/approvals", strings.NewReader(`{}`))
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusPaymentRequired {
		t.Fatalf("expired approval write status = %d, want %d", rec.Code, http.StatusPaymentRequired)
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
