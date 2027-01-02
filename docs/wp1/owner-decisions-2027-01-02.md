# Owner decisions, 2027-01-02: WP1 evidence that is unavailable for 2.2.0, and the wordings that apply to it

**Status: confirmed by the owner.** The points were put to the owner in chat, in plain words, and answered there:

| Answered | What was put to the owner | Sections |
| --- | --- | --- |
| 2027-01-01 | Which accounts the sign-in check uses; that real sign-ins on a Mac and on Linux, and two ChatGPT accounts side by side, are written down openly as not tested; that a made-up key on a GitHub machine is enough for the password-store check | UA1 to UA4, UA5 but for the OpenAI key and the revocation, TI1 |
| 2027-01-02 | What happens with Codex after an update; what the app reads of a Codex sign-in; what the sign-in check proves; how Tokenomics counts a repeated turn; who chooses where Codex keeps a sign-in; the Codex versions tested | UP1, CP1, AM3, RC1, and RA1 and KR1 but for the password store |
| 2027-01-02 | How the end of an install is told; that the release rule stays as it was; the list of the smaller checks that were not taken; that no real OpenAI key was used; that signing out was all that was done to end the access; that the sign-in-again proof was not made with the password store | AM1, AM2, KL1, KL2, KL3, UA5 for the OpenAI key and the revocation, RA1 and KR1 for the password store |

The answers are told here and not quoted. The sections are the coordinating agent's text: the code and the runs they name
are the agent's reading, not the owner's words.

This file is the 2.2.0 counterpart of `owner-decisions-2026-10-13.md`, which was for 2.1.1 only, and replaces U1, and in U2
the sentence that the app never reads Codex's sign-in files, of `owner-decisions-2026-09-26.md`. ADR-026 is the rule the UA sections use. Every run named here was made at
55e120945862467487436ec337965be84418b74f, called the tested commit below, and lines of code are read there. "The sitting"
is the owner's sign-in check of 2 January 2027 on a Windows test machine. The record is in `evidence/2.2.0/`.

# Items that read unavailable

## UA1. WP1.2: a signed-in Codex session on macOS and Linux is unavailable

| What | Decision |
| --- | --- |
| Unavailable | On macOS and on Linux: a Codex-only session on an account that is really signed in to ChatGPT. |
| Why | The owner did not give a sign-in for macOS and Linux for 2.2.0. |
| The account used on Windows | The sitting used the owner's own ChatGPT account, and that counts for WP1.2 in place of a disposable one. |
| Still taken, Windows | The sitting: a fresh setup from the signed package, a first session on the account's own folder with Claude Code installed but switched off, and later one answered prompt. |
| Still taken, GitHub | `First start`: a computer with Codex only, set up and started, with a stand-in for Codex, on all three systems. `New install of a build on macos-15` and `on ubuntu-24.04`: the unpublished packages installed, real Codex on an added account's own folder with a made-up key, then a restart back into the same conversation. |
| Still taken, GitHub, with no Claude Code | `Screen tests (codex)` and `Codex rows`: a Codex-only setup with the real Codex 0.153.4 and 0.155.1 on Windows, macOS and Linux, Claude Code switched off and not to be found, a made-up key (`screen-tests.yml`, run 53272092900). |
| Rows 9, 25 and 33 | Release checks of `evidence/release-qualification.md` section 4. Taken on all three systems with made-up keys in the same run. They need no identity, so this section does not cover them. Row 25 is read with AM3. |

## UA2. WP1.10: two different ChatGPT identities are unavailable

| What | Decision |
| --- | --- |
| Unavailable | Two different ChatGPT identities, each signed in to its own folder, with status and sign-out apart, on Windows, macOS and Linux. |
| Why | No second ChatGPT login was given. The app no longer takes the same ChatGPT login for two accounts (`src/shared/providers/registry.ts:651`), so the run of 2.1.1, one login in two accounts, cannot be repeated. |
| Beside ADR-026 | Its table names the second identity on macOS and Linux for this item. This section adds Windows, for 2.2.0 only. |
| Still taken, the sitting | The old and the new folder of one account: signing the old one out leaves the new one signed in, and Codex then answers from it. |
| Still taken, GitHub | `Codex CLI minimum` and `Codex CLI pinned` on Windows, macOS and Linux: the real Codex, two folders, a made-up key each. Each reads back its own, and signing one out leaves the other (`tests/live/codex-sign-in-file.live.mjs`). The rule itself: `tests/wp1/codex-realm-isolation.test.ts`. |

## UA3. WP1.20: the browser sign-in on macOS and Linux, and a spare identity, are unavailable

| What | Decision |
| --- | --- |
| Unavailable | A finished browser sign-in to ChatGPT on macOS and on Linux; and, on every system, a spare ChatGPT identity for it. |
| Why | A browser sign-in needs a person and a real account. The owner did not give a sign-in for macOS and Linux for 2.2.0, and the sitting used the owner's own account, not a spare one. |
| Still taken, Windows | The sitting: the browser sign-in twice, once into a new account's folder and once more into its replacement. |
| Still taken, GitHub | `First start` on all three systems: each real sign-in is opened as far as its web address, then cancelled, and its programs are gone. |
| Also | The item's words "without credential parsing" are read with CP1. |

## UA4. WP1.32: the finished sign-in through the app on macOS and Linux is unavailable

| What | Decision |
| --- | --- |
| Unavailable | On macOS and on Linux: a sign-in through the app that is finished with a real account. |
| Why | The owner did not give a sign-in for macOS and Linux for 2.2.0. |
| Beside ADR-026 | Its table names the real installer for this item. That part is taken now; the part named here is the finished sign-in, for 2.2.0 only. |
| No longer unavailable | The real install through the app. For 2.1.1 it was not taken on macOS and Linux. Now `First start` has the app run each assistant's own installer on a bare computer on all three systems (`tests/e2e/first-start.spec.ts:147`). |
| Still taken, Windows | The sitting: the app's own Install for Codex, then a real sign-in. |
| Not covered here | The app's npm and Homebrew install lines and its update lines: known limits in section 3.8 of the record. |

## UA5. WP1.64: signed-in use on macOS and Linux, a spare Codex identity and an OpenAI key are unavailable

| What | Decision |
| --- | --- |
| Unavailable | On macOS and Linux: every flow on a really signed-in account (Claude and Codex sign-in, a prompt, `codex_review`, sign-out). On every system: a spare ChatGPT identity, and sign-in, status and sign-out with a real OpenAI key. |
| Why | The owner did not give a sign-in for macOS and Linux for 2.2.0. No spare ChatGPT identity and no OpenAI key were given. |
| Still taken, Windows | The sitting: the owner's own ChatGPT account and a throwaway Claude account signed in; one prompt answered by Codex; one `codex_review` from a Claude session; both signed out at the end. |
| Revocation after the run | The item asks for it. Both assistants were signed out at the end of the sitting, and nothing more was done. Nothing reads on either provider's side that access is gone, and it is not recorded that Claude Code's `/logout` revokes its token. |
| Still taken, GitHub | With made-up keys: sign-in, status and sign-out by the real Codex on all three systems (`Codex CLI minimum`, `Codex CLI pinned`), and real sessions of both assistants on macOS and Linux (`New install of a build`). |

# Wordings

## UP1. After an update, nobody is asked about Codex (WP1.5, WP1.43)

This replaces U1 of 26 September, by which each user answered "Do you use Codex?" after every update.

> After an update nobody is asked about Codex. Where a saved session or an active account uses it and nobody has answered
> for it since 2.1.1, it is on. Where it was switched off since 2.1.1, it stays off. The Codex sign-in in the user's home
> folder is never taken in; a Codex account is always added in the app.

- In the code: `src/renderer/setup/UpdateFlow.tsx:55-64`. An unused Codex is left alone.
- Tests: `tests/unit/renderer/update-flow.test.tsx:409, 436, 444`; `tests/e2e/update-flow.spec.ts:297`;
  `tests/e2e/first-start.spec.ts:409` for a new install; `tests/unit/main/provider-startup-no-adoption.test.ts` for the
  home folder. They take the place of U1's `codex-reconfirm-gate`, `codex-reconfirm-page` and `codex-reconfirm-upgrade`,
  which no longer exist.
- One limit: 2.1.0 saved "off" without the mark that says it was answered. That "off" is dropped
  (`src/renderer/stores/settingsStore.ts:656-660`), so a user who switched Codex off in 2.1.0 and still has a saved Codex
  session or an active account finds it on after the update.

## CP1. What "without credential parsing" means (WP1.20)

U2 of 26 September said that the app never reads Codex's sign-in files. That no longer holds: the app reads who a ChatGPT
sign-in names (ADR-043, decision 5). WP1.20 reads:

> Codex browser login succeeds in the selected realm. The app takes no token from the sign-in: it opens the sign-in file
> only after Codex reports a ChatGPT sign-in, and only to read who it names.

What it reads is the ChatGPT user, the ChatGPT account and the e-mail address. It keeps those on the computer, keeps and
sends no token, and logs nothing from the file (`src/main/providers/codex/realm-folders.ts:484-506`). The app's help says
so (`src/shared/app-knowledge.ts:207`).

## RA1. What proves WP1.52 for 2.2.0

SP1 of 13 October was for 2.1.1 only. For 2.2.0:

> The proof is one run at the owner's sitting, on the Codex version the app's own Install put there, 0.180.0, with the
> sign-in file: Sign in again, the old folder signed out with Codex's own command, the new one still signed in, and then
> a prompt answered from it. Runs on other versions and with the password store are recorded as not run.

After Sign in again the app does not sign the old copy out by itself: it keeps it and says so
(`src/main/providers/core/accounts-service.ts:1896`, `src/main/providers/codex/index.ts:520`). The old copy is signed out
when the account is signed out or archived.

## AM1. WP1.73: the release-blocking text

Unchanged. The item's text of 13 October holds for 2.2.0 as it stands: every item blocks the release, except a part an
owner decision in this repository says cannot be taken, which is recorded and listed at go.

## AM2. WP1.19: the install outcomes

AM2 of 13 October was for 2.1.1 only. For 2.2.0, WP1.19 reads:

> Stopped, ended with no CLI found (whatever the exit code), an update that changed nothing, and a CLI of an incompatible
> version are distinct outcomes, decided by the check after the command ends; a zero exit with no binary is never success.

The app looks for the program and never goes by the exit code (`src/main/assistant-run.ts:5-9`). New since 2.1.1: the first
setup runs the installer on the assistant's row and has Stop, which is told apart (`tests/unit/main/assistant-run.test.ts:337`),
and an update that leaves the same version is an outcome of its own (`src/shared/first-setup.ts:12`). Settings still uses a
visible terminal tab. Proven by `tests/wp1/install-recipes.test.ts`,
`tests/unit/renderer/providers-card-install-commands.test.tsx`, `tests/unit/main/assistant-run.test.ts` and
`tests/unit/renderer/setup-assistants.test.tsx`.

## AM3. WP1.2, row 25: turns counted twice in Tokenomics

The text of 13 October holds for 2.2.0 too:

> Each turn is priced once, except a usage event that repeats the previous total exactly, which is priced again.

Every usage event becomes a priced turn, and nothing compares it with the total before it
(`src/main/tokenomics/tk-parse.ts:200-220`). In October it touched 1 of 6 real conversations, by 0.63% of that one.

## KR1. Codex's password store

> The app does not choose where Codex keeps a sign-in. That two folders stay apart in the password store is checked on
> GitHub with made-up keys. The WP1.52 proof is owed for the sign-in file only.

The app does not carry that setting over from the user's own Codex file either
(`src/main/providers/codex/settings.ts:39`).

## RC1. WP1.71: the Codex versions tested

> The oldest, pinned and newest versions for 2.2.0 are 0.153.4, 0.155.1 and 0.180.0, each run on Windows, macOS and Linux
> at the tested commit.

This replaces 0.156.1 as the newest. The runs are the nine `Codex CLI` jobs of `ci.yml` run 53272085497. The app names the
newest in `src/main/providers/codex/cli-contract.ts:36`; a newer Codex is still used. One limit: the sign-in file and
password-store checks run on 0.153.4 and 0.155.1, not on 0.180.0.

## TI1. What counts as a throwaway identity (WP1.72, WP1.11)

> A made-up key on a GitHub machine that is destroyed after the run counts as the throwaway identity for WP1.72, and as the
> ephemeral identity that WP1.11's check runs on.

It opens nothing anywhere. It does not count for WP1.10, WP1.20 or WP1.64, which ask for a real sign-in.

# Checks not taken

## KL1. Checks that belong to automated items

Accepted as known limits for 2.2.0:

- sign-in, status and sign-out with a real OpenAI key, on every system (a made-up key was used on all three);
- a ChatGPT sign-in, its status and sign-out on macOS and on Linux.

No longer limits, because they were taken: starting, resuming and choosing the account on macOS and Linux, with made-up
keys (`tests/e2e/codex-rows.spec.ts`, run 53272092900), and a real install through the app on macOS and Linux (UA4).

## KL2. Release checks by row

Accepted as known limits for 2.2.0, by the row of `evidence/release-qualification.md` section 4:

| Row | Not taken |
| --- | --- |
| 18 | For the meters on the session strip, a 0.155.1 rollout fixture from a real session (the strip itself was read once at the sitting, on Codex 0.180.0: the model and the context used) |
| 27 | A sub-agent's conversation of the real Codex indexed (unit tests only: `tests/unit/tokenomics/tk-parse.test.ts`) |
| 50 | `claude_review` past 300 seconds |
| 64 | The partner terminal's wording on a Codex tab (checked on a Claude tab with a stand-in: `tests/e2e/command-buttons.spec.ts`) |
| 74 | Command buttons, the preset pill, Restart of a running tab and the themes with the real Codex (Restart of a running tab is checked with a stand-in: `tests/e2e/codex-mode-restart.spec.ts`; with the real Codex it was pressed on a cancelled tab, row 23) |
| 1, 21 and 29 | On an installed package, on any system: no check there reads the wording of a switched-off assistant, two accounts at once or a plan type |

Rows 1, 21, 23 and 48 were taken on all three systems in run 53272092900, with the app as built and not installed. Row 13, the Hello Codex page, no longer applies: the page is gone.

## KL3. Other checks

Accepted as known limits for 2.2.0:

- the macOS and Linux columns of rows 18, 27, 29, 50, 64 and 74;
- the app's npm and Homebrew install lines and its update lines, run for real by no run or not finished by one;
- hiding a published release and showing it again.

No longer a limit: the four WP1.30 cases that need a Windows user who is not an administrator
(`standard-user-tests.yml`, run 53272100766). Row 12, the question after an update, no longer applies (UP1).
