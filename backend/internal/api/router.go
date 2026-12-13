package api

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	chimw "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

type healthResponse struct {
	Status    string `json:"status"`
	Service   string `json:"service"`
	Env       string `json:"env"`
	Timestamp string `json:"timestamp"`
}

type Dependencies struct {
	JWTManager  *utils.JWTManager
	AuthHandler *handler.AuthHandler
}

func NewRouter(cfg *config.Config, deps *Dependencies) http.Handler {
	r := chi.NewRouter()

	r.Use(chimw.RequestID)
	r.Use(chimw.RealIP)
	r.Use(chimw.Logger)
	r.Use(chimw.Recoverer)
	r.Use(chimw.Timeout(30 * time.Second))
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   cfg.CORSAllowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Tenant-ID"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	healthHandler := func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(healthResponse{
			Status:    "ok",
			Service:   "bookkeeper-api",
			Env:       cfg.AppEnv,
			Timestamp: time.Now().UTC().Format(time.RFC3339),
		})
	}

	r.Get("/health", healthHandler)
	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/health", healthHandler)

		if deps != nil && deps.AuthHandler != nil && deps.JWTManager != nil {
			// Auth endpoints
			r.Route("/auth", func(r chi.Router) {
				r.Post("/register", deps.AuthHandler.Register)
				r.Post("/login", deps.AuthHandler.Login)
				r.Post("/refresh", deps.AuthHandler.Refresh)
				r.Post("/logout", deps.AuthHandler.Logout)
				r.Post("/forgot-password", deps.AuthHandler.ForgotPassword)
				r.Post("/reset-password", deps.AuthHandler.ResetPassword)

				r.Group(func(r chi.Router) {
					r.Use(middleware.Authenticate(deps.JWTManager))
					r.Get("/me", deps.AuthHandler.Me)
					r.Post("/change-password", deps.AuthHandler.ChangePassword)
				})
			})

			// Protected tenant & user management endpoints
			r.Group(func(r chi.Router) {
				r.Use(middleware.Authenticate(deps.JWTManager))

				r.Get("/tenants", deps.AuthHandler.ListTenants)
				r.With(middleware.RequirePermission(models.PermBusinessesManage)).
					Post("/tenants", deps.AuthHandler.CreateTenant)

				r.With(middleware.RequirePermission(models.PermUsersManage)).
					Get("/users", deps.AuthHandler.ListUsers)
				r.With(middleware.RequirePermission(models.PermUsersManage)).
					Post("/users", deps.AuthHandler.CreateUser)
				r.With(middleware.RequirePermission(models.PermUsersManage)).
					Patch("/users/{id}/status", deps.AuthHandler.UpdateUserStatus)
			})
		}
	})

	return r
}
