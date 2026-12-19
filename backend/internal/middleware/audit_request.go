package middleware

import (
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"golang.org/x/text/language"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"
)

func AuditRequest(next http.Handler) http.Handler {
	trusted, _ := netip.ParseAddr(strings.TrimSpace(os.Getenv("AUDIT_LOCATION_PROXY_IP")))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host, _, _ := net.SplitHostPort(r.RemoteAddr)
		host, country := auditOrigin(r, host, trusted)
		ua := []rune(r.UserAgent())
		if len(ua) > 512 {
			ua = ua[:512]
		}
		next.ServeHTTP(w, r.WithContext(models.WithAuditClient(r.Context(), host, string(ua), country)))
	})
}

// The configured immediate proxy must overwrite both headers on every request.
func auditOrigin(r *http.Request, host string, trusted netip.Addr) (string, string) {
	peer, err := netip.ParseAddr(host)
	if err != nil || !trusted.IsValid() || peer.Unmap() != trusted.Unmap() {
		return host, ""
	}
	ip, err := netip.ParseAddr(r.Header.Get("X-Real-IP"))
	if err != nil {
		return host, ""
	}
	ip = ip.Unmap()
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return ip.String(), ""
	}
	code := strings.ToUpper(strings.TrimSpace(r.Header.Get("X-Audit-Country")))
	if code == "" {
		code = strings.ToUpper(strings.TrimSpace(r.Header.Get("CF-IPCountry")))
	}
	region, err := language.ParseRegion(code)
	if len(code) != 2 || err != nil || !region.IsCountry() || region.String() != code {
		return ip.String(), ""
	}
	return ip.String(), code
}
