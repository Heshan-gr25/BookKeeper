package api_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
)

func TestHealthEndpoint(t *testing.T) {
	router := api.NewRouter(config.Load(), nil)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/health", nil)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rec.Code)
	}
}
