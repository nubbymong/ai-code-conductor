# ADR-048: A held agent session outlives the app

- Status: Accepted (part of the approved beta.38 scope plan: crash recovery
  phase 3, "Sessions outlive the app"). Built by PR 1 of that lane: the app
  keeps and takes back. Amended by PR 3 of the same lane (the local default,
  the stall signal and the first notice's mark): see "Amendment: PR 3" below.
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

## Amendment: PR 3, on by default (2026-12-14)

PR 3 of the lane (the crash plan's phase 7, moved into beta.38 by the owner's
13 Dec decision) makes three decisions that PR 1's text does not hold.

1. **The agent route is on by default, read the same way by main and the
   window, with one guard.** `agentSessionsThroughHelper` defaults to true.
   A saved false cannot be told from the old baked default (or a preview's
   opt-out), so one guarded move (`agentHelperDefaultOnMigrated`, saved in the
   same write as the move, as GPU rendering's was) turns it on once; a false
   saved with the guard is the user's own and stays off at every later start.
   Main reads the same rule (`agentSessionsThroughHelperIn`): off only for a
   false with the guard; absent, no settings, an unreadable file, a value that
   is not a boolean, and a false without the guard all read on. The guard's
   name is one string in both processes, and one test runs main's read against
   the window's hydrate for every saved shape. The plain terminals keep their
   own default (off). Sessions already running keep their route.
2. **The tray learns that the app's page does not answer through the running
   mark, not the helper connection.** The mark gains one field,
   `"window":"unresponsive"`, which main writes from the one window-span
   listener the freeze tracking already has (never during a quit, only on
   Windows, only on a mark this run wrote). The tray already reads that mark,
   so this needs no IPC channel and no process, and it works when no session
   is held (and the app has no connection to the helper). Only the mark of
   the app process the tray watches counts. The window's own hang is read by
   the tray itself (`SendMessageTimeoutW`, `WM_NULL`, `SMTO_ABORTIFHUNG`).
3. **The tray leaves an empty `.told` file in the store once Windows has taken
   its first notice.** One notice per Windows user and store, never in the
   resources folder. A start's clean-up of a store holding only that file and
   the lock, and the uninstaller, remove it by name.

Consequences of the amendment:
- Every user, not only those who opted in, now runs agent sessions in a
  detached keeper, so the local helper's known issues (the image paste one
  among them) reach everyone. The known-issues entry says so.
- An unreadable settings file reads the route on for that start, as the
  window's defaults do; the next readable file decides.
- "Kept 30 minutes after a crash or an update" holds for Save sessions and for
  an update with no dialog. "Close sessions" on the update dialog ends them,
  as does quitting.
- The default-on path is exercised end to end by the crash keepers check only;
  every other e2e seed sets the route off by name, so beta.39's deletion lane
  should make the default path the one they run.

## Amendment: the helper is always on (2026-12-24)

From 2.1.3-beta.44 there is no setting for the helper. Every terminal on this
computer that it can hold is held, agent sessions and plain terminals alike.
This replaces point 1 of the PR 3 amendment above: `agentSessionsThroughHelper`,
its guard `agentHelperDefaultOnMigrated` and the plain terminals' own setting
are no longer read and no longer written; a value saved before changes nothing.
A tab the helper cannot hold runs the usual way and says so in its toast.
