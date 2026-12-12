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
| src/main/github-update.ts:189 adoptRenamedRepoIfLive readOverride | GitHubRepo | probe the renamed repository and, when it is live, save it | an error: the probe and the save do not run (the call's promise rejects; index.ts:846 starts it with void, and the process's unhandledRejection handler logs it). Nothing written. No change to github-update.ts |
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
  readFolderSetting (:74), which keeps a timeout for the run and throws it again at every later
  ask, so neither folder ever falls back on a timeout. dataFoldersUnreadable (:93) is the start's
  check of both.
- src/main/index.ts:519: that check runs first once the app is ready, before anything reads or
  writes the folders. On a timeout the start shows "AI Code Conductor cannot start" with
  DATA_FOLDERS_NO_ANSWER and exits; no window has been made, so no first-run setup.
- src/main/update-watcher.ts:17, :30: the source and install folders read with 'absent'.
- A reg.exe call that answers after more than 1 s (REG_SLOW_MS :238) is logged by runReg with its
  time. Every registry log line goes through note() (:313), which leaves out a line asked for
  while another is being written: the app log finds its folder through this module until the
  folder is known, and with every call slow each line would start another read and another line.
- github-update.ts is unchanged (its two reads stay strict).
- Changelog: one fix line in 2.1.3-beta.36. App-knowledge: no known-issues entry, as nothing
  ships with a workaround.

Why the start stops rather than going on: the smallest behaviour that is safe. "Not set" is the
trap (first-run setup over the user's data, or CONFIG in another folder); going on without the
folders would leave every later ask throwing at a random place. The failure is kept for the run
so the app log (which asks for the data folder on each line until it has one) does not wait on
reg.exe again for each line; the user starts the app again.

### Tests

tests/unit/main/registry-timeout.test.ts (19 cases) fakes reg.exe in memory, never started. Red at
its own commit: 17 of 19 (the threshold case and the re-entry case pass with no slow-call log).
Green after step 5. The re-entry case was run against a mutant without the guard: 2597 reg.exe
calls, against 6 with it.

### ADR-009

None of the listed paths is touched: no IPC or preload, no Conductor MCP server, no PTY argv, no
credential code, no updater verification path (github-update.ts unchanged), no webPreferences, no
dependency. The change adds a time limit to an existing reg.exe call (same program, same
arguments) and changes what its callers do when it is reached. No SSH statusline file is touched.

### Open points

- The RC1 stall's cause is not proven; this bounds one candidate. The base commit's readings will
  name the step if it comes back.
- A start whose data folder read meets both tries now waits up to 20 s (plus 5 s for the
  migration's first call) before its error, where before it waited for good.
- execFileSync enforces the limit from the loop it runs once reg.exe has been started, and its
  stop waits for Windows to end the process: a stall inside starting the process itself (an
  antivirus hold on process creation) is not cut short by it.
