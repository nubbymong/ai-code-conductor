# The newest tested Codex raised to 0.157.1, then to 0.170.0 and 0.171.0 (2.1.3-beta.11), then to 0.172.0 (2.1.3-beta.19), then to 0.177.1 (2.1.3-beta.37), then to 0.180.0 (2.1.3-beta.45)

The evidence for moving `CODEX_MAX_TESTED_VERSION` (`src/main/providers/codex/cli-contract.ts`) from 0.156.1 to 0.157.1, then to 0.170.0 ("Then 0.170.0", below), then to 0.171.0 ("Then 0.171.0"), in 2.1.3-beta.19 to 0.172.0 ("Then 0.172.0"), in 2.1.3-beta.37 to 0.177.1 ("Then 0.177.1"), and in 2.1.3-beta.45 to 0.180.0 ("Then 0.180.0", at the end). The minimum (0.153.4) and the pinned version (0.155.1) did not move.

It is a file of its own, not new rows in `ci-matrix.md`: that file is the 2.1.1 record, bound by its sha256 to the WP1.30 evidence record taken at the 2.1.1 head (`tests/wp1/traceability.json`), and a row added there would re-sign that record at a head it was not taken at. The job, its checks and its columns are the ones `ci-matrix.md` describes ("The real-CLI conformance job").

## The runs

Both were `workflow_dispatch` runs of `ci.yml` on `beta` at 32fb8b36ea5d35bf35cf1c3ab97d9f2b24527436 (tree d84ec544fe25a15988d753efe6755b9d321fd132), attempt 1, on 2026-11-19, with `CCC_CODEX_HELP_ASSERT` = 1 and no prove-red input. Commands: `gh workflow run ci.yml --ref beta -f codex_rc_version=0.170.0` and `gh workflow run ci.yml --ref beta -f codex_rc_version=0.157.1`; each job read with `gh api .../actions/jobs/<id>` and its log.

The versions were npm's `latest` for `@openai/codex` that day (0.170.0, read from the registry's dist-tags) and 0.157.1, the Codex on the test VM. The decision line was written before either log was read: a version whose every conformance check is green on Windows, macOS and Linux may become the newest tested version; a red check leaves the range below it.

| Run | OS | Version class | Version | Job | Detection | Flags | Model list | Features | Help | Flag-drift suite | Own home untouched |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CI run 44530382595 (conclusion success) | Windows (win32-x64) | rc | 0.157.1 | 135581803839 | Both cases found, version 0.157.1, too-new under the range at that commit (up to 0.156.1); `codex.cmd` | Every flag defined, each in its subcommand help | 7 ids (gpt-6-astra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-5.5); covered by the registry; no recorded list for 0.157.1 | 149 listed; the 14 the analysis turns off all named; the review, analysis and Insights runs' settings load | 15 captured; no fixture for 0.157.1, none compared | 5 passed | Yes |
| CI run 44530382595 | macOS (darwin-arm64) | rc | 0.157.1 | 135581802958 | Both cases found, version 0.157.1; `codex.js` | Every flag defined | 7 ids; covered; no recorded list | 149 listed; the 14 all named; settings load | 15 captured, none compared | 5 passed | Yes |
| CI run 44530382595 | Linux (linux-x64) | rc | 0.157.1 | 135581803639 | Both cases found, version 0.157.1; `codex.js` | Every flag defined | 7 ids; covered; no recorded list | 149 listed; the 14 all named; settings load | 15 captured, none compared | 5 passed | Yes |
| CI run 44530382595 | Windows / macOS / Linux | minimum / pinned | 0.153.4 / 0.155.1 | 135581803474 / 135581803559; 135581803731 / 135581803373; 135581803499 / 135581803824 | Every step green, as at the 2.1.1 head: found, supported; the model list equal to the recorded list; help asserted against the fixtures | | | | | | |
| CI run 44530368458 (conclusion failure) | Windows (win32-x64) | rc | 0.170.0 | 135581757079 | Both cases found, version 0.170.0, too-new; `codex.cmd` | Every flag defined | Red: 11 ids, 4 not in the registry (gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-terra, gpt-6.1-sol) | 215 listed; the 14 all named; settings load | 15 captured, none compared | Not run (skipped after the red step) | Yes |
| CI run 44530368458 | macOS (darwin-arm64) | rc | 0.170.0 | 135581756896 | Red: the app's runner found version 0.170.0, but the app's own PATH resolution found `bin/codex.js` and its discovery read no version it recognises (state invalid) | Every flag defined | Red: its discovery by PATH failed the same way, so no list was read | 215 listed; the 14 all named; settings load | 15 captured, none compared | Not run | Yes |
| CI run 44530368458 | Linux (linux-x64) | rc | 0.170.0 | 135581756850 | Both cases found, version 0.170.0, too-new; `codex.js` | Every flag defined | Red: the same 4 ids not in the registry | 215 listed; the 14 all named; settings load | 15 captured, none compared | Not run | Yes |
| CI run 44530368458 | Windows / macOS / Linux | minimum / pinned | 0.153.4 / 0.155.1 | 135581756738 / 135581756754; 135581756958 / 135581756999; 135581757073 / 135581756829 | Every step green | | | | | | |

## What it shows

0.157.1 passed every check on all three systems and became the newest tested version. 0.170.0 did not pass in these runs: its two red checks were the model list on every system and the PATH detection on macOS. The section "Then 0.170.0" below gives the cause of each (the PATH detection was the test suite's home guard, not a difference between that Codex and the app) and the run that passed once both were fixed. Versions between 0.157.1 and 0.170.0 were not run.

The model catalogue (`resources/codex-model-catalogue.json`) adds 0.157.1 to the versions it was read from. Read from `codex-rs/models-manager/models.json` at the rust-v0.157.1 tag, 0.157.1 lists the same seven models as 0.156.1, with the same labels, effort levels and order, and the real CLI listed the same seven ids above.

What CI cannot show: a Codex account's usage reading on 0.157.1 needs a signed-in account, which CI does not have. The app-server usage schema of 0.157.1 is the one already checked (`tests/fixtures/codex/app-server/0.157.1/usage-schema.json`), and the owner's test of the release checks the reading itself.

## Then 0.170.0 (2.1.3-beta.11)

The same beta raised `CODEX_MAX_TESTED_VERSION` again, from 0.157.1 to 0.170.0, once both red checks above were understood and fixed. The minimum and the pinned version did not move.

### The cause of each red check

- The model list: 0.170.0 lists eleven models, four of them new (gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-terra, gpt-6.1-sol), and the registry had none of the four. They were added from `codex-rs/models-manager/models.json` at the rust-v0.170.0 tag, with its labels, levels and order.
- The PATH detection on macOS was not a difference between that Codex and the app. It was measured in a diagnostic dispatch, CI run 44543504445 (a scratch commit, a6ac8b6c, on top of 1443d381, that logged the app's version run under each PATH; it was dropped after the run): the first `node` on the login shell's PATH on the macOS runner is Homebrew's Node 24.22.3 (`/opt/homebrew/Cellar/node@24/24.22.3_1/bin/node`), which has `process.execve`, while the first on the job's own PATH is Node 20.20.2, which does not. 0.170.0's `bin/codex.js`, unlike 0.157.1's, replaces itself with the native program through `process.execve` when Node offers it, outside Windows. The app's discovery by PATH runs `codex.js` under the login shell's PATH, so its Node called `process.execve`, and the test suite's home guard, which every node child of a test loads, refused it: exit 1, `TEST_ISOLATION_VIOLATION: process.execve refused` on stderr, no version. Under Node 20 the same run printed `codex-cli 0.170.0` and exited 0. On Linux the first `node` on both PATHs is Node 20.20.2, so nothing was refused. The guard now checks a probe's `process.execve` as a spawn of the same program and hands it to Node (`tests/helpers/home-guard-core.mjs`); the app's own code did not change for it.

### The run

A `workflow_dispatch` run of `ci.yml` on the scratch branch `scratch/codex-0170-conformance` at 6aba7bf23e87a4726cbd3236887f535795144f4b (tree a5fa4745529eb9f86dd52531c22dc58525c1846d: 1443d381 with the guard fix, the four models and the fix for how Sentinel and the release gate join the model list's versions), attempt 1, on 2026-11-19, with `CCC_CODEX_HELP_ASSERT` = 1 and no prove-red input. Command: `gh workflow run ci.yml --ref scratch/codex-0170-conformance -f codex_rc_version=0.170.0`; each job read with `gh api .../actions/jobs/<id>/logs`. The decision line was the one above.

| Run | OS | Version class | Version | Job | Detection | Flags | Model list | Features | Help | Flag-drift suite | Own home untouched |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CI run 44547276658 (conclusion success) | Windows (win32-x64) | rc | 0.170.0 | 135641119648 | Both cases found, version 0.170.0, too-new under the range at that commit (up to 0.157.1); `codex.cmd` | Every flag defined, each in its subcommand help | 11 ids (gpt-6.2-sol, gpt-6.2-astra, gpt-6.1-terra, gpt-6.1-sol, gpt-6-astra, gpt-6-sol, gpt-6-luna, gpt-5.6-sol, gpt-5.6-terra, gpt-5.6-luna, gpt-5.5); covered by the registry; no recorded list for 0.170.0 | 215 listed; the 14 the analysis turns off all named; the review, analysis and Insights runs' settings load | 15 captured; no fixture for 0.170.0, none compared | 5 passed | Yes |
| CI run 44547276658 | macOS (darwin-arm64) | rc | 0.170.0 | 135641119180 | Both cases found, version 0.170.0; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 215 listed; the 14 all named; settings load | 15 captured; no fixture for 0.170.0, none compared | 5 passed | Yes |
| CI run 44547276658 | Linux (linux-x64) | rc | 0.170.0 | 135641119844 | Both cases found, version 0.170.0; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 215 listed; the 14 all named; settings load | 15 captured; no fixture for 0.170.0, none compared | 5 passed | Yes |
| CI run 44547276658 | Windows / macOS / Linux | minimum / pinned | 0.153.4 / 0.155.1 | 135641119520 / 135641119724; 135641119637 / 135641119593; 135641120215 / 135641119638 | Every step green | | | | | | |

### What it shows

0.170.0 passed every check on all three systems and became the newest tested version (until 0.171.0, below). On macOS the PATH case now runs `codex.js` under the login shell's Node 24, the route a user with Homebrew's Node takes, and read the version. Versions between 0.157.1 and 0.170.0 were not run.

What CI cannot show: a Codex account's usage reading on 0.170.0 needs a signed-in account. 0.170.0 was not run with `generate-json-schema`; the schema bundle Codex commits at each tag (`codex-rs/app-server-protocol/schema/json/codex_app_server_protocol.schemas.json`) was compared between rust-v0.157.1 and rust-v0.170.0 for every definition the read's five messages use: identical, except an optional `requiredHumanApproval` initialize capability (it needs `experimentalApi`, and the read sends no capabilities) and three more `PlanType` values (`promax`, `sci`, `sci_plus`), which the same beta names (Pro (Max), Academic Researchers and Academic Researchers Plus); a plan the app does not know is still kept as no plan, with the limits still read. The owner's test of the release checks the reading itself.

## Then 0.171.0

The same beta raised `CODEX_MAX_TESTED_VERSION` once more, from 0.170.0 to 0.171.0, npm's `latest` for `@openai/codex` on 2026-11-20. Nothing in the app changed for it: the run below is on the code that made 0.170.0 tested. The minimum and the pinned version did not move.

### The run

A `workflow_dispatch` run of `ci.yml` on the scratch branch `scratch/b11-c4-codex0171` at 6d58e04f12d4a5f2281b1a3650a0e7052ce067b3 (tree dd89880a92f908fe3baa70954c68e9c415343812: the head of the 0.170.0 change above), on 2026-11-20, with `codex_rc_version` 0.171.0. In attempt 1 the macOS rc leg failed at `npm ci` with a network reset (ECONNRESET, job 136128760132) before Codex was installed, so none of its checks ran; attempt 2 ran that leg again, and it was green. The jobs below are attempt 2's. The decision line was the one above.

| Run | OS | Version class | Version | Job | Detection | Flags | Model list | Features | Help | Flag-drift suite | Own home untouched |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CI run 44688602365 (conclusion success, attempt 2) | Windows (win32-x64) | rc | 0.171.0 | 136129998130 | Both cases found, version 0.171.0, too-new under the range at that commit (up to 0.170.0); `codex.cmd` by PATH | Every flag defined, each in its subcommand help | 11 ids, the same as 0.170.0's in the same order; covered by the registry; no recorded list for 0.171.0 | 223 listed; the 14 the analysis turns off all named; the review, analysis and Insights runs' settings load | 15 captured; 0 differ from the fixture | 5 passed | Yes |
| CI run 44688602365 | macOS (darwin-arm64) | rc | 0.171.0 | 136129940694 | Both cases found, version 0.171.0; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 223 listed; the 14 all named; settings load | 15 captured; 0 differ | 5 passed | Yes |
| CI run 44688602365 | Linux (linux-x64) | rc | 0.171.0 | 136129941766 | Both cases found, version 0.171.0; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 223 listed; the 14 all named; settings load | 15 captured; 0 differ | 5 passed | Yes |
| CI run 44688602365 | Windows / macOS / Linux | minimum / pinned | 0.153.4 / 0.155.1 | 136129942239 / 136129941029; 136129981075 / 136129993862; 136129941915 / 136129984979 | Every step green | | | | | | |

### What it shows

0.171.0 passed every check on all three systems and became the newest tested version (until 0.172.0, below). Versions between 0.170.0 and 0.171.0 were not run.

What CI cannot show: a Codex account's usage reading on 0.171.0 needs a signed-in account. 0.171.0's app-server schema was neither generated nor compared with 0.170.0's. The owner's test of the release checks the reading itself.

## Then 0.172.0 (2.1.3-beta.19, section 4)

2.1.3-beta.19 raised `CODEX_MAX_TESTED_VERSION` from 0.171.0 to 0.172.0, on the code of its section 4, which reads the footer Codex 0.170.0 and 0.172.0 wrap onto two rows. The minimum and the pinned version did not move.

### The run

A `workflow_dispatch` run of `ci.yml` on the branch `fix/codex-two-row-footer` at cefc6d155bf8f154dba6be7341dc23e3672c039f (the section's frozen head), on 2026-11-26, with `codex_rc_version` 0.172.0 and `claude_rc_version` 2.1.332, attempt 1, no failed leg. Command: `gh workflow run ci.yml --ref fix/codex-two-row-footer -f codex_rc_version=0.172.0 -f claude_rc_version=2.1.332`. The decision line was the one above.

| Run | OS | Version class | Version | Job | Detection | Flags | Model list | Features | Help | Flag-drift suite | Own home untouched |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CI run 45756034358 (conclusion success) | Windows (win32-x64) | rc | 0.172.0 | 139694754254 | Both cases found, version 0.172.0, too-new under the range at that commit (up to 0.171.0); `codex.cmd` by PATH | Every flag defined, each in its subcommand help | 11 ids, the same as 0.171.0's in the same order; covered by the registry; no recorded list for 0.172.0 | 225 listed; the 14 the analysis turns off all named; the review, analysis and Insights runs' settings load | 15 captured; 0 differ | 5 passed | Yes |
| CI run 45756034358 | macOS (darwin-arm64) | rc | 0.172.0 | 139694754092 | Both cases found, version 0.172.0; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 225 listed; the 14 all named; settings load | 15 captured; 0 differ | 5 passed | Yes |
| CI run 45756034358 | Linux (linux-x64) | rc | 0.172.0 | 139694754081 | Both cases found, version 0.172.0; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 225 listed; the 14 all named; settings load | 15 captured; 0 differ | 5 passed | Yes |
| CI run 45756034358 | Windows / macOS / Linux | minimum / pinned | 0.153.4 / 0.155.1 | 139694753979 / 139694754109; 139694754545 / 139694754102; 139694754219 / 139694754043 | Every step green; on the pinned Windows leg (job 139694754109) the flag-drift step passed with its suite skipped (6 skipped); the same leg ran it (5 passed) in the two earlier runs on this branch. The suite's `where codex` look-up there most likely ran past its 3 s limit (the file's import took 6.13 s, against 2.86 s and 2.92 s on the two Windows legs that ran it, and codex was on PATH two steps before); from the 2.1.3-beta.19 fix round the suite finds codex without a timed look-up, and a conformance leg with none on PATH fails instead of skipping | | | | | | |

The same run's Claude Code legs, 2.1.278 (minimum) and 2.1.332 (rc), on Windows, macOS and Linux, passed 4 of 4 each.

### What it shows

0.172.0 passed every check on all three systems and was the newest tested version (until 0.177.1, below). Versions between 0.171.0 and 0.172.0 were not run. The pinned Windows leg's skipped flag-drift suite is not a 0.172.0 check: the Windows rc leg ran the same suite on 0.172.0, 5 passed.

What CI cannot show: a Codex account's usage reading on 0.172.0 needs a signed-in account. 0.172.0's app-server schema was neither generated nor compared with 0.171.0's. The owner's test of the release checks the reading itself.

## Then 0.177.1 (2.1.3-beta.37)

2.1.3-beta.37 raised `CODEX_MAX_TESTED_VERSION` from 0.172.0 to 0.177.1, on the code of its Codex 0.177.1 lane: the screen reader takes off the rules Codex 0.174.0 and later draw beside the composer, reads the cell Codex never writes after an emoji, and the prompt door sends its Enter past Codex's paste-burst window and says delivered only once the composer reads empty. The minimum and the pinned version did not move.

### The run

A `workflow_dispatch` run of `ci.yml` on the branch `fix/b37-codex-0-177-screen` at c7a98160bea83f0530c8d8be9d8b455b513440cc, on 2026-12-13, with `codex_rc_version` 0.177.1, `helper` and `windows_tests`, attempt 1, conclusion success, all 26 jobs that ran green. Command: `gh workflow run ci.yml --ref fix/b37-codex-0-177-screen -f helper=true -f windows_tests=true -f codex_rc_version=0.177.1`.

| Run | OS | Version class | Version | Job | Detection | Flags | Model list | Features | Help | Flag-drift suite | Own home untouched |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CI run 49077551487 (conclusion success) | Windows (win32-x64) | rc | 0.177.1 | 150964936234 | Found, version 0.177.1, too-new under the range at that commit (up to 0.172.0); `codex.cmd` by PATH | Every flag defined, each in its subcommand help | 11 ids, the same as 0.172.0's in the same order; each offered with its own levels; covered by the registry; no recorded list for 0.177.1 | 247 listed; the 14 the analysis turns off all named | 15 captured; 0 differ | 5 passed | Yes |
| CI run 49077551487 | macOS (darwin-arm64) | rc | 0.177.1 | 150964936482 | Found, version 0.177.1; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 247 listed; the 14 all named | 15 captured; 0 differ | 5 passed | Yes |
| CI run 49077551487 | Linux (linux-x64) | rc | 0.177.1 | 150964936528 | Found, version 0.177.1; `codex.js` by PATH | Every flag defined | The same 11 ids; covered; no recorded list | 247 listed; the 14 all named | 15 captured; 0 differ | 5 passed | Yes |
| CI run 49077551487 | Windows / macOS / Linux | minimum / pinned | 0.153.4 / 0.155.1 | 150964936453 / 150964936490; 150964936546 / 150964936502; 150964936517 / 150964936524 | Every step green | | | | | | |

The same run's fact F6 checks (a written message in Codex's composer) passed on all nine legs: the prompt door's four cases each delivered with their turn, and the readings it records matched Codex's source (the lane's CONTEXT.d fragment, 2026-12-13, has them). The Claude Code legs did not run (no `claude_rc_version`).

### What it shows

0.177.1 passed every check on all three systems and was the newest tested version until 0.180.0 (below). Versions between 0.172.0 and 0.177.1 were not run. Codex 0.175.0 deprecated `-c`; every `-c` key the checks pass on 0.177.1 was accepted (the lane's fragment lists them).

What CI cannot show: a Codex account's usage reading on 0.177.1 needs a signed-in account. 0.177.1's app-server schema was neither generated nor compared with 0.172.0's. The owner's test of the release checks the reading itself.

## Then 0.180.0 (2.1.3-beta.45)

2.1.3-beta.45 raises `CODEX_MAX_TESTED_VERSION` from 0.177.1 to 0.180.0, on the runs made for 2.1.3-beta.44. The minimum and the pinned version did not move. In the same release the app's two reads of a closed account (its allowance and its model list) run on a Codex newer than the tested version too (ADR-022, amendment of 2026-12-26).

### The run

A `workflow_dispatch` run of `ci.yml` on the branch `loop/beta/beta44-aggregate` at 5a1f0c6cd89f2364fa98e5700cff7de9ef640b42, on 2026-12-26, with `codex_rc_version` 0.180.0, attempt 1, conclusion success.

| Run | OS | Version class | Version | Job | Detection | Flags | Model list | Features | Help | Flag-drift suite | Own home untouched |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CI run 51901741958 (conclusion success) | Windows (win32-x64) | rc | 0.180.0 | 160466570796 | Found, version 0.180.0, too-new under the range at that commit (up to 0.177.1); `codex.cmd` by PATH | Every flag defined, each in its subcommand help | 12 ids, the same as 0.177.4's; each offered with its own levels; covered by the registry; no recorded list for 0.180.0 | 253 listed; the 14 the analysis turns off all named | 15 captured; 0 differ | 5 passed | Yes |
| CI run 51901741958 | macOS (darwin-arm64) | rc | 0.180.0 | 160466570996 | Found, version 0.180.0; `codex.js` by PATH | Every flag defined | The same 12 ids; covered; no recorded list | 253 listed; the 14 all named | 15 captured; 0 differ | 5 passed | Yes |
| CI run 51901741958 | Linux (linux-x64) | rc | 0.180.0 | 160466570882 | Found, version 0.180.0; `codex.js` by PATH | Every flag defined | The same 12 ids; covered; no recorded list | 253 listed; the 14 all named | 15 captured; 0 differ | 5 passed | Yes |
| CI run 51901741958 | Windows / macOS / Linux | minimum / pinned | 0.153.4 / 0.155.1 | 160466570846 / 160466570868; 160466570914 / 160466570719; 160466570737 / 160466570732 | Every step green | | | | | | |

The same run's conformance suite drove the real 0.180.0 against the app's prompt door, its screen readings and its turn states: 136 passed, 1 skipped on Windows; 129 passed, 8 skipped on macOS and on Linux.

### The usage read's schema, 0.177.1 and 0.180.0

`codex app-server generate-json-schema` was run for both versions in CI run 51933306634 (ubuntu-latest, an empty `CODEX_HOME`; the app-server was never started). The five messages the read sends or reads (`initialize` and its answer, `initialized`, `account/rateLimits/read` and its answer), with every definition they reference, are the same on both apart from description texts. The excerpt for 0.180.0 is `tests/fixtures/codex/app-server/0.180.0/usage-schema.json`. Against the recorded 0.157.1 excerpt, 0.180.0 adds the plans `promax`, `hc_consumption`, `law`, `finserv`, `sci` and `sci_plus` (the app named `promax`, `sci` and `sci_plus` already; `hc_consumption`, `law` and `finserv` are named now, as 0.180.0's own display names give them, `protocol/src/auth.rs`), a unit for a spend limit (`SpendControlUnit`), and fields the read ignores. The read takes the same three window fields as before: `usedPercent`, `windowDurationMins` and `resetsAt`.

### What it shows

0.180.0 passed every check on all three systems and is the newest tested version. Versions between 0.177.1 and 0.180.0 were not run (0.177.4 was run for its model list only, on Windows).

What CI cannot show: a Codex account's usage reading on 0.180.0 needs a signed-in account, which CI does not have. The schema says what the answer may hold, not what a real account's answer holds; a window with no length in it gives no figure, and the card then keeps the last one with its age. The test of the release checks the reading itself.
