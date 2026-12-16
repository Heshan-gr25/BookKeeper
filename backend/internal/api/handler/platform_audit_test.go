package handler

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/google/uuid"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

type platformFixture struct {
	*service.AuditService
	filter models.PlatformAuditFilter
}

func (s *platformFixture) Append(context.Context, *models.AuditLog) error { panic("unexpected write") }
func (s *platformFixture) ListForTenants(context.Context, uuid.UUID, []uuid.UUID, models.AuditFilter) ([]*models.AuditLog, error) {
	panic("unexpected workspace query")
}
func (s *platformFixture) PlatformEvents(_ context.Context, _ uuid.UUID, f models.PlatformAuditFilter, emit func(models.AuditLog) error) error {
	s.filter = f
	for i := 0; i < 3; i++ {
		if err := emit(models.AuditLog{ActorEmail: "=formula", EventType: "AUTH.LOGIN"}); err != nil {
			return err
		}
	}
	return nil
}
func TestPlatformAuditAccessAndExport(t *testing.T) {
	fixture := &platformFixture{}
	handler := NewAuditHandler(service.NewAuditService(fixture))
	ac := &middleware.AuthContext{TenantID: uuid.New(), UserID: uuid.New()}
	request := func(query string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/admin/audit-logs?"+query, nil)
		rec := httptest.NewRecorder()
		handler.Platform(rec, req.WithContext(middleware.WithAuthContext(req.Context(), ac)))
		return rec
	}
	for _, role := range []string{models.RoleFirmAdmin, models.RoleProductOwner} {
		ac.Role = role
		if slices.Contains(models.PermissionsForRole(role), models.PermPlatformAudit) != (role == models.RoleProductOwner) {
			t.Fatal("incorrect permission")
		}
		if role != models.RoleProductOwner && request("format=csv").Code != 403 {
			t.Fatal("workspace export allowed")
		}
	}
	if request("from=invalid").Code != 400 {
		t.Fatal("invalid date accepted")
	}
	res := request("limit=2&mine=true&firm=Serendib")
	if fixture.filter.Actor != ac.UserID.String() || fixture.filter.Firm != "Serendib" || strings.Count(res.Body.String(), "AUTH.LOGIN") != 2 || !strings.Contains(res.Body.String(), `"has_more":true`) {
		t.Fatal(res.Body.String())
	}
	res = request("format=csv&limit=1&offset=1")
	if fixture.filter.Limit != 0 || fixture.filter.Offset != 0 || strings.Count(res.Body.String(), "'=formula") != 3 {
		t.Fatal(res.Body.String())
	}
}
