## 2026-12-13 -- beta.38 lane CUT38: the remote cutover (one remote path, no switch, no old path to choose)

Lane CUT38 (branch feat/b38-remote-cutover, base 0f31e3fc8, the beta.37 aggregate tip; the
three commits after a79fa2ebb were docs only and touch nothing here). The owner's decision of
13 Dec: everyone moves to the session helper, with no ssh and tmux fallback; every config type
is supported, and a shape may straddle a couple of betas; a simplification. The decision is
ADR-045; it supersedes ADR-030 D14, D15 and limit 12 for the remote half.

### What changed

1. **No switch.** Every read of `remoteSessionsThroughHelper` became its switch-on behaviour,
   in main (route, start, machines state, sign-in tab) and in the window (Settings row gone,
   Machines page, Accounts page, sidebar badges, the config row, the hand-over words). The key
   left the settings type and its default, with no migration; `REMOTE_SESSIONS_SETTING` is
   kept, read nowhere. `helperOff` left the hand-over reasons. A source scan,
   tests/unit/architecture/no-remote-switch.test.ts, fails any read in `src/`. 67 test files
   dropped the switch from their setups only (64 unit, 3 live packs; no expected value
   changed), and the e2e app machine run saves none.
2. **No fallback.** Every reason key has one class, as data (shared/remote-machines.ts
   `REMOTE_ROUTE_REASONS`): machine (nothing starts, a state and an action), helper (through
   the helper all the same: `sudoNotByName`, `windowsSudo`, `cleanUpUnread`), refused
   (`containerUnread`), notYet (the old path, said on the tab every time; 12 keys, each with
   its lift). A config whose machine is not added makes no exec (the route's first rule). A
   kept tab and a helper-only tab start nothing and say their step. `windowsShell` is given by
   no rule.
3. **The state on the tab.** One closed map by key (`REMOTE_ROUTE_STATES`), never by a
   sentence, feeds the toast (lib/routeStateToast.ts), the terminal line ("Needs helper:
   Install"), the config row's chips, the Machines page's SSH Persistent row and the update
   hand-over notice. Main sends "<key>: <sentence>" on the existing `pty:usualPathNote`
   channel; no channel was added and the preload is unchanged. Install opens the Machines
   page's Add panel filled from the tab's config (nothing connects before Connect, nothing is
   installed before consent); Check is the machine's Check, then the tab's Restart; Retry is
   the tab's Restart; End is the close dialog's End; Edit config is the sidebar's editor door.
4. **Every saved SSH shape mapped:** tests/unit/remote-helper/saved-shape-map.test.ts, 122
   rows (58 through the helper, 19 on the old path, 45 starting nothing; by kind: Claude Code
   tab 64, helper-only tab 24, Terminal only 20, sign-in tab 10, partner 4).
5. **The remote tool list:** src/main/remote-helper/remote-tools.ts and the two review rows
   beside their registrations, 32 rows, 31 served (app_state is not). The server's one tool
   wrapper registers, for a session read as remote, only what the list serves. Threat model
   section 3.5 has it as built and what is owed.
6. **Left ready:** `findByTarget` is the one lookup; Needs helper comes from "machine not
   added"; the old code is entered from one place (`usualPath`, for a notYet route only;
   `cannotTake` starts nothing); the NOT-YET list is data and pinned, and can only shrink.
7. **Surfaces:** the Feature Guide (remote, Machines and Codex paragraphs; five new known
   issues: the container shapes, the post-connect shells and Windows commands, a command that
   opens a shell, a session under tmux, Not kept; the sudo entry names both sudo "all the
   same" cases), tips, tour cards, onboarding notes, README, the user guide, and the
   2.1.3-beta.38 changelog with two warnings.

### The NOT-YET list as built (12)

| Key | Shape | Lift |
| --- | --- | --- |
| container | a Claude Code config in a container | CONT |
| windowsContainer | a container entry on a Windows machine | CONT |
| postCommandShell | a post-connect command on a login shell outside the sh family | SHELL |
| windowsPostCommandShell | a Windows machine whose record keeps no ssh shell | WINPC |
| windowsGitBashCli | a post-connect command where the ssh shell is Git Bash | WINPC |
| windowsCmdLine | a cmd.exe command with rem, if, for, a label or an open quote | WINPC |
| windowsCmdPercent | a cmd.exe command that holds % | WINPC |
| postCommandOpens | a command that opens a shell of its own | OPENS |
| password | a password sign-in the app's askpass cannot run here | ASKP |
| sessionUnderTmux | the tab's own session runs under tmux | MIG38 |
| restoredUnmarked | a tab brought back with no mark of the helper | MIG38 |
| configUnderTmux | the config has a session under tmux elsewhere | MIG38 |

### Tests deleted with their off branch

persistent-spawn-route (a marked tab with the switch off; five switch-off spawn identity
shapes), pty-manager-route (the switch-off rows, settings absent and unreadable, records not
asked while off, the L7 switch-off rows, a Terminal only tab with the switch off),
pty-manager-route-codex (the switch-off row), route-helper-only, route-persistent,
route-plain-terminal and route-app-systems (their switch-off rows), usual-path-note (no line
with the switch off), update-handover (helperOff, the switch-off standings, and the three
cases of routeReasonOf, which read a key back from its words and is gone),
host-accounts-launch (a sign-in tab with the switch off), remote-kept-sessions-handlers,
remote-machines-password-handlers, remote-machines-handlers, machines-page-518,
remote-machines-kept-sessions, remote-machines-section, accounts-cards-page,
config-row-persistent-title, configAccountsStore and machine-reason-words (their switch-off
cases), and the cases of the deleted switch text in the release-copy and knowledge tests.
The pty-manager-route partner sudo case and the helper-update-view usual-path case went with
the branches that sent them.

### Files outside the plan's list

src/main/remote-helper/session.ts (the launch note's words), src/main/index.ts (one line: the
tool server reads where a session runs), src/renderer/components/SessionDialog.tsx,
sidebar/Badges.tsx, training-steps.ts (item 1's words), Sidebar.tsx (the Edit config door),
machines/useMachineFocus.ts and machines/AddMachinePanel.tsx (Install's prefill),
TerminalView.tsx (the keyed note), lib/update-handover.ts (the words), the new
lib/routeStateToast.ts, and the onboarding, tour and dialog words of item 7.

### ADR-009 note

Betas table the adversarial pass to the round before stable; this lane ran none. Paths it
touches that the round must cover:

- src/main/conductor-mcp-server.ts: the name gate in createServer's one tool wrapper, and the
  reading of whether a connection's session is remote (setToolSessionWhere, wired in
  src/main/index.ts from ipc/paste-handlers.ts sessionWhere; an unknown session reads as
  remote). src/main/codex-review-mcp-tool.ts gains data rows only.
- The default itself: every remote tab goes through the session helper, with no switch, so the
  helper's connection, holder and tool streams are now every remote user's path.
- src/main/ipc/remote-machines-handlers.ts: the switch reads went; PREPARE, CONNECT, ADD and
  CHECK are unchanged. The window's Add panel can now be opened filled from a config (no new
  door; consent unchanged).
- IPC and preload: no channel added or changed in shape; `pty:usualPathNote` carries the
  reason key before its sentence.
- Not touched: src/main/pty-manager.ts and the rest of the SSH statusline blast radius,
  src/main/sessions/, the session helper's manager and helper/.

### Mutants (all red)

A MACHINE STATE reason sent the old way; a machine not added flipped to notYet, and its first
rule removed (an exec for a machine not added); a NOT-YET key without a lift; the gate letting
an unlisted tool through; the gate applied to a local session; a NOT-YET start that says
nothing on the tab; a NOT-YET key started through the helper; a table row flipped; a reason
key with no class; a state worded as a sentence; an action over 3 words; Install opening the
page without the tab's config; Install connecting before consent; the switch read again; a kept
tab sent the old way; a helper-only tab sent the old way; a served tool dropped from the list.
18 in all, run against explicit files with a baseline-green check first; the source was
restored after each.

The whole unit suite was run on this PC too (every file but the host-quarantined ones, in
parts): it found two tests the lane's lists had missed, both leaning on the switch off
(remote-os-windows-machine, quick-start-panel), now fixed. One file fails here and not in CI:
installer-branding-guard pins app-builder-lib 26.18.0, and this PC's shared node_modules has
26.15.3 (no package file changed in this lane).

### Open points

- machines.ts (read only for this lane) still compares host, port and user inline in its
  candidates and in addMachines, by the same rule as findByTarget, and its persistentNote
  sentences still say the usual path.
- The config row changed only its chips' titles; it has no button for the action.
- The changelog's first entry is 2.1.3-beta.38 while beta.37 is not yet released: the release
  script rewrites the first entry's version, so this must not merge before beta.37 ships.
