## 2026-12-18 -- b40 WINPS40: the Windows PowerShell step test no longer waits 25 s for each start (#802)

Lane WINPS40 of 2.1.3-beta.40, small lane, built on the beta.40 aggregate (05fa7f578 at the start). Source: the
"Windows PowerShell" row of tests/unit/remote-helper/machine-step-real-shell.test.ts took 88 to 138 s of its 180 s
limit on the Windows runners, against about 3 s for PowerShell 7 (run 50207990187: 138.6 s on windows-2025, 88.8 s
on windows-11-arm).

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
  0.47 and 0.58 s. The host is ready in under 0.5 s; the whole cost is the first cmdlet's module load.

### Do users pay it

Not on an ordinary PC. On a Windows 11 PC with 6 + 90 modules and no profile, a step start measured 1.3 to 1.5 s
with Windows PowerShell 5.1 (warm or cold cache, argument list exactly as the app builds it) and 0.6 to 1 s with
PowerShell 7. The app starts the step on the machine's own logon environment (`envBase: 'own'`: the real LOCALAPPDATA
and any machine-level cache place), which is what the test did not give. The one case a user could meet is a Windows
machine with a very large module set (for example Az for Windows PowerShell) and a cold or out-of-date cache: each
step start pays the analysis until some PowerShell lives about 10 s, and the step's own `Remove-Item` triggers it
even for a command that uses no cmdlet. That is an edge case, not changed here.

### The fix (tests only; no time limit raised)

- `tests/helpers/step-start-env.ts` (new): `stepStartEnv` is the old `envOf` as a plain function, so a run that
  starts no process can read it; `STEP_ENV_KEEP` now names PSModuleAnalysisCachePath and PSModulePath too; `timedStart`
  runs one start and fails it at 10 s or more (`STEP_START_MS`), naming the start and its time.
- The Windows PowerShell and PowerShell 7 row times each of its four starts through `timedStart`. The row's own
  180 s limit is untouched.
- `tests/unit/remote-helper/step-start-env.test.ts` (new, pure, runs on every system): the cache place and the
  module path are kept, no other worker name is, the Path and the launch's own variables as before, the timer's
  edge, the limit pinned at 10 s or less, and a read of the row's source that all four starts go through
  `timedStart` and the env comes from the helper. The real-shell file starts real processes and is CI only, so
  this is what a host run can read of it.

Red first, then green:

- Cache place alone: the pure test was red (expected the value, got undefined) and the Windows PowerShell row on
  CI was red by the finder's runs. It went green on windows-2025 (file 4.5 s, run 50225726606) but the first start
  on windows-11-arm took 25079 ms and the new 10 s check named it (job 154903662896). So the finder's advice to keep
  PSModulePath out did not hold on arm: its probe row 9 had measured the pair, not the cache place alone, and this
  lane's first dispatch was the check it asked for. Why arm needs the module path too is not known.
- Pair kept: a second pure test went red for PSModulePath, then the name was added.
- Mutants, each shown red and put back: the cache place removed, PSModulePath removed, a wider list, the time check
  removed, the check's edge moved from `>=` to `>`, the limit raised to 180 s, one of the four starts not timed,
  the test file with an env list of its own.

### The time now

Run 50228230597 (ci.yml dispatched with windows_tests=true on 7d3e99093): all 17 jobs that ran succeeded, 29
skipped by scope. machine-step-real-shell.test.ts in part 2: 5335 ms on windows-2025 (6 tests) and 4844 ms on
windows-11-arm (5 tests), whole file, against 107 to 138 s and 88.8 s before. Each of the four Windows PowerShell
starts passed the 10 s check; the runner does not print the per-start time, and the file's total, with the cmd.exe,
PowerShell 7 and Git Bash starts in it, puts each near or under 1 s.

### Left

- The same cache loss in `PROBE_ENV_KEEP` (tests/helpers/home-guard-core.mjs): other 5.1 rows still take 13 to 73 s
  each (the launcher harness's "lookup setting removed" rows, the picker's "alias named node.exe" rows, the control
  that hands claude.cmd JSON). Several minutes of Windows CI a run. Its own lane and review.
- The step script's own lines free of cmdlets (`[Environment]::SetEnvironmentVariable` for `Remove-Item Env:`, no
  `Invoke-Expression` / `Remove-Variable` / `Write-Host`), so a step whose command uses no cmdlet never triggers the
  analysis on a machine with many modules and a cold cache. It changes how the command runs; the real-shell rows
  must prove the statuses again, and it is PTY argv construction territory, so it needs the ADR-009 pass.
- Why windows-11-arm needs the module path as well as the cache place (not known; a probe of the cache on that runner, with the path it is read for, would say).

### ADR-009 note (for the pre-stable round)

No path of the adversarial-review table is touched: this lane changes nothing under `src/` (the step script, the
argument list, `machineStepLaunchSpec` and the holder are read, not edited; argv is as it was), only two test
files and a test helper. No pass was run for it. The beta.40 aggregate carries the pass for its own paths before its
pull request to beta. No changelog line: nothing a user sees changes.
