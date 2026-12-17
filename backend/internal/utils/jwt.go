package utils

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// AccessClaims defines the payload embedded in RS256 access tokens.
type AccessClaims struct {
	UserID      uuid.UUID `json:"user_id"`
	TenantID    uuid.UUID `json:"tenant_id"`
	Email       string    `json:"email"`
	Role        string    `json:"role"`
	Permissions []string  `json:"permissions"`
	SessionID   string    `json:"sid,omitempty"`
	jwt.RegisteredClaims
}

// JWTManager signs and verifies RS256 access tokens using an RSA keypair.
type JWTManager struct {
	privateKey *rsa.PrivateKey
	publicKey  *rsa.PublicKey
	accessTTL  time.Duration
}

// NewJWTManager loads RSA PEM keys from env, or generates an ephemeral 2048-bit keypair in development.
func NewJWTManager(privatePEM, publicPEM string, accessTTL time.Duration) (*JWTManager, error) {
	if privatePEM != "" {
		priv, err := parsePrivateKey(privatePEM)
		if err != nil {
			return nil, fmt.Errorf("parse jwt private key: %w", err)
		}
		pub := &priv.PublicKey
		if publicPEM != "" {
			parsedPub, err := parsePublicKey(publicPEM)
			if err != nil {
				return nil, fmt.Errorf("parse jwt public key: %w", err)
			}
			pub = parsedPub
		}
		return &JWTManager{privateKey: priv, publicKey: pub, accessTTL: accessTTL}, nil
	}

	// Dev fallback: generate an ephemeral 2048-bit RSA keypair so local dev works zero-config.
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return nil, fmt.Errorf("generate ephemeral rsa key: %w", err)
	}
	return &JWTManager{
		privateKey: priv,
		publicKey:  &priv.PublicKey,
		accessTTL:  accessTTL,
	}, nil
}

func (m *JWTManager) AccessTTL() time.Duration {
	return m.accessTTL
}

// SignAccessToken creates a signed RS256 JWT containing the user's tenant, role, and permissions.
func (m *JWTManager) SignAccessToken(userID, tenantID uuid.UUID, email, role string, perms []string) (string, error) {
	return m.SignAccessTokenWithSession(userID, tenantID, email, role, perms, "")
}

// SignAccessTokenWithSession creates a signed RS256 JWT bound to a specific active session ID.
func (m *JWTManager) SignAccessTokenWithSession(userID, tenantID uuid.UUID, email, role string, perms []string, sessionID string) (string, error) {
	now := time.Now().UTC()
	claims := AccessClaims{
		UserID:      userID,
		TenantID:    tenantID,
		Email:       email,
		Role:        role,
		Permissions: perms,
		SessionID:   sessionID,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        uuid.NewString(),
			Subject:   userID.String(),
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(m.accessTTL)),
			Issuer:    "bookkeeper-api",
		},
	}

	token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	return token.SignedString(m.privateKey)
}

// VerifyAccessToken validates the RS256 signature and expiration and returns the decoded claims.
func (m *JWTManager) VerifyAccessToken(tokenStr string) (*AccessClaims, error) {
	// Guard against algorithm-confusion attacks: only accept RSA (RS256/RS384/RS512), never HMAC.
	token, err := jwt.ParseWithClaims(tokenStr, &AccessClaims{}, func(token *jwt.Token) (any, error) {
		if _, ok := token.Method.(*jwt.SigningMethodRSA); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", token.Header["alg"])
		}
		return m.publicKey, nil
	})
	if err != nil {
		return nil, err
	}

	claims, ok := token.Claims.(*AccessClaims)
	if !ok || !token.Valid {
		return nil, errors.New("invalid access token")
	}
	return claims, nil
}

// GenerateRefreshToken returns the raw opaque token (sent to client) and its SHA-256 hex hash (stored in DB).
func GenerateRefreshToken() (raw string, hash string, err error) {
	// Use 32 cryptographically secure random bytes (256 bits of entropy).
	// The client receives the URL-safe raw string; the DB stores ONLY its SHA-256 hash
	// so leaked database rows cannot be replayed as valid refresh tokens.
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", "", err
	}
	raw = base64.RawURLEncoding.EncodeToString(buf)
	return raw, HashToken(raw), nil
}

// HashToken returns the hex-encoded SHA-256 digest of a raw opaque token for safe DB storage.
func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func parsePrivateKey(pemStr string) (*rsa.PrivateKey, error) {
	block, _ := pem.Decode([]byte(pemStr))
	if block == nil {
		return nil, errors.New("invalid PEM block")
	}
	if key, err := x509.ParsePKCS1PrivateKey(block.Bytes); err == nil {
		return key, nil
	}
	keyAny, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	rsaKey, ok := keyAny.(*rsa.PrivateKey)
	if !ok {
		return nil, errors.New("not an RSA private key")
	}
	return rsaKey, nil
}

func parsePublicKey(pemStr string) (*rsa.PublicKey, error) {
	block, _ := pem.Decode([]byte(pemStr))
	if block == nil {
		return nil, errors.New("invalid PEM block")
	}
	pubAny, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	rsaPub, ok := pubAny.(*rsa.PublicKey)
	if !ok {
		return nil, errors.New("not an RSA public key")
	}
	return rsaPub, nil
}
