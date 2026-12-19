package handler

import (
	"context"
	"encoding/json"
	"net/http"
	"runtime"
	"strings"
	"time"

	"github.com/shopspring/decimal"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
)

// SystemAdminHandler exposes Product Owner observability, security alerts, and platform settings.
type SystemAdminHandler struct {
	db    *database.DB
	audit *service.AuditService
}

func NewSystemAdminHandler(db *database.DB, audit *service.AuditService) *SystemAdminHandler {
	return &SystemAdminHandler{db: db, audit: audit}
}

type PlatformSettings struct {
	DefaultVATPercent  decimal.Decimal `json:"default_vat_percent"`
	DefaultBillingDays int             `json:"default_billing_days"`
	MaintenanceMode    bool            `json:"maintenance_mode"`
	MaintenanceMessage string          `json:"maintenance_message"`
	BroadcastBanner    string          `json:"broadcast_banner"`
	LastBackupAt       *time.Time      `json:"last_backup_at,omitempty"`
	UpdatedAt          time.Time       `json:"updated_at"`
}

// GetSystemHealth handles GET /api/v1/admin/system/health.
func (h *SystemAdminHandler) GetSystemHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	pgStart := time.Now()
	pgStatus := "healthy"
	var migrationVersion int64
	if err := h.db.Pool.QueryRow(ctx, `SELECT 1`).Scan(new(int)); err != nil {
		pgStatus = "degraded"
	} else {
		_ = h.db.Pool.QueryRow(ctx, `SELECT COALESCE(MAX(version_id), 0) FROM goose_db_version`).Scan(&migrationVersion)
	}
	pgLatencyMs := time.Since(pgStart).Milliseconds()
	stat := h.db.Pool.Stat()

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)

	var lastBackup *time.Time
	_ = h.db.Pool.QueryRow(ctx, `SELECT last_backup_at FROM platform_settings WHERE id = 1`).Scan(&lastBackup)

	writeJSON(w, http.StatusOK, map[string]any{
		"status":    pgStatus,
		"timestamp": time.Now().UTC(),
		"postgres": map[string]any{
			"status":            pgStatus,
			"latency_ms":        pgLatencyMs,
			"acquired_conns":    stat.AcquiredConns(),
			"idle_conns":        stat.IdleConns(),
			"max_conns":         stat.MaxConns(),
			"migration_version": migrationVersion,
		},
		"runtime": map[string]any{
			"goroutines": runtime.NumGoroutine(),
			"alloc_mb":   mem.Alloc / (1024 * 1024),
			"go_version": runtime.Version(),
		},
		"backup": map[string]any{
			"last_backup_at": lastBackup,
		},
	})
}

// GetSecurityAlerts handles GET /api/v1/admin/security/alerts.
func (h *SystemAdminHandler) GetSecurityAlerts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()

	tx, txErr := h.db.BeginIdentityTx(ctx)
	if txErr != nil {
		HandleServiceError(w, txErr)
		return
	}
	defer tx.Rollback(ctx)

	var failed24h, failed7d, lockedUsers int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM audit_logs
		WHERE event_type IN ('AUTH.LOGIN_FAILED', 'AUTH.LOCKED')
		  AND created_at >= NOW() - INTERVAL '24 hours'
	`).Scan(&failed24h); err != nil {
		HandleServiceError(w, err)
		return
	}
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM audit_logs
		WHERE event_type IN ('AUTH.LOGIN_FAILED', 'AUTH.LOCKED')
		  AND created_at >= NOW() - INTERVAL '7 days'
	`).Scan(&failed7d); err != nil {
		HandleServiceError(w, err)
		return
	}
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM users
		WHERE status = 'locked' OR (locked_until IS NOT NULL AND locked_until > NOW())
	`).Scan(&lockedUsers); err != nil {
		HandleServiceError(w, err)
		return
	}

	rows, err := tx.Query(ctx, `
		SELECT id, event_type, COALESCE(actor_email, ''), COALESCE(actor_role, ''), status, created_at
		FROM audit_logs
		WHERE event_type IN ('AUTH.LOGIN_FAILED', 'AUTH.LOCKED', 'USER.PASSWORD_RESET', 'AUTH.LOGOUT_ALL')
		ORDER BY created_at DESC
		LIMIT 25
	`)
	type alertRow struct {
		ID         string    `json:"id"`
		EventType  string    `json:"event_type"`
		ActorEmail string    `json:"actor_email"`
		ActorRole  string    `json:"actor_role"`
		Status     string    `json:"status"`
		CreatedAt  time.Time `json:"created_at"`
	}
	alerts := []alertRow{}
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var a alertRow
			if scanErr := rows.Scan(&a.ID, &a.EventType, &a.ActorEmail, &a.ActorRole, &a.Status, &a.CreatedAt); scanErr == nil {
				alerts = append(alerts, a)
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"failed_logins_24h": failed24h,
		"failed_logins_7d":  failed7d,
		"locked_users":      lockedUsers,
		"recent_alerts":     alerts,
	})
}

// GetSettings handles GET /api/v1/admin/settings.
func (h *SystemAdminHandler) GetSettings(w http.ResponseWriter, r *http.Request) {
	var s PlatformSettings
	err := h.db.Pool.QueryRow(r.Context(), `
		SELECT default_vat_percent, default_billing_days, maintenance_mode,
		       maintenance_message, broadcast_banner, last_backup_at, updated_at
		FROM platform_settings WHERE id = 1
	`).Scan(
		&s.DefaultVATPercent, &s.DefaultBillingDays, &s.MaintenanceMode,
		&s.MaintenanceMessage, &s.BroadcastBanner, &s.LastBackupAt, &s.UpdatedAt,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load platform settings"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": s})
}

// UpdateSettings handles PUT /api/v1/admin/settings.
func (h *SystemAdminHandler) UpdateSettings(w http.ResponseWriter, r *http.Request) {
	claims, ok := middleware.FromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	var req struct {
		DefaultVATPercent  decimal.Decimal `json:"default_vat_percent"`
		DefaultBillingDays int             `json:"default_billing_days"`
		MaintenanceMode    bool            `json:"maintenance_mode"`
		MaintenanceMessage string          `json:"maintenance_message"`
		BroadcastBanner    string          `json:"broadcast_banner"`
		MarkBackupNow      bool            `json:"mark_backup_now"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}
	if req.DefaultVATPercent.IsNegative() || req.DefaultVATPercent.GreaterThan(decimal.NewFromInt(100)) || req.DefaultBillingDays <= 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid VAT or billing days"})
		return
	}

	var s PlatformSettings
	err := h.db.Pool.QueryRow(r.Context(), `
		UPDATE platform_settings
		SET default_vat_percent = $1,
		    default_billing_days = $2,
		    maintenance_mode = $3,
		    maintenance_message = $4,
		    broadcast_banner = $5,
		    last_backup_at = CASE WHEN $6 THEN NOW() ELSE last_backup_at END,
		    updated_at = NOW()
		WHERE id = 1
		RETURNING default_vat_percent, default_billing_days, maintenance_mode,
		          maintenance_message, broadcast_banner, last_backup_at, updated_at
	`,
		req.DefaultVATPercent,
		req.DefaultBillingDays,
		req.MaintenanceMode,
		strings.TrimSpace(req.MaintenanceMessage),
		strings.TrimSpace(req.BroadcastBanner),
		req.MarkBackupNow,
	).Scan(
		&s.DefaultVATPercent, &s.DefaultBillingDays, &s.MaintenanceMode,
		&s.MaintenanceMessage, &s.BroadcastBanner, &s.LastBackupAt, &s.UpdatedAt,
	)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save platform settings"})
		return
	}

	if h.audit != nil {
		_ = h.audit.Log(r.Context(), &models.AuditLog{
			TenantID:     claims.TenantID,
			EventType:    "SYSTEM.SETTINGS_UPDATE",
			ActorID:      &claims.UserID,
			ActorEmail:   claims.Email,
			ActorRole:    claims.Role,
			ResourceType: "platform_settings",
			ResourceID:   "1",
			Action:       "UPDATE",
			Status:       "success",
			Metadata: map[string]any{
				"maintenance_mode": s.MaintenanceMode,
				"default_vat":      s.DefaultVATPercent.String(),
			},
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": s})
}

// GetBanner handles GET /api/v1/system/banner for all authenticated users.
func (h *SystemAdminHandler) GetBanner(w http.ResponseWriter, r *http.Request) {
	var maintenance bool
	var maintenanceMsg, banner string
	_ = h.db.Pool.QueryRow(r.Context(), `
		SELECT maintenance_mode, maintenance_message, broadcast_banner
		FROM platform_settings WHERE id = 1
	`).Scan(&maintenance, &maintenanceMsg, &banner)
	writeJSON(w, http.StatusOK, map[string]any{
		"maintenance_mode":    maintenance,
		"maintenance_message": maintenanceMsg,
		"broadcast_banner":    banner,
	})
}
