package service_test

import (
	"bytes"
	"encoding/json"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
)

type resendTransport func(*http.Request) (*http.Response, error)

func (f resendTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestResendInvitationHTTPS(t *testing.T) {
	for name, value := range map[string]string{"SMTP_HOST": "smtp.resend.com", "SMTP_USER": "resend", "SMTP_PASSWORD": "fake", "SMTP_FROM": "onboarding@resend.dev", "PUBLIC_WEB_URL": "http://localhost:3000", "APP_ENV": "development"} {
		t.Setenv(name, value)
	}
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	defer slog.SetDefault(previous)
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()
	calls := 0
	var first string
	http.DefaultTransport = resendTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		body, _ := io.ReadAll(r.Body)
		r.Body.Close()
		key := r.Header.Get("Idempotency-Key")
		if r.URL.String() != "https://api.resend.com/emails" || r.Method != "POST" || r.Header.Get("Authorization") != "Bearer fake" || key == "" || !strings.Contains(string(body), "reset-password#token=invite_test") {
			t.Fatal("unexpected invitation request")
		}
		var payload struct{ HTML, Text string }
		if json.Unmarshal(body, &payload) != nil || !strings.Contains(payload.HTML, "Activate account") || !strings.Contains(payload.HTML, "24 hours") || !strings.Contains(payload.HTML, "href=\"http://localhost:3000/reset-password#token=invite_test\"") || !strings.Contains(payload.Text, "#token=invite_test") {
			t.Fatal("missing HTML or plain invitation")
		}
		if calls == 1 {
			first = key
		}
		if calls == 2 && first != key {
			t.Fatal("retry changed key")
		}
		data := `{"id":"test"}`
		if calls == 3 {
			data = `{"name":"validation_error","message":"You can only send testing emails to your own email address (private@example.org)."}`
		}
		return &http.Response{StatusCode: []int{503, 200, 403}[calls-1], Body: io.NopCloser(strings.NewReader(data))}, nil
	})
	t.Setenv("SMTP_FROM", "noreply@example.com")
	t.Setenv("APP_ENV", "production")
	if service.SendInvitation("test@example.com", "invite_test") || calls != 0 {
		t.Fatal("production allowed HTTP localhost")
	}
	t.Setenv("APP_ENV", "development")
	t.Setenv("PUBLIC_WEB_URL", "http://example.com")
	if service.SendInvitation("test@example.com", "invite_test") || calls != 0 {
		t.Fatal("development allowed remote HTTP")
	}
	t.Setenv("PUBLIC_WEB_URL", "http://localhost:3000")
	if !service.SendInvitation("test@example.com", "invite_test") || calls != 2 {
		t.Fatal("expected retry then acceptance")
	}
	if service.SendInvitation("test@example.com", "invite_test") || calls != 3 {
		t.Fatal("rejection must allow manual delivery without retry")
	}
	if !strings.Contains(logs.String(), "test_recipient_restricted") || strings.Contains(logs.String(), "private@example.org") {
		t.Fatal("expected redacted test-recipient diagnostic")
	}
}
