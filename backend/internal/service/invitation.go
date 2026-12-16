package service

import (
	"bytes"
	"crypto/sha256"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"net/url"
	"os"
	"strings"
	"time"
)

// SendInvitation uses HTTPS for Resend and implicit TLS for other SMTP providers. The caller offers manual delivery on failure.
func SendInvitation(recipient, token string) bool {
	return sendAccountEmail(recipient, token, "Activate your Book-Keeper account", "Set your password within 24 hours using this single-use link.")
}

func sendAccountEmail(recipient, token, subject, instruction string) bool {
	host, user, pass, from := os.Getenv("SMTP_HOST"), os.Getenv("SMTP_USER"), os.Getenv("SMTP_PASSWORD"), os.Getenv("SMTP_FROM")
	origin, err := url.Parse(os.Getenv("PUBLIC_WEB_URL"))
	if err != nil {
		return mailFailure("web_url", err)
	}
	local := os.Getenv("APP_ENV") == "development" && origin.Scheme == "http" && (origin.Hostname() == "localhost" || origin.Hostname() == "127.0.0.1")
	if (!local && origin.Scheme != "https") || origin.Host == "" || origin.User != nil || host == "" || user == "" || pass == "" {
		return mailFailure("configuration", nil)
	}
	for _, addr := range []string{from, recipient} {
		parsed, err := mail.ParseAddress(addr)
		if err != nil || parsed.Address != addr || strings.ContainsAny(addr, "\r\n") {
			return mailFailure("address", err)
		}
	}
	link := origin.Scheme + "://" + origin.Host + "/reset-password#token=" + url.QueryEscape(token)
	html, err := accountHTML(strings.HasPrefix(token, "invite_"), link)
	if err != nil {
		return mailFailure("template", err)
	}
	plain := instruction + "\n\n" + link
	if host == "smtp.resend.com" && user == "resend" {
		return sendResend(pass, from, recipient, subject, plain, html, token)
	}
	conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 5 * time.Second}, "tcp", net.JoinHostPort(host, "465"), &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	if err != nil {
		return mailFailure("tls_connect", err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(10 * time.Second))
	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return mailFailure("smtp_greeting", err)
	}
	defer client.Close()
	if err := client.Auth(smtp.PlainAuth("", user, pass, host)); err != nil {
		return mailFailure("authentication", err)
	}
	if err := client.Mail(from); err != nil {
		return mailFailure("sender", err)
	}
	if err := client.Rcpt(recipient); err != nil {
		return mailFailure("recipient", err)
	}
	message, err := accountMIME(from, recipient, subject, plain, html)
	if err != nil {
		return mailFailure("template", err)
	}
	body, err := client.Data()
	if err != nil {
		return mailFailure("data", err)
	}
	_, err = body.Write(message)
	if err != nil {
		return mailFailure("write", err)
	}
	if err = body.Close(); err != nil {
		return mailFailure("acceptance", err)
	}
	return true
}

// Never log SMTP replies, which can contain credentials or recipient information.
func mailFailure(stage string, err error) bool {
	code := 0
	if reply, ok := err.(*textproto.Error); ok {
		code = reply.Code
	}
	slog.Warn("Account email failed", "stage", stage, "smtp_code", code)
	return false
}

// Restrict delivery to the fixed Resend endpoint. No redirect may forward a link or key.
func sendResend(key, from, to, subject, text, html, token string) bool {
	payload, err := json.Marshal(map[string]any{"from": "BookKeeper <" + from + ">", "to": []string{to}, "subject": subject, "text": text, "html": html})
	if err != nil {
		return mailFailure("serialize", err)
	}
	client := http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	for attempt := 0; attempt < 2; attempt++ {
		req, err := http.NewRequest(http.MethodPost, "https://api.resend.com/emails", bytes.NewReader(payload))
		if err != nil {
			return mailFailure("request", err)
		}
		req.Header.Set("Authorization", "Bearer "+key)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("User-Agent", "BookKeeper/1.0")
		req.Header.Set("Idempotency-Key", fmt.Sprintf("account/%x", sha256.Sum256([]byte(token))))
		resp, err := client.Do(req)
		if err != nil {
			if attempt == 0 {
				time.Sleep(300 * time.Millisecond)
				continue
			}
			stage := "https_connect"
			var dns *net.DNSError
			var cert *tls.CertificateVerificationError
			var network net.Error
			switch {
			case errors.As(err, &dns):
				stage = "https_dns"
			case errors.As(err, &cert):
				stage = "https_certificate"
			case errors.As(err, &network) && network.Timeout():
				stage = "https_timeout"
			}
			slog.Warn("Account email failed", "stage", stage)
			return false
		}
		var result struct{ ID, Name, Message string }
		decodeErr := json.NewDecoder(io.LimitReader(resp.Body, 8192)).Decode(&result)
		resp.Body.Close()
		if resp.StatusCode >= 200 && resp.StatusCode < 300 && decodeErr == nil && result.ID != "" {
			slog.Info("Account email accepted", "provider", "resend", "id", result.ID)
			return true
		}
		if attempt == 0 && (resp.StatusCode >= 500 || resp.StatusCode == 429) && resp.Header.Get("Retry-After") == "" {
			time.Sleep(time.Second)
			continue
		}
		slog.Warn("Account email failed", "stage", "resend_api", "http_status", resp.StatusCode, "reason", resendFailureReason(result.Name, result.Message))
		return false
	}
	return false
}

// Provider messages can contain the account address. Log only known categories.
func resendFailureReason(name, message string) string {
	switch name {
	case "invalid_permission", "restricted_api_key", "suspended_api_key", "invalid_api_key", "missing_api_key":
		return name
	case "validation_error":
		msg := strings.ToLower(message)
		switch {
		case strings.Contains(msg, "only send testing emails to your own"):
			return "test_recipient_restricted"
		case strings.Contains(msg, "domain") && strings.Contains(msg, "not verified"):
			return "sender_domain_unverified"
		}
		return "validation_error"
	}
	return "unclassified"
}
