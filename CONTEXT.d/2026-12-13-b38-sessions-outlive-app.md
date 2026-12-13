## 2026-12-13 -- Sessions outlive the app (beta.38, crash recovery phase 3)

Crash recovery phase 3, in three PRs. PR 1 (this branch) is the app keeping
and taking back. PR 2 (the helper tells the user, through the tray) and PR 3
(the local helper becomes the default) follow; neither is started here.
ADR-046 records the decision.

### PR 1: the app keeps and takes back

What a user sees: on Windows, after a crash, or after the app is ended in Task
Manager, each assistant tab the session helper holds on this computer comes
back running at the next start, on its own account, with nothing asked. It is
the same CLI with the same conversation, not a resumed one. The Resume prompt
lists only the tabs whose session ended. Don't open ends no live session.

- **The record.** Each held agent session the app can take back has one file,
  `<helper root>/kept/<session>.json`, mode 0o600. It is the record format
  beta.37's update already wrote and read, plus `tab`: the tab entry exactly
  as the session save handed it over (noteSavedTabs). It is written once the
  launch succeeds (the driver's `launched`), then only when a fact changes:
  the conversation (first known, or new after /clear: the hook event that
  follows is the look), the account (a Switch account is a new launch), or
  the tab entry (a config change reaches it at the next session save). The
  write is async and atomic (atomic-write.ts atomicWriteFileDurable: a temp
  file, then a rename). The latest facts win, and two changes in one tick make
  one write. Nothing is written on the output path. It is removed on a close,
  on the session's end, on a quit, and when agents are switched off (it comes
  back when they are switched on again). A quit waits for a write in flight,
  so none is left half done once it settles. Only a session the app can take back
  has one: Windows, agents through the helper, a provider with a take-over,
  its tools served, not a run. The record stays after a take-over, so a second
  crash keeps the session again. A record of beta.37's shape (no `tab`) still
  reads.
- **The clock.** A tab's agent hold on Windows passes `--away 1800`
  (`AGENT_AWAY_SECS`, one named constant). Plain terminals, a run's hold, the
  helper's own default (120 s) elsewhere, and remote holders keep their
  clocks.
- **The crash start.** With the running mark present (the last run did not
  quit), every record whose holder still runs is kept for its tab and taken
  over as after an update: the same holder, no launch, the account checked.
  After a crash no 5-minute limit is armed (the limit stays for an update's
  start). Two starts in a row keep the sessions both times. The ones still
  ended, each with its reason logged and its tab offered resumed:
  - its holder is gone (the store has no record of it, or it cannot be
    reached: the restore notice reads it as stopped);
  - its provider has no take-over;
  - agent sessions do not go through the helper now (the route is off);
  - it is not on Windows;
  - its tab is not among the saved tabs. This is judged only when the saved
    file reads. When the file is missing or does not read, the records decide,
    and session:load answers their tab entries (each read with
    migrateConfigToProviderShape, the conversation as its resume target);
  - the session load answered tabs without it (tabsLoaded), since a crash keep
    has no limit;
  - a normal quit came before (no running mark): a record left behind is
    ended.
- **The window.** At the startup load, the renderer asks main which saved
  local agent tabs are kept (update:restoreOutcomes, an existing channel).
  Those tabs are named to main at once (tabsComingBack) and restored at the
  resume prompt's turn with nothing asked, each on its own account (the
  update's Save sessions path: afterUpdate). The Resume prompt lists only the
  rest. The existing notice states (kept, stopped) say how each tab came
  back; no new sentence was added.
- **The guard.** After kill -9 on macOS and Linux, each saved tab is offered
  in Resume (Paste e2e, `Run the crash resume check`).

A pre-existing fix in its own commit: **Don't open saved nothing of the tabs
open now.** It cleared the saved file whenever no detached remote was left,
even with tabs open (one launched while the prompt was up, or, from this PR, a
live tab restored before it). A crash from there brought nothing back.
`persistAfterDontOpen` (session-persistence.ts) saves the tabs open now, and
clears as before only when none is open. Red test:
session-persistence-crash-restore.test.ts, "Don't open saves the tabs open
now".

**Cost.** Measured in session-helper-launch-record.test.ts ("the cost of a
10-tab start"): a 10-tab start writes 10 records at the launches, 10 more when
the first session save hands the tab entries over, and 10 more when each
conversation is first known: 30 writes of about 0.5 to 2 KB each, then none.
A start whose save lands before the launches, or whose conversations are known
at the launch (a resume), writes fewer (down to 10 or 20). 1000 output chunks,
100 status lines and 100 hook events that change no fact write nothing. A
crash take-over rewrites a record only if a fact changed.

**Simpler design, and what was dropped.**
- The records are the kept-store files beta.37 already reads (keptRecordOf,
  readKeptStore). Dropped: a second record schema and folder.
- No new IPC channel: session:load and update:restoreOutcomes carry the
  answers. Dropped: a crash-outcomes channel.
- The renderer keeps the prompt's offer as the whole saved set and holds only
  the live ids. Dropped: a separate live-offer state, which would have
  touched the close, the update mark and the gate conditions.
- No new notice wording for a crash. Dropped: crash-specific notice strings
  (see the open points).

**Remote and other systems.** Remote holders' argv, clock and kept list are
unchanged. On macOS and Linux no take-over is built, so the 30-minute clock is
not applied there and a crash offers each tab resumed, as before. This is the
named gap for "remote has the same abilities as local": the crash take-over
is Windows-local only in this PR.

**Tests.** New: session-helper-launch-record (18), session-helper-crash-keep
(14), session-persistence-crash-restore (8), the e2e crash-keepers.spec.ts
(3 Windows tests and 1 macOS and Linux test). Changed:
session-helper-manager (3 new cases: `--away 1800` before `--detach`, none for
a plain terminal or a run), session-helper-take-over, session-helper-update-keep,
session-helper-app-wiring (3 new cases for the load from records), the
other provider's hook hand-over test, update-handover-helper, app-lifecycle-wiring,
config-accounts-doors, beta35-release-copy, snap-e2e-job, paste-e2e-job.
Mutants, each red on a named test: the record written on every chunk (the
output case); the write after /clear dropped (the /clear case); 120 s kept
(the away case); sessions ended on a crash mark (every crash-keep case);
the 5-minute limit armed after a crash (the limit case); the records over a
saved file that reads (the app-wiring load case, and the crash-keep
saved-file case); a live tab restored through the prompt (the crash-restore
plan cases, and the app-lifecycle gate case).

**Open points.**
- After a crash, a tab whose holder could not be reached reads "1 session
  stopped in update" in the restore notice, which is the update's wording.
  It shows only when that tab is in the store when the notice is asked (a
  race), because a stopped tab goes to the prompt. A crash wording would be a
  new string, so it was not built. Mockup:
  `.ccc-canvas/b38-crash-restore-notice.html`.
- After the two-step restore, the rest's tabs come before the live ones in
  the sidebar (restoreSessions puts new sessions first).

### PR 2: the helper tells the user (follows)

Not started. Owner questions still open, for PR 2: the stall notice ("not
responding"); and whether the notice stays silent through an update's restart
unless the app is still gone 2 minutes later.

### PR 3: the local helper becomes the default (follows)

Not started.

### ADR-009 note

Betas skip the adversarial pass (owner rule); one round is due before stable.
Security-sensitive paths this PR touches:
- PTY argv: `--away 1800` is added to the helper's `hold` argv for a tab's
  agent session on Windows. It is a constant (AGENT_AWAY_SECS), never taken
  from input.
- Records trusted at start when the saved file is missing or does not read:
  shape-checked (keptRecordOf: the session id, the tab id, the provider, the
  conversation and the account each checked), size-capped (256 KiB a record
  file, checked before the read; 64 KiB of JSON a tab entry, and the entry's
  id must be its record's tab). A record that does not read is removed with a
  log line. Each tab entry is then read by migrateConfigToProviderShape, as a
  saved file's are. A record holds an opaque account id, never an e-mail or a
  token; no credential file is read or written.
- No new IPC channel.
- ci.yml: three steps in the dispatched Snap e2e job (the built session
  helper copied beside out/main, where the unpackaged app reads it; the
  crash keepers check; its no-retry check), two in the dispatched Paste e2e job (the crash
  resume check and its no-retry check), the fake CLI built with the helper
  there, and the two jobs' timeouts. Read-only, no secret, no new action.
