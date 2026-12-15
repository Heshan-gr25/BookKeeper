# Receipt Storage and Rate-Limit Safeguards

## Intent

Restore useful reliability safeguards from the competing implementations without
reintroducing duplicate package declarations or changing existing API behavior.

## Goals

- Stop receipt uploads when their context is cancelled.
- Avoid overwriting an existing receipt and remove partial files after failed writes.
- Use restrictive local directory and file permissions where the platform supports them.
- Return `Retry-After` when rate limiting rejects a request, while preserving current headers.
- Add focused tests for storage failures and rate-limit response headers.

## Non-goals

- Change fixed-window rate limiting to a sliding window.
- Change rate-limit keying, limits, routes, or add distributed storage.
- Change receipt URLs, defaults, or filename validation.

## Approaches

1. **Recommended: enhance the retained implementations.** Keep current interfaces,
   rate-limit behavior, receipt defaults, and filename validation; add the safeguards
   above. This restores reliability without changing endpoint or throttling semantics.
2. **Restore the competing files wholesale.** Rejected because they duplicate types
   and would require choosing between different APIs and behavior.
3. **Replace fixed-window throttling with a sliding window.** Deferred because it
   changes rate-limit behavior and adds per-request memory costs beyond this fix.

## Design

Receipt storage checks context, creates files exclusively with restrictive
permissions, and removes incomplete files after copy or close errors. Existing
defaults and filename sanitization remain. Rejected requests receive a `Retry-After`
value derived from the current bucket reset time; existing `X-RateLimit-*` headers
remain unchanged.

## Validation

Run backend tests and vet, including focused storage and limiter tests. No database
migration or external service is required.
