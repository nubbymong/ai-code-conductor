## 2026-12-10 -- beta.34 lane S22: one record per tab (S2.2) and the output pipeline reads it (S2.3) (planning #307 phase 3)

Plan S2 steps S2.2 and S2.3, on lane base 73433be9d (beta.33's release commit). No release, no
order and no ownership changed; H3 is not in this lane; no UI, provider or transport part moved.

### What changed, in commit order

1. `test(sessions)`: tests/unit/main/session-output-by-kind.test.ts, written on the base before
   S2.3 changed a line. One recorded chunk stream (a split escape; for SSH a split status
   sentinel) through each tab kind's site (node-pty: terminal, Claude Code, the second provider;
   the session helper on this computer: the same three; legacy SSH: Claude Code and terminal),
   live and after the run was replaced: the exact sends (channel, payload, count), the byte
   counts, the Watchdog feeds, the run screen feeds and the SSH status lines. Green on the base;
   red under three mutants of the base's process checks.
2. `test(sessions)`: tests/unit/sessions/session-liveness.test.ts pins isPtySessionLive (with
   isSessionWritable, isSessionLiveOrStarting and the exit sent) at the moments the plan names:
   at the kill, between the kill and the exit, after the exit, a Restart in each exit order
   (P3.1, P3.2, P3.3), after a write error and a resize error (P8), with a parked session end,
   two pending starts in a row, a fresh pending start (false) and in H3's window (false, as
   today). Green on the base; red under a mutant that clears the mark at the kill and at the
   write error.
3. `refactor(sessions)`: src/main/sessions/session-directory.ts, one record per tab id: the run
   (the process that is the session's), the pending start, the Restart mark, the live mark and
   the provider of the tab's local launch. A record exists only while it holds something. A run
   is current only while it is its record's run (isCurrent). Unit tests:
   tests/unit/sessions/session-directory.test.ts.
4. `refactor(sessions)`: the session registry's live set is the record's `live`. The registry's
   markPtySessionAlive and markPtySessionGone stay its only writers (a test fails on any other
   caller of the directory's setter); isPtySessionLive reads the record. Its meaning is the
   same: the session has not ended.
5. `refactor(sessions)`: the launch bindings' launchProviders map is the record's
   `launchProvider`, set and let go where the map was.
6. `refactor(sessions)`: pty-manager.ts's ptySessions, refreshWaitSpawns and restartKills are the
   record's run, pending start and Restart mark, written in the same places and order. A run is
   dropped where its entry was deleted, with a phase for the log and later steps: `ending` at a
   kill, `detached` after a write or resize error (P8, unchanged), `ended` at the session's end.
   The runs and the pending starts are listed in the order the two maps iterated. The
   session-end rule is the code's, read from the directory. The ledger's ratchet falls from 38
   to 35, as its own text asks.
7. `test(sessions)`: the teardown ledger's reader answers the record's four facts from the
   directory (the run, the pending start, the Restart mark, the live mark), under the fact names
   the ledger always used. No ledger expectation changed: the same 162 cells and the same holes.
   The isPtySessionLive check against the reader is now the cross-check its comment waited for
   (a mutant that derives liveness from the run fails 69 cells).
8. `refactor(sessions)`: session-output.ts gains emitRunOutput(run, raw, route): the run's
   window, its session's id, and the record's "still the session's process" check, then
   emitSessionOutput step for step. The local site (node-pty and the session helper on this
   computer) and the legacy SSH site hand in their run and drop their own comparison. The three
   helper sites on other machines keep their wider answer through S1's option.

### Plan bullets, as built

- The ten process comparisons in pty-manager.ts: eight ask isCurrent(run) (the I/O guard, the
  SSH push's two, both output routes, both launch timers, and the chunked writer, which takes the
  run since review round 1; the two output routes then moved into emitRunOutput in S2.3). Two
  compare the current run's process with a process handed in, because no run is in reach there
  yet: the bundled ConPTY watch and the help folder's ending (a provider package hands in the
  process; agentRunFolders becomes a run field in a later step).
- The two writes of appStartedCli are `if (isCurrent(run)) run.appStartedCli = ...`.
- The four comparisons outside pty-manager.ts (the two providers' take-overs, the second
  provider's local launch, the launch bindings' pane) read runsById, a read-only view in the old
  map's shape, until S2.7.
- The record's shapes are plan section 2.1's with what later steps add left out: no scopes,
  sequence number, ending set, input, transport or provider part, logging run or ended promise.
  Two names stay as the code has them until the step that changes their readers: the run's
  process is `ptyProcess` (the view and the provider types read that name), and the parked
  session end is `abandonedTeardown`. The Restart mark is on the record, not a tab part (no tab
  part exists yet); it is a number so the bound drops the oldest first, as the set did.
- Every exported function of pty-manager.ts keeps its name and answer, getActivePtySessionIds
  its order too.

### Line counts

src/main/pty-manager.ts: 7464 lines at the base, 7404 after S2.2, 7400 at the tip.
PTY_MANAGER_LINE_CAP in scripts/ci/pr-numbers.mjs is still 7464; this lane does not own that
file.

### Tests and runs (local, through the host's safe runner)

- The typecheck (tsbuildinfo removed first), after each source commit.
- Every test that imports or reads a changed file (git grep over tests): 236 files, 5018 tests
  passed, 20 skipped, none failed. Twenty files that carry the host quarantine header were not run
  here; they run in CI.
- The plan's named tests among them: the restart-race and refresh-wait suites, the two route
  tests, launch-bindings-take-over, session-helper-take-over, kept-sessions, the teardown ledger,
  and S1's own suites, unchanged.
- The WP1 legacy provider-word gate (tests/wp1/) first (8/8) and last, and
  tests/wp1/traceability.test.ts.
- Mutants, each red and then put back: the base's output checks (three), the liveness pins, the
  directory's two orders, the ledger's cross-check, and S2.3's run check and run choice.

### Review round 1 (an independent review; fixes as new commits on top)

- Two waits in a row, the case the plan names for S2.2 (a sign-in refresh, then the project
  check on the re-entry). Its only test was host quarantined and had not run for this branch.
  session-liveness.test.ts now pins it on this machine: a Restart onto an account, the replaced
  process exits during the first wait, the second wait refuses, and the session ends once (one
  exit, not live, not live or starting, the account's hold released). The project check's verdict
  is scripted, and the account's folder is not linked, hardened or checked; a terminal with no
  account reaches none of the faked seams, so the earlier pins run as before. Red under a mutant
  that re-enters without the carried end.
- The chunked writer takes the run and asks isCurrent(run); two pins written first on the old
  code (a paste into a running terminal stops when the run is no longer current; a paste typed
  while the launch line is pending is given in full when the hold ends). Each red under its
  mutant.
- Four pty-manager.ts comments that described the removed maps now use the directory's terms,
  each the same number of lines.
- The directory's run doc names no provider; a pin reads the module's text for every provider id
  (red on the old doc).
- A run that adoptRun replaces in place, with no kill, is `ending`, as a killed one (no spawn
  does that today; nothing decides on the phase yet). Pinned; red without the change.
- isCurrent's doc points at emitRunOutput's written-out copy of its rule, and a run-output case
  asks both in every state of a run (red when isCurrent alone is widened).
- pty-manager.ts stays at 7400 lines.

### What S2.1.2 must pick up

- The plan says the reader answers five facts; launchProviders, the fifth store moved, has never
  been one of the ledger's 40. Make it a fact, or record why not.
- session-output-by-kind covers this computer's kinds and legacy SSH; the three kinds through the
  helper on another machine keep their own route tests. Add them to the by-kind table when their
  sites read the run.
- Lower PTY_MANAGER_LINE_CAP to the new count (7400) in the lane that owns pr-numbers.mjs.
- Comments that only name the old stores as history stay until S2.10 removes the old names.
- The twenty host-quarantined files that read a changed file (among them the refresh-wait,
  stale-exit, canvas link and managed-deferral suites) have run nowhere for this branch: the
  lane's CI dispatch runs no unit Test job. The aggregate PR's ci-run Test job is their first run,
  and its PR body should cite that run.

### ADR-009 note for #320 (each security-sensitive touch)

- PTY (`pty-manager.ts`, in the SSH statusline blast radius): no argv change. The legacy SSH
  path's sentinel extraction is the same function on the same raw chunk, still run only for the
  current process and before the send. No file of the radius other than pty-manager.ts was
  touched. Review round 1 changed pty-manager.ts only in the chunked writer's liveness check
  (the same answer, read from the run) and in comments.
- IPC: no channel added or removed; the terminal output channel, the synthetic exit of a
  cancelled fresh start and every send keep their name, payload and window. No preload or
  `webPreferences` change.
- The canvas ownership lease reads isPtySessionLive, whose meaning and two writers are unchanged
  and pinned at each moment above.
- The SSH targets and every credential-bearing store are untouched.
- No new attack surface found; recorded for the pre-stable round (#320).
