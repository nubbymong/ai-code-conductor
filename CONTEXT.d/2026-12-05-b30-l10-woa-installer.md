## 2026-12-05 -- beta.30 lane L10: the Windows on Arm installer (steps L10.1 to L10.7)

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas, every section 13 default standing (Q7: L10 ships in this beta; Q9: an installer of about
twice the size is accepted). Lane L10 is the installer half of #530 (plan choice C13): one Windows
installer that carries an x64 app and an arm64 app and installs the one that matches the PC. Out
of scope, as #530 says: a native arm64 Store package, Windows 10 on Arm, 32-bit Arm.

What changed, and why:

- L10.1 package.json's nsis target takes `x64` and `arm64`. electron-builder then makes ONE
  installer, `AI-Code-Conductor-<version>.exe` (the name holds no `${arch}`), with `app-64.7z`
  and `app-arm64.7z` inside; NSIS picks the arm64 one on an arm64 PC. Each app takes its own
  architecture's helper (`helper/target/app-win-${arch}`): build-windows and the release/* test
  installer lay out the x64 helper there and download the arm64 one from L3's
  `helper-windows-arm64` job. The bundled console already follows `process.arch`.
- L10.2 The x64 job also needs the arm64 app's native packages that npm installs only on an
  arm64 machine (today `node-screenshots-win32-arm64-msvc`). `scripts/fetch-locked-arch-packages.mjs`
  fetches each one at the version and from the URL package-lock.json pins, checks its SHA-512
  against the lock's integrity before unpacking, refuses links, `..`, absolute paths and names
  Windows cannot hold, checks every unpacked Windows program or module is arm64, and moves it
  into place only when whole. A package already in node_modules at that version is left alone.
- L10.3 The three checks work by package architecture. `verify-native-unpack.mjs` reads each
  unpacked app folder's architecture from its name and checks EVERY Windows program, library and
  native module in it by machine type: the package's own architecture, or the one its path
  names (node-pty and better-sqlite3 ship every architecture's prebuild; the arm64 app loads only
  the arm64 ones), with the NSIS uninstaller and electron-builder's `elevate.exe` x86 by name.
  `verify-bundled-helper.mjs` (L3's file) checks the app helper for the package's machine type
  and runs its version only on a runner of that architecture; the install job runs the arm64
  one. The plan names `:405-413` and `:475`; the change also needed this wiring, all of it for
  L10.3: the imports (`:75`, `:77-78`), `bundledHelperProblems`' `arch` option (`:579`) and
  its machine type for `importProblems` (`:604`, `:612`), a `version` of null for a package
  this machine cannot run (`:622`), two new exports, `resourcesArch` and `runsHere`
  (`:640`, `:650`), `main()` checking each package by its own architecture (`:722-734`), and
  one more sentence in its FAIL hint (`:747`). `check-pe-imports.mjs` changed in a comment only.
- L10.4 build/installer.nsh: an arm64 app installs under the 64-bit Program Files. The inner
  instance's folder rule restates `multiUser.nsh`'s `setInstallModePerAllUsers`, which keys
  `$PROGRAMFILES64` on `APP_64` and `RunningX64`; the installer is an x86 program, and its
  `RunningX64` (NSIS x64.nsh: IsWow64Process2, or IsWow64Process) is true under emulation on
  arm64, so that rule already gives the arm64 app the 64-bit folder. An `IsNativeARM64` branch
  the lane first added changed nothing and is gone (review round 1). The macro refuses to build
  an arm64 app without the x64 one, where both rules would fall back to the 32-bit folder. A
  per-machine install on windows-11-arm (`/S /allusers`) now reads where it went: the record in
  HKLM, the folder under `ProgramW6432`. A runner is an administrator, so that install runs no
  elevated inner instance: it proves `multiUser.nsh`'s folder, which the inner instance's rule
  restates, not that rule's own run.
- L10.5 release.yml: `install-windows`, on windows-2025 and windows-11-arm, installs the built
  installer silently before anything is published (the release job needs it), with
  `scripts/ci/windows-install-check.mjs`: the install record's version, hive and folder for its
  scope (each architecture for this user; the arm64 app once more for all users); every file
  build-windows packaged for that architecture present in the install with its size (the
  `windows-app-files` list, recorded after signing and before the Store package, in an artifact
  the release job does not publish); every file of the install by machine type; the helper's
  checks, version and self-test; the installed program run
  as Node is the expected architecture, starts a terminal under the bundled console (the
  OpenConsole.exe it starts is the package's own), opens a SQLite database and loads the
  screenshot module; and the app itself starts, writes its boot line and opens its log database.
  The app now logs `[boot] AI Code Conductor <version> running as <platform>-<arch>`
  (src/main/index.ts). The signature check requires both app folders and checks every .exe in
  each. ci.yml runs the same install check on the release/* test installer and prints the
  installer's size beside 2.1.3-beta.29's (197,430,704 bytes).
- L10.6 ci.yml `release-windows-update`: x64 to new on an x64 PC stays x64; x64 to new on an
  arm64 PC becomes arm64; arm64 to a later build stays arm64 (the new build over itself stands in
  for a later one, which does not exist yet; the job says so). The x64 build is 2.1.3-beta.29's
  published installer, refused unless its SHA-256 is the pinned one. Each updated install holds
  every packaged file of its architecture, and the app starts. A settings file planted in the
  app's default data folder (under LOCALAPPDATA, which must be a full path, or nothing is
  planted) is still there unchanged after the update. That is all the reading shows: no
  installer writes there, and the updated app starts on a fresh data folder, so whether it reads
  the file is not shown. A session kept across the update is not held by these jobs, and each
  says "kept session: NOT SHOWN". The update picker is unchanged; a unit
  test (windows-installer-pick.test.ts) shows, with the shipped picker's own code and this one's,
  that a release carries exactly one file it can take.
- L10.7 test-windows-part and test-windows-build run on windows-11-arm as a second entry, so the
  Windows suite and the native tests run on both architectures on every ci-run pull request.
  The shard count is now `matrix.of` (strategy.job-total counts the runners too).

What the CI runs on the lane branch found, and what changed for it:

- The arm64 app's .exe and .dll files were missing after a silent install, while the installer
  still exited 0. The 7-Zip that electron-builder packs with applies its ARM64 filter to arm64
  programs, and the installer's extractor (the Nsis7z plugin) cannot undo that filter, so it
  skipped them. Both packaging steps (release.yml and the release/* test installer) now set
  `ELECTRON_BUILDER_7Z_FILTER: BCJ`, a filter the extractor knows. A local `npm run package` or
  `package:win` runs electron-builder through `scripts/with-7z-filter.mjs`, which sets the same
  filter and refuses any other; CONTRIBUTING.md says what else a local Windows package needs
  (both app helpers, the fetched arm64 package). An installer made by running electron-builder
  any other way must not ship.
- The release/* test installer, run on a dispatch, tried to publish and failed for want of a
  token: it now packages with `--publish never`.
- On windows-11-arm a Windows PowerShell start whose line runs a cmdlet by its bare name (Get-Acl,
  New-Object) or starts with a word that is no command took about 20 s; one running .NET calls,
  or naming the module as the app's owner-only script does (`Microsoft.PowerShell.Utility\New-Object`),
  under 2 s. Compiling its assemblies ahead with ngen changed nothing, so that step was dropped.
  The real-rights tests are run, not skipped: their own reads now name no bare cmdlet
  (`[IO.File]::GetAccessControl`, the descriptor's own constructor) and owner-only-folders-real's
  round 5 reads its 22 folders in one start (the file: 1173 s there before, 85 s after).
  Other suites must still start such lines, so the test budget there is 120 s
  (vitest.config.ts); x64 and every other system keep 30 s. The cases over 30 s there without a
  timeout of their own, in run 47531909140: two of secret-ref-shell-parse.test.ts (31.6 s and
  30.7 s) and one each of spawn-claude-launcher-lookup-powershell-2 and -3 (30.7 s);
  vitest.config.ts lists them.

Notes for the pre-stable adversarial round (#320, plan section 9 item 13):

- The updater's pick is unchanged and sees one installer. Any second installer file in a
  release (a name with `${arch}`, or `buildUniversalInstaller: false`) would be in the updater's
  radius and needs the pass; the picker test fails on either.
- New signed programs: the arm64 app's exe, its elevate.exe and node-pty's arm64 console hosts.
  The release signature check now covers every .exe in both app folders (our certificate by
  thumbprint, valid, timestamped; node-pty's OpenConsole.exe may keep Microsoft's signature).
  electron-builder signs these one by one and only warns when one fails, so the check is what
  stops an unsigned one. Libraries and native modules are not signed by electron-builder and are
  not checked for a signature.
- One more npm package in the Windows package, fetched outside npm by the x64 job: the version,
  URL and SHA-512 are package-lock.json's, nothing unpinned is fetched, and the archive's paths
  and machine types are checked before it is moved into node_modules.
- Machine-type checks, because emulation hides a wrong file: an x64 program runs on Windows on
  Arm, so a test that only starts the app would pass with the wrong one. The package check reads
  every file's machine type, and the install job reads the installed files and the running
  program's architecture.
- The install and update jobs hold no secret (contents: read, no token in the environment of
  the programs they start); the 2.1.3-beta.29 download is pinned by SHA-256. The file list they
  read comes from the packaging job of the same run, as its own artifact; the release job
  downloads `windows-installer` by name and never publishes the list.
- installer.nsh's folder rule (L10.4) decides where a per-machine arm64 install goes. It now
  restates multiUser.nsh with no arm64 branch of its own (the one first added was a no-op) and
  keeps its refusal of an arm64-only installer. The per-machine install job reads the folder
  (HKLM, under ProgramW6432); it does not run the elevated inner instance, whose copy of the
  rule is proven by reading only.
- The 7z filter setting changes how every program in the installer is packed. The install jobs
  compare the installed folder with each app's packaged file list (path and size), so a file the
  extractor skipped or cut short fails them; they also read every installed file's machine type.
  Locally `scripts/with-7z-filter.mjs` sets the filter, refuses another, and starts
  electron-builder's own CLI with node and the line's arguments as they are.

First proof still owed, for the cut list (these did not run on the lane's dispatches, which ran
the Windows jobs only):

- the aggregate ci-run's Linux and macOS unit legs on a tip that holds this lane;
- the rewritten `verify:package` on a real macOS and Linux package (folder-name architecture,
  `pty.node` required by name), first run by the integration owner's release dry run;
- the release signature sweep of every .exe in both app folders on a signed build, and
  release.yml's `install-windows` (with its per-machine entry and the file list), both first run
  by that dry run.

Open points: the other architecture's prebuilds ride in each app (node-pty, better-sqlite3 and
node-screenshots packages for both), named for their architecture; trimming them is a size
change for later. The x64 Store package carries the fetched arm64 node-screenshots module too
(release.yml's Store note). The release dry run (the integration owner's) is the first full
signing of both apps. Round 2 (below) touched two of lane L7's test files. If L7 part 2 edits
either one, whichever merges second keeps round 2's header line and the allowlist entry.

Review round 2 (the recheck's two findings):

- Part 1 of the Windows suite was red on both runners (run 47536571451, tip 8d215dc4a). The
  cause was already on the lane base 5c55a6a5d, and so on the beta.30 aggregate.
  tests/unit/meta/host-quarantine-headers.test.ts flagged two of lane L7's suites, and neither
  had the header or an allowlist entry. The orchestrator gave the fix to this lane: pre-existing
  problems get fixed, not listed. Each file was decided on what it does:
  - tests/unit/scripts/windows-host-accounts.test.ts gets the HOST QUARANTINE header. It
    starts a real process: node, on tests/live/windows-host-accounts.mjs, with no mock. That
    script spawns its hosts file's ssh program once per account and writes an askpass helper.
    The test is harmless only while that program is missing, and a host run gains nothing. CI
    ignores the header, so both Windows legs still run it. With nothing marking it, the lane's
    earlier guard sweeps ran it on the owner's machine. That was harmless: the ssh program it
    names does not exist.
  - tests/unit/scripts/remote-helper-e2e-job.test.ts gets a hostSafe entry with its reason. It
    names icacls only in the ci.yml step text it pins. It reads files as text, parses YAML, and
    imports only constants and pure functions from scripts that run nothing unless started
    directly. It starts no process, changes no ACL and makes no link.
  - The meta test cannot run on the owner's machine through the host runner, because its own
    describe titles contain the quarantine words. Its red and green proof is part 1 on both
    Windows runners: red on 8d215dc4a, and green on the round 2 tip.
- build/installer.nsh's comment in the inner-instance block, and the matching comment in
  installer-branding-guard.test.ts, now say what this fragment says. The per-machine CI install
  proves multiUser.nsh's own folder (HKLM, under ProgramW6432). The inner instance's copy of the
  rule does not run on an administrator runner.
- #320: nothing in round 2 is security-sensitive. It changes a test header, an allowlist entry
  and two comments: no instruction, workflow, IPC path or signed program changes.
