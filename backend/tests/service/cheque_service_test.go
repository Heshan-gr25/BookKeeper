package service_test

import (
	"context"
	"errors"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/google/uuid"
	"testing"
)

func TestChequeEffectivePermissionsAndValidation(t *testing.T) {
	svc := service.NewWorkspaceService(nil)
	tenant, actor, id := uuid.New(), uuid.New(), uuid.New()
	revoked := middleware.WithAuthContext(context.Background(), &middleware.AuthContext{TenantID: tenant, UserID: actor, Role: models.RoleAccountant, Permissions: []string{}})
	if _, err := svc.ReceiveCheque(revoked, tenant, actor, models.RoleAccountant, models.ReceiveChequeInput{}); !errors.Is(err, service.ErrAccountingForbidden) {
		t.Fatalf("revoked receive allowed %v", err)
	}
	cashier := middleware.WithAuthContext(context.Background(), &middleware.AuthContext{TenantID: tenant, UserID: actor, Role: models.RoleAccountant, Permissions: []string{models.PermCashBookWrite}})
	for _, action := range []string{"deposit", "clear", "dishonour", "represent"} {
		if _, err := svc.ActOnCheque(cashier, tenant, actor, id, models.RoleAccountant, action, models.ChequeActionInput{}); !errors.Is(err, service.ErrAccountingForbidden) {
			t.Fatalf("cashier %s allowed %v", action, err)
		}
	}
	if _, err := svc.ReceiveCheque(cashier, tenant, actor, models.RoleAccountant, models.ReceiveChequeInput{}); !errors.Is(err, service.ErrInvalidInput) {
		t.Fatalf("invalid receipt accepted %v", err)
	}
	bank := middleware.WithAuthContext(context.Background(), &middleware.AuthContext{TenantID: tenant, UserID: actor, Role: models.RoleAccountant, Permissions: []string{models.PermBankReconcile}})
	for _, action := range []string{"deposit", "clear", "dishonour", "represent"} {
		if _, err := svc.ActOnCheque(bank, tenant, actor, id, models.RoleAccountant, action, models.ChequeActionInput{RequestID: uuid.New(), Date: "2099-01-01"}); !errors.Is(err, service.ErrInvalidInput) {
			t.Fatalf("future %s accepted %v", action, err)
		}
	}
}
