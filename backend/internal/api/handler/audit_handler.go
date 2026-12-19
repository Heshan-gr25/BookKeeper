package handler

import (
	"encoding/csv"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// AuditHandler exposes GET /api/v1/audit-logs (JSON or ?format=csv) for authorized roles (audit:view).
type AuditHandler struct {
	auditService *service.AuditService
}

func NewAuditHandler(auditService *service.AuditService) *AuditHandler {
	return &AuditHandler{auditService: auditService}
}

// List handles GET /api/v1/audit-logs?event_type=...&resource_type=...&limit=50&offset=0&format=csv.
func (h *AuditHandler) List(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))

	logs, err := h.auditService.ListForRole(r.Context(), ac.TenantID, ac.Role, models.AuditFilter{
		EventType:    r.URL.Query().Get("event_type"),
		ResourceType: r.URL.Query().Get("resource_type"),
		Limit:        limit,
		Offset:       offset,
	})
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if logs == nil {
		logs = []*models.AuditLog{}
	}

	if strings.EqualFold(r.URL.Query().Get("format"), "csv") {
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="audit-logs.csv"`)
		cw := csv.NewWriter(w)
		_ = cw.Write([]string{"timestamp", "event_type", "actor_email", "actor_role", "resource_type", "resource_id", "action", "status"})
		for _, item := range logs {
			_ = cw.Write([]string{
				auditCSVCell(item.CreatedAt.UTC().Format(time.RFC3339)),
				auditCSVCell(item.EventType),
				auditCSVCell(item.ActorEmail),
				auditCSVCell(item.ActorRole),
				auditCSVCell(item.ResourceType),
				auditCSVCell(item.ResourceID),
				auditCSVCell(item.Action),
				auditCSVCell(item.Status),
			})
		}
		cw.Flush()
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"audit_logs": logs})
}

func auditCSVCell(v string) string {
	if strings.HasPrefix(v, "\t") || strings.HasPrefix(v, "\r") || strings.HasPrefix(v, "\n") || strings.IndexAny(strings.TrimSpace(v), "=+-@") == 0 {
		return "'" + v
	}
	return v
}

func (h *AuditHandler) Platform(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok || ac.Role != models.RoleProductOwner {
		http.Error(w, "Forbidden", 403)
		return
	}
	q := r.URL.Query()
	f := models.PlatformAuditFilter{Actor: q.Get("actor"), Firm: q.Get("firm"), Event: q.Get("event_type"), Resource: q.Get("resource_type"), Status: q.Get("status"), Country: strings.ToUpper(strings.TrimSpace(q.Get("country"))), Limit: 50}
	if q.Get("mine") == "true" {
		f.Actor = ac.UserID.String()
	}
	for key, dest := range map[string]**time.Time{"from": &f.From, "until": &f.Until} {
		if v := q.Get(key); v != "" {
			t, err := time.Parse(time.RFC3339, v)
			if err != nil {
				http.Error(w, "Invalid date", 400)
				return
			}
			*dest = &t
		}
	}
	if f.From != nil && f.Until != nil && !f.From.Before(*f.Until) {
		http.Error(w, "Invalid range", 400)
		return
	}
	for key, dest := range map[string]*int{"limit": &f.Limit, "offset": &f.Offset} {
		if v := q.Get(key); v != "" {
			n, err := strconv.Atoi(v)
			if err != nil || n < 0 {
				http.Error(w, "Invalid pagination", 400)
				return
			}
			*dest = n
		}
	}
	if f.Limit < 1 || f.Limit > 100 {
		http.Error(w, "Invalid limit", 400)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	logs := []models.AuditLog{}
	export := q.Get("format") == "csv"
	var cw *csv.Writer
	start := func() {
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", "attachment; filename=audit-logs.csv")
		cw = csv.NewWriter(w)
		_ = cw.Write(strings.Fields("timestamp firm tenant tenant_id event_type actor_email actor_role resource_type resource_id action status ip_address user_agent country previous_country"))
	}
	if export {
		f.Limit = 0
		f.Offset = 0
	} else {
		f.Limit++
	}
	err := h.auditService.PlatformEvents(r.Context(), ac.TenantID, ac.Role, f, func(a models.AuditLog) error {
		if !export {
			logs = append(logs, a)
			return nil
		}
		if cw == nil {
			start()
		}
		row := []string{a.CreatedAt.UTC().Format(time.RFC3339), a.FirmName, a.TenantName, a.TenantID.String(), a.EventType, a.ActorEmail, a.ActorRole, a.ResourceType, a.ResourceID, a.Action, a.Status, a.IPAddress, a.UserAgent, a.Country, a.PreviousCountry}
		for i, v := range row {
			row[i] = auditCSVCell(v)
		}
		return cw.Write(row)
	})
	if err != nil {
		if cw != nil {
			panic(http.ErrAbortHandler)
		}
		HandleServiceError(w, err)
		return
	}
	if export {
		if cw == nil {
			start()
		}
		cw.Flush()
		if cw.Error() != nil {
			panic(http.ErrAbortHandler)
		}
		return
	}
	more := len(logs) == f.Limit
	if more {
		logs = logs[:len(logs)-1]
	}
	writeJSON(w, 200, map[string]any{"audit_logs": logs, "has_more": more})
}
