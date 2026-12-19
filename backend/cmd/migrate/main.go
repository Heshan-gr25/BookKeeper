// Package main runs database migrations as a standalone CLI job for safe multi-replica deployments.
package main

import (
	"context"
	"log/slog"
	"os"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
)

func main() {
	cfg := config.Load()
	logger := slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	if err := cfg.ValidateMigration(); err != nil {
		logger.Error("database configuration rejected", slog.Any("error", err))
		os.Exit(1)
	}

	db, err := database.Connect(ctx, cfg.MigrationDatabaseURL)
	if err != nil {
		logger.Error("database connection failed", slog.Any("error", err))
		os.Exit(1)
	}
	defer db.Close()

	if err := db.RunMigrations(ctx); err != nil {
		logger.Error("database migrations failed", slog.Any("error", err))
		os.Exit(1)
	}
	logger.Info("database migrations applied successfully")
}
