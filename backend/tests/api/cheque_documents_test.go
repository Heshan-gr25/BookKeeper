package api_test

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
	"net/http/httptest"
	"testing"
	"time"
)

type chequeNoPermissions struct{}

func (chequeNoPermissions) VerifyAccessIdentity(context.Context, uuid.UUID, uuid.UUID, string) (middleware.AccessIdentity, error) {
	return middleware.AccessIdentity{Role: models.RoleAccountant, Permissions: []string{}}, nil
}
func TestChequeDocumentRouteBoundaries(t *testing.T) {
	jwt, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, method, path          string
		anonymous, revoked, expired bool
		want                        int
	}{
		{name: "anonymous PDF", method: "GET", path: "/api/v1/cheques/bad/documents/receipt.pdf", anonymous: true, want: 401},
		{name: "revoked PDF", method: "GET", path: "/api/v1/cheques/bad/documents/receipt.pdf", revoked: true, want: 403},
		{name: "invalid PDF ID while read only", method: "GET", path: "/api/v1/cheques/bad/documents/receipt.pdf", expired: true, want: 400},
		{name: "invalid evidence ID", method: "GET", path: "/api/v1/cheques/bad/evidence", want: 400},
		{name: "expired upload", method: "POST", path: "/api/v1/cheques/bad/evidence", expired: true, want: 402},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var verifier middleware.AccessIdentityVerifier = routerActiveIdentityVerifier{}
			if tc.revoked {
				verifier = chequeNoPermissions{}
			}
			router := api.NewRouter(config.Load(), &api.Dependencies{JWTManager: jwt, AccessIdentityVerifier: verifier, SubscriptionChecker: routerSubscriptionChecker{allowed: !tc.expired}, AuthHandler: handler.NewAuthHandler(nil), ChequeDocumentHandler: handler.NewChequeDocumentHandler(nil)})
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if !tc.anonymous {
				token, err := jwt.SignAccessToken(uuid.New(), uuid.New(), "cheque@test.example", models.RoleAccountant, models.PermissionsForRole(models.RoleAccountant))
				if err != nil {
					t.Fatal(err)
				}
				req.Header.Set("Authorization", "Bearer "+token)
			}
			out := httptest.NewRecorder()
			router.ServeHTTP(out, req)
			if out.Code != tc.want {
				t.Fatalf("status=%d want=%d body=%s", out.Code, tc.want, out.Body)
			}
		})
	}
}
