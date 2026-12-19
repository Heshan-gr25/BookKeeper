package api

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	chimw "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/api/handler"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/config"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/middleware"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/models"
	"github.com/GargantuaSoftwareSolutions/book-keeper/backend/internal/utils"
)

type healthResponse struct {
	Status    string `json:"status"`
	Service   string `json:"service"`
	Env       string `json:"env"`
	Timestamp string `json:"timestamp"`
}

// Dependencies groups all HTTP handlers and shared auth utilities mounted by NewRouter.
// Add new module handlers here (e.g., AccountHandler, JournalHandler) as Phase 2+ is built.
type Dependencies struct {
	JWTManager                 *utils.JWTManager
	AccessIdentityVerifier     middleware.AccessIdentityVerifier
	SubscriptionChecker        middleware.SubscriptionChecker
	SubscriptionFeatureChecker middleware.SubscriptionFeatureChecker
	RateLimitStore             middleware.RateLimitStore
	AuthHandler                *handler.AuthHandler
	AuditHandler               *handler.AuditHandler
	SubscriptionHandler        *handler.SubscriptionHandler
	ApprovalHandler            *handler.ApprovalHandler
	JournalHandler             *handler.JournalHandler
	InvoiceHandler             *handler.InvoiceHandler
	WorkspaceHandler           *handler.WorkspaceHandler
	WorkspaceLogoHandler       *handler.WorkspaceLogoHandler
	VoucherHandler             *handler.VoucherHandler
	ChequeDocumentHandler      *handler.ChequeDocumentHandler
	SystemAdminHandler         *handler.SystemAdminHandler
	TenantInspectHandler       *handler.TenantInspectHandler
	NotificationHandler        *handler.NotificationHandler
	BroadcastHandler           *handler.BroadcastHandler
}

// NewRouter builds the Chi HTTP router with logging, recovery, CORS, health, and /api/v1 routes.
func NewRouter(cfg *config.Config, deps *Dependencies) http.Handler {
	r := chi.NewRouter()

	// Global middleware stack (runs on every request in top-to-bottom order):
	// 1. RequestID & RealIP for log correlation
	// 2. Logger & Recoverer (prevents panics from crashing the server)
	// 3. 30-second hard request timeout + CORS for the Next.js frontend
	r.Use(chimw.RequestID)
	r.Use(middleware.AuditRequest)
	r.Use(chimw.RealIP)
	r.Use(middleware.RequestLogger(slog.Default()))
	r.Use(chimw.Recoverer)
	r.Use(chimw.Timeout(30 * time.Second))
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins:   cfg.CORSAllowedOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Tenant-ID", "X-Auth-Scope"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	}))

	healthHandler := func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(healthResponse{
			Status:    "ok",
			Service:   "bookkeeper-api",
			Env:       cfg.AppEnv,
			Timestamp: time.Now().UTC().Format(time.RFC3339),
		})
	}

	r.Get("/health", healthHandler)
	r.Route("/api/v1", func(r chi.Router) {
		r.Get("/health", healthHandler)

		if deps != nil && deps.AuthHandler != nil && deps.JWTManager != nil {
			// Auth endpoints (public self-registration is disabled; Firms are onboarded by Product Owner at POST /api/v1/admin/firms)
			authRateLimit := middleware.RateLimit(deps.RateLimitStore, 20, time.Minute)
			r.Route("/auth", func(r chi.Router) {
				r.With(authRateLimit).Post("/login", deps.AuthHandler.Login)
				r.With(authRateLimit).Post("/refresh", deps.AuthHandler.Refresh)
				r.With(authRateLimit).Post("/logout", deps.AuthHandler.Logout)
				r.With(authRateLimit).Post("/forgot-password", deps.AuthHandler.ForgotPassword)
				r.With(authRateLimit).Post("/reset-password", deps.AuthHandler.ResetPassword)

				r.Group(func(r chi.Router) {
					r.Use(middleware.Authenticate(deps.JWTManager, deps.AccessIdentityVerifier))
					r.Use(middleware.RequirePasswordChangeComplete)
					r.Get("/me", deps.AuthHandler.Me)
					r.With(authRateLimit).Post("/change-password", deps.AuthHandler.ChangePassword)
					r.Get("/sessions", deps.AuthHandler.ListSessions)
					r.Delete("/sessions/{id}", deps.AuthHandler.RevokeSession)
					r.Post("/logout-all", deps.AuthHandler.LogoutAll)
					r.With(authRateLimit).Post("/mfa/setup", deps.AuthHandler.SetupMFA)
					r.With(authRateLimit).Post("/mfa/enable", deps.AuthHandler.EnableMFA)
					r.With(authRateLimit).Post("/mfa/disable", deps.AuthHandler.DisableMFA)
					r.Get("/memberships", deps.AuthHandler.ListMemberships)
				})
			})

			// Protected tenant & user management endpoints (all require a valid Bearer JWT).
			// Backend Dev 2: mount Accounting, Invoicing, and Report routes inside this group
			// using middleware.RequirePermission(models.Perm...) for RBAC enforcement.
			r.Group(func(r chi.Router) {
				r.Use(middleware.Authenticate(deps.JWTManager, deps.AccessIdentityVerifier))
				r.Use(middleware.RequirePasswordChangeComplete)

				r.Get("/tenants", deps.AuthHandler.ListTenants)
				if deps.NotificationHandler != nil {
					r.Get("/notifications", deps.NotificationHandler.List)
					r.Patch("/notifications/{id}/read", deps.NotificationHandler.MarkRead)
					r.Post("/notifications/read-all", deps.NotificationHandler.MarkAllRead)
				}
				if deps.BroadcastHandler != nil {
					r.Get("/communications/pinned", deps.BroadcastHandler.ListPinned)
					r.Post("/communications/broadcasts/{id}/ack", deps.BroadcastHandler.Acknowledge)
					r.Group(func(r chi.Router) {
						r.Use(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin))
						r.Get("/communications/targets", deps.BroadcastHandler.ListTargets)
						r.Post("/communications/preview", deps.BroadcastHandler.Preview)
						r.Post("/communications/broadcasts", deps.BroadcastHandler.Send)
						r.Get("/communications/broadcasts", deps.BroadcastHandler.ListBroadcasts)
						r.Get("/communications/broadcasts/{id}/receipts", deps.BroadcastHandler.ListReceipts)
						r.Patch("/communications/broadcasts/{id}/unpin", deps.BroadcastHandler.Unpin)
						r.Post("/communications/broadcasts/{id}/retry-emails", deps.BroadcastHandler.RetryEmails)
					})
				}
				r.Group(func(r chi.Router) {
					if deps.SubscriptionChecker != nil {
						r.Use(middleware.RequireActiveSubscription(deps.SubscriptionChecker))
					}
					r.With(middleware.RequireAnyPermission(models.PermBusinessesManage, models.PermBranchesManage)).
						Post("/tenants", deps.AuthHandler.CreateTenant)
					r.With(middleware.RequireAnyPermission(models.PermBusinessesManage, models.PermBranchesManage)).
						Patch("/tenants/{id}", deps.AuthHandler.UpdateTenant)
					r.With(middleware.RequireAnyPermission(models.PermBusinessesManage, models.PermBranchesManage)).
						Patch("/tenants/{id}/status", deps.AuthHandler.UpdateTenantStatus)

					r.With(middleware.RequirePermission(models.PermUsersManage)).
						Get("/users", deps.AuthHandler.ListUsers)
					r.With(middleware.RequirePermission(models.PermUsersManage)).
						Post("/users", deps.AuthHandler.CreateUser)
					r.With(middleware.RequirePermission(models.PermUsersManage)).Post("/users/{id}/invite", deps.AuthHandler.Invite)
					r.With(middleware.RequirePermission(models.PermUsersManage)).Delete("/users/{id}/invite", deps.AuthHandler.CancelInvitation)
					r.With(middleware.RequirePermission(models.PermUsersManage)).
						Patch("/users/{id}/status", deps.AuthHandler.UpdateUserStatus)
					r.With(middleware.RequirePermission(models.PermUsersManage)).
						Patch("/users/{id}/role", deps.AuthHandler.UpdateUserRole)
					r.With(middleware.RequirePermission(models.PermUsersManage)).
						Post("/users/{id}/reset-password", deps.AuthHandler.ResetUserPassword)
					r.With(middleware.RequirePermission(models.PermUsersManage)).
						Patch("/users/{id}/tenant", deps.AuthHandler.ReassignUserTenant)
				})

				// Product Owner Backoffice (platform-wide firm onboarding & user monitoring)
				r.With(middleware.RequirePermission(models.PermFirmsManage)).
					Get("/admin/firms", deps.AuthHandler.AdminListFirms)
				r.With(middleware.RequirePermission(models.PermFirmsManage)).
					Post("/admin/firms", deps.AuthHandler.AdminCreateFirm)
				r.With(middleware.RequirePermission(models.PermFirmsManage)).
					Patch("/admin/firms/{id}/quotas", deps.AuthHandler.AdminUpdateFirmQuotas)
				r.With(middleware.RequirePermission(models.PermFirmsManage)).
					Get("/admin/users", deps.AuthHandler.AdminListUsers)
				r.With(middleware.RequirePermission(models.PermFirmsManage)).
					Post("/admin/users", deps.AuthHandler.AdminCreateUser)
				r.With(middleware.RequirePermission(models.PermFirmsManage)).
					Post("/admin/users/{id}/reset-password", deps.AuthHandler.AdminResetUserPassword)

				if deps.TenantInspectHandler != nil {
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Get("/admin/tenants/{id}/inspect", deps.TenantInspectHandler.InspectTenant)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Patch("/admin/tenants/{id}/status", deps.TenantInspectHandler.UpdateTenantStatus)
				}

				if deps.SystemAdminHandler != nil {
					r.Get("/system/banner", deps.SystemAdminHandler.GetBanner)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Get("/admin/system/health", deps.SystemAdminHandler.GetSystemHealth)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Get("/admin/security/alerts", deps.SystemAdminHandler.GetSecurityAlerts)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Get("/admin/settings", deps.SystemAdminHandler.GetSettings)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Put("/admin/settings", deps.SystemAdminHandler.UpdateSettings)
				}

				// Audit Logs (read-only compliance trail; supports ?format=csv)
				if deps.AuditHandler != nil {
					r.With(middleware.RequirePermission(models.PermPlatformAudit)).Get("/admin/audit-logs", deps.AuditHandler.Platform)
					r.With(middleware.RequirePermission(models.PermAuditView)).
						Get("/audit-logs", deps.AuditHandler.List)
				}

				// Branch Subscriptions (always accessible even when expired so admins can renew)
				if deps.SubscriptionHandler != nil {
					r.Get("/subscriptions/plans", deps.SubscriptionHandler.ListPlans)
					r.Get("/subscriptions/current", deps.SubscriptionHandler.GetCurrent)
					r.With(middleware.RequirePermission(models.PermSubscriptionAdmin)).Get("/subscriptions/payments", deps.SubscriptionHandler.ListPayments)
					r.With(middleware.RequirePermission(models.PermSubscriptionAdmin)).
						Post("/subscriptions/receipts", deps.SubscriptionHandler.UploadReceipt)
					r.With(middleware.RequirePermission(models.PermSubscriptionAdmin)).Get("/subscriptions/receipts/{filename}", deps.SubscriptionHandler.ServeReceipt)
					r.With(middleware.RequirePermission(models.PermSubscriptionAdmin)).
						Post("/subscriptions/payments", deps.SubscriptionHandler.RecordPayment)

					// Product Owner ONLY billing administration (prevents Firm Admins from self-verifying or altering global plans)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Post("/subscriptions/plans", deps.SubscriptionHandler.UpsertPlanDefinition)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Get("/subscriptions", deps.SubscriptionHandler.ListAll)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Get("/subscriptions/expiring", deps.SubscriptionHandler.ListExpiring)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Put("/subscriptions", deps.SubscriptionHandler.UpsertPlan)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Post("/subscriptions/payments/{id}/verify", deps.SubscriptionHandler.VerifyPayment)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Post("/subscriptions/payments/{id}/reject", deps.SubscriptionHandler.RejectPayment)
					r.With(middleware.RequirePermission(models.PermFirmsManage)).
						Patch("/subscriptions/status", deps.SubscriptionHandler.UpdateStatus)
				}

				// Approval Workflow (mutating actions are blocked with 402 if the branch subscription is expired)
				if deps.ApprovalHandler != nil {
					r.Group(func(r chi.Router) {
						r.Use(deps.AuthHandler.ApprovalBranch)
						if deps.SubscriptionChecker != nil {
							r.Use(middleware.RequireActiveSubscription(deps.SubscriptionChecker))
						}
						r.With(middleware.RequireAnyPermission(models.PermJournalApprove, models.PermJournalWrite)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Get("/approvals", deps.ApprovalHandler.List)
						r.With(middleware.RequireAnyPermission(models.PermJournalApprove, models.PermJournalWrite)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Get("/approvals/{id}", deps.ApprovalHandler.GetByID)
						r.With(middleware.RequirePermission(models.PermJournalWrite)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/approvals", deps.ApprovalHandler.Submit)
						r.With(middleware.RequirePermission(models.PermJournalApprove)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/approvals/{id}/approve", deps.ApprovalHandler.Approve)
						r.With(middleware.RequirePermission(models.PermJournalApprove)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/approvals/{id}/reject", deps.ApprovalHandler.Reject)
						r.With(middleware.RequirePermission(models.PermJournalPost)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/approvals/{id}/post", deps.ApprovalHandler.Post)
						r.With(middleware.RequirePermission(models.PermJournalWrite)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/approvals/{id}/cancel", deps.ApprovalHandler.Cancel)
						r.With(middleware.RequirePermission(models.PermJournalWrite)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/approvals/{id}/resubmit", deps.ApprovalHandler.Resubmit)
					})
				}

				// Core Accounting Journals (wired to Heshan's JournalService; enforces RBAC + active subscription)
				if deps.JournalHandler != nil {
					r.Group(func(r chi.Router) {
						r.Use(deps.AuthHandler.ApprovalBranch)
						if deps.SubscriptionChecker != nil {
							r.Use(middleware.RequireActiveSubscription(deps.SubscriptionChecker))
						}
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermJournalApprove)).Get("/journals/{id}", deps.JournalHandler.GetByID)
						r.With(middleware.RequirePermission(models.PermJournalWrite)).
							Post("/journals", deps.JournalHandler.Create)
						r.With(middleware.RequirePermission(models.PermJournalWrite)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/journals/{id}/submit", deps.JournalHandler.Submit)
						r.With(middleware.RequirePermission(models.PermJournalApprove)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/journals/{id}/approve", deps.JournalHandler.Approve)
						r.With(middleware.RequirePermission(models.PermJournalApprove)).
							With(middleware.RequireSubscriptionFeature(deps.SubscriptionFeatureChecker, "approval_workflow")).
							Post("/journals/{id}/reject", deps.JournalHandler.Reject)
						r.With(middleware.RequirePermission(models.PermJournalPost)).
							Post("/journals/{id}/post", deps.JournalHandler.Post)
						r.With(middleware.RequirePermission(models.PermJournalWrite)).
							Post("/journals/{id}/cancel", deps.JournalHandler.Cancel)
						r.With(middleware.RequireAnyPermission(models.PermJournalReverse, models.PermJournalWrite)).
							Post("/journals/{id}/reverse", deps.JournalHandler.Reverse)
					})
				}

				if deps.VoucherHandler != nil {
					r.With(deps.AuthHandler.ApprovalBranch).Get("/journals/{id}/voucher.pdf", deps.VoucherHandler.DownloadPDF)
				}

				if deps.ChequeDocumentHandler != nil {
					r.Group(func(r chi.Router) {
						r.Use(deps.AuthHandler.ApprovalBranch)
						r.Use(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment, models.PermBankReconcile))
						r.Get("/cheques/{id}/documents/{kind}.pdf", deps.ChequeDocumentHandler.PDF)
						r.Get("/cheques/{id}/evidence", deps.ChequeDocumentHandler.List)
						r.Get("/cheques/{id}/evidence/{evidence}", deps.ChequeDocumentHandler.Download)
						r.Group(func(r chi.Router) {
							if deps.SubscriptionChecker != nil {
								r.Use(middleware.RequireActiveSubscription(deps.SubscriptionChecker))
							}
							r.With(middleware.RequireAnyPermission(models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment, models.PermBankReconcile)).Post("/cheques/{id}/evidence", deps.ChequeDocumentHandler.Upload)
						})
					})
				}
				// Workspace Read & Account Write Endpoints (tenant-scoped & role-permission-gated live PostgreSQL datasets)
				if deps.WorkspaceHandler != nil {
					r.Group(func(r chi.Router) {
						r.Use(deps.AuthHandler.ApprovalBranch)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite)).
							Get("/books", deps.WorkspaceHandler.ListBooks)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermPettyCashManage, models.PermBankReconcile, models.PermInvoicesPayment)).
							Get("/accounts", deps.WorkspaceHandler.ListAccounts)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermJournalApprove)).
							Get("/journals", deps.WorkspaceHandler.ListJournals)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermSalesWrite, models.PermCustomersManage, models.PermJournalWrite, models.PermCashBookWrite, models.PermInvoicesPayment)).
							Get("/customers", deps.WorkspaceHandler.ListCustomers)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermSuppliersManage, models.PermJournalWrite)).
							Get("/suppliers", deps.WorkspaceHandler.ListSuppliers)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermBillsWrite, models.PermBillsPay, models.PermJournalWrite)).
							Get("/bills", deps.WorkspaceHandler.ListBills)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermSalesWrite, models.PermJournalWrite, models.PermInvoicesPayment, models.PermCashBookWrite)).
							Get("/invoices", deps.WorkspaceHandler.ListInvoices)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermSalesWrite, models.PermJournalWrite, models.PermInvoicesPayment, models.PermCashBookWrite)).Get("/financial-overview", deps.WorkspaceHandler.FinancialOverview)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment, models.PermBankReconcile)).Get("/cheques", deps.WorkspaceHandler.ListCheques)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment, models.PermBankReconcile)).Get("/cheques/export.csv", deps.WorkspaceHandler.ExportCheques)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment, models.PermBankReconcile)).Get("/cheques/{id}/events", deps.WorkspaceHandler.ListChequeEvents)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment, models.PermBankReconcile)).Get("/cheques/{id}", deps.WorkspaceHandler.GetCheque)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermSalesWrite, models.PermJournalWrite, models.PermInvoicesPayment, models.PermCashBookWrite)).
							Get("/invoices/{id}/payments", deps.WorkspaceHandler.ListInvoiceCollections)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermSalesWrite, models.PermJournalWrite, models.PermInvoicesPayment, models.PermCashBookWrite)).
							Get("/invoices/{id}/pdf", deps.WorkspaceHandler.DownloadInvoicePDF)
						r.With(middleware.RequireAnyPermission(models.PermReportsView, models.PermCashBookWrite, models.PermJournalWrite, models.PermSalesWrite)).
							Get("/transactions", deps.WorkspaceHandler.ListTransactions)
						r.With(middleware.RequirePermission(models.PermReportsView)).
							Get("/reports/trial-balance", deps.WorkspaceHandler.GetTrialBalance)
						r.With(middleware.RequirePermission(models.PermReportsView)).
							Get("/reports/profit-and-loss", deps.WorkspaceHandler.GetProfitAndLoss)
						r.With(middleware.RequirePermission(models.PermReportsView)).
							Get("/reports/balance-sheet", deps.WorkspaceHandler.GetBalanceSheet)
						r.With(middleware.RequirePermission(models.PermReportsView)).
							Get("/reports/cash-flow", deps.WorkspaceHandler.GetCashFlow)
						r.With(middleware.RequirePermission(models.PermReportsView)).
							Get("/reports/ar-aging", deps.WorkspaceHandler.GetARAgingReport)
						r.With(middleware.RequireAnyPermission(models.PermBankReconcile, models.PermReportsView)).
							Get("/bank/reconciliation", deps.WorkspaceHandler.GetBankReconciliation)
						r.With(middleware.RequireAnyPermission(models.PermCashBookWrite, models.PermReportsView, models.PermJournalWrite)).
							Get("/daily-close", deps.WorkspaceHandler.GetDailyCloseSummary)
						r.With(middleware.RequireAnyPermission(models.PermCashBookWrite, models.PermReportsView, models.PermJournalWrite, models.PermPeriodClose, models.PermJournalApprove)).
							Get("/daily-opening", deps.WorkspaceHandler.GetDailyCashOpening)
						r.With(middleware.RequireAnyPermission(models.PermSalesWrite, models.PermJournalWrite, models.PermReportsView, models.PermInvoicesPayment, models.PermCashBookWrite)).
							Get("/sequences/next", deps.WorkspaceHandler.PeekNextDocumentNumber)
						r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin)).
							Get("/branch/capabilities", deps.WorkspaceHandler.GetBranchCapabilities)
						r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin, models.RoleAccountant)).
							Get("/workspace/settings", deps.WorkspaceHandler.GetWorkspaceSettings)
						if deps.WorkspaceLogoHandler != nil {
							r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin, models.RoleAccountant)).
								Get("/workspace/settings/logo", deps.WorkspaceLogoHandler.GetLogo)
						}
						r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin)).
							Get("/governance/policy", deps.WorkspaceHandler.GetGovernancePolicy)
						r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin)).
							Get("/governance/policy-requests", deps.WorkspaceHandler.ListPolicyChangeRequests)

						r.Group(func(r chi.Router) {
							if deps.SubscriptionChecker != nil {
								r.Use(middleware.RequireActiveSubscription(deps.SubscriptionChecker))
							}
							r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin)).
								Put("/branch/capabilities", deps.WorkspaceHandler.SaveBranchCapabilities)
							r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin)).
								Put("/workspace/settings", deps.WorkspaceHandler.UpdateWorkspaceSettings)
							if deps.WorkspaceLogoHandler != nil {
								r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin)).
									Put("/workspace/settings/logo", deps.WorkspaceLogoHandler.UploadLogo)
							}
							r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner, models.RoleBranchAdmin)).
								Delete("/branch/capabilities", deps.WorkspaceHandler.ResetBranchCapabilities)
							r.With(middleware.RequireRoles(models.RoleProductOwner, models.RoleFirmAdmin, models.RoleBusinessOwner)).
								Put("/governance/policy", deps.WorkspaceHandler.UpsertGovernancePolicy)
							r.With(middleware.RequireRoles(models.RoleBranchAdmin, models.RoleBusinessOwner, models.RoleFirmAdmin, models.RoleProductOwner)).
								Post("/governance/policy-requests", deps.WorkspaceHandler.CreatePolicyChangeRequest)
							r.With(middleware.RequireRoles(models.RoleBusinessOwner, models.RoleFirmAdmin, models.RoleProductOwner)).
								Post("/governance/policy-requests/{id}/approve", deps.WorkspaceHandler.ReviewPolicyChangeRequest("approved"))
							r.With(middleware.RequireRoles(models.RoleBusinessOwner, models.RoleFirmAdmin, models.RoleProductOwner)).
								Post("/governance/policy-requests/{id}/escalate", deps.WorkspaceHandler.ReviewPolicyChangeRequest("escalated_to_firm"))
							r.With(middleware.RequireRoles(models.RoleBusinessOwner, models.RoleFirmAdmin, models.RoleProductOwner)).
								Post("/governance/policy-requests/{id}/reject", deps.WorkspaceHandler.ReviewPolicyChangeRequest("rejected"))
							r.With(middleware.RequireAnyPermission(models.PermAccountsManage, models.PermJournalWrite)).
								Post("/accounts", deps.WorkspaceHandler.CreateAccount)
							r.With(middleware.RequireAnyPermission(models.PermAccountsManage, models.PermJournalWrite)).
								Patch("/accounts/{id}", deps.WorkspaceHandler.UpdateAccount)
							r.With(middleware.RequireAnyPermission(
								models.PermJournalWrite,
								models.PermCashBookWrite,
								models.PermSalesWrite,
								models.PermPettyCashManage,
								models.PermBankReconcile,
							)).Post("/transactions", deps.WorkspaceHandler.CreateTransaction)
							r.With(middleware.RequireAnyPermission(models.PermSalesWrite, models.PermCustomersManage, models.PermJournalWrite)).
								Post("/customers", deps.WorkspaceHandler.CreateCustomer)
							r.With(middleware.RequireAnyPermission(models.PermSalesWrite, models.PermCustomersManage, models.PermCustomersCredit, models.PermJournalWrite)).
								Patch("/customers/{id}", deps.WorkspaceHandler.UpdateCustomer)
							r.With(middleware.RequireAnyPermission(models.PermSalesWrite, models.PermJournalWrite, models.PermInvoicesPayment, models.PermCashBookWrite)).
								Post("/invoices", deps.WorkspaceHandler.CreateInvoice)
							r.With(middleware.RequireAnyPermission(models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment)).Post("/cheques", deps.WorkspaceHandler.ReceiveCheque)
							r.With(middleware.RequireAnyPermission(models.PermJournalWrite, models.PermCashBookWrite, models.PermSalesWrite, models.PermInvoicesPayment, models.PermBankReconcile)).Post("/cheques/{id}/{action}", deps.WorkspaceHandler.ActOnCheque)
							r.With(middleware.RequireAnyPermission(models.PermSalesWrite, models.PermJournalWrite, models.PermInvoicesPayment, models.PermCashBookWrite)).
								Post("/invoices/{id}/send", deps.WorkspaceHandler.SendInvoice)
							r.With(middleware.RequireAnyPermission(models.PermInvoicesCancel, models.PermSalesWrite, models.PermJournalWrite)).
								Post("/invoices/{id}/cancel", deps.WorkspaceHandler.CancelInvoice)
							if deps.InvoiceHandler != nil {
								r.With(middleware.RequireAnyPermission(models.PermInvoicesPayment, models.PermSalesWrite, models.PermCashBookWrite, models.PermJournalWrite)).
									Post("/invoices/{id}/payments", deps.InvoiceHandler.RecordPayment)
							}
							r.With(middleware.RequireAnyPermission(models.PermSuppliersManage, models.PermJournalWrite)).
								Post("/suppliers", deps.WorkspaceHandler.CreateSupplier)
							r.With(middleware.RequireAnyPermission(models.PermSuppliersManage, models.PermJournalWrite)).
								Patch("/suppliers/{id}", deps.WorkspaceHandler.UpdateSupplier)
							r.With(middleware.RequireAnyPermission(models.PermBillsWrite, models.PermJournalWrite)).
								Post("/bills", deps.WorkspaceHandler.CreateBill)
							r.With(middleware.RequireAnyPermission(models.PermBillsPay, models.PermJournalWrite, models.PermCashBookWrite)).
								Post("/bills/{id}/payments", deps.WorkspaceHandler.RecordBillPayment)
							r.With(middleware.RequireAnyPermission(models.PermBankStmtImport, models.PermBankReconcile)).
								Post("/bank/reconciliation/lines", deps.WorkspaceHandler.CreateBankStatementLines)
							r.With(middleware.RequirePermission(models.PermBankReconcile)).
								Post("/bank/reconciliation/lines/{id}/match", deps.WorkspaceHandler.MatchBankStatementLine(true))
							r.With(middleware.RequirePermission(models.PermBankReconcile)).
								Post("/bank/reconciliation/lines/{id}/unmatch", deps.WorkspaceHandler.MatchBankStatementLine(false))
							r.With(middleware.RequireAnyPermission(models.PermCashBookWrite, models.PermJournalWrite, models.PermPeriodClose)).
								Post("/daily-close", deps.WorkspaceHandler.SubmitDailyClose)
							r.With(middleware.RequireAnyPermission(models.PermCashBookWrite, models.PermJournalWrite, models.PermPeriodClose)).
								Post("/daily-opening", deps.WorkspaceHandler.SubmitDailyCashOpening)
							r.With(middleware.RequireAnyPermission(models.PermJournalApprove, models.PermPeriodClose)).
								Post("/daily-opening/{id}/approve", deps.WorkspaceHandler.ReviewDailyCashOpening(true))
							r.With(middleware.RequireAnyPermission(models.PermJournalApprove, models.PermPeriodClose)).
								Post("/daily-opening/{id}/reject", deps.WorkspaceHandler.ReviewDailyCashOpening(false))
							r.With(middleware.RequireAnyPermission(models.PermJournalApprove, models.PermPeriodClose)).
								Post("/daily-close/{id}/approve", deps.WorkspaceHandler.ApproveDailyClose)
							r.With(middleware.RequireAnyPermission(models.PermJournalApprove, models.PermPeriodClose)).
								Post("/daily-close/{id}/reject", deps.WorkspaceHandler.RejectDailyClose)
						})
					})
				}
			})
		}
	})

	return r
}
