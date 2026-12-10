## 2026-12-10 -- beta.34 lane RS: the recheck round on Restart session v2

An independent recheck of the review round (fragment
2026-12-10-b34-restart-session-review-fixes.md, tip c7773df46) left two MINOR
and three NIT points in the lane's code, one MINOR on a red CI row, and one
mockup deviation to settle with evidence. Three are fixed in code, one is
recorded with its reason, one is a recorded cosmetic gap, one is diagnosed
and routed.

### Fixed

- An SSH tab under tmux, closed while its tmux End runs: the restart read
  the tab before the End (seconds), then started it again from that stale
  record, which brought the closed tab back and began a new SSH launch on its
  host. Now the tab is read again after the End: one that is gone restarts
  nothing and says nothing (there is no tab to say it on), the control is
  released as before, and the start is handed the tab as it is after the End.
  (lib/restartRun.ts restartNow.)
- On Windows, an install step that ran past its time relied on taskkill
  alone: a taskkill that started and ended nothing left the step's program
  running, program-update:run never answered, and the tab read Updating for
  good. Now the program itself is ended when the taskkill fails (its
  callback, an error or its own 5 s bound) and, in any case, after a grace
  of ten seconds (TREE_END_GRACE_MS) if the step is still there. The run's own
  end clears the grace. No new start site: the same taskkill, the same
  arguments. (main/program-update.ts makeRunLocal, endWindowsTree.)
- A far tab's install memory was keyed by the host while the machine record
  was unread and by the machine's id once read, so a "never installs" answer
  learned under one key was not seen under the other (and the update was
  advertised again, its step run again). Now the key is the tab's own machine
  id (session.remoteDid), else the record's, and the host only for an SSH tab
  with no added machine. (components/RestartControl.tsx.)

### Recorded, not built

1. Reconnect beside a tab on this computer that the local session helper
   holds (the approved v2 draws it; the build does not). The granted route
   was: build it if the app already has a path that lets a tab go of the
   program the local helper holds without ending it, and attaches again. It
   has none that works in a running app:
   - HelperPty.kill (session-helper/helper-pty.ts:624) ends the holder; a
     Restart's kill, which Reconnect would reuse, ends the program.
   - HelperPty.release (helper-pty.ts:656) is the only let-go without an
     end, and has one caller: SessionHelperManager.releaseForUpdate
     (session-helper/manager.ts:2368, the call at 2385). That is the whole
     app's update path: Windows only (manager.ts:2369), sets `updating`,
     writes the running mark, and records each agent session in a file for
     the NEXT START to keep (keptAtStart, manager.ts:2608). Its consumer,
     takeOverKept (manager.ts:1519), refuses while `updating` is set (:1523)
     and reads only what the last start kept.
   - reclaim (manager.ts:2833) undoes that for the whole manager: an agent
     session let go of is ENDED, a plain terminal is kept for a new tab
     (Re-attach), never for the tab it was in.
   - HelperPty.reconnect (helper-pty.ts:1402) attaches again without an end,
     but is private, runs only when a connection drops, and is capped at
     REATTACH_TRIES = 3 a minute (:269).
   - The Machines page's Re-attach refuses an agent session
     (manager.ts:541 and :596, "its own tab resumes the conversation").
   A Reconnect there needs new main-side work (a per-tab let-go and a take-over
   in the same run, for the agent's launch bindings too, and a way for macOS
   and Linux, where nothing is let go of), a new IPC channel, and the
   adversarial pass of ADR-009 for it. The deviation stays, with its reason
   beside hasReconnect (lib/restartControl.ts). A lost held terminal still
   offers its own Reconnect in the Disconnected notice.
2. A "session ended" line for an SSH tab under tmux that restarts (cosmetic,
   the conversation continues). The tmux End ends the ssh client's session,
   so the client usually exits before the restart's kill, and main records
   an end instead of a restart's quiet reset. The only way to mark a restart
   before that is pty:kill with reason restart (ipc/pty-handlers.ts:1831 to
   pty-manager.ts killPty, markRestart at :7176), and that call also ends the
   live process (endLiveRun, :7199), so it cannot be called as a mark alone
   before the End without changing the order the F1 fix put in place (End
   first). The fix belongs in pty-manager.ts's kill-reason path, which this
   lane does not touch (the SSH statusline blast radius).

### CI row diagnosed, outside this lane (no edit)

Run 48649707092 on c7773df46, job "Remote helper e2e (windows-x64)",
tests/e2e/remote-app-machine.spec.ts:2556 (the held direct-start row, called
at :2483), failed with: "held, the launch: no SessionStart hook event
reached the app through its holder (given http)". Only start 0 (the launch)
failed: the row's own summary shows starts 1 to 10 each ran its hook with the
event at the app, and the not-held row and the RC1 row passed in the same
job.

- The fake CLI's own record shows it read its `--settings` file one
  millisecond after it started (a start at T, a hook-skipped record of type
  http at T+1 ms): the file still carried the hooks gateway's http hook.
  Main's log for the tab says "its hook events go through its holder" only
  AFTER "Launching Claude directly in PTY", so the file was switched after
  the CLI had read it.
- Cause: SessionHelperManager's hook route switches the settings file in
  `launched` (session-helper/manager.ts:1677, the comment at :1678), which
  helper-pty.ts runs after the holder answered term.launch
  (helper-pty.ts:738 to :781). The design said the file is switched "before
  the launch line is typed". Since the beta.32 direct start (planning #556,
  lane L3) the held tab's term.launch argv IS the CLI, with no shell and no
  typed line, so the CLI exists, and can read its settings, before the
  switch. A real Claude Code takes far longer to read them; the fake CLI
  reads in a millisecond, so the row is exposed. The passing run on
  d05ecd064 (48636737096) had start 0 at 1700 ms to its first screen and
  "ran 0"; the failing one 1041 ms: the same window, lost.
- Not in this lane: the lane's diff from d05ecd064 to c7773df46 touches
  program-update, the restart control and its store, a provider type field
  and docs; none of manager.ts, helper-pty.ts, pty-manager.ts, the hooks
  folder or the spec. The lane's only startup work in main is a delayed read
  of release versions (program-update-handlers.ts), not on the launch path.
- The other run named (48586475762, branch feat/b34-session-name-sync, same
  job) is not this failure: the runner reports "The hosted runner lost
  communication with the server", the job ran fifty-six minutes, and it has
  no assertion, no log blob and no windows-x64 artifact.
- Proposed fix for its own lane (not made here): switch the settings file
  before term.launch for a launch whose argv is the CLI itself (a direct
  start), or let the holder start the program only once the route's switch
  is done. The row should stay as it is.

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. main/program-update.ts: the existing taskkill start (system folder, full
   path, fixed arguments, no shell, 5 s bound) now reports its failure to
   its caller, and the run ends the step's program by `started.kill()` on
   that failure or after the grace. No new start site; the inventory's
   reason text for it says so (spawn-site-inventory.json).
2. Renderer only for the other two: no IPC, preload, argv, credential or
   webPreferences change.

### Proof

Each change has a test that is red without it: a tab closed while the End
runs (and the same with an End that did not finish, and the record handed
on), a taskkill that ends nothing, one that fails, the real taskkill's
failure reaching its caller, and a refusal learned before the machine's
record is read still seen after it (and another machine's key left alone).
Six mutants, each taking one change out, were red: the grace timer, the
failure callback, the callback wiring, the re-read, the closed-tab return,
the machine-id key. Journal kept with the lane's scratch.

### Open points

- The held direct-start row (above) needs its own lane; until it is fixed
  the row can fail on the launch, at a rate that depends on how fast the
  fake CLI starts.
- Reconnect beside a local helper tab needs the owner's say on the new
  main-side work (above) before it is built.
