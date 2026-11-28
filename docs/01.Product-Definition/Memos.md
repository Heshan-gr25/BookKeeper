# Book-Keeper: Key Design Memos

## M1: Debit/Credit Validation

**Rule:** Every transaction must satisfy $\sum Dr = \sum Cr$ before persistence.

**Implementation:**
- Aggregate Root pattern: Transaction Header aggregates all line items
- Validation at application layer (model invariants)
- Database-level CHECK constraint as final guard
- Reject unbalanced payloads immediately with clear error

## M2: Immutable Ledger

**Rule:** Never UPDATE or DELETE posted journal entries.

**Implementation:**
- Append-only ledger design
- Corrections via Reversing Entries
- Adjustments via separate Adjusting Journal Entries
- Period Locking prevents back-dating to closed periods

## M3: Multi-Tenant Isolation

**Rule:** Every table must have `tenant_id` discriminator.

**Implementation:**
- PostgreSQL Row-Level Security (RLS) enabled
- Middleware interceptors inject tenant filters automatically
- All ORM queries include `WHERE tenant_id = ?`
- No cross-tenant data leaks possible

## M4: Journal Entry Lifecycle

**States:** Draft → Pending Approval → Approved → Posted

**Rules:**
- Only `Posted` state entries affect GL balances
- Unapproved transactions have zero financial impact
- Draft entries can be edited without audit trail
- Posted entries cannot be modified

## M5: Password Security

**Rule:** Never expose or store plaintext passwords.

**Implementation:**
- bcrypt hashing with cost factor 12
- No password visibility in any admin interface
- Secure password reset flow via OTP/email
- OAuth 2.0 for SSO integration

## M6: Chart of Accounts Hierarchy

**Pattern:** Adjacency List + Closure Table

**Benefits:**
- Instant roll-up of sub-accounts
- No recursive CTEs needed
- Fast balance sheet generation
- System accounts locked via `is_system = true`