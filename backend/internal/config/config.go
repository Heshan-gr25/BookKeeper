// Package config loads runtime settings from environment variables with safe local defaults.
package config

import (
	"os"
	"strconv"
	"strings"
)

// Config holds all server, database, Redis, CORS, and JWT configuration values.
type Config struct {
	AppEnv              string
	Port                string
	DatabaseURL         string
	RedisURL            string
	CORSAllowedOrigins  []string
	JWTAccessTTLMinutes  int
	JWTRefreshTTLDays    int
	JWTPrivateKeyPEM     string
	JWTPublicKeyPEM      string
	ProductOwnerDomain   string
	ProductOwnerEmail    string
	ProductOwnerPassword string
	AutoMigrate          bool
	ReceiptStorageDir    string
}

// Load reads environment variables into a Config struct, falling back to local dev defaults.
func Load() *Config {
	appEnv := getEnv("APP_ENV", "development")
	origins := getEnv("CORS_ALLOWED_ORIGINS", "http://localhost:3000")

	defaultOwnerEmail := ""
	defaultOwnerPassword := ""
	if appEnv == "development" {
		defaultOwnerEmail = "owner@bookkeeper.lk"
		defaultOwnerPassword = "Owner#2026!"
	}

	return &Config{
		AppEnv:               appEnv,
		Port:                 getEnv("PORT", "8080"),
		DatabaseURL:          getEnv("DATABASE_URL", "postgres://bookkeeper:bookkeeper_dev_password@localhost:5432/bookkeeper?sslmode=disable"),
		RedisURL:             getEnv("REDIS_URL", "redis://localhost:6379/0"),
		CORSAllowedOrigins:   strings.Split(origins, ","),
		JWTAccessTTLMinutes:  getEnvInt("JWT_ACCESS_TTL_MINUTES", 15),
		JWTRefreshTTLDays:    getEnvInt("JWT_REFRESH_TTL_DAYS", 30),
		JWTPrivateKeyPEM:     os.Getenv("JWT_PRIVATE_KEY_PEM"),
		JWTPublicKeyPEM:      os.Getenv("JWT_PUBLIC_KEY_PEM"),
		ProductOwnerDomain:   getEnv("PRODUCT_OWNER_DOMAIN", "platform"),
		ProductOwnerEmail:    getEnv("PRODUCT_OWNER_EMAIL", defaultOwnerEmail),
		ProductOwnerPassword: getEnv("PRODUCT_OWNER_PASSWORD", defaultOwnerPassword),
		AutoMigrate:          getEnvBool("AUTO_MIGRATE", true),
		ReceiptStorageDir:    getEnv("RECEIPT_STORAGE_DIR", "tmp/receipts"),
	}
}

func getEnvBool(key string, fallback bool) bool {
	val := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	if val == "" {
		return fallback
	}
	return val == "1" || val == "true" || val == "yes"
}

func getEnv(key, fallback string) string {
	if val := strings.TrimSpace(os.Getenv(key)); val != "" {
		return val
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	val := strings.TrimSpace(os.Getenv(key))
	if val == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(val)
	if err != nil || parsed <= 0 {
		return fallback
	}
	return parsed
}
