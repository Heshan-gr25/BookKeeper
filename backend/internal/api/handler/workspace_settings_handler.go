package handler

import (
	"encoding/json"
	"net/http"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// GetWorkspaceSettings handles GET /api/v1/workspace/settings across Firm, Business, and Branch levels.
func (h *WorkspaceHandler) GetWorkspaceSettings(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	res, err := h.workspaceService.GetWorkspaceSettings(r.Context(), ac.TenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

// UpdateWorkspaceSettings handles PUT /api/v1/workspace/settings across Firm, Business, and Branch levels.
func (h *WorkspaceHandler) UpdateWorkspaceSettings(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var req service.WorkspaceSettingsPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}

	res, err := h.workspaceService.UpdateWorkspaceSettings(r.Context(), ac.TenantID, req)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}
