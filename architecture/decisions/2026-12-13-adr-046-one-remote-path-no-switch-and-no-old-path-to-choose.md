# ADR-046: One remote path: no switch and no old path to choose

- Status: Accepted (the owner's decision of 2026-12-13: the goal is to remove
  the legacy methods from the app; everyone is moved to the session helper,
  with no ssh and tmux fallback; every config type is supported, and a shape
  may straddle a couple of betas; and it is a simplification, not more to
  maintain). Built by lane CUT38 of 2.1.3-beta.38 (the remote cutover).
- Date: 2026-12-13
- Supersedes: ADR-030 D14 (the old path one click away through each
  cutover), D15 (each half dormant, opt-in, default, delete, a cutover and
  its deletion at least one beta apart) and limit 12 (a session under tmux at
  the cutover stays on the old path until it ends), each for the remote half.
- Related: ADR-030 (one session helper on every machine), ADR-032 (Codex over
  SSH, pictures by `file.put`), ADR-009 (adversarial review; betas table it to
  the round before stable), ADR-044 (a hang writes its own record), ADR-045
  (the last ADR before this one)

## Context

Until 2.1.3-beta.38 a remote tab went through the session helper only while
the preview setting, Remote sessions through the session helper
(`remoteSessionsThroughHelper`), was on. Off, every remote tab took the usual
SSH path: ssh with tmux, the reverse tunnel, the old statusline parsers. On,
any reason the helper could not take a tab (its machine not added, not
checked, the helper's update failed, a shape the helper cannot run) sent it
to the usual SSH path all the same, with a toast. That was two paths to keep
working, a switch every surface had to explain, and a fallback whose reason a
user could miss (the owner, 5 Dec: a fallback whose reason is only in the log
is bad UX).

The owner's words, quoted exactly. On 11 Dec 2026, change 8 of the plan the
owner approved: "And cutting over to helper only as well - then we can think
about pre go live reviews and final betas towards rc." On 13 Dec 2026:

> yes the goal is to remove legacy methods from the app. What i care aboutn is
> that when we go stable upgrading users will have the ability to upgrade
> their old configs, i.e add the machine helper etc.

> We should stick to migratijng to helper

> We just need to ensure that everyuthing is properly handled when new users
> upgrade later in stable

And, asked whether the setups the helper cannot run yet start nothing or keep
starting on the old code until their own lift:

> you mean config types? We need to support all. Itsd fine if they straddle a
> couple of betas.

## Decision

1. **No switch.** Every read of `remoteSessionsThroughHelper` became its
   switch-on behaviour, and every off branch and its words are gone. The key
   left the settings type and its default, with no migration: a value of
   either kind an earlier version saved is never read and changes nothing.
   `REMOTE_SESSIONS_SETTING` stays as the name of that key, read nowhere. A
   source scan (tests/unit/architecture/no-remote-switch.test.ts) fails any
   read in `src/`. The hand-over reasons have no `helperOff`.

2. **No fallback.** Every reason key the route gives (main's
   remote-helper/route.ts `ROUTE_WHY`) has exactly one class, exported as data
   (shared/remote-machines.ts `REMOTE_ROUTE_REASONS`):
   - **machine**: the machine, or the config's saved password, is not ready.
     Nothing starts, and the tab says its state and the one action that mends
     it: `notAdded` Needs helper, Install; `notChecked` and `cleanUpUnknown`
     Not checked, Check; `oldHelper` Helper update failed, Retry; `noHelper`
     No helper build (no action); `passwordSaved` Saved password not usable,
     Edit config; `launch` Launch not made, Check; `windowsShell` (given by no
     rule) Shell not supported, Check. A config whose machine is not added
     makes no exec.
   - **helper**: once a reason the tab went the old way; it now goes through
     the session helper all the same, and the difference is a known issue in
     the Feature Guide: `sudoNotByName` and `windowsSudo` (Sudo asks in
     terminal), `cleanUpUnread` (Not kept). No rule gives these keys.
   - **refused**: `containerUnread`, which the old path refuses too. Nothing
     starts: Runtime not valid, Edit config.
   - **notYet**: a shape the session helper cannot run yet, or a session that
     already runs under tmux. It starts on the old path as before, with no
     switch and no choice, and says so on the tab every time (Usual SSH path).
     Each key names its lift. The list (`REMOTE_NOT_YET`) is pinned at 12 and
     can only shrink; the old path's deletion waits until it is empty.

   A tab the helper keeps (marked) and a tab of an assistant that runs on
   other machines through the helper only (Codex) start nothing for every
   reason, and say their step.

3. **The state on the tab.** One closed map by reason key
   (`REMOTE_ROUTE_STATES`, with `REMOTE_ROUTE_ACTION_WORDS`), never by
   matching a sentence, feeds the tab's toast (the approved Notices and
   dialogs v1), its terminal line (`routeStateLine`: "Needs helper: Install"),
   the config row's chips, the Machines page's SSH Persistent row and the
   update hand-over notice. Main sends the key on the existing
   `pty:usualPathNote` channel (`routeNoteOf`: "<key>: <sentence>"); the
   window reads the key back (`routeNoteFrom`). No IPC channel was added. The
   whole reason stays in the log and on the toast's title. The actions use
   doors that already exist: Install opens the Machines page's Add panel
   filled with the tab's config (nothing connects before Connect, nothing is
   installed before consent); Check is that machine's Check, then the tab's
   Restart; Retry is the tab's Restart (main's retry press); End is the close
   dialog's End; Edit config is the sidebar's editor door.

4. **The old code is entered from one place.** Only a `notYet` route reaches
   it (index.ts `usualPath`); `cannotTake` starts nothing (`launch`).
   `findByTarget` is the one lookup of a tab's machine, and Needs helper is
   derived from "machine not added".

5. **The remote tool list.** src/main/remote-helper/remote-tools.ts has one
   row per tool the Conductor's server registers (the two review tools' rows
   beside their registrations): its name, its class (section 3.5 of the
   helper threat model), whether a session on another machine is served it
   today, and its argument rule in words. The server's one tool wrapper
   registers, for a session it reads as remote (anything but a session main
   knows runs on this computer), only the tools the list serves: an unlisted
   tool is neither listed nor run, and the log says why. Every tool a remote
   tab had before is served. **Not claimed:** the argument rules are words,
   not checks per tool; the browser's filtering proxy and the canvas's egress
   policy are not built. They are owed to the security round before stable.

6. **Out of this decision:** deleting the old path (ssh-tmux*.ts, the PTY
   manager's SSH branch, the old statusline parsers) waits for an empty
   NOT-YET list; ending a left-running tmux session without the old code is
   the next lane's (MIG38); a machine id stored on a config is not added.

## The NOT-YET list as built

| Key | Shape that hits it | Lift |
| --- | --- | --- |
| `container` | a Claude Code config whose Runtime (or post-connect command) enters a container | CONT |
| `windowsContainer` | the same on a Windows machine | CONT |
| `postCommandShell` | a post-connect command, or a container entry, on a login shell outside the sh family | SHELL |
| `windowsPostCommandShell` | a post-connect command on a Windows machine whose record keeps no ssh shell | WINPC |
| `windowsGitBashCli` | a post-connect command where the Windows ssh shell is Git Bash | WINPC |
| `windowsCmdLine` | a cmd.exe post-connect command with rem, if, for, a label, a line end, or a quote or bracket left open | WINPC |
| `windowsCmdPercent` | a cmd.exe post-connect command that holds % | WINPC |
| `postCommandOpens` | a post-connect command that opens a shell or a session of its own (su, sudo -i, ssh, a tmux attach) | OPENS |
| `password` | a password sign-in the app's askpass cannot run here (an ssh older than 8.4, a folder Windows' ssh cannot start) | ASKP |
| `sessionUnderTmux` | an SSH Persistent tab whose own session runs under tmux | MIG38 |
| `restoredUnmarked` | a tab brought back with no mark of the session helper | MIG38 |
| `configUnderTmux` | a config with a session under tmux (left running, or in another tab) | MIG38 |

As built in 2.1.3-beta.39 (lane LEG39, PR 2): `postCommandShell` is lifted. A post-connect command on a login shell
outside the sh family goes through the session helper, by the kind of that shell (its file name): fish and the csh
family (csh, tcsh) by a wrapper each (session.ts `FISH_POST_CONNECT`, `CSH_POST_CONNECT`, which run the command in
that shell and hand its status to the machine's sh), and any other login shell through the machine's `/bin/sh`. A
container config's own command on the machine (CPC39) is a step in that shell. With it the NOT-YET list holds two
reasons: `postCommandOpens` and `password`. What the real shells do, measured on the CI runners at a pseudo-terminal
(run 49935139599): a Ctrl-C ends fish's whole `-c` text, so its text begins with a function on the signal that hands the
tail status 130 (the tab says the command was stopped and leaves you at your shell, as on the sh family); tcsh and a Mac's
csh end the command only (the tail says it failed, exit status 1); Debian's own csh package (the Berkeley csh) ends the
whole text on a Ctrl-C and on any builtin of the shell that fails in the command, so its tab ends with the shell's own
message, a limit its known issue names. A fish, csh or tcsh launch carries no sudo answer, so no token is made and no
secret is kept for that start (`sudoAnswerFor`).

Note of 2026-12-17 (2.1.3-beta.39, lane LEG39, PR 5; the decision above is not rewritten): the list is empty and is no longer
"pinned at 12", and the last two reasons are lifted. `postCommandOpens` (PR 4) now starts nothing and says its state (Opens a shell)
where it used to take the usual path, and `password` signs in through the helper's askpass (an owner-only copy of the
program where the app's folder has a letter outside plain ASCII; Update ssh, with Check, where a Windows ssh is older than
8.4). `REMOTE_NOT_YET` is empty and `saved-shape-map.test.ts` pins it empty (`toHaveLength(0)`): no remote tab takes the usual
SSH path. The table above and the row counts in Consequences are as built in beta.38. The old path's code and its tests go
with PR 6.

Note of 2026-12-17 (2.1.3-beta.40, lane LEG39, PR 6; the decision above is not rewritten): item 6 is done. The old path's code
(ssh-tmux*.ts, the PTY manager's SSH branch, the old statusline parsers, the shim and the reverse tunnel) is deleted, and the
update keeps reading every old field. What went and what was not chosen: ADR-058.

## Consequences

- Every saved SSH shape is mapped in one table and tested
  (tests/unit/remote-helper/saved-shape-map.test.ts, 122 rows: 58 through the
  helper, 19 on the old path, 45 starting nothing).
- A remote tab whose machine is not added no longer starts: it says Needs
  helper, with Install (a warning in the 2.1.3-beta.38 changelog). Adoption
  stays in the update flow; Install is a button the user presses, never a
  prompt.
- The words for each state live once, and the Feature Guide's known issues
  name each NOT-YET shape and each "all the same" difference, with what to do.
- ADR-030 D14, D15 and limit 12 each carry an as-built line pointing here.
