// Package config loads runtime settings from environment variables with safe local defaults.
package config

import (
	"errors"
	"os"
	"strconv"
	"strings"
)

const (
	DefaultDatabaseURL = "postgres://bookkeeper:bookkeeper_dev_password@localhost:5432/bookkeeper?sslmode=disable"
)

// Config holds all server, database, Redis, CORS, and JWT configuration values.
type Config struct {
	AppEnv               string
	Port                 string
	DatabaseURL          string
	MigrationDatabaseURL string
	RedisURL             string
	CORSAllowedOrigins   []string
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

// ValidateServer refuses unsafe automatic-migration combinations in production.
func (c *Config) ValidateServer() error {
	if c == nil {
		return errors.New("config is required")
	}
	if strings.TrimSpace(c.DatabaseURL) == "" {
		return errors.New("DATABASE_URL is required for API runtime")
	}
	if c.AppEnv == "production" && c.AutoMigrate {
		if strings.TrimSpace(c.MigrationDatabaseURL) == "" {
			return errors.New("MIGRATION_DATABASE_URL is required for automatic migrations in production")
		}
		if c.MigrationDatabaseURL == c.DatabaseURL {
			return errors.New("MIGRATION_DATABASE_URL must differ from DATABASE_URL in production")
		}
	}
	return nil
}

// Validate provides the server startup validation used by callers that only
// need to check the combined runtime and migration configuration.
func (c *Config) Validate() error {
	return c.ValidateServer()
}

// ValidateMigration requires an explicit privileged migration connection.
func (c *Config) ValidateMigration() error {
	if c == nil {
		return errors.New("config is required")
	}
	if strings.TrimSpace(c.MigrationDatabaseURL) == "" {
		return errors.New("MIGRATION_DATABASE_URL is required")
	}
	return nil
}

// Load reads environment variables into a Config struct, falling back to local dev defaults.
func Load() *Config {
	appEnv := getEnv("APP_ENV", "development")
	origins := getEnv("CORS_ALLOWED_ORIGINS", "http://localhost:3000")
	databaseURL := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	if databaseURL == "" && appEnv == "development" {
		databaseURL = DefaultDatabaseURL
	}
	migrationDatabaseURL := strings.TrimSpace(os.Getenv("MIGRATION_DATABASE_URL"))
	if migrationDatabaseURL == "" && appEnv == "development" {
		migrationDatabaseURL = databaseURL
	}

	defaultOwnerEmail := ""
	defaultOwnerPassword := ""
	if appEnv == "development" {
		defaultOwnerEmail = "owner@bookkeeper.lk"
		defaultOwnerPassword = "Owner#2026!"
	}

	return &Config{
		AppEnv:               appEnv,
		Port:                 getEnv("PORT", "8080"),
		DatabaseURL:          databaseURL,
		MigrationDatabaseURL: migrationDatabaseURL,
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
