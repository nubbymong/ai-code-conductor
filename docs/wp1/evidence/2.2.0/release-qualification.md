# Release qualification record: the record of 2.2.0

The evidence for WP1.37 (the tested commit, CLI versions, runners, commands, what the real smoke covered and known
limitations) and WP1.73 (all acceptance items block the merge; a part that cannot be taken is recorded and listed) in
`tests/wp1/traceability.json`. The record of 2.1.1 is `../release-qualification.md`, kept as it was taken; its sections
1, 2 and 4 are not repeated here.

## 3. Release-run record (WP1.37, WP1.73)

### 3.1 The tested commit

- **55e120945862467487436ec337965be84418b74f**, tree `5555b34eddea03d40884e0dfddf305dc25e7600b`, on branch `release/v2.2.0`. It is the binding's head (`boundHead`): every
  evidence record names it, and only binding-neutral paths may change after it (`tests/wp1/binding.ts`).
- `package.json` reads 2.2.0. The release notes are the 2.2.0 entry of `src/renderer/changelog.ts` at this commit.

### 3.2 The builds

The qualification build is a dry run of `release.yml` (channel stable, `dry_run` on), run 53272077833. It
builds, signs and checks the packages and publishes nothing, so it makes no `CHECKSUMS.txt` and no virus scan.

| Package | SHA-256 | Signature |
|---|---|---|
| AI-Code-Conductor-2.2.0.exe | 25558ef15cf0fcf5b14eeeeaa7127eed0da14480d050014f72db2fe40a89bf7d | Authenticode valid, signer certificate thumbprint 00EC0DEE208F91785D253C0731E28249C68053FD, timestamped |
| AICodeConductor-2.2.0-macos13.dmg | eeb3200b0703adb6e68374a0697d934df80201cbcd0b604415a756039f4ef76b | app signed with a Developer ID Application identity (identity hash F98527FB485A0AC9A64B6FF173EF470B81BBC8CF) and notarized (notarization successful) |
| AI-Code-Conductor-2.2.0-linux-x86_64.AppImage | e4a0b8fd63a3d3d2214c8eb025382019101e5626a0c5d8412f1fe4e55f860b4e | not signed, by convention |

**The packages that ship are made again by the stable run from the merge into `main`. They are not byte for byte the
ones checked here.**

### 3.3 The runs

| What | Workflow and run | Result | Record |
|---|---|---|---|
| The build and its install checks | `release.yml` dry run, 53272077833 | success; one step of the release gate (open issues, model list and evidence binding) failed without failing the run | `packaged-smoke.md` |
| The suites, the CLI conformance and the first start | `ci.yml`, 53272085497 | success: 87 jobs succeeded, none failed and 14 were skipped, not asked for by this dispatch or run only for a push or a pull request (`Update keeps sessions`, the Windows `Test` check, `Desktop test gate`, `PR numbers`, three `Remote host facts` jobs, `Probe P19`, `Probe P21`, three `Perf measure` jobs, the Vision browser probe, the WSL probe) | `ci-matrix.md`, `real-cli-matrix.md`, `mode-matrix.md`, `keyring-smoke.md` |
| Screen tests | `screen-tests.yml`, 53272092900 | success: all 6 jobs; 105 cases passed (75 on Windows, 15 on macOS, 15 on Linux), none skipped or flaky | `mode-matrix.md`, `real-cli-matrix.md` |
| The four cases that need an ordinary Windows user | `standard-user-tests.yml`, 53272100766 | passed: all four cases ran and passed | `ci-matrix.md` |
| New install of the macOS and Linux packages | `update-mac-linux.yml`, 53279983775 | success (both jobs) | `packaged-smoke.md` |
| Going back and forward on installed builds | `way-back.yml`, 53279977508 | success, with no fault on any of the three systems | `rollback.md` |
| Real sign-ins, on a Windows test machine | the owner's sitting, 2 January 2027 | success: every step tried passed; the second-account steps were left out | `real-cli-matrix.md`, `packaged-smoke.md` |

Every run and job was on its first attempt.

The traceability check ran in the unit suite of these runs at its earlier phase, with nothing bound yet to this commit.
The candidate phase, which holds every record to `boundHead`, runs in the checks of the pull request that adds this
record, and again on the way to `main`.

The documents WP1.35 and WP1.36 cite (`README.md`, `docs/features.md`, `docs/USER_GUIDE.md`,
`docs/accounts-and-terms.md`, `PRIVACY.md`, the app's help and its tips) were reviewed at this commit: an independent reviewer read them whole and checked
against the code what they say of accounts, sign-ins, storage and the network, and every other sentence in doubt. Not
every sentence was traced to the code. Three sentences, one each in `PRIVACY.md`, `docs/features.md` and
`docs/USER_GUIDE.md`, did not match the app and are corrected with this record. Two more, in the app's help and in its
tips, cannot change at this commit and wait for 2.2.1 (issue #1053). None of the five says that the app supports a Codex
account or a Codex history it does not.

**What earlier candidates showed.** The tested commit is not the first this record was filled for. These four were seen
before it, and none of them came again in the runs of this record.

- At 7514ebfab17c451edcf08685e123c148bf96f90d the `ci.yml` dispatch 53135873984 had one failed job of the 87 that ran,
  `Codex CLI rc (macos-latest)`: in case (l) of `tests/integration/codex-real-cli-conformance.test.ts`, in the narrow
  window, the expected conversation was not on the screen within 30 seconds after `/resume`. The test kept nothing of
  the screen, so no cause is known, and the run was not started again to get a pass. The step was then measured with the
  same Codex on GitHub's Macs: 826 starts, half of them (413) in the narrow window, each under 3 seconds (runs
  53141374569 and 53142506971), and the case itself passed in all six repeat jobs. The test now keeps what was on the
  screen when this happens (issue #1014).
- In run 53152978579, of the change made after that (on 7c98bb983), one test of the session helper failed once on
  Windows on Arm: a request was hung up on. The fault was in the app, in its session helper, and the candidate before it
  had it too: on Windows on Arm the helper could now and then hang up on a tool event's request, and that event was then
  missing from the session's list. The helper was mended before the tested commit (issue #1020). Measured beside each
  other on GitHub's Windows on Arm machines in run 53157776439, 44 of 104,000 requests were missed before the change and
  none of about 236,000 after it.
- At 13596dec5a016975596aad5fba091e4114a926b7 the `ci.yml` dispatch 53171653958 had one failed job of the 87 that ran,
  `Test part 2 of 4 (windows-11-arm)`: one unit test read a number from a file that was there and still empty. The cause
  was in the test; it was mended, with every other test that read a file the same way (issue #1026). The app did not
  change. Every other job of that commit's runs that ran passed.
- At 55094c7eca025f233cd342ddbf7d2a17f0a74ada all six runs of the record were green, and that candidate was given up for
  a fault of the app found beside them (issue #1047): on GitHub's Windows machines, which have no graphics card, the first
  start of the app on a fresh machine now and then left an empty window. Run 53250535524 caught it in one of its 20 first
  starts and in none of its 500 later ones, and the issue puts one failed screen test in each of the runs 53037026527 and
  53245124741 down to it. The tested commit has a mend for it, on Windows, where the window had to be shown without
  `ready-to-show`: the app ends Chromium's graphics process, and a new one draws the page. An earlier form of the mend met
  three such windows in 132 first starts (runs 53251748337, 53253662337 and 53254130958), and all 132 then took a press.
  With the mend as it is now all 60 first starts of run 53262341411 drew and took a press; one of them had stayed empty
  until the app ended that process, then heard none of ten keys, was loaded again 1.2 seconds after that end and took the
  press.
  Not mended: where that graphics process stops after, or just as, a window comes on screen, the app itself can stop
  answering (limit 20). The screen test made for the mend, which stops that process from outside, met this in its earlier
  forms in 3 of 237, 4 of 68 and 16 of 120 starts (runs 53262341411, 53263302047 and 53264298543, with the same app in all
  of them). The test now loads no page before that process is stopped, so it no longer meets this case, and it passed 130
  of 130 starts (run 53264830376). In every real case that was measured the app kept answering.

**One more thing of the same kind, seen on a change for the next version.** In its run 53193087258 the check of a right
press on the real Codex (`tests/integration/codex-right-press.test.ts`) failed once on macOS: the test had read the
place of a word before Codex had drawn its footer, and the word moved up while the test was selecting it. The test took
Codex's first screen for a ready prompt, because the app's own reading of that screen, which the test uses, says so on
macOS and Linux (limit 19). It was shown again in run 53201537066: with the word typed before the footer came, the composer moved in all 60
starts on macOS and Linux and 4 of them failed the same way, and with the mended test 160 starts were green. The
tested commit has the mended test too (issue #1031), and it passed in the runs of this record.

### 3.4 CLI versions

- **Codex.** The oldest supported 0.153.4, the pinned 0.155.1 and the newest tested 0.180.0
  (`docs/wp1/owner-decisions-2027-01-02.md#RC1`), each installed in CI from the published `@openai/codex` package. The new-install check used
  0.179.0. `First start` took the installer's own newest, 0.180.0; the sitting used
  0.180.0.
- **Claude Code.** The conformance jobs ran 2.1.278 (the oldest supported version) and 2.1.358, with no sign-in.
  The new-install check and the check of quitting with background work used 2.1.351. `First start` installed 2.1.358;
  the sitting used 2.1.358. WP1.38's list was derived from Claude Code 2.1.278.
- **The remote helper, paste and Snap jobs** of the CI run used Codex 0.157.1 and Claude Code 2.1.332.

### 3.5 Runners and hosts

- **CI:** `windows-2025` (image windows-2025-vs2026 20261213.340.1), `windows-11-arm` (windows-11-vs2026-arm64 20261213.244.1),
  `macos-latest` (macos-26-arm64 20261215.0569.1), `macos-15` (macos-15-arm64 20261215.0602.1), `ubuntu-latest`
  (ubuntu-26.04 20261220.41.1; four jobs of the CI run had 20261214.36.1) and `ubuntu-24.04` (ubuntu-24.04 20261129.29.1). Node 24.24.0 (24.22.3 in the `ubuntu-24.04` jobs), Electron 44.13.4. Some of the session helper's jobs also ran on `macos-15-intel`
  (image macos-15 20261215.0925.1) and `ubuntu-24.04-arm` (ubuntu-24.04-arm 20261213.212.1).
- **The Windows test machine:** Windows 11 Enterprise Evaluation, build 22621.6060, x64; an account that is not an administrator; the app not
  elevated.

Apart from the sitting, every run is on GitHub's hosted runners.

### 3.6 Commands

- `gh workflow run release.yml --ref release/v2.2.0 -f channel=stable -f dry_run=true`
- `gh workflow run ci.yml --ref release/v2.2.0` with `windows_tests`, `posix_tests`, `windows_installer`,
  `first_start=walk`, `snap_e2e`, `snap_e2e_paste=gate`, `paste_e2e=readings`, `remote_helper_e2e`, `terminal_memory`,
  `quit_exit_real_cli`, `escape_stall_stress`, `helper`, `codex_rc_version=0.180.0` and
  `claude_rc_version=2.1.358`. `update_from` is not set: that job lets an installed published version update
  itself to the newest published one, and before 2.2.0 is published that is not this build.
- `gh workflow run screen-tests.yml --ref release/v2.2.0`, and the same for `standard-user-tests.yml`
- `gh workflow run way-back.yml --ref release/v2.2.0 -f build_run=53272077833`, and the same for
  `update-mac-linux.yml`
- How those four were started: by hand, on `release/v2.2.0`
- `node scripts/wp1/skip-ledger.mjs` over the test reports of 53272085497 (`skip-ledger.md`)
- At the sitting: the app's own pages and buttons, pressed by the owner, with the app's state read on that machine;
  `codex login status` and `codex logout` with `CODEX_HOME` set per folder, and `/logout` in the Claude Code session.

### 3.7 The scope of the real smoke

- The mode matrix, with stand-in assistants and, in the minimum real launch, the real Codex 0.153.4 and 0.155.1 on
  Windows with a made-up key and a stand-in model (`mode-matrix.md`).
- Rows 9, 25 and 33 with the real Codex on Windows, macOS and Linux, with made-up keys (`mode-matrix.md`).
- A Codex-only setup, and rows 1, 21 and 23, with the real Codex 0.153.4 and 0.155.1, and row 48 with 0.155.1, on the
  same three systems, with made-up keys (`real-cli-matrix.md`).
- The non-secret conformance of the oldest, pinned and newest Codex, and of Claude Code 2.1.278 and 2.1.358, on all
  three systems (`real-cli-matrix.md`).
- Two folders in each system's password store with made-up keys (`keyring-smoke.md`).
- Each assistant's own installer, run by the app on all three systems, and each sign-in opened as far as its web
  address (`real-cli-matrix.md`).
- Quitting with background work in the real Claude Code 2.1.351, on Windows (`skip-ledger.md`).
- New installs of the unpublished packages on macOS and Linux with real Codex and Claude Code, made-up keys and
  stand-in models; install checks of the Windows installer (`packaged-smoke.md`).
- Going back to 2.1.2 and 2.1.0 and forward again on installed builds, with invented Claude accounts (`rollback.md`).
- Real sign-ins on Windows only, in one sitting (`real-cli-matrix.md`).

No run in CI has an account at either provider.

### 3.8 Known limitations

Checks not taken, each on an owner decision recorded in this repository:

1. The owner did not give a sign-in for macOS and Linux for 2.2.0: signed-in use there was not taken, and no spare Codex
   identity or real OpenAI key was given for any system (section 3.9).
2. Sign-in, status and sign-out with a real OpenAI key, and the ChatGPT sign-in, status and sign-out on macOS and Linux
   (`docs/wp1/owner-decisions-2027-01-02.md#KL1`).
3. Release checks by row: a 0.155.1 rollout fixture from a real session (row 18); a sub-agent's conversation of the real Codex indexed (row 27); `claude_review` past 300 seconds (row 50); the partner terminal's wording on a Codex tab (row 64); command buttons, the preset pill, Restart of a running tab and the themes with the real Codex (row 74); and rows 1, 21 and 29 on an installed package (`docs/wp1/owner-decisions-2027-01-02.md#KL2`).
4. Other checks: the macOS and Linux columns of rows 18, 27, 29, 50, 64 and 74, and hiding a published release and showing it again (`docs/wp1/owner-decisions-2027-01-02.md#KL3`).

Limits of this release, and of what was taken:

5. **Codex's password store.** The app does not choose it. Two folders are shown apart there with made-up keys, on
   0.153.4 and 0.155.1; on Windows, Codex's own sign-out leaves its entry's key in the Credential Manager
   (`keyring-smoke.md`; `docs/wp1/owner-decisions-2027-01-02.md#KR1`).
6. **The newest Codex (0.180.0):** its help is captured and not compared, its model list is not compared
   with a recorded one, and the sign-in file and password-store checks do not run on it.
7. **Signing in again** is proven with a real account once, on one Codex version, with the sign-in kept in its file
   (`real-cli-matrix.md`, WP1.52).
8. **Tokenomics** prices a Codex usage event again where it repeats the total before it (`docs/wp1/owner-decisions-2027-01-02.md#AM3`). The
   price table the app ships has no price for `gpt-6-astra`, the model a new Codex config starts on when the installed
   Codex's model list has not been read, and prices `gpt-5.5` cached input at 1.25 per million tokens where the list the
   app fetches says 0.5 (issue #974, planned for 2.2.1).
9. **Going back to 2.1.2:** no account can run code reviews there, and 2.1.x may write kept copies of a sign-in again,
   which 2.2.0 takes away at its next start; on a Mac 2.1.x has one account (`rollback.md`). The release notes also warn
   that Codex sessions do not start there and that Tokenomics can show an error; no run read either. That Claude accounts
   stay usable after going back (WP1.31) is shown with invented sign-ins and a stand-in for Claude Code only.
10. **WP1.38:** its list was derived from Claude Code 2.1.278 and was not derived again from a later one. The app's
    refusal of a project folder whose own settings would override the account, and the resume of a session in a worktree,
    were last run on an installed build for 2.1.1, not for this release.
11. **macOS:** the disk image itself is not signed; the app inside it is signed and notarized. No step reads
    Gatekeeper's answer for the image of this build.
12. **Linux:** the AppImage needs FUSE 2. Where it needs `--appimage-extract-and-run` to start, the new version does not
    open by itself after an update; an update from 2.1.2 can leave a stopped `claude` process behind.
13. **Terminal memory on macOS:** passed this time (9 of 9 cases; the longest task read was 157 ms, the limit 200 ms). The check judges one reading against that limit, which
    GitHub's Macs sometimes reach (issue #958).
14. **Tests that run in no job, and skipped cases:** `skip-ledger.md`.
15. **Parts checked on one system only:** the four ordinary-user cases (x64 Windows) and the sitting (Windows). In the
    mode matrix (WP1.60), the spec of the minimum real launch runs on Windows only; on macOS and Linux the real Codex
    was launched by the Codex-only case of the screen tests instead. Restart and enable and disable ran in the app on all
    three systems, with a stand-in for Codex. The matrix's upgrade is the update screens on seeded data folders, not an
    upgrade of an installed app.
16. **WP1.71:** no conformance leg runs on Windows on Arm or on an Intel Mac.
17. **Install and update lines:** the app's npm and Homebrew install lines were run for real by no run; each vendor's
    own installer was. No run completed an update of an assistant through the app. Three were tried, in the screen tests on macOS with
    Codex 0.153.4 and on Linux with 0.153.4 and 0.155.1: each said "Update failed" (not found), and the tab was then
    started without the update (`real-cli-matrix.md`, row 23). On macOS and Linux the app offers such an update although it
    cannot install it where Codex has an npm folder of its own (issue #982, planned for 2.2.1).
18. **The Vision browser on Windows:** 2.1.1 found that it outlives Quit where the app runs in a non-administrator network
    logon. That logon was not run again for this release.
19. **Codex's first screen on macOS and Linux:** Codex draws its prompt first and its footer a moment later. On macOS and
    Linux the app takes that first screen for a ready prompt, so it does not wait there for the rest of the start before
    it types (issue #1033, planned for 2.2.1). In 60 starts a word typed at that moment arrived each time (run
    53201537066); an Enter, a command and a long text were not tried.
20. **An empty or held-up window on Windows:** on a computer without a graphics card the app's window can stay empty at the
    first start. The app mends that by itself (section 3.3, issue #1047). Where Chromium's graphics process stops after, or
    just as, a window comes on screen, the app itself can stop answering, most likely because it waits for the process that
    draws the window, and nothing inside the app helps then (issue #1052, planned for 2.2.1). This was seen only where a test
    stopped that process from outside.

The release notes of 2.2.0 carry their own warnings, and the app's Feature Guide lists its known issues and
workarounds. Other faults known at this commit are in the limits above, in the limits each record names, or among the
open issues of the 2.2.1 milestone in this repository.

### 3.9 Unavailable items

These items read `unavailable`, each on a section of an owner decision recorded in this repository. Each section says
what was taken. ADR-026 allows it for a part that needs something only the owner can give: a sign-in on a system the owner
does not run or consent to, or an identity. The owner did not give a sign-in for macOS and Linux for 2.2.0.

| Item | Status | What is unavailable | Decision |
|---|---|---|---|
| WP1.2 | `unavailable` | A signed-in Codex-only session on macOS and Linux | `docs/wp1/owner-decisions-2027-01-02.md#UA1` |
| WP1.10 | `unavailable` | Two different ChatGPT identities on Windows, macOS and Linux | `docs/wp1/owner-decisions-2027-01-02.md#UA2` |
| WP1.20 | `unavailable` | A finished browser sign-in on macOS and Linux; a spare identity on any system | `docs/wp1/owner-decisions-2027-01-02.md#UA3` |
| WP1.32 | `unavailable` | A sign-in through the app finished with a real account on macOS and Linux | `docs/wp1/owner-decisions-2027-01-02.md#UA4` |
| WP1.64 | `unavailable` | Signed-in flows on macOS and Linux; a spare Codex identity and a real OpenAI key on any system | `docs/wp1/owner-decisions-2027-01-02.md#UA5` |

The candidate run prints the items that read `unavailable`, and that list goes to the owner with this section before
the release is published.

The text WP1.73 holds the release to is unchanged from 2.1.1 (`docs/wp1/owner-decisions-2027-01-02.md#AM1`).

### 3.10 Owner answers

The decisions are in `docs/wp1/owner-decisions-2027-01-02.md`. The points were put to the owner in chat and answered there; the
table at the head of that file says on which day, and which sections belong to which answer.
