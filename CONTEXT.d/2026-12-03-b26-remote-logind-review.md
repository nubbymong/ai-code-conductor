## 2026-12-03 -- beta.26: the review round of planning #489 (SSH Persistent where logind ends processes at logout)

The review of `fix/b26-remote-shapes` at e33dcea5e found three MAJOR, three MINOR and one NIT. Its
three "fix first" items were already on the branch (383b8286c: the sudo step unsets the askpass
variables; 9d44f1999: the lane-merge fragment; a4809cc91: no passphrase is asked in the two app-side
cases). Each fix below that changes behaviour has a test red under its mutant (applied, run, then
the file restored byte for byte).

- **`unread` back as it was (MAJOR).** Only a machine whose logind reads `on` anchors its tabs and
  takes SSH Persistent through the helper not kept. `unread` (no loginctl there, or no logind:
  processes outlive a logout, and nothing measured it) keeps the one-shot hold, and the usual SSH
  path for an SSH Persistent tab (`ROUTE_WHY.cleanUpUnread` restored); a Codex tab there, which has
  no usual path, goes through the helper with the away clock, `noReattach`, not anchored. Card,
  known issue, user guide, ADR-030 D13 and the first fragment say so. (96bac582d)
- **No UsePAM (MAJOR).** The card says "no loginctl there, or no logind" again; the Feature Guide
  and the user guide no longer offer UsePAM as a cause or a workaround, and a test pins that no
  surface names it. The Check reads logind's own settings: a KillUserProcesses yes machine reached
  by a login that is no logind session still reads `on`, which only anchors its tabs. (3bb00a999)
- **The sign-in tab is anchored (MAJOR).** `signInPty` passes `route.anchored`; its holder on an
  `on` machine starts from the anchor, open until the sign-in ends. (cca3dc7b6)
- **The anchor's two guards (NIT).** A terminal kept until it is ended with an anchor is refused
  at once; an anchor that ends after the tab's close, before the close lets go of it, is no lost
  connection (no log line, no tab line). (d79f6eada)
- **Claude Code resumes by id (MINOR).** `claudeRemoteLaunch.conversationOf` reads `session_id`
  (a UUID only) from the tab's hook events; a reconnect launches `--resume <id>` only in the folder
  that conversation ran in (`resumesInItsFolder`), `--continue` only with no id known or another
  folder (the log says why), and Restart and pick a conversation, where asked for, `--resume` alone
  (no Claude Code SSH tab offers it today). A save writes a remote Claude Code tab's id and its
  folder there (`getRemoteResumeTarget`), so a restore resumes it by id; a tab that takes the usual
  SSH path keeps none. (dd59f176b)
- **The header pill and the chip (MINOR).** Main's flow state for a tab through the helper carries
  `anchored` and `noReattach`, pushed at each start (CLI, Terminal only, sign-in) and given by the
  catch-up; the renderer keeps them on the session unsaved (`remoteAnchored`, `remoteNotKept`). The
  pill's title says held by a connection or not kept (`throughHelperTitle`); a config with such an
  open tab gets the chip's `notKept` title (`persistentKeeperOf`). (6ea1999f8)
- **The live check (MINOR).** `tests/live/remote-logind.live.ts` now also starts the real Claude
  Code 2.1.332 the job installs, anchored on the 2224 sshd and pointed at P11's model stand-in: its
  prompt reads 15 s after its start, a turn reaches the model, its hook events name its
  conversation; its next start (`--resume <id>`) carries the earlier turn into its first one.
  (475c8dbf6)

Mutants: F1 a, c to h, s, t red; F1 b survived as an equivalent mutant (an unread, unmarked SSH
Persistent tab has already returned before the line it widened). F2 a to c, F3 a, F7 S4 and S6, F4
a to i, F5 a and b, F6 a, b, d to m red. Not run: the forget of `heldAs` at a close (memory only:
the catch-up reads it only for a tab still started).

ADR-009 (deferred to pre-stable, planning #320), this round's files on its list: route.ts,
index.ts, session.ts and machines.ts (src/main/remote-helper), the Claude package's
remote-launch.ts (a conversation id on the CLI's argv, shape-checked), providers/types.ts,
session-resume-enrich.ts and app-session-durability.ts (a saved target from the host's hook
events), src/preload/index.ts and src/renderer/types/electron.d.ts (the flow message's two new
fields). The helper (Rust) is unchanged.

Open: the live steps have not run (they run at the next dispatch of the Remote helper e2e job); a
sign-in tab on such a machine is unit tested only (a real sign-in needs a real account); a Codex
tab on an `unread` machine took the away clock, not until-ended (nothing measured that a holder
outlives its exec there).
