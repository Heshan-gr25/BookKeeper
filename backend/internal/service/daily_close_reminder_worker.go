package service

import (
	"context"
	"fmt"
	"log/slog"
	"net/smtp"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
)

// DailyCloseReminderWorker periodically checks active branches past their configured
// daily_close_reminder_time without a submitted/approved day-end close for today,
// and emails the branch's Cashiers and Branch Admins once per day.
type DailyCloseReminderWorker struct {
	db     *database.DB
	cfg    *config.Config
	logger *slog.Logger
}

func NewDailyCloseReminderWorker(db *database.DB, cfg *config.Config, logger *slog.Logger) *DailyCloseReminderWorker {
	return &DailyCloseReminderWorker{db: db, cfg: cfg, logger: logger}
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
		// Find active Branch Admins and Cashiers for this branch.
		uRows, uErr := tx.Query(ctx, `
			SELECT email FROM users
			WHERE tenant_id = $1
			  AND status = 'active'
			  AND role IN ('branch_admin', 'cashier')
		`, branch.ID)
		if uErr != nil {
			continue
		}
		var recipients []string
		for uRows.Next() {
			var email string
			if uRows.Scan(&email) == nil && strings.TrimSpace(email) != "" {
				recipients = append(recipients, strings.TrimSpace(email))
			}
		}
		uRows.Close()

		for _, to := range recipients {
			if sendErr := w.sendReminderEmail(to, branch.Name, today, branch.ReminderTime); sendErr != nil {
				w.logger.Warn("daily-close reminder: email send failed",
					slog.String("branch", branch.Name),
					slog.String("to", to),
					slog.Any("error", sendErr),
				)
			}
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

func (w *DailyCloseReminderWorker) sendReminderEmail(to, branchName, dateStr, reminderTime string) error {
	host := strings.TrimSpace(os.Getenv("SMTP_HOST"))
	from := strings.TrimSpace(os.Getenv("SMTP_FROM"))
	if host == "" || from == "" {
		w.logger.Info("daily-close reminder: SMTP not configured, skipping email delivery",
			slog.String("branch", branchName),
			slog.String("to", to),
			slog.String("date", dateStr),
		)
		return nil
	}

	subject := fmt.Sprintf("Day-End Cash Close Reminder — %s (%s)", branchName, dateStr)
	plain := fmt.Sprintf(
		"Hello,\n\nThis is your scheduled %s day-end cash close reminder for %s.\nToday's cash close (%s) has not been submitted yet.\n\nPlease sign in to BookKeeper and complete your Day-End Cash Close.\n",
		reminderTime, branchName, dateStr,
	)
	html := fmt.Sprintf(
		`<div style="font-family:Arial,sans-serif;color:#16261e;max-width:560px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e4ece7;border-radius:12px">`+
			`<h2 style="margin:0 0 12px;color:#07865e">Day-End Cash Close Reminder</h2>`+
			`<p style="margin:0 0 12px;font-size:14px">This is your scheduled <strong>%s</strong> reminder for <strong>%s</strong>.</p>`+
			`<p style="margin:0 0 16px;font-size:14px">Today's cash close (<strong>%s</strong>) has not been submitted yet. Please count the cash drawer and submit your Day-End Cash Close in BookKeeper.</p>`+
			`</div>`,
		reminderTime, branchName, dateStr,
	)

	msg, err := accountMIME(from, to, subject, plain, html)
	if err != nil {
		return err
	}

	port := strings.TrimSpace(os.Getenv("SMTP_PORT"))
	if port == "" {
		port = "587"
	}
	addr := fmt.Sprintf("%s:%s", host, port)
	user := strings.TrimSpace(os.Getenv("SMTP_USER"))
	pass := os.Getenv("SMTP_PASS")
	var auth smtp.Auth
	if user != "" {
		auth = smtp.PlainAuth("", user, pass, host)
	}
	return smtp.SendMail(addr, auth, from, []string{to}, msg)
}
