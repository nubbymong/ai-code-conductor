# ADR-048: A held agent session outlives the app

- Status: Accepted (part of the approved beta.38 scope plan: crash recovery
  phase 3, "Sessions outlive the app"). Built by PR 1 of that lane: the app
  keeps and takes back.
- Date: 2026-12-13
- Related: ADR-009 (adversarial review; tabled to the round before stable),
  ADR-044 (a hang writes its own record). Numbered 048 because ADR-046 (the
  remote cutover) and ADR-047 (the upgrade migration) are taken on the other
  beta.38 branches; ADR-047 is the last ADR before this one.

## Context

Since 2.1.3-beta.17 an app update keeps each held agent session running
through the update and its tab takes it over at the next start: the same CLI,
no launch. Since beta.37 that rests on one record per kept session, written by
the update (`<helper root>/kept/<session>.json`). A crash, or an app ended in
Task Manager, had none of this. The next start ended every held session, and
each tab resumed its conversation in a new CLI. The work in flight was lost.
The holders were gone anyway: the helper's away clock is two minutes, and a
crash that takes longer to come back from ends them.

## Decision

1. **One record from the launch.** Each held agent session the app can take
   back (Windows, agents through the helper, a provider with a take-over, its
   tools served, not a run) has its record from the moment its launch
   succeeds. It is the same file and format the update wrote, plus the tab's
   saved entry. It is written again only when a fact changes (the
   conversation, the account, the tab entry), async, atomic and coalesced,
   and never on the output path. A close, an end, a quit, and agents switched
   off remove it.
2. **A 30-minute clock for a tab's agent hold on Windows** (`--away 1800`,
   one named constant). Nothing else's clock changes.
3. **A crash start keeps and takes back.** With the running mark present,
   every record whose holder still runs is kept for its tab with no time
   limit, and taken over as after an update. One is still ended, with its
   reason logged, when its holder is gone, its provider has no take-over, the
   route is off, it is not on Windows, or its tab is not among the saved tabs.
   The last is judged only when the saved file reads. When the file is missing
   or does not read, the records decide and the session load answers their
   tab entries.
4. **The window restores live tabs at once, after a crash only.** The
   renderer asks main which saved local agent tabs (an Ask Conductor tab
   too) are kept, through the existing restore-outcomes channel, each named
   as the load's question (`atStart`), which main answers only after a run
   that did not quit, never right after an update. Those tabs are restored
   with nothing asked, each on its own account. The Resume prompt offers only
   the rest. Don't open closes the declined tabs in main, so no kept session
   waits for a tab that never comes. A session ended before this start is
   said by the restore notice (its stopped state) once Resume brings its tab
   back. A restore in two steps keeps the saved tab order.

## Consequences

- The records are the kept store beta.37 already reads; there is one format,
  and beta.37's records (no tab entry) still read.
- A 10-tab start writes about 30 small records, then none until a fact
  changes.
- The take-over is Windows-local. On macOS and Linux, and for remote holders,
  a crash offers each tab resumed, as before; that gap is named.
- At start, the records are trusted only as far as their shape and size
  allow (256 KiB a record, 64 KiB a tab entry). One that does not read is
  removed.
- The restore notice after a crash reuses the update's states (kept,
  stopped). Its title for a stopped session drops "in update" after a crash
  ("1 session stopped"); the reason line stays. That title is a default
  taken for the owner to confirm. A session the start ended by its own rule
  (the route switched off since the crash, or held with no record) is said
  stopped too, with its own reason, "Not kept"; the stopped state carries
  that reason over the existing channel. This holds for a crash only: right
  after an update's mark the update notice keeps its beta.34 meaning and
  says nothing of such a session.
