## 2026-12-07 -- beta.31 L17: a recorded helper was left running when the run's root pid was reused

CI run 47758152053 (ci.yml dispatch, windows_tests, lane L9's tip 1df22eae1, a renderer-only
change) failed one test of 8815 on windows-2025, Test part 2 of 4: `tests/wp1/fake-cli.test.ts:441`,
"... failing at once: settled soon after its exit, with the real error (not a timeout), and its
helper ended", `expect(alive).toBe(false)`. The same test passed on windows-11-arm at that tip.
Owner rule: pre-existing issues are fixed, and a flaky test is root-caused, never retried green.

### How often (CI history)

The 40 most recent failed ci.yml runs (the cap) reach back to 2026-12-05T17:57Z, about 36 hours,
not 21 days. Every failed Windows Test job in them was searched for `fake-cli.test.ts`.

| Window | ci.yml runs | Runs with Windows tests run | Windows Test jobs failed | Jobs naming fake-cli.test.ts |
| --- | --- | --- | --- | --- |
| 2026-12-05T17:57Z to 2026-12-07T05:41Z | 84 (40 failed, 40 passed, 3 cancelled, 1 running) | 41 (9 more skipped them) | 28, in 10 runs | 1 |

| Run | Branch | Job | Line |
| --- | --- | --- | --- |
| 47758152053 | feat/b31-l9-reorder | 146426129812, Test part 2 of 4 (windows-2025) | `fake-cli.test.ts:441` (`expect(alive).toBe(false)`) |

The file runs once per Windows image per run: about 82 runs of it in the window, 1 failure. The
other 27 failed jobs failed on other files (remote-helper real-shell and post-connect files, the
temp-folder check, managed-launch, quarantine headers, and others), none on this one.

### The mechanism (file:line at the lane base 6dc99b0f5)

- An exec run (a review or the text-only analysis) settles 2 s after its root exits
  (`review.ts:196` passes the settle; `cli-runner.ts:1383-1387` arms it), then ends what is
  provably left of the run (`cli-runner.ts:1228-1245` calls the leftovers step,
  `cli-runner.ts:929-974`).
- What is provably the run's comes from process-table reads taken while it ran: at the spawn, at
  the first output, and at 1, 2, 4 ... s, at most 2 at once (`cli-runner.ts:1364-1371`,
  `:908-927`). Each read records the root and everything below it by pid AND start time
  (`cli-runner.ts:1016-1067`). The leftovers step waits for reads still under way (`:936`), reads
  the table once more, and names what the records prove (`cli-runner.ts:1103-1146`), then one
  taskkill with exactly those pids.
- `cli-runner.ts:1112`: `if (rows.some((e) => e.pid === rootPid)) return []`. If ANY process
  holds the root's pid by that last read, nothing at all is named -- the records' own proofs
  included, which rest on each process's own pid and start time and never on the root's pid.
  Windows gives a freed pid to a new process within seconds (measured on this runner for beta.15:
  freed pids held 3 to 21 s later by node.exe, conhost.exe and powershell.exe,
  `2026-11-23-windows-worker-crash-pid-reuse.md`), and the last read runs 2 s after the root (the
  shim's cmd.exe) exited, itself starting a powershell.exe and a conhost.exe.

Why this, and not a slow read: the failing test took 13827 ms, of which 8000 ms is the test's own
wait for the helper to go, so the run settled in about 5.8 s -- the fake's 3 s, the 2 s settle,
and under a second for the leftovers step, its table read included. The deadline test in the same
file moments earlier took 3397 ms for a 3000 ms deadline: a full table read plus taskkill in about
0.4 s. With reads that fast, the read at the first output (the fake starts its helper before it
writes) answered while the fake had about 2.5 s left to run, so the records held the helper by
its pid and start time. What then names nothing: the root's pid held again (`:1112`), or the last
read failing outright. The CI log carries no pids, so the reuse in that run is inferred from this
timing, not seen. Deterministic reproduction: the runner-level test below is red on 6dc99b0f5 (no
taskkill at all); the same test with the new holder on another pid passes on 6dc99b0f5, so the
reused root pid is the only trigger.

"Exits before the first read answers" is already handled (the step waits for reads under way,
`:936`, pinned by an existing test); what matters is whether a read CAPTURED the table while the
helper's parent still ran.

### The fix (`cli-runner.ts:1113-1160` now)

- The early return is gone. A row at the root's pid is never named, whoever holds it (`:1131`,
  and the walk below named processes skips it, `:1153`).
- Only the root-parent rule rests on the root's pid. It keeps a creation-time check against the
  holder (`:1127`, `:1135`): a row naming the root's pid as its parent counts only if it started
  inside the root's lifetime AND before the holder did. A process never starts before its parent,
  so a row started before the holder was not the holder's child; the holder's start time comes
  from the same table and clock as the row's, so it also bounds a holder that looks as if it
  started inside the root's lifetime when the app's clock and the table's disagree.
- The records' proofs are unchanged and no longer voided. No timeout, retry or read schedule
  changed. POSIX is unchanged (its leftovers step signals the run's group, `:939-946`).

Tests (`tests/wp1/cli-discovery.test.ts`, the runner's unit tests): the pure reproduction and the
runner-level one (red on 6dc99b0f5, green now); one pin case for the holder bound, its boundary
and the root's pid never named. Two pinned expectations change with the rule: the root's
children with its pid in use again (`[]` before, now those started before the holder), and the
quit's step (a recorded member is still named with the root's pid held). Five mutants, each red:
the old early return (5 tests), no holder bound, the bound made inclusive, the root's row allowed,
the walk allowed to take the root's pid (1 each). `fake-cli.test.ts:441` is unchanged (no wider
wait); it is HOST QUARANTINE and is proved in CI only.

### Limits

- A helper whose parent no read saw running after the helper started cannot be proved the run's
  from a process table: once that parent has exited nothing ties its pid to the run, and a
  stranger could have held it. It is left running, never a stranger ended in its place. This is
  the sub-second residual already on record (the VM re-check at 2499766e: 1 of 15 fast failures
  on the npm route). A read cannot close it however it is timed: a helper started milliseconds
  before its parent exits (the VM's suspended git, 3 ms) is caught only by something that holds
  the run from its spawn, a Windows job object, which needs native code (the session helper or a
  native module), outside this lane's files. Follow-up for the owner's backlog.
- Pre-existing and unchanged: the clock disagreement at the end of the root's lifetime for a
  process that took the root's pid and has gone again; the autumn repeated hour of CIM's local
  start times.

### ADR-009 note for #320

The change decides which pids a taskkill ends. Not on the ADR-009 path table, recorded anyway
(fail closed); betas skip the pass, so this is the pre-stable round's attack list:
- make the step name a process that is not the run's: a process at the root's pid (any start
  time, any parent, below a named process); a child of that process started with it or after; a
  holder whose start time reads as inside the root's lifetime;
- forge a recorded member: the same pid and start time as a member (needs a reused pid inside
  the same millisecond as the original's start);
- the clock edge: a process that took the root's pid and exited before the last read, with a
  child it started right at the root's exit.
No unfixed vulnerability is described here.
