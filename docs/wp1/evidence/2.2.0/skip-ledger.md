# Skip and flaky ledger: the record of 2.2.0

The evidence for WP1.65 in `tests/wp1/traceability.json`: no unexplained failing, skipped, quarantined or flaky test.
The record of 2.1.1 is `../skip-ledger.md`, kept as it was taken.

Taken at 55e120945862467487436ec337965be84418b74f (tree 5555b34eddea03d40884e0dfddf305dc25e7600b).

## What was read

- The unit, integration and native test reports of run 53272085497 of `ci.yml`, on `windows-2025`,
  `windows-11-arm`, `macos-latest` and `ubuntu-latest`, through `node scripts/wp1/skip-ledger.mjs`. The script fails
  if a report is missing or unfinished. It ended: with exit code 0, every report present and finished.
- The job results and logs of every run named in `release-qualification.md`, section 3.3.

| system | reports | test files | passed | failed | skipped | todo | expected fail | unfinished |
|---|---|---|---|---|---|---|---|---|
| windows-2025 | 5 of 5 | 3080 | 62955 | 0 | 455 | 2 | 6 | 0 |
| windows-11-arm | 5 of 5 | 3080 | 62946 | 0 | 455 | 2 | 6 | 0 |
| macos-latest | 2 of 2 | 3080 | 62723 | 0 | 1060 | 2 | 6 | 0 |
| ubuntu-latest | 2 of 2 | 3080 | 62518 | 0 | 1049 | 2 | 6 | 0 |

## Failing tests

- Failed tests in the suites: none on any of the four systems (unit, integration and native tests).
- Jobs that ended red in the runs of this record: none. Failed jobs of earlier candidates are told in
  `release-qualification.md`, section 3.3.
- Terminal memory on macOS (issue #958): passed this time (9 of 9 cases; the longest task read was 157 ms, the limit 200 ms).

## Flaky tests

- Neither vitest configuration sets a retry, and every end-to-end step in the workflows of this record passes
  `--retries=0`, so a test that passes only on a second try cannot pass unseen.
- Attempts of the runs and jobs: Every run and job was on its first attempt.
- Tests that failed and then passed in the runs of this record: none (and no end-to-end report names a flaky case).
  One conformance case failed once at an earlier candidate and passed in six repeat jobs made to find the cause; no
  cause was found (`release-qualification.md`, section 3.3).
- The two things the 2.1.1 ledger named as able to fail without a code change (a timing check in
  `account-log-folders.test.ts`, and six `conductor-mcp` test files that started a server on a random fixed port) have
  both been changed since.
- These tests of this commit are known to be able to fail without a change in the app. All of them passed in the runs of
  this record.
  - The check on long drawing tasks in `tests/e2e/terminal-memory.spec.ts` on macOS: it judges one reading against a
    fixed limit that GitHub's Macs sometimes reach (issue #958).
  - Case (l) of `tests/integration/codex-real-cli-conformance.test.ts` with the newest Codex, which failed once at an
    earlier candidate. It waits for the same thing and as long as before, and no cause is known; it now keeps what was on
    the screen (issue #1014).
  - Two cases of the same file on Windows, a text that starts with a path and a two-line text of over 1,000 characters:
    in December each failed in a run (51771735319 and 51914857674) because the app did not recognise the text it had
    typed on Codex's screen, and answered that it was not sent. No cause is known (issue #1034).
  - Any case of that file on Windows in which Codex itself does not start: in two runs in December (51744652268 and
    51901743212) its own state database answered with a disk error.
- `tests/integration/hooks/real-claude.test.ts` is switched off unless asked for, and its own comment calls its
  assertion unreliable. It did not run.

## Quarantined tests

A file whose header says HOST QUARANTINE is left out only on a machine that is not GitHub's. On GitHub's runners every
one of them runs. No test is left out of CI by that rule.

## Skipped, todo and expected-to-fail tests

One row for each test file that skipped, holds a todo or expects a failure on any system, from the run above. A dash
means nothing. The script's own tables name every case.

| Class | What it means |
|---|---|
| A | Needs a real assistant's program. Skipped in the suite jobs; run in the `Codex CLI` and `Claude Code CLI` jobs of the same run, some on one system or on some versions only (below) |
| B | Runs only when the dispatch asks for it (`quit_exit_real_cli`): asked for in this run, and its 3 cases passed (`windows-2025`, Claude Code 2.1.351) |
| C | No job gives it what it needs, so these cases ran nowhere (listed below) |
| D | Holds a case that is meant to be reported so: an expected failure or a todo. `home-guard` also has cases that fit only some systems |
| E | Windows cases, and three that need folders a process with administrator rights made, which no job makes |
| S | Windows cases that need a user who is not an administrator: run in `standard-user-tests.yml`, run 53272100766 |
| U | Cases for macOS and Linux only: skipped on Windows, run on the other two |
| W | Cases for Windows only: skipped on macOS and Linux, run on Windows |
| P | Cases that fit only some systems; the conditions name which |

| File | windows-2025 | windows-11-arm | macos-latest | ubuntu-latest | Class | Lines of the conditions |
|---|---|---|---|---|---|---|
| `tests/integration/claude-account-folder.test.ts` | 7 skipped | 7 skipped | 7 skipped | 7 skipped | A | 268 |
| `tests/integration/claude-ask-in-place.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | A | 40, 119 |
| `tests/integration/claude-carried-servers.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | A | 55 |
| `tests/integration/claude-cli-conformance.test.ts` | 11 skipped | 11 skipped | 11 skipped | 11 skipped | A | 282, 504, 532 |
| `tests/integration/claude-cli-http-hooks.test.ts` | 13 skipped | 13 skipped | 13 skipped | 13 skipped | A | 238, 410, 530, 640 |
| `tests/integration/claude-question-attention.test.ts` | 8 skipped | 8 skipped | 8 skipped | 8 skipped | A | 220 |
| `tests/integration/claude-quit-exit-question.test.ts` | 2 skipped | 2 skipped | 2 skipped | 2 skipped | B | 367 |
| `tests/integration/claude-quit-held.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | B | 118 |
| `tests/integration/codex-ask-in-place.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | A | 108, 281 |
| `tests/integration/codex-cli-compat.test.ts` | 6 skipped | 6 skipped | 6 skipped | 6 skipped | A | 60, 111 |
| `tests/integration/codex-fast-failures.test.ts` | 2 skipped | 2 skipped | 2 skipped | 2 skipped | A | 68 |
| `tests/integration/codex-npm-kept.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | A | 77 |
| `tests/integration/codex-real-cli-conformance.test.ts` | 138 skipped | 138 skipped | 138 skipped | 138 skipped | A | 343, 586, 662, 1044, 1155, 1156 and 13 more |
| `tests/integration/codex-right-press.test.ts` | 5 skipped | 5 skipped | 5 skipped | 5 skipped | A | 297 |
| `tests/integration/codex-switch-shared-sessions.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | A | 74 |
| `tests/integration/hooks/real-claude.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | C | 46 |
| `tests/release/feature-map-page.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | C | 240 |
| `tests/unit/account-profiles-canonical.test.ts` | 1 skipped | 1 skipped | - | - | U | 33 |
| `tests/unit/account-web-browser-fallback.test.ts` | - | - | 1 skipped | 1 skipped | W | 144 |
| `tests/unit/atomic-write-secure.test.ts` | 2 skipped | 2 skipped | - | - | U | 147, 155 |
| `tests/unit/canvas/library-model.real-store.test.ts` | 8 skipped | 8 skipped | 8 skipped | 8 skipped | C | 39, 97 |
| `tests/unit/claude-account-rotation-hardening.test.ts` | - | - | 5 skipped | 5 skipped | W | 489, 509, 545, 671, 693 |
| `tests/unit/claude-backup.test.ts` | 1 skipped | 1 skipped | - | - | U | 176 |
| `tests/unit/claude-headless-posix-path.test.ts` | 19 skipped | 19 skipped | - | - | U | 223, 267, 276, 292, 294, 348 and 6 more |
| `tests/unit/config-secret-permissions.test.ts` | 3 skipped | 3 skipped | - | - | U | 94, 101, 129 |
| `tests/unit/console-bleed-verification.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | C | 90 |
| `tests/unit/github/branch-from-head.test.ts` | - | - | 1 skipped | 1 skipped | W | 266 |
| `tests/unit/github/codex-rollout-loader-swap.test.ts` | - | - | 1 skipped | 1 skipped | W | 104 |
| `tests/unit/github/github-config-store.test.ts` | 3 skipped | 3 skipped | 1 skipped | 1 skipped | P | 860, 906, 914, 927 |
| `tests/unit/harden-dir-acl-windows.test.ts` | 4 skipped | 4 skipped | 13 skipped | 13 skipped | E | 460, 708, 711, 740, 818, 821 and 1 more |
| `tests/unit/hooks/session-hooks-inherit-scope-links.test.ts` | 3 skipped | 3 skipped | - | - | U | 88, 107, 132 |
| `tests/unit/hooks/session-hooks-inherit-scope.test.ts` | - | - | 4 skipped | 4 skipped | W | 131, 143, 179, 213 |
| `tests/unit/logging/closed-index.test.ts` | - | - | 1 skipped | 1 skipped | W | 267 |
| `tests/unit/logging/transcript-discovery.test.ts` | - | - | 1 skipped | 1 skipped | W | 531, 549 |
| `tests/unit/main/account-instructions-fifo.test.ts` | 2 skipped | 2 skipped | - | - | U | 22 |
| `tests/unit/main/account-profiles-owner-only-credentials.test.ts` | - | - | 1 skipped | - | P | 945 |
| `tests/unit/main/account-settings.test.ts` | 2 skipped | 2 skipped | - | - | U | 144, 306 |
| `tests/unit/main/acl-readback-any-name.test.ts` | - | - | 10 skipped | 10 skipped | W | 267 |
| `tests/unit/main/agents-env-launch.test.ts` | - | - | 1 skipped | 1 skipped | W | 345 |
| `tests/unit/main/ask-launch-folder.test.ts` | - | - | - | 2 skipped | P | 250, 265 |
| `tests/unit/main/assistant-found-in-its-folder.test.ts` | 4 skipped | 4 skipped | - | - | U | 19 |
| `tests/unit/main/canvas-plugin.test.ts` | 1 skipped | 1 skipped | - | - | U | 355 |
| `tests/unit/main/claude-channels-shells.test.ts` | 2 skipped | 2 skipped | - | 1 skipped | P | 64, 125 |
| `tests/unit/main/claude-cli-version.test.ts` | - | - | 6 skipped | 6 skipped | W | 333 |
| `tests/unit/main/claude-direct-launch-windows.test.ts` | - | - | 5 skipped | 5 skipped | W | 85 |
| `tests/unit/main/claude-local-launch-characterisation.test.ts` | - | - | 37 skipped | 37 skipped | W | 453 |
| `tests/unit/main/clipboard-file-paths.test.ts` | - | - | 4 skipped | 7 skipped | W | 64, 80 |
| `tests/unit/main/clipboard-file.test.ts` | 2 skipped | 2 skipped | 4 skipped | 4 skipped | P | 111, 134 |
| `tests/unit/main/codex-multi-spawn-leases.test.ts` | - | - | 2 skipped | 2 skipped | W | 240, 253 |
| `tests/unit/main/codex-name-sidecar.test.ts` | - | - | 1 skipped | 1 skipped | W | 145 |
| `tests/unit/main/file-thread-run-real.test.ts` | - | - | 3 skipped | 3 skipped | W | 22 |
| `tests/unit/main/file-thread.test.ts` | 1 skipped | 1 skipped | - | - | U | 343 |
| `tests/unit/main/first-run-folder.test.ts` | 1 skipped | 1 skipped | - | - | U | 117 |
| `tests/unit/main/first-start-boot-probe.test.ts` | - | - | 2 skipped | 2 skipped | W | 71 |
| `tests/unit/main/first-start-wiring.test.ts` | - | - | 2 skipped | 2 skipped | W | 74 |
| `tests/unit/main/folder-owner-real.test.ts` | 3 skipped | 3 skipped | 6 skipped | 6 skipped | P | 58, 69, 78, 92, 125, 145 and 2 more |
| `tests/unit/main/harden-dir-acl-fallback.test.ts` | - | - | 16 skipped | 16 skipped | W | 216 |
| `tests/unit/main/harden-dir-acl-proven-memo.test.ts` | 1 skipped | 1 skipped | 42 skipped | 42 skipped | P | 254, 503, 576, 888, 952 |
| `tests/unit/main/harden-dir-acl-read-back-proof.test.ts` | - | - | 118 skipped | 118 skipped | W | 344, 524, 556, 616, 717, 756 and 4 more |
| `tests/unit/main/harden-dir-acl-real-names.test.ts` | - | - | 4 skipped | 4 skipped | W | 55 |
| `tests/unit/main/insights-codex-links.test.ts` | 1 skipped | 1 skipped | - | - | U | 130, 147, 170 |
| `tests/unit/main/insights-run-terminal.test.ts` | - | - | 8 skipped | 8 skipped | W | 408 |
| `tests/unit/main/installer-nsis-behaviour.test.ts` | - | - | 111 skipped | 111 skipped | W | 548, 1494, 3794, 4190, 4982 |
| `tests/unit/main/launch-line-left-out-shells.test.ts` | 1 skipped | 1 skipped | 2 skipped | 2 skipped | P | 22, 59 |
| `tests/unit/main/leftover-files.test.ts` | - | - | 1 skipped | - | P | 49 |
| `tests/unit/main/login-env-powershell.test.ts` | - | - | 3 skipped | 3 skipped | W | 32 |
| `tests/unit/main/logs2-actions-links.test.ts` | 2 skipped | 2 skipped | - | 1 skipped | P | 50, 63 |
| `tests/unit/main/logs2-actions.test.ts` | 2 skipped | 2 skipped | 1 skipped | - | P | 474, 490, 499, 717 |
| `tests/unit/main/opening-text-percent-windows.test.ts` | - | - | 3 skipped | 3 skipped | W | 58, 69 |
| `tests/unit/main/owner-only-folders-default-rule.test.ts` | - | - | 6 skipped | 6 skipped | W | 168 |
| `tests/unit/main/owner-only-folders-real.test.ts` | 3 skipped | 3 skipped | 35 skipped | 35 skipped | S | 204, 282, 299, 332, 518, 539 and 12 more |
| `tests/unit/main/owner-only-folders.test.ts` | 1 skipped | 1 skipped | - | - | U | 317 |
| `tests/unit/main/per-session-mcp-secret-mode.test.ts` | 2 skipped | 2 skipped | - | - | U | 103, 110 |
| `tests/unit/main/profile-id.test.ts` | - | - | 1 skipped | 1 skipped | W | 125 |
| `tests/unit/main/pty-agents-env.test.ts` | - | - | 1 skipped | 1 skipped | W | 214 |
| `tests/unit/main/pty-claude-direct-start.test.ts` | - | - | 16 skipped | 16 skipped | W | 278 |
| `tests/unit/main/pty-launch-session-id.test.ts` | - | - | 1 skipped | 1 skipped | W | 145 |
| `tests/unit/main/pty-powershell-late-prompt.test.ts` | - | - | 1 skipped | 1 skipped | W | 162 |
| `tests/unit/main/pty-resume-configured-folder.test.ts` | - | - | 17 skipped | 17 skipped | W | 414, 428, 443, 509 |
| `tests/unit/main/pty-session-name-local.test.ts` | - | - | 6 skipped | 6 skipped | W | 259, 356 |
| `tests/unit/main/pty-spawn-claude-start-lookup-bound.test.ts` | - | - | 13 skipped | 13 skipped | W | 290, 309, 323, 332, 339, 356 and 7 more |
| `tests/unit/main/registry-export-read.test.ts` | - | - | 1 skipped | 1 skipped | W | 173 |
| `tests/unit/main/remote-machines-password-handlers.test.ts` | 1 skipped | 1 skipped | - | - | U | 484 |
| `tests/unit/main/review-files-real.test.ts` | 5 skipped | 5 skipped | 1 skipped | - | P | 88, 100, 115, 122, 137, 157 and 1 more |
| `tests/unit/main/script-deploy-links.test.ts` | 6 skipped | 6 skipped | 1 skipped | 1 skipped | P | 117, 152, 159, 170 |
| `tests/unit/main/script-folders-real.test.ts` | 1 skipped | 1 skipped | 3 skipped | 3 skipped | P | 67, 110 |
| `tests/unit/main/session-helper-flow.test.ts` | 1 skipped | 1 skipped | - | - | U | 1366 |
| `tests/unit/main/session-helper-install.test.ts` | - | - | 2 skipped | 2 skipped | W | 259, 295 |
| `tests/unit/main/session-hooks-writer-secret-mode.test.ts` | 1 skipped | 1 skipped | - | - | U | 80 |
| `tests/unit/main/session-name-launch.test.ts` | - | - | 1 skipped | 1 skipped | W | 314, 348 |
| `tests/unit/main/session-token-files-real-acl.test.ts` | - | - | 2 skipped | 2 skipped | W | 118 |
| `tests/unit/main/sign-in-tab-starts-claude.test.ts` | - | - | 1 skipped | 1 skipped | W | 561 |
| `tests/unit/main/spawn-claude-agents-powershell.test.ts` | - | - | 9 skipped | 9 skipped | W | 197 |
| `tests/unit/main/spawn-claude-launcher-lookup-powershell-2.test.ts` | 2 skipped | 2 skipped | 10 skipped | 10 skipped | P | in `spawn-claude-launcher-lookup-powershell-harness.ts`: 128, 155, 169 |
| `tests/unit/main/spawn-claude-launcher-lookup-powershell-3.test.ts` | 2 skipped | 2 skipped | 10 skipped | 10 skipped | P | in `spawn-claude-launcher-lookup-powershell-harness.ts`: 128, 155, 169 |
| `tests/unit/main/spawn-claude-launcher-lookup-powershell-4.test.ts` | 2 skipped | 2 skipped | 10 skipped | 10 skipped | P | in `spawn-claude-launcher-lookup-powershell-harness.ts`: 128, 155, 169 |
| `tests/unit/main/spawn-claude-launcher-lookup-powershell.test.ts` | 2 skipped | 2 skipped | 14 skipped | 14 skipped | P | in `spawn-claude-launcher-lookup-powershell-harness.ts`: 128, 155, 169 |
| `tests/unit/main/spawn-claude-picker-node-powershell.test.ts` | - | - | 12 skipped | 12 skipped | W | 110, 134 |
| `tests/unit/main/spawn-claude-user-args-powershell.test.ts` | - | - | 4 skipped | 4 skipped | W | 100 |
| `tests/unit/main/spawn-folders-off-main-thread.test.ts` | 1 skipped | 1 skipped | 118 skipped | 118 skipped | P | 512, 795, 1047, 1166, 1258, 1621 and 3 more |
| `tests/unit/main/vision-manager-start-mode.test.ts` | - | - | 1 skipped | 1 skipped | W | 422 |
| `tests/unit/native/assistant-run.native.test.ts` | 1 skipped | 1 skipped | - | - | U | 105 |
| `tests/unit/native/node-pty-exit-call.native.test.ts` | - | - | 2 skipped | 2 skipped | W | 37 |
| `tests/unit/native/pty-master-not-inherited.native.test.ts` | 1 skipped | 1 skipped | - | - | U | 32 |
| `tests/unit/native/pty-start-failure.native.test.ts` | - | - | 4 skipped | 4 skipped | W | 23 |
| `tests/unit/native/tokenomics-reindex-accounts.native.test.ts` | - | - | 8 skipped | 8 skipped | W | 242, 266, 279, 290 |
| `tests/unit/providers/claude/statusline-deploy.test.ts` | 2 skipped | 2 skipped | - | - | U | 170, 244 |
| `tests/unit/providers/codex/agent-run.test.ts` | - | - | 2 skipped | 2 skipped | W | 671, 683 |
| `tests/unit/providers/codex/conversation-carry.test.ts` | - | - | 1 skipped | 1 skipped | W | 240, 1006, 1013 |
| `tests/unit/providers/codex/hook-wrapper-start-folder.test.ts` | - | - | 2 skipped | 2 skipped | W | 58 |
| `tests/unit/providers/codex/hooks.test.ts` | 1 skipped | 1 skipped | - | - | U | 223, 624 |
| `tests/unit/providers/codex/resume-picker-deploy.test.ts` | 1 skipped | 1 skipped | - | - | U | 152 |
| `tests/unit/providers/codex/resume-picker-lib-links.test.ts` | - | - | 2 skipped | 2 skipped | W | 166 |
| `tests/unit/providers/codex/resume-real-path.test.ts` | 1 skipped | 1 skipped | 2 skipped | 2 skipped | P | 580, 587, 639 |
| `tests/unit/providers/codex/spawn-hooks.test.ts` | - | - | 8 skipped | 8 skipped | W | 237, 316, 383, 404, 408, 420 and 7 more |
| `tests/unit/providers/codex/spawn.test.ts` | - | - | 4 skipped | 4 skipped | W | 1501 |
| `tests/unit/providers/codex/telemetry-exact-claim.test.ts` | - | - | 1 skipped | 1 skipped | W | 183, 197, 253 |
| `tests/unit/providers/codex/telemetry-symlink-real.test.ts` | 3 skipped | 3 skipped | - | - | U | 57 |
| `tests/unit/providers/codex/telemetry-verbatim-rollout.test.ts` | - | - | 2 skipped | 2 skipped | W | 58, 71 |
| `tests/unit/pty-ask-git-ceiling.test.ts` | 1 skipped | 1 skipped | - | - | U | 272 |
| `tests/unit/remote-helper/account-config-link-sh.test.ts` | 12 skipped | 12 skipped | - | - | U | 29 |
| `tests/unit/remote-helper/account-settings-held-sh.test.ts` | 8 skipped | 8 skipped | - | - | U | 32 |
| `tests/unit/remote-helper/cli-lookup-sh.test.ts` | 3 skipped | 3 skipped | - | - | U | 65 |
| `tests/unit/remote-helper/container-exec-head-sh.test.ts` | 2 skipped | 2 skipped | - | - | U | 113, 194 |
| `tests/unit/remote-helper/container-script-sh.test.ts` | 22 skipped | 22 skipped | - | - | U | 155, 296 |
| `tests/unit/remote-helper/plugin-folder-sh.test.ts` | 14 skipped | 14 skipped | - | - | U | 52 |
| `tests/unit/remote-helper/post-connect-sh.test.ts` | 1 skipped | 1 skipped | 12 skipped | 4 skipped | P | 114, 159, 168, 174, 181, 221 and 3 more |
| `tests/unit/remote-helper/private-folder-sh.test.ts` | 10 skipped | 10 skipped | - | - | U | 36 |
| `tests/unit/remote-helper/project-settings-check-ps.test.ts` | - | - | 2 skipped | 2 skipped | W | 54 |
| `tests/unit/remote-helper/project-settings-check-sh.test.ts` | 4 skipped | 4 skipped | - | - | U | 36 |
| `tests/unit/remote-helper/setup-sh.test.ts` | 30 skipped | 30 skipped | 4 skipped | - | P | 63, 194, 224, 309, 316 |
| `tests/unit/remote-helper/sweep-earlier-helpers-sh.test.ts` | 11 skipped | 11 skipped | 1 skipped | - | P | 112, 328 |
| `tests/unit/remote-helper/windows-container-frame-sh.test.ts` | 5 skipped | 5 skipped | - | - | U | 38 |
| `tests/unit/remote-helper/windows-container-real-ps.test.ts` | - | - | 4 skipped | 4 skipped | W | 76 |
| `tests/unit/remote-helper/windows-scripts-real-ps.test.ts` | - | - | 34 skipped | 34 skipped | W | 107, 888 |
| `tests/unit/renderer/commandbar-menus.test.tsx` | 2 todo | 2 todo | 2 todo | 2 todo | D | 731, 892 |
| `tests/unit/scripts/codex-resume-picker-worktrees.test.ts` | 1 skipped | 1 skipped | - | - | U | 230 |
| `tests/unit/scripts/guide-stand-in-conpty.test.ts` | - | - | 2 skipped | 2 skipped | W | 39 |
| `tests/unit/scripts/guide-walks-compare.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | C | 27 |
| `tests/unit/scripts/guide-walks-linux.test.ts` | 5 skipped | 5 skipped | 1 skipped | - | P | 193, 216, 221, 229, 243 |
| `tests/unit/scripts/guide-walks-pack.test.ts` | 3 skipped | 3 skipped | 3 skipped | 3 skipped | C | 104, 111, 116 |
| `tests/unit/scripts/readme-stage.test.ts` | - | - | 10 skipped | 10 skipped | W | 321, 326, 332, 336, 343 |
| `tests/unit/scripts/resume-picker-gated-real-path.test.ts` | 1 skipped | 1 skipped | 2 skipped | 1 skipped | P | 150, 175 |
| `tests/unit/scripts/skip-ledger.test.ts` | 1 expected fail | 1 expected fail | 1 expected fail | 1 expected fail | D | 234 |
| `tests/unit/sentinel-live.test.ts` | 2 skipped | 2 skipped | 2 skipped | 2 skipped | C | 30 |
| `tests/unit/test-isolation/home-guard.test.ts` | 1 skipped, 1 expected fail | 1 skipped, 1 expected fail | 11 skipped, 1 expected fail | 12 skipped, 1 expected fail | D | 211, 290, 327, 390, 408, 422 and 9 more |
| `tests/unit/test-isolation/run-tag-teardown.test.ts` | 1 skipped | 1 skipped | - | - | U | 133 |
| `tests/unit/test-isolation/temp-vars-per-test.test.ts` | 4 expected fail | 4 expected fail | 4 expected fail | 4 expected fail | D | 6, 37, 52 |
| `tests/wp1/authority-manifest.test.ts` | 1 skipped | 1 skipped | 1 skipped | 1 skipped | C | 864 |
| `tests/wp1/codex-realm-isolation.test.ts` | 1 skipped | 1 skipped | 2 skipped | 2 skipped | S | 243, 273, 278 |
| `tests/wp1/managed-launch.test.ts` | 5 skipped | 5 skipped | 3 skipped | 3 skipped | P | 2045, 2118, 2133, 2486, 2499, 2513 and 3 more |

### Class A: where those cases run, and what the CLI jobs skip

Most files of class A run on every leg of their job, on all three systems. These do not:

| File in `tests/integration/` | Runs on |
|---|---|
| `codex-npm-kept.test.ts`, `codex-fast-failures.test.ts` | the pinned Codex leg on `windows-2025` only |
| `codex-switch-shared-sessions.test.ts` | the pinned and newest Codex legs, not the oldest |
| `codex-right-press.test.ts` | the pinned Codex leg of each system, with the newest supported Codex installed for it |
| `claude-question-attention.test.ts` | the Claude Code legs on `windows-2025` only |
| `claude-account-folder.test.ts` | the Claude Code legs on `ubuntu-latest` only |

The sign-in file and password-store check is a script, not a test, and is in no table of this file (`keyring-smoke.md`).

Inside those jobs, cases are skipped by the version or the system they check:

- on macOS and Linux, seven conformance cases that are for Windows only;
- five cases that start Codex in each mode, and the Windows case with a folder named in another letter case, need Codex
  0.155.1 or later, so the oldest leg skips them;
- one Windows case about Codex's sandbox needs 0.162.0 or later, so it runs on the newest leg only;
- three cases typed into a held turn and two picks of the mode in a running session need 0.164.0 or later, so they run
  on the newest leg only;
- five cases about what `config.toml` gives and the three goal cases need 0.179.0 or later, so they run on the newest leg
  only;
- a case that answers a question is skipped below 0.179.0 where that Codex offers no question; in this run the question
  was offered on every leg and the case ran;
- in the Claude Code legs, two cases about a setup token are for Windows only and one hook case for Linux only;
- a placeholder case that says why a file did not run is reported skipped in every CLI job.

Read in the job logs of this run: the counts of every job add up to these reasons, with nothing else. In the conformance suite, of 138 cases: 21 skipped (oldest Codex, Windows), 26 (oldest, macOS and Linux), 15 (pinned, Windows), 21 (pinned, macOS and Linux), 1 (newest, Windows) and 8 (newest, macOS and Linux). In `codex-ask-in-place.test.ts` and `claude-ask-in-place.test.ts`, the placeholder, one in each job. In `claude-cli-conformance.test.ts`, two on macOS and Linux. In `claude-cli-http-hooks.test.ts`, one on Windows and on macOS.

### Cases that ran nowhere

No job gave these cases what they need, or they are not meant to run there. Every case that none of the four systems of
this run ran is listed here, or is of class A, B or S.

| File in `tests/` | Why |
|---|---|
| `integration/hooks/real-claude.test.ts` | Switched off unless asked for; it uses a real Claude Code and a real account |
| `unit/sentinel-live.test.ts` | Switched off unless asked for; it uses a real Claude Code |
| `unit/canvas/library-model.real-store.test.ts` | Needs a copy of a real store |
| `release/feature-map-page.test.ts` | Writes a page when asked; not a check |
| `unit/console-bleed-verification.test.ts` | A manual check (`scripts/verify-console-bleed.mjs`); no run of it is recorded here |
| `unit/scripts/guide-walks-compare.test.ts`, `unit/scripts/guide-walks-pack.test.ts` | Their picture cases need the Python Pillow library, which these jobs do not have. They are tools for the guide's pictures, and the tools' own checks run in the workflow that records those pictures, not in the runs of this record |
| `wp1/authority-manifest.test.ts`, one case | Needs a Claude Code program to derive the list from |
| `unit/harden-dir-acl-windows.test.ts`, three cases | Need folders made by a process with administrator rights (class E) |
| `unit/main/spawn-claude-launcher-lookup-powershell.test.ts` and its `-2`, `-3` and `-4` files: the control of the case with a quoted, padded folder put first on `PATH`, under each PowerShell | For that folder the line without the statements behaves the same, so the control has nothing to show, by design (class P) |
| `unit/remote-helper/post-connect-sh.test.ts`: some cases with `zsh`, and the `set -a` case with `sh`, `dash` and `zsh` | Not asked of those shells, by design; the same cases run with the others (class P) |

### The todos

`unit/renderer/commandbar-menus.test.tsx` holds two: "Collapse band" and "Move left/right on a Core tool". Neither is
offered by the app.

## End-to-end tests

| Where | Files |
|---|---|
| `screen-tests.yml`, run 53272092900 | The screen test files on `windows-2025`; `codex-rows`, `codex-setup-rows`, `codex-mode-restart` and `codex-mode-enable-disable` also on `ubuntu-24.04` and `macos-15`. A skipped or retried test fails the job |
| `ci.yml`, the suite jobs | `update-flow`, `sidebar-list-edges`, `vision-own-pages` (Windows x64 and Arm, macOS, Linux); `spell-dictionary` (Windows x64 and Arm, Linux); `switch-account` (Windows x64 and Arm); `web-signin-update` (macOS) |
| `ci.yml`, with `windows_installer` | `web-signin-update` (Windows x64) |
| `ci.yml`, with `snap_e2e` | The Snap set, `back-after-update` and `guide-page` (Windows x64) |
| `ci.yml`, with `first_start=walk` | `first-start` (Windows x64, macOS, Linux) |
| `ci.yml`, with `paste_e2e=readings` | `paste-unix`, `helper-not-started`, `crash-keepers` (macOS, Linux) |
| `ci.yml`, with `terminal_memory` | `terminal-memory`, `terminal-graphics`, `window-screen` (Windows x64, macOS) |
| `ci.yml`, with `escape_stall_stress` | `escape-stall-stress` (Windows x64 and Arm) |
| `ci.yml`, with `remote_helper_e2e` | `remote-app-machine`, `upgrade-migration` |
| `way-back.yml`, `update-mac-linux.yml` | `way-back`, `update-mac-linux` |

End-to-end files that ran in none of these runs, and why: `update-keeps-sessions` only: it lets an installed published version update itself to the newest published one, and before 2.2.0 is published that is not this build.

Cases the end-to-end runs skipped:

- `paste-unix.spec.ts` (macOS, Linux): the clipboard write probes (PM1 on macOS, PL1 on Linux, and PM2) in every step,
  because the run asked for `paste_e2e=readings`, not `probe`: no job ran them. Step by step, also the readings that do
  not fit that step's tools; each of those ran in another step of the same system. The case for Linux without `xclip` is
  skipped on macOS and ran on Linux.
- `crash-keepers.spec.ts`: the three Windows cases are skipped in the macOS and Linux paste jobs, and the three macOS and
  Linux cases in the Windows Snap job. All six ran and passed on their own systems.
- `snap-windows.spec.ts`: the clipboard probes PW2 and PW1 (one for Codex, one for Claude Code), because the run asked for
  `snap_e2e_paste=gate`, not `probe`: no job ran them.
- `window-screen.spec.ts` on `macos-15`: the change of resolution case (only the Windows runner can change its screen).
  It ran on Windows.
- `update-mac-linux.spec.ts`: the update from a published version, in both jobs, because the run names no version to
  update from: no job ran it.

Every other end-to-end case of these runs passed.

## Unexplained

Nothing in the runs of this record: no test failed in them, and every skipped case of these runs has its line in this file.
One case that failed at an earlier candidate has no known cause (`release-qualification.md`, section 3.3; issue #1014).
