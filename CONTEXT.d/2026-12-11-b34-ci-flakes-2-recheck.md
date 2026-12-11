## 2026-12-11 -- beta.34 lane FL2: the six NITs of the independent recheck (tip a45a8c251)

The independent recheck of lane FL2 (fragment 2026-12-10-b34-ci-flakes-2.md) left six NITs. What each got: 1 and 4 change
behaviour or a test, 5 adds an assertion, 3 is a doc change, 6 restates the same bound in
calibration units (unchanged), and 2 is documented as a known edge with no behaviour change. Where this fragment and the lane's first one differ,
this one is the later word.

### 1. A throwing End left the Restart's mark set (pty-manager.ts endSshRemoteForRestart)

The mark was taken back only when End answered with an outcome other than completed. If End threw
(its build of its command, before anything is dialled, for example claudeSshSurface) or rejected,
the mark stayed, and restartRun.ts reads a throw as "not ended" and stops the Restart: the
session's own later exit would then have read as a restart. In practice End is built never to
reject, and a live SSH run already needed the SSH-capable provider, so this was unreachable; it is
closed anyway, because the doc promised the take-back whenever End did not end the remote session.

Fix: endSshRemoteForRestart is an async function, so it still runs up to End's call in the
caller's turn (the order-sensitive part: an async function runs to its first await synchronously)
and a throw and a rejection take the same path: the mark is taken back (only when this call set
it), the throw goes on to the caller, as a rejection, which is how the async IPC handler already
passed it on. Test (tests/unit/main/ssh-restart-end-marks-restart.test.ts, 6 tests): End's
command build throws; the call rejects with that error, nothing is dialled, the mark is gone and
the session's later exit ends the count once. Mutant, red: no take-back on a throw (the one test).
The rejection and the throw share one handler, so the one test covers both.

### 2. A Restart refused after a completed End leaves its Services row (documented, no change)

After a completed End, the ssh client's exit uses up the early Restart mark. If restartHere then
refuses the Restart (useRestartSession.ts refuseRestart), the Services count has already been
restarted quietly, not ended, so its row for that session stays until the tab closes (before this
lane the exit logged "session ended" and dropped it). Practically unreachable: restartLaunchRefusal
applies only to a tab whose launch started nothing, and a tab under tmux with a live ssh client did
start something. No behaviour change; recorded here as a known edge.

### 3. A launch taken by a tab already ending calls neither driver step (helper-pty.ts doc)

When the holder takes the launch but the tab is already ending or exited, runLaunch returns before
both `launched` and `launchRefused`, so a `beforeLaunch` switch is neither counted nor taken back
and the route keeps the closure that holds the loopback MCP entry. Harmless (the session is ending
and its files go), but the driver contract did not say so. The doc of `launchRefused` now does.
Comment only.

### 4. The held-timer guard counted any 300 ms timer (teardown-ledger-helpers.test.ts)

holdingLaunchLineTimers holds every timer of exactly 300 ms set during the respawn, and the guard
checked `held > 0`, so a later unrelated 300 ms timer in the respawn would have been held without a
word and could have hidden a timer-driven change from the stale read. The guard now expects exactly
1 held for a respawn that holds its launch line (pty-manager.ts sets one such timer per spawn, on
each of its two launch paths). Mutant, red: a second 300 ms timer beside each launch line timer
turns the 4 helper-here P3.1 and P4.1 cells (Claude Code and terminal) red with "expected 2 to be
1"; the old `> 0` would have read the same 2 as held.

### 5. The owner-only warm-up did not assert its first call (owner-only-folders-real.test.ts)

The `beforeAll` warm-up printed the rule's first-call result and did not check it: a call that
returned a failure detail but still made the folder, which the icacls read needs, would have been
absorbed under the 90 s bound. It now expects `[[true, 'owner-only']]` for its one new folder (the
result the file's own "one it makes" test expects), keeping its per-call bounds. The file is
HOST QUARANTINE (CI only): the assertion is typechecked here, and proved by the windows jobs of the
CI run below, not run on this PC, and no mutant of it could be run here.

### 6. The redaction time bound is stated in calibration units (review-support.test.ts)

H5 of the first fragment scaled each ms bound by `max(1, cal / CALIBRATION_MS)` with the 5 ms read
on the dev workstation. The same arithmetic is now stated as the finding asked: the redactor may
cost up to ms / CALIBRATION_MS times the fixed workload (10 units for the 50 ms bounds, 30 for the
150 ms ones) and never less than the old ms, and the failure message names both times and the
units. The constant now only turns the old bounds into units. Be exact about what this is: the
bound, on every machine, is the one the first version had (the two forms are the same inequality),
so it is not tighter or looser on CI than before. What it records is that the room, on a
slower machine, is the same number of workload runs as on the reference one: about 6.5 times the
redactor's cost at rest (150 ms against 23 ms), where an unscaled bound gave about 2.5 times on a
runner 2.4 times slower. A regression under about 6.5 times is not caught on any machine; that is
the price of a time bound that does not flake. Proof, on this file: NAMED_FIELD with its lookbehind
put before its lookahead turns it red (12.9 units against 10 on the first ordinary input); a clock
that runs 7 times slow leaves it green and turns the same bound without the scaling red (158.5 ms
against 150).

### CI

Run 48709808539 on 1f1a0006c: 28 passed, 19 skipped, 1 failed: Test part 4 of 4 (windows-2025),
tests/unit/main/pty-spawn-claude-start-lookup-bound.test.ts:501 read 'still held'. Not this lane's change:
that test did not mock the Ask Conductor mod's look-ahead (a real Claude Code version read and, for a
version that takes the mod, a mkdir and hardening), which the spawn awaits after the help folder's runs
end, so on a loaded runner it outlasted the test's wait. The test now answers that look-ahead at once;
the job was not re-run, a new run is dispatched on
the fix.

Run, on the final tip, with helper, windows_tests and remote_helper_e2e on: see the report that
carries this commit; not recorded here, the run is dispatched after this commit is pushed.

### User-facing surfaces

Nothing: a doc comment, test changes, and an End that takes its mark back in one more case no
user can reach. No changelog entry (the cut writes it). No Feature Guide, tips, tour or README line.

### For the ADR-009 pass before stable (planning #320)

One addition to the list in the lane's first fragment: pty-manager.ts endSshRemoteForRestart now
takes the Restart's mark back when End throws or rejects as well as when it answers with another
outcome than completed; it only ever clears a mark this same call set. It is an async function, so
the order-sensitive part (the mark set and End's target read in the caller's turn) is unchanged.
pty-manager.ts is in the SSH statusline blast radius; the change is in the End and kill-reason
path only, not the statusline routing or the sentinel parsers. The live SSH matrix was not run.
