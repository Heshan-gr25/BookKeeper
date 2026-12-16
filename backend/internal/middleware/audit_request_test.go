package middleware

import (
	"net/http/httptest"
	"net/netip"
	"testing"
)

func TestAuditOrigin(t *testing.T) {
	r := httptest.NewRequest("GET", "/", nil)
	for _, tc := range []struct{ peer, ip, code, want string }{
		{"10.0.0.1", "8.8.8.8", "lk", "LK"},
		{"10.0.0.2", "8.8.8.8", "LK", ""},
		{"10.0.0.1", "127.0.0.1", "LK", ""},
		{"10.0.0.1", "8.8.8.8", "XX", ""},
		{"10.0.0.1", "8.8.8.8", "ZZ", ""},
	} {
		r.Header.Set("X-Real-IP", tc.ip)
		r.Header.Set("X-Audit-Country", tc.code)
		ip, country := auditOrigin(r, tc.peer, netip.MustParseAddr("10.0.0.1"))
		if country != tc.want || (tc.peer == "10.0.0.2" && ip != tc.peer) {
			t.Fatalf("%+v got %s %s", tc, ip, country)
		}
	}
}
