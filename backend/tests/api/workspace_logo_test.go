package api_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
	"github.com/google/uuid"
)

type workspaceLogoRepositoryStub struct {
	keys map[uuid.UUID]string
}

func (r *workspaceLogoRepositoryStub) GetWorkspaceLogoKey(_ context.Context, tenantID uuid.UUID) (string, error) {
	if key := r.keys[tenantID]; key != "" {
		return key, nil
	}
	return "", service.ErrWorkspaceLogoNotFound
}

func (r *workspaceLogoRepositoryStub) SetWorkspaceLogoKey(_ context.Context, tenantID uuid.UUID, key string) error {
	if r.keys == nil {
		r.keys = make(map[uuid.UUID]string)
	}
	r.keys[tenantID] = key
	return nil
}

func TestWorkspaceLogoUploadAcceptsPNGAndJPEG(t *testing.T) {
	for _, tc := range []struct {
		name string
		data []byte
	}{{"png", workspaceLogoPNG(t)}, {"jpeg", workspaceLogoJPEG(t)}} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &workspaceLogoRepositoryStub{keys: make(map[uuid.UUID]string)}
			logoService := service.NewWorkspaceLogoService(repo, storage.NewLocalReceiptStore(t.TempDir(), ""))
			logoHandler := handler.NewWorkspaceLogoHandler(logoService)
			tenantID := uuid.New()
			request := workspaceLogoUploadRequest(t, tenantID, "client-selected-name.png", tc.data)
			response := httptest.NewRecorder()

			logoHandler.UploadLogo(response, request)

			if response.Code != http.StatusNoContent {
				t.Fatalf("upload status = %d, want %d; body=%s", response.Code, http.StatusNoContent, response.Body)
			}
			if key := repo.keys[tenantID]; key == "" || key == "client-selected-name.png" {
				t.Fatalf("stored logo key = %q, want a server-generated key", key)
			}
		})
	}
}

func TestWorkspaceLogoUploadRejectsUnsupportedTypeAndFilesOverTwoMiB(t *testing.T) {
	for _, tc := range []struct {
		name string
		data []byte
	}{
		{name: "unsupported type", data: []byte("<svg></svg>")},
		{name: "oversized file", data: bytes.Repeat([]byte{0x41}, (2<<20)+1)},
	} {
		t.Run(tc.name, func(t *testing.T) {
			repo := &workspaceLogoRepositoryStub{keys: make(map[uuid.UUID]string)}
			logoService := service.NewWorkspaceLogoService(repo, storage.NewLocalReceiptStore(t.TempDir(), ""))
			logoHandler := handler.NewWorkspaceLogoHandler(logoService)
			request := workspaceLogoUploadRequest(t, uuid.New(), "logo.bin", tc.data)
			response := httptest.NewRecorder()

			logoHandler.UploadLogo(response, request)

			if response.Code != http.StatusBadRequest {
				t.Fatalf("upload status = %d, want %d; body=%s", response.Code, http.StatusBadRequest, response.Body)
			}
			if len(repo.keys) != 0 {
				t.Fatalf("metadata writes = %d, want none", len(repo.keys))
			}
		})
	}
}

func TestWorkspaceLogoRoutesKeepReadAvailableWithoutSubscription(t *testing.T) {
	jwt, err := utils.NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	logoHandler := handler.NewWorkspaceLogoHandler(service.NewWorkspaceLogoService(
		&workspaceLogoRepositoryStub{keys: make(map[uuid.UUID]string)},
		storage.NewLocalReceiptStore(t.TempDir(), ""),
	))

	for _, tc := range []struct {
		name         string
		role         string
		method       string
		path         string
		writeAllowed bool
		wantStatus   int
	}{
		{name: "admin read allowed while subscription expired", role: models.RoleBranchAdmin, method: http.MethodGet, path: "/api/v1/workspace/settings/logo", writeAllowed: false, wantStatus: http.StatusNoContent},
		{name: "cashier read denied", role: models.RoleCashier, method: http.MethodGet, path: "/api/v1/workspace/settings/logo", writeAllowed: true, wantStatus: http.StatusForbidden},
		{name: "admin upload denied while subscription expired", role: models.RoleBranchAdmin, method: http.MethodPut, path: "/api/v1/workspace/settings/logo", writeAllowed: false, wantStatus: http.StatusPaymentRequired},
	} {
		t.Run(tc.name, func(t *testing.T) {
			token, err := jwt.SignAccessToken(uuid.New(), uuid.New(), "logo@example.test", tc.role, models.PermissionsForRole(tc.role))
			if err != nil {
				t.Fatal(err)
			}
			router := api.NewRouter(config.Load(), &api.Dependencies{
				JWTManager:             jwt,
				AccessIdentityVerifier: routerActiveIdentityVerifier{},
				SubscriptionChecker:    routerSubscriptionChecker{allowed: tc.writeAllowed},
				AuthHandler:            handler.NewAuthHandler(nil),
				WorkspaceHandler:       handler.NewWorkspaceHandler(service.NewWorkspaceService(nil)),
				WorkspaceLogoHandler:   logoHandler,
			})
			request := httptest.NewRequest(tc.method, tc.path, nil)
			request.Header.Set("Authorization", "Bearer "+token)
			response := httptest.NewRecorder()

			router.ServeHTTP(response, request)

			if response.Code != tc.wantStatus {
				t.Fatalf("route status = %d, want %d; body=%s", response.Code, tc.wantStatus, response.Body)
			}
		})
	}
}

func workspaceLogoUploadRequest(t *testing.T, tenantID uuid.UUID, filename string, data []byte) *http.Request {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("CreateFormFile() error = %v", err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatalf("write multipart file: %v", err)
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("multipart close: %v", err)
	}
	request := httptest.NewRequest(http.MethodPut, "/api/v1/workspace/settings/logo", &body)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	return request.WithContext(middleware.WithAuthContext(request.Context(), &middleware.AuthContext{
		UserID:   uuid.New(),
		TenantID: tenantID,
	}))
}

func workspaceLogoPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.RGBA{R: 1, G: 2, B: 3, A: 255})
	var data bytes.Buffer
	if err := png.Encode(&data, img); err != nil {
		t.Fatalf("png.Encode() error = %v", err)
	}
	return data.Bytes()
}

func workspaceLogoJPEG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.RGBA{R: 1, G: 2, B: 3, A: 255})
	var data bytes.Buffer
	if err := jpeg.Encode(&data, img, nil); err != nil {
		t.Fatalf("jpeg.Encode() error = %v", err)
	}
	return data.Bytes()
}
