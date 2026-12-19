package service

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
)

// DailyCloseReminderWorker periodically checks active branches past their configured
// daily_close_reminder_time without a submitted/approved day-end close for today,
// and emails the branch's Cashiers and Branch Admins once per day.
type DailyCloseReminderWorker struct {
	db            *database.DB
	cfg           *config.Config
	logger        *slog.Logger
	notifications *NotificationService
}

func NewDailyCloseReminderWorker(db *database.DB, cfg *config.Config, logger *slog.Logger, notifications *NotificationService) *DailyCloseReminderWorker {
	return &DailyCloseReminderWorker{db: db, cfg: cfg, logger: logger, notifications: notifications}
}

// Start runs the reminder check on a 15-minute interval until ctx is cancelled.
func (w *DailyCloseReminderWorker) Start(ctx context.Context) {
	ticker := time.NewTicker(15 * time.Minute)
	defer ticker.Stop()

	// Run an initial check shortly after startup.
	select {
	case <-time.After(30 * time.Second):
		w.RunOnce(ctx)
	case <-ctx.Done():
		return
	}

	for {
		select {
		case <-ticker.C:
			w.RunOnce(ctx)
		case <-ctx.Done():
			return
		}
	}
}

func (w *DailyCloseReminderWorker) RunOnce(ctx context.Context) {
	loc := time.FixedZone("Asia/Colombo", 5*3600+30*60)
	now := time.Now().In(loc)
	today := now.Format("2006-01-02")
	currentHHMM := now.Format("15:04")

	tx, err := w.db.BeginIdentityTx(ctx)
	if err != nil {
		w.logger.Warn("daily-close reminder: failed to begin tx", slog.Any("error", err))
		return
	}
	defer tx.Rollback(ctx)

	rows, err := tx.Query(ctx, `
		SELECT t.id, t.name, COALESCE(NULLIF(t.metadata->>'daily_close_reminder_time', ''), '18:00') AS reminder_time
		FROM tenants t
		WHERE t.type = 'branch'
		  AND t.status = 'active'
		  AND COALESCE(NULLIF(t.metadata->>'daily_close_reminder_time', ''), '18:00') <= $1
		  AND COALESCE(t.metadata->>'last_daily_close_reminder_date', '') <> $2
		  AND NOT EXISTS (
			  SELECT 1 FROM daily_cash_closes c
			  WHERE c.tenant_id = t.id
			    AND c.close_date = $2::date
			    AND c.status IN ('submitted', 'approved')
		  )
	`, currentHHMM, today)
	if err != nil {
		w.logger.Warn("daily-close reminder: query failed", slog.Any("error", err))
		return
	}

	type dueBranch struct {
		ID           uuid.UUID
		Name         string
		ReminderTime string
	}
	var due []dueBranch
	for rows.Next() {
		var b dueBranch
		if scanErr := rows.Scan(&b.ID, &b.Name, &b.ReminderTime); scanErr == nil {
			due = append(due, b)
		}
	}
	rows.Close()

	if len(due) == 0 {
		return
	}

	for _, branch := range due {
		title := fmt.Sprintf("Day-End Cash Close Reminder — %s", branch.Name)
		body := fmt.Sprintf("Scheduled %s reminder: today's cash close (%s) has not been submitted yet.", branch.ReminderTime, today)
		if w.notifications != nil {
			w.notifications.NotifyTenantRoles(
				ctx,
				branch.ID,
				[]string{"branch_admin", "cashier"},
				"daily_close",
				"warning",
				title,
				body,
				"/daily-close",
				true,
			)
		}

		// Mark today's reminder as sent so we never send duplicates.
		_, _ = tx.Exec(ctx, `
			UPDATE tenants
			SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{last_daily_close_reminder_date}', to_jsonb($2::text), true),
			    updated_at = NOW()
			WHERE id = $1
		`, branch.ID, today)
	}

	if err := tx.Commit(ctx); err != nil {
		w.logger.Warn("daily-close reminder: commit failed", slog.Any("error", err))
	}
}
