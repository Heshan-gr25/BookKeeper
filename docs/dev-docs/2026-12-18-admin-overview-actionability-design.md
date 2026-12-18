# Admin Overview Actionability

## Intent

Make the Product Owner overview reliable and useful for taking action without a
broader visual redesign. The page should not present failed or pending requests
as real zeroes, and subscription renewals should identify the firm that needs
attention.

## Goals

- Stop periodic notification and pinned-announcement polling from reusing an old
  access token after refresh.
- Show loading and retryable error states for overview data instead of empty
  results when requests are pending or fail.
- Make overview metrics link to their corresponding management pages.
- Distinguish upcoming renewals from subscriptions needing attention, and show
  firm name/domain and a direct manage link for each upcoming renewal.
- Reuse existing API contracts and UI primitives where practical.

## Non-goals and constraints

- No full Admin visual redesign, new charts, or unrelated backoffice changes.
- Do not change authentication expiry/refresh policy or weaken session checks.
- Keep original specification documents unchanged; use active development docs.
- Preserve existing announcement and notification behavior for both Admin and
  workspace users.

## Approaches

1. **Reliability only:** fix stale-token polling and add loading/error states.
   Smallest change, but leaves the overview less actionable.
2. **Actionable overview (selected):** do approach 1, link summary metrics, and
   show upcoming renewals with firm identity and a management link. This best
   matches the Product Owner’s platform-monitoring workflow.
3. **Broader redesign:** add charts, trends, and quick actions. This adds
   product and visual decisions beyond the issues observed.

## Design

- Resolve the current scoped access token when the notification and pinned
  announcement polling queries execute, falling back to the shell-provided
  token. This avoids changing generic API token precedence or refresh behavior.
- Use the existing admin subscription summary data, which includes firm name,
  domain, status, plan, and period end. Count only active subscriptions whose
  end date is in the next 30 days as upcoming renewals. Count the existing
  attention statuses (`past_due`, `expired`, `suspended`, and `unassigned`)
  separately, matching the Subscriptions page.
- Link firm, user, renewal, and attention metrics to the relevant Admin pages.
  Renewal rows show firm/domain, plan and amount, end date, and a manage link.
- Render loading placeholders and per-section retryable errors. “No events” or
  “No renewals” is shown only after a successful empty response.
- Add focused tests for token refresh reuse and renewal/attention classification.

## Open implementation calls

- Keep changes in the existing React Query/API patterns and use the existing
  `LoadError` and `Card` primitives.
- Keep API responses unchanged; no backend migration or new endpoint is needed.
