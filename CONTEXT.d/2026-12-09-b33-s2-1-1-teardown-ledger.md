## 2026-12-09 -- beta.33 lane S2.1.1, the teardown ledger, part 1 (planning #307 phase 3)

Lane S2.1.1 of beta.33, on branch refactor/b33-s211-teardown-ledger, on top of 4862cdfa9 (S1
merged). This is the phase 0 teardown test #307 asked for: a test that reads, as real state, what
`pty-manager.ts` still holds for a session after each way the session ends. Tests plus a reader;
no behaviour change. A hole the ledger finds is a row with an id, never a fix.

### What changed

- `src/main/sessions/launch-bindings.ts`: `sessionStoresForTest(id, keys)`,
  `SESSION_STORE_NAMES` and `sessionRunForTest(id)`. For one session the first answers, per fact,
  true, false or null. Null means a store keyed by a process, a lease or a conversation was asked
  without that key: a missing key list and an empty one both (review round, finding 1). The ledger
  fails on a null unless the tab declared the fact unholdable and says why (`Keys.cannot`); a
  fact declared unholdable that was keyed anyway fails too. `sessionRunForTest` hands back the
  process registered for a session, so a tab through the helper on another machine, whose process
  the test never makes, is keyed by its real process. The second provider's stores are named with
  that provider's word dropped. `LedgerStores` is the 22 names, each read-only (`has`), so a
  misspelt name in the port does not compile.
- `src/main/pty-manager.ts`: no new line (still 7,464). The 22 stores the launch-binding ports did
  not carry go in as one property, `ledgerStores`, appended to an existing line of the
  `setLaunchBindingPorts` call (line 7005). The restart-kill set is declared below that call, so it
  is read through a getter. `lifecycleCore()` leaves the property out, so no provider gets it.
- `tests/unit/sessions/teardown-ledger.test.ts` (new): the ledger, the order test and the ratchet.
- The plan said "about 15" stores reached no export. The count is 22: 16 were already in the port,
  and 22 + 16 = 38.

### The 40 facts and their classes

The ledger writes its expectations by lifetime class. They are not recorded. An ending fires
points: kill, gone (the exit is reported), grace (6 s with no exit), end (the session's end), and
land (a pending start lands). A fact whose class was released must read false. A fact that was
held before, and whose class was not released, must still read true.

- **run**: released at a kill or at the session's end. ptySessions, launchPendingSessions,
  pendingWrites, recentWrites, shellOnlyProfileHolds, sshNonceBySession, sshEntryNonceBySession,
  sshFlows, sshOscBuffers, lastResumeTarget, launchLeases, telemetrySources, hookFiles,
  hookedLaunches, hooksHeard, resumedById, refusedHookLogged, lastHookRollout, askSessions,
  folderSpellings, notIndexedSessions, claudeTranscripts, claudeFolders (23).
- **killTail**: released at a kill only. sshTmuxWrappedBySession, endDispatchedBySession (2).
- **kept**: released at a kill unless the setup mark is kept. It is kept when the kill is not a
  close, there is no tmux and no End was sent. sshTargetBySession, sshSetupTargetBySession (2).
- **gone**: released when the exit is reported or the grace runs out. agentRunFolders,
  windowClosersOnExit, endingRuns (3).
- **end**: released at the session's end. livePtySessions, sessionMeta, indexedRuns,
  gatewayTokens (4). A grace with no exit should run it when the process is gone, and today does
  not: hole H2, below.
- **start**: released when the pending start lands. refreshWaitSpawns (1).
- **restart**: released at the session's end or when the next spawn lands. restartKills (1).
- **bounded**: never released at an ending. keptConversations, contextRollouts,
  uncertainConversations, takenLeases (a weak set) (4).

lastResumeTarget is never held at an ending of part 1's kinds: the Claude Code launch that follows
its capture consumes it. The acquisition guard fails if it is ever seen held. Every other fact is
held by at least one kind.

### Tab kinds, endings and rows

- 11 tab kinds in four families, each across P1, P2, P3.1, P3.2, P3.3, P7.1, P7.2 and P7.3:
  - this computer through node-pty: terminal, Claude Code, the second provider;
  - the same three through a fake session-helper manager;
  - legacy SSH: Claude Code in a container, the same left running in tmux (a variant of the same
    kind, added to reach the tmux fact), and a terminal that sent End;
  - through the helper on another machine: Claude Code, the second provider, terminal.

  That makes 162 checked cells, and 105 tests in all: the 102 cells and rows of the first round, the reader's two tests and the ratchet counter's self-test.
- Each snapshot is cross-checked against five public answers, each against something other than
  its own reader:
  - isSessionWritable and getActivePtySessionIds (against ptySessions);
  - isSessionLiveOrStarting (against ptySessions or refreshWaitSpawns);
  - isPtySessionLive (against the calls that set the mark: the test records markPtySessionAlive
    and markPtySessionGone, review round finding 2; and against the reader's answer, recheck
    finding 1). The reader answers that fact by calling isPtySessionLive, so today the second
    comparison is a self-check. It becomes the cross-check once S2.2 re-points the reader at the
    directory (record.live): an isPtySessionLive left reading a set nobody writes any more then
    differs from the directory, and the ledger fails;
  - the integrity monitor's reset or end.
- Keyed facts: the three keyed by a process, a lease or a conversation (windowClosersOnExit,
  takenLeases, uncertainConversations) are read over the keys the tab holds. Every tab keys
  windowClosersOnExit by its real process. A tab with no lease or no claimed conversation declares
  takenLeases and uncertainConversations unholdable, with the reason: no account lease and no claim
  on this computer (the terminals, Claude Code, SSH), or its launch runs on the other machine (the
  remote tabs). Each second-provider tab on this computer claims a conversation of its own.
- P3.1 (a stale exit) uses an equality rule. Every fact that is not in the gone class reads the
  same after the stale exit as after the respawn.
- P7 rows:
  - a sweep leaves the SSH targets under a setup mark;
  - spies show forgetRemoteHelperTab and keptTabClosed are never called by a sweep, and are
    called once each by a close (P2);
  - the fake manager's tabClosed is asked by P2 only, and its kept launches are never touched.
- The second provider's rows:
  - its lease is released when its process ends, not at the kill;
  - its run-ended answer is false while the old run ends, true after its exit, and true on the
    next call after the 6 s grace;
  - its kept conversation survives the kill.

### Hole rows

- **H10, new, found by the ledger.** At P7.2 and P7.3 (a quit that times out, and a kill-all), a
  killed agent run's folder entry (agentRunFolders) has no grace. It waits for a reported exit. The
  row asserts the entry is still held, so the fix flips the row.
- **H2, from the plan, now a row (review round, finding 4).** At the graced snapshot of P7.2 and
  P7.3 the exit was never reported, and the session's end still does not run. The test answers
  `process-alive` for its stand-ins (a killed stand-in is gone; nothing real is asked) and asserts
  that premise at the grace, then asserts the four end facts (livePtySessions, sessionMeta,
  indexedRuns, gatewayTokens) still held. The end class releases at a grace too, so S2.6's fix
  turns these rows red and the fix deletes them. The remote family runs on real timers and has no
  graced snapshot.
- H1 (a stale exit releases nothing) is the P3.1 equality rule. A respawn of a different kind is
  part 2.

### Order test and ratchet

- The order test records the first release of each named call, as on the base, for a close and
  for a natural exit of the second provider's tab.
  - Close: gatewayUnregister, kill, unbindLaunchProvider, resetSession, unbindLaunchTelemetry,
    unbindLaunchRegistrations, stopWatchdog, clearSessionMeta, markPtySessionGone, endSession,
    unbindLaunchFiles, the three settings files, clearClaudeAccount, stopWatchingAccountIdentity,
    teardownVisionSession, pty:exit.
  - Natural exit: clearSessionMeta, markPtySessionGone, endSession, unbindLaunchFiles,
    gatewayUnregister, the three files, unbindLaunchProvider, resetSession, unbindLaunchTelemetry,
    unbindLaunchRegistrations, stopWatchdog, clearClaudeAccount, stopWatchingAccountIdentity,
    teardownVisionSession, pty:exit.
  - Three hard pairs:
    - registrations are dropped before the Watchdog stops;
    - the kill comes before the provider's cleanup;
    - the gateway token is unregistered before the process is killed.
- **The ratchet is 38.** That is the number of module-level maps and sets in `pty-manager.ts`; it
  may only fall, and each one is a fact of the ledger. The plan counted 38 before S1, and S1 moved
  no store. It counts by syntax now (@babel/parser), so a store whose type annotation holds an
  equals sign, or whose `new` starts on the next line, is counted too (review round, finding 9).

### Drifted line numbers (the plan read the file before S1 merged)

| What | Plan | Now |
|---|---|---|
| ptySessions.set | 6705 | 6703 |
| markPtySessionAlive | 6801 | 6799 |
| onExit | 6802 | 6800 |
| finishSession | 6836 | 6834 |
| restartKills at the session end | 6875 | 6873 |
| parked teardown | 6941 | 6939 |
| stale-exit skip | 6950 | 6948 |

These lines still match the plan:

- cleanupSessionResources at 7122-7193, with 7181 and 7192 inside it;
- the head and tail of endLiveRun: 7279, 7319, 7322, 7324, 7343, 7352 and 7372;
- the sweeps at 7387-7391 and 7429.

The new public answers are at 7447 (getActivePtySessionIds), 7453 (isSessionWritable) and 7462
(isSessionLiveOrStarting).

### Mutants (each run in the background, the source put back after each)

There were 45 mutants. 44 went red and 1 survived.

- 38 of the 40 facts go red **by state**. For 34 of them, a release line was removed. For the 4
  bounded facts, a release was added at the kill. The mutants also covered both releases of
  ptySessions, the lifecycle unbind of launchLeases, and the rule that keeps the setup mark.
- refreshWaitSpawns goes red **only by a call**, the integrity count's endSession. Its release
  when the start lands is made twice: by the prepared spawn, and by that spawn's own kill
  cancelling the wait. With the first removed, the second runs the parked teardown. The fact still
  reads false, and the session is ended once more.
- launchLeases: removing the kill's release is red only through the lease row (the lease is
  released at the kill, not at the exit). Removing the lifecycle unbind's release is red by state.
- **The one survivor** is the cleanup's own `sshFlows.delete` (7179). The flow's `destroy`,
  called on the line above it, deletes the entry too (5160). Removing both, or removing the
  destroy and its delete together, is red.
- lastResumeTarget has no mutant, because it is never held.

The test prints its own count, and the round fixed it (finding 3): 35 facts released and proved by
state, 4 kept and proved by state, 1 never held; 19 rows proved by a call (the integrity count, the
session helper, T1's two calls, the lease, the carry and the order; the five public-answer
cross-checks of each snapshot are not counted); 2 release lines proved only by
a call (CALL_ONLY: refreshWaitSpawns' land release, through "a landing ends no session", and
launchLeases' kill-time delete, through "the lease is held while its process winds down"); 4 keyed
facts declared unholdable. The guard fails if a CALL_ONLY row was never met. A fact such as
refreshWaitSpawns is counted as proved by state (it reads false after the landing) while one of its
two release lines is proved by a call only.

#### Review round: mutants (each run in the background, the source put back after each)

Added to the 45 above. Each was run against the new file; where it says old, against the file
before the round with the old reader.

- The reader answers false over an empty key list: red, by the declared-unholdable check and the
  reader test (82 tests).
- A closer left behind on every process (windowClosersOnExit set at adoption, never deleted): the new
  file is red in all 24 remote cells, and in the other three families; the old file is green in all
  24 remote cells (it never read that fact there) and red in the other three.
- The live mark never set (the registry's markPtySessionAlive a no-op): red, and the first assertion
  to fail is the live mark's cross-check against its calls.
- lifecycleCore handing every port again: red, by the new reader test (ledgerStores is in it).
- Only the first claim lands (uncertainCodexConversations written only when empty): the new file is
  red in 15 second-provider cells and the guard; the old file is green.
- A store typed `Map<string, () => void>` added to pty-manager.ts: the new ratchet is red (39 against
  38); the old one is green.
- The grace ends the session when the process is gone (the S2.6 fix, mimicked in the lease's grace):
  red, as "livePtySessions (end) is hole H2: still held", for the second provider's tabs. This is
  the row that fix flips.
- Test side: the process table never says gone: red, in the 18 graced cells and the guard. The
  landing call row never met: red, in the guard.
- A misspelt store name in pty-manager.ts's port: `tsc` fails (TS2561); the old type compiled it.

### beta.33 user-facing surfaces

None. Nothing a user sees changes. There is no changelog entry, and nothing for app-knowledge,
the tips, the tour, the Feature Guide cards or the README.

### ADR-009 note for #320

- `pty-manager.ts` gains one property on an existing line. It hands 22 existing stores, by
  reference, to `launch-bindings.ts`. Only the test-only reader reads them, and
  `lifecycleCore()` keeps them from every provider; a test now pins that.
- Two of the 22 are credential-bearing: `sshTargetBySession` and `sshSetupTargetBySession` hold
  each SSH tab's end target, which can carry the saved SSH password and the sudo password (`SshEndTarget`).
  This lane widened their reach, read-only: the type gives the reader `has` only, the reader asks
  `has(sessionId)` and nothing else, and `lifecycleCore()` carries neither (the test names both).
  No value of either map is read anywhere.
- `sessionRunForTest` is exported from `launch-bindings.ts` and returns the registered process handle
  for a session id (what `ptySessions` already holds). It is a main-process module function, not
  reachable from the renderer; no IPC channel, preload or `webPreferences` carries it.
- No IPC channel, preload, `webPreferences` or argv change.
- No new attack surface found; recorded for the pre-stable round (#320).

### Open points

- The SSH statusline blast radius: `pty-manager.ts` changed by one property on an existing line.
  No sentinel parser and no SSH path changed. The live SSH matrix was not run here: there are no
  live hosts and no app runs on this PC.
- Part 2 (S2.1.2) covers the following:
  - the neighbour stores;
  - the sign-in tab, Ask, the partner terminal, and the take-over and kept starts;
  - the endings P4.1, P4.2, P5, P6, P8 and P9.
- Part 2 also owes a proof by state for two release lines part 1 cannot reach:
  - lastResumeTarget is never held at an ending of part 1's kinds (a spawn consumes it in the same
    call that sets it, pty-manager.ts:2760); a spawn that parks (P4.2) or fails (P6) after its
    capture is the ending that can hold it, so it has no mutant yet;
  - refreshWaitSpawns' land release (pty-manager.ts:2588) is proved by a call only, because the
    landing spawn's own kill clears the wait again; P4.2's parked spawn is the ending to reach it by
    state.
- The CI dispatch for this lane runs the Windows legs only. The Linux and macOS test legs belong to
  the PR's own run; if one goes red, look first at the remote family's real-timer waits, and never
  re-run it to get it green.
