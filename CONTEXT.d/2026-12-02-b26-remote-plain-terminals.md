## 2026-12-02 -- beta.26: Terminal only SSH tabs, partner terminals and the attach shape (D20) through the remote session helper (planning #485)

Premise re-checked at e2da7bc3 (2.1.3-beta.25): `routeSshTab` still sent every plain terminal the
usual way (`today('shellOnly')`), so a Terminal only SSH tab and every SSH partner terminal used the
old SSH branch whatever the switch said, and a Codex config's plain terminals started nothing.

- **Route (`src/main/remote-helper/route.ts`).** A plain terminal (`shellOnly`: a Terminal only tab
  or a partner) takes the same checks as a Claude Code tab (switch, Windows app, container,
  password, Windows host, machine added, checked, this build's helper) and goes through the helper
  with the away clock, never kept (`persistentTab(ssh, shellOnly)`): its usual-path connection is
  never wrapped in tmux either, so it ends with its tab on both paths. No tmux standing or logind
  read holds it back. `ROUTE_WHY.shellOnly` is gone. A Terminal only tab's post-connect command
  goes too, except two cases that keep the usual path with their own honest reason:
  `ROUTE_WHY.sudo` (its config saves a sudo password for that command; the usual path types it at
  the command's sudo prompt, and the helper types nothing) and `ROUTE_WHY.postCommandShell` (the
  machine's login shell is not of the sh family, where the wrapper below cannot run). A container
  keeps the usual path, said in a plain terminal's words (`PLAIN_WHY.container`). A Claude Code
  tab's route is unchanged (its post-connect command is D8, planning #486).
- **Launch (`remotePlainLaunchSpec`, `session.ts`).** The machine's login shell, `-il` (sh family)
  or `-l`, in the home folder for a Terminal only tab (as the usual path opens it) and in the
  config's remote folder for a partner (no typed `cd` line), with the account's own variables and
  the terminal's, and nothing of any provider: no session files, host reads, signals or Watchdog.
  D20, by ADR-030 protocol change 10 (a fixed wrapper around the login shell): the command is
  carried in the launch's environment (`AICC_POST_CONNECT`) and run by a fixed wrapper
  (`POST_CONNECT_WRAPPER`) in the login shell, which
  unsets the variable before `eval`, then `exec "$0" -i`: an interactive shell in its place with
  what the command exported and the folder it moved to. The command is never in an argv or a log
  line. Change 10 speaks of a consent screen showing the command; none is added here, because the
  usual path already types a Terminal only tab's command unasked (it asks only where it cannot
  read the prompt), so the helper path asks no more than it did. `plainTerminalPty` (`index.ts`) reports `through-helper` at start; the command bar treats
  that state as a partner's shell (`CommandBar.tsx`), since the helper signs in by key with no
  prompt in the terminal.
- **Known gaps, documented with workarounds (app-knowledge.ts).** What the command sets without
  exporting (functions, aliases, the prompt) is lost at the `exec`, and the rc files run twice; a
  partner whose remote folder is missing on the machine does not open (the usual path opened it at
  home) and now says "its login shell could not be started in <folder>" rather than Claude Code
  (`RemoteHelperPty.programName`).
- **Live coverage.** Three steps in `tests/live/remote-helper-device.live.ts` (the dispatch-only
  Remote helper e2e job, which now installs tmux): a Terminal only launch (login, interactive,
  home, rc read, no session folder, exit ends it), a partner launch (its folder, nothing typed), and
  the D20 attach (a tmux session started outside the tab, attached, typed into, detached back to an
  interactive shell with the variable gone, the command on no wrapper's command line, the tmux
  session alive after the tab closed). Not reachable there: a non-sh login shell, a sudo-saved
  command (stays usual by route), password and passphrase sign-in (#487), containers (#488).
- **ADR-009.** PTY argv and remote exec construction changed (route.ts, session.ts, index.ts); the
  pass is deferred to pre-stable under the owner's beta rule and the files go on planning #320.

### Review fix round (same day)

- **Ctrl-C in the post-connect command.** With no trap, an interactive bash running a command
  list gives the rest of the list up when its foreground job dies of SIGINT (jobs.c,
  `executing_list`), so the `-c` shell exited and the tab ended where the usual path leaves a
  prompt. `POST_CONNECT_WRAPPER` now sets `trap 'unset aicc_post_connect; exec "$0" -i' INT` for
  the command only (`trap - INT` after it). Probed on this PC with a child that dies of SIGINT
  (`sh -c 'kill -INT $$'`) under Git Bash's bash and dash in ConPTY: bash and dash both reach an
  interactive shell, the variable gone; a plain `trap : INT` (the review's sketch) made a loop in
  the command unbreakable in dash, so the trap starts the interactive shell itself. Left as a known
  issue with a workaround: on a bash login shell, Ctrl-C inside a loop written in the command
  still ends the tab (bash ends a loop's list at once with SIGINT trapped and runs no trap). A live
  step sends a real Ctrl-C on the CI host.
- **A partner's missing folder.** `RemoteSessionOptions.cwdFallback` (the home folder, for a
  partner): a launch the holder answers `io` is sent once more there (the holder takes a later
  launch after a failed one), and the tab gets one line naming the folder and why; the log names
  no path. The known issue for it is gone. A live step proves the real holder's second launch.
- **Started nothing is no shell.** Every note start (`startsNothing`, `helperOnlyNotStarted`,
  `signInNotStarted`) and the flow-state catch-up now carry `nothing: true` beside
  `through-helper`; the command bar counts such a partner as not at its shell and says why on a
  press (preload and renderer types widened, a type-only change).
- **Wording.** The shell family is named as `machines.ts` reads it (bash, zsh, sh, dash, ksh,
  mksh, ash or yash), and a container config's partner is said to go through the helper on the
  machine itself (`partnerSshOf` drops the container). `helper-protocol.md` now describes the
  plain terminal's launch and the wrapper; change 10's consent-screen clause is recorded there as
  not built.
- **Tests.** remote-review's plain-terminal case expects through-helper; pty-manager-route adds the
  output count, late output after a close, the folder fallback (and none for a Terminal only tab),
  and a plain terminal holding no config under tmux on either path; the Codex route test pins
  `nothing` on every note start and its catch-up; the command bar pins the started-nothing note.
  The D20 live step's tmux server is killed in an outer finally.

### Recheck fixes (same day)

- **C1, a partner's second launch.** The home-folder retry now asks `heldLaunchFailed`: the
  holder's own `io` answer ("could not start the program", `helper/src/serve.rs`) on a connection
  that is still open. A link that closes under the launch fails it at once with an `io` of this
  computer's (`connection.ts`: the connection is closed, closed, or a failed write); such a launch
  is not made again, and the tab names the session's folder, never the home folder. The fake
  holder gained `dropOnLaunch`.
- **C2, Ctrl-C in a loop on bash.** `postConnectStopGuard` replaces the INT trap for bash outside
  its POSIX mode with an EXIT trap: bash's `-c` path reaches exit_shell after Ctrl-C anywhere in
  the command (with no INT trap the whole line is given up; with one, a loop ends with no trap
  run), and exit_shell runs the EXIT trap, which starts the interactive shell. Two other ends
  would reach it and pass by it: `exit` or `logout` in the command (shadow functions that clear
  the trap first, defined through `eval` because dash refuses a function named after a special
  builtin when it parses the line) and the helper's hangup when the tab closes (a HUP trap clears
  it and exits 129). Every other sh-family shell keeps the INT trap. `BASH_COMMAND` cannot tell an
  explicit `exit` apart (inside `eval` it reads the eval line), and `exec` runs no EXIT trap; both
  probed. Probed on this PC under Git Bash's bash 5.2 and dash in ConPTY: a single program and a
  loop stopped by Ctrl-C reach an interactive shell with the variable gone, `exit 7` and
  `false; exit` end with 7 and 1, a hangup ends
  with 129, and the command's export and cd carry over. The known issue is gone; the live job
  now sends Ctrl-C to a loop too, and checks that `exit 3` in the command ends the tab with 3.
- **Found with #486: the wrapper's own functions.** bash exports a function under an rc file's
  `set -a` (in its POSIX mode too), so the wrapper's `exit` and `logout` reached the shell after
  the command and every bash started from it, where an `exit` passed by a script's EXIT trap.
  `forgetOnBash` (`session.ts`) unsets them on bash before the shell takes its place, on both
  ways out (after the command, and from the stop guard). Probed under Git for Windows' bash
  with `BASH_ENV` holding `set -a`: the functions were in the next shell's environment before,
  and are not now.
