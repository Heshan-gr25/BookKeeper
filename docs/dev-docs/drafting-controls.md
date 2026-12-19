# Admin drafting controls

Permissions now includes two branch workflow switches alongside approval controls:
- Keep manual journals as drafts (default on, preserving existing behavior).
- Keep book transactions as drafts (default off, preserving existing behavior), covering Cash, Sales, Petty Cash and Bank transaction entry.

On saves a draft for editing. Off completes the operation: eligible entries post, while entries requiring review enter pending approval automatically. Manual journal posting still needs journal:post; disabling drafting grants no permissions and bypasses no governance or period locks. Opening cash keeps its completed-operation behavior. Existing records are not changed, and reversal drafts remain explicit correction workflows. Invoice/bill document lifecycles are outside these accounting entry controls.

Settings persist with the permission matrix and reset to compatibility defaults. API clients cannot supply posting capability. The repository applies settings within the creation transaction, including approval submission audit. Missing settings retain manual-journal drafts and direct-save transactions. Buttons use neutral Save journal wording because the backend determines the final state.
