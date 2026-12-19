## 2026-12-17 -- LEG39 PR 6: the old SSH path is deleted, and the update keeps reading every old field (beta.40)

Lane LEG39, PR 6 of the legacy removal (the deletion), on branch `chore/b40-delete-old-ssh`, based on `2b98d50bd`.
Ships in 2.1.3-beta.40. After PR 1 to 5 every remote tab goes through the session helper and `REMOTE_NOT_YET`
is empty (pinned empty by `saved-shape-map.test.ts`); this PR deletes the code and the tests that kept the old
path alive. The decision and what was not chosen: ADR-059. Citations are by name, not by line.

### The NOT-YET list

Before: empty (verified empty on the base). After: empty. No key was added or lifted here; nothing starts on the old path
because the old path is gone, not because a rule sends a tab elsewhere.

### Commits (the build)

- 60e24c339 refactor(ssh): a remote tab starts only through the session helper; delete the old SSH start path in pty-manager
- 867b1ec1f refactor(session-signals): split statusline-watcher.ts into the status post, the helper tab's status and the status file
- f766d4f2d refactor(ssh): delete providers/claude/ssh-shim.ts, the old remote status line and setup builders
- e5ed5fe52 refactor(ssh): delete the old tmux ladder, the liveness probe and the sentinel parsers
- 7be71104e refactor(ssh): delete the old SSH argv builder, the tunnel port, the line buffers, the partner folder step and the remote attention sentinel
- ecf9a42dd refactor(mcp): delete the host fetch tool, its switch and the paste route's fetch answer
- 0e6a8f31d chore(tests): delete the retired live SSH statusline packs, their harness and the gate's live phase
- (the last build commit) docs, Feature Guide, tips, training steps, README, user guide, changelog, ADR-059 and this fragment

### Commits (review round 1: ten findings, one round, on top of 84d13c1e3)

- 63d65652f fix(ssh): remove on a left tmux card ends its session; liveness asks tmux too; drop dead tmuxConfigId (findings 1, 2, 3)
- c945a9f89 fix(copy): the SSH Persistent tip and chip title no longer say a new start runs in tmux (finding 5)
- 0657d3da5 docs(ssh): comments and docs stop describing the deleted SSH path as live (findings 6, 7: comments only)
- 3db9c7c1e docs(security): the threat model and the beta.40 warning say what the deleted host screenshot tool did (finding 4)
- 96a8859ab chore(ssh): tidy the mechanical-edit leftovers; the contract note says restoredTabs and lastPath stay (findings 10, 7)
- 1c0844737 docs(ssh): correct the PR 6 fragment and the ADR after review (findings 7, 9)

Finding 8 (row E4, "kept through a quit", of the Windows remote helper e2e job failed once on run 50013258350: the Resume click hung 30 seconds): it was not called a flake on one pass. The same workflow with the same inputs was dispatched once more on 1c0844737 (run 50026224287, attempt 1): Remote helper e2e on windows-x64 passed, E4 included.

### Commits (review round 2: the recheck and the escalated review of round 1's fix, on top of 1c0844737)

- 722d15b09 fix(ssh): the left-session liveness asks the helper only, so no tmux id is read as gone
- 45b2c5b42 docs(ssh): the tabsRestored comments no longer say main reads a config id
- 220b450de docs(adr): renumber this lane's ADR from 058 to 059
- 3683a954e docs(ssh): comments stop saying the resume check runs tmux ls over its own ssh
- (this commit) the fragment and ADR-059 corrected for round 2

Two MAJOR findings, both from round 1's liveness half (its End half stood). The escalated review ruled that the probe is DELETED, not repaired:

1. The probe printed a "checked" mark as soon as `tmux -V` ran, read any `has-session` failure as "not running" (stderr discarded), and stopped at the first location that answered. A tmux that could not reach its server (a protocol mismatch, a socket permission error), or a PATH tmux with no server while another location held the session, gave "verified, none run", and the renderer then deleted the card of a session that still ran. `src/main/upgrade/end-left-tmux.ts` is the base's file again in code (comment edits only); `remoteTmuxLiveness` and `liveTmuxSessions` are gone.
2. The probe went through the End's exec, which takes the sign-in's `retry` (the user's press): it forgets a refused saved password, opens the asking window (a dialog on a window focus, with no press) and clears how the last ssh signed in. With the probe gone every caller of that exec is a press (the class sweep below). `execEnd` is unchanged.

`ssh:checkDetachedLive` now answers: no id, verified and empty; ids with none the helper keeps, 'unverified' with nothing asked; otherwise list mode is asked for the kept ids only, 'unverified' if it did not answer, else 'verified' with the ids it names plus every other id. A session left under tmux is never asked after, so it is never read as gone.

Class sweeps (by reading and `git grep`, none by running anything on a host):

- Callers of the ender's one exec (`execEnd`, which takes `retry`): `endLeftTmux` (the update page's End, `ipc/upgrade-move-handlers.ts`) and `endTmuxSession`, whose one caller is `endTmuxOf` in `remote-helper/index.ts`. `endTmuxOf` is reached by the Under tmux tab's End (`ssh:endRemote`, from the dialog or the toast), by a Restart's End (`endUnderTmuxAtRestart`) and by Remove on a left card (`endLeftTmuxSession`). Each is a press. No check runs it. Main holds it to that: Remove needs the app's own record of that session left running on that machine, and a saved password the machine refused is tried again at the first End of a session in a run only (`endsAsked`).
- Every `signIn.retry` caller in `src/`: `machines.ts` (Add, Check, Connect), `remote-helper/index.ts` (`retryPressOn`, a helper update's Retry) and the ender: all presses.
- Every place that asks tmux whether a session runs (`has-session`, `tmux ls`): only the re-attach's attach line in `remote-helper/tmux-reattach.ts` is code (a start; a miss starts the tab new, by design). Six comments still said the resume check runs `tmux ls` over its own ssh and were reworded: `host-ping.ts`, `hostReachability.ts`, `livenessStore.ts`, `detachedRemotesLiveness.ts`, `ipc-channels.ts` and the `DetachedRemoteLiveness` doc in `types.ts`.
- Statements that main reads a restored tab's config id: `src/preload/index.ts` and `src/renderer/types/electron.d.ts` (reworded). The other mentions (`pty-handlers.ts`, `session-persistence.ts`, `ipc-channels.ts`) are dated history, and the strict schema, pinned by `pty-kept-tab-signals.test.ts`, refuses the field.
- Records that described the probe: this fragment (the ADR-009 note and the mutants), ADR-059 (decisions 4 and 7) and the headers of `check-detached-live-helper.test.ts` and `tmux-left-sessions.test.ts`; all rewritten.

### Numbers, before and after

| What | Before | After |
| --- | --- | --- |
| `src/main/pty-manager.ts` lines (`PTY_MANAGER_LINE_CAP`) | 6,595 | 2,519 |
| Session contract `notHeld` (`tests/wp1/session-contract.json`) | 132 | 122 (at the merged tree 131 to 121: the aggregate had already taken one off) |
| Session contract `fixedRows` | 51 | 41 |
| Teardown ledger RATCHET (module stores of `pty-manager.ts`) | 10 | 2 |
| Provider-name ceilings: comparisons / re-derivations / lookups | 218 / 81 / 18 | 216 / 79 / 16 |
| Source files deleted | | 14 (5,590 lines at the base; 818 of them moved, below) |
| Test files deleted | | 70 (28 pinned by the baseline inventory, 42 not) |
| Whole PR against the base (`git diff --shortstat 2b98d50bd 3683a954e`, the tip before this fragment's own edit) | | 3,851 insertions and 38,127 deletions in 375 files |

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

28 files. The inventory (head 6bafcc33, older than this lane's base) pins 703 tests in them; the same files at the lane base declare 773 (counted by parsing each file; a table of literals under `it.each` is expanded, and three tables, in `ssh-args`, `ssh-password-autotype` and `ssh-tmux-push`, are not, so those three counts are a floor). Each bullet gives its lines, the tests it declares at the base and the count the inventory pins. Where each subject went:

- `tests/unit/end-remote-fallback-exec.test.ts` (170 lines, 9 tests at the base, 8 in the inventory): End of a left tmux session: now `remote-helper/index.ts` `endRemoteTmuxTab` over `upgrade/end-left-tmux.ts`, pinned by `tests/unit/main/end-remote-tmux-tab.test.ts`, `end-remote-helper-tab.test.ts`, `tests/unit/upgrade/end-left-tmux.test.ts` and `end-left-tmux-parity.test.ts` (its text held by one digest)
- `tests/unit/main/container-entry-shell-compat.test.ts` (156 lines, 6 tests at the base, 16 in the inventory): a HOST QUARANTINE test that ran the typed container entry command through real shells (6 declarations, 16 with its loops); the typed command is deleted, the entry is a helper step
- `tests/unit/main/end-remote-detached-fallback.test.ts` (385 lines, 29 tests at the base, 21 in the inventory): End of a session left under tmux with NO tab open (the Remote Resumable card's Remove): now `remote-helper/index.ts` `endLeftTmuxSession` over `upgrade/end-left-tmux.ts` `endTmuxSession`, reached by `ssh:endRemote` after the open-tab question, pinned by `tests/unit/remote-helper/tmux-left-sessions.test.ts` (the machine, the exec) and `tests/unit/main/end-remote-helper-tab.test.ts` (the handler: ended, no record, destination moved, machine not added, failed), with the notice in `tests/unit/renderer/ssh-end-notice.test.tsx` and `remote-resumable-section.test.tsx`; the open-tab End stays pinned by `end-remote-tmux-tab.test.ts`, and the text the ender types by `end-left-tmux.test.ts` and `end-left-tmux-parity.test.ts` (held by one digest)
- `tests/unit/main/ssh-end-remote-password.test.ts` (745 lines, 37 tests at the base, 23 in the inventory): End of a left tmux session: now `remote-helper/index.ts` `endRemoteTmuxTab` over `upgrade/end-left-tmux.ts`, pinned by `tests/unit/main/end-remote-tmux-tab.test.ts`, `end-remote-helper-tab.test.ts`, `tests/unit/upgrade/end-left-tmux.test.ts` and `end-left-tmux-parity.test.ts` (its text held by one digest)
- `tests/unit/main/ssh-liveness-r8.test.ts` (214 lines, 14 tests at the base, 16 in the inventory): the liveness probe (deleted)
- `tests/unit/main/ssh-liveness-tmux-candidates.test.ts` (62 lines, 4 tests at the base, 4 in the inventory): the liveness probe (deleted)
- `tests/unit/main/ssh-liveness.test.ts` (136 lines, 17 tests at the base, 17 in the inventory): the liveness probe (deleted)
- `tests/unit/pr600-r1-lifetime.test.ts` (338 lines, 17 tests at the base, 17 in the inventory): the SSH branch lifetime handling (deleted); the helper tab lifetime is pinned by `tests/unit/remote-helper/session.test.ts`
- `tests/unit/providers/claude/ssh-shim-account-delivery.test.ts` (298 lines, 5 tests at the base, 4 in the inventory): the shim account delivery (deleted); account sign-in on a machine goes through the helper
- `tests/unit/providers/claude/ssh-shim-claude-md.test.ts` (80 lines, 6 tests at the base, 3 in the inventory): the shim (deleted)
- `tests/unit/providers/claude/ssh-shim-mcp-port.test.ts` (65 lines, 7 tests at the base, 7 in the inventory): the shim MCP port (deleted); the helper `mcp` forward is pinned by `tests/unit/remote-helper/session.test.ts`
- `tests/unit/providers/claude/ssh-shim-runtime-harness.test.ts` (347 lines, 13 tests at the base, 13 in the inventory): the shim run in a real shell (deleted)
- `tests/unit/providers/claude/ssh-shim-tmux-statusline.test.ts` (189 lines, 18 tests at the base, 18 in the inventory): the shim status line under tmux (deleted)
- `tests/unit/providers/claude/ssh-shim.test.ts` (1070 lines, 101 tests at the base, 88 in the inventory): the shim builders (deleted); what the update still types to end a session is frozen in upgrade/end-left-tmux.ts and held by end-left-tmux-parity.test.ts
- `tests/unit/pty-manager-ssh-container-entry.test.ts` (1780 lines, 119 tests at the base, 119 in the inventory): the typed container entry of the SSH branch (deleted); the entry as a helper step is pinned by `tests/unit/remote-helper/container-entries.test.ts`, `container-exec.test.ts` and `container-script-sh.test.ts`
- `tests/unit/pty-manager-ssh-password-stage.test.ts` (213 lines, 12 tests at the base, 11 in the inventory): the typed password stage (deleted); the password sign-in is the helper askpass, pinned by `tests/unit/remote-helper/askpass.test.ts` and `ssh-exec-password.test.ts`
- `tests/unit/pty-manager-ssh-tmux.test.ts` (3021 lines, 143 tests at the base, 136 in the inventory): the PTY manager SSH branch (deleted); the helper start is pinned by `tests/unit/remote-helper/pty-manager-route.test.ts`, `saved-shape-map.test.ts` and `session.test.ts`
- `tests/unit/pty-manager-tmux-download.test.ts` (442 lines, 15 tests at the base, 15 in the inventory): the tmux fetch (deleted with `ssh-tmux-stage.ts`)
- `tests/unit/ssh-args.test.ts` (283 lines, at least 35 tests at the base, 26 in the inventory): the old ssh argv builder (deleted); the helper ssh argv is pinned by `tests/unit/remote-helper/ssh-exec.test.ts`
- `tests/unit/ssh-claude-env-mouse.test.ts` (95 lines, 3 tests at the base, 3 in the inventory): the old shim mouse setting (deleted)
- `tests/unit/ssh-mouse-parity.test.ts` (120 lines, 3 tests at the base, 3 in the inventory): the old shim mouse setting (deleted)
- `tests/unit/ssh-password-autotype.test.ts` (248 lines, at least 16 tests at the base, 17 in the inventory): the typed password (deleted); the same askpass tests
- `tests/unit/ssh-remote-port.test.ts` (46 lines, 5 tests at the base, 5 in the inventory): the reverse port picker (deleted)
- `tests/unit/ssh-spawn-callsite.test.ts` (131 lines, 4 tests at the base, 3 in the inventory): the SSH spawn call site (deleted); `tests/unit/remote-helper/pty-manager-route.test.ts`
- `tests/unit/ssh-tmux-push.test.ts` (643 lines, at least 46 tests at the base, 45 in the inventory): the tmux push (deleted); the frozen attach text lives in `remote-helper/tmux-reattach.ts`, pinned by `tests/unit/remote-helper/tmux-reattach.test.ts`
- `tests/unit/ssh-tmux-stage.test.ts` (363 lines, 27 tests at the base, 27 in the inventory): the tmux stage (deleted); the same attach text and tests
- `tests/unit/ssh-tmux.test.ts` (650 lines, 43 tests at the base, 26 in the inventory): the tmux launch ladder (deleted); the same attach text and tests
- `tests/unit/verify-release-parser.test.ts` (197 lines, 19 tests at the base, 12 in the inventory): the live phase parser of scripts/verify-release.mjs (deleted with the phase)

### Baseline-pinned tests EDITED so that test names are gone, renamed or added

The inventory pins `namesSha256` for each of these; the WP1 ledger, settled after the second review round, carries a mapping for each, and the inventory is not edited. The counts are test declarations, derived in review round 2 by parsing each file at the base (2b98d50bd) and at the tip (`it.each` over a table of literals expanded). The build's counts had counted a removed `describe` block as a name, so eight were one or two too high; they are corrected here. Where each rule lives now:

- `tests/unit/container-command.test.ts`: 6 gone, 0 added: the `composeContainerEntryCommand` sentinel tests. The typed container entry is deleted; the entry is a helper step, pinned by `tests/unit/remote-helper/container-entries.test.ts`, `container-exec.test.ts` and `container-script-sh.test.ts`.
- `tests/unit/credential-file-mode-hardening.test.ts`: 5 gone, 0 added: the "ssh-shim remote setup script" modes (the remote `~/.claude` folder, `~/.claude.json`, the trust mark, the mcp token file, the per-session settings). The shim that wrote them is deleted; the app writes none of those files on a host now.
- `tests/unit/main/check-detached-live-destination.test.ts`: 1 gone, 1 added: the test of a session the registry does not know. It said "is probed as before (the config-only rule)"; it now says "is unverified, and nothing is probed (the helper keeps no entry of it)". The rule is `ssh:checkDetachedLive` in `ipc/pty-handlers.ts`: only a helper-kept id is asked, pinned here and by `tests/unit/main/check-detached-live-helper.test.ts`.
- `tests/unit/main/clipboard-file.test.ts`: 1 gone, 0 added: `mimeForImage maps the allowed extensions case-insensitively`. `mimeForImage` was used only by the host screenshot tool, deleted with it.
- `tests/unit/providers/claude/ui-detection.test.ts`: 14 gone, 0 added: `lastPromptLineForClaude` (9) and `looksLikeShellPromptTail` (5), deleted with the SSH branch, their only callers.
- `tests/unit/providers/host-color-scheme.test.ts`: 3 gone, 0 added: `colorFgBgEnvToken`'s remote launch-line forms (POSIX, Windows cmd, under the tmux wrap). The typed launch line is deleted; the helper start sets the environment itself.
- `tests/unit/providers/types.test.ts`: 1 gone, 0 added: `SshCapableProvider extends SessionProvider with SSH methods`; the type is deleted.
- `tests/unit/pty-stale-data-generation-r9.test.ts`: 1 gone, 0 added: the SSH branch's stale-data guard, deleted with the branch.
- `tests/unit/renderer/remote-resumable-section.test.tsx`: 0 gone, 3 added: an End that answered failed or no-target raises the notice and the card goes (two rows of one `it.each`); an End that completed raises nothing (review round 1).
- `tests/unit/renderer/session-persistence-restore.test.ts`: 2 gone, 1 added: the `tmuxConfigId` test is renamed to the id-only one, and the test of a restored SSH Persistent tab of the second harness naming no config is deleted, its subject being gone (review round 1).
- `tests/unit/shared/app-knowledge.test.ts`: 16 gone, 6 added: each gone test pinned a Feature Guide or known-issues sentence about the old setup (the partner's typed folder line and its known issues, the remote project hooks merge, tmux scrollback and the fetched tmux, the shim's settings and config-file edits, where the Host screenshots switch is); the six added rows pin the rewritten sentences and that none of the old ones is in any entry. At the merged tree the file carries the lane's pins as one describe of three tests ("2.1.3-beta.40: the Feature Guide holds no word of the old SSH start"), not six rows, and the guide text is the aggregate's, with the lane's rewrites put into it.
- `tests/unit/shared/ssh-tmux-persistence.test.ts`: 3 gone, 0 added: `resolveRunningClaudeInfo`, which fed the old path's `writeClaudeCmd`; deleted with it.
- `tests/unit/spawn-model-flag-emission.test.ts`: 1 gone, 1 added: the test that `pty-manager.ts` routes the model through `modelFlag` is renamed "the one launch site still routes the model through modelFlag".
- `tests/unit/spawn-model-flag-versioned.test.ts`: 1 gone, 0 added: the old cmd.exe Windows-remote branch is still double-quoted; the branch is deleted.
- `tests/unit/status-post-url.test.ts`: 11 gone, 3 added: seven "setup script plumbing" tests of the shim (deleted) and four `statusPostUrl` tests of the reverse-tunnel form; the three added pin the three-argument `statusPostUrl` (the local MCP port, bound to the session id and token; empty when the MCP is off or excluded).

Baseline-pinned files edited with NO name change (names verified equal by parsing the file at the base and at the tip): account-usage-live-open, ansi-strip, conductor-secret-rotation,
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
- `tests/unit/main/pty-ssh-io-guard.test.ts` (120 lines; one of its two groups is kept, below)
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

### Two checks of live code that went with the old path, put back

Found while the WP1 ledger was settled, after the second review round: two deleted test files also held code that stays.

- `tests/unit/main/windows-powershell-module-qualified.test.ts`: the Claude Code launch line on Windows, a terminal tab's folder change, the owner-only scripts, the profile lookup, the Codex process table query, the Vision browser's three scripts and the registry PATH script each name every cmdlet with its module, so Windows PowerShell 5.1 does not search every module first (21.6 to 27.4 s in the beta.20 runs). It is back, without its cases on the old path's Windows setup lines.
- `tests/unit/main/deferred-spawn-failure-line.test.ts`: the reason a deferred start failed reaches the window and is neither counted nor fed to the Watchdog. Kept from `pty-ssh-io-guard.test.ts`.

Each fails against its mutant: `Set-Location` named bare turns 22 of 33 cases red; the reason line sent without `MAIN_LINE` turns the other one red. How the rest was checked: for each of the 69 deleted test files, the source it imported that still exists; and every exported name a test used at the base, that still exists, and that no test uses at the tip. Four names besides these two's are left on that list, each reached through code other tests run (`CONTAINER_NAME_RE`, `windowsOpensShell`, `postCommandOpensOn`, `SSH_PERSISTENCE_PROBE_NONE`).

### First CI run (tip d9517b654): two quarantined test files edited blind were red, and the WP1 gate

- `tests/unit/providers/provider-entry-routing.test.ts`: the per-session settings writer test pinned the old four-argument call of `statusPostUrl`; it now pins `[sessionId, port, true]`.
- `tests/unit/ssh-spawn-records-mcp-credential.test.ts`: deleted (above).
- `tests/wp1/legacy-codex-gate.test.ts` (3 tests) is red on both Windows part 4 legs, as on this PC: manifest drift, evidence paths of deleted files, and 22 baseline test files removed without a mapping. The orchestrator settled WP1 after the second review round.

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

The three manual SSH flow actions (`SSH_FLOW_RUN_POSTCOMMAND`, `SSH_FLOW_LAUNCH_CLAUDE`, `SSH_FLOW_SKIP`) stay as validated no-op channels, so no preload channel is added, renamed or removed. `src/preload/index.ts` does change: the constant `REMOTE_USUAL_PATH_NOTE_MAX` is renamed `REMOTE_ROUTE_NOTE_MAX`, the `tabsRestored` type loses its unread `tmuxConfigId`, and two comments are reworded.

### Kept on purpose

- `restoredTabs` and `lastPath`'s tmux value in `remote-helper/index.ts` (the contract note said they go in beta.39): the re-attach to a session an older version left under tmux reads `lastPath`, and `restoredUnmarked` reads `restoredTabs`. They go with the re-attach, not before.
- The tmux titles in `Badges.tsx` and `SessionHeader.tsx`: they are true for an Under tmux tab and for a session an older build left under tmux; only the "either" chip title, which described a NEW start, changed.
- `src/main/upgrade/end-left-tmux.ts`: every frozen builder is unchanged and held by the same digest, and the file's code is the base's byte for byte; only its header comment changed (a probe added in review round 1 was deleted in round 2).

### Mutants (each turns a named test red)

Each applied alone, the named test run alone, then reverted (the mutated line searched for afterwards: none left).

The builder's four (run by the builder, as it reported them):

1. An import of a deleted module added to `src/main/upgrade/end-left-tmux.ts` (`import '../ssh-tmux'`): RED `tests/unit/architecture/old-data-imports.test.ts` > "the old-data code imports only its closed list > src/main/upgrade/end-left-tmux.ts" (1 failed, 7 passed; expected 7 entries to equal 6). That test file is unchanged by this PR.
2. A field the update reads dropped from `old-data.ts` (`connection: v.detachable === false ? 'ssh' : 'persistent'` made the constant `'persistent'`): RED `tests/unit/upgrade/old-data-reader.test.ts` ("a Standard key config: every field", "an absent detachable reads SSH Persistent...", "every SSH config of the seed is its shape on its machine"), on both the stable-2.1.2 and the beta-latest seeds.
3. A reason key with no rule (`notYetShape: { class: 'refused' }` added to `REMOTE_ROUTE_REASONS` in `src/shared/remote-machines.ts`): RED `tests/unit/remote-helper/route-states.test.ts` ("the map is closed over the reason keys, both ways" and six more: state wording, action wording, class states, terminal line).
4. A deleted store kept in the ledger count (`const sshFlows = new Map<string, number>()` added to `pty-manager.ts`): RED `tests/unit/sessions/teardown-ledger.test.ts` "exactly 2, and every one is a fact of the ledger" (expected 3 to be 2). The session-contract lock stayed green on this one.

Review round 1 (the tip after the build, each against the test named; 8, 9, 11 and 12 are withdrawn, below):

5. `ssh:endRemote` answers `no-target` for the card's Remove (the review's finding): RED `end-remote-helper-tab.test.ts` 5 of 10 (ended through the ender with the exact target; failed and no-target pass through; default port; no registry entry, which then still ended and is refused since the pass's fixes; destination moved).
6. The #54 guard dropped from End: RED `end-remote-helper-tab.test.ts` "the config now reaches a different destination than the session was left on (#54)..." (expected `no-target`, got `completed`).
7. A tab the helper runs also ended through its config: RED `end-remote-helper-tab.test.ts` "a tab the helper runs: no target, no second way into the container by name...".
8. (withdrawn in review round 2: it was against the tmux probe, which was deleted.)
9. (withdrawn in review round 2: it was against the tmux probe, which was deleted.)
10. The machine check dropped from `endLeftTmuxSession` (a Windows machine would still exec): RED `tmux-left-sessions.test.ts` "a Windows machine has no tmux: no-target and no exec".
11. (withdrawn in review round 2: it was against the tmux probe, which was deleted.)
12. (withdrawn in review round 2: it was against the tmux probe, which was deleted.)
13. Remove not handing the card's machine to the End report: RED `remote-resumable-section.test.tsx` 2 tests (failed, no-target raise the notice).
14. The tmux notice raised for an End that named no left-running session: RED `ssh-end-notice.test.tsx` 2 tests.
15. The tmux notice built with the sudo paragraph: RED `ssh-end-notice.test.tsx` "the dialog says the card is gone and the session may still run, shows the command, and has no sudo paragraph".
16. `tmuxConfigId` accepted again by the payload schema: RED `pty-kept-tab-signals.test.ts` "a restored SSH tab names nothing but its id...".
17. The renderer naming a restored SSH tab's config again: RED `session-persistence-restore.test.ts` 4 tests.
18. The "either" chip title saying tmux again: RED `config-row-persistent-title.test.tsx` 2 tests.

Review round 2 (each against the test named, with the round's source):

19. The handler drops the other ids from a verified answer: RED `check-detached-live-helper.test.ts`, 2 tests ("both kinds: list mode is asked its own ids only..." and "every id that is not kept comes back live...").
20. A question with no helper-kept id answered verified and empty: RED the same file, 2 tests ("sessions left under tmux only: unverified..." and "an id the registry does not know is no helper entry...").
21. The list asked every id, not the kept ones only: RED the same file, the same two tests as 19.
22. The list not answering read as an answer: RED the same file, 2 tests ("a list that did not answer makes the whole answer unverified" and "both kinds, the list not answering...").
23. No id answered 'unverified': RED the same file, "no ids: verified and empty, and nothing is asked".
24. End not taking the sign-in's press (`runner.signIn?.retry(target)` removed from `end-left-tmux.ts`): RED `tmux-left-sessions.test.ts` "End is the user's press..." and `end-left-tmux.test.ts` "End is the user's press for the sign-in, as Add's is..." (2 failed, 16 passed of 18).

The new handler rows were also run against round 1's source (1c0844737): 5 of 8 red, and with the sign-in counts asserted first, a tmux-only question gave `retries: 1, leases: 1` (and one exec) where zero is expected.

### User-facing surfaces

- Changelog: a new `2.1.3-beta.40` entry (one warning: the Host screenshots switch is gone; three lines); `CHANGELOG.md` regenerated by `npm run changelog`. At the merged tree its third line (the Feature Guide, the tips, the tour and the user guide no longer describe the older start) is gone: the lane's base was older than the beta.39 surface sweep, none of the things it listed is in the beta.39 surfaces, and the guide still has a known issue about scrolling tmux's history in an Under tmux tab. Against the beta.39 surfaces the merge changes the Host screenshots words, one guide sentence and one tip sentence; the warning covers the Host screenshots change.
- `src/renderer/onboarding/WhatsNewV2Step.tsx`: the 2.0.0 line under Tools said Host screenshots has a real switch, and every new install and anyone coming from before 2.0.0 reads it. It now reads "Vision and code review each get a real switch, and the Agent Canvas is always on." (`agent-tools-switches-surfaces.test.ts` pins it, with a negative pin that the file names host screenshots nowhere).
- `src/shared/app-knowledge.ts`: the old setup paragraphs removed (the remote attention hook, what a setup did to settings.json and .claude.json, the partner's typed cd and its known issues, project hooks merged on an SSH host, tmux scrollback, hosts with no tmux copy, Terminal only types its command at a first prompt); the sentences about the partner, the Terminal only tab, SSH Persistent, the account login and the Remote card rewritten for the helper. History rows of older releases are untouched.
- `src/renderer/tips-library.ts`: the partner tip, Remote Attention, Terminal only over SSH. `src/renderer/training-steps.ts`: the Combined Mode card. Host screenshots and reverse tunnel lines were done in the C4 commit.
- `README.md`, `docs/USER_GUIDE.md`, `AGENTS.md` (the SSH sessions line and the retired matrix line; the sentence `pr-numbers.test.ts` pins is kept), `CONTRIBUTING.md`, `docs/remote/helper-threat-model.md` (an as-built note and the usual-path wording), `docs/remote/helper-protocol.md` (two file names).
- ADR-059 new; as-built lines on ADR-030 (D14, D15), ADR-046 (item 6 done), ADR-047 (consequences) and ADR-050 (consequences).
- Needed nothing: the guided tour and Feature Guide cards (no card names the old path), the in-app Machines page text, `docs/dev-alongside-prod.md`, `docs/session-isolation.md`, `.claude/skills/adversarial-review/SKILL.md` (its retired-matrix line stays true).

### ADR-009 note

No adversarial pass is run in a beta; this is the note. Paths in the table that this PR touches, and how:

- **PTY and remote launch construction.** The SSH branch of `pty-manager.ts`, `ssh-args.ts`, the typed launch, setup and password lines, the tmux ladder and the container entry composition for the old path are DELETED. `container-command.ts` loses `composeContainerEntryCommand` and the entry sentinels (its only caller was the SSH branch). No argv builder is added or widened; the helper start (`remote-helper/`) is not changed.
- **Credential code.** The typed saved-password stage and the shim credential files (`ccc-attn-<session>.key`) are deleted; nothing reads or writes a credential in a new place. `credential-file-mode-hardening.test.ts` loses the shim setup describe.
- **IPC: the left-session End (review rounds 1 and 2).** `ssh:endRemote` and `ssh:checkDetachedLive` keep their channel names, payload schemas and window-only gate; no channel is added. The End of a session left under tmux with no tab is `endTmuxSession` (the update's frozen kill line: `safeSid`'s output, `[A-Za-z0-9_-]` only, inside an exact `=ccc-<sid>` target) on the machine the card's saved config reaches, over the machine's own sign-in and the helper's runner, after the #54 destination guard, and only on the user's press of Remove (the sign-in's `retry` is that press). A Windows machine and a machine not added are refused before any exec. The liveness question asks the helper's list mode for the helper-kept ids and nothing else: no tmux command is built or run for it, and it takes neither the sign-in's retry nor a lease for a tmux id (`check-detached-live-helper.test.ts` pins zero execs, zero retries and zero leases with a machine added and a fake ssh that would answer a tmux). A tmux probe written in round 1 was deleted in round 2 after review (it read a tmux that could not reach its server as "none run", and took the press for a background check); `end-left-tmux.ts` gained no code.
- **The Conductor MCP server.** `fetch_host_screenshot` is deleted with its switch row, and the reverse tunnel's status post is removed (`statusPostUrl` takes three arguments). The server's one tool wrapper and the remote tool list (`remote-tools.ts`) lose one row each; no tool is added and none is widened. A remote tab reaches the server through the helper's `mcp` forward only.
- **IPC.** The paste answer's fetch outcome is removed from the type and the handlers. No channel is added or renamed; three SSH flow channels stay and are validated no-ops.
- **IPC: `pty:tabsRestored`.** Its strict payload schema (`tabsRestoredSchema` in `pty-handlers.ts`) drops the optional `tmuxConfigId` field, so a payload that names one is now refused, and the preload's `tabsRestored` type loses it (the old path's tmux reading was its only reader). The channel, its other fields (`id`, `cwd`), their bounds and its checks of the sender are unchanged; nothing is widened.
- **Not touched:** `webPreferences`, the updater's verification path, runtime dependency majors.

Owner-question defaults taken: the live SSH matrix packs and harness are deleted (the matrix is retired, owner 2026-11-22); a saved `hostTransfer` stays in the file and is read by nothing; old configs are never rewritten.

### Left for later runs

- The renderer's SSH flow overlay (`SshFlowOverlay.tsx`), `ssh-entry.ts`, the renderer's tmux persistence vocabulary (`shared/ssh-tmux-persistence.ts`) and the tmux wheel scroll (`tmuxWheelScroll.ts`) are now unreachable or inert UI.
- The `restartControl` `ssh-tmux` kind, `SshEndRemoteOutcome` (including `container-needs-sudo`), the preload's `ssh.runPostCommand`, `launchClaude` and `skip`, and the `tmuxWrapped: () => false` port of `session-input`.
- `ansi-strip.ts` (still imported by the bundled ConPTY early-exit watch), `ssh-program.ts` and `usualPathUserNameProblem` stay.
- `scripts/fleet-matrix.mjs`, `tests/live/seed-matrix-configs.mjs`, `master-connectivity-cases.csv` (read by `saved-shape-map.test.ts`), `fleet.example.json` and `hosts.example.json` still name the retired packs.
- The detached End (Remove of a left card) ends the host's tmux session only, not a process inside a container. No release since 2.1.0 ran a container session under tmux (`persistenceEnabled` needs `!isContainerSession` in v2.1.0, v2.1.1, v2.1.2 and at this lane's base), so a card of one should not exist. The update page's own End (`endLeftTmux`) does stop the process inside a container and reports `needsSudo`.
- In a liveness question that holds both kinds, a tmux id comes back in the live list unchecked, so its card counts in the amber re-attachable number; `DetachedRemoteLiveness` has no third state. A question of tmux ids alone is 'unverified', so those cards stay as they were.
- `tmuxWrapped: () => false`: a dead port of `session-input`, passed by 14 test files; removing it touches all of them, so it stays on this list.
- Dead code, not a fault: the restore-time question about restored tabs with no helper mark (`probeGoneSessions` in `livenessStore.ts`, called from `session-persistence.ts`) always answers 'unverified' now (as it did at 84d13c1e3), so it flags nothing and the "remote session ended" toast (`ReattachGoneToast.tsx`) cannot show from a restore. The tab's own start already handles a session that is gone (the re-attach's none mark starts it new).
- The Feature Guide entries about tmux scrollback were removed as describing a tmux the app no longer starts; a tab attached to a session an older version left under tmux still carries the frozen wheel bindings (`tmux-reattach.ts`), which this PR could not try. At the merged tree one such entry is still in the guide on purpose: the aggregate's known issue for a tab attached to its session under tmux (the wheel there scrolls tmux's own history), which is true for a session an older version left under tmux.
- The header of the third commit is 140 characters (over the 120 the hook allows): it went in because the commit was not gated on commitlint; only the PR title is checked in CI.
