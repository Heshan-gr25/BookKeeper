# Cheque receipt form and routing identifiers

## Implemented

- Separate optional issuing-bank code (four digits) and branch code (three digits), stored as strings with leading zeros intact. Unknown and legacy codes stay blank. Migration 059 adds database checks; API, receive form, audited correction, details, search, PDF and CSV carry the fields.
- Updated presentation per user request: numeric cheque serials display in groups of four while form state and saved values remain unspaced. Leading zeros and the existing serial length contract remain intact. Legacy alphanumeric identifiers keep their existing presentation.
- A wider receive dialog separates invoice selection from instrument details. Its footer stays visible while the form scrolls; validation appears inline instead of a native required-field tooltip. Opening focus preserves the top of the scroll area.
- Invoice selection disables empty dropdowns, explains eligibility, offers search reset and an invoice-page link, wraps long labels and shows the available balance. A separate selected-invoice query keeps balance checks working across pagination and search changes.
- Collectible invoice queries now omit fully reserved balances. Both total counts and paginated rows use the same grouped reservation predicate. Receipt still locks and checks the invoice on the backend, covering concurrent collection.
- Shared CustomSelect keyboard fixes apply to workspace and admin consumers: arrow selection no longer resets itself, and Escape closes the select without dismissing its containing dialog.

## References and decisions

- [CBSL payment-services guide](https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/publications/guide_to_payment_services_in_sl.pdf) describes the serial, bank code and branch code as separate MICR information.
- [Worldpay Sri Lanka field reference](https://docs.worldpay-bsh.securedataplatform.com/access/products/account-payouts/v2/coverage/apac/srilanka) specifies four-digit bank codes and three-digit branch codes.
- Routing codes remain optional for compatibility and because they may be unknown at initial receipt. No code is inferred from a free-text bank name, and a bank/code match is not claimed as verified.
- Shared dialog and select changes are limited to focus and keyboard defects exposed by this flow. Financial permissions, journal controls and instrument uniqueness rules are unchanged.

## Verification

- Frontend: 232 tests across 37 files passed; TypeScript passed.
- Backend: all `go test -count=1 ./tests/...` packages passed against a disposable PostgreSQL 15 database with owner and runtime roles; `go vet ./...` passed.
- Added checks cover optional/malformed codes, leading zeros, persistence, audited corrections, and collectible pagination before/after full reservation and cancellation.
- The first isolated database run required provisioning the existing mandatory runtime role; after provisioning, migrations through 059 and all tests passed.
- Production Docker build and local restart passed; migration 059 applied locally. Backend and Redis are healthy, web is running, and /cheques and backend /health return HTTP 200. The disposable test container was removed. Authenticated browser visual verification is still pending because browser access is unavailable.
- Existing worktree changes were preserved. No commit, push or merge was performed.

## Suggested follow-up work

1. Maintain a verified bank/branch directory, letting staff choose the bank and fill its code consistently. Define update ownership before importing a directory.
2. Add duplicate warnings based on available bank, serial and customer details. Review legacy instruments and account identity before changing the database uniqueness rule; cheque serials alone are not globally unique.
3. Add ageing cues for deposited cheques and a daily queue for cheques becoming depositable, without promising a clearing date.
4. Offer evidence upload directly after receipt, using the existing evidence API, and align routing-code capture in the invoice mixed-payment flow.

## Existing workflow gap

Develop CI is green at ce6249d. Its active ruleset requires Backend CI and Frontend CI but currently requires zero PR approvals; repository instructions require one. Settings were left unchanged and no integration was attempted.
