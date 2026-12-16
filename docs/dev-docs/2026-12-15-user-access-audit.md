# BookKeeper user access audit

15 December 2026 · Local working tree on fix/auth-workflow-alignment

**Release recommendation — hold for access corrections.** Start with financial reads, then correct role-specific loading, approval scope, and user lifecycle consistency. The main gaps are within an assigned organization. These results do not establish a cross-firm data leak.

## Follow-up verification on 16 December 2026

The matrix and findings below describe the earlier build. This follow-up records the changes tested on local PostgreSQL at migration 021. The browser and API run used a non-owner application role. Neon and Docker were inaccessible from the test session.

- A user has one primary assignment. Firm Admin belongs to a firm, Business Owner to a business, and Branch Admin, Accountant, Cashier, Salesperson and Viewer to a branch. A manager can only move a lower-ranked user within their hierarchy and to another lower-ranked role. A move replaces the current assignment and invalidates existing invitations. Repair legacy mismatches explicitly in the admin drawer.
- New user creation and moves check for a duplicate email within the destination firm. An ambiguous login or recovery lookup fails closed. Distinct firms can reuse the same email. Existing duplicates need explicit correction.
- Invited users start pending. Mail delivery runs after commit. Pending users with invalidated or expired links need a replacement. The local test had mail disabled and returned a manual link.
- Cashier and Salesperson received HTTP 403 for accounts, journals and payment history. Cashier received three cash transactions. Salesperson received three invoices and zero sales transactions. The fixture had no sales-book transaction. Payment history and receipt access use subscription management permission. Branch Admin cannot change account status or approve their own submission.
- Firm Admin and Business Owner each saw the seeded approval when selecting its branch. The branch context is checked before subscription enforcement. Automated tests cover out-of-scope branches, duplicate identity lookup, suspension, stale invitations, promotion and rollback after a failed audit write.
- Non-owner API checks created a business and branch, created a pending Viewer, promoted them to Business Owner and read back the new assignment and replacement-required state. A submitted branch payment was read back as pending. Unrelated accounting previews are still local only.

Go passed 59 top-level tests with one Unix-only skip. Web passed 64 tests, TypeScript and production build. All eight roles signed in. The platform session initially attempted a refresh without a cookie and received 401 before successful login. This run did not verify live email, a receipt upload, every concurrent write or every database table.

## What was checked

Eight separate Chromium sessions signed in against the local production web build and Go API. Each session used its own role. The API used a non-owner role on a newly seeded PostgreSQL database at migration 021. Each role requested 13 standard read operations. No live accounts, Neon records, or external mail were used. The existing suites passed 59 Go tests and 64 web tests. One Unix-only test skipped on Windows. TypeScript passed.

The review covers user management, invitations, status, roles, moves, login and reset, approval and audit access, billing, workspace visibility, and the differences between the UI and API. Mutations were assessed through existing automated tests and source review. This run did not execute every write path or combinations of concurrent edits. The role fixture has one firm, one business and one branch. Add two sibling organizations at each level before treating this as proof of complete isolation.

## Observed read matrix

Each value is the HTTP status. Parentheses show the number of items in the first array returned, including zero for an empty array. A 200 does not guarantee the contents match policy. A 403 can reflect either permissions or a subscription feature. Each path is relative to /api/v1/.

| Read | Product Owner | Firm Admin | Business Owner | Branch Admin | Accountant | Cashier | Salesperson | Viewer |
|---|---|---|---|---|---|---|---|---|
| tenants | 200(4) | 200(3) | 200(2) | 200(1) | 200(1) | 200(1) | 200(1) | 200(1) |
| users | 200(1) | 200(7) | 200(6) | 200(5) | 403 | 403 | 403 | 403 |
| admin/users | 200(8) | 403 | 403 | 403 | 403 | 403 | 403 | 403 |
| accounts | 200(0) | 200(0) | 200(0) | 200(10) | 200(10) | 200(10) | 200(10) | 200(10) |
| customers | 200(0) | 200(3) | 200(0) | 200(3) | 200(3) | 403 | 200(3) | 200(3) |
| invoices | 200(0) | 200(0) | 200(0) | 200(3) | 200(3) | 403 | 200(3) | 200(3) |
| journals | 200(0) | 200(0) | 200(0) | 200(4) | 200(4) | 403 | 403 | 200(4) |
| transactions | 200(0) | 200(0) | 200(0) | 200(4) | 200(4) | 200(4) | 200(4) | 200(4) |
| approvals | 403 | 200(0) | 200(0) | 200(1) | 200(1) | 403 | 403 | 403 |
| audit-logs | 200(8) | 200(7) | 200(6) | 200(5) | 200(5) | 403 | 403 | 200(5) |
| subscriptions/current | 404 | 200 | 404 | 200 | 200 | 200 | 200 | 200 |
| subscriptions/payments | 200(0) | 200(2) | 200(0) | 200(1) | 200(1) | 200(1) | 200(1) | 200(1) |
| auth/memberships | 200(1) | 200(1) | 200(1) | 200(1) | 200(1) | 200(1) | 200(1) | 200(1) |

## High priority findings

1. **Cash and sales roles receive general financial records.** Observed. Each received the same counts as Branch Admin, 10 accounts and 4 transactions. The repository filters these lists by tenant, with no role-specific book filter. The account projection includes opening balances. Provide dedicated role-limited projections and verify allowed record types and amounts with mixed cash, bank, sales and petty cash fixtures. See backend/internal/api/router.go and backend/internal/repository/workspace_repo.go, ListAccounts and ListTransactions.
2. **Journal list and detail have different access rules.** Code review. Cashier and Salesperson were denied the list. The detail handler receives a tenant and record ID without the list permission check. Share a single journal-read policy across list and detail and test it for all roles. See backend/internal/api/router.go and backend/internal/api/handler/journal_handler.go, GetByID.
3. **Payment history is visible to every branch role.** Observed. All five branch roles received one payment. Receipt lookup checks ownership hierarchy without a billing permission check. Decide which roles need financial history. Keep the minimal subscription state needed for read-only banners separate from payment data and receipts. See backend/internal/api/router.go and backend/internal/service/subscription_service.go, ListPayments and CanAccessReceipt. No receipt contents were downloaded.
4. **Login and recovery can select an ambiguous identity.** Code review. The schema permits the same email in different tenants, but FindUserByEmailInHierarchy searches the whole tree and returns one match without disambiguation. Login and password recovery use this lookup. Decide between firm-wide uniqueness and explicit organization selection. Test duplicate emails under sibling branches and independent firms. See backend/internal/database/migrations/001_init_auth_and_tenants.sql and backend/internal/repository/auth_repo.go.
5. **Assignment checks are inconsistent across the invitation lifecycle.** Code review. Creation and reassignment validate the target level. IssueInvitation and AcceptInvitation check account state without equivalent role-to-level or active-ancestor checks. An old mismatched user can complete activation and then be refused a session. Enforce the same checks before sending and accepting. Flag legacy mismatches for deliberate reassignment. Never infer a destination from the first available child. See backend/internal/service/auth_service.go and backend/internal/repository/auth_repo.go.

## Workflow and consistency findings

6. **Two roles lose live dashboard data.** Observed. Cashier startup received 403 for customers, invoices and journals. Salesperson received 403 for journals. In web/components/app-dashboard.tsx, hydrateLiveWorkspace groups them in Promise.all and returns before applying any successful datasets. Only request authorized data, preserve independent results, and test that the actual cash and sales rows render. Cashier navigation includes Invoices even though the invoice list is denied. Resolve cash-sale workflow needs without granting general sales access.
7. **Approvals do not follow the organization tree.** Observed. Branch Admin and Accountant saw one item. Firm Admin and Business Owner saw zero. The handler passes the current tenant ID and the repository uses exact tenant equality. The Firm Admin navigation also omits the queue. If managers approve branch work, implement a verified branch selector and apply branch entitlement and write checks to each decision. Test sibling exclusion. See backend/internal/api/handler/approval_handler.go, backend/internal/repository/approval_repo.go and web/features/workspace/dashboard-config.ts.
8. **Displayed and enforced subscription scope differ.** Observed. The current endpoint returned 404 while the parent firm and branch returned 200. The client maps 404 to no plan, while write enforcement uses GetEffectiveByTenant to inherit the closest ancestor plan. A missing direct plan does not establish a write denial. Align the displayed entitlement state with the effective plan without disclosing billing details. No actual Business Owner write was attempted in this run. See backend/internal/service/subscription_service.go and backend/internal/middleware/subscription.go.
9. **Branch Admin status controls disagree with the API.** Code review. The workspace offers activation and deactivation for lower-ranked users, but UpdateUserStatus rejects both for Branch Admin. The written role description forbids deactivation while the matrix permits it. Preserve denial until resolved. See web/components/workspace/firm-users-panel.tsx, backend/internal/service/auth_service.go and docs/02.Workflows-and-Design/User-Roles-and-Permissions.md.
10. **Pending status and invitation validity can diverge.** Code review. Changing role, tenant or password clears the invitation hash, while pending status can remain. Pending is presented as awaiting acceptance even if the invitation is expired or invalidated. Expose valid, expired and replacement-required states without returning tokens. See migration 020_user_invitations.sql and both user detail panels.
11. **Create and invite are separate operations.** Code review. Both drawers create an active account with a generated password before requesting an invitation. A second-request failure can leave an active account where pending was intended. Create pending state and the invitation together, then deliver after commit. Preserve manual link recovery. See web/components/invite-user.tsx and the two create forms.
12. **Recent moves and role changes have mixed lifecycle behavior.** Code review. The effective membership list reads only the primary user assignment despite migration 015 supporting multiple memberships. Role editing only allows roles of the existing level. This matches the requested single-assignment model but leaves no atomic promotion between levels. Document the single-assignment rule and design a combined role-and-destination change if promotions are needed. Never temporarily expand scope during a move.
13. **Administration and audit writes can disagree.** Code review. Several operations commit changes before recording audit events. TenantInspectHandler.UpdateTenantStatus ignores audit failures. AdminResetUserPassword logs under the actor tenant, unlike the scoped reset path. Persist the change and audit event together and verify actor, target, and visibility from the affected organization. See backend/internal/api/handler/tenant_inspect_handler.go and backend/internal/service/auth_service.go.
14. **Some workspace actions remain previews.** Code review. The generic workflow handler adds rows to local state and explicitly reports a preview. Verify business creation, branch creation and payment recording from the workspace by reloading after each save. Distinguish these from the separate backoffice APIs. See web/components/app-dashboard.tsx, addWorkflowRow and the workflow submission handler.
15. **Self-approval policy differs from the original role guide.** Code review. Section 2.3 allows Branch Admin self-approval. Both the queue UI and approval service reserve it for Product Owner and Firm Admin. Retain the existing stricter rule until the business owner confirms the policy. See web/app/(dashboard)/approvals/page.tsx and backend/internal/service/approval_service.go.

## Controls that worked

- All eight roles authenticated. Only Product Owner received the platform user list. Firm, business and branch user lists contained 7, 6 and 5 users respectively. The four non-management roles were denied user lists.
- Users had one effective membership each. The seeded hierarchy returned 3, 2 and 1 nodes for firm, business and branch users. Business Owner saw the business dashboard without firm billing controls.
- Cashier, Salesperson and Viewer were denied the approval queue. Cashier and Salesperson were denied audit logs.
- Existing tests cover incorrect assignment levels, stale identities, invitation reuse, and several journal state and subscription checks. These controls do not settle the policy conflicts above.

## Recommended acceptance checks

Use a two-firm fixture with two businesses and two branches per business. For each role compare the visible actions, API decision, actual database change, and audit entry. Include suspended ancestors, expired subscriptions, duplicate email addresses, canceled or replaced invitations, and role changes while signed in. Re-run with the deployed non-owner database role before release.

