## 2026-12-12 -- beta.36 lane REGTO: a slow registry can no longer hold the app's start, and never reads as "not set"

Lane REGTO (branch fix/b36-start-reg-timeout, base cb6c61ee3).

### Evidence, and what it does not prove

CI run 48985535213, job 150668018745 (Remote helper e2e, windows-x64): the RC1 row's beforeAll ran
out at 120 s while Playwright's electron.launch was still waiting. electron.launch's own limit is
3 min; firstWindow and waitForLoadState have 30 s each, and none of them fired. Fresh runs of the
same code passed (48991976750, 48993594481), so the stall is intermittent and its cause is NOT
proven. This lane bounds the one start-up path found that can stall there with no limit:
src/main/index.ts runs migrateRegistryKeys() at module scope, before app ready, and runReg
(src/main/registry.ts) ran reg.exe with execFileSync and no timeout, several times per start. A
stalled reg.exe held the main script, so no window ever showed: for a user, the app did not start.

The lane's base, cb6c61ee3, is 21aa102a7 plus one test-only commit by the investigator: the RC1 row
records each start step's time, the call log, the app log and the start's processes at 45 s and
80 s into its readings artifact (tests/e2e/helpers/electron-app.ts,
tests/e2e/remote-app-machine.spec.ts). It is reviewed in this lane with the lane's own commits. If
the stall comes back, those readings say where it was.

That base commit moved `env: isolatedLaunchEnv(...)` out of the electron.launch call, which broke
the P3.16 (M7) guard (tests/unit/e2e-isolated-env.test.ts reads the call's own argument). CI run
48998685792 went red on it, in Test part 2 on both Windows legs, and was not re-run;
a67dd2158 puts the argument back in the call (test-only, the app starts with the same
environment).

The limit: reg.exe answered a query in 38 to 40 ms (a value that is there and one that is not,
measured on a Windows 11 PC, 8 calls). 5 s is over a hundred times that, and the time after which
Windows itself takes a window that has not answered to be not responding. A read's second try
waits 15 s. A call that answers after more than 1 s is logged with its time.

Every reg.exe call goes through runReg (src/main/registry.ts:156 at the base), which ran
execFileSync with no time limit. Each caller read any throw as "not there". For each caller: what
"not there" leads to, and what a timeout must mean. The rules: a timeout never starts first-run
setup, never writes over a value that is there, never deletes.

Inside src/main/registry.ts:

| Caller (line at the base) | "Not there" leads to | A timeout must mean |
| --- | --- | --- |
| readRegValue :170, runReg query /v | null | its own error, never null |
| readAllRegValues :214, runReg query | null | its own error, never null |
| writeRegValue :197, runReg add | false (not saved) | its own error, for each caller to read |
| migrateRegistryKeys :138, runReg delete | ignored (key already gone) | stop; nothing deleted |
| readRegistry :55, brand key read | go on to the legacy keys, and copy a legacy value into the brand key | never go on to the legacy keys: that copy would be a write over the brand value that is there |
| readRegistry :61, legacy key read | go on to the next key, then null | not null |
| readRegistry :63, copy forward | value not copied (the read still answers) | the same: the value read is answered, not copied, and the log says so |
| writeRegistry :88 | false | false, logged |
| migrateRegistryKeys :110, legacy key list | skip that key | stop the migration for this start |
| migrateRegistryKeys :114, brand key check per value | copy the legacy value into the brand key | stop: a timeout read as "not there" here would write the legacy value over the brand one |
| migrateRegistryKeys :115, copy | note "not copied", keep the original key | stop, keep the original key |
| migrateRegistryKeys :136, original key read before its delete | no delete | stop, no delete |

The exported functions' callers:

| Caller (line at the base) | Value | "Not there" leads to | A timeout must mean |
| --- | --- | --- | --- |
| src/main/index.ts:233 migrateRegistryKeys() | all | module scope, before app ready: nothing | skipped for this start, the original key kept, one log line; the start goes on |
| src/main/data-paths.ts:119 getDataDirectory | DataDirectory | the default folder, and isDataDirFromRegistry false, so isSetupComplete is false: FIRST-RUN SETUP over a user whose data is elsewhere | never "not set": wait once more with a longer limit, then fail visibly (the start stops with a short error naming the registry); the failure is kept for the run so no later ask waits again or answers differently |
| src/main/data-paths.ts:198 getResourcesDirectory | ResourcesDirectory | the data folder's resources: CONFIG read from, and written to, the wrong folder | as DataDirectory |
| src/main/data-paths.ts:262, :308 setDataDirectory / setResourcesDirectory | writeRegistry | false: "not set", the setup screen stays on the folder step | the same false |
| src/main/github-update.ts:134 getRepo (activeRepo) | GitHubRepo | the current repository name | an error: activeRepo is asked inside the release fetches' try blocks, so this check fails as a failed check; nothing cached, the next check asks again |
| src/main/github-update.ts:189 adoptRenamedRepoIfLive readOverride | GitHubRepo | probe the renamed repository and, when it is live, save it | an error: the probe and the save do not run (the call's promise rejects; index.ts:862 starts it with void and, since review round 2, a catch that logs "renamed-repo check skipped" with the reason, where it was a generic "Unhandled rejection" line). Nothing written. No change to github-update.ts |
| src/main/github-update.ts:190 writeOverride | writeRegistry | "persist failed; this session only" | the same |
| src/main/update-watcher.ts:13 getSourcePathFromRegistry | SourcePath | the userData source-path.txt, else no source folder | read as not set (one try, no wait again): its absence starts no setup and writes nothing, and an error would end index.ts's start-up code at :1413 part way |
| src/main/update-watcher.ts:18 getDataDirectoryFromRegistry | DataDirectory | no caller in src/ | left strict (the default), as its value is the data folder |
| src/main/update-watcher.ts:23 getInstallPath | InstallPath | the CLI setup terminal and Insights run in the home folder | read as not set, as SourcePath |
| src/main/update-watcher.ts:28 setSourcePathInRegistry | writeRegistry | false, logged | the same |

### What changed

- src/main/registry.ts: runReg (:275) passes `timeout` to execFileSync (5 s, REG_LIMIT_MS :228). At
  the limit execFileSync stops reg.exe and throws spawnSync's error (code ETIMEDOUT); runReg throws
  RegistryTimeoutError (:245) in its place, naming the call (verb, key, value name), never a value
  written. readRegValue, readAllRegValues and writeRegValue throw it on; any other failure reads as
  before.
- readRegistry (:64): a timeout never goes on to the legacy keys. By default it reads once more
  with 15 s (REG_RETRY_LIMIT_MS :234) and then throws; with 'absent' it makes one try and reads as
  not set, logged. "Adopted" is logged only when the copy forward was saved.
- writeRegistry (:126): a timeout answers false, logged. migrateRegistryKeys (:157): a timeout
  stops it where it is (no further copy, no delete, the original key kept), one log line, and the
  start goes on; the next start runs it again.
- src/main/data-paths.ts: the DataDirectory and ResourcesDirectory reads go through
  readFolderSetting (:81), which keeps a timeout for the run and throws it again at every later
  ask, so neither folder ever falls back on a timeout. dataFoldersUnreadable (:104) is the start's
  check of both. Review round 2: a read that starts while another folder read waits on reg.exe
  (folderReadBusy :79) throws a plain error. The app log finds its folder through getDataDirectory,
  and registry.ts writes a line for a call that did not answer, so that line used to start a second
  read of the same registry inside the first (5 s and 15 s more, then the outer read's own second
  try: up to 40 s, and a failure left set even when the outer second try answered). Now the logger
  writes that one line to the console only (debug-logger.ts getStream catches the throw; logWarn
  also writes to the console), and the wait is 5 s and 15 s, once.
- src/main/index.ts:519: that check runs first once the app is ready, before anything reads or
  writes the folders. On a timeout the start shows "AI Code Conductor cannot start" with
  DATA_FOLDERS_NO_ANSWER and exits; no window has been made, so no first-run setup.
- src/main/update-watcher.ts:17, :30: the source and install folders read with 'absent'.
- A reg.exe call that answers after more than 1 s (REG_SLOW_MS :238) is logged by runReg with its
  time. Every registry log line goes through note() (:313), which leaves out a line asked for
  while another is being written: the app log finds its folder through this module until the
  folder is known, and with every call slow each line would start another read and another line.
- src/main/registry.ts migrateRegistryKeys (:160): when the call that did not answer is the delete
  of the original key, the line says whether the key was deleted is not known (reg.exe may have
  finished it before it was stopped; every value was copied by then, so no data is lost); for every
  other call it still says the original key is kept.
- src/main/index.ts:862: the start-up check of a renamed repository has a catch that logs why it
  was skipped.
- tests/e2e/helpers/electron-app.ts: a start that fails after electron.launch returned now closes
  the app and removes its data dir before it rethrows (it left the app running until the job
  ended), after a new `beforeClose` probe hook (40 s at most) lets the RC1 row read its processes
  and app log first. The JSDoc of processes() is back on that function, and names processesAsync.
- github-update.ts is unchanged (its two reads stay strict).
- Changelog: one fix line in 2.1.3-beta.36. App-knowledge: no known-issues entry, as nothing
  ships with a workaround.

Why the start stops rather than going on: the smallest behaviour that is safe. "Not set" is the
trap (first-run setup over the user's data, or CONFIG in another folder); going on without the
folders would leave every later ask throwing at a random place. The failure is kept for the run
so the app log (which asks for the data folder on each line until it has one) does not wait on
reg.exe again for each line; the user starts the app again.

### Tests

tests/unit/main/registry-timeout.test.ts (22 cases) fakes reg.exe in memory, never started. Red at
its own commit: 17 of 19 (the threshold case and the re-entry case pass with no slow-call log).
Green after step 5. The re-entry case was run against a mutant without the guard: 2597 reg.exe
calls, against 6 with it.

Review round 2 added 3 cases there (a log line asked for during the folder read: 5 s and 15 s,
once, and a second try that answers after one; the delete that did not answer) and
tests/unit/main/start-wiring-guard.test.ts (5 cases, source guards: the data folder check is the
first statement once the app is ready, its branch shows the error and exits before CONFIG is
read, the renamed-repo check has a catch that logs, and the e2e helper closes a launched app
whose start failed). 6 of the 8 new cases were red at their own commit (the two index.ts
cases about the check pin what already held and were shown red by mutation: no `app.exit(1)` in
its branch, and a CONFIG read ahead of it).

### ADR-009

None of the listed paths is touched: no IPC or preload, no Conductor MCP server, no PTY argv, no
credential code, no updater verification path (github-update.ts unchanged), no webPreferences, no
dependency. The change adds a time limit to an existing reg.exe call (same program, same
arguments) and changes what its callers do when it is reached. No SSH statusline file is touched.

### Open points

- The RC1 stall's cause is not proven; this bounds one candidate. The base commit's readings will
  name the step if it comes back.
- A start whose data folder read meets both tries now waits up to 20 s (plus 5 s for the
  migration's first call: 25 s) before its error, where before it waited for good. That holds
  with the re-entry guard (folderReadBusy); without it the logger's own read of the folder made it
  up to 40 s.
- A registry line written while the first data folder read is in progress goes to the console
  only when that read was started from outside registry.ts (folderReadBusy refuses the logger's
  nested read). When a registry line started it (the migration's, on a registry that does not
  answer), note() leaves the read's own lines out (its did-not-answer, could-not-be-read,
  slow-call and adopted lines), so the migration's line is the only one, on the console. Either
  way none of those lines reaches the app log; when the read does not answer, the error box is
  the visible record. (Corrected three times: review round 3, then two beta.36 merge checks.)
- Review round 3: the RC1 row's start error is now kept in the helper's beforeClose hook before
  any wait (the hook is given the error), so a start that fails late is not lost to the
  beforeAll's own 120 s limit while the close runs. Pinned in start-wiring-guard.test.ts.
- execFileSync enforces the limit from the loop it runs once reg.exe has been started, and its
  stop waits for Windows to end the process: a stall inside starting the process itself (an
  antivirus hold on process creation) is not cut short by it.
