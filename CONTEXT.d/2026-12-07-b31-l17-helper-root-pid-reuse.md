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

### The fix (`cli-runner.ts:1113-1160` at 8f347496f)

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

### Review round 1 (independent review of 123d60bad; line numbers at bef2c5ed1)

- NIT, fixed (9cf7c2777): in the exit and stop paths the root's own row, still listed as it
  went, was taken for a later holder of its pid, and the holder bound then rejected every real
  child (all start after the root): the root-parent rule was silently off. The leftovers rule
  (`cli-runner.ts:1176`) now sets that row aside by the start time the records hold for it,
  and bounds the rule by the earliest row at the root's pid the records do not hold, wherever
  it is listed (`:1187-1194`, `:1202`). An unrecorded row there still counts as a holder (a
  leftover missed, never a stranger named). The quit's own filter of that row is gone: it is
  the same rule, now in one place.
- MINOR, fixed (9aef0f58b): the quit took the end of the root's lifetime after its synchronous
  table read. It now takes it when the trees' `/T` (or each root's fallback) has returned
  (`:687`, `:696`, `:887`). The widening the review described (a process takes the root's pid
  during the flush, starts a child and exits) cannot happen on Windows: a pid is not handed on
  while a handle to its process is open, and the app holds the root's handle until its exit is
  handled on the event loop, which a synchronous flush does not reach. So this is defence in
  depth: the bound no longer rests on the handle's lifetime. Both directions are pinned: a child
  listed as started 2 s after the `/T` returned is not named, one started while the `/T` ran is.
- MINOR, fixed (bef2c5ed1): a step for an observed run that ends nothing now logs one line,
  `no leftover kill for <root pid>: <why>` (`:957-962`, `:968`, `:973`, `:1114-1150`): the table read
  failed (exit code, kill or signal, and the stderr of a failed command), gave no answer in its
  bound or not a list; no read recorded the run; none of the N recorded processes is running, or
  only the root's own row is listed; and the image name of any other process holding the
  root's pid. On POSIX the same line when no group is signalled. A repeat of the CI failure, or a
  field report, then says which path the step took. A run never observed still says nothing.
- Tests: 4 new cases and 2 added to the quit test in `cli-discovery.test.ts` (158 tests).
  Mutants, each red and each restored: N1, N2 (the root's row as holder; the first row only),
  Q1, Q2 (`until` after the read; before the `/T`), L1 to L8 (each log call site silenced, the
  holder name dropped, the command line kept, the root-only, timeout and no-records reasons).

### What is done and what is not (scope matrix)

The lane's scope asked that a helper be ended "on every platform ... however fast the run exits
and however slow the process-table read is". That is met for one path only:

| Platform | Case | State |
| --- | --- | --- |
| Windows | a helper the reads recorded; the root's pid held again by the leftovers read (the CI failure) | fixed, 8f347496f; deterministic tests red on 6dc99b0f5; one green CI run cannot prove a 1-in-82 race gone |
| Windows | the root's own row still listed at the leftovers read | fixed, 9cf7c2777 |
| Windows | the quit's window | tightened, 9aef0f58b |
| Windows, POSIX | a step that ends nothing | says why, bef2c5ed1 |
| Windows | a helper whose parent no read saw running after the helper started | OPEN; filed as aicc_planning#545 (private) |
| POSIX | a helper still in the run's group while a recorded member runs | ended (group signal), unchanged |
| POSIX | a helper still in the run's group, no recorded member running | OPEN; reasoned, not measured; filed as aicc_planning#545 (private) |
| POSIX | a recorded helper that left the run's group | OPEN; reasoned, not measured; filed as aicc_planning#545 (private) |

Windows, open. Once a helper's parent has exited, only a read that saw that parent running after
the helper started ties the helper to the run (`:1203-1210`); with no such read, a stranger could
hold the parent's pid, so the helper is left running. That covers two cases. One is the
sub-second exit already on record (the VM re-check at 2499766e: 1 of 15 fast failures on the npm
route; a helper started 3 ms before its parent exited). The other is a helper started after the
read schedule has stopped (`:934`: it stops after two scheduled reads in a row find the chain
alone). No read timing closes this. It needs something that holds the run from its spawn: a
Windows job object (native code, in the session helper or a native module, outside this lane's
files), or on the npm route starting the native binary directly, so its helper is the root's
direct child and the window rule takes it with no read (the VM's direct route: 10 of 10 clean).

POSIX, open (no Linux or macOS on the lane's machine, and a ci.yml dispatch runs no POSIX unit
tests, so this is reasoned from the code, not measured). The run starts detached (`:1419`), so
its root leads its own session and process group, both numbered with its pid. After the root
exits, the step signals that group only while a recorded member runs with its recorded start
time (`:968`), and never ends a pid.
- Not signalled: a helper still in the group when every recorded member has gone, for example
  one started after the last read. The table carries no process group or session id (the
  `/proc/<pid>/stat` parse at `:487`, the `ps` columns at `:575`), so the step cannot see that
  the group still has members, nor whose group the number names once the run's group has
  emptied and the pid has been handed on. Signalling blind could reach a stranger's group.
  Closing it: Linux and macOS do not hand out a pid while it still names a live process group or
  session. So a live process in the run's session (Linux: field 6 of `/proc/<pid>/stat`; macOS
  reports no session id to `ps`, only `pgid`) proves the group is still the run's, with no
  recorded member needed.
- Not reached: a recorded helper that left the group (`setsid`, or started detached by its
  parent). The step signals only the group, never a recorded pid, where Windows ends the same
  helper by its recorded pid and start time.
- Not in this lane: either fix changes what the POSIX step signals, and only a pull request with
  `ci-run` or a push runs the Linux and macOS legs that would prove it on real processes. A
  POSIX helper the reads record while still in the group, as at `fake-cli.test.ts:441` (it starts
  before the first output, which is read), is ended today.

The three open rows are one follow-up in the private planning repo, aicc_planning#545, filed by the
orchestrator with its premise review (problem, evidence, still open, why now); this lane filed no issue.

Pre-existing and unchanged: the clock disagreement at the end of the root's lifetime in the exit
path, for a process that took the root's pid after the app closed the root's handle and has gone
again; the autumn repeated hour of CIM's local start times.

### Review round 2 (independent recheck of 1774cf065; test message and the open rows)

- MINOR, fixed: `tests/wp1/fake-cli.test.ts` (the failing-at-once test, HOST QUARANTINE, run in CI only)
  now reads the logger mock that `tests/unit/setup.ts` installs for every suite. It clears the mock's
  calls before the run and, when the helper is still alive after the wait, the assertion's message names
  the helper's pid, says it outlived the run, and carries the runner's `[codex]` log lines (the leftovers
  step's `no leftover kill for <pid>: <why>` line among them, or `none`). A repeat of the CI failure then
  says which path the step took. The assertion is still `.toBe(false)`; `GONE_MS` (8000) and `exitMs` are
  unchanged, so nothing is widened. Proved by typecheck and a mutant of the message's words here, and by
  one CI dispatch with windows_tests (the file runs only there).
- MINOR, fixed: the three OPEN rows of the scope matrix cite aicc_planning#545 (private).

### ADR-009 note for #320

The change decides which pids a taskkill ends. Not on the ADR-009 path table, recorded anyway
(fail closed); betas skip the pass, so this is the pre-stable round's attack list:
- make the step name a process that is not the run's: a process at the root's pid (any start
  time, any parent, below a named process); a child of that process started with it or after; a
  holder whose start time reads as inside the root's lifetime;
- forge a recorded member: the same pid and start time as a member (needs a reused pid inside
  the same millisecond as the original's start); the same for the root's own row, which is set
  aside by its recorded start time and would then switch the holder bound off;
- the clock edge, exit path: a process that took the root's pid after the app closed the root's
  handle and exited before the last read, with a child it started right at the root's exit
  (inside the window by the app's clock, and no holder left to bound it);
- the quit path: the root's pid is held by the app's open handle for the whole synchronous
  flush, and the window now ends when the `/T` returned; attack whether either holds;
- the new log line: a process image name is written to the log (control characters removed,
  64 characters at most), as is a failed read's stderr (200 at most).
No unfixed vulnerability is described here.
