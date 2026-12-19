## 2026-12-18 -- b40 WINPS40: the Windows PowerShell step test no longer waits 25 s for each start (#802)

Lane WINPS40 of 2.1.3-beta.40, small lane, built on the beta.40 aggregate (05fa7f578 at the start; the
lane's tip fb8dd7cb3), merged into loop/beta/beta40-aggregate by the integration merge, which also folded the
independent check's findings (1 MAJOR, 2 MINOR, 3 NIT; the parts marked "check" below). Source: the "Windows
PowerShell" row of tests/unit/remote-helper/machine-step-real-shell.test.ts took 88 to 138 s of its 180 s
limit on the Windows runners, against about 3 s for PowerShell 7 (run 50207990187: 138.6 s on windows-2025,
88.8 s on windows-11-arm).

### The cause

The app's argument list is not it. The test's environment on the runner image is.

- The row starts Windows PowerShell 5.1 four times through the app's own step start (`start(outer, command)`,
  `machineStepLaunchSpec`). `envOf` kept 12 names and dropped PSModuleAnalysisCachePath and PSModulePath, and the
  vitest home isolation gives each worker an empty LOCALAPPDATA. So each 5.1 start had no module analysis cache.
- The step script's first cmdlet (`Remove-Item` in `PS_TAKE_COMMAND`, session.ts) makes 5.1 analyse the module
  folders of the runner: 103 Az modules in one folder, 54 in Program Files, both ahead of `$PSHOME\Modules`. That
  took 17 to 35 s. PowerShell saves its cache about 10 s after it changes and the step exits before, so every start
  paid it again. The image ships a 1.9 MB cache and sets the machine variable for it; the test never passed it on.
- Probe run 50223071224 (windows-2025 and windows-11-arm, the step's own script): the test's start 25.9 and 24.9 s;
  `-NoProfile`, `-NonInteractive`, `-NoLogo`, `-ExecutionPolicy Bypass`, all together, or `-Command`: 17.6 to 25.9 s
  every time (the runner has no profile); the worker's PSModule* variables added: 0.25 and 0.37 s; PowerShell 7:
  0.47 and 0.58 s. The host is ready in under 0.5 s; the whole cost is the first cmdlet's module load. (Check: the
  worker's own PSModulePath is not a logon's, see the next section, so the probe row with the worker's PSModule*
  variables measured a mixed state.)

### Do users pay it (corrected by the check)

On an ordinary PC, no: on a Windows 11 PC with 6 + 90 modules and no profile, a step start measured 1.3 to
1.5 s with Windows PowerShell 5.1 (warm or cold cache, argument list exactly as the app builds it) and 0.6 to
1 s with PowerShell 7. The app starts the step on the machine's own logon environment (`envBase: 'own'`: the real
LOCALAPPDATA, the logon's own PSModulePath, any machine-level cache place), which is what the test did not give.

But the case the first version of this fix hid is real. A Windows machine with a very large module set (for
example Az for Windows PowerShell) and a cold or out-of-date cache pays the analysis at every step start, until
some PowerShell lives about 10 s on that machine, and the step's own `Remove-Item` triggers it even for a
command that uses no cmdlet. The one start in the lane's CI that had an environment like a logon's (the cache
place, with the module path built from the registry, run 50225726606) took 25079 ms on windows-11-arm: that is
what a user on such a machine pays per step start. This merge's CI measured the same cost on the same runner: 26.6 s for the
first start (below), and the Feature Guide's known issues now name it.

The first version of the fix kept the worker's own PSModulePath. That is the value the worker's parent shell,
PowerShell 7, made: it starts with PowerShell 7's own three folders (Documents\PowerShell, Program Files\PowerShell,
the PowerShell\7 folder with 14 modules), all ahead of the 103 Az modules (probe run 50223071224, both runners).
No Windows logon has that value. Windows PowerShell 5.1 under it ran in a mixed state: it loaded PowerShell 7's
Microsoft.PowerShell.Management and Utility manifests (7.0.0.0), and Get-ExecutionPolicy failed with
CouldNotAutoloadMatchingModule (the probe's diag exited 1; the check reproduced it on its own PC with the step's
exact argument list and script; with the machine's own PSModulePath, or none, 5.1 loaded 3.1.0.0). The four
statuses still held, for the right reason (Get-Item fails with PathNotFound). The arm speed-up of the first fix
most likely came from 5.1 finding Remove-Item in PowerShell 7's small module folder before it reached Az, not from
the cache. So the question "why windows-11-arm needs the module path" is answered: it did not need it, the wrong
path hid the cold cost. On windows-2025 the cause holds: the cache place alone gave a row time of 1720 ms
(run 50225726606).

### The fix (tests only; no time limit raised)

- `tests/helpers/step-start-env.ts` (new): `stepStartEnv` is the old `envOf` as a plain function (the refactor is
  96d34726a on the lane's branch), so a run that starts no process can read it; `STEP_ENV_KEEP` names
  PSModuleAnalysisCachePath and PSModulePath too; `timedStart` runs one start and fails it at 10 s or more
  (`STEP_START_MS`), naming the start and its time.
- Check, MAJOR: PSModulePath is passed as a Windows logon has it. `windowsLogonModulePath` takes PowerShell 7's own
  folders out of the worker's value: `<Documents>\PowerShell\Modules`, `<Program Files>\PowerShell\Modules` and
  `<Program Files>\PowerShell\<7 or 7-preview>\Modules`, judged by the last parts of the folder (case and slash
  aside), so SQL Server's `...\Tools\PowerShell\Modules` and every `WindowsPowerShell\Modules` stay; the other
  folders are as written; the name is left out when none is left. A pure test pins it with the module path both
  runners print, and the SQL Server folder as the near miss.
- Check, MAJOR: a named `beforeAll` (`warmUpWindowsPowerShell`) for the Windows PowerShell row only: one start of
  the step that runs a cmdlet and stays 12 s (`WARM_UP_COMMAND`), so 5.1 writes its module analysis cache, as on a
  machine where PowerShell has run before. It is not timed against the 10 s limit, and it prints
  `WINPS40 warm-up: ... took N ms; the cold-cache cost of a first start on this runner is M ms` (N minus the stay).
  The four starts of the row, after it, keep their 10 s check.
- The Windows PowerShell and PowerShell 7 row times each of its four starts through `timedStart`. The row's own
  180 s limit is untouched.
- `tests/unit/remote-helper/step-start-env.test.ts` (new, pure, runs on every system): the cache place is kept,
  the module path as a logon has it, the list of names exactly (check, NIT: any name added or taken out turns it
  red; shown red with USERNAME added and with windir taken out), the Path and the launch's own variables as before,
  the timer's edge, the limit pinned at 10 s or less, the warm-up's stay (over 10 s, at most 15), its command and
  its line, and a read of the row's source that all four starts go through `timedStart`, that the warm-up is named,
  for Windows PowerShell only, not timed, and has a hook limit that fits a cold start. The real-shell file starts
  real processes and is CI only, so this is what a host run can read of it.

Red first, then green:

- Cache place alone: the pure test was red (expected the value, got undefined) and the Windows PowerShell row on
  CI was red by the finder's runs. It went green on windows-2025 (file 4.5 s, run 50225726606) but the first start
  on windows-11-arm took 25079 ms and the new 10 s check named it (job 154903662896). Pair kept: a second pure
  test went red for PSModulePath, then the name was added (the worker's own value, which the check showed is
  PowerShell 7's).
- Check, MAJOR, module path: three of the new rows red (the value kept whole), then `windowsLogonModulePath`.
  Warm-up: six rows red (no helper export, no hook), then the helper and the hook. The name list was green on
  arrival and is shown red by two mutants. The integration merge's commits carry each.
- Mutants of the lane, each shown red and put back: the cache place removed, PSModulePath removed, a wider list,
  the time check removed, the check's edge moved from `>=` to `>`, the limit raised to 180 s, one of the four
  starts not timed, the test file with an env list of its own. The check added: cache name removed, `>=` to `>`,
  the per-start limit set to 180 s, one start not timed, 180_000 written at the call site, all caught; its wider-list mutant
  was caught only for the three names the test sampled, which the exact list closes.

### The time, like for like (check, MINOR)

- Whole file, before: 107.1 to 142.7 s on windows-2025 and 91.3 to 108.7 s on windows-11-arm (runs 50133185077,
  50196449717, 50207990187). The Windows PowerShell row alone, before: 138.6 s on windows-2025 and 88.8 s on
  windows-11-arm (run 50207990187); the PowerShell 7 row 2.9 s and 2.0 s.
- After the first version of the fix (the worker's own PSModulePath, the mixed state above): run 50228230597
  (ci.yml dispatched with windows_tests=true on 7d3e99093), all 17 jobs that ran succeeded, 29 skipped by scope.
  The whole file, in part 2: 5335 ms on windows-2025 (6 tests) and 4844 ms on windows-11-arm (5 tests). The
  Windows PowerShell row, four starts: 1775 ms and 1861 ms (jobs 154911794452 and 154911794653), about 0.45 s a
  start; the PowerShell 7 row 2.4 s and 2.4 s. The job logs print each row's time, so nothing is inferred from the
  file total.
- With the module path as a logon has it, and the warm-up: this merge's own CI run 50309994984 (ci.yml dispatched
  with windows_tests=true on 30bb65457), in the next section.

### What this merge's CI read, and the known issue

Run 50309994984, on 30bb65457: all 17 jobs that ran succeeded, 30 skipped by scope (the PR numbers job runs only
for a pull request, so it did not run in a dispatch). Test parts 1 to 4 on both Windows runners are green, part 4
included. In part 2, machine-step-real-shell.test.ts (jobs 155185536195 and 155185535810):

| | windows-2025 | windows-11-arm |
| --- | --- | --- |
| the warm-up start (it stays 12 s) | 12347 ms | 38639 ms |
| the cold-cache cost of a first start, the warm-up's time without its 12 s | 347 ms | 26639 ms |
| the Windows PowerShell row, four starts after the warm-up | 1591 ms | 2450 ms |
| the PowerShell 7 row, four starts | 1685 ms | 2144 ms |
| the whole file | 16407 ms (6 tests) | 43775 ms (5 tests) |

So the cause is the cache, and the warm-up is the cure on both: on windows-11-arm the first start took 26.6 s over
its stay, and the four starts after it took 2450 ms in all, each under the 10 s check (about 0.6 s a start).
windows-2025 has the cache from its image: 0.3 s. The like-for-like change is the Windows PowerShell row, which was
88.8 s on windows-11-arm before and is 2.45 s now behind a warm-up that costs 38.6 s once, and the file, which was
91.3 to 108.7 s and is 43.8 s; on windows-2025 the file was 107.1 to 142.7 s and is 16.4 s, 12.3 s of it the
warm-up. (Both after-numbers carry the warm-up, which is 12 s by design; the row alone is the number a start
costs.)

The known issue (the orchestrator's ruling, item 2): the warm-up's own time always holds its 12 s stay, so the
rule is read on its cold-cache cost. On windows-11-arm that is 26.6 s, over 10 s, so a Windows machine with a
large module set and a cold or out-of-date cache pays about that at each step start until PowerShell has lived
there about 10 s. Added: a known-issues entry in src/shared/app-knowledge.ts (what happens, about 25 seconds or
more, an ordinary PC and PowerShell 7 not affected, the workaround: open Windows PowerShell once, run any command
and leave it open for about 10 seconds; "run any command" is added to the ruling's words, because the analysis, and so
the saved cache, comes at a cmdlet's first lookup), one warning in the 2.1.3-beta.40 changelog entry (CHANGELOG.md
regenerated), pinned by three rows (red first, then green). The proper fix is WINPS40 PR 2 (Left, below). If the
orchestrator reads this as a known issue that needs no changelog warning, the warning is one line of
changelog.ts. User-facing surface sweep: known issues and the changelog warning yes; tips, tour, Feature Guide
cards and README need nothing (a limit with a workaround, nothing a user finds alone).

These commits (the known issue, the warning and this section) were made after the dispatch, from its reading, and
have no CI run of their own: they change app-knowledge.ts, changelog.ts, CHANGELOG.md, one test file and this
fragment, and the guard tests for them ran on the host (app-knowledge 313 passed, the changelog in sync).

### Left

- The same cache loss in `PROBE_ENV_KEEP` (tests/helpers/home-guard-core.mjs): other 5.1 rows still take 13 to 73 s
  each (the launcher harness's "lookup setting removed" rows, the picker's "alias named node.exe" rows, the control
  that hands claude.cmd JSON). Several minutes of Windows CI a run. Its own lane and review.
- Follow-up, not done here: WINPS40 PR 2 in beta.41, with the ADR-009 pass. The step script's own lines free of
  module cmdlets (`PS_TAKE_COMMAND`'s `Remove-Item`, `Invoke-Expression` and `Remove-Variable`, and `Write-Host`:
  `[Environment]::SetEnvironmentVariable` and the like), so a step whose command uses no cmdlet never triggers the
  analysis on a machine with many modules and a cold cache. It changes how the command runs; the real-shell rows
  must prove the statuses again, and it is PTY argv construction territory, so it needs the ADR-009 pass.

### For the checker: the environment a Windows step start is given in a test, against the app's

From the merged code. On a real machine the step is launched by `machineStepLaunchSpec` with `envBase: 'own'`
(session.ts `windowsLaunchFields`): the holder's own environment, the ssh logon's, built on the host, with the
launch's variables laid over it, names compared without case. The launch's own variables are `TERM`,
`COLORTERM`, the terminal's `COLORFGBG` (`remoteTerminalEnv`), and `AICC_POST_CONNECT` (or the step folder's name
for a cmd.exe file step, or the Git Bash wrapper's); never a POSIX name (HOME, USER, LOGNAME, SHELL, LANG) and
never a Path.

Two places start the step's real Windows shells with the app's own argument list. The Windows part of
tests/unit/remote-helper/machine-step-real-shell.test.ts (HOST QUARANTINE, CI only) gives `spawnSync` the
environment `stepStartEnv` builds: this is the environment in question. The live pack's E14
(tests/live/remote-windows-host.live.ts, real Windows hosts and a real logon, run by hand) starts the step for
cmd.exe, Windows PowerShell, PowerShell 7 and Git Bash through the helper's holder, so on the real environment;
it waits up to 90 s for each end and checks no start time, so a cold 25 s start passes there. The other tests
that name `machineStepLaunchSpec` read its output and start nothing on Windows.

| part of the environment | the test's start | the app, on a real machine | can a row's result depend on it |
| --- | --- | --- | --- |
| SystemRoot, windir, SystemDrive, ProgramFiles, ProgramData, PATHEXT, ComSpec | the worker's values (the machine's) | the logon's, the same | no difference |
| USERPROFILE, APPDATA, LOCALAPPDATA | the worker's, which the test home isolation points at an empty folder of its own | the user's real ones | yes: the 5.1 module analysis cache lives under LOCALAPPDATA when no cache place is set; the test's is empty, so a cold 5.1 start is the 17 to 35 s case |
| TEMP, TMP | the worker's temp folder | the user's | no |
| Path | System32 and the node program's folder only | the logon's whole Path | not for these rows: every shell is started by its full path and the commands are built in (Get-Date, Get-Item, throw, exit, echo, set) |
| PSModulePath | the worker's value without PowerShell 7's three folders (before this merge: the worker's whole value, PowerShell 7's first) | the registry-built value of the logon | yes, and it was the check's MAJOR: under PowerShell 7's folders 5.1 loaded the wrong modules and was fast for the wrong reason |
| PSModuleAnalysisCachePath | the worker's: the runner image sets it to a cache it ships | not set on an ordinary PC (the cache is under the real LOCALAPPDATA) | yes: windows-2025 passes the 10 s check on the shipped cache alone; the warm-up stands for a PC where PowerShell has run |
| every other name of a logon (USERNAME, USERDOMAIN, COMPUTERNAME, ProgramFiles(x86), ProgramW6432, PROCESSOR_ARCHITECTURE, OS, the machine's own variables) | absent, and pinned absent by the exact list | present | not known: no row reads one and none was shown to matter. The Git Bash row, which proves nothing of the app's own is left in the environment, ran without the logon's other variables |
| terminalEnv (COLORFGBG) | not given | given | no |

Does a test now pass only because its environment is unlike a user's?

- Yes, one, named: the Windows PowerShell row's 10 s check on a runner whose image ships a cache and sets
  PSModuleAnalysisCachePath, after a warm-up that writes the cache the way a PC where PowerShell has run has it.
  A PC with no such cache and an account PowerShell has never lived 10 s in pays the cold cost at each step start
  until it has. The warm-up does not hide that: it prints the cold cost of the runner, and the section on this
  merge's CI says what it read. The row tests "a start with a warm cache is fast", not "a first start on a cold
  cache is fast", and this fragment no longer says otherwise.
- The statuses the rows check (0, 1, 1, 4; 0 and 3 for cmd.exe and Git Bash) do not depend on any name above; the
  check re-ran the failing-cmdlet row's cause locally (Get-Item fails with PathNotFound).
- Other tests that start a Windows shell under a made environment are not step starts. `PROBE_ENV_KEEP` (13 names,
  no PSModule* names, LOCALAPPDATA isolated) feeds the home guard's probe children, which is why their 5.1 rows
  take 13 to 73 s. The journals real-shell test (HOST QUARANTINE) starts
  powershell.exe with no `env` option, so with the worker's whole environment, whose PSModulePath is PowerShell 7's:
  under the same module path as the first version of this fix. Both are named for the next lane; nothing is changed here.

### ADR-009 note (for the pre-stable round)

No path of the adversarial-review table is touched by this lane: it changes nothing under `src/` but the text of
the Feature Guide's known issues and one warning line in `src/renderer/changelog.ts` (the step script, the argument list, `machineStepLaunchSpec` and the holder are
read, not edited; argv is as it was), and its tests are two test files and a test helper. No pass was run for it.
The follow-up (WINPS40 PR 2) edits the step script, which is PTY argv construction, and needs the pass. The
beta.40 aggregate carries the pass for its own paths before its pull request to beta. The only user-facing
change is the known issue and its warning, from the warm-up's reading above.
