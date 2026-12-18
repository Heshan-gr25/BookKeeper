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
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
)

type collectionRouteStore struct{ payment *models.InvoicePaymentRequest }

func (s *collectionRouteStore) CreateDraft(context.Context, *models.Invoice) error { return nil }
func (s *collectionRouteStore) MarkSent(context.Context, uuid.UUID, uuid.UUID) (time.Time, error) {
	return time.Now(), nil
}
func (s *collectionRouteStore) CreatePaymentRequest(_ context.Context, p *models.InvoicePaymentRequest, submit bool, _ *models.AuditLog) error {
	s.payment = p
	if p.ID == uuid.Nil {
		p.ID = uuid.New()
	}
	p.JournalEntryID = uuid.New()
	p.JournalState = models.JournalStateDraft
	if submit {
		p.JournalState = models.JournalStatePendingApproval
	}
	return nil
}

func TestLiveInvoiceCollectionSplitTenderRoute(t *testing.T) {
	jwt, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, tenders string
		want          int
	}{
		{"tenders sum to the amount", `[{"payment_method":"cash","amount":"60.00"},{"payment_method":"card","amount":"40.00","reference":"POS 4242"}]`, 202},
		{"tenders miss the amount", `[{"payment_method":"cash","amount":"60.00"},{"payment_method":"card","amount":"30.00"}]`, 400},
		{"unknown tender method", `[{"payment_method":"bitcoin","amount":"100.00"}]`, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &collectionRouteStore{}
			tenantID, actorID, invoiceID := uuid.New(), uuid.New(), uuid.New()
			token, err := jwt.SignAccessToken(actorID, tenantID, "actor@example.test", models.RoleCashier, models.PermissionsForRole(models.RoleCashier))
			if err != nil {
				t.Fatal(err)
			}
			router := api.NewRouter(config.Load(), &api.Dependencies{JWTManager: jwt, AccessIdentityVerifier: routerActiveIdentityVerifier{}, SubscriptionChecker: routerSubscriptionChecker{allowed: true}, AuthHandler: handler.NewAuthHandler(nil), WorkspaceHandler: handler.NewWorkspaceHandler(service.NewWorkspaceService(nil)), InvoiceHandler: handler.NewInvoiceHandler(service.NewInvoiceService(store, nil))})
			payload := `{"amount":"100.00","payment_date":"2026-01-01","tenders":` + tc.tenders + `,"notes":"Split collection","request_id":"` + uuid.New().String() + `"}`
			request := httptest.NewRequest(http.MethodPost, "/api/v1/invoices/"+invoiceID.String()+"/payments", strings.NewReader(payload))
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != tc.want {
				t.Fatalf("status=%d want=%d body=%s", response.Code, tc.want, response.Body)
			}
			if tc.want == 202 {
				if store.payment == nil || store.payment.PaymentMethod != "mixed" || len(store.payment.Tenders) != 2 {
					t.Fatalf("split not forwarded: %+v", store.payment)
				}
			} else if store.payment != nil {
				t.Fatal("rejected split reached storage")
			}
		})
	}
}

func TestLiveInvoiceCollectionRouteUsesWorkflowAndEffectivePermissions(t *testing.T) {
	jwt, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		role, method, amount, date string
		want                       int
	}{
		{models.RoleCashier, "cash", "10.25", "2026-01-01", 202},
		{models.RoleCashier, "bank_transfer", "10.25", "2026-01-01", 202},
		{models.RoleViewer, "cash", "10.25", "2026-01-01", 403},
		{models.RoleCashier, "cash", "1.001", "2026-01-01", 400},
		{models.RoleCashier, "cash", "10", "9999-01-01", 400},
	} {
		t.Run(tc.role+tc.method+tc.amount+tc.date, func(t *testing.T) {
			store := &collectionRouteStore{}
			tenantID, actorID, invoiceID := uuid.New(), uuid.New(), uuid.New()
			token, err := jwt.SignAccessToken(actorID, tenantID, "actor@example.test", tc.role, models.PermissionsForRole(tc.role))
			if err != nil {
				t.Fatal(err)
			}
			router := api.NewRouter(config.Load(), &api.Dependencies{JWTManager: jwt, AccessIdentityVerifier: routerActiveIdentityVerifier{}, SubscriptionChecker: routerSubscriptionChecker{allowed: true}, AuthHandler: handler.NewAuthHandler(nil), WorkspaceHandler: handler.NewWorkspaceHandler(service.NewWorkspaceService(nil)), InvoiceHandler: handler.NewInvoiceHandler(service.NewInvoiceService(store, nil))})
			requestID := uuid.New()
			payload := `{"amount":"` + tc.amount + `","payment_date":"` + tc.date + `","payment_method":"` + tc.method + `","reference":"BANK-REF","notes":"Part collection","request_id":"` + requestID.String() + `"}`
			request := httptest.NewRequest(http.MethodPost, "/api/v1/invoices/"+invoiceID.String()+"/payments", strings.NewReader(payload))
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()
			router.ServeHTTP(response, request)
			if response.Code != tc.want {
				t.Fatalf("status=%d want=%d body=%s", response.Code, tc.want, response.Body)
			}
			if tc.want == 202 && (store.payment == nil || store.payment.CreatedBy != actorID || store.payment.TenantID != tenantID || store.payment.PaymentMethod != tc.method || store.payment.PaymentDate.Format("2006-01-02") != tc.date || store.payment.Reference != "BANK-REF") {
				t.Fatalf("lost collection context: %+v", store.payment)
			}
			if tc.want != 202 && store.payment != nil {
				t.Fatal("denied collection reached storage")
			}
			if tc.want == 202 && store.payment.ID != requestID {
				t.Fatal("request retry identity lost")
			}
		})
	}
}
