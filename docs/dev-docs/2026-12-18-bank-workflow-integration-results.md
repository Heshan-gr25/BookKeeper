# Bank workflow integration execution record

Branch: `fix/integrate-bank-workflows`, based on develop `1496f41`.

Source contribution: Heshan Hasitha's PR #55, head `bdb6a2f885291f101a354c15b2250187959801c6`. Retains the contribution's bank provisioning, bank-side safeguards/setup guidance, payment-method routing and instrument UI, bank balance presentation, deterministic account-list ordering, specific errors, logging and dropdown-label intent. Integration is ported into current develop rather than replacing #56's files.

## Delivered compatibility work

- Bank membership uses stored purpose and active asset controls on both client and server. Rename does not reclassify an account or create another one.
- Method changes retain the chosen incoming/outgoing direction. Incoming cheques cannot select the incorrect anonymous Sales/AR route; a visible invoice-payment link leads to the existing supported collection path. Outgoing cheque payments retain instrument details.
- Blank journal references receive a unique server reference. Instrument details remain in descriptions; card suffixes and cheque numbers are not used as unique journal identifiers. A future structured instrument/cheque register is separate work.
- Optional request IDs serialize concurrent submissions per tenant. Identity includes actor and payload; exact retries return the original transaction, while changed payloads conflict. The current form retains an ID for an identical retry. Legacy clients omitting the optional ID retain existing non-idempotent compatibility behavior.
- Account and policy validation, uppercase transaction audit events, domain error responses and decimal governance thresholds are retained inside the transaction. Date and maximum amount validation happen before database submission.
- Bank dashboard balance is conditional on existing reports:view permission. Cashier access without that permission was not expanded; the cash-day card stays available instead. This safely defers the proposed new permission/endpoint decision. Full cash-flow report authorization is unchanged.
- Dropdowns display an unresolved selection explicitly instead of exposing an identifier or appearing empty. Existing workspace/admin control and motion tokens remain shared.

## Migration compatibility ruling

Use new migrations 050–052. Provisioning replaces existing same-named triggers transactionally and never removes accounts referenced by history. Provisioner execution is revoked from PUBLIC and serializes per tenant.

The configured shared database already contained a PR #55 bank-provisioning trigger, and goose version 047 was marked applied while `bill_payment_requests` and the bill accrual column were absent. This was a real numeric-version collision, not merely a hypothetical conflict on a fresh checkout. Migration 052 repairs missing drafting columns and supplier linkage by schema presence without changing migration history, fabricating document/journal links, or changing financial amounts. Missing old bill links remain explicitly unresolved.

## Verification

- Watched initial routing tests fail for the missing implementation; routing and actual selector callback/option tests now pass.
- Full frontend suite: 167 tests across 25 files pass. Type-check passes. Lint reports no errors, with 298 warnings and 42 informational diagnostics in the existing codebase.
- Full backend tests and vet pass with isolated PostgreSQL owner/runtime connections. New tests cover concurrent retries, changed payload conflict, repeated-card references, renamed bank assets, inactive/non-bank rejection, bank report balance agreement, new branch provisioning, repeat provisioning, restricted-role trigger execution and denial of arbitrary direct provisioner calls.
- Fresh migrations through 051 passed; 052 also passed against a reproduced legacy schema gap. Full tests pass after repair. Regressions replay provisioning against installed triggers, remove both collided schemas inside a rolled-back test transaction, and verify that the forward repair restores them and runs idempotently.
- Production Docker images build successfully. Final stack startup and route smoke checks are recorded in the delivery response.
- No database reset or financial test fixtures were sent to business records. The separate disposable test database contains all regression fixtures. Startup migrations add setup/schema only.

## Deferred deliberately

Full uncleared cheque receipt/deposit/clearance/bounce accounting, outgoing cheque lifecycle expansion, structured instrument storage and the proposed narrow cashier balance permission remain separate decisions. Existing invoice cheque payments retain their established explicit bank-posting contract. This work must not be described as a delivered cheque register.

PR #55 is unchanged and unmerged. No commit/push/merge is part of this develop-and-test step. The independent AGENTS.md edit is preserved.
