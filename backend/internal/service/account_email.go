package service

import (
	"bytes"
	"html/template"
	"mime/multipart"
	"mime/quotedprintable"
	"net/textproto"
)

var accountTemplate = template.Must(template.New("account").Parse(`<!doctype html>
<html lang="en"><body style="margin:0;background:#f2f6f4;font:16px/1.6 Arial,sans-serif;color:#19372b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:white;border-radius:16px">
<tr><td style="padding:24px 32px;background:#064d3a;color:white;border-radius:16px 16px 0 0;font-size:22px;font-weight:bold">
<span style="background:#0d8964;border-radius:8px;padding:6px 9px;color:white">BK</span>&nbsp; BookKeeper</td></tr>
<tr><td style="padding:28px 32px">
<h1 style="font-size:25px;line-height:1.3;margin:0 0 12px">{{.Title}}</h1>
<p>{{.Intro}}</p>
<p style="margin:26px 0"><a href="{{.Link}}" style="display:inline-block;background:#087b57;color:white;text-decoration:none;padding:13px 24px;border-radius:8px;font-weight:bold">{{.Action}}</a></p>
<p style="font-size:14px">This link works once and expires in <strong>{{.Expiry}}</strong>. Keep it private.</p>
<p style="font-size:13px;color:#52675d">{{.Notice}}</p>
<hr style="border:none;border-top:1px solid #dfebe5;margin:22px 0">
<p style="font-size:12px;color:#52675d">If the button doesn’t work, copy this link into your browser.</p>
<a style="font-size:12px;color:#087b57;word-break:break-all" href="{{.Link}}">{{.Link}}</a>
</td></tr></table></td></tr></table></body></html>`))

func accountHTML(invite bool, link string) (string, error) {
	data := struct{ Title, Intro, Action, Expiry, Notice, Link string }{
		"Reset your password", "We received a request to change your BookKeeper password.", "Reset password", "30 minutes", "If you didn’t request this change, ignore this email. Your password will stay the same.", link}
	if invite {
		data.Title = "Welcome to BookKeeper"
		data.Intro = "You’ve been invited to join a BookKeeper workspace. Set your password to activate your account."
		data.Action = "Activate account"
		data.Expiry = "24 hours"
		data.Notice = "If you weren’t expecting this invitation, ignore it or check with your administrator."
	}
	var b bytes.Buffer
	err := accountTemplate.Execute(&b, data)
	return b.String(), err
}

func accountMIME(from, to, subject, plain, html string) ([]byte, error) {
	var buf bytes.Buffer
	parts := multipart.NewWriter(&buf)
	buf.WriteString("From: BookKeeper <" + from + ">\r\nTo: " + to + "\r\nSubject: " + subject + "\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"" + parts.Boundary() + "\"\r\n\r\n")
	for _, part := range []struct{ kind, body string }{{"plain", plain}, {"html", html}} {
		header := textproto.MIMEHeader{}
		header.Set("Content-Type", "text/"+part.kind+"; charset=utf-8")
		header.Set("Content-Transfer-Encoding", "quoted-printable")
		w, err := parts.CreatePart(header)
		if err != nil {
			return nil, err
		}
		enc := quotedprintable.NewWriter(w)
		if _, err = enc.Write([]byte(part.body)); err != nil {
			return nil, err
		}
		if err = enc.Close(); err != nil {
			return nil, err
		}
	}
	if err := parts.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
