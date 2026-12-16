# Integration migration release hold — 2026-12-16

Production Neon metadata was inspected with SELECT-only queries. Its Goose
history includes versions 017–022. Invoice type and tax-inclusive columns,
invoice payment requests, invitation fields and user-scope policies exist.
The legacy journal header trigger and old invoice line-total check remain.
No visible invoice line violates the proposed new check at audit time; row
security was not active for the inspecting session. The runtime role is absent.

Preserve the existing historical assignments:
- 017 subscription entitlements
- 018 audit hierarchy scope
- 019 invoice type and tax-inclusive flag (unchanged original sales migration)
- 020 user invitations
- 021 user scope
- 022 invoice payment requests (unchanged original sales migration)

Forward-only pending changes:
- 023 journal header deletion fix
- 024 invoice line-total tax-basis constraint
- 025 runtime-role grants

The exact historical SQL for 019 and 022 is restored from the sales commit;
metadata matches the inspected objects, but Goose does not record script hashes.
Other deployed environments must be audited independently before rollout.

Release gate: validate both the isolated historical-to-new schema path and CI;
review all outgoing history for real secrets, then open a PR into develop.
Do not merge if doing so would trigger an uncontrolled production deployment.
Production requires a separately provisioned least-privilege login role
(bookkeeper_app, NOSUPERUSER, NOCREATEDB, NOCREATEROLE, NOINHERIT,
NOREPLICATION, NOBYPASSRLS, and no elevated memberships). Provision with a
secure generated password using the approved Neon administration process;
do not use the local development password or expose credentials in Git.
The grant migration intentionally fails if that role does not exist.
Configure separate runtime and migration DSNs securely. Confirm ownership,
role grants, migration history, and backup/rollback strategy with the team.
Recheck the constraint against current data at release time. Never edit the
Goose version table to force progress. Do not execute production migrations,
Docker Compose or seed jobs until the separate rollout has been authorized.
