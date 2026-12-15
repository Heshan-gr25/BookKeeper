package handler_test

import (
	"bytes"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
)

func TestCreateTenantRejectsBranchAdminBeforePersistence(t *testing.T) {
	defer func() {
		if recovered := recover(); recovered != nil {
			t.Fatalf("unauthorized tenant creation reached persistence: %v", recovered)
		}
	}()

	authService := service.NewAuthService(nil, nil, nil, 30, "test")
	authHandler := handler.NewAuthHandler(authService)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/tenants",
		strings.NewReader(`{"type":"branch","name":"Unauthorized Branch"}`))
	req = req.WithContext(middleware.WithAuthContext(req.Context(), &middleware.AuthContext{
		UserID:   uuid.New(),
		TenantID: uuid.New(),
		Role:     models.RoleBranchAdmin,
	}))
	rec := httptest.NewRecorder()

	authHandler.CreateTenant(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("CreateTenant status = %d, want %d", rec.Code, http.StatusForbidden)
	}
}

func TestHandleServiceErrorStatusMapping(t *testing.T) {
	cases := []struct {
		err        error
		wantStatus int
	}{
		{service.ErrInvalidInput, http.StatusBadRequest},
		{utils.ErrWeakPassword, http.StatusBadRequest},
		{utils.ErrPasswordTooLong, http.StatusBadRequest},
		{service.ErrInvalidCredentials, http.StatusUnauthorized},
		{service.ErrForbiddenRole, http.StatusForbidden},
		{service.ErrForbiddenTenant, http.StatusForbidden},
		{service.ErrTenantInactive, http.StatusForbidden},
		{service.ErrSelfApproval, http.StatusForbidden},
		{repository.ErrNotFound, http.StatusNotFound},
		{repository.ErrConflict, http.StatusConflict},
		{service.ErrInvalidTransition, http.StatusConflict},
		{service.ErrAccountLocked, http.StatusTooManyRequests},
		{errors.New("unexpected"), http.StatusInternalServerError},
	}

	for _, tc := range cases {
		rec := httptest.NewRecorder()
		handler.HandleServiceError(rec, tc.err)
		if rec.Code != tc.wantStatus {
			t.Errorf("HandleServiceError(%v) = %d, want %d", tc.err, rec.Code, tc.wantStatus)
		}
	}
}

func TestDecodeJSONRejectsOversizedBody(t *testing.T) {
	oversized := bytes.Repeat([]byte("a"), handler.MaxRequestBodyBytes+1024)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(oversized))
	rec := httptest.NewRecorder()

	var dst map[string]any
	if err := handler.DecodeJSON(rec, req, &dst); err == nil {
		t.Fatal("expected error for body larger than 1 MiB")
	}
}
