package handler

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
)

// SubscriptionHandler exposes branch subscription status, plan management, and manual payment endpoints.
type SubscriptionHandler struct {
	subService *service.SubscriptionService
	store      storage.ReceiptStore
}

func NewSubscriptionHandler(subService *service.SubscriptionService, store ...storage.ReceiptStore) *SubscriptionHandler {
	var receiptStore storage.ReceiptStore
	if len(store) > 0 && store[0] != nil {
		receiptStore = store[0]
	} else {
		receiptStore = storage.NewLocalReceiptStore("tmp/receipts", "/api/v1/subscriptions/receipts/")
	}
	return &SubscriptionHandler{subService: subService, store: receiptStore}
}

// GetCurrent handles GET /api/v1/subscriptions/current?tenant_id=...
func (h *SubscriptionHandler) GetCurrent(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var targetTenantID *uuid.UUID
	if raw := r.URL.Query().Get("tenant_id"); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant_id"})
			return
		}
		targetTenantID = &parsed
	}

	sub, err := h.subService.GetCurrent(r.Context(), ac.TenantID, targetTenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if !models.HasPermission(ac.Role, models.PermSubscriptionAdmin) {
		writeJSON(w, http.StatusOK, map[string]any{"plan": sub.Plan, "status": sub.Status, "current_period_end": sub.CurrentPeriodEnd, "read_only": sub.ReadOnly})
		return
	}
	writeJSON(w, http.StatusOK, sub)
}

// UpsertPlan handles PUT /api/v1/subscriptions to assign or update a branch's plan.
func (h *SubscriptionHandler) UpsertPlan(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in service.UpsertSubscriptionInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	sub, err := h.subService.UpsertPlan(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sub)
}

// RecordPayment handles POST /api/v1/subscriptions/payments to record a manual payment and extend expiry.
func (h *SubscriptionHandler) RecordPayment(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var in service.RecordPaymentInput
	if err := DecodeJSON(w, r, &in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	sub, pay, err := h.subService.RecordManualPayment(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"subscription": sub,
		"payment":      pay,
	})
}

// VerifyPayment handles POST /api/v1/subscriptions/payments/{id}/verify.
func (h *SubscriptionHandler) VerifyPayment(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	paymentID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payment id"})
		return
	}
	var body struct {
		TargetTenantID *uuid.UUID `json:"tenant_id,omitempty"`
	}
	_ = DecodeJSON(w, r, &body)

	sub, pay, err := h.subService.VerifyPayment(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, body.TargetTenantID, paymentID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"subscription": sub,
		"payment":      pay,
	})
}

// RejectPayment handles POST /api/v1/subscriptions/payments/{id}/reject.
func (h *SubscriptionHandler) RejectPayment(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	paymentID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid payment id"})
		return
	}
	var body struct {
		TargetTenantID *uuid.UUID `json:"tenant_id,omitempty"`
		Reason         string     `json:"reason"`
	}
	_ = DecodeJSON(w, r, &body)

	pay, err := h.subService.RejectPayment(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, body.TargetTenantID, paymentID, body.Reason)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"payment": pay,
	})
}

// UpdateStatus handles PATCH /api/v1/subscriptions/status to suspend, cancel, or reactivate a branch.
func (h *SubscriptionHandler) UpdateStatus(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	var body struct {
		TargetTenantID *uuid.UUID `json:"tenant_id,omitempty"`
		Status         string     `json:"status"`
	}
	if err := DecodeJSON(w, r, &body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON payload"})
		return
	}

	sub, err := h.subService.SetStatus(r.Context(), ac.UserID, ac.TenantID, ac.Email, ac.Role, body.TargetTenantID, body.Status)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, sub)
}

// ListPayments handles GET /api/v1/subscriptions/payments?tenant_id=...
func (h *SubscriptionHandler) ListPayments(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var targetTenantID *uuid.UUID
	if raw := r.URL.Query().Get("tenant_id"); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid tenant_id"})
			return
		}
		targetTenantID = &parsed
	}
	payments, err := h.subService.ListPayments(r.Context(), ac.TenantID, targetTenantID)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if payments == nil {
		payments = []*models.SubscriptionPayment{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"payments": payments})
}

// ListAll handles GET /api/v1/subscriptions for the Product Owner subscriptions table.
func (h *SubscriptionHandler) ListAll(w http.ResponseWriter, r *http.Request) {
	items, err := h.subService.ListAllFirmSubscriptions(r.Context())
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if items == nil {
		items = []*models.AdminSubscriptionSummary{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"subscriptions": items})
}

// ListExpiring handles GET /api/v1/subscriptions/expiring?days=7 for Product Owner / Firm Admin renewal alerts.
func (h *SubscriptionHandler) ListExpiring(w http.ResponseWriter, r *http.Request) {
	days, _ := strconv.Atoi(r.URL.Query().Get("days"))
	subs, err := h.subService.ListExpiringSoon(r.Context(), days)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if subs == nil {
		subs = []*models.Subscription{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"subscriptions": subs})
}

// ListPlans handles GET /api/v1/subscriptions/plans from PostgreSQL subscription_plans.
func (h *SubscriptionHandler) ListPlans(w http.ResponseWriter, r *http.Request) {
	includeInactive := r.URL.Query().Get("all") == "true"
	plans, err := h.subService.ListPlans(r.Context(), includeInactive)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	if plans == nil {
		plans = []*models.SubscriptionPlan{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"plans": plans})
}

// UpsertPlanDefinition handles POST /api/v1/subscriptions/plans for Product Owner plan management.
func (h *SubscriptionHandler) UpsertPlanDefinition(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var in service.UpsertPlanDefinitionInput
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	plan, err := h.subService.UpsertPlanDefinition(r.Context(), claims.UserID, claims.TenantID, claims.Email, claims.Role, in)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"plan": plan})
}

const maxReceiptBytes = 5 << 20 // 5 MB

// UploadReceipt handles POST /api/v1/subscriptions/receipts (multipart form field "receipt", PDF/PNG/JPG up to 5 MB).
func (h *SubscriptionHandler) UploadReceipt(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxReceiptBytes+1024)
	if err := r.ParseMultipartForm(maxReceiptBytes); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "file too large (max 5 MB)"})
		return
	}
	file, header, err := r.FormFile("receipt")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing receipt file"})
		return
	}
	defer file.Close()

	ext := strings.ToLower(filepath.Ext(header.Filename))
	switch ext {
	case ".pdf", ".png", ".jpg", ".jpeg":
	default:
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "only PDF, PNG, and JPG receipts are allowed"})
		return
	}

	filename := fmt.Sprintf("%s%s", uuid.NewString(), ext)
	receiptURL, err := h.store.Save(r.Context(), filename, file)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to store receipt"})
		return
	}
	if err := h.subService.RecordReceiptOwnership(r.Context(), filename, ac.TenantID, ac.UserID); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to record receipt ownership"})
		return
	}

	writeJSON(w, http.StatusCreated, map[string]string{
		"receipt_url": receiptURL,
		"filename":    filename,
	})
}

// ServeReceipt handles GET /api/v1/subscriptions/receipts/{filename}.
func (h *SubscriptionHandler) ServeReceipt(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	filename := filepath.Base(chi.URLParam(r, "filename"))
	if filename == "." || filename == "/" || strings.Contains(filename, "..") {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid filename"})
		return
	}
	if err := h.subService.CanAccessReceipt(r.Context(), ac.Role, ac.TenantID, filename); err != nil {
		HandleServiceError(w, err)
		return
	}
	rc, err := h.store.Open(r.Context(), filename)
	if err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": "receipt not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load receipt"})
		return
	}
	defer rc.Close()

	if ct := mime.TypeByExtension(strings.ToLower(filepath.Ext(filename))); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	w.Header().Set("Cache-Control", "private, max-age=3600")
	_, _ = io.Copy(w, rc)
}
