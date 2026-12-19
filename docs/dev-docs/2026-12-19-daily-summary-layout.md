# Daily summary layout

Owner: Codex. Branch: fix/daily-summary-layout, from freshly fetched origin/develop.
Existing unfinished voucher/cheque work is preserved; no commits or pushes.

The screenshot showed five metrics wrapping into a three-column grid with an
empty sixth slot and independently sized opening/closing action cards. The page
now uses four drawer metrics (two or four columns based on the content width),
with petty cash in a separate explanatory strip. Both action cards stretch to
one row height and reserve matching footer space so primary actions align.
Status/date controls, form labels, account selectors, note-counter inputs and
history tables use consistent sizing and contained scrolling.

The App Router page now renders at request time using connection(), with the
client UI extracted into a dedicated component. This avoids a long-lived static
HTML response and computes the current business day on request. Cash amounts,
validation, permissions, posting and review rules are unchanged.

Verification: TypeScript, 12 focused daily-cash/opening/funding tests and the
production Docker build passed. The page returns HTTP 200 with private/no-store
cache headers; served bundles contain the four-metric layout, separate petty-cash
strip and matching footer classes. Backend/Redis healthy and web running. Changes
are based on the user's screenshot and source inspection; live browser automation
is unavailable.
