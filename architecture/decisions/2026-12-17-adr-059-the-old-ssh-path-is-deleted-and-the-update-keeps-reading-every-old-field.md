# ADR-059: The old SSH path is deleted, and the update keeps reading every old field

- Status: Accepted (the owner's decision of 2026-12-13, ADR-046: the legacy
  remote methods leave the app, with no ssh and tmux fallback). Built by lane
  LEG39, PR 6, of 2.1.3-beta.40.
- Date: 2026-12-17
- Related: ADR-030 (one session helper on every machine), ADR-046 (one remote
  path; the old path's deletion was left out of it), ADR-047 (old configs move
  once, in the update flow; one reader outlives the old code), ADR-050 (one
  session contract), ADR-032 (pictures reach a remote CLI by `file.put`),
  ADR-009 (the note is in the lane's fragment). Numbered 059: ADR-057 was the
  last ADR at this lane's base, then ADR-058 (a timer never waits for a drive on
  the main thread) merged into the beta.40 aggregate first; 059 is the next
  free number there.

## Context

Until PR 5 of this lane a remote tab could still take the usual SSH path: ssh
with tmux, a reverse tunnel for the Conductor's tools, a shim written to the
host that printed the status line, a hook written to the host for attention,
sentinel strings parsed out of the terminal's own output, and a typed setup
sequence. PR 1 to 5 lifted every shape that path alone could run onto the
session helper. `REMOTE_NOT_YET` is empty and `saved-shape-map.test.ts` pins it
empty (`toHaveLength(0)`), so no tab can reach that code. ADR-046 item 6 left
its deletion for "an empty NOT-YET list".

Left in, the code is 14 source files and 5,590 lines (818 of them are `statusline-watcher.ts`, which splits, below) that nothing runs, a
6,595-line `pty-manager.ts` with an SSH branch nothing enters, a second status
path, and a set of tests whose only job is to keep dead code working.

## Decision

1. **Delete the old path in one PR.** After this change a remote tab starts
   only through the session helper (`remoteHelperPty` always returns an
   `IPty`; `RemoteRouteClass` is `'machine' | 'helper' | 'refused'`). Deleted
   source (line counts at the base):
   `providers/claude/ssh-shim.ts` 1,884, `ssh-tmux.ts` 620, `ssh-tmux-push.ts`
   442, `ssh-tmux-stage.ts` 395, `tmux-archive-cache.ts` 240,
   `ssh-sentinel-parsers.ts` 209, `ssh-liveness.ts` 206, `ssh-partner-folder.ts`
   205, `ssh-args.ts` 183, `ssh-attention.ts` 174, `ssh-line-buffer.ts` 102,
   `ssh-remote-port.ts` 57 and `statusline-watcher.ts` 818 (split, below),
   and the renderer's `imageTransfer.ts` (the host fetch request). The
   SSH branch of `pty-manager.ts` goes with them: 6,595 lines to 2,519, and
   `PTY_MANAGER_LINE_CAP` falls with it.
2. **Split, do not delete, what the helper tab still uses.**
   `statusline-watcher.ts` held the local status file, the status a helper tab
   reports and the status post. It becomes `session-signals/status-post.ts`
   (the post's validation and bounds), `session-signals/helper-status.ts` (a
   helper tab's status and its two per-tab stores) and
   `session-signals/status-file.ts` (the status file). Nothing is rewritten:
   each function moves whole and keeps its tests.
3. **The Conductor's tools reach a remote tab by the helper's `mcp` forward
   only.** The reverse tunnel, its port picker and the per-session key file
   are deleted. `fetch_host_screenshot` is deleted with its switch row
   (Host screenshots), `imageFileToMcpContent`, the paste answer's fetch
   outcome, the fetch-file list and its quit-time cleanup. A saved
   `conductorTools.hostTransfer` stays in the file and nothing reads it.
4. **The update keeps reading every old field.** `src/shared/upgrade/old-data.ts`
   and `src/main/upgrade/*` (the reader and the move) are not touched in code.
   `src/main/upgrade/end-left-tmux.ts`, which ends a session an older version
   left running under tmux, keeps every frozen builder (`safeSid`,
   `tmuxKillCommand`, `TMUX_LOCATIONS`, held by one digest); its edits are
   comments only. `tests/unit/architecture/old-data-imports.test.ts`
   stays as it was: the old data layer imports nothing the deleted files held. An
   old config is never rewritten (ADR-047).
5. **Teardown ledgers follow the stores.** The session contract
   (`tests/wp1/session-contract.json`) drops `sshShellSessions`,
   `sshClaudeLaunches` and the eight stores of the SSH branch; `notHeld` goes
   from 132 to 122 (at the merged tree 131 to 121: the aggregate had already
   taken one off) and `fixedRows` from 51 to 41. The teardown ledger's RATCHET, the
   count of module-level stores in `pty-manager.ts`, goes from 10 to 2 (the two
   left are not keyed by a tab). The provider-name ceilings go down by
   the comparisons, re-derivations and lookups the deleted code held (218 to
   216, 81 to 79, 18 to 16). Nothing is raised.
6. **No new surface.** No IPC channel, tool, argument, setting or route is
   added. The three manual SSH flow actions (`SSH_FLOW_RUN_POSTCOMMAND`,
   `SSH_FLOW_LAUNCH_CLAUDE`, `SSH_FLOW_SKIP`) stay as channels the preload still names,
   now validated no-ops, so no preload channel is added, renamed or removed.
   The preload's source does change in three small ways: the constant
   `REMOTE_USUAL_PATH_NOTE_MAX` is renamed `REMOTE_ROUTE_NOTE_MAX`, the
   `tabsRestored` type loses its unread `tmuxConfigId` field, and two comments
   are reworded.
7. **A session left under tmux is still ended, through the update's ender; it
   is not checked.** A card in Remote Resumable for a session an older build
   left under tmux has no tab, so Remove cannot end it through an open tab.
   `ssh:endRemote` asks the open-tab question first (`endRemoteTmuxTab`, which
   must be answered before anything yields), then ends the session on the
   machine its config reaches with `endTmuxSession` (the update's ender, over
   the helper's runner and the machine's own sign-in, which is the user's press
   of Remove), behind the #54 guard (`recordedDestinationMoved`). A machine that
   is not added, or a Windows one, answers `no-target`, and when the end did not
   run or failed the card is still removed and a notice names the command to
   type. The liveness question (`ssh:checkDetachedLive`) asks the helper's list
   mode for the ids the helper keeps and nothing else: a session left under tmux
   is never asked after, so it is never read as gone; a question with none the
   helper keeps is 'unverified', and in a question with both kinds the tmux ids
   come back in the live list unchecked. A tmux probe was written for this in
   review round 1 and deleted in round 2: it read a tmux that could not reach its
   server as "none run" (the card of a live session was then deleted) and it took
   the sign-in's press for a background check. It is not rebuilt: it would need
   the deleted `ssh-liveness.ts`'s rules back, and a check made by no press must
   not take one. No new channel, tool or argument is added. A container runtime
   on a left tmux session is not entered by this End: only the host's tmux is
   ended. No release since 2.1.0 ran a container session under tmux
   (`persistenceEnabled` needed `!isContainerSession`), so such a card should not
   exist; the update page's own End does stop the process inside a container.
8. **`restoredTabs` and `lastPath`'s tmux value stay.** The session contract
   once said they go in beta.39. They stay in this PR because the re-attach
   to a session an older version left under tmux still reads `lastPath`, and
   `restoredUnmarked` reads `restoredTabs`; deleting them is the change that
   removes the re-attach, which is not part of this PR.

## Not chosen

- **Keeping `sessionUnderTmux` as a reason a tab is refused.** Nothing starts
  tmux for a tab any more; the reason had no remaining cause.
- **Keeping the usual-path refusal mirrors** (`usualPathRefusal`,
  `usualPathUserRefusal` and the old setup-line and partner-folder gates). They
  duplicated the route table's own refusals and had one caller each.
- **A ledger cell for remote kinds** (`P6` in the release table). The cell
  existed to say which kinds still took the old path; there is none.
- **The terminal-sentinel path of status ingest** (`fromSessionId`, the
  `remoteMcpPort` parameter of the status post URL). A status reaches the app
  from the helper, under the tab's own id.
- **`SshCapableProvider` and `isSshCapable`.** Only the shim builder asked.
- **Two attention vocabularies.** The sentence tests for a hook and for a
  terminal's own words merged into the one list in `attention-source.ts`.
- **A Host screenshots switch that does nothing.** The row is removed, not
  greyed.
- **A live phase in `verify-release`.** `scripts/verify-release.mjs` runs the
  typecheck and the unit suite only; its parser functions go with the packs.
- **Deleting `ansi-strip.ts` and `ssh-program.ts` now.** The first is still
  imported by the bundled ConPTY early-exit watch and the second builds the
  helper's own ssh command; both are kept.

## Consequences

- One remote path to keep working, and one route table
  (`remote-helper/route.ts`) that says why a tab does not start.
- 70 test files are deleted (28 pinned by the WP1 baseline inventory); their
  subjects are the code above, or moved with it (the fragment lists each). The
  gate that reads the inventory reports the deleted baseline files until the
  WP1 ledger is settled by its owner; this PR does not edit the ledger.
- The CI job `ssh-smoke` (the reverse tunnel's multi-session regression gate) is removed with its pack; no ruleset required it.
- The Feature Guide, the tips, the training steps, the README and the user guide
  stop describing the old setup (the remote attention hook, the settings
  changes it made on the host, the partner shell's typed `cd`). The 2.1.1
  What's New rows keep what they said when they shipped.
- Left for later runs: the renderer's SSH flow overlay and its entry and
  persistence vocabulary (now unreachable UI), the `restartControl` `ssh-tmux`
  kind, the preload's three SSH flow actions, and the fleet scripts and seeded
  hosts files under `tests/live/` and `scripts/` that name the retired packs.
