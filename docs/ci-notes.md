# CI notes

The long notes of `.github/workflows/ci.yml`, one heading per job or step. They are here because GitHub starts no run of a workflow file over 512,000 bytes: such a run ends at once as `startup_failure` and no job says why. `tests/unit/scripts/ci-workflow-size.test.ts` holds the file under 490,000 bytes. A new long note goes here, and one comment line stays in ci.yml that names its heading.

## desktop-gate: the Desktop test gate job

Desktop test gate (#309; ADR-028, rule 9). Headless CI can pass while the
packaged app fails to run usefully on a real desktop (it has), so "was the
built app actually exercised?" is a real acceptance gate. The owner set its
level on 2026-11-14: desktop testing is at RELEASE level on beta and
PRE-RELEASE on stable, not per PR.
  - A PR into `beta` or a `release/*` line needs no label: this check
    reports success and says so. The owner desktop-tests the RELEASED beta
    build, and that test is an input to the stable promotion.
  - A PR into `main` (the stable promotion, release/vX.Y.Z -> main) must
    carry one of the labels, as every PR did before:
      `desktop-tested`    a HUMAN opened and exercised the packaged app
      `runtime-validated` AUTOMATED runtime validation passed (VM Playwright e2e)
      `skip-desktop-test` nothing to exercise (docs/deps/CI/changelog-only)
Direct pushes to `main` have no PR and are exempt by the event guard.

The job's only `if` is event-scoped (`pull_request`), and that is the whole
design: on every PR event it ALWAYS runs, then decides INSIDE, in
scripts/ci/desktop-gate.mjs. Never turn the base branch or the labels into
a job-level or step-level `if:`: a job skipped by its condition reports as
passed, so a skip would wave a PR into main through.

The script reads the pull request AS IT IS NOW from GitHub (its base branch
and its labels). The event gives it the PR's number and nothing else, on
purpose: a run started again by hand replays the event it began with, so a
run that began on a `beta` base, or while `desktop-tested` was on the PR,
would otherwise report green again after the PR was retargeted to `main`
or lost the label. A pull request that cannot be read decides nothing: the
check fails and says to re-run it.

The decision is redone whenever its inputs change: `labeled` / `unlabeled`
for the labels, `edited` for the base branch, so a PR cannot pass on a
`beta` base and keep that green after being retargeted to `main`.

The job only reads: the checkout (for the script) and the pull request.
Keep the name exactly `Desktop test gate`: checks are known by name.

## test: when the matrix runs

Gate the test matrix on a `ci-run` label for PRs.
Rationale: this repo accumulates many WIP commits per PR (multi-phase v1.x
branches sit open for weeks while P0..PN land). Running the full Win/macOS
matrix on every push wastes minutes and creates red-X noise on intermediate
commits. Apply the `ci-run` label when the PR is ready for a real CI gate
(e.g. before requesting human review, before merge, or after a fix-loop).
Direct pushes to `main` always run CI as the final pre-merge guard.

A label change does not restart the tests (ADR-028, rule 6): on a
`labeled` event the matrix runs only when the label added is `ci-run`
itself, and on an `unlabeled` event never. Nor does an edit of the PR's
title or description: on an `edited` event the matrix runs only when the
base branch changed, because the merge under test is then another one.
The results already reported for the commit stand. (The cheap always-on
job, `changelog`, does run again on a label change or an
edit, about a minute in all: a job skipped by its condition reports as
passed under its own name, which would sit over an earlier red result
for the same commit.)

`Test (windows-2025)` and `Test (macos-latest)` are REQUIRED checks in
the branch rulesets. Never gate this job (or the Windows jobs below) on
the changed paths, here or with a workflow-level path filter: a job
skipped as a whole never reports those names and the PR waits forever.
The paths are read INSIDE the job ("Decide the scope" below), which then
ends green.

Windows is not in this matrix. Its suite took about 24 minutes in one job
and set every PR's CI time, so it runs in parts, side by side, in the
three jobs after this one, and the job among them named
`Test (windows-2025)` reports the required check for all of them.

A dispatch that sets `posix_tests` runs this job too, for a branch that
has no pull request yet. Only that input starts it: every other dispatch
leaves it out, as before. The suite really runs there: "Decide the scope"
answers suite=true for any event but a pull request
(scripts/ci/change-scope.mjs), so neither the suite, the native tests nor
the build is skipped (the release/* DMG steps are for a pull request only:
github.head_ref is empty on a dispatch). Nothing waits
on this job or reads its result (`Test (windows-2025)` waits for the
Windows jobs), and a release reuses only a push or pull request run
(scripts/ci/reuse-green-ci.mjs REUSE_EVENTS), never a dispatch.

## test-windows-part and test-windows-build: the Windows suite in parts

Windows, in parts (2.1.3-beta.6). In one job the Windows suite took a
median of 24 minutes (26 for the job, five runs on 2026-11-15 and 16) and
set the CI time of every PR. The two jobs below run side by side, and a third,
`test-windows`, named `Test (windows-2025)`, waits for them and reports the
required check:
  - test-windows-part: the unit suite in four parts (vitest --shard); the
    four together are the whole suite, each file in one part. The few files
    that start many Windows PowerShell processes are spread across the
    parts by weight, and every other file goes where vitest's own hash
    split puts it (vitest.config.ts, scripts/ci/shard-by-weight.mjs). The
    count is `matrix.of`, the number of parts in `matrix.part` (a test
    holds the two together): add a part to both to raise it. Each part's
    summary lists its slowest files, which is where a weight that has
    drifted shows.
  - test-windows-build: the typecheck, the native tests and the build. On
    a release/* branch the installer is made once, by
    `release-windows-installer` (below), which this check never waits for.
Each decides the scope itself ("Decide the scope"), as the Test jobs do,
and starts on the same events. None of their names begins with `Test (`,
so the release gate and the green-run reuse (TEST_JOB_RE) read only
`Test (windows-2025)`, which stands for them. Both are matrix jobs so
that, skipped as a whole on a label change or an edit, they report their
names unexpanded and the results already in the PR's list stand.

Both run on x64 (windows-2025) and on Windows on Arm (windows-11-arm),
from 2.1.3-beta.30 (plan step L10.7): the installer carries
an arm64 app, so the suite and the native tests run on that architecture
too, on every pull request labelled ci-run, and `Test (windows-2025)`
stands for both. A dispatch with `windows_tests` runs the two jobs (not
the required check, which a dispatch never reports).

Each job has a timeout: a part takes under 10 minutes and the build about
2, so 30 minutes (10 for the check, which takes seconds) stops a hung job
long before GitHub's default of six hours. A part that times out fails
the check.

windows-2025 pinned (not -latest): the windows-2025-vs2026 image that
windows-latest now redirects to ships ONLY Visual Studio 2026 ("18"), which
@electron/node-gyp cannot use yet -> better-sqlite3 rebuild fails. Unpin
once the electron toolchain supports VS 2026.

No native rebuild on Windows, and so no VS Build Tools and no Python.
node-pty and better-sqlite3 ship N-API prebuilt binaries
(prebuilds/win32-x64, prebuilds/win32-arm64) that load unchanged under
Electron (verified:
test:unit:native loads SQLite under electron-as-node from the prebuild),
so they are used as-is: `npm ci --ignore-scripts` builds nothing, and the
installer is packaged with `--config.npmRebuild=false`. This drops a
dependency on community.chocolatey.org, whose per-IP rate limiting (behind
Cloudflare) intermittently blocks GitHub's SHARED runner IPs and failed the
VS Build Tools install at random with "not valid XML". macOS and Linux
still rebuild node-pty from source, in the test job.

No git operation in these jobs needs the token (the scope reads local git,
and the WP1 ledger fetch reads the public origin), so the checkouts do not
leave it on disk while the PR's own code runs.

## test-windows: the required Windows check

The required check `Test (windows-2025)`, for the Windows suite jobs above
(`test-windows-part` and `test-windows-build`, not the release/* installer
jobs). It needs both of them and starts whatever they ended with (`always()`:
without it, a part that failed would leave this job skipped, and a skipped
job reports as passed). scripts/ci/all-parts-passed.mjs then passes only
when each of them passed: a part that failed, was cancelled, timed out or
was skipped fails it. That includes a run cancelled as a whole (a newer
push or run replaced it, or someone cancelled it): this job still starts
and fails, so a Windows run that did not finish never reads as passed. It
is not `!cancelled()`, which does not start it in a cancelled run and can
leave the check skipped. The red check left on a commit that a newer push
replaced is harmless, as the old Windows matrix job's cancelled check was.
Its event rule is otherwise the Test jobs', so on a label change or an
edit it is skipped with them and the results already reported for the
commit stand.

It is a matrix of one, named from `matrix.os` as the `test` job is, for
that skip: a job skipped by its condition reports its name unexpanded, and
GitHub counts a skipped check as passed. With a plain name, a label change
would report a skipped `Test (windows-2025)` over a red one. `os` only
names the check; the job runs on Linux (below).

It ends, as the Test jobs do, with the step named after the tree under
test, which a beta release reads to reuse this run (ADR-028, rule 4;
scripts/ci/reuse-green-ci.mjs). Every job of a run checks out the same
commit, so that is the tree the parts tested; on a documentation-only
change, when every part skipped the suite, the step is skipped too. Keep
these two steps last, and never give them always() or continue-on-error.
Nothing in this job is Windows, so it runs on a Linux runner, which starts
in seconds. It only reads.

## The suite's reports

The Test jobs (macOS and Linux), each Windows part and the Windows native
tests write vitest's JSON report and keep it for 90 days as an artifact whose
name begins `vitest-`, after a failed suite too. The reporters named beside
`json` are vitest's two defaults on GitHub Actions, which naming any reporter
would otherwise replace; no test is filtered out by them. The native tests
are started with the script `npm run test:unit:native` runs, so that the
flags reach vitest in every shell.

`scripts/wp1/skip-ledger.mjs` reads the reports of one run and writes, per
system, every skipped, todo and expected-to-fail test by file and name, and
the ones that differ between the systems:

    gh run download <run> -p 'vitest-*' -D <folder>
    node scripts/wp1/skip-ledger.mjs <folder> --out <file.md>

An expected-to-fail test reads as passed in vitest's report, so
`tests/unit/setup.ts` marks each one there.

## snap-e2e: Snap on Windows end to end, and the checks the job runs

Snap on Windows, end to end (plan 2.1.3-beta.16, section A1).
The built app runs on the GitHub Windows runner's own
desktop (the test machine has nobody signed in, so it cannot), with the
helper built here and handed to the app through its test-only helper path
(the app runs from out/main, where the path beside a packaged app is not):
tests/e2e/snap-windows.spec.ts presses Snap and reads what it does. Before
it, one run of the helper's capture mode from a `runas /trustlevel:0x20000`
token (scripts/ci/snap-basic-user.mjs). On this runner that token has the
Administrators group for deny only but keeps a High mandatory level (run
45273010875: "CAPTURES, but the token was not read as a basic user's"), so
a capture from a session that is not elevated is still unread here.

Playwright runs with --retries=0 (playwright.config.ts sets one retry for
the VM's full run; it must not apply here), and the step after it fails the
job when the report shows a test that was retried or reported flaky
(scripts/ci/playwright-no-retry.mjs). A red run is answered by its cause,
never by a retry, a longer timer or a looser bound.

Each `playwright test` run clears its output folder when it starts
(test-results unless --output names another), so the Snap run keeps
test-results and the Accounts and motion runs each write theirs under the
uploaded folder: a later run never deletes the failure files of an
earlier one before the upload takes them.

It runs ONLY on a dispatch that names it (`snap_e2e`), never on a pull
request or a push. It is section evidence, like a test-machine line: it is
not one of the checks a PR waits for, not in release.yml and not read by
scripts/release-gate.mjs. It only reads: no secret, read-only permissions,
the actions pinned by commit. What is uploaded as snap-e2e-<os> is the
readings, Playwright's report, its pictures of the app's own windows and
D12's pictures of the Snap menu's box (cut from the runner's own screen),
then the Accounts layout check's report and the window motion check's
report and readings, each with its own Playwright files (the Accounts
check writes no readings), then the tab toast check's and the sidebar
refresh's readings and shots (sidebar-refresh/: sidebar-cards.png,
sidebar-narrow.png, tab-headers.png, quick-start.png), then the Services
usage shots and readings (services-v4/: services-simple.png,
services-app-usage.png, services-machine-usage.png,
services-in-titlebar.png, services-short.png, services-short-end.png,
services-chevron-off.png), then the Sentinel shots, the Logs shots
(logs-page/: logs-list.png, logs-dates.png, logs-search.png, logs-outline.png, settings-logs.png), the title bar statuses
shots (title-bar-statuses/: statuses-rest-, statuses-flyout-,
statuses-pinned-, statuses-provider- and statuses-sentinel-<width>.png,
title-bar-statuses-1600.png), the command button
shots (command-buttons/), then the Cloud Agents page check's report (no
readings), then the sidebar group drag check's readings and its shot
(group-drag/: group-drag-readings.json, group-dragged.png), then the hang
record's readings and its shot (hang-record/: hang-record-readings.json,
hang-notice.png).
tests/unit/scripts/snap-e2e-job.test.ts evaluates its condition.

The spec's second part (plan 2.1.3-beta.18, section 7.5)
opens a Codex tab in an app of its own: Codex 0.157.1, the version the
test machine's readings used (probe P19, beta.17 C9), installed from npm
into a prefix and a cache of its own with scripts off, as the Probe P19 job
installs it, and put first on the app's PATH, so the app finds the npm
shim as it finds a user's npm install. Its model is a stand-in on a
loopback port (probe P11's) and its config names one tool server that
cannot start, so Codex shows its warning count.

The clipboard image paste (plan 2.1.3-beta.21 phase 2; ADR-032): with
snap_e2e_paste set, Claude Code 2.1.332 is installed as well, from its
platform package with scripts off into a prefix of its own (as the
claude-conformance job installs it), and the spec's part three runs:
`probe` (PW2, then PW1 for Codex and for Claude Code) or `gate` (C2 on
the clipboard route and C4, eight presses each under the load grader;
until 2.1.3-beta.22 also C2 on the path route behind the test switch, its
control, which went with the route: ADR-032). The
job's timeout is set from the press count times each test's bound plus
the build, and every beforeAll, afterAll and test counts: Playwright gives
each its own slot at the project timeout (30 s, playwright.config.ts)
unless the spec sets one. 45 minutes for the build and parts one and two;
`probe` adds PW2 (a 60 s start, its 120 s test and its close at 30 s:
3.5 min) and two PW1 groups, each its start (3.5 min), its one test's
bound (9 min) and its close (2 min), 14.5 min, so 45 + 3.5 + 2 x 14.5 =
77.5; `gate` adds two groups, each its start (3.5 min), 8 presses of 70 s
(9.3 min) and its close (2 min), so 45 + 2 x 14.8, which was rounded up
to 75 (95 with the path route's third group). The Accounts layout check
(two hooks and three tests, each at the config's 30 s: 2.5 min) and the
window motion check (a start hook bound 150 s, two tests bound 180 s and
a close hook at 30 s: 9 min; its third test, 120 s, is counted further
down) were not in that sum; each adds its slots,
11.5 min together, so 57, 89 and 87 (45, 77.5 and 74.7, each plus 11.5,
rounded up). Raised for those slots, never to answer
a red run. The tab toast check (a start hook bound 150 s, five tests, two
bound 60 s, and a close hook at 30 s: 6.5 min) and the sidebar refresh
shots (a start hook bound 150 s, four tests and a close hook at 30 s:
5 min) add theirs the same way, 18 then 23 min of checks, so 68, 101 and
98. The sidebar v8 shots (2.1.3-beta.33 lane SB: Saved, the search and
the compact view, three more tests at 30 s) make the sidebar spec 6.5
min and the checks 24.5, so 70, 102 and 100. The gate's Codex press 1 is
its conversation's first turn, which may wait for its running stage too
(2.1.3-beta.34 lane FL, THE FIRST TURN in the spec: 120 s and 20 s more),
so the gate is 102. The Services usage shots (2.1.3-beta.36 lane SVB: a
start hook bound 150 s, five tests, one bound 60 s, and a close hook at
30 s: 6 min) make the checks 30.5, so 76, 108 and 108. The Sentinel
shots (2.1.3-beta.36 lane SVS: a start hook bound 150 s, five tests and a
close hook at 30 s: 5.5 min) make the checks 36, so 81, 114 and 113.
The command button shots (2.1.3-beta.36, Command buttons v1 PR 2: a
start hook bound 150 s, three tests and a close hook at 30 s: 4.5 min)
make the checks 40.5, so 86, 118 and 118. The Cloud Agents page check
(2.1.3-beta.37: two hooks and three tests at 30 s: 2.5 min) makes the
checks 43, so 88, 121 and 120. The hang record check (2.1.3-beta.37, crash
recovery phase 1: a start hook bound 150 s, five tests bound 60 s, 180 s,
300 s, 120 s and 180 s, and a close hook at 30 s: 17 min) makes the
checks 60, so 105, 138 and 137. The sidebar group drag check
(2.1.3-beta.37 lane DR37, run before the hang record check: a start hook
bound 150 s, two tests and a close hook at 30 s: 4 min) makes the checks
64, so 109, 142 and 141 (45 + 64; 45 + 3.5 + 29 + 64 = 141.5, rounded
up; 45 + 32 + 64). The crash keepers check (2.1.3-beta.38, crash recovery
phase 3: three Windows tests bound 480 s each, each with its 150 s wait
after the crash, and the macOS and Linux test bound 240 s, skipped here
but counted: 28 min) makes the checks 92, so 137, 170 and 169 (45 + 92;
45 + 3.5 + 29 + 92 = 169.5, rounded up; 45 + 32 + 92). The command button
spec's notes list test (2.1.3-beta.38, a fourth test at 30 s: 0.5 min)
makes the checks 92.5, so 138, 170 and 170 (45 + 92.5 = 137.5, rounded
up; 45 + 3.5 + 29 + 92.5; 45 + 32 + 92.5 = 169.5, rounded up). GATE C4
held (2.1.3-beta.38, SMF38: a new leg, not a red run's answer): `gate`
runs C4 a second time with Claude Code's tab in a holder of the session
helper, its own start (3.5 min), 8 presses of 70 s (9.3 min) and its
close (2 min), 14.8 min, so `gate` is 185 (45 + 46.8 + 92.5 = 184.3,
rounded up). The config editor check (2.1.3-beta.39, CFG39 PR 1: a start
hook bound 150 s, seven tests, one bound 180 s, and a close hook at 30 s:
9 min) makes the checks 101.5, so 147, 179 and 194 (45 + 101.5 = 146.5,
rounded up; 45 + 3.5 + 29 + 101.5 = 179; 45 + 46.8 + 101.5 = 193.3,
rounded up). The Orchestration preview page check (2.1.3-beta.39, the
Cloud Agents spec rewritten: a start hook bound 150 s, a third test bound
120 s, and two more tests and a close hook at 30 s: 6 min, where it was 2.5)
makes the checks 105, so 150, 183 and 197 (45 + 105; 45 + 3.5 + 29 + 105 =
182.5, rounded up; 45 + 46.8 + 105 = 196.8, rounded up). The Services spec's two
Slow shots (2.1.3-beta.40, lane STAT40: two tests, each bound 60 s) make the
checks 107, so 152, 185 and 199 (45 + 107; 45 + 3.5 + 29 + 107 = 184.5, rounded
up; 45 + 46.8 + 107 = 198.8, rounded up). Its lost-session part shots (a test
bound 90 s: 1.5 min) make the checks 108.5, so 154, 186 and 201 (45 + 108.5 =
153.5, rounded up; 45 + 3.5 + 29 + 108.5 = 186; 45 + 46.8 + 108.5 = 200.3,
rounded up). The Logs shots (2.1.3-beta.40, LOGS40 PR 1: a start hook
bound 150 s, three tests and a close hook at 30 s: 4.5 min) make the checks 113, so
158, 191 and 205 (45 + 113; 45 + 3.5 + 29 + 113 = 190.5, rounded up; 45 + 46.8 +
113 = 204.8, rounded up). The Services spec's same lost-session part on a folded bar
(2.1.3-beta.40, STAT40 PR 2: a ninth test, bound 90 s: 1.5 min) makes the checks 114.5,
so 160, 192 and 207 (45 + 114.5 = 159.5, rounded up; 45 + 3.5 + 29 + 114.5 = 192;
45 + 46.8 + 114.5 = 206.3, rounded up). Three specs the job runs had not been
counted (2.1.3-beta.40, the merge check of the title bar statuses fold): the title
bar statuses shots (a start hook bound 150 s, and eight tests and a close hook at
the describe's 90 s: 16 min), the Agent tools page shots (a start hook bound 180 s,
a close hook and five tests bound 120 s: 15 min) and the strip layout check at 1280
(seven slots with a bound of their own, four at the config's 30 s: 10 min). They
make the checks 155.5, so 201, 233 and 248 (45 + 155.5 = 200.5, rounded up;
45 + 3.5 + 29 + 155.5 = 233; 45 + 46.8 + 155.5 = 247.3, rounded up). The title bar
statuses spec's setup page and Settings row (2.1.3-beta.40, STAT40 PR 3: two more
tests, one bound 240 s for the second start of the app and one 120 s, so ten tests
and nine slots at the describe's 90 s: 22 min, not 16) make the checks 161.5, so
207, 239 and 254 (45 + 161.5 = 206.5, rounded up; 45 + 3.5 + 29 + 161.5 = 239;
45 + 46.8 + 161.5 = 253.3, rounded up). The Logs spec's fourth test (2.1.3-beta.40, LOGS40
PR 4: the Settings Logs group and its Keep for dialog, at 30 s: 0.5 min) makes the checks 162,
so 207, 240 and 254 (45 + 162 = 207; 45 + 3.5 + 29 + 162 = 239.5, rounded up; 45 + 46.8 +
162 = 253.8, rounded up). The Services spec's tenth test (2.1.3-beta.40, QUITTIME40:
the user's Close all in a second app, bound 120 s: 2 min) makes the checks 164, so
209, 242 and 256 (45 + 164 = 209; 45 + 3.5 + 29 + 164 = 241.5, rounded up; 45 + 46.8 +
164 = 255.8, rounded up). The window motion spec's third test (2.1.3-beta.42, WAIT42
PR 3: the waiting part's two loops, bound 120 s: 2 min) makes the checks 166, so
211, 244 and 258 (45 + 166 = 211; 45 + 3.5 + 29 + 166 = 243.5, rounded up; 45 + 46.8 +
166 = 257.8, rounded up). The Logs spec's fifth test (2.1.3-beta.42, WAIT42 PR 4: a job's busy
reaches main while its 50 s call runs, in an app of its own, bound 180 s: 3 min) makes the checks 169,
so 214, 247 and 261 (45 + 169 = 214; 45 + 3.5 + 29 + 169 = 246.5, rounded up; 45 + 46.8 + 169 =
260.8, rounded up). The sidebar spec's second describe (2.1.3-beta.42, REACH41 PR 7: the Left running
group in an app of its own, a start hook of 150 s, three tests and a close hook at the config's) takes its
slots from 6.5 min to 11, so the checks are 175 min, and 220, 253 and 267 (45 + 175 = 220; 45 + 3.5 + 29 +
175 = 252.5, rounded up; 45 + 46.8 + 175 = 266.8, rounded up). The tab toast spec's sixth test (2.1.3-beta.42, MACP41 stage 9:
Nobody signed in there, its Open Machines and the page it opens, bound 60 s: 1 min) makes the checks 176, so 221, 254 and 268
(45 + 176 = 221; 45 + 3.5 + 29 + 176 = 253.5, rounded up; 45 + 46.8 + 176 = 267.8, rounded up).
The session restore check (2.1.3-beta.42, WAIT42 PR 7: it ran in no job before; a start hook bound 120 s, a close hook
bound 60 s and four tests bound 90 s, the fourth the update's way: 9 min) makes the checks 185, so 230, 263 and 277 (45 +
185 = 230; 45 + 3.5 + 29 + 185 = 262.5, rounded up; 45 + 46.8 + 185 = 276.8, rounded up). The first launch check
(2.1.3-beta.42, WAIT42 PR 7: it ran in no job either; a start hook, a close hook and five tests, each at the config's 30 s:
3.5 min) makes the checks 188.5, so 234, 266 and 281 (45 + 188.5 = 233.5, rounded up; 45 + 3.5 + 29 + 188.5 = 266; 45 +
46.8 + 188.5 = 280.3, rounded up). The two other specs of an update that read the new order of its start-up pages
(2.1.3-beta.42, WAIT42 PR 7; neither ran in a job before): the upgrade's Codex question (three groups, each a start hook,
a close hook and a test bound 120 s: 9 min) and the stamped-ahead release notes (a start hook bound 120 s, a close hook
and four tests: 4.5 min) make the checks 202, so 247, 280 and 294 (45 + 202 = 247; 45 + 3.5 + 29 + 202 = 279.5, rounded
up; 45 + 46.8 + 202 = 293.8, rounded up). The Codex right press check (2.1.3-beta.42, #854: a start hook of 150 s, two tests
of 90 s each and a close hook of 60 s: 6.5 min) makes the checks 208.5, so 254, 286 and 301 (45 + 208.5 = 253.5, rounded up;
45 + 3.5 + 29 + 208.5 = 286; 45 + 46.8 + 208.5 = 300.3, rounded up). The tab toast spec's seventh test (2.1.3-beta.43, #880:
a broadcast one tab missed, bound 60 s: 1 min) makes the checks 209.5, so 255, 287 and 302 (45 + 209.5 = 254.5, rounded up;
45 + 3.5 + 29 + 209.5 = 287; 45 + 46.8 + 209.5 = 301.3, rounded up). The window motion spec's second test (2.1.3-beta.43,
#860: it waits for a quiet tab's working chip to go, which now takes 65 s, so its bound is 270 s, where it was 180: 1.5 min)
makes the checks 211, so 256, 289 and 303 (45 + 211 = 256; 45 + 3.5 + 29 + 211 = 288.5, rounded up; 45 + 46.8 + 211 = 302.8,
rounded up). The Services spec's two new tests (2.1.3-beta.43, #850: Slow with two added machines, and a note with a
reason, each bound 60 s: 2 min) make the checks 213, so 258, 291 and 305 (45 + 213 = 258; 45 + 3.5 + 29 + 213 = 290.5,
rounded up; 45 + 46.8 + 213 = 304.8, rounded up). The session restore spec's fifth test (2.1.3-beta.43, WAIT42 PR 8: a
choice of some, bound 90 s: 1.5 min) makes the checks 214.5, so 260, 292 and 307 (45 + 214.5 = 259.5, rounded up;
45 + 3.5 + 29 + 214.5 = 292; 45 + 46.8 + 214.5 = 306.3, rounded up). The start measure (2.1.3-beta.43: one test bound 600 s,
10 min) makes the checks 224.5, so 270, 302 and 317 (45 + 224.5 = 269.5, rounded up; 45 + 3.5 + 29 + 224.5 = 302;
45 + 46.8 + 224.5 = 316.3, rounded up). The session restore spec's sixth test (2.1.3-beta.44: a card's Restart and a config
with New conversation each time, bound 150 s: 2.5 min) makes the checks 227, so 272, 305 and 319 (45 + 227 = 272;
45 + 3.5 + 29 + 227 = 304.5, rounded up; 45 + 46.8 + 227 = 318.8, rounded up). The account view accessibility check
(2.1.3-beta.44: one test bound 150 s, 2.5 min: a link in the account view pressed through UI Automation opens in the
browser once, on a made-up account and a page of the spec's own) makes the checks 229.5, so 275, 307 and 322
(45 + 229.5 = 274.5, rounded up; 45 + 3.5 + 29 + 229.5 = 307; 45 + 46.8 + 229.5 = 321.3, rounded up). The window
hears check (2.1.3-beta.44, #816: a start as a user makes it and a page that gets no key, each bound 90 s, and a window
that never gets one, bound 120 s: 5 min) makes the checks 234.5, so 280, 312 and 327 (45 + 234.5 = 279.5, rounded up;
45 + 3.5 + 29 + 234.5 = 312; 45 + 46.8 + 234.5 = 326.3, rounded up).
The Ask in place check (2.2.0-beta.1: a start hook bound 150 s, a close hook bound 60 s and two tests bound 90 s each: 6.5
min) makes the checks 241, so 286, 319 and 333 (45 + 241 = 286; 45 + 3.5 + 29 + 241 = 318.5, rounded up; 45 + 46.8 + 241 =
332.8, rounded up).
The stamped-ahead notes spec has three tests since 2.2.0-beta.1 (the page on the old rename is gone, and its test with
it): 4 min, so the checks make 240.5 and the probe 318 (45 + 3.5 + 29 + 240.5 = 318); 286 and 333 stand.
The three specs of the old update pages went with the pages in 2.1.3-beta.45 (16.5 min: 224), and the strip layout
check's fourth case is two since 2.2.0-rc.1 (#922), each bound 60 s (1 min more), so the checks make 225, and 270, 303
and 317 (45 + 225 = 270; 45 + 3.5 + 29 + 225 = 302.5, rounded up; 45 + 46.8 + 225 = 316.8, rounded up).
The Codex sign-in panel check (2.2.0-rc.1, #930: a start hook bound 150 s, five tests bound 120, 240, 180, 180 and
180 s and a close hook: 18 min) makes the checks 243, so 288, 321 and 335 (45 + 243 = 288; 45 + 3.5 + 29 + 243 = 320.5,
rounded up; 45 + 46.8 + 243 = 334.8, rounded up). It takes a sign-in in the Accounts page's panel through the built app
with a stand-in for Codex, and writes pictures of each state it reaches, at 1280x800 with a scale of 1.5 and at
1000x640, into codex-sign-in-pictures in the uploaded folder (artifact snap-e2e-windows-2025).
The window-hears check has a fourth case since 2.2.0 (#1047: a window that draws nothing, bound 120 s, so the file's own
checks are 7 min), so the checks make 245, and 290, 323 and 337 (45 + 245 = 290; 45 + 3.5 + 29 + 245 = 322.5, rounded up;
45 + 46.8 + 245 = 336.8, rounded up).
tests/unit/scripts/snap-e2e-job.test.ts reads these figures from the
specs.

## perf-plan, perf-measure and perf-report: the performance harness

2.1.3-beta.40 (OPT40 PR 1, the proof in CI): the performance harness
(scripts/perf) on GitHub-hosted Windows runners, side by side for the
published 2.1.2, the published 2.1.3-beta.39 and this run's own installer
(`candidate`, only with `windows_installer` in the same dispatch). Three
jobs, all on a dispatch that names `perf_measure` and on nothing else:
  - perf-plan: which legs (scripts/perf/ci-measure.cjs plan): ONE probes
    leg for every build, one day leg for each and, when named, one drawing
    leg for every build, from the dispatch's `perf_builds` and `perf_parts`;
  - perf-measure: each leg on its own windows-2025 runner. The published
    installers are downloaded from this repository's own releases and
    refused, with nothing run, unless their SHA-256 is the one pinned in
    scripts/perf/builds.json (checked after the download and again just
    before the installer runs). The probes leg runs every build in turn on
    the SAME runner (the same build has read up to 30 % apart between
    dispatches, so a processor figure compares only with the other builds
    of the same probes leg), 1, 10 and 25 tabs, and the whole round twice
    (A B C A B C): each run installs the build, measures it on a staging
    root of its own and uninstalls it (about 30 minutes a run, about 3
    hours for three builds, limited to 255 minutes); the day legs run ten
    tabs for two hours once each (about 2 h 15). The drawing part, only
    when `perf_parts` names it, is one leg for every build like the
    probes: what draws the window at 1 and 10 working tabs, as it is and
    with one suspect taken away at a time (about an hour a build). Their
    busy windows also count how often the window draws (a 20 second trace
    after each), which is the section of the table that holds a build to
    2.1.2.
    `perf_quick` shortens each part so the harness can be seen to run;
    its table is marked as not to be quoted;
  - perf-report: the table, one column per build in the order given
    (scripts/perf/report.cjs --builds): the app's processor at rest and
    with 10 and 25 working tabs, its memory after the start and after the
    day, the MB an hour from minute 30 to the end, the log lines and file
    calls an hour. Printed in the job summary and uploaded.
The runner draws terminals without a graphics card (the harness stages the
app with its DOM terminal), so the window's figures compare builds and are
not a desktop's. Section evidence only: not one of the checks a PR waits
for, not in release.yml, not read by scripts/release-gate.mjs. It only
reads: read-only permissions, no secret, the actions pinned by commit, and
nothing is published. The harness opens its own debug ports on the runner
(9333 and 9229, on loopback) for the app it started, and runs only where
scripts/perf/lib/guard.cjs allows it (a GitHub-hosted runner, with the
opt-in the harness sets). tests/unit/scripts/perf-measure-job.test.ts
evaluates the conditions.

## paste-e2e: the clipboard image paste on macOS and Linux

The clipboard image paste on macOS and Linux app machines (plan
2.1.3-beta.21 phase 3, 3.2 and 3.3; ADR-032), on the
GitHub macOS and Ubuntu runners: the built app (out/main, not packaged)
with real Claude Code 2.1.332 and Codex 0.157.1 against probe P11's model
stand-in on a loopback port (tests/e2e/paste-unix.spec.ts). `probe` runs
probes PM1 and PM2 (macOS) and PL1 (Linux); `readings` runs the app's own
route into each CLI, every press asserted. The two CLIs are installed as
snap-e2e installs them: Codex from npm, Claude Code from its platform
package, each with scripts off into a prefix and a cache of its own.
node-pty is rebuilt for Electron as the Test job rebuilds it on these
systems (better-sqlite3 goes to the same rebuild and keeps its prebuild).

Linux runs under Xvfb (X11; Wayland is not measured here, and is written
down as not measured). Claude Code reads the clipboard there by running
xclip or wl-paste, so the spec runs once per state of the two: neither
(both removed first), xclip, then wl-clipboard alone (which, under X11,
probe PL1 read does not serve Claude Code); each run is its own
Playwright run with PASTE_E2E_LINUX_TOOLS naming the state, and the next
state's run goes on whatever the last one answered. Unprivileged user
namespaces are allowed on the runner (Ubuntu 24.04's AppArmor restricts
them), so the app starts with Chromium's namespace sandbox on, every
process of it the runner user's. Not the setuid helper: run 46141007842
left each Linux run waiting out Playwright's 30 s worker teardown after
the app was stopped, and a process the root-owned helper starts is one
the runner user cannot stop.

Playwright runs with --retries=0, and the step after each run fails the
job when its report shows a test retried or reported flaky
(scripts/ci/playwright-no-retry.mjs). A red run is answered by its cause,
never by a retry, a longer timer or a looser bound. The timeout is set
from the presses: about 10 minutes of build and installs; macOS about 12
for either part; Linux, three states, each two tabs' start (4 min) and
its presses (about 4 min for `probe`; for `readings` 9 with xclip and
3 without): 60 and 50 minutes. The crash resume check (2.1.3-beta.38,
crash recovery phase 3: two tabs resumed, the app killed with SIGKILL,
each tab offered at the next start and resumed on its own account; two
tests, one with no helper beside the app and one with it, each bound 240 s)
adds 8: 68 and 58. Never raised to answer a red run. (The 80 and 70 now
set add RECP3 PR 3's third crash test and the helper's release build.)
The held readings (2.1.3-beta.38, SMF38: a new leg, not a red run's
answer) run once more on each system with Claude Code's tab in a holder
of the session helper, Claude Code's rows alone, readings only: on
Linux in the xclip state, one tab's start (2 min) and its three presses
(about 5): 7 more, so readings is 77.

It runs ONLY on a dispatch that names it (`paste_e2e`, `probe` or
`readings`), never on a pull request or a push. It is section evidence:
not one of the checks a PR waits for, not in release.yml and not read by
scripts/release-gate.mjs. It only reads: no secret, read-only
permissions, the actions pinned by commit. What is uploaded as
paste-e2e-<os> is the readings and Playwright's reports.
tests/unit/scripts/paste-e2e-job.test.ts evaluates its condition.

## claude-conformance: real-CLI conformance for Claude Code

Real-CLI conformance for Claude Code. It runs only when
asked: a dispatch with `claude_rc_version`, which the daily upstream CLI watch
(upstream-cli-watch.yml) does when a newer Claude Code is published. There is
no PR or push leg: nothing a PR changes can change what the published CLI
prints, and Claude Code ships almost daily.

Two legs per OS: the app's own floor (CLAUDE_MIN_MANAGED_CLI_VERSION, read
from the code), which shows the checks themselves hold on a version they
were written against, and the dispatched version, the one being asked about.
Each runs the CLI with no sign-in, no network request of ours and no secret,
in a fresh, empty CLAUDE_CONFIG_DIR, and checks (tests/integration/
claude-cli-conformance.test.ts, which reads the help through
claude-conformance-lib.mjs):
  1. the install answers `claude --version` with the version asked for, the
     app's own reader (parseClaudeVersion) reads it, and the managed-launch
     floor check (claudeManagedCliCompatibility) accepts it;
  2. `claude --help` still lists every switch of the reviewer's constant
     command line (CLAUDE_REVIEW_ARGS), and --output-format still offers json;
  3. --permission-mode still offers every mode the launch picker writes;
  4. `claude auth --help` lists login, logout and status, and `claude auth
     login --help` lists the three sign-in methods and --email;
  5. the Ask Conductor mod (the test file's header says how);
  6. the sign-in guard: whether Claude Code's own browser launch runs
     BROWSER in the app's form (a program, one switch, the link last),
     against a recorder in a scratch Claude folder: `claude auth login
     --claudeai` is started, ended after a bounded few seconds, and never
     completed (no sign-in, the folder removed).
Not driven here, because each needs a sign-in, a model call or a live
session: the hooks run against a real Claude (tests/integration/hooks/
real-claude.test.ts), the statusline and transcript shapes, and the
authority census (scripts/gen-claude-authority-manifest.mjs), a maintainer
tool that compares with one pinned Windows binary byte for byte.

The CLI is installed from its PLATFORM package (`@anthropic-ai/claude-code-
<os>-<arch>`: the native binary, no install script, no bin), with
--ignore-scripts, into a prefix of its own: nothing of Anthropic's or
anyone's runs at install time. The job holds no secrets, and every
third-party action is pinned by commit.

Each leg also builds the helper (the Windows leg checks the build's imports,
as the Helper job does) and runs
tests/integration/claude-cli-http-hooks.test.ts (ADR-061): how the CLI sends an
http hook (the request head and framing, a listener that refuses or is not
there, an environment that names a proxy), and whether a session's program,
the stand-in and the CLI itself, ends when its holder is killed hard.

## remote-helper-e2e: the remote helper device check

Remote helper device check (plan 2.1.3-beta.17, section A2, rule 35).
The app's own remote-helper code (src/main/remote-helper/,
no Electron) under Node, against an ephemeral localhost sshd on this runner
(as the Remote helper e2e jobs make it): no host and no secret. It builds the static Linux
helper (with its bridge mode) and aicc-fake-cli here, writes the helper's
manifest with the installer's own script, gives the account an rc file that prints a
line and sets a variable and a `claude` on PATH that only an interactive
login shell sees, then runs tests/live/remote-helper-device.live.ts once,
with retries off: Add (upload, hash equal, self-test), another install's
Remove refused, a session holding the fake CLI (bytes in, output out, the
rc variable), a resize, the ssh child killed and a re-attach with the
replay; from 2.1.3-beta.18 (section 3.2) a tab's status line, hook events
and tool calls, posted on the host by the helper's status, hook and relay
modes as its session files name them, reaching the app's side once each,
and again after the ssh child is killed (what was posted in the cut
arrives once it is back), and two tabs at once each getting only its own;
the end, Remove, nothing left under ~/.aicc. From 2.1.3-beta.21 (plan
phase 6) it then runs tests/live/remote-review.live.ts:
probes PV1 and PV2 against the stand-in Codex the rc step puts on the login
PATH (helper/probes/pv-codex-stand-in.cjs; its header says why not the real
Codex), the gate they decide (the app build's record of a PASS by
architecture, never a file on the host), and one codex_review asked by
REAL Claude Code 2.1.332 (the one install below) in a tab through the
session helper, which probe P11's model stand-in answers with its one
scripted tool_use turn (plan block 6.3's CI line): it runs on the
machine, the tool result Claude Code got carries a footer that names it,
and no review process starts on this runner's app side. Then (plan
2.1.3-beta.21 block 5.3's CI line, ADR-032) it runs
tests/live/remote-paste.live.ts with REAL Claude Code 2.1.332, installed
here from its platform package with scripts off into a prefix of its own
(as the claude-conformance job installs it), pointed at probe P11's model
stand-in on this runner's loopback: a helper tab's Alt+V and Snap send a
PNG by file.put, the CLI's own Ctrl+V reads it through the clipboard
stand-in, and the turn carries the picture, compared by its decoded RGBA
(helper/probes/png-rgba.cjs). The rc step's interactive login shell reads
the model stand-in's address from an env file that each of the two checks
writes and removes. From 2.1.3-beta.25 (plan phase 5;
ADR-032 R4) the paste check also runs a REAL Codex 0.157.1 tab through
the helper, installed here into a prefix of its own (as the paste-e2e job
installs it) and named to the check by path, never put on the login PATH
except between the swap and restore steps on a `real-ci` entry (the
review check's stand-in Codex stays there): its launch asks for the
session's data-control socket, Codex reads the picture through it, and
the turn on /v1/responses carries the picture by its decoded RGBA. Then
it runs tests/live/remote-restart.live.ts on the key
sshd: Restart Claude Code on its machine, keeping the conversation, with
the same real Claude Code (its step's comment says what it cannot
reach). Last, for ADR-030 P3 on a clean-up host, it runs
tests/live/remote-logind.live.ts against a third sshd whose logins are
logind sessions, on a logind that ends a login's processes at its end
(its step's comment says what it cannot reach).

It runs ONLY on a dispatch that names it (`remote_helper_e2e`), never on a
pull request or a push. It is section evidence, like a test-machine line:
not one of the checks a PR waits for, not in release.yml and not read by
scripts/release-gate.mjs. It only reads: no secret, read-only permissions,
the actions pinned by commit. What each leg uploads (remote-helper-e2e-<leg>)
is the two programs it built and the helper's manifest (a host line from a test
PC runs the same file with them), the readings, and from 2.1.3-beta.37 the
readings of an app start whose Escape press did not answer, the
launch-stall-*.json files that tests/e2e/helpers/launch-stall.ts writes into
the app check's Playwright folder, test-results. The app check is each job's
one Playwright run, so no later run clears that folder before the upload.
Those files by name and nothing else of the folder: the artifact is public,
and the rest of test-results is whatever Playwright writes there. Its page
snapshots (error-context.md) hold each input's value, a password field's
too, and the saved password case types the run's throwaway password into
the Add panel; a trace or a screenshot, if the config ever turned one on,
would hold the same. A list of what to leave out is safe only until the next
setting nobody thought of; a list of what to keep is safe whatever
Playwright writes. tests/unit/scripts/remote-helper-e2e-job.test.ts
evaluates its condition.

From 2.1.3-beta.29 (plan section 5.7) it is a matrix,
one leg per Linux host system, each leg's entry naming its runner, the
helper's Rust target, its dev folder under helper/target and its row of the
helper table (src/main/remote-helper/manifest.ts HOST_HELPER_ROWS); its
legs run side by side and none stops another (fail-fast off). Every step
is the one leg's as before, with the target and the folder taken from the
entry, and each leg uploads as remote-helper-e2e-<leg>. The entry's
review_codex says how its review check runs: `stand-in` as above, or
`real-ci`: the real Codex 0.157.1 the job installed, put on the login
PATH by a step after the device check's verdict and taken off by one
after the review check's verdict, whatever it was, so the paste check and
every later check see the stand-in there as on linux-x64, meant to answer
probe P11's model stand-in on this runner's loopback from a Codex home of
the run's own signed in with a made-up key on standard input
(tests/live/remote-review.live.ts, header). No entry runs it: on its
first run (47323438162, linux-arm64) Codex 0.157.1 did not take its
endpoint from OPENAI_BASE_URL (plan fact F12), so every entry runs the
stand-in, the arm64 review proof stays closed, and the mode and its two
steps stay for a later leg (helper/probes/README.md). Each leg
first runs tests/live/remote-no-cli.live.ts, before the rc step puts any
CLI on the login PATH: a machine with no assistant CLI on it, added and
Checked; the entry's no_cli says what its row gives it (`not-checked`,
today's rule, on both Linux legs: the control).

## remote-helper-e2e-macos: the Mac host legs

2.1.3-beta.29 (plan section 5.7, step L5.6):
the Mac host legs, beside the Linux ones above, on the same dispatch-only
condition, none of the required checks and needed by no job. Two entries,
each run natively: macos-arm64 on GitHub's own Apple silicon runner (its
row of the helper table, darwin-arm64), and macos-x64 on its Intel
runner, macos-15-intel (darwin-x64; plan step L5.10, fact F4). The job's
first part needs nothing of the helper's own Mac build: the account's
login shell set to zsh with the rc files a Mac account with Homebrew and
Node has, and an sshd on the loopback address with a throwaway host key
and client key (plan decision D11), started with the entry's sshd_prefix
in front. It is tried with UsePAM yes (as a Mac runs its own), then UsePAM
no (as the Linux job runs it), then the system's own Remote Login, and the
kind that answered is recorded each time (plan fact F5). On the macos-arm64
entry only, Claude Code 2.1.332 and Codex 0.157.1 go into prefixes of their
own as on Linux (fact F7), and the keychain readings of plan section 5.9 are
taken (fact F9, for decision D12): a throwaway keychain whose password is
made in the step, masked, and given to `security` on standard input only;
made-up values that are not shaped like any real key; real Claude Code
running one print-mode turn per reading over the job's own sshd against
P11's model stand-in, through a front that records which credential each
request carried, with every other address sent to a dead loopback port
(tests/live/remote-keychain.live.ts, header); and K6, what Codex's sign-in
status says over ssh from a made-up sign-in file in a throwaway home of
its own. A step that always runs deletes the keychain and puts the
account's search list back. Not on this job, each for its reason: the
review check (unproven on a Mac by design, plan decision D14), the paste
check (its stand-in is Linux only), the sudo check (it needs Docker), the
logind check (not a macOS thing) and the no-CLI check (both vendors ship
macOS builds). The second part (plan step L5.8), on every entry: the
pinned toolchain, the helper and the fake CLI built for the entry's target
and signed ad hoc (the helper as the Helper job's macOS build makes it,
its signature read with codesign -dv and kept, the last reading of K5), the
manifest as for the installer, tmux (from Homebrew on macos-arm64; on
macos-x64 the tmux release Homebrew ships, built from pinned source and
kept in the Actions cache, as Homebrew has no Intel bottles for tmux's
chain any more), and a `claude` (the fake
CLI) and the stand-in Codex on the login PATH, with ~/.zshrc reading the
env file a check writes, as the Linux job's rc step puts them; then the
device check (tests/live/remote-helper-device.live.ts,
#519's list: add and check, a session, a dropped connection back, kept
through a quit, a post-connect command, the partner terminal, remove, and
nothing left) and the folder check (tests/live/remote-mac-folder.live.ts,
plan decision D13: an extended attribute on ~/.aicc, and an access list it
could hide; fact F11). Each runs whenever the job was not cancelled, also
after a red keychain reading, and each has its own verdict step. Then, on
the macos-arm64 entry only (the one that installs Claude Code 2.1.332),
the restart check (plan step L5.9; tests/live/remote-restart.live.ts):
a real Claude Code tab there, restarted on its machine
keeping its conversation, against P11's model stand-in with a made-up
key (no keychain), with its own verdict step. Then, on that entry too
(plan 2.1.3-beta.30, steps L7.6 and L7.9): a password-only sshd and a
throwaway account it signs in; the real app through #519's E1 to E8 and a
saved password (tests/e2e/remote-app-machine.spec.ts, as the Linux job's
linux-x64 entry runs it), the password kept through the Keychain, in a
keychain of the run's that a step made the account's default and a step
that always runs takes away again (lane L7 part 2c); and the password
check (tests/live/remote-password.live.ts, the direct proof of the app's
askpass on macOS, step L4.1), each with its own verdict step.

## remote-helper-e2e-macos: the real app and a saved password

Plan 2.1.3-beta.30, steps L7.6 and L7.9, on
the macos-arm64 entry only, after every module check: the real app on
this runner as the app machine, built here and run under Playwright's
Electron, the runner its own other machine over the job's key sshd
(tests/e2e/remote-app-machine.spec.ts: #519's E1 to E8 through the
Machines page and the app's own tabs), then a saved password, as the
Linux job's linux-x64 entry runs them. The password is saved through
the app's own door into Electron's storage, whose key the app keeps in
the Keychain: a keychain of the run's, unlocked, the account's default
as a signed-in user's login keychain is, and the only one it searches
(lane L7 part 2c; the step before the check makes it). The app is quit
and started again, and that next start adds, checks and opens the
password sshd's machine, each ssh signed in by the app's askpass with
the password it read back through the Keychain. The readings name the
Keychain item the app used (its service and account, never its
secret). The unpackaged app reads the entry's helper, its manifest and
its own helper beside out/main, where the build step puts them, each
keeping its ad hoc signature. Then the password check
(tests/live/remote-password.live.ts) as the Linux job runs it, the
direct proof of the app's askpass on macOS (step L4.1). Both sign in to
a second sshd on 127.0.0.1:2223 that takes a password and no key
(UsePAM yes, as a Mac runs its own), its host key known here
(ssh-keyscan), made by the step below. It signs in a throwaway account
of the run's (REMOTE_APP_PASSWORD_USER, REMOTE_PASSWORD_USER), made
here with dscl: the runner's own account holds a secure token, so its
password is not set without the old one (dscl: eDSAuthFailed). Its
login PATH gets the fake CLI as claude, as the runner's does, so its
Check finds one (second dispatch: "Neither ... was found"). That
account's password is a new random one of the run's, masked, kept in a
0600 file whose path, never the password, the two checks are given,
and set with dscl reading its commands from standard input (never an
argument), or, if that is not taken, by passwd answered by expect from
the file; the step signs in with it once (an askpass that reads the
file) before the checks, or fails, and says which way set it. A key
with a passphrase, allowed by the key sshd and reached through an
~/.ssh/config alias that offers that key only, is made as on Linux.
The account and the key come after every module check, which do not
expect them; the app check, as on Linux, runs after them. What these
cannot reach, as on Linux: the app's dialog itself (the checks answer
in its place), a host that offers keyboard-interactive sign-in only,
and a packaged app (the release dry run): the Keychain item here is
made and read by the npm Electron under Playwright, never by the
signed app in a user's own login keychain.

## remote-helper-e2e-windows: the Windows host live file

Step L7.3: the Windows legs' own live file. It proves the leg (each
account by key, the host's architecture answer), the Windows host
tools of tests/live/host-tools.ts over ssh in the C1 wrapper, and the
leg's row. Steps L7.4 and L7.8 (lane L7 part 2b): #519's scenarios
through the app's own remote-helper code under Node, one round per
outer ssh shell (the machine's OpenSSH DefaultShell switched by the
file, put back after), with the job's helper build and node-pty's
console files as the row's bundle (its manifest written by the
packaging's own writer inside the file); on windows-x64 also the
accounts of fact F16 and the administrator. Its readings name the
rounds each scenario passed, and each scenario no round runs yet.
PowerShell 7 rather than bash: a bash step puts Git's own ssh first
on PATH, and the legs are about the system's OpenSSH client.

Watched (beta.36): on 10 and 12 Dec the hosted runner lost contact with
the server four times in this step, two legs each, and each time no job
log was kept. The step takes 5 to 10 min when well, so it ends at 20
min while the runner still lives and its log is kept. A watcher, a
second PowerShell 7 started at the step's start, prints one block each
60 s: the memory in use, the CPU load, the 10 processes that used the
most CPU since the last block and the 10 with the largest working set
(name, id, parent id, CPU seconds, MB), and how many of each process
the file starts are running. It ends with the step (a stop file, the
step's PowerShell gone, or 1230 s at most). Its own failure never
changes the step's result, which is the live file's exit code as before.
The step waits 30 s for the watcher's end block, so that block's three
CIM reads wait 5 s each (15 s at most, after the 5 s between its looks),
where a start or tick block's wait 20 s each: on a stuck WMI the end
block would otherwise be cut off in exactly the case it is for.
First, once (lane HOSTKILL), the runner's own ancestry: from the step's
PowerShell up, each process's name, id and whether it is alive, the
line ending at a parent id that names no process ("gone") or names one
made after its child ("reused": the id passed on). The live file's tree
walk once took a process by such an id (run 48991976750), so a next
loss can be read against what the runner's own chain was.

## helper: the Rust session helper job

The Rust session helper (helper/; ADR-029, ADR-030). The installers carry
its release build (release.yml builds it, and so do the release/* packaging
steps above), and the app runs every terminal on this computer through it
(from 2.1.3-beta.44; it is no longer a setting). This job is NOT a required check and nothing waits on it.
It builds and tests the helper on the three OSes it runs on, and uploads
the Windows build. On Windows it also fails if the release build imports a
C runtime DLL (scripts/check-pe-imports.mjs). From 2.1.3-beta.30 (plan
L3.5) a fourth leg runs on GitHub's Windows on Arm runner (windows-11-arm):
it builds and tests the helper natively (fact F12), checks the release
build's imports for the arm64 machine type and uploads it as
helper-windows-arm64; each Windows leg's machine type and upload name come
from the matrix (`machine`, `artifact`). On Linux it also builds a
static helper, checks it is static and uploads it (helper-linux-musl):
from 2.1.3-beta.17 the Windows installer carries that file for Linux
machines, built by release.yml's helper-linux job with these same steps,
and a VM or dev package takes it from this artifact (the arm64 file, from
2.1.3-beta.19, comes from the helper-linux-arm64 job below). Probe P7
(helper/probes/p7-windows-survival.ps1) is answered (2026-11-15, ADR-030);
its script rides in the artifact as the record of how, and it drives
commands this build no longer has, so running it again needs a
2.1.3-beta.5 helper-windows artifact.

Its job condition is the Test jobs' event rule and one dispatch case, nothing
else: it starts on a push, on a dispatch that names it (the `helper` input;
github.event.inputs gives each input as a string, so it is compared with
'true'), and on a pull request except for a label change other than `ci-run`
and an edit that is not a base change, which change no code and would only
rebuild four runners (the `ci-run` label is kept so the run that replaces
an in-flight one in the same group still builds). The paths are never part
of it. The dispatch case lets a helper/ section be built and tested on its
pushed branch before its pull request opens (plan 2.1.3-beta.12, C1).

It decides INSIDE the job, exactly as the Test jobs do (change-scope.mjs):
on the events that start it, the job starts on all four runners, scripts/ci/helper-scope.mjs says
whether a helper path (or this workflow) changed, and every step after it
carries `steps.scope.outputs.helper != 'false'` - only the literal 'false'
skips. A job-level path filter is never used here. The Test (os) jobs above
are not touched by it, and its name does not begin with `Test (`, so the
release gate and the green-run reuse (TEST_JOB_RE) never read it.

Cargo.lock: until it is committed the job cannot build with --locked. It
then generates one, uploads it as the `helper-cargo-lock` artifact (from the
Linux job) and FAILS, saying to commit it. Once it is committed, every build
and test runs with --locked.

Actions are pinned by commit (threat model 3.10); the comment names the tag.

## plain-terminal-limits: a plain terminal through the session helper, read both ways

A dispatch with `helper` runs it on Windows, macOS and Linux (`tests/live/plain-terminal-limits.live.ts`).
It builds the helper in release and runs the same programs in a plain terminal the usual way (node-pty
alone) and through the helper: a key to its echo, a paste of 1 MiB sent in the app's slices, 20,000
lines at once, a full-screen editor, Ctrl+C in a build and a program that ends at once. It fails when
the helper loses output or changes an exit code, or a program or shell is not left as expected; never
for a time. The 20,000 lines are asserted on macOS and Linux; on Windows they are only recorded, as
its console redraws rather than passing bytes on. The readings, with their spread, are in the job summary and the `plain-terminal-limits-*`
artifact.

## first-start: the one short setup walked whole

The dispatch input `first_start` (off, walk; it took the place of the beta.32 capture run's input, so ci.yml holds no more inputs than before) starts the job `first-start` on windows-2025, macos-15 and ubuntu-latest. It runs one spec, tests/e2e/first-start.spec.ts, with AICC_FIRST_START=1; without it the spec skips, and its helpers refuse to run outside CI, because it installs programs from the network, writes the registry and sets a proxy.

The app is the packaged one (electron-builder --dir, unsigned): a dev run keeps a data folder of its own and never changes it, so the setup's page of the data folder could not be walked in one. On Windows the built session helper is put where the package reads it.

No account, no key and no prompt to a provider: the installers run for real, each real sign-in is started as far as its address and cancelled, and from there on a stand-in answers for the assistant's account. The pictures (each page, dark and light, at two sizes) and the readings (how long each page took, the presses, the processes of a sign-in) are uploaded as first-start-<os> and summed up in the job summary.

It is no required check, is not in release.yml and is not read by scripts/release-gate.mjs. tests/unit/scripts/first-start-job.test.ts evaluates its condition and holds its steps.

## guide-page: the Feature Guide in the built app

2.2.0-beta.1 (GUIDE45). On a `snap_e2e` dispatch, in a job of its own, so
that it neither waits for the Snap job's hours nor adds to them (that job's
running sum is unchanged). The guide shows recorded pictures, which are not in
git: the recorder (guide-walks.yml) leaves them as artifacts of its runs. The
job takes, of each walk and theme, the newest pack of a green run of this
repository's own recorder that was recorded from the walk file of the tree it
checks (a pack holds that file's SHA-256), names the walks with none in its
summary (the page shows them without pictures), and fails only where a case of
the check has no walk to look at
(scripts/guide-walks/newest-fit.cjs, tests/e2e/guide-page-walks.json). It lays them out with
scripts/guide-walks/unpack.cjs (which refuses a pack that is not whole, a name
that leaves its folder, or a pack of another walk), builds the app and runs
tests/e2e/guide-page.spec.ts: the guide opens, a feature is found by typing, a
step goes by the keys, one button opens a page, another rings a part of a
session, the list is measured (every topic in view, the open one whole) at
seven pane sizes, and the page is photographed at 1100 by 700 and 1500 by 940, dark and
light (the pictures are in the job's artifact). In the smallest window the app
takes, 1280 by 720, it also holds the stage to be no smaller than the one the
recorder checks every step on (738 by 420, scripts/guide-walks/lib/boxes.cjs),
and saves the stage of the steps whose picture moves furthest to hold what they
point at.

Reading another run's artifact needs `actions: read`; the job's token is given
to that one step and to no other, and the job holds no secret. A run keeps its
packs for 90 days: with none left for a case's walks the job fails at that step, and
the recorder is run again. The release takes its pictures another way (GUIDE45 PR 10), so this
job is evidence for a change and nothing waits for it.

## screen-tests.yml: the end-to-end files no other job runs

`.github/workflows/screen-tests.yml`, a workflow of its own (ci.yml is at its
size limit): the `tests/e2e` files that no other job starts, on windows-2025 in
parts, each file on its own with no retry, the app built from the commit with its
session helper beside it. It starts where ci.yml starts its full run (the
`ci-run` label), by hand once the file is on the default branch, or on a push to
`probe/screen-tests`, and keeps each
file's report for 30 days. The codex part also installs the real Codex CLI and
starts `tests/integration/codex-plain-stand-in.mjs`. A new spec file goes into
one of its parts, or into a job elsewhere:
`tests/unit/scripts/screen-tests-job.test.ts` fails while it has neither.

`codex-rows` (rows 9, 21, 25 and 33 of the Codex qualification) and
`codex-setup-rows` (a setup with Codex and no Claude Code, and rows 1, 23 and
48), both with the real CLI at the minimum and the pinned version (row 48 with
the pinned one), are in the codex part for Windows and in a job of its own for
each of macOS (`macos-15`) and Linux (`ubuntu-24.04`, under Xvfb): those two
rebuild node-pty as the packaged app does. What they read is in the log as
`rows:` lines and in the report, and what a run does not cover as lines that
start `rows: limit:`. No account and no key of anyone's is used: each Codex
folder of a run is signed in with a made-up key and answered by the loopback
stand-in model. The case of a Codex never asked about keeps the app open for
45 s, past the first reading of a release the app makes 30 s after its start,
with a recording wrapper in front of the real Codex on its PATH.

`codex-mode-restart` and `codex-mode-enable-disable` (two files of the Codex
mode matrix, on the fake CLI) run in the same places: in the codex part for
Windows, and in the macOS and Linux job, each on its own under the same rule
(no retry, nothing skipped).

## standard-user-tests.yml: the cases that need a user who is not an administrator

`.github/workflows/standard-user-tests.yml`, a workflow of its own, started as
screen-tests.yml is (its probe branch is `probe/standard-user-tests`). The
hosted Windows user is an administrator, so four cases of the unit suite skip
themselves. Its one job on windows-2025 makes a standard user for the run, with
a password that is made there and never written out, runs
`tests/unit/main/owner-only-folders-real.test.ts` and
`tests/wp1/codex-realm-isolation.test.ts` as that user, and removes the user.
`tests/integration/standard-user-cases.mjs` then fails the job unless all four
cases ran and passed, and the log names them. A case added to that group needs
its name in that script.

## way-back.yml: from 2.1.2 to a new version and back

`.github/workflows/way-back.yml`, a workflow of its own: `tests/e2e/way-back.spec.ts`
on windows-2025, ubuntu-24.04 and macos-15 with made-up accounts and a stand-in
for the assistant. The new version is a published one (`new`) or the packages of a
finished, green, hand-started release.yml run (`build_run`), whose reading is the
one job that holds `actions: read`. It is no part of a pull request's run: it
starts by hand, once the file is on the default branch, or on a push to
`probe/way-back`. Each system keeps its readings, logs and pictures for 30 days.
