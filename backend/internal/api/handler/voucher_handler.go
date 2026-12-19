package handler

import (
	"context"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"mime"
	"net/http"
)

type VoucherHandler struct{ service *service.VoucherService }

func NewVoucherHandler(s *service.VoucherService) *VoucherHandler { return &VoucherHandler{service: s} }

// CanReadVoucher applies register permissions to the canonical book, including role restrictions.
func CanReadVoucher(ctx context.Context, ac *middleware.AuthContext, book models.BookType) bool {
	if ac.Role == models.RoleSalesperson && string(book) != "sales" {
		return false
	}
	has := func(p string) bool { return middleware.ContextHasPermission(ctx, ac.Role, p) }
	if ac.Role != models.RoleCashier && (has(models.PermReportsView) || has(models.PermJournalWrite) || has(models.PermJournalApprove)) {
		return true
	}
	switch string(book) {
	case "cash":
		return has(models.PermCashBookWrite)
	case "sales":
		return has(models.PermSalesWrite) || has(models.PermCashBookWrite)
	case "petty_cash":
		return has(models.PermPettyCashManage)
	case "bank":
		return has(models.PermBankReconcile) || has(models.PermCashBookWrite)
	}
	return false
}
func (h *VoucherHandler) DownloadPDF(w http.ResponseWriter, r *http.Request) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid journal ID"})
		return
	}
	pdf, filename, err := h.service.GenerateAuthorizedPDF(r.Context(), ac.TenantID, id, ac.UserID, ac.Email, ac.Role, func(book models.BookType) bool { return CanReadVoucher(r.Context(), ac, book) })
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("inline", map[string]string{"filename": filename}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(pdf)
}
