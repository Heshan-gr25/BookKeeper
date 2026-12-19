package api_test

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type apiVoucherReader struct {
	tenant, id uuid.UUID
	book       models.BookType
}

func (s apiVoucherReader) GetVoucher(_ context.Context, tenant, id uuid.UUID) (*models.VoucherDocument, error) {
	if tenant != s.tenant || id != s.id {
		return nil, repository.ErrNotFound
	}
	return &models.VoucherDocument{ID: id, TenantID: tenant, BookType: s.book, State: models.JournalStatePosted, EntryDate: time.Now(), Lines: []models.VoucherLine{{AccountName: "Cash", AccountPurpose: "cash", Debit: decimal.NewFromInt(10)}, {AccountName: "Revenue", Credit: decimal.NewFromInt(10)}}, TotalDebits: decimal.NewFromInt(10), TotalCredits: decimal.NewFromInt(10)}, nil
}

type apiVoucherAudit struct{}

func (apiVoucherAudit) Log(context.Context, *models.AuditLog) error { return nil }
func TestVoucherRoutes(t *testing.T) {
	jwt, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	tenant, id := uuid.New(), uuid.New()
	for _, tc := range []struct {
		name, role, book, path string
		otherTenant, anonymous bool
		want                   int
	}{
		{name: "expired subscription permits PDF read", role: models.RoleAccountant, book: "cash", want: 200},
		{name: "cashier cash", role: models.RoleCashier, book: "cash", want: 200},
		{name: "salesperson cannot read cash", role: models.RoleSalesperson, book: "cash", want: 403},
		{name: "salesperson sales", role: models.RoleSalesperson, book: "sales", want: 200},
		{name: "cross tenant", role: models.RoleAccountant, book: "cash", otherTenant: true, want: 404},
		{name: "invalid ID", role: models.RoleAccountant, book: "cash", path: "invalid", want: 400},
		{name: "authentication required", book: "cash", anonymous: true, want: 401},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc := service.NewVoucherService(apiVoucherReader{tenant, id, models.BookType(tc.book)}, nil, apiVoucherAudit{})
			router := api.NewRouter(config.Load(), &api.Dependencies{JWTManager: jwt, AccessIdentityVerifier: routerActiveIdentityVerifier{}, SubscriptionChecker: routerSubscriptionChecker{allowed: false}, AuthHandler: handler.NewAuthHandler(nil), VoucherHandler: handler.NewVoucherHandler(svc)})
			path := tc.path
			if path == "" {
				path = id.String()
			}
			req := httptest.NewRequest(http.MethodGet, "/api/v1/journals/"+path+"/voucher.pdf", nil)
			if !tc.anonymous {
				scope := tenant
				if tc.otherTenant {
					scope = uuid.New()
				}
				token, err := jwt.SignAccessToken(uuid.New(), scope, "reader@test.example", tc.role, models.PermissionsForRole(tc.role))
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
			if tc.want == 200 && (out.Header().Get("Content-Type") != "application/pdf" || out.Header().Get("Cache-Control") != "private, no-store" || out.Body.String()[:5] != "%PDF-") {
				t.Fatal("invalid PDF response")
			}
		})
	}
}
