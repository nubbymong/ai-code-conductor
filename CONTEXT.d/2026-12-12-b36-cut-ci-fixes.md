## 2026-12-12 -- beta.36 cut: the release PR's two red test jobs, fixed in the tests

The 2.1.3-beta.36 release PR (#789) ran 30 checks; 28 were green. Test (ubuntu-latest) and
Test (macos-latest) were red, and the Windows legs were green. No product code changes here.

### 1. registry-timeout.test.ts on Linux and macOS: cause PROVEN, a test defect

Three tests failed on both posix runners: "every reg.exe call is given one" (:160), "the original
key read before its delete" (:240) and "the delete itself" (:259).

The cause, from the code: the fixture paths came from `full()`, which built them with the runner's
`path.join` and picked the `/` root unless the platform was win32. `REG_DATA` and `REG_RES` are
made at module scope, before `beforeEach` forces the platform to win32, so on a posix runner they
were `/ccc-test-no-such-folder/...`. `writeRegValue` (src/main/registry.ts) refuses any value that
starts with `/`, as it should: reg.exe would read it as one of its own options. So the migration
could not copy ResourcesDirectory, kept the original key and returned before its delete: no
delete (:160), no stall on the second read of the original key (:240), and ResourcesDirectory not
in the current key (:259). On Windows the same code gave `C:\ccc-test-no-such-folder\...`, so the
Windows legs passed.

The fix: `full()` is a fixed Windows path written as a string (`C:\ccc-test-no-such-folder\<name>`),
never built with the runner's path module. The registry branch runs as on Windows on every runner,
so its fixtures are Windows paths on every runner. No user is affected: the product refusal is
right, and on macOS and Linux the app reads a config file, not the registry.

Red, then green, on a Windows PC: a temporary copy of the old test with the values a posix runner
made (posix `path.join`, and the module-scope values from the `/` root) failed the same 3 tests at
the same lines, :160, :240 and :259, as CI did. The fixed file with `full()` built the posix way
failed 5. The fixed file passes 22 of 22. The file was put back byte for byte after each run.

### 2. sentinel-codex-service.test.ts on macOS only: cause PROVEN, a test defect

"Auto picks the account with the most weekly room from the readings held" failed on the macOS
runner alone: `expected [ 'profile-a', 'profile-a' ] to include 'profile-b'` (:675).

The cause, from the code: src/main/sentinel/index.ts (claudeAccountChoice, about :260) passes
`primaryOnly: process.platform === 'darwin'` to the Auto order, so on a Mac Claude Code's Auto is
the primary sign-in only. That is on purpose: on macOS a profile's headless home is not
redirected (account-profiles.ts returns null there, for the keychain reason it documents), so a
headless run can only use the primary sign-in, and the next case in the suite pins exactly that
rule. The failing case is about the ranking off a Mac, but it never said which platform it ran on:
on the macOS runner it ran under the Mac rule, Auto had only profile-a, and both homes asked for
were profile-a's. Nothing else on that case's path tells a Mac from Linux (the path compare tells
Windows from the rest; the runs folder's POSIX checks follow process.getuid), and the same message
comes back on a Windows PC from the platform reading darwin alone, so no other macOS difference
was involved.

Not a product defect: a real Mac user gets the primary sign-in under Auto, as designed.

The fix (test only): the ranking case runs off a Mac on every runner. On a macOS runner it runs as
Linux, the other POSIX platform, so the Mac rule is the only thing that changes; on Windows and
Linux it runs on the runner's own platform, as it already did. A new case runs the same body with
the platform reading darwin first, as on the macOS runner.

Red, then green, on a Windows PC: the new case, added before the fix, failed with the same message
CI gave, `expected [ 'profile-a', 'profile-a' ] to include 'profile-b'`. With the fix the file
passes 114 of 114, the new case included.

### 3. Ticket numbers in this beta's new lines

Every line this beta adds (all paths) was scanned for the private planning repository's name, for
"planning #" and for a bare #NN or #NNN. Each number left on an added line was read with gh against
this repository and kept only where the public item is the thing the line means: #781 (the vite 8
Dependabot pull request), #174 (the httpsDownload size cap), #188 (the pull request that made the
partner terminal permanent, and its adversarial review), #242 (persistent SSH sessions, whose
review findings the SSH sentinel rows cite), #371 (the ADR-009 re-attack follow-ups, the secret
token's placement among them), #379 (the probe and capture of GUI-subsystem tools), #386 (the
command bar pull request and its ADR-009 pass). The watchdog lines naming #235 and #266 were
already in beta, word for word.

Reworded in plain words, because the public item of that number is something else: four numbers,
on the lines about the SSH partner on its host, the Send to all option and a plain shell's hold on
its account profile (19 lines in 15 files). Comments and two test titles only; no behaviour
changes. The typecheck is clean, and the 128 test files that import or read a touched file pass.
