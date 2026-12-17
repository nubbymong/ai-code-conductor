## 2026-12-17 -- LEG39 PR 6: the old SSH path is deleted, and the update keeps reading every old field (beta.40)

Lane LEG39, PR 6 of the legacy removal (the deletion), on branch `chore/b40-delete-old-ssh`, based on `2b98d50bd`.
Ships in 2.1.3-beta.40. After PR 1 to 5 every remote tab goes through the session helper and `REMOTE_NOT_YET`
is empty (pinned empty by `saved-shape-map.test.ts`); this PR deletes the code and the tests that kept the old
path alive. The decision and what was not chosen: ADR-058. Citations are by name, not by line.

### The NOT-YET list

Before: empty (verified empty on the base). After: empty. No key was added or lifted here; nothing starts on the old path
because the old path is gone, not because a rule sends a tab elsewhere.

### Commits

- 60e24c339 refactor(ssh): a remote tab starts only through the session helper; delete the old SSH start path in pty-manager
- 867b1ec1f refactor(session-signals): split statusline-watcher.ts into the status post, the helper tab's status and the status file
- f766d4f2d refactor(ssh): delete providers/claude/ssh-shim.ts, the old remote status line and setup builders
- e5ed5fe52 refactor(ssh): delete the old tmux ladder, the liveness probe and the sentinel parsers
- 7be71104e refactor(ssh): delete the old SSH argv builder, the tunnel port, the line buffers, the partner folder step and the remote attention sentinel
- ecf9a42dd refactor(mcp): delete the host fetch tool, its switch and the paste route's fetch answer
- 0e6a8f31d chore(tests): delete the retired live SSH statusline packs, their harness and the gate's live phase
- (this commit) docs, Feature Guide, tips, training steps, README, user guide, changelog, ADR-058 and this fragment

### Numbers, before and after

| What | Before | After |
| --- | --- | --- |
| `src/main/pty-manager.ts` lines (`PTY_MANAGER_LINE_CAP`) | 6,595 | 2,519 |
| Session contract `notHeld` (`tests/wp1/session-contract.json`) | 132 | 122 |
| Session contract `fixedRows` | 51 | 41 |
| Teardown ledger RATCHET (module stores of `pty-manager.ts`) | 10 | 2 |
| Provider-name ceilings: comparisons / re-derivations / lookups | 218 / 81 / 18 | 216 / 79 / 16 |
| Source files deleted | | 14 (5,590 lines at the base; 818 of them moved, below) |
| Test files deleted | | 71 (28 pinned by the baseline inventory, 43 not) |
| Whole PR against the base | | about 2,625 insertions and 37,580 deletions in 334 files |

### Deleted source files (lines at the base)

- src/main/providers/claude/ssh-shim.ts 1884
- src/main/ssh-tmux.ts 620
- src/main/ssh-tmux-push.ts 442
- src/main/ssh-tmux-stage.ts 395
- src/main/tmux-archive-cache.ts 240
- src/main/ssh-sentinel-parsers.ts 209
- src/main/ssh-liveness.ts 206
- src/main/ssh-partner-folder.ts 205
- src/main/ssh-args.ts 183
- src/main/ssh-attention.ts 174
- src/main/ssh-line-buffer.ts 102
- src/main/ssh-remote-port.ts 57
- src/main/statusline-watcher.ts 818 (split, below)
- src/renderer/utils/imageTransfer.ts 55

### Moved, not deleted

`statusline-watcher.ts` (818 lines) became three files, each function moved whole: `src/main/session-signals/status-post.ts`
(232 lines: the post validation, `STATUS_STRING_MAX`, `statusPostUrl`), `src/main/session-signals/helper-status.ts` (399:
a helper tab's status, its `helperAccounts` and `tabCalls` stores) and `src/main/session-signals/status-file.ts` (196: the status file
and its watch). The terminal sentinel path of status ingest (`fromSessionId`) and the `remoteMcpPort` parameter went with the SSH path.
The contract's store keys and the provider-name ceilings moved with the files. The frozen text the update types to end a session
left under tmux moved to `src/main/upgrade/end-left-tmux.ts` earlier (beta.38) and is held by one digest in `end-left-tmux-parity.test.ts`.
`attention-source.ts` now holds the one attention vocabulary (the two lists merged).

### Baseline-pinned tests DELETED (test path is a key of `files` in docs/wp1/baseline-test-inventory.json)

28 files, 722 tests. Where each subject went:

- `tests/unit/end-remote-fallback-exec.test.ts` (170 lines, 9 tests): End of a left tmux session: now `remote-helper/index.ts` `endRemoteTmuxTab` over `upgrade/end-left-tmux.ts`, pinned by `tests/unit/main/end-remote-tmux-tab.test.ts`, `end-remote-helper-tab.test.ts`, `tests/unit/upgrade/end-left-tmux.test.ts` and `end-left-tmux-parity.test.ts` (its text held by one digest)
- `tests/unit/main/container-entry-shell-compat.test.ts` (156 lines, 0 tests): a HOST QUARANTINE test that ran the typed container entry command through real shells (it held no counted test); the typed command is deleted, the entry is a helper step
- `tests/unit/main/end-remote-detached-fallback.test.ts` (385 lines, 29 tests): End of a left tmux session: now `remote-helper/index.ts` `endRemoteTmuxTab` over `upgrade/end-left-tmux.ts`, pinned by `tests/unit/main/end-remote-tmux-tab.test.ts`, `end-remote-helper-tab.test.ts`, `tests/unit/upgrade/end-left-tmux.test.ts` and `end-left-tmux-parity.test.ts` (its text held by one digest)
- `tests/unit/main/ssh-end-remote-password.test.ts` (745 lines, 37 tests): End of a left tmux session: now `remote-helper/index.ts` `endRemoteTmuxTab` over `upgrade/end-left-tmux.ts`, pinned by `tests/unit/main/end-remote-tmux-tab.test.ts`, `end-remote-helper-tab.test.ts`, `tests/unit/upgrade/end-left-tmux.test.ts` and `end-left-tmux-parity.test.ts` (its text held by one digest)
- `tests/unit/main/ssh-liveness-r8.test.ts` (214 lines, 14 tests): the liveness probe (deleted)
- `tests/unit/main/ssh-liveness-tmux-candidates.test.ts` (62 lines, 4 tests): the liveness probe (deleted)
- `tests/unit/main/ssh-liveness.test.ts` (136 lines, 17 tests): the liveness probe (deleted)
- `tests/unit/pr600-r1-lifetime.test.ts` (338 lines, 17 tests): the SSH branch lifetime handling (deleted); the helper tab lifetime is pinned by `tests/unit/remote-helper/session.test.ts`
- `tests/unit/providers/claude/ssh-shim-account-delivery.test.ts` (298 lines, 5 tests): the shim account delivery (deleted); account sign-in on a machine goes through the helper
- `tests/unit/providers/claude/ssh-shim-claude-md.test.ts` (80 lines, 6 tests): the shim (deleted)
- `tests/unit/providers/claude/ssh-shim-mcp-port.test.ts` (65 lines, 7 tests): the shim MCP port (deleted); the helper `mcp` forward is pinned by `tests/unit/remote-helper/session.test.ts`
- `tests/unit/providers/claude/ssh-shim-runtime-harness.test.ts` (347 lines, 13 tests): the shim run in a real shell (deleted)
- `tests/unit/providers/claude/ssh-shim-tmux-statusline.test.ts` (189 lines, 18 tests): the shim status line under tmux (deleted)
- `tests/unit/providers/claude/ssh-shim.test.ts` (1070 lines, 74 tests): the shim builders (deleted); what the update still types to end a session is frozen in upgrade/end-left-tmux.ts and held by end-left-tmux-parity.test.ts
- `tests/unit/pty-manager-ssh-container-entry.test.ts` (1780 lines, 119 tests): the typed container entry of the SSH branch (deleted); the entry as a helper step is pinned by `tests/unit/remote-helper/container-entries.test.ts`, `container-exec.test.ts` and `container-script-sh.test.ts`
- `tests/unit/pty-manager-ssh-password-stage.test.ts` (213 lines, 12 tests): the typed password stage (deleted); the password sign-in is the helper askpass, pinned by `tests/unit/remote-helper/askpass.test.ts` and `ssh-exec-password.test.ts`
- `tests/unit/pty-manager-ssh-tmux.test.ts` (3021 lines, 143 tests): the PTY manager SSH branch (deleted); the helper start is pinned by `tests/unit/remote-helper/pty-manager-route.test.ts`, `saved-shape-map.test.ts` and `session.test.ts`
- `tests/unit/pty-manager-tmux-download.test.ts` (442 lines, 15 tests): the tmux fetch (deleted with `ssh-tmux-stage.ts`)
- `tests/unit/ssh-args.test.ts` (283 lines, 21 tests): the old ssh argv builder (deleted); the helper ssh argv is pinned by `tests/unit/remote-helper/ssh-exec.test.ts`
- `tests/unit/ssh-claude-env-mouse.test.ts` (95 lines, 3 tests): the old shim mouse setting (deleted)
- `tests/unit/ssh-mouse-parity.test.ts` (120 lines, 3 tests): the old shim mouse setting (deleted)
- `tests/unit/ssh-password-autotype.test.ts` (248 lines, 12 tests): the typed password (deleted); the same askpass tests
- `tests/unit/ssh-remote-port.test.ts` (46 lines, 5 tests): the reverse port picker (deleted)
- `tests/unit/ssh-spawn-callsite.test.ts` (131 lines, 4 tests): the SSH spawn call site (deleted); `tests/unit/remote-helper/pty-manager-route.test.ts`
- `tests/unit/ssh-tmux-push.test.ts` (643 lines, 46 tests): the tmux push (deleted); the frozen attach text lives in `remote-helper/tmux-reattach.ts`, pinned by `tests/unit/remote-helper/tmux-reattach.test.ts`
- `tests/unit/ssh-tmux-stage.test.ts` (363 lines, 27 tests): the tmux stage (deleted); the same attach text and tests
- `tests/unit/ssh-tmux.test.ts` (650 lines, 43 tests): the tmux launch ladder (deleted); the same attach text and tests
- `tests/unit/verify-release-parser.test.ts` (197 lines, 19 tests): the live phase parser of scripts/verify-release.mjs (deleted with the phase)

### Baseline-pinned tests EDITED so that test names are gone, renamed or added

The inventory pins `namesSha256` for each of these, so the gate will report each until the WP1 owner settles it; this PR does not edit the ledger, the manifest or the inventory.

- `tests/unit/container-command.test.ts`: 7 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/credential-file-mode-hardening.test.ts`: 6 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/main/check-detached-live-destination.test.ts`: 1 name(s) gone, 1 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/main/clipboard-file.test.ts`: 2 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/providers/claude/ui-detection.test.ts`: 16 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/providers/host-color-scheme.test.ts`: 4 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/providers/types.test.ts`: 1 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/pty-stale-data-generation-r9.test.ts`: 1 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/shared/app-knowledge.test.ts`: 17 name(s) gone, 7 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/shared/ssh-tmux-persistence.test.ts`: 4 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/spawn-model-flag-emission.test.ts`: 1 name(s) gone, 1 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/spawn-model-flag-versioned.test.ts`: 1 name(s) gone, 0 added (the subject was deleted code, or the sentence it pinned was rewritten)
- `tests/unit/status-post-url.test.ts`: 12 name(s) gone, 3 added (the subject was deleted code, or the sentence it pinned was rewritten)

Baseline-pinned files edited with NO name change (names verified equal by title extraction): account-usage-live-open, ansi-strip, conductor-secret-rotation,
per-session-settings-statusline, pty-handlers-sessionid, pty-spawn-waits-for-refresh, statusline-watcher-cleanup, pr600-r3-fresh-wait, preload-on-channel,
pty-shell-only-profile-hold, keyboard-glyph-capture, keyboard-tab-cycle, the renderer statusline banner test, status-ingest, statusline-sentinel-sanitiser, statusline-usage-sink.
Several of these are HOST QUARANTINE files, edited without being run here (CI runs them).

### Test files deleted that the inventory does not pin

- `tests/live/ssh-multisession-repro.live.ts` (143 lines)
- `tests/live/ssh-multisession.live.ts` (94 lines)
- `tests/live/ssh-statusline-185.live.ts` (109 lines)
- `tests/live/ssh-statusline-docker.live.ts` (397 lines)
- `tests/live/ssh-statusline-mac.live.ts` (35 lines)
- `tests/live/ssh-statusline-pi.live.ts` (72 lines)
- `tests/live/ssh-statusline-rocky.live.ts` (96 lines)
- `tests/live/ssh-statusline-windows.live.ts` (28 lines)
- `tests/live/statusline-harness.ts` (279 lines)
- `tests/unit/main/clipboard-fetch-file.test.ts` (95 lines)
- `tests/unit/main/clipboard-file-copy.test.ts` (206 lines)
- `tests/unit/main/live-harness-data-dir.test.ts`
- `tests/unit/main/pty-session-name-ssh.test.ts` (123 lines)
- `tests/unit/main/pty-ssh-attention-switch.test.ts` (108 lines)
- `tests/unit/main/pty-ssh-color-query-passthrough.test.ts` (80 lines)
- `tests/unit/main/pty-ssh-continue-order.test.ts` (182 lines)
- `tests/unit/main/pty-ssh-credential-form.test.ts` (80 lines)
- `tests/unit/main/pty-ssh-io-guard.test.ts` (120 lines)
- `tests/unit/main/pty-ssh-partner-folder.test.ts` (847 lines)
- `tests/unit/main/pty-ssh-terminal-only.test.ts` (708 lines)
- `tests/unit/main/pty-ssh-tools-switch-checked.test.ts` (135 lines)
- `tests/unit/main/remote-os-windows-machine.test.ts` (moved: door case already in pty-handlers-remote-os lines)
- `tests/unit/main/session-input-ssh.test.ts` (124 lines)
- `tests/unit/main/ssh-attention-terminal.test.ts` (207 lines)
- `tests/unit/main/ssh-attention.test.ts` (174 lines)
- `tests/unit/main/ssh-end-remote-shell-compat.test.ts` (220 lines)
- `tests/unit/main/ssh-end-remote-stdin-eof.test.ts` (170 lines)
- `tests/unit/main/ssh-remote-equals-words.test.ts` (403 lines)
- `tests/unit/main/ssh-restart-end-marks-restart.test.ts` (189 lines)
- `tests/unit/main/ssh-sentinel-chunking.test.ts` (399 lines)
- `tests/unit/main/ssh-start-refusal-mcp-record.test.ts` (146 lines)
- `tests/unit/main/windows-powershell-module-qualified.test.ts` (258 lines)
- `tests/unit/providers/claude/ssh-attention-remote.test.ts` (977 lines)
- `tests/unit/providers/claude/ssh-end-sudo-probe.test.ts` (191 lines)
- `tests/unit/providers/claude/ssh-shim-session-name.test.ts` (240 lines)
- `tests/unit/providers/claude/ssh-shim-user-settings.test.ts` (1131 lines)
- `tests/unit/providers/claude/ssh-shim-windows-cleanup.test.ts` (85 lines)
- `tests/unit/pty-close-remote-cleanup.test.ts` (438 lines)
- `tests/unit/pty-end-remote-windows.test.ts` (108 lines)
- `tests/unit/remote-helper/old-path-seam.ts`
- `tests/unit/renderer/image-transfer-fetch-request.test.ts` (104 lines)
- `tests/unit/test-isolation/live-harness-folders.test.ts` (68 lines)

- `tests/unit/ssh-spawn-records-mcp-credential.test.ts` (86 lines, 2 tests; HOST QUARANTINE; found red by the first CI run, below): it drove the deleted SSH branch of `spawnPty` to see the credential recorded before ssh started; there is no ssh start and no reverse tunnel now. Its allowlist entry in `tests/unit/meta/host-quarantine-allowlist.json` is removed.

New test files: `tests/unit/main/attention-vocabulary.test.ts` (the merged vocabulary), `tests/unit/main/clipboard-file-paths.test.ts`
(what stays of the clipboard file reader), `tests/unit/main/e2e-data-dir-isolation.test.ts` (the data-dir mechanism that the live harness shared).
The end-left-tmux parity test was rewritten around one sha256 of the matrix it used to walk against the deleted builders.

### First CI run (tip d9517b654): two quarantined test files edited blind were red, and the WP1 gate

- `tests/unit/providers/provider-entry-routing.test.ts`: the per-session settings writer test pinned the old four-argument call of `statusPostUrl`; it now pins `[sessionId, port, true]`.
- `tests/unit/ssh-spawn-records-mcp-credential.test.ts`: deleted (above).
- `tests/wp1/legacy-codex-gate.test.ts` (3 tests) is red on both Windows part 4 legs, as on this PC: manifest drift, evidence paths of deleted files, and 22 baseline test files removed without a mapping. The orchestrator settles WP1.

### CI workflow

- The `ssh-smoke` job (SSH multi-session smoke, #24) is removed from `.github/workflows/ci.yml`: it proved the per-session reverse-tunnel ports coexist, ran `tests/live/ssh-multisession.live.ts` (deleted in the third commit) against an ephemeral localhost sshd, and would have failed on every pull request once the pack was gone. It was not a required check: the three branch rulesets (`protect-beta`, `protect-main`, `protect-release-lines`) require only `Test (windows-2025)` and `Test (macos-latest)`, read with `gh api` on 2026-12-17. `ci-cadence.test.ts` no longer expects it, and two comments that named it are reworded. It ran on pull request and push events only, so the dispatched runs below show it as skipped.

### Designs dropped (fewer parts to maintain)

- `sessionUnderTmux` as a refusal reason (nothing starts tmux for a tab).
- `usualPathRefusal` and `usualPathUserRefusal` mirrors and the old setup-line and partner-folder gates.
- The `P6` ledger cell for remote kinds.
- `SshCapableProvider` and `isSshCapable`.
- The `remoteMcpPort` parameter of `statusPostUrl` (now three arguments) and the terminal sentinel path of status ingest.
- The fetch outcome of the paste answer, the fetch file list and its quit-time cleanup, `tempPictureName`, and the Host screenshots switch and row.
- The live phase of `scripts/verify-release.mjs`, and the `test:live:ssh` and `verify:release:full` scripts.
- A second attention vocabulary (merged into `attention-source.ts`).
- `sentence` plumbing in the renderer paste answer.

The three manual SSH flow actions (`SSH_RUN_POST_COMMAND`, `SSH_LAUNCH_CLAUDE`, `SSH_SKIP`) stay as validated no-op channels so the preload is untouched.

### Mutants (each turns a named test red)

The four mutants the brief asks for are recorded in the PR text with their red lines (run on the final tip, then reverted).

### User-facing surfaces

- Changelog: a new `2.1.3-beta.40` entry (one warning: the Host screenshots switch is gone; three lines); `CHANGELOG.md` regenerated by `npm run changelog`.
- `src/shared/app-knowledge.ts`: the old setup paragraphs removed (the remote attention hook, what a setup did to settings.json and .claude.json, the partner's typed cd and its known issues, project hooks merged on an SSH host, tmux scrollback, hosts with no tmux copy, Terminal only types its command at a first prompt); the sentences about the partner, the Terminal only tab, SSH Persistent, the account login and the Remote card rewritten for the helper. History rows of older releases are untouched.
- `src/renderer/tips-library.ts`: the partner tip, Remote Attention, Terminal only over SSH. `src/renderer/training-steps.ts`: the Combined Mode card. Host screenshots and reverse tunnel lines were done in the C4 commit.
- `README.md`, `docs/USER_GUIDE.md`, `AGENTS.md` (the SSH sessions line and the retired matrix line; the sentence `pr-numbers.test.ts` pins is kept), `CONTRIBUTING.md`, `docs/remote/helper-threat-model.md` (an as-built note and the usual-path wording), `docs/remote/helper-protocol.md` (two file names).
- ADR-058 new; as-built lines on ADR-030 (D14, D15), ADR-046 (item 6 done), ADR-047 (consequences) and ADR-050 (consequences).
- Needed nothing: the guided tour and Feature Guide cards (no card names the old path), the in-app Machines page text, `docs/dev-alongside-prod.md`, `docs/session-isolation.md`, `.claude/skills/adversarial-review/SKILL.md` (its retired-matrix line stays true).

### ADR-009 note

No adversarial pass is run in a beta; this is the note. Paths in the table that this PR touches, and how:

- **PTY and remote launch construction.** The SSH branch of `pty-manager.ts`, `ssh-args.ts`, the typed launch, setup and password lines, the tmux ladder and the container entry composition for the old path are DELETED. `container-command.ts` loses `composeContainerEntryCommand` and the entry sentinels (its only caller was the SSH branch). No argv builder is added or widened; the helper start (`remote-helper/`) is not changed.
- **Credential code.** The typed saved-password stage and the shim credential files (`ccc-attn-<session>.key`) are deleted; nothing reads or writes a credential in a new place. `credential-file-mode-hardening.test.ts` loses the shim setup describe.
- **The Conductor MCP server.** `fetch_host_screenshot` is deleted with its switch row, and the reverse tunnel's status post is removed (`statusPostUrl` takes three arguments). The server's one tool wrapper and the remote tool list (`remote-tools.ts`) lose one row each; no tool is added and none is widened. A remote tab reaches the server through the helper's `mcp` forward only.
- **IPC.** The paste answer's fetch outcome is removed from the type and the handlers. No channel is added or renamed; three SSH flow channels stay and are validated no-ops.
- **Not touched:** `webPreferences`, the updater's verification path, runtime dependency majors.

Owner-question defaults taken: the live SSH matrix packs and harness are deleted (the matrix is retired, owner 2026-11-22); a saved `hostTransfer` stays in the file and is read by nothing; old configs are never rewritten.

### Left for later runs

- The renderer's SSH flow overlay (`SshFlowOverlay.tsx`), `ssh-entry.ts`, the renderer's tmux persistence vocabulary (`shared/ssh-tmux-persistence.ts`) and the tmux wheel scroll (`tmuxWheelScroll.ts`) are now unreachable or inert UI.
- The `restartControl` `ssh-tmux` kind, `SshEndRemoteOutcome` (including `container-needs-sudo`), the preload's `ssh.runPostCommand`, `launchClaude` and `skip`, and the `tmuxWrapped: () => false` port of `session-input`.
- `ansi-strip.ts` (still imported by the bundled ConPTY early-exit watch), `ssh-program.ts` and `usualPathUserNameProblem` stay.
- `scripts/fleet-matrix.mjs`, `tests/live/seed-matrix-configs.mjs`, `master-connectivity-cases.csv` (read by `saved-shape-map.test.ts`), `fleet.example.json` and `hosts.example.json` still name the retired packs.
- The Feature Guide entries about tmux scrollback were removed as describing a tmux the app no longer starts; a tab attached to a session an older version left under tmux still carries the frozen wheel bindings (`tmux-reattach.ts`), which this PR could not try.
- The header of the third commit is 140 characters (over the 120 the hook allows): it went in because the commit was not gated on commitlint; only the PR title is checked in CI.
