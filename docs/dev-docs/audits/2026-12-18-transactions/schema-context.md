# Schema and boundary context

Baseline: `5f80b0beec57f684513d028f39ef90acf2a8cddc`, merged PR #54, migration 045. This is the context phase, separate from findings. No application code edits or live financial writes.

## Persistence map

`007_accounting_core.sql` defines posting accounts, chart accounts, four books, journal headers and lines. Accounts have an independent undated opening_balance field (L26); the journal is the posted movement ledger. Journal and line parent/account relationships use tenant-qualified foreign keys (L83-L85, L100-L101). Noncancelled nonempty journal references are unique per tenant (L87). Monetary columns are PostgreSQL numeric(15,2), line amounts are positive and directions constrained (L96-L97).

`008_customers_invoices_transactions.sql` defines invoices and transaction wrappers. Transactions point to journals but there is no uniqueness requirement on journal linkage; the register now deduplicates wrappers. Wrappers do not themselves establish ledger effects. `022_invoice_payment_requests.sql` has one request per journal and tenant-qualified references. `030_suppliers_and_bills.sql` stores a mutable paid_amount directly on bills; it has no equivalent payment-request ledger. `034_bank_reconciliation.sql` matches statement rows to transaction wrappers via nullable FK with no partial unique match constraint. `042` creates daily physical counts, protects confirmed count edits and applies strict tenant RLS. `045` links an optional funding journal with a tenant-qualified FK.

## `assert_journal_entry_balanced` — migration 007 L111-L139

Purpose: final database guard for a journal entering pending approval, approved, or posted states. Inputs are trusted trigger row events and current transaction data; headers and lines may be inserted within one transaction. Deferred constraints run on header insert/state update and line changes. It reads the entry state, sums exact debit/credit numeric amounts, and requires at least two balanced lines for controlled states. Drafts can remain incomplete at schema level, while the application model (`models/accounting.go:154`) requires balanced positive exact-cent lines at creation. The unique tenant-qualified FKs constrain referenced accounts and headers. No external calls.

## Posted immutability — migrations 007, 023, 041

The original mutation function rejects changes to posted headers or their old line parent; 023 corrects header deletion trigger placement. Migration 041 adds a guard against inserting/moving lines into a posted destination. Existing posted entries require reversing journals through the application. This audit did not attempt hostile direct-SQL concurrency between header posting and line mutation, so no verdict is made about that race. Actor FKs are not uniformly tenant-qualified across old schema; principal application paths derive actor identity from auth, with the bill payment exception documented separately.

## `DB.WithTenantTx` — connection.go L128-L150

Inputs: tenant UUID from authenticated middleware via handler/service; callback SQL. It begins a transaction, calls transaction-local set_config('app.tenant_id', tenant, true), executes the callback, commits on success, and rolls back otherwise. Nested operations may reuse the existing operation transaction via db.begin. Ordinary financial repositories depend on this wrapper for RLS state and atomicity. `BeginIdentityTx` separately sets identity_access for explicitly authorized hierarchy/identity operations. Passing a tenant supplied directly by an unauthenticated request is not the financial API contract.

## Runtime grants and policies

Migration 025 grants bookkeeper_app access to current and future tables, revoking mutation of the migration version table. Migration 026 removes no-context bypasses and forces RLS on older core tables. Later migration 041 creates policies only where missing, but those new policies permit NULL/empty tenant context. `daily_cash_openings` independently uses a strict policy in migration 042. Whether any accessible API reaches an unscoped query on later tables is a separate caller question; a runtime SQL boundary probe is recorded in evidence.md. No unauthenticated or HTTP cross-tenant exploit is inferred from the SQL policy result.

## Coverage limits

Read complete accounting schema/trigger definitions (007,023,041), grants (025), core RLS hardening (026), opening schema (042,044,045), receipt linkage (022), supplier bill schema (030), bank matching schema (034), journal model invariants and tenant transaction wrapper. Relevant later migrations were searched for overriding constraints/policies. No production penetration test, exhaustive PostgreSQL race proof, historic dataset reconciliation, or visual browser session was performed. These are limits of an audit, not clean verdicts.
