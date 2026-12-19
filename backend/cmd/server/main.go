// Package main boots the Book-Keeper HTTP API server, configures structured logging,
// applies embedded SQL migrations, wires dependencies, and handles graceful shutdown.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/database"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/repository"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/service"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/storage"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// 1. Load runtime configuration and initialize structured logger (JSON in production, text in dev).
	cfg := config.Load()

	var logHandler slog.Handler
	if cfg.AppEnv == "production" {
		logHandler = slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo})
	} else {
		logHandler = slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelDebug})
	}
	logger := slog.New(logHandler)
	slog.SetDefault(logger)

	// 2. Connect to PostgreSQL and apply embedded SQL migrations in lexical order.
	if err := cfg.ValidateServer(); err != nil {
		logger.Error("database configuration rejected", slog.Any("error", err))
		os.Exit(1)
	}

	if cfg.AutoMigrate {
		migrationDB, err := database.Connect(ctx, cfg.MigrationDatabaseURL)
		if err != nil {
			logger.Error("migration database connection failed", slog.Any("error", err))
			os.Exit(1)
		}
		if err := migrationDB.RunMigrations(ctx); err != nil {
			migrationDB.Close()
			logger.Error("database migrations failed", slog.Any("error", err))
			os.Exit(1)
		}
		migrationDB.Close()
	}

	db, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		logger.Error("runtime database connection failed", slog.Any("error", err))
		os.Exit(1)
	}
	defer db.Close()

	// 3. Initialize RS256 JWT manager (loads PEM keys from env or generates a dev keypair).
	jwtMgr, err := utils.NewJWTManager(
		cfg.JWTPrivateKeyPEM,
		cfg.JWTPublicKeyPEM,
		time.Duration(cfg.JWTAccessTTLMinutes)*time.Minute,
	)
	if err != nil {
		logger.Error("jwt manager init failed", slog.Any("error", err))
		os.Exit(1)
	}

	// 4. Wire clean-architecture layers: Repository -> Service -> Handler -> Chi Router.
	authRepo := repository.NewAuthRepository(db)
	auditRepo := repository.NewAuditRepository(db)
	subRepo := repository.NewSubscriptionRepository(db)
	approvalRepo := repository.NewApprovalRepository(db)
	journalRepo := repository.NewJournalRepository(db)
	invoiceRepo := repository.NewInvoiceRepository(db)
	workspaceRepo := repository.NewWorkspaceRepository(db)

	auditSvc := service.NewAuditService(auditRepo, authRepo)
	authSvc := service.NewAuthService(authRepo, jwtMgr, auditSvc, cfg.JWTRefreshTTLDays, cfg.AppEnv)
	subSvc := service.NewSubscriptionService(subRepo, authRepo, auditSvc)
	approvalSvc := service.NewApprovalService(approvalRepo, auditSvc)
	journalSvc := service.NewJournalService(journalRepo, approvalSvc, auditSvc)
	invoiceSvc := service.NewInvoiceService(invoiceRepo, auditSvc)
	workspaceSvc := service.NewWorkspaceService(workspaceRepo)

	if err := authSvc.BootstrapProductOwner(ctx, cfg.ProductOwnerDomain, cfg.ProductOwnerEmail, cfg.ProductOwnerPassword); err != nil {
		logger.Error("product owner bootstrap failed", slog.Any("error", err))
		os.Exit(1)
	}

	receiptStore := storage.NewLocalReceiptStore(cfg.ReceiptStorageDir, "/api/v1/subscriptions/receipts/")
	logoStore := storage.NewLocalReceiptStore(
		filepath.Join(cfg.ReceiptStorageDir, "workspace-logos"),
		"/api/v1/workspace/settings/logo/",
	)
	cachedSubChecker := middleware.NewCachedSubscriptionChecker(subSvc, 30*time.Second)
	subSvc.SetSubscriptionCacheInvalidator(cachedSubChecker)
	authSvc.SetSubscriptionChecker(cachedSubChecker)

	authHandler := handler.NewAuthHandler(authSvc)
	auditHandler := handler.NewAuditHandler(auditSvc)
	subHandler := handler.NewSubscriptionHandler(subSvc, receiptStore)
	approvalHandler := handler.NewApprovalHandler(approvalSvc)
	journalHandler := handler.NewJournalHandler(journalSvc)
	invoiceHandler := handler.NewInvoiceHandler(invoiceSvc)
	workspaceSvc.SetChequeFeatureChecker(subSvc)
	workspaceSvc.SetLogoStore(logoStore)
	workspaceHandler := handler.NewWorkspaceHandler(workspaceSvc)
	chequeDocs := handler.NewChequeDocumentHandler(service.NewChequeDocumentService(workspaceRepo, storage.NewLocalReceiptStore(filepath.Join(cfg.ReceiptStorageDir, "cheque-evidence"), "/private/")))
	workspaceLogoService := service.NewWorkspaceLogoService(workspaceRepo, logoStore)
	workspaceLogoHandler := handler.NewWorkspaceLogoHandler(workspaceLogoService)
	voucherHandler := handler.NewVoucherHandler(service.NewVoucherService(repository.NewVoucherRepository(db), logoStore, auditSvc))
	systemAdminHandler := handler.NewSystemAdminHandler(db, auditSvc)
	tenantInspectHandler := handler.NewTenantInspectHandler(db, auditSvc)
	mailer := service.NewMailer(logger)
	notificationRepo := repository.NewNotificationRepository(db)
	notificationSvc := service.NewNotificationService(notificationRepo, mailer, logger)
	subSvc.SetNotificationService(notificationSvc)
	notificationHandler := handler.NewNotificationHandler(notificationSvc)
	broadcastRepo := repository.NewBroadcastRepository(db)
	broadcastSvc := service.NewBroadcastService(broadcastRepo, mailer, auditSvc, logger)
	broadcastHandler := handler.NewBroadcastHandler(broadcastSvc)

	router := api.NewRouter(cfg, &api.Dependencies{
		JWTManager:                 jwtMgr,
		AccessIdentityVerifier:     authRepo,
		SubscriptionChecker:        cachedSubChecker,
		SubscriptionFeatureChecker: subSvc,
		RateLimitStore:             middleware.NewMemoryRateLimitStore(),
		AuthHandler:                authHandler,
		AuditHandler:               auditHandler,
		SubscriptionHandler:        subHandler,
		ApprovalHandler:            approvalHandler,
		JournalHandler:             journalHandler,
		InvoiceHandler:             invoiceHandler,
		WorkspaceHandler:           workspaceHandler,
		ChequeDocumentHandler:      chequeDocs,
		WorkspaceLogoHandler:       workspaceLogoHandler,
		VoucherHandler:             voucherHandler,
		SystemAdminHandler:         systemAdminHandler,
		TenantInspectHandler:       tenantInspectHandler,
		NotificationHandler:        notificationHandler,
		BroadcastHandler:           broadcastHandler,
	})

	srv := &http.Server{
		Addr:         ":" + cfg.Port,
		Handler:      router,
		ReadTimeout:  15 * time.Second,
		WriteTimeout: 15 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	reminderWorker := service.NewDailyCloseReminderWorker(db, cfg, logger, notificationSvc)
	go reminderWorker.Start(ctx)

	go func() {
		logger.Info("Book-Keeper API listening", slog.String("addr", "http://localhost:"+cfg.Port), slog.String("env", cfg.AppEnv))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server failed", slog.Any("error", err))
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	logger.Info("Shutting down Book-Keeper API")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("graceful shutdown failed", slog.Any("error", err))
		os.Exit(1)
	}
}
