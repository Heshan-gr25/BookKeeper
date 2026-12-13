package utils

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestPasswordPolicyAndBcrypt(t *testing.T) {
	if err := ValidatePasswordStrength("weak"); err == nil {
		t.Fatal("expected weak password to fail validation")
	}
	longPass := "Aa1!" + string(make([]byte, 75))
	if err := ValidatePasswordStrength(longPass); err != ErrPasswordTooLong {
		t.Fatalf("expected ErrPasswordTooLong for >72-byte password, got %v", err)
	}

	strong := "BookKeeper#2026"
	if err := ValidatePasswordStrength(strong); err != nil {
		t.Fatalf("expected strong password to pass, got %v", err)
	}

	hash, err := HashPassword(strong)
	if err != nil {
		t.Fatalf("hash password failed: %v", err)
	}
	if !VerifyPassword(hash, strong) {
		t.Fatal("expected valid password to verify")
	}
	if VerifyPassword(hash, "WrongPassword#1") {
		t.Fatal("expected wrong password to fail verification")
	}
}

func TestRS256JWTAndRefreshToken(t *testing.T) {
	mgr, err := NewJWTManager("", "", 15*time.Minute)
	if err != nil {
		t.Fatalf("new jwt manager failed: %v", err)
	}

	userID := uuid.New()
	tenantID := uuid.New()
	token, err := mgr.SignAccessToken(userID, tenantID, "admin@firm.lk", "branch_admin", []string{"journal:post"})
	if err != nil {
		t.Fatalf("sign access token failed: %v", err)
	}

	claims, err := mgr.VerifyAccessToken(token)
	if err != nil {
		t.Fatalf("verify access token failed: %v", err)
	}
	if claims.UserID != userID || claims.TenantID != tenantID || claims.Role != "branch_admin" {
		t.Fatalf("unexpected claims: %+v", claims)
	}

	raw, hash, err := GenerateRefreshToken()
	if err != nil || raw == "" || hash != HashToken(raw) {
		t.Fatalf("refresh token generation/hash mismatch")
	}
}
