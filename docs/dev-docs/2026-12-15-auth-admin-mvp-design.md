# Authentication and Admin MVP Completion Design

## Intent

Complete and verify the existing authentication, RBAC, user, tenant hierarchy,
approval, audit, and subscription MVP across the Go API and Next.js application,
with particular attention to the Product Owner backoffice. Enforce tenant RLS
with a non-superuser application database role and a separate migration role.
The goal is a reliable, tenant-safe release candidate, not a rewrite or a broad
accounting feature expansion.

## Current state

- Authentication, MFA/session handling, password reset/change, role-based
  middleware, tenant hierarchy APIs, journal approvals, audit log listing/export,
  subscription plans/payments, and several `/admin` screens already exist.
- The backend test suite, `go vet`, frontend test suite (44 tests), type-check,
  and production build pass on the current checkout. Frontend lint exits
  successfully with existing warnings. The API health endpoint and `/admin`
  return HTTP 200. No end-to-end browser coverage was found in `web/tests/`.
- Project guidance describes Next.js 14, while `web/package.json` currently
  pins Next.js 16.5.1. This work follows the checked-in package manifest and
  does not change framework versions.
- The existing RBAC coverage analysis documents missing explicit permission
  checks on some reads and fail-open RLS policies when tenant context is absent.
- Local PostgreSQL defaults to the `bookkeeper` superuser, and the same
  `DATABASE_URL` is used by runtime code and Goose. PostgreSQL superusers bypass
  RLS, so policy changes alone cannot enforce tenant isolation.
- The workspace maps `business_owner` to the Firm Administrator presentation.
- The Product Owner backoffice can inspect the Firm → Business → Branch tree and
  manage Firm records, but does not offer a complete business/branch
  create-and-edit workflow.
- User creation and administrative account actions exist; the workspace
  "Invite user" action is a preview and there is no backend invitation lifecycle
  or delivery.
- Approval state is journal-only by design. Subscription expiry is already
  intended to provide read-only access.
- The current checkout contains pre-existing local documentation changes and is
  on the open auth-workflow branch. This work must not overwrite those changes
  or silently expand PR #33.

## Goals

1. Make backend authorization enforce the documented role and tenant boundaries,
   including negative cases for reads and mutations.
2. Make RLS fail closed for tenant-scoped data when tenant context is missing,
   using a non-superuser runtime database role and a separate privileged
   migration connection; keep Product Owner operations explicit and functional.
3. Keep frontend role labels/actions aligned with the backend role model.
4. Give Product Owner administrators usable Firm, Business, Branch, and user
   lifecycle controls through the backoffice, reusing existing API operations
   where safe.
5. Make invitation and account activation usable end to end through
   administrator-generated, single-use links, without requiring an email
   provider.
6. Preserve journal-only approval behavior and ensure approval, audit, and
   subscription outcomes remain consistent across API and UI.
7. Surface database and audit-write failures in admin operations instead of
   returning success-shaped empty data.
8. Add focused backend and frontend regression tests, then role-based
   end-to-end coverage for the supported MVP workflows.

## Non-goals

- Rebuild authentication, the backoffice, or the subscription platform.
- Keep using a PostgreSQL superuser or table-owner connection for API runtime
  queries, or claim RLS enforcement based only on policy text.
- Expand approvals to invoices or other entity types without a separate product
  decision.
- Change accounting rules, journal state transitions, or subscription pricing
  and entitlement policy.
- Implement unrelated accounting modules, reporting, inventory, bank feeds, or
  mobile applications.
- Merge or push directly to `develop`, bypass PR review, or modify the existing
  dirty checkout as an integration shortcut.
- Edit frozen specification documents under `docs/01.*`–`docs/06.*`.

## Approaches considered

1. **Phased release-focused completion (recommended).** Close authorization,
   tenant-isolation, role-display, and admin error/audit reliability gaps first;
   then finish admin hierarchy/user lifecycle workflows and end-to-end role
   validation. This keeps risky security changes reviewable and preserves
   existing approval and subscription contracts.
2. **One broad feature expansion.** Redesign all seven areas together, possibly
   including active multi-branch session switching and approvals for additional
   record types. This creates a larger regression surface and forces unresolved
   authorization/product-policy decisions into one release.
3. **Report only.** Deliver an audit without implementation. This does not meet
   the request to develop the MVP.

The user selected the phased release-focused approach.

## Scope and phases

### Phase 1 — access control and operational reliability

- Separate migration and runtime database connections. Run Goose with the
  privileged migration URL; run API queries as a non-superuser, non-owner role
  with only required grants. Provision local roles without embedding production
  credentials in migrations or source.
- Inventory every direct pool query against an RLS-protected table. Move
  tenant-scoped work into tenant transactions and route global authentication
  or Product Owner operations through explicit, narrowly scoped data-access
  paths; a missing `app.tenant_id` must deny access.
- Test RLS using the actual non-superuser runtime role, including unscoped,
  mismatched-tenant, and authorized platform-operation cases.
- Establish an explicit route-to-permission matrix for authentication,
  hierarchy, user, approval, audit, and subscription reads/writes. Add allow and
  deny tests for roles and tenant relationships; backend authorization remains
  authoritative.
- Tighten tenant RLS policies so missing tenant context does not grant access.
  Keep platform-wide administration explicit rather than depending on an
  unscoped tenant policy.
- Correct the `business_owner` UI role label and navigation/actions without
  changing its server-side permissions.
- Fix admin health/security/settings code paths that suppress database or audit
  errors. A failed critical audit write must not be reported as a successful
  state change; use a transaction where the existing data-access pattern
  supports atomicity.
- Verify expired-subscription writes remain blocked while renewal and billing
  routes remain usable.

### Phase 2 — complete Product Owner operations

- Complete Business and Branch create/edit/status workflows in the backoffice,
  using the existing Firm → Business → Branch rules and tenant-scoped API
  authorization.
- Complete user lifecycle UX (create, role/status management, reset, and
  invitation/activation) without exposing passwords or long-lived credentials.
  An authorized administrator creates a pending invitation, copies the
  single-use link, and shares it out of band. The invitee sets their own
  password; the link expires after seven days, can be revoked, and can be
  replaced by resending. Persist only a hash of the invitation token, return
  the raw link only at creation/resend, and never write it to logs.
- Keep user and tenant mutations auditable and invalidate affected UI queries
  after successful changes.
- Preserve journal-only approvals. Improve missing queue or transition UI only
  where current backend contracts already support it; do not introduce approval
  authority overrides in the backoffice.
- Keep the existing subscription plan, payment verification, renewal, and
  read-only expiry behavior; fix only verified frontend/backend parity defects.

### Phase 3 — end-to-end verification

- Cover Product Owner, Firm Admin, Business Owner, Branch Admin, Accountant,
  Cashier, Salesperson, and Viewer paths where supported.
- Verify cross-firm/business/branch isolation, role escalation denials,
  self-approval rules, posted-journal immutability, audit attribution, and
  subscription expiry behavior.
- Run backend tests and vet, frontend tests/type-check/lint/build, browser
  end-to-end tests, and the local Docker smoke checks. Report pre-existing lint
  warnings separately.

## Constraints and design boundaries

- Use the existing Go/Chi, PostgreSQL/pgx, Goose, Next.js 16.5.1 (as pinned in
  `web/package.json`), React Query, and shared UI patterns.
- Use a privileged migration connection for Goose and a non-superuser,
  non-owner connection for API runtime queries. Production credentials remain
  external secrets; local defaults are development-only.
- Use the role ranks, permissions, and hierarchy rules already recorded in
  `docs/dev-docs/auth-workflow-contracts.md` and implemented in
  `backend/internal/models/auth.go` as the authorization baseline; add a
  route-level matrix and tests rather than inventing new role capabilities.
- Keep tenant identity derived from authenticated context; never trust a
  client-provided `tenant_id` as authorization.
- Keep Product Owner platform access behind explicitly Product Owner-authorized
  admin operations and a platform-scoped data-access path. A missing tenant
  context must never itself grant cross-tenant access. Platform-wide access
  markers are set only inside trusted server-side transactions, never from
  request data.
- Preserve tenant statuses `active`, `inactive`, and `suspended`; do not add
  hard deletion or cascade status updates. Access identity validation already
  rejects a user when any tenant ancestor is not active.
- Preserve immediate refresh-session revocation on user deactivation and role
  change, and forced password change on administrative reset. Make these
  security updates fail explicitly and atomically; do not ignore session
  revocation failures.
- Treat audit persistence as part of critical state changes. Where state and
  audit share a database, commit them in the same transaction so an audit
  failure cannot leave a successful unaudited mutation.
- Preserve documented token lifetimes, refresh-cookie scope, uppercase audit
  actions, balanced/immutable journal rules, 402 expired-subscription behavior,
  and 403 permission/entitlement behavior.
- Preserve the subscription contract: expired or inactive plans leave ordinary
  tenant access read-only, while documented renewal/payment review routes and
  Product Owner administration remain available.
- Keep tests in `backend/tests/` and `web/tests/`.
- Update active development documentation only; record any remaining
  spec/implementation gap in `docs/dev-docs/spec-vs-implementation.md`.
- Implement on a clean, isolated branch/worktree from the latest
  `origin/develop`, leaving the current dirty checkout and PR branch intact.
  Do not push or merge until requested and required review/checks are complete.
- Rebuild and restart the web container after frontend changes.

## Decisions made

- **Invitation delivery:** The user selected admin-generated, single-use
  invitation links shared out of band. Do not add an email provider. Use a
  seven-day expiry, allow revocation and replacement, and expose the raw link
  only once on creation/resend. Hash stored tokens and exclude raw links from
  logs and audit metadata. The invitee sets their password before the account
  becomes active. These expiry and token-handling details are implementation
  calls for a secure, provider-independent MVP.

## Decisions left to the builder

- Choose the smallest compatible way to represent permission availability in
  frontend controls; the server remains the enforcement source.
- Reuse existing service/repository helpers and routes instead of duplicating
  behavior.
- Do not expand authorization semantics or approval scope without surfacing the
  concrete conflict for approval.

## Acceptance criteria

- Unauthenticated, unauthorized-role, cross-tenant, and missing-tenant-context
  requests are denied by backend checks and tenant-scoped RLS.
- The running API uses a non-superuser, non-owner PostgreSQL role; integration
  tests demonstrate that RLS denies unscoped and cross-tenant access and permits
  only explicitly authorized platform operations.
- Each supported role sees its correct name and permitted actions in the
  workspace and backoffice; hiding a UI control is never the only authorization.
- Product Owner can manage supported Firm/Business/Branch and user lifecycle
  tasks through `/admin`, including creating, revoking, and replacing
  invitations; invitees can activate accounts using a valid link. Mutations
  surface failures and write corresponding audit events.
- Approval queue state remains consistent with journal state; only posted
  journals affect the GL, and posted journals remain immutable.
- Subscription expiry remains read-only for tenant mutations; authorized
  renewal/payment routes remain available.
- Focused regression tests and role-based end-to-end checks pass, along with
  required backend and frontend validation.
