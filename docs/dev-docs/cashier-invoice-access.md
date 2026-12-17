# Cashier invoice entry

Cashiers may create and issue invoices under the existing counter-entry policy. The invoice list/API already allowed this, but the New Invoice screen and alternate invoice service still required sales or journal permission, producing a misleading denial.

Invoice list/create UI and invoice create/send/collection service gates now consistently accept effective `cashbook:write`, `invoices:payment`, `sales:write`, or `journal:write` permission. Explicitly revoked permissions remain denied. The customer lookup read endpoint accepts counter-entry permissions so staff can select an existing customer without receiving customer-management permission.

This grants no credit-limit editing, invoice cancellation, journal approval or posting permission. Credit enforcement and read-only subscription checks still apply. Creating or sending an invoice does not imply customer payment.

Regression tests cover each frontend permission, cashier defaults, explicit payment/cash grants, revoked administrator grants and reader denial for backend create/send. The earlier statement-navigation fix and AGENTS.md policy edit are preserved separately in the local worktree.

Verification: backend tests and Go vet passed; all 140 frontend tests, type-check and production build passed. Targeted lint retained three pre-existing warnings. Full Docker stack rebuilt; invoice-create page and API health returned HTTP 200. Browser access remained unavailable, so signed-in visual verification is not claimed. Changes use `fix/cashier-invoice-access` and integrate through a PR to `develop` after required CI.
