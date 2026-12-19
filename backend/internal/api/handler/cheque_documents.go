package handler

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"io"
	"mime"
	"net/http"
)

type ChequeDocumentHandler struct {
	service *service.ChequeDocumentService
}

func NewChequeDocumentHandler(s *service.ChequeDocumentService) *ChequeDocumentHandler {
	return &ChequeDocumentHandler{s}
}
func chequeRequest(w http.ResponseWriter, r *http.Request) (*middleware.AuthContext, uuid.UUID, bool) {
	ac, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return nil, uuid.Nil, false
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid cheque ID"})
		return nil, uuid.Nil, false
	}
	return ac, id, true
}
func (h *ChequeDocumentHandler) PDF(w http.ResponseWriter, r *http.Request) {
	ac, id, ok := chequeRequest(w, r)
	if !ok {
		return
	}
	data, name, err := h.service.PDF(r.Context(), ac.TenantID, ac.UserID, id, chi.URLParam(r, "kind"))
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("inline", map[string]string{"filename": name}))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}
func (h *ChequeDocumentHandler) List(w http.ResponseWriter, r *http.Request) {
	ac, id, ok := chequeRequest(w, r)
	if !ok {
		return
	}
	items, err := h.service.List(r.Context(), ac.TenantID, id)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	writeJSON(w, 200, map[string]any{"evidence": items})
}
func (h *ChequeDocumentHandler) Upload(w http.ResponseWriter, r *http.Request) {
	ac, id, ok := chequeRequest(w, r)
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
	if err := r.ParseMultipartForm(32 << 10); err != nil {
		writeJSON(w, 413, map[string]string{"error": "upload a file up to 5 MiB"})
		return
	}
	if r.MultipartForm != nil {
		defer r.MultipartForm.RemoveAll()
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "file is required"})
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, (5<<20)+1))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "could not read file"})
		return
	}
	if err := h.service.Upload(r.Context(), ac.TenantID, ac.UserID, id, header.Filename, r.FormValue("kind"), data); err != nil {
		HandleServiceError(w, err)
		return
	}
	w.WriteHeader(204)
}
func (h *ChequeDocumentHandler) Download(w http.ResponseWriter, r *http.Request) {
	ac, id, ok := chequeRequest(w, r)
	if !ok {
		return
	}
	evidence, err := uuid.Parse(chi.URLParam(r, "evidence"))
	if err != nil {
		writeJSON(w, 400, map[string]string{"error": "invalid evidence ID"})
		return
	}
	data, item, err := h.service.Download(r.Context(), ac.TenantID, ac.UserID, id, evidence)
	if err != nil {
		HandleServiceError(w, err)
		return
	}
	w.Header().Set("Content-Type", item.MediaType)
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": item.Name}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "sandbox")
	_, _ = w.Write(data)
}
