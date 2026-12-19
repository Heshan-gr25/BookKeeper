# Subscription List RLS Design

## Intent

Restore the platform-admin subscriptions page when PostgreSQL row-level security is enabled. The `/api/v1/subscriptions` route already requires the platform management permission; its cross-tenant repository query must also use the database's explicit identity-access context.

## Goals and constraints

- Run the platform-wide subscription summary query in `database.DB.BeginIdentityTx`.
- Keep the existing route permission gate and RLS policies unchanged.
- Add a repository integration regression test proving the list can see a firm and subscription across tenant boundaries.
- Preserve the API's string-valued domain field when older firm rows have a NULL domain.
- Do not change the response shape or frontend behavior.

## Approaches

- **Use the explicit identity transaction (chosen):** follows the established cross-tenant access pattern and preserves RLS.
- **Remove or loosen RLS:** rejected because it weakens tenant isolation.
- **Change the UI to suppress the error:** rejected because it does not restore the missing API data.

## Implementation boundary

Update `SubscriptionRepository.ListAllFirmSubscriptions` and add a focused test under `backend/tests/repository/`. Keep ordering and response fields unchanged; normalize a NULL domain to an empty string.
