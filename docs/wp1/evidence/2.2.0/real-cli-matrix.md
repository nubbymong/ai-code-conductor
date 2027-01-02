# Real-CLI matrix: the record of 2.2.0

The evidence for WP1.2, WP1.10, WP1.20, WP1.32, WP1.52, WP1.64 and WP1.71 in `tests/wp1/traceability.json`: what was
run with the real Codex and Claude Code. The record of 2.1.1 is `../real-cli-matrix.md`, kept as it was taken.

Taken at 55e120945862467487436ec337965be84418b74f (tree 5555b34eddea03d40884e0dfddf305dc25e7600b).

There are two kinds of run. GitHub's hosted runners have no account at either provider: their keys are made up, and
where a session takes a turn the model is a stand-in on the same machine. Real sign-ins were made in one sitting, by the
repository's owner, on a Windows test machine.

## The runs

| Short name | Workflow and run | Jobs |
|---|---|---|
| CI | `ci.yml`, run 53272085497 | `Codex CLI minimum`, `pinned` and `rc`, and `Claude Code CLI minimum` and `rc`, each on `windows-2025`, `macos-latest` and `ubuntu-latest`; `First start` on `windows-2025`, `macos-15` and `ubuntu-latest` |
| Screen tests | `screen-tests.yml`, run 53272092900 | `Screen tests (codex)` on `windows-2025`; `Codex rows` on `ubuntu-24.04` and `macos-15` |
| New install | `update-mac-linux.yml`, run 53279983775 | `New install of a build` on `macos-15` and `ubuntu-24.04` (`packaged-smoke.md`) |
| The sitting | 2 January 2027 | the signed installer of the dry run 53272077833 on a Windows test machine |

Every run and job was on its first attempt.

The versions: Codex 0.153.4 (the oldest supported), 0.155.1 (pinned) and 0.180.0 (the newest tested);
Claude Code 2.1.278 (the oldest supported) and 2.1.358.

## At a glance

| Item | Status | Taken | Not taken |
|---|---|---|---|
| WP1.2 | unavailable | A signed-in session on Windows; a Codex-only setup and real sessions on all three systems with made-up keys | A signed-in session on macOS and Linux |
| WP1.10 | unavailable | Two folders kept apart on all three systems, made-up keys; no second identity | Two different ChatGPT identities on Windows, macOS and Linux |
| WP1.20 | unavailable | The browser sign-in finished on Windows; opened as far as its web address on all three | A finished browser sign-in on macOS and Linux; a spare identity |
| WP1.32 | unavailable | Each assistant's own installer run by the app on all three systems; a finished sign-in on Windows | A finished sign-in through the app on macOS and Linux; the npm and Homebrew lines run for real |
| WP1.52 | evidenced | The sign-out proof with a real account, on Windows, one Codex version, the sign-in file | Other Codex versions; the password store |
| WP1.64 | unavailable | Real sign-ins, a prompt, a review and sign-outs on Windows | Signed-in use on macOS and Linux; a spare Codex identity; a real OpenAI key |
| WP1.71 | evidenced | The oldest, pinned and newest Codex on all three systems | A signed-in turn |

## WP1.71: the oldest, pinned and newest Codex on every system

Each `Codex CLI` job installs that version from npm into a folder of its own and runs, with no sign-in: the app's own
discovery and version reading; every option of the app's fixed command lines, against the CLI's own help; the settings
of the app's background runs, loaded by the CLI; the model and feature lists; and the flag-drift suite.

| System | 0.153.4 | 0.155.1 | 0.180.0 |
|---|---|---|---|
| windows-2025 | passed (117 cases, 21 skipped) | passed (123 cases, 15 skipped) | passed (137 cases, 1 skipped) |
| macos-latest | passed (112 cases, 26 skipped) | passed (117 cases, 21 skipped) | passed (130 cases, 8 skipped) |
| ubuntu-latest | passed (112 cases, 26 skipped) | passed (117 cases, 21 skipped) | passed (130 cases, 8 skipped) |

The counts are those of the conformance suite (`tests/integration/codex-real-cli-conformance.test.ts`).

Case (l) of this suite, which opens a conversation with `/resume`, failed once with the newest Codex on macOS at an
earlier candidate, with no cause found (`release-qualification.md`, section 3.3). In this run
it passed on all three systems with the newest Codex.

Limits:

- For the newest version the help is captured but not compared, and the model list is not compared with a recorded one:
  records exist for 0.153.4 and 0.155.1 only. Read in this run: on all three systems the help was captured (0.180.0 has no fixture, so nothing was compared); 12 models were listed, all in the app's picker with their own levels; no model list is recorded for 0.180.0; every flag defined is in the help of its subcommand; 253 features listed, none unknown.
- The sign-in file and password-store checks run on 0.153.4 and 0.155.1 only (`docs/wp1/owner-decisions-2027-01-02.md#RC1`).
- No signed-in turn. No job on Windows on Arm or on an Intel Mac.

## WP1.2: a fresh Codex-only setup and a real session on the account's own folder

| What | Where | Result |
|---|---|---|
| The launch prepares the account's own folder and carries nothing of Claude; the usage index reads each account's folder (`launch-handoff.test.ts`, `tokenomics-realm-discovery.test.ts`; fakes) | the unit suite, all three systems (CI) | passed on Windows (x64 and Arm), macOS and Linux |
| A computer with Codex only: the whole first setup, a first session, Claude Code saved as off (a stand-in for Codex) | `First start`, all three | passed on Windows, macOS and Linux, 5 of 5 cases each |
| Codex only with the real 0.153.4 and 0.155.1: Claude Code switched off and no `claude` program to be found, a made-up key, a session in the account's own folder, one prompt answered by a stand-in model | Screen tests, all three | Windows: passed, both versions; macOS: passed, both versions; Linux: passed, both versions |
| The real 0.153.4 and 0.155.1 in a Codex tab, the first screens and one prompt | Screen tests, Windows | passed for both versions: the folder trust screen and the hooks screen came up and no sandbox screen, one prompt was answered, the account's `config.toml` did not change before Codex asked anything and gained only the project's entry, and the runner had no Codex folder of its own before the run |
| A new install of the unpublished packages: real Codex on an added account's own folder, then back on the same conversation | New install, macOS and Linux | macOS: passed (both starts ran 2.2.0; each conversation went on after the second start; no fault); Linux: passed (both starts ran 2.2.0; each conversation went on after the second start; no fault) |
| A signed-in Codex session, with Claude Code switched off | The sitting, Windows, steps 1 to 5 | one Codex session running, with `CODEX_HOME` the account's own folder; Claude Code, installed by then as well, was switched off |

Rows 9, 25 and 33 of the release checks (launch and resume in the exact account; usage read from each account's folder;
resume lists kept apart), with the real Codex, made-up keys and a stand-in model:

| Row | Windows | macOS | Linux |
|---|---|---|---|
| 9 | passed, both versions | passed, both versions | passed, both versions |
| 25 | passed, both versions | passed, both versions | passed, both versions |
| 33 | passed, both versions | passed, both versions | passed, both versions |

How they ran, and what row 25 does and does not show, is in `mode-matrix.md`.

Four more release checks with the real Codex and no account (Screen tests, run 53272092900, both versions; row 48
with 0.155.1 only):

| Check | Windows | macOS | Linux |
|---|---|---|---|
| Row 1: an app never asked about Codex starts nothing of it; Codex switched off refuses its configs and restored tabs with the "off" wording; the last assistant that is on cannot be switched off | passed, both versions | passed, both versions | passed, both versions |
| Row 23, this computer's own Codex sign-in: each start asks for confirmation, Cancel starts nothing, going on starts Codex in that folder | passed, both versions | passed, both versions | passed, both versions |
| Row 21, two Codex accounts live in the footer: a pill for each, with one Codex group and that account's own figures (the stand-in model sends the figures) | passed, both versions: a pill for each account with its own figures | passed, both versions: a pill for each account with its own figures | passed, both versions: a pill for each account with its own figures |
| Row 48, the app's tools listed by the real Codex through its tool search: the nine canvas tools, and the in-app browser tool | passed (0.155.1): the nine canvas tools and the browser tool were found | passed (0.155.1): the nine canvas tools and the browser tool were found | passed (0.155.1): the nine canvas tools and the browser tool were found |

How they ran, and what they do not show:

- The accounts and sign-ins are made up and put in place before the app starts; the setup screens are not part of these
  cases. "This computer's own sign-in" is a made-up one in the run's own home folder. The app is the build output, not an
  installed package.
- Row 1, never asked: the app is watched for 45 seconds from its start, its processes read again and again, about every
  second (the longest gap read was 1.8 seconds, on Windows), with a recording wrapper in front of the real Codex on its
  PATH. Nothing later than that is covered.
- Codex only: processes of Claude Code are read at four moments. The app makes an empty `.claude` folder in the home folder
  at its start, with Claude Code switched off too; nothing was in it.
- Row 23: the starts are presses of the saved config, Restart on a cancelled tab, and a tab restored after a quit. Before
  the answer the Codex programs are read once, with the question up; after Cancel, again and again for five seconds. Where
  the app named a Codex update at the Restart, its install step did not succeed there and the menu's "Restart without
  update" was taken. The way taken: on Windows with both versions the warning named no update and its Restart was pressed (the app had read 0.180.0 as the newest release); on macOS with 0.155.1 it named none either, the app having read no release of Codex, and its Restart was pressed; on macOS with 0.153.4 and on Linux with both versions the app had read 0.180.0, the warning named the update to it, its Restart said "Update failed" (not found), and "Restart without update" was taken.
- Row 21: both accounts are Codex accounts.

Row 23's first half, choosing an added account in a new config, is how rows 9 and 33 make their configs.

The owner did not give a sign-in for macOS and Linux for 2.2.0, so a signed-in Codex session there was not taken:
`docs/wp1/owner-decisions-2027-01-02.md#UA1`. How row 25 is read where a usage event repeats a total: `docs/wp1/owner-decisions-2027-01-02.md#AM3`.

## WP1.10: two Codex accounts in two folders

| What | Where | Result |
|---|---|---|
| Two managed accounts get separate owner-only folders, each signs in and out alone (`codex-realm-isolation.test.ts`, a fake Codex) | the unit suite, all three | passed on Windows (x64 and Arm), macOS and Linux |
| Two folders, a made-up key each, the real CLI and the system's password store: each reads back its own, signing one out leaves the other (`keyring-smoke.md`) | `Codex CLI minimum` and `pinned`, all three | passed on all six (0.153.4 and 0.155.1 on Windows, macOS and Linux) |
| Two tabs on two accounts, each resuming in its own folder (rows 9 and 33 above) | Screen tests, all three | in the table above |
| One account signed in again: the old and the new folder, one signed out, the other still signed in | The sitting, Windows, steps 7 to 13 | passed: the old folder signed out, the new one still signed in, and Codex then answered from it |
| Two different ChatGPT accounts, one signed out, the other still signed in | The sitting, Windows, steps 19 to 21 | not run: no second login was given |

The app takes one ChatGPT sign-in for one account only. Two different ChatGPT identities in two folders were not taken
on Windows, macOS and Linux: `docs/wp1/owner-decisions-2027-01-02.md#UA2`.

## WP1.20: the browser sign-in

| What | Where | Result |
|---|---|---|
| The app's sign-in, status and sign-out operations through injected parts (`codex-auth-adapter.test.ts`) | the unit suite, all three | passed on Windows (x64 and Arm), macOS and Linux |
| Each real sign-in opened by the app as far as its web address, then cancelled, with its programs gone | `First start`, all three | passed on Windows, macOS and Linux, 5 of 5 cases each |
| The browser sign-in finished into a new account's folder, and once more into its replacement | The sitting, Windows, steps 2 and 10 | one Codex account, active, signed in and ready, in a folder the app made; the same account is in a new folder and signed in there; the old folder is kept with its sign-in |

The ChatGPT sign-in used the owner's own account, not a spare one.

What the app does with a sign-in: after Codex reports a ChatGPT sign-in, the app opens that account's sign-in file to
read who it names (the ChatGPT user and account, and the e-mail address). It keeps those on the computer, keeps and
sends no token, and writes nothing from the file to a log. How the item's words "without credential parsing" are read:
`docs/wp1/owner-decisions-2027-01-02.md#CP1`.

The owner did not give a sign-in for macOS and Linux for 2.2.0, and no spare identity was given: a finished browser
sign-in on those two systems, and a spare identity on any system, were not taken (`docs/wp1/owner-decisions-2027-01-02.md#UA3`).

## WP1.32: installers and sign-in recipes, with fakes and with the real CLI

| What | Where | Result |
|---|---|---|
| The install and update recipes (`install-recipes.test.ts`); sign-in, status and sign-out through real processes against a fake CLI (`fake-cli.test.ts`) | the unit suite, all three | passed on Windows (x64 and Arm), macOS and Linux |
| On a computer with neither assistant, the app runs each one's own installer, then opens each sign-in to its web address | `First start`, all three | passed on Windows, macOS and Linux, 5 of 5 cases each. Installed: Codex 0.180.0, Claude Code 2.1.358 |
| The app's own Install for Codex, then a finished sign-in | The sitting, Windows, steps 1 and 2 | Codex 0.180.0, found where Codex's own installer puts it for that user, and on the PATH (installed with the app's Install button, as the owner's steps had it); one Codex account, active, signed in and ready, in a folder the app made |

The owner did not give a sign-in for macOS and Linux for 2.2.0, so a sign-in through the app finished with a real account
there was not taken: `docs/wp1/owner-decisions-2027-01-02.md#UA4`.

The app's npm and Homebrew install lines were run for real by no run of this release; the install that was run for real
is each vendor's own installer. No run completed an update of an assistant through the app: the three tried in the screen
tests, on macOS with 0.153.4 and on Linux with both versions, each said "Update failed" (row 23 above; issue #982).

## WP1.52: signing in again

The automated part is in the unit suite on all three systems (CI: passed on Windows (x64 and Arm), macOS and Linux): `reauth-staging.test.ts`,
`account-lifecycle.test.ts`, `provider-ipc.test.ts`, `codex-realm-folders.test.ts`, `accounts-surface.test.tsx` and
`tokenomics-carried-history-once.test.ts`.

The part only a real account can show: after signing in again, signing the old sign-in out with Codex's own command
must not end the new one. It was run once, at the sitting, on Codex 0.180.0, with the sign-in kept in
its file.

| Step | What | Read |
|---|---|---|
| 7 to 10 | Sign in again, the same account | the same account is in a new folder and signed in there; the old folder is kept with its sign-in |
| 11 | `codex logout` on the old folder only, `codex login status` on both folders before and after | PASS, in one run: before, both folders signed in with ChatGPT; `codex logout` in the old folder ended with code 0; after, the new folder still signed in with ChatGPT, the old one not signed in and its sign-in file gone |
| 13 | A prompt answered from the new folder | a session running in the new folder; one question, one answer, no error; the session strip showed the model and the context used (14k of 258k) |

Runs on other Codex versions and with the password store were not run. That one run is the proof for this release:
`docs/wp1/owner-decisions-2027-01-02.md#RA1`.

## WP1.64: real use and sign-in flows, per provider and system

| What | Where | Result |
|---|---|---|
| The real Codex: sign-in, status and sign-out with made-up keys | `Codex CLI minimum` and `pinned`, all three | passed on all six (0.153.4 and 0.155.1 on Windows, macOS and Linux) |
| The real Claude Code, with no sign-in: version, the app's command lines against its help, a question answered by a stand-in model | `Claude Code CLI minimum` and `rc`, all three | passed on all six jobs (2.1.278 and 2.1.358, each on Windows, macOS and Linux) |
| Real sessions of both assistants from the installed packages, made-up key and stand-in models | New install, macOS and Linux | macOS: passed (both starts ran 2.2.0; each conversation went on after the second start; no fault); Linux: passed (both starts ran 2.2.0; each conversation went on after the second start; no fault) |
| Real Codex and Claude sign-ins, a prompt, a `codex_review` from a Claude session, sign-outs | The sitting, Windows, steps 2, 10, 11, 13, 16 to 18, 22 and 23 | below |

| Step | Read at the sitting |
|---|---|
| Start | the installer's SHA-256 as the dry run gave it and its signature valid; the app 2.2.0, not elevated, no account, Codex and Claude Code not installed |
| Claude Code | 2.1.358: found installed and switched off at the reading of step 1, while the first setup was still open (the readings do not show how it was installed); still switched off at step 5, switched on at the reading of step 16 |
| 16, the Claude sign-in | one Claude account, signed in, in its own folder |
| 18, the review | a new session, put on that account from the session itself, asked for no sign-in and ran in the account's own folder; it had Codex review one file through the app's `codex_review`: the tool answered without an error, on the Codex account's default model, with medium effort asked for, and Claude told the result (no findings) |
| 22 and 23, everything signed out | no account signed in and no sign-in file left in the two Codex folders or in the folder of the Claude account; the Windows account was then deleted with its data |

The Claude sign-in used a throwaway account. Left out of the sitting: steps 19 to 21, a second ChatGPT account, for which no login was given.

Revocation after the run is the sign-out of both assistants at the end of the sitting (steps 22 and 23 above): Claude
Code with its own `/logout` in the session, Codex with the app's own Sign out, which runs `codex logout`. That removes the
stored sign-in with revocation (`logout_with_revoke`, recorded from the source of 0.153.4 and 0.155.1 in
`tests/wp1/fixtures/codex-cli-source.json`). The app records that `claude auth logout` also revokes Claude Code's token
(`src/main/providers/claude/index.ts`); nothing in this repository records the same of `/logout`. Nothing reads on either provider's side that the access is gone. The Claude account's own page: no look at it is recorded.

The owner did not give a sign-in for macOS and Linux for 2.2.0, so signed-in use there was not taken, and no spare Codex
identity or real OpenAI key was given for any system (`docs/wp1/owner-decisions-2027-01-02.md#UA5`).

## Limits of the sitting

- One machine, one Windows account that is not an administrator, one run.
- The readings are the app's own state and log, the account folder each running program was given, the lines of the
  sign-out check, the counts of the conversation, and for the review also what the owner reported. No password, key, token,
  sign-in file or account name was read or written down.
- The app's log of the sitting holds two errors: during the first setup Windows refused two saves of the app's small file
  of setup marks (`app-meta.json`, `EPERM` at the rename, after the app's own retries). The next save of that file went
  through 17 seconds later, and the setup went on. Why Windows refused them is not known.
