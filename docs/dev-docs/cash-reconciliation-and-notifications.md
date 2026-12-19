# Cash reconciliation and notifications

## Observed cause

Read-only investigation found Cash on hand account 1000 with an opening balance of 0.00 and no posted journal lines, while the 2026-12-18 physical drawer opening was 5000.00. Trial balance correctly returned zero posted cash. Daily counts do not establish the accounting source of money and must not be copied into reports as journal balances.

The user confirmed that initial business balances and transfers are both needed, depending on the source. `/cash-funding` makes that choice explicit: debit the receiving cash account and credit either an equity account or another cash/bank asset account. It saves a normal journal draft through the existing API. Existing submit/approval/posting controls apply. No live accounting entries or balances were modified during this work.

For standalone, unlinked funding, initial business cash already included in a morning count must be dated before the first count that includes it. The combined opening workflow now supports a same-day linked funding journal, which is excluded from operational receipts because it is already counted; see `cross-book-balances.md`. Otherwise posting it as today's receipt would double the operational drawer expectation. The initial-balance form defaults to the previous business date and blocks a date with an existing non-rejected opening. Transfers during the day are movements after the morning count. Never recreate a transfer already recorded elsewhere.

Cash Book, Daily Summary, and point-in-time reports show a compact reconciliation detail when recorded drawer expectation differs from accounting cash. It explains the difference and links authorized journal writers to the source workflow. This actionable information stays available rather than disappearing as a success notification.

## Notification presentation

The shared root ToastProvider serves the workspace and admin shell. Toasts stack at the lower right (maximum three visible), have a close button, and auto-close after eight seconds. Hover, keyboard focus, and expanded message text pause dismissal. Long bodies use a two-line preview with a read-message control. No decorative motion is added.

Pinned announcements no longer occupy document layout. They appear once per browser session and user as toasts; dismissed or expired toast messages remain accessible from the notification bell while pinned. Required acknowledgment is an explicit API action, separate from dismissing the toast. Acknowledgment failures stay visible and can be retried. Query keys include scope and user identity.

The close reminder uses the Colombo business clock, suppresses messages for closed and pending-review counts, and does not announce when its data requests fail. Previously it checked obsolete submitted/approved statuses. Daily close success notices and admin action notices use the shared toast presentation.

## Validation

Focused regression tests cover exact accounting cash calculation (including negative balances and large decimal amounts), valid funding sources and invalid drafts, and close-reminder status handling. Run the full frontend suite, type checking, lint, and Docker production build. Visual verification remains limited by unavailable browser access.

Validation completed: 148 frontend tests passed, TypeScript passed, focused lint passed, and the Docker production build passed. No accounting balances or journal records were changed.
