# Customer cheque operations

Owner: Codex. Branch: feature/customer-cheque-operations, created from freshly fetched origin/develop. Existing unfinished voucher work is preserved without commits.

Confirmed rules: block clearance if mandatory approval cannot be completed on the subscription. Receipt/deposit remain usable. Bank/journal managers may correct undeposited identity/date/notes or reopen cancelled instruments with a required reason and immutable history; amount, invoice and customer never change. Reopening rechecks collection availability.

Plan: enrich register/detail and audit events; add dated workflow views and summaries; searchable paginated issued-invoice/bank selectors; approval-plan rollback guard; audited correction/reopen; tenant-safe receipt/deposit PDFs, evidence uploads and CSV export; tests, final review and full Docker rebuild. No multi-invoice allocation, outgoing register or automatic bank clearance.

Implemented behavior:

- Register cards show all, ready-to-deposit, post-dated, awaiting-clearance, awaiting-posting/reversal and dishonoured counts. Card amounts are filtered by invoice/search/receipt-date range; selecting a card applies its workflow view. Status remains a separate filter. Oldest deposits and nearest cheque dates are shown first in operational views.
- Details show issuing and receiving bank, amounts/dates, current journal and approval state, rejection reason, next responsible action, actor-attributed history, prior correction values and historical journal links. Invoice-scoped navigation no longer opens a receive dialog automatically.
- Invoice and bank selectors search and paginate on the server. Invoice eligibility and active bank purpose/type are filtered before pagination.
- Clearance/reversal creation attempts direct posting under existing governance. If approval is required but unavailable on the plan, the entire transaction rolls back with an explanation. Receipt/deposit remain available. Feature availability for dishonour is resolved independently of any unlocked preliminary state.
- Corrections are bank/journal-manager-only and restricted to received/undeposited instruments. Amount, invoice and customer are fixed. Reasons and before/after values remain in immutable events. Cancelled cheques may be reopened only if invoice status and remaining collection availability permit another reservation.
- Detail documents include a printable cheque-received acknowledgment and, after deposit, a deposit record. They do not claim cleared funds or replace a bank-issued slip. PDF and evidence reads are tenant-scoped and audited.
- Evidence supports PDF, PNG and JPEG, at most 5 MiB per file, 10 files per cheque, and 4096 pixels per image side / 4 million pixels. Media types are inferred, extensions normalized, Unicode filenames preserved, and immutable metadata stored in migration 058. Evidence is stored through ReceiptStore beneath the persistent cheque-evidence directory; no public object key is exposed. Rejected metadata writes clean up uploaded objects.
- CSV exports follow current filters, exclude pagination and support up to 10,000 records. Larger exports require narrower filters. Spreadsheet formula prefixes are escaped. Folder downloads retain their file extension when numbering duplicates.

Verification ledger:

- Confirmed both product rules with the user before implementation.
- Existing and new PostgreSQL tests exercise lifecycle, concurrent reservations, financial rollback on plan conflicts, correction replay/history, reopening overcollection protection, evidence bounds/cleanup, runtime role/RLS and cross-tenant access.
- Reviewer findings: unlocked-state feature-check race and byte-truncated Unicode filename. Added failing regressions, then fixed both.
- Frontend suite: 35 files / 221 tests passed; TypeScript and production builds passed.
- Full backend integration run initially found a test-role NOINHERIT setup issue, corrected only in the disposable local cluster. Parallel packages then contended in the existing schema-repair test; final run serializes packages against that database.
- Docker full stack rebuilt. API health and /cheques return 200. Unauthenticated cheque PDF/export endpoints return 401. Backend and Redis are healthy; web is running.
- Signed-in visual acceptance remains pending because browser automation is unavailable in this session. No commits, pushes or merges performed.


Final verification: `go test -p 1 -count=1 ./tests/...` passed against the isolated
owner/runtime database, and `go vet ./...` passed. The serialized run avoids
concurrent packages contending in the schema-repair integration test. Frontend:
221 tests passed, TypeScript passed and production build passed. The full Docker
stack was rebuilt with migration 058; backend/Redis healthy and web running.
No original specification docs were changed. Existing voucher work is preserved.

## UI alignment follow-up

Standardized summary-card label/count/amount rows and equal card heights; grouped
search/status/date/clear filters into one responsive aligned grid; top-aligned
register/history cells with scroll contained inside their cards; consistent action
sizes, labelled detail values, paired document buttons, file-upload fields and
form spacing. Changes are confined to cheque components. Live browser access host
is unavailable, so this pass uses code inspection, type checks and production
build verification rather than claiming a rendered visual scan.

### Stale embedded view follow-up

The user's screenshot still contained the previous placeholder and no Search/Status
labels. Direct HTTP checks against localhost, IPv4 and IPv6 confirmed current
JavaScript contained the new labels/grid and no old placeholder. The static page
HTML was served with `s-maxage=31536000`. The cheque page now awaits request-time
searchParams in its server page, preserving invoice-scoped links while avoiding
that static page policy. At the screenshot's pane width, filters now use a 12-column
container grid: Search/Status on one row and From/To/Clear on another; very wide
containers use a single row. An already-open embedded document still needs one
full navigation to receive the current build.
