# Accounting audit remediation

## Confirmed counter-entry policy (2026-12-17)

The owner confirmed that counter staff may enter Cash, Sales, and Bank
transactions. Effective permissions govern book access; role names provide
defaults rather than overriding an explicit book choice. `cashbook:write` or
`invoices:payment` grants counter entry across these three books. Petty Cash
continues to require its own permission or `journal:write`. Inactive books
remain unavailable. Entry access does not grant journal approval, posting,
statement import, or reconciliation permission.

Business Owner navigation includes Announcements and Business settings;
firm/business creation and subscription administration remain outside this
role's navigation. This resolves stale frontend test expectations without
changing production authorization.

## Integration prerequisite

Latest develop commit `743a10e` has failing Frontend CI: two stale book-scope
expectations and one stale Business Owner navigation expectation. Backend CI
passed. The repository workflow requires this focused baseline PR to be
reviewed and integrated before dependent accounting implementation begins.

## Remaining accounting implementation

- Supply atomic audit events to generated approval submissions.
- Generate unique bill-payment journal references.
- Unify receipt/payment reservations and settlement at posting.
- Reject missing posting configuration before operational mutations.
- Define balanced, dated opening balances consistently in reports and cash close.
- Centralize outgoing, period-lock and cash-close controls at posting.
- Prevent closing days with unresolved entries and concurrent postings.
- Configure explicit control accounts instead of name-based fallbacks.
- Persist transaction intent, customer/invoice allocation and instrument metadata.
- Carry the authenticated actor into generated journals and audit events.
- Replace floating point financial logic and reject unsupported precision.
- Connect reconciliation selection; validate signed movement; enforce match uniqueness.
- Align reversal permission checks and include payment reversals in AR aging.
- Resolve original lifecycle contradictions in active development guidance.
- Add database-backed regression, concurrency and rollback coverage.

Financial choices needing concrete design include opening balance migration,
control-account mapping for existing branches, reversal allocation, and whether
split reconciliation is supported. Preserve posted records during remediation.
