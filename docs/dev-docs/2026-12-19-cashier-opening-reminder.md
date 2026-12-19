# Cashier opening-cash reminder

## Scope and plan

1. Check the selected branch's opening for the current Asia/Colombo business date through the existing query/API.
2. Show a non-blocking cashier popup once per user, branch and day when no opening exists; rejected openings can prompt again for correction.
3. Keep a compact header reminder after dismissal and route its action to the existing opening form. Guard form requests against stale dates and other branches.
4. Suppress entry prompts for unverified/read-only subscriptions, saved/pending openings, closed days and failed queries. Refresh to detect another user's saved opening.
5. Run focused tests, TypeScript and the production Docker build; review the feature and verify local service health.

## Decisions

- The popup is a reminder, not a new financial control. It does not block transactions, submit counts or create funding journals automatically.
- Existing permissions, opening validation, funding sources and backend branch/day uniqueness remain authoritative.
- "Remind me later" dismisses the automatic popup for this browser's user/branch/day. The compact cash-drawer reminder in the header remains actionable. Browser storage failures fall back to memory for the current mount.
- The shared dashboard shell covers first login and subsequent workspace navigation. Only cashier sessions with opening permissions qualify.
- Foreground checks run every 30 seconds; focus also refreshes data. Business-date checks run every 30 seconds and on focus/visibility changes. Another user's save is therefore eventually reflected rather than pushed live.
- Entry links carry an explicit branch, date and request ID. The destination opens the existing form only after confirming current access and opening state.
- UI automation is unavailable in this environment; authenticated visual verification remains a manual check.

## Verification

- Focused opening-reminder, daily-summary and opening tests: 12 passed.
- TypeScript: passed before production rebuild.
- Full frontend suite: 225 tests passed across 36 files.
- Full stack production build passed; backend and Redis healthy, web running and daily summary returns HTTP 200 with no-store caching.
- Fresh review found no blocking issues. Its minor form-reopen finding was corrected by consuming the request in the parent, preserving dismissal across date changes.
- Existing unfinished voucher, cheque and daily-summary work was preserved. No commit, push or merge was performed.
