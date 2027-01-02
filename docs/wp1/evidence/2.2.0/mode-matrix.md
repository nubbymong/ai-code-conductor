# Mode matrix: the record of 2.2.0

The evidence for WP1.1 (a fresh Claude-only setup reaches a usable app without Codex installed) and WP1.60 (the full
mode matrix: fresh install, upgrade, restart, enable and disable, and a minimum launch smoke) in
`tests/wp1/traceability.json`. It also holds WP1.2's two cells and its rows 9, 25 and 33; the rest of WP1.2 is in `real-cli-matrix.md`. The
record of 2.1.1 is `../mode-matrix.md`, kept as it was taken.

Taken at 55e120945862467487436ec337965be84418b74f, on GitHub's hosted runners.

## The mode matrix

`tests/wp1/mode-matrix.test.ts` runs in the unit suite on every system. It checks every cell but the minimum real launch
against the accounts service's own rules, and fails when a cell's spec is missing or the table below differs from its
list.

| Cell | Items | E2e spec | Where it ran | What it drives | Result |
|---|---|---|---|---|---|
| Fresh install, Claude Code only, no Codex installed | WP1.1 | `tests/e2e/first-start.spec.ts` | first start: Windows, macOS, Linux | The whole first setup with a stand-in for Claude Code and no Codex: the first session starts; Codex is saved as off and is never asked about, at that start or the next | passed on all three |
| Fresh install, Codex only | WP1.2 | `tests/e2e/first-start.spec.ts`, `tests/e2e/codex-session-creation.spec.ts` | first start: Windows, macOS, Linux; session creation: Windows | The whole first setup with a stand-in for Codex and no Claude Code: the sign-in, then a first session on that account, Claude Code saved as off. In the built app, a saved Codex config is created bound to an account | passed: first start on all three; session creation on Windows (2 of 2) |
| Fresh install, both | WP1.3 | `tests/e2e/first-start.spec.ts` | first start: Windows, macOS, Linux | Every page of the first setup with a stand-in for each assistant; and, on a computer with nothing, each assistant's own installer and each real sign-in as far as its web address | passed on all three |
| Upgrade | WP1.60 | `tests/e2e/update-flow.spec.ts` | the suite jobs: Windows (x64 and Arm), macOS, Linux | Data folders as 2.1.2 and earlier betas left them, opened by the built app: what is new, what is left to set up, the sessions back; a saved Codex config nobody was ever asked about brings no question | passed on Windows (x64 and Arm), macOS and Linux |
| Restart: a tab, an app relaunch | WP1.60 | `tests/e2e/codex-mode-restart.spec.ts` | screen tests: Windows, macOS, Linux | A Codex tab's Restart starts a new Codex process on the same account with the same options; after a crash the relaunch offers the tab back and it starts on its account | passed on all three (2 of 2 each) |
| Enable and disable round trips | WP1.60 | `tests/e2e/codex-mode-enable-disable.spec.ts` | screen tests: Windows, macOS, Linux | Codex cannot be turned off while a tab runs, and the switch says why; off, the config says why and a restart reads Not started; on again, it starts; off at the next start, the restored tab waits until Codex is on | passed on all three (4 of 4 each) |
| Minimum real launch | WP1.60, WP1.2 | `tests/e2e/codex-real-launch.spec.ts` | screen tests: Windows | The real Codex 0.153.4 and 0.155.1 in a Codex tab, a made-up key and a stand-in model: the first screens answered, one prompt answered | passed, 0.153.4 and 0.155.1 |

## The runs

| Where | Workflow and run | Jobs | What was run |
|---|---|---|---|
| first start | `ci.yml`, run 53272085497 with `first_start=walk` | `First start (windows-2025)`, `First start (macos-15)`, `First start (ubuntu-latest)` | The app packaged without signing and unpacked, on a computer folder it was never used on; no retry |
| the suite jobs | the same run | the `Test` jobs and `Build and native tests` | The built app; no retry |
| screen tests | `screen-tests.yml`, run 53272092900 | `Screen tests (codex)` on `windows-2025`, `Codex rows (macos-15)`, `Codex rows (ubuntu-24.04)` | The build output with its session helper beside it; each file on its own, no retry; a skipped or retried test fails the job |

Every run and job was on its first attempt.

## The minimum real launch

- On Windows the app gives Codex its sandbox at every launch, so Codex's sandbox screen does not come up. The first
  screens checked with the real CLI are the folder trust screen and the hooks screen only. The hooks screen is answered
  without trusting the hooks.
- The check holds that the running Codex was given the sandbox that needs no administrator, and that the account's
  `config.toml` gains nothing but the project's own entry.
- 0.153.4 was started as the npm package's `codex.cmd` and 0.155.1 as the `codex.exe` that package ships: one route
  for each version.
- The check holds that the runner's own Codex folder is the same after the run as before it.

What the run read: passed for both versions: the folder trust screen and the hooks screen came up and no sandbox screen, one prompt was answered, the account's `config.toml` did not change before Codex asked anything and gained only the project's entry, and the runner had no Codex folder of its own before the run.

That file runs on Windows only. On macOS and Linux the minimum real launch is the Codex-only case of
`tests/e2e/codex-setup-rows.spec.ts`: the real 0.153.4 and 0.155.1, a config made in the app, a session in the account's
own folder and one prompt answered by the stand-in model. What it read: macOS: passed, both versions; Linux: passed, both versions.

## Rows 9, 25 and 33 with the real Codex

Three of the release checks on WP1.2 need a real Codex and no account. `tests/e2e/codex-rows.spec.ts` runs them with a
made-up key for each account and a stand-in model on the same machine.

| Row | What it checks |
|---|---|
| 9 | Two tabs on two accounts in one project folder; after a quit and a relaunch each resumes its own conversation with its own account folder as `CODEX_HOME`, and its next prompt lands there |
| 25 | The usage index lists the two accounts' sessions and one made by `codex exec` outside any account, each under its own source, and prices each turn once |
| 33 | Each tab's list of conversations to resume holds its own and nothing of the other's |

| Row | windows-2025 | macos-15 | ubuntu-24.04 |
|---|---|---|---|
| 9 | passed, both versions | passed, both versions | passed, both versions |
| 25 | passed, both versions | passed, both versions | passed, both versions |
| 33 | passed, both versions | passed, both versions | passed, both versions |

Run 53272092900: `Screen tests (codex)` on `windows-2025`, `Codex rows` on `macos-15` and `ubuntu-24.04`. Each
system ran both versions.

- On Windows each version was started by one route: 0.153.4 as `codex.cmd`, 0.155.1 as `codex.exe`. The other route of
  each version did not run.
- The app is the build output, not an installed package.
- Row 25 reads sessions the run made itself, in the Tokenomics page's session list and in each session's detail. The
  page's totals (its headline cost, its cost by day and its cost by config) are not read by this run; unit tests hold
  them (`tests/unit/native/tokenomics-worker-ingest.native.test.ts`, `tests/unit/native/tk-db-summary.native.test.ts`).
- The cost is checked at the price list the app held during the run, whose rates the run prints:
  5 input, 0.5 cached and 30 output per million tokens of `gpt-5.5`, from the list the run saved, on all three systems. The check does not show that the list itself is right; how the app reads and keeps the list is held
  by `tests/unit/tokenomics/tk-pricing-live-codex.test.ts`.
- No usage event of these conversations repeated the total before it, so how a repeated total is priced is not exercised here. How a repeated total is priced: `docs/wp1/owner-decisions-2027-01-02.md#AM3`.

## Limits

- The app in the screen tests and the suite jobs is the build output, not an installed package. The first start job
  packages it without signing and does not run an installer.
- The restart of a tab, and enable and disable, are driven in the app on all three systems with a stand-in for Codex.
  With the real CLI, a restart, a switch-off and a relaunch are read in rows 1, 9 and 23 (`real-cli-matrix.md`).
- The first screens of the real Codex (folder trust, hooks) are checked by `codex-real-launch` on Windows only.
- The upgrade cell is the update screens on seeded data folders, not an upgrade of an installed app.
- The stand-ins stand for the assistants' screens and their sign-in. No cell signs in to a provider.
