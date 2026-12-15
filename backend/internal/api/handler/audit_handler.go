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

	logs, err := h.auditService.ListForActor(r.Context(), ac.TenantID, models.AuditFilter{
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
		w.Header().Set("Content-Type", "text/csv; charset=utf-8")
		w.Header().Set("Content-Disposition", `attachment; filename="audit-logs.csv"`)
		cw := csv.NewWriter(w)
		_ = cw.Write([]string{"timestamp", "event_type", "actor_email", "actor_role", "resource_type", "resource_id", "action", "status"})
		for _, item := range logs {
			_ = cw.Write([]string{
				item.CreatedAt.UTC().Format(time.RFC3339),
				item.EventType,
				item.ActorEmail,
				item.ActorRole,
				item.ResourceType,
				item.ResourceID,
				item.Action,
				item.Status,
			})
		}
		cw.Flush()
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"audit_logs": logs})
}
