## 2026-12-12 -- beta.36 lane REGTO: a slow registry can no longer hold the app's start, and never reads as "not set"

Lane REGTO (branch fix/b36-start-reg-timeout, base cb6c61ee3).

### The caller walk (step 1)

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
