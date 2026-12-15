package utils_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

func TestPasswordPolicyAndBcrypt(t *testing.T) {
	cases := []struct {
		name    string
		pass    string
		wantErr error
	}{
		{name: "too short", pass: "Aa1!xyz", wantErr: utils.ErrWeakPassword},
		{name: "missing uppercase", pass: "shehan-gr25", wantErr: utils.ErrWeakPassword},
		{name: "missing lowercase", pass: "SHEHAN-GR25", wantErr: utils.ErrWeakPassword},
		{name: "missing digit", pass: "Shehan-Gr!!", wantErr: utils.ErrWeakPassword},
		{name: "missing special", pass: "ShehanGr2026", wantErr: utils.ErrWeakPassword},
		{name: "exceeds 72 bytes", pass: "Aa1!" + strings.Repeat("x", 70), wantErr: utils.ErrPasswordTooLong},
		{name: "valid 8 chars", pass: "Book#26a", wantErr: nil},
		{name: "valid 12+ chars", pass: "BookKeeper#2026!", wantErr: nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := utils.ValidatePasswordStrength(tc.pass)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("ValidatePasswordStrength(%q) = %v, want %v", tc.pass, err, tc.wantErr)
			}
		})
	}

	strong := "BookKeeper#2026!"
	hash, err := utils.HashPassword(strong)
	if err != nil {
		t.Fatalf("hash password failed: %v", err)
	}
	cost, err := bcrypt.Cost([]byte(hash))
	if err != nil || cost != utils.BcryptCost {
		t.Fatalf("expected bcrypt cost %d, got %d (err=%v)", utils.BcryptCost, cost, err)
	}
	if !utils.VerifyPassword(hash, strong) {
		t.Fatal("expected valid password to verify")
	}
	if utils.VerifyPassword(hash, "WrongPassword#1") {
		t.Fatal("expected wrong password to fail verification")
	}
}

func TestRS256JWTAndRefreshToken(t *testing.T) {
	mgr, err := utils.NewJWTManager("", "", 15*time.Minute)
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

	raw, hash, err := utils.GenerateRefreshToken()
	if err != nil || raw == "" || hash != utils.HashToken(raw) {
		t.Fatalf("refresh token generation/hash mismatch")
	}
}
