# Worktree Integration Design

## Intent

Safely bring useful, unfinished work into `develop` without discarding in-progress
changes or combining unrelated features. The goal is a reviewable, tested result on
`develop`, not simply clearing every worktree.

## Current state

- `origin/develop` is at `a824134`; the local `develop` reference matches it.
- PR #33, `fix/auth-workflow-alignment`, is open against `develop`. Its branch is
  15 commits ahead and 2 behind `origin/develop`, changes 65 files, and currently
  reports no review decision or CI checks.
- The password-policy worktree is 31 commits behind `origin/develop`. Five files
  have unresolved index conflicts; it also has staged, unstaged, and untracked work.
- The password-policy UI, validation, reset flow, and tests inspected so far are
  already present on `origin/develop`. The conflicted handler/UI stages match
  `origin/develop`; the stale worktree's `auth_service.go` lacks newer MFA/session
  code. No missing password-policy feature has been established.
- The user-selected scope is password-policy functionality only. Unrelated changes
  such as `.gitignore` or environment configuration must remain preserved and be
  considered separately.
- The receipt-safety, ignore-artifacts, and documentation work is already present
  in `origin/develop`. The auth-sync worktree is clean but two commits behind the
  auth-workflow PR branch.
- The main checkout still has local documentation changes. These must be preserved.

## Goals

- Review and validate PR #33 before it is integrated.
- Verify the password-policy functionality already present on `develop` after PR #33.
- Do not reimport already-integrated work. Only port a confirmed missing
  password-policy improvement, preserving all other changes in the original worktree.
- If a unique improvement is confirmed, resolve only its relevant hunks on a fresh
  branch from current `origin/develop`.
- Split independently useful changes into separate PRs rather than bundling them.
- Keep `develop` protected by the repository's reviewed-PR workflow.

## Non-goals

- Do not merge every local branch or worktree into one omnibus change.
- Do not reset, stash, delete, or overwrite the password-policy worktree.
- Do not include unrelated configuration or environment changes in the
  password-policy PR unless they are shown to be required for that feature.
- Do not delete stale worktrees or branches as part of this effort.
- Do not push directly to `develop`.

## Approaches considered

1. **Auth-workflow PR first, then verify password policy (selected).** Validate
   the existing PR, fix any confirmed blockers on its branch, and let it merge
   through review. Then test and compare the password policy already in `develop`;
   create a separate branch and PR only for a confirmed missing improvement. This
   avoids duplicating existing functionality and isolates any genuine delta.
2. **Password policy first.** Preserve PR #33 and resolve password-policy work in
   isolation first. This is viable but prioritizes a stale worktree whose relevant
   functionality appears already integrated and whose conflicts include newer
   authentication/security code.
3. **Combine all pending work.** This reduces the number of PRs but combines a
   large auth/subscription change with password-policy changes and conflicts,
   making failures and regressions harder to attribute. Not recommended.

## Workflow

1. Review PR #33 against current `develop`; inspect its merge state and run the
   backend and frontend checks relevant to its changed code. Fix only confirmed
   issues on the PR branch, with focused tests where appropriate.
2. Merge PR #33 only after required review and checks pass. Do not bypass repository
   protection or merge an unreviewed PR.
3. Leave the password-policy worktree untouched. After PR #33 lands, run focused
   password-policy checks against updated `origin/develop` and compare the full
   worktree delta with current `develop`.
4. If that comparison finds no unique policy change, report that the feature is
   already integrated; do not resolve or import the stale worktree's conflicts.
   If a missing policy improvement is confirmed, port only its required hunks into
   a clean branch from updated `origin/develop`, preserving all original files.
5. For a confirmed delta, remove conflict markers from the new branch, run focused
   backend/frontend tests, type-check, and build. If UI changes are made, rebuild
   and restart the web container as required by the repository workflow.
6. Open a separate PR only for confirmed, tested password-policy improvements.
   Keep both source worktrees and their branches until the user confirms cleanup.

## Engineering standards

- Start each integration branch from freshly fetched `origin/develop` in a clean,
  isolated worktree. Never switch, rebase, or merge in a dirty worktree.
- Stage only reviewed files for each focused commit. Do not force-push or push
  directly to `develop`.
- Resolve conflicts with a three-way comparison of merge base, current develop,
  and feature changes. Preserve compatible behavior from both sides; do not
  resolve whole files by choosing `ours` or `theirs`.
- For confirmed bugs, add or update a focused regression test before applying the
  fix. Run the smallest relevant tests first, then the required backend and
  frontend validation before requesting merge.
- Require a human review and passing required checks for each PR. Report test
  results, remaining risks, and any blocked checks explicitly.
- Preserve source worktrees and branches until integration is verified and the
  user authorizes cleanup.

## Approval boundary

No source changes, conflict resolution, branch cleanup, or merges are authorized
by this design alone. The user approved this design with the added professional
engineering safeguards. PR review and merge remain subject to GitHub's review and
CI requirements.
