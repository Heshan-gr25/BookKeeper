package config_test

import (
	"testing"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
)

func TestMigrationDatabaseURL(t *testing.T) {
	tests := []struct {
		name      string
		appEnv    string
		database  string
		migration string
		wantURL   string
	}{
		{
			name:      "explicit migration URL is selected",
			appEnv:    "production",
			database:  "postgres://runtime.example/bookkeeper",
			migration: "postgres://migrator.example/bookkeeper",
			wantURL:   "postgres://migrator.example/bookkeeper",
		},
		{
			name:      "development fallback uses runtime URL",
			appEnv:    "development",
			database:  "postgres://local.example/bookkeeper",
			migration: "",
			wantURL:   "postgres://local.example/bookkeeper",
		},
		{
			name:      "production does not use fallback",
			appEnv:    "production",
			database:  "postgres://runtime.example/bookkeeper",
			migration: "",
			wantURL:   "",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("APP_ENV", tt.appEnv)
			t.Setenv("DATABASE_URL", tt.database)
			t.Setenv("MIGRATION_DATABASE_URL", tt.migration)

			cfg := config.Load()
			if cfg.MigrationDatabaseURL != tt.wantURL {
				t.Fatalf("MigrationDatabaseURL = %q, want %q", cfg.MigrationDatabaseURL, tt.wantURL)
			}
		})
	}
}

func TestProductionAutomaticMigrationValidation(t *testing.T) {
	t.Run("missing migration URL", func(t *testing.T) {
		cfg := &config.Config{
			AppEnv:               "production",
			DatabaseURL:          "postgres://runtime.example/bookkeeper",
			MigrationDatabaseURL: "",
			AutoMigrate:          true,
		}
		if err := cfg.ValidateServer(); err == nil {
			t.Fatal("ValidateServer() accepted a missing migration URL")
		}
	})

	t.Run("same runtime and migration URL", func(t *testing.T) {
		dsn := "postgres://shared.example/bookkeeper"
		cfg := &config.Config{
			AppEnv:               "production",
			DatabaseURL:          dsn,
			MigrationDatabaseURL: dsn,
			AutoMigrate:          true,
		}
		if err := cfg.ValidateServer(); err == nil {
			t.Fatal("ValidateServer() accepted identical runtime and migration URLs")
		}
	})

	t.Run("separate production URLs", func(t *testing.T) {
		cfg := &config.Config{
			AppEnv:               "production",
			DatabaseURL:          "postgres://runtime.example/bookkeeper",
			MigrationDatabaseURL: "postgres://migrator.example/bookkeeper",
			AutoMigrate:          true,
		}
		if err := cfg.ValidateServer(); err != nil {
			t.Fatalf("ValidateServer() error = %v", err)
		}
	})

	t.Run("automatic migration disabled", func(t *testing.T) {
		cfg := &config.Config{
			AppEnv:               "production",
			DatabaseURL:          "postgres://runtime.example/bookkeeper",
			MigrationDatabaseURL: "",
			AutoMigrate:          false,
		}
		if err := cfg.ValidateServer(); err != nil {
			t.Fatalf("ValidateServer() error = %v", err)
		}
	})
}

func TestRuntimeDatabaseURLFallbackAndValidation(t *testing.T) {
	t.Run("development default remains available", func(t *testing.T) {
		t.Setenv("APP_ENV", "development")
		t.Setenv("DATABASE_URL", "")
		t.Setenv("MIGRATION_DATABASE_URL", "")

		cfg := config.Load()
		if cfg.DatabaseURL != config.DefaultDatabaseURL {
			t.Fatalf("DatabaseURL = %q, want development default %q", cfg.DatabaseURL, config.DefaultDatabaseURL)
		}
		if cfg.MigrationDatabaseURL != config.DefaultDatabaseURL {
			t.Fatalf("MigrationDatabaseURL = %q, want development fallback %q", cfg.MigrationDatabaseURL, config.DefaultDatabaseURL)
		}
		if err := cfg.ValidateServer(); err != nil {
			t.Fatalf("ValidateServer() error = %v", err)
		}
	})

	t.Run("missing production runtime URL is rejected with automatic migrations disabled", func(t *testing.T) {
		t.Setenv("APP_ENV", "production")
		t.Setenv("DATABASE_URL", "")
		t.Setenv("MIGRATION_DATABASE_URL", "")
		t.Setenv("AUTO_MIGRATE", "false")

		cfg := config.Load()
		if cfg.DatabaseURL != "" {
			t.Fatalf("DatabaseURL = %q, want empty when production URL is unset", cfg.DatabaseURL)
		}
		if err := cfg.ValidateServer(); err == nil || err.Error() != "DATABASE_URL is required for API runtime" {
			t.Fatalf("ValidateServer() error = %v, want missing runtime URL error", err)
		}
	})

	t.Run("valid runtime URL remains accepted with automatic migrations disabled", func(t *testing.T) {
		t.Setenv("APP_ENV", "production")
		t.Setenv("DATABASE_URL", "postgres://runtime.example/bookkeeper")
		t.Setenv("MIGRATION_DATABASE_URL", "")
		t.Setenv("AUTO_MIGRATE", "false")

		cfg := config.Load()
		if err := cfg.ValidateServer(); err != nil {
			t.Fatalf("ValidateServer() error = %v", err)
		}
	})
}

func TestMigrationValidationAlwaysRequiresURL(t *testing.T) {
	cfg := &config.Config{MigrationDatabaseURL: ""}
	if err := cfg.ValidateMigration(); err == nil {
		t.Fatal("ValidateMigration() accepted a missing migration URL")
	}

	cfg.MigrationDatabaseURL = "postgres://migrator.example/bookkeeper"
	if err := cfg.ValidateMigration(); err != nil {
		t.Fatalf("ValidateMigration() error = %v", err)
	}
}
