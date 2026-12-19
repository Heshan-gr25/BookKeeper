package service

import (
	"bytes"
	"fmt"
	"html/template"
	"log/slog"
	"net/smtp"
	"os"
	"strings"

	"github.com/google/uuid"
)

var brandedEmailTmpl = template.Must(template.New("branded").Parse(`<!doctype html>
<html lang="en"><body style="margin:0;background:#f2f6f4;font:15px/1.6 Arial,sans-serif;color:#16261e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;border:1px solid #e4ece7">
<tr><td style="padding:22px 28px;background:#064d3a;color:#ffffff;border-radius:16px 16px 0 0;font-size:20px;font-weight:bold">
<span style="background:#0d8964;border-radius:8px;padding:5px 9px;color:#ffffff">BK</span>&nbsp; BookKeeper</td></tr>
<tr><td style="padding:28px">
<h1 style="font-size:20px;line-height:1.3;margin:0 0 12px;color:#16261e">{{.Title}}</h1>
<p style="margin:0 0 18px;color:#35463b">{{.Body}}</p>
{{if .CtaURL}}
<p style="margin:22px 0"><a href="{{.CtaURL}}" style="display:inline-block;background:#07865e;color:#ffffff;text-decoration:none;padding:11px 22px;border-radius:10px;font-weight:bold;font-size:14px">{{.CtaLabel}}</a></p>
{{end}}
<hr style="border:none;border-top:1px solid #e4ece7;margin:22px 0">
<p style="font-size:12px;color:#6b7d73;margin:0">This is an automated notification from BookKeeper.</p>
</td></tr></table></td></tr></table></body></html>`))

// Mailer sends branded BookKeeper transactional emails via SMTP.
type Mailer struct {
	logger *slog.Logger
}

func NewMailer(logger *slog.Logger) *Mailer {
	return &Mailer{logger: logger}
}

func (m *Mailer) SendBrandedEmail(to, subject, title, body, ctaLabel, ctaURL string) error {
	host := strings.TrimSpace(os.Getenv("SMTP_HOST"))
	from := strings.TrimSpace(os.Getenv("SMTP_FROM"))
	if host == "" || from == "" {
		if m.logger != nil {
			m.logger.Info("mailer: SMTP not configured, skipping email",
				slog.String("to", to),
				slog.String("subject", subject),
			)
		}
		return nil
	}

	var htmlBuf bytes.Buffer
	if err := brandedEmailTmpl.Execute(&htmlBuf, struct {
		Title, Body, CtaLabel, CtaURL string
	}{title, body, ctaLabel, ctaURL}); err != nil {
		return err
	}

	plain := fmt.Sprintf("%s\n\n%s\n", title, body)
	if ctaURL != "" {
		plain += fmt.Sprintf("\n%s: %s\n", ctaLabel, ctaURL)
	}

	user := strings.TrimSpace(os.Getenv("SMTP_USER"))
	pass := os.Getenv("SMTP_PASS")
	if pass == "" {
		pass = os.Getenv("SMTP_PASSWORD")
	}

	if host == "smtp.resend.com" && user == "resend" {
		if ok := sendResend(pass, from, to, subject, plain, htmlBuf.String(), "broadcast-"+uuid.NewString()); !ok {
			return fmt.Errorf("resend api delivery failed")
		}
		return nil
	}

	msg, err := accountMIME(from, to, subject, plain, htmlBuf.String())
	if err != nil {
		return err
	}

	port := strings.TrimSpace(os.Getenv("SMTP_PORT"))
	if port == "" {
		port = "587"
	}

	var auth smtp.Auth
	if user != "" {
		auth = smtp.PlainAuth("", user, pass, host)
	}
	return smtp.SendMail(fmt.Sprintf("%s:%s", host, port), auth, from, []string{to}, msg)
}
