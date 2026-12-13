## 2026-12-12 -- beta.36 lane S26: close the holes (S2.6)

Plan S2 step S2.6, on lane base 2124da521 (S2.5.1 and S2.5.2 merged), branch
fix/b36-s2-6-teardown-holes. Six teardown holes of plan 1.5 closed (H7, H9, H4, H3, H2, H1),
each with its test written first and shown red on the base for the hole's own reason, and the
per-row try of plan 2.3 (R1) under them. H10 (a killed agent run's folder entry has no grace)
is not this step's and keeps its exception row. No UI, no IPC channel, no preload, no argv
change, no adoption or migration surface.

### What changed, in commit order

1. `refactor(sessions)` 4a376b569, R1: every row of every release walk is its own try
   (release-table.ts:266 `walkRow`): a throw is logged by the row's name and the rows after it
   still run; the session's end point in the process-gone walk too. release-table.test.ts R1
   cases, 6 of 23 red on the base, green after.
2. `fix(sessions)` 6beb739c6, H7: the session's last effort level goes at its end
   (release-table.ts:201 row `effort`; pty-manager.ts:6910; effort-tracker.ts:116
   `forgetSessionEffort`); before, only a Stop event cleared it. holes.test.ts H7 block, 4 of 5
   red on the base. Ledger part 2: the H7 exception row (`effort lastBySession`) removed.
3. `fix(sessions)` 60c68a1e7, H9: the session's last canvas capture time goes at its end
   (release-table.ts:203 row `captureTime`; pty-manager.ts:6911; canvas-evidence.ts:235
   `forgetCaptureSlot`); before, only the test reset cleared it. holes.test.ts H9 block, 4 of 5
   red on the base. Ledger part 2: the H9 exception row (`canvas lastCaptureAt`) removed.
4. `fix(sessions)` 55ace3879, f0305aba2 and 968c7d1dd, H4: an EPIPE or EIO on a write or a
   resize ends the run through the release table (`endRun(id, 'io')`, pty-manager.ts:6832 and
   :6847; the I/O guard's grace kill, :396): the kill head, the kill, the cleanup, the kill
   tail. Before, only the run's entry went and a live process was never killed. On another
   machine the helper's three output routes answer with the run's currency
   (remote-helper/index.ts:108 `currentTerminal`), not their own `over` flag; the `detached`
   phase goes (session-directory.ts). holes.test.ts H4 block, 8 red on the base. Helpers
   ledger: the H4 exception row removed (P8 now asserts the output refused there too).
5. `fix(sessions)` 154524a4e, `test(sessions)` 744e56728 and 06da44cda, H3 (a behaviour change, below): the statements after the
   adoption are one try with the session's exit point armed first (pty-manager.ts:6587); a
   throw ends the run as `failed`, then the session once (`failAdoptedRun`, :6718;
   process-gone.ts:162 `sessionEndedBeforeExit`), then rethrows. holes.test.ts H3 block, 15 of
   15 red on the base ("the process is killed, once"). H3 had no ledger exception row.
6. `fix(sessions)` 5b8594deb, H2: every killed run has a grace (the kill row, pty-manager.ts:7043
   `confirmEndAtGrace`); at it the process table is asked (process-alive.ts, signal 0;
   process-gone.ts:121 `confirmGone`): gone, the session's exit point is reached then, once;
   still there, asked again every 30 s, ten times, then one log line names the process and
   what its scope holds; the tab is never told an exit for a live process. holes.test.ts H2
   block, 10 of 10 red on the base. Ledger: the H2 exception rows removed from part 1 and
   part 2 (the end facts at P7.2 and P7.3's grace); the exit order pin's three "close, its
   grace" entries now end the session at the grace.
7. `fix(sessions)` 73f2e02d2 and `test(sessions)` 6062e3af0, H1: five keys, a closed list
   (release-table.ts:245 `RUN_KEYS`): the binder's run, the gateway token, the three files,
   the account capture, the account watch. A spawn has its identity before it acquires
   anything (session-directory.ts:574 `spawnSeq`; `Run.seq`, `PendingStart.seq`), its session
   scope opens then (pty-manager.ts:2629), and each acquisition is claimed for it, then made,
   in one call (release-table.ts:356 `Scope.take`; session-directory.ts:580 `takeKey`):
   pty-manager.ts:6418 (the files), :6436 (the token), :6645 (the binder's run);
   claude/lifecycle.ts:54 and :58 (the account capture and watch); the second provider's
   token where its launch mints it (launch-bindings.ts:246); a take-over's token and files
   (launch-bindings.ts:503, review round 1 below). Six session-end rows are keyed and stay where they were; at a
   session's end each runs by id as before, skipped only for a key a newer run holds
   (session-directory.ts:588 `keyHeldByNewer`). When an older run's process is gone and its
   session goes on, the keys still its own are let go of by the release its claim gave
   (process-gone.ts:160 `letGoOfRunKeys`): at a stale exit (pty-manager.ts:6721) and when the
   start its exit was parked on lands (:6672, with the later parked exits' runs). The third owner is never in the key table and
   its doors go first, unchanged: a served session's token (launch-bindings.ts:652
   `releaseRunToken`) and files kept for an update (:659 `releaseRunFiles`). Vision, the
   canvas link, a pending name, the Services record and review usage stay at the session's
   end. holes.test.ts H1 block: 4 of 6 red on the base ("expected [] to deeply equal
   [ 'fx binderEndRun', ... ]"; the other two pin what must not change and pass on both).
   Ledger part 2: the H1 exception rows at P4.1x removed (seven facts and the binder's run);
   a Switch to a terminal now asserts each keyed fact let go of at the stale exit.

`pty-manager.ts`: 7180 lines at 2124da521, 7207 now (review rounds 1 and 2 below). The module-store ratchet
(teardown-ledger.test.ts `RATCHET`): 29 before, 29 after (no store added or moved).

### H3 is a behaviour change

A launch that threw after its process was adopted (a metadata write, the Watchdog's start,
the logging run's bind, the binder's registration, the live mark) used to leave that process
running with no exit handler: the session neither live nor ended until a later kill, and the
pty:spawn handler counted the tab as a running copy. Now the process is killed, the session's
end runs once (the tab is told it ended, code -1), and the error still reaches the caller; the
three callers that end a failed spawn see the session already ended and write only its
reason, so nothing is ended or told twice.

It is the one session end that does not wait for its process to be confirmed gone (H2): the
tab is told (-1), the account backed up and the credentials synced right after the kill, since
the start failed and its tab is told now. Its record goes at the process's exit, or at once
when the throwing statement was the exit listener's own registration (no exit can be heard:
process-gone.ts:176 `sessionEndedBeforeExit` lets go of the run).

One pin outside the sessions suite changed with it: pty-spawn-waits-for-refresh.test.ts M2 (a
refresh wait's re-entry that throws after registering its process) pinned the old behaviour,
the process left running as the session; it now pins H3's (killed once, the tab told once, no
second end at a later kill) (744e56728, 06da44cda). That file is quarantined on this PC, so CI
found it: run 48968179196 red on M2 alone, run 48970368173 green after the pin.

### Ledger and order file

The order file (teardown-ledger.test.ts `CLOSE_ORDER`, `EXIT_ORDER`) is unchanged. The ledger
rows that changed are the exception rows of the six holes, removed as each fix landed; an
exception row with no id still fails. Only H10's rows remain. The exit order pin in
process-gone.test.ts changed for H2 and H3 only (named above).

### Review round 1 (independent review, verdict FINDINGS; each fixed in a commit on top)

1. MAJOR, H1: the account capture's key release was `clearClaudeAccount`, which also clears
   the account mark a run on another machine notes (`remoteProfileBySession`). A local tab
   Restarted onto another machine had its new mark wiped by the old run's stale exit. The
   release is now `forgetClaudeAccountCapture` (claude-account-identity.ts:65: the capture's
   two maps only); the session's end still clears all three (:67). 6b6ce15ef. Test: holes.test.ts
   H1, a Restart to legacy SSH, the mark noted, then the old exit: red without the fix
   ("expected [] to deeply equal [id]").
2. MINOR, H2: a run confirmed gone at its grace ended the session but stayed `ending`, so its
   record was kept when no exit ever came. The gone branch now calls `runGone`
   (process-gone.ts:136). 9731dfb70. Tests: holes.test.ts H2 (the record gone after the grace
   and after a later re-ask), process-gone.test.ts (gone at the grace, it leaves ending); 7 red
   without the fix.
3. MINOR, H1: a take-over's files (and the status address its lifecycle may write again) were
   not claimed. They are now a `launchFiles` key, claimed in `takeOverKeptLaunch` before the
   take-over acquires anything (ed51c1b3c), with its token (29a00fbb9, item 6). Test: ledger
   part 2, a take-over Restarted as a terminal, its stale exit: the three files go; red without
   the fix.
4. MINOR, remote and local alike: H1 and H3 were driven on two node-pty kinds only. Now:
   legacy SSH and the second provider's own tab in holes.test.ts (H1 Restarts, H3 at each
   statement after the adoption); the six helper kinds in teardown-ledger-helpers.test.ts (the
   keys each holds pinned at every cell, the respawn's keys kept at P3.1 and P4.1, an agent tab
   on this computer Restarted as a terminal letting go of its keys, H3 for all six). A helper
   tab on this computer holds the keys a launch here holds; one on another machine holds none.
   The part 2 comment and NOT_DRIVEN reason no longer call H1 open. 0c372ab81. A second stale
   exit a pending start does not keep lets go of its keys too (it leaked them before:
   d7f2fa1e6; session-end.test.ts's pin of that exit reads the releases, 4e91e3cab); round 2
   below moved that release from the exit to the landing or the parked end.
5. MINOR, H1: a spawn that failed before its adoption left its claims and its spawn identity
   in the key table. `dropSpawnClaims` (session-directory.ts:591) runs first in the three
   catches around the spawn (pty-manager.ts:2382, :2463, :2496). da5f371a3. Test: holes.test.ts,
   a throw at the output route's listener; red without the fix.
6. MINOR, H1: the key releases were closures copying the session-end rows. Now one function
   each: `endBinderRun` (pty-manager.ts:6883) for the binder's row and its key;
   `unbindLaunchFiles` is built from `releaseRunFiles` (launch-bindings.ts:641, :659); the
   token goes through the port at the session's end and through `releaseRunToken` (the served
   door first, :651) at a key release; the capture's release is the narrower step of item 1.
   The second provider's take-over token claim moved from its lifecycle to
   `takeOverKeptLaunch` (launch-bindings.ts:503), so it is released through the door: a
   provider package is handed its doors and never imports the launch bindings
   (providers/types.ts, LifecycleCore), and that file is not this lane's; the lifecycle file is
   back to the base. The account watch's release stays the claude lifecycle's composition of
   the same three calls as the session end's three rows (watch, backup, sync), which stay
   separate rows of the order file. 29a00fbb9. Test: holes.test.ts, a drift guard: each key's
   stale-exit release makes the calls the session's end makes for it, in order (the capture's
   narrower step the one named difference); red under a drift mutant (the sync dropped).
7. NIT, H2: the never-gone log line named the session scope (always empty: the keys are in
   the key table). It now names the keys still held, then the scope (process-gone.ts:145).
   063d7a946. Test: holes.test.ts H2, each key named; red without the fix.
8. NIT, process: the per-fix commits are to be folded at the squash merge (no amend or rebase
   on this lane). 3bc6c4d4b's subject fails commitlint's subject-case rule (`H1 to H4`): the
   squash message replaces it. R1 (4a376b569) is typed `refactor` but changes behaviour (a
   throwing row no longer stops the walk): read it as a fix. This fragment now names the M2 pin
   and the two CI runs (above).
9. NIT, H3: the session ends at the kill, before a confirmed end: noted above and in
   holes.test.ts's header. The H3 test's skip of the record check at the exit-listener point
   was stale on this tip: the record goes at once there (above); the check now runs for every
   point, and at that point right after the throw too.

Mutants this round (each alone; all red; holes.test.ts, then the helpers file): a stale exit
taking every key, whoever's (3, the SSH and second-again tests among them; 6, the helper P3.1
and P4.1 cells and the guard); no release at a stale exit (7, second-as-terminal among them;
2, both helper H1 tests); no H3 catch (29, all ssh and second cases among them; 6, every
helper H3 case); no `runGone` before an exit is heard (4, the exit-listener record checks);
the sync dropped from the watch's release (4, the drift guard among them).

### Review round 2 (recheck, verdict FINDINGS: three NITs; each fixed in a commit on top of 12749df5a)

1. NIT, H1: round 1's release of a second parked exit's keys (d7f2fa1e6) ran while the newer
   start was still pending, before it had claimed anything. The launch files' release ends in
   `forgetSessionTokenFiles(id)`, which works by the tab's id: a pending local Claude Code
   start that had set aside its token blanks in `pty:spawn` had them given back and its
   "started without" mark cleared by the older run's exit. Benign (the start sets aside again
   or takes a blank at its write, and with none it throws not-ready as before), but the one
   place in the lane where an older run's release came before the newer run's claims. The
   later exits now ride on the parked end (`ParkedEnd.later`, session-directory.ts:191;
   pty-manager.ts:6717): nothing is let go of while the start is pending. When it lands, the
   later runs' keys go with the first's (`letGoOfParkedKeys`, :6944, called at :6672, after the
   new run's claims). When it does not (a cancel, an abandon, a failed spawn, a destroyed
   window), they go just before that end's rows (`finishParkedEnd`, :6951: all seven callers
   that ended a parked session go through it), so a key the later run took again is not read
   as a newer holder's by the end's rows. The comment that called the first parked run the
   older one is corrected: either may be. c39d7b410. Tests: holes.test.ts H1 (a later exit
   gives nothing back by the tab's id and releases nothing while pending; the landing; the
   abandon, later keys then the end's rows; the newer run parked first and the older one the
   later exit) and session-end.test.ts's pin; 3 red without the fix.
2. NIT, H2: the never-ending line named every key in the tab's key table; for a stale run
   (a Restart's old process with a newer run current) those are the newer run's, and it said
   the session's end waited on it. It now names the keys of the run's own identity
   (`keysHeldBy`, session-directory.ts:612), names the scope only when this run's exit would be
   the session's end (no newer run, no pending start: process-gone.ts:147), and otherwise says
   the tab goes on and the exit is a stale one. Diagnostics only. 90d0222e3. Tests: holes.test.ts
   H2, an agent and a terminal Restart; 2 red without the fix, and a mutant that reads the
   tab's whole table again fails the agent case alone.
3. NIT, H2: `exited()`'s try/finally (the run leaves `ending` even when the walk throws) was
   pinned by nothing. R1 makes a throw from a real row unreachable (each row has its own try),
   so process-gone-walk.test.ts pins it with the walk stubbed to throw: the error reaches the
   caller, the run has left `ending`, its `ended` is true, its record is gone. Red with the
   finally removed. A second case drives the real walk with a session's end that throws and
   pins R1's reach. 567c70e70.

No source of a changelog line changed: the three NITs change what is let go of only between a
later exit and its parked end (invisible to a user) and a log line. The changelog lines below
stand as written.

Proof of this round: the sessions suite and the WP1 gate are in the lane's report with the CI
run on the final tip.

### Review round 3 (recheck of round 2: two NITs, fixed by the orchestrating session)

- Line numbers in this fragment are given at the commit of the round that wrote them; they are
  not moved to later tips. (The round 2 commit message says they were brought to the tip; this
  sentence corrects it.)
- The never-gone log line had two wordings, so a killed process whose tab has a start pending
  and no run yet read as "a stale one", though its exit parks on that start and is the session's
  end if the start does not land. It now has a third wording for that case
  (src/main/sessions/process-gone.ts confirmGone), pinned in tests/unit/sessions/holes.test.ts
  ("never gone while a start of the tab is pending"). Diagnostics only; no changelog line.

### Changelog lines for the cut

- H1: A tab restarted as a different kind (for example Claude Code to a terminal) now lets go
  of the old session's account watch, gateway token and per-session files as soon as the old
  process ends, instead of keeping them until the tab is closed.
- H2: Closing or quitting a session whose process ends without reporting it now finishes the
  session's clean-up a few seconds later, once the process is confirmed gone, instead of never.
- H3: A session that fails to start after its process has launched is now stopped and cleaned
  up, and its tab is told it ended, instead of leaving the process running unseen.
- H4: A session whose input or output breaks (a broken pipe or an I/O error) is now ended and
  cleaned up, instead of left running with nothing able to reach it.
- H7: A session's effort level is now forgotten when the session ends mid-turn, so it can no
  longer carry over to the next session in the same tab.
- H9: A session's canvas capture timing is now released when the session ends.

None ships with a live workaround, so no known-issues entry is added.

### ADR-009 note (betas skip the adversarial pass; one round before stable)

Security-sensitive surfaces this step touches, for the pre-stable round: credential custody in
the PTY teardown (when an old run's account capture, watch, profile backup and credential
sync run); the gateway token (registered through a claimed key, dropped at a stale exit);
the token files (the settings, the tool config and the status address file, each carrying a
token; removed at a stale exit); the account capture and watch (round 1: a stale exit lets go
of the capture only, never the account mark a newer run on another machine noted); a
take-over's token and files (round 1: claimed, released through their doors); a spawn that
fails before its adoption (round 1: its claims dropped, nothing released); the backup and the sync (now
only after a confirmed end, H2); the served-token and kept-for-update doors (unchanged, asked
first by every key release); process liveness by signal 0 at the grace (H2); the SSH status
line blast radius (pty-manager.ts's run end and session end, which every SSH tab walks; the
SSH parsers and sentinels are untouched); and remote-helper/index.ts (H4 only: the output
routes answer with the run's currency). The live SSH matrix is retired by the owner and was
not run.

### Bench (not committed; S2.5.1's method)

Real pty-manager, a stand-in Claude Code tab on mocked node-pty, closed through the pty:kill
handler then exited; 400 tabs a round, 7 rounds after a warm-up, heap read after a forced
collection; base (2124da521's eleven changed sources put in place) and branch alternately,
3 pairs.

- Close: medians 37.0 microseconds (base: 40.0, 35.5, 37.0) and 36.0 (branch: 36.0, 35.8,
  36.2). The session's end (the exit): 844.6 (844.6, 802.8, 854.4) and 809.2 (801.7, 844.5,
  809.2). Within the noise.
- Heap per closed tab over the 7 rounds: 138.2 to 140.6 bytes (base), 140.1 to 151.1
  (branch). Branch minus base after collection: a flat 0.29 to 0.38 MB at every round (the
  new code), not growing.
- Exit listeners per process: 1 and 1. 6 s grace timers per kill: 1 and 1 (H2 uses the
  run's one grace timer; its re-asks start only after the grace, only while the process is
  there).

### The 105 bytes per closed tab: traced

The growth S2.5.1 measured (105 bytes per closed tab, base and branch alike; 134 to 157 in
S2.5.2's runs, 138 to 151 above) is the bench's own record, not the app's: its stand-in for
the not-indexed window's closer pushes one tag string per killed run into an array the bench
never clears (3201 entries at the end of each run). With that array cleared each round, the
growth is 21 bytes per tab (base) and 8 and 5 (branch) over 7 rounds, against round-to-round
noise of about 140 bytes: no growth. A heap snapshot after the last round (branch, the array
cleared) holds no tab id of rounds 0 to 6; the 400 ids of the last round are held by the
bench's own locals (its stand-ins' exit callbacks). Verdict: the app retains nothing per
closed tab; nothing to fix.

### Mutants (each alone, its tests run; all red)

R1 one try around the whole walk (7 failed); H7 row dropped (99); H9 row dropped (99); H4 the
kill dropped from the `io` end (10); H3 the try narrowed (11); H3 the rethrow dropped (18); H2
the session ended at the grace with the process alive (8); H2 the backup run at the kill,
before a confirmed end (4); H2 the tab told an exit for a live process (36); H2 an unbounded
re-ask (1); H1 the key claimed after the write (3); H1 a stale release that ignores whose key
it is (15); H1 a session's end that ignores a newer holder (3); H1 a sixth row moved (review
usage let go of at the stale exit: 22; review usage keyed in the table: 1); H1 the served-token
door skipped (1); H1 the kept-for-update door skipped (1); H1 the parked landing letting go of
nothing (1).

### Tests and runs (local, through the host's safe runner)

- Typecheck (tsbuildinfo removed first): clean at every commit.
- The sessions suite (14 files, the quarantined one left out): 568 passed after H1.
- Every non-quarantined test file importing a changed module (519 files, 9 batches): green
  after H1 (11357 passed, 26 skipped).
- The WP1 provider-word gate: 8 of 8, first and last.
- Review round 1: see the tests and runs in the lane's report (CI run on the final tip).

### Open points

- H10 (a killed agent run's folder entry has no grace): not this step's; its exception rows
  stay.
- pty-spawn-one-at-a-time-rights.test.ts:696 uses a stand-in that throws while live; it still
  passes under H3 and was left as it is.
