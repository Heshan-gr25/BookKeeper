package handler

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// ApprovalHandler exposes the approval queue and state-transition endpoints for Kavishaka's Approval Queue UI.
type ApprovalHandler struct {
	approvalService *service.ApprovalService
}

func NewApprovalHandler(approvalService *service.ApprovalService) *ApprovalHandler {
	return &ApprovalHandler{approvalService: approvalService}
}

// List handles GET /api/v1/approvals?state=pending_approval.
func (h *ApprovalHandler) List(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	items, err := h.approvalService.List(r.Context(), ac.TenantID, r.URL.Query().Get("state"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if items == nil {
		items = []*models.ApprovalRequest{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"approvals": items})
}

// Submit handles POST /api/v1/approvals to place a draft transaction/document into pending_approval.
func (h *ApprovalHandler) Submit(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in service.SubmitApprovalInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	req, err := h.approvalService.Submit(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, req)
}

// Approve handles POST /api/v1/approvals/{id}/approve (requires journal:approve).
func (h *ApprovalHandler) Approve(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid approval id"})
		return
	}

	updated, err := h.approvalService.Approve(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// Reject handles POST /api/v1/approvals/{id}/reject with a required reason (requires journal:approve).
func (h *ApprovalHandler) Reject(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid approval id"})
		return
	}

	var body struct {
		Reason string `json:"reason"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	updated, err := h.approvalService.Reject(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, id, body.Reason)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// Post handles POST /api/v1/approvals/{id}/post to finalize an approved entry (requires journal:post).
func (h *ApprovalHandler) Post(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid approval id"})
		return
	}

	updated, err := h.approvalService.Post(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// Cancel handles POST /api/v1/approvals/{id}/cancel to cancel a non-posted entry.
func (h *ApprovalHandler) Cancel(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid approval id"})
		return
	}

	updated, err := h.approvalService.Cancel(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

// GetByID handles GET /api/v1/approvals/{id} to inspect a single approval request.
func (h *ApprovalHandler) GetByID(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid approval id"})
		return
	}
	item, err := h.approvalService.GetByID(r.Context(), ac.TenantID, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, item)
}

// Resubmit handles POST /api/v1/approvals/{id}/resubmit to move a rejected request back to pending_approval.
func (h *ApprovalHandler) Resubmit(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid approval id"})
		return
	}
	updated, err := h.approvalService.Resubmit(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}
