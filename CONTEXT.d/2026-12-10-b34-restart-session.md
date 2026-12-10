## 2026-12-10 -- beta.34 lane RS: one Restart on every tab (Restart session v2)

What changed. The status line's Restart is now the one restart of every tab
kind and both providers, built from the approved "Restart session" mockup v2
(canvas 838cdcb5, no notes). It really restarts the program where it runs:

- Local tab (node-pty) and local tab through the session helper: the tab's
  restart (restartSessionNow), as before.
- SSH tab on the usual path: the same. Under tmux, the tmux session there is
  ended first (endRemoteAndReport), then the restart, in that order; before,
  a Restart only attached to the tmux session again.
- Tab through the remote session helper, an SSH Persistent tab kept there
  included: the program there is ended and started again on the same
  conversation (restartProgramOnMachine); before, a Restart only attached
  again. Reconnect, beside a kept helper tab only, is today's re-attach under
  its true name.

The separate update pill and the remote caret menu are gone. The header's
caret keeps Pick a conversation only, through the same warning.

Words (restartControl.ts RESTART_WORDS, restartFace): Restart; "<up> <Name>
update (middle dot) Restart"; "<tick> Told (middle dot) Restart"; Updating; Restarting; a failed
update returns to the update words. Restart never moves; the state part eases
in to its left (styles.css .restart-state).

The warning opens on every press: Restart session; chips idle, working or
idle + N background tasks (read from the harness's footer), the update chip
with its version, the machine chip on far kinds; Tell session, Cancel,
Restart. Focus is on Tell while working or with background tasks, else on
Restart; Restart is danger-styled while working. Tell types the heads-up and
nothing restarts until Restart is pressed. Nothing restarts by itself.

With an update waiting: a held Updating toast (machine chip on far kinds),
the install step, then Restarting, then Updated with the version for 3.2 s
once the tab is back. A failed step ends nothing: Update failed with the
reason in the machine's own words, Retry, and More (Restart without update,
Copy line, Dismiss). Retry runs again with no second warning when the
session is idle, and opens the warning when it is working or has background
tasks.

The install step runs where the session runs, as an argument list no shell
reads: on this computer with execFile (main/program-update.ts; on Windows
by the app's reviewed start of a program found in PATH's full folders), on another
machine through the session helper's existing run mode, runOnHost
(main/remote-helper/program-update.ts). Never a new free-form remote shell
line. The version is the one main read and checked itself; the renderer
names only the tab, the provider and, for an SSH tab on the usual path, the
added machine's id.

The second provider's update is now detected and advertised like Claude
Code's: main reads its newest stable release from GitHub's public API every
4 h (published, not a draft or a prerelease, a plain rust-v tag) while it
would launch; its own npm (the prefix it is installed in) or Homebrew cask
updates it to exactly that version. Claude Code's update is advertised by its
own screen notice ("Update installed / restart to apply", and now "Restart to
update").

### Security-sensitive touches (ADR-009; betas skip the pass, for the
### pre-stable round, planning #320)

1. Remote install step: main/remote-helper/program-update.ts runs a
   provider's update argv on the machine through the session helper's run
   mode (runOnHost): argv array, no shell, cwd the machine's home, env
   hostRunEnv with the updater's own folder first on PATH (POSIX), input
   closed, 5 min bound. A readlink -f at the fixed path /usr/bin/readlink is
   run first for the program's real path. Hostile versions never reach the
   argv (safeUpdateVersion).
2. Local install step: main/program-update.ts, execFile with no shell, the
   program by its full path (macOS and Linux: the path the provider names,
   its folder first on PATH). On Windows a bare name (npm.cmd) is found only
   in PATH's fully qualified folders (findOnWindowsPathAsync) and started by
   the reviewed windowsStartCommand: a .cmd only through the system cmd.exe
   with plain arguments, the child's lookups kept to those folders. A new
   reviewed site in spawn-site-inventory.json.
3. IPC and preload: program-update:reading, :run and :changed
   (shared/ipc-channels.ts, main/ipc/program-update-handlers.ts,
   preload/index.ts): the app window only (appWindowSender), the input
   checked (session id, a known provider, the machine id's shape), one step
   at a time per tab.
4. Helper program start: no Rust change. The existing run mode only.
5. PTY: no argv construction change. Restart uses the existing restart,
   kill, tmux end and remote program restart paths; Tell uses the existing
   submitPrompt.
6. Network: one more anonymous GitHub API read (releases/latest), through
   the existing bounded request path of the Sentinel release-notes reader.

Not touched: the SSH statusline blast radius, the app updater's verification
path, webPreferences, credentials, adoption/migration (#520), account and
usage code.

### Proof

Unit tests per kind and provider (restart-control.test.ts,
remote-restart-control.test.tsx, restart-word.test.tsx, the strip and header
tests, tab-toast.test.tsx), the install step here and there
(main/program-update.test.ts, remote-helper/program-update.test.ts,
program-update-handlers.test.ts, shared/program-update.test.ts, the second
provider's remote-launch and Sentinel tests). 32 mutants (M01 to M32), each
red on its last run: among
them tmux not ended first, restart before install, a failed install that
restarts, a hostile version passed, the cmd token rule loosened, a helper tab
updated here, a stranger window, a restart with no warning, Tell that
restarts, an update through a shell, Updated said before the tab is back.

### Open points

- A remote Windows machine's update of the second provider is refused
  (Unknown install), and its own installer is refused everywhere (Installer
  only): both said in Known issues with the workaround.
- On Windows the second provider's local install ends the session first
  (npm cannot replace a running program there), so the terminal is not live
  during Updating in that one case.
- A release newer than the newest tested one is still advertised; the
  supported-range rule applies at launch, as before.
- Claude Code has no release reading of its own here: its update is known
  only from its screen notice, so its chip carries a version only when one is
  known.
- The tour (training-steps.ts) and the onboarding pages still name the old
  Restart menu; they are swept with the pre-go-live tour review.
