## 2026-12-13 -- beta.37 lane RFIX: a remote Terminal only tab opens in its folder; the zsh Ctrl-C report

Lane RFIX (branch fix/b37-remote-terminal-folder-ctrl-c, base f4508f7bd), roadmap item
"Remote fixes: a Terminal-only tab opens in its folder; Ctrl-C kept on a zsh host" (the
approved go-live roadmap of 11 Dec 2026). Two reports from the private planning backlog:
the remote Terminal-only folder report and the zsh Ctrl-C report.

### Premise

- Terminal-only folder, through the session helper: OPEN. `remotePlainLaunchSpec`
  (src/main/remote-helper/session.ts) launched a Terminal only tab's login shell in the
  machine's home folder; only a partner terminal used the session's folder, and only a
  partner had the home folder to fall back on (index.ts `plainTerminalPty`).
- Terminal-only folder, over the usual SSH path: OPEN. `partnerFolderLine`
  (src/main/ssh-partner-folder.ts) gave its guarded `cd -- <folder>` line to a partner id
  only, so a Terminal only tab stayed at home.
- zsh Ctrl-C: UNKNOWN. The 0x03 path was read end to end and nothing swallows or rewrites
  it: RemoteHelperPty.write sends it raw, the holder writes it raw to the pty master, the
  host pty keeps default termios (ISIG on) and the login shell is its session leader. The
  one failing run (macos-x64, "Run the remote helper device check": "no interactive shell
  answered after Ctrl-C" after 30.9 s) shows in its uploaded transcript that the host
  terminal echoed `^C` (SIGINT was generated) and that no shell read the next lines for
  30 s; the loop variant passed. Which process group got the SIGINT, and when zsh ran its
  INT trap (`postConnectStopGuard`), was not read. The report's mechanism (a Ctrl-C before
  the program has the terminal, the trap held until the program ends) is inferred; an
  interactive zsh at its prompt (the usual path's typed line, a local zsh tab) has the
  same hand-over window, where a second Ctrl-C ends the program too.

### What was built

- Through the session helper (session.ts, index.ts): every plain terminal, a Terminal only
  tab's as a partner's, starts in the session's folder there (`sessionFolderOn`, by the
  machine's own rules, Windows included); a post-connect command runs in that folder; a
  folder not on the machine is launched again in the home folder, with its one line
  (`cwdFallback` for every plain terminal).
- Over the usual SSH path (ssh-partner-folder.ts): `partnerFolderLine` answers for every
  shell-only session, on the partner's rules unchanged. pty-manager.ts is not touched: it
  types the line at the first prompt only where no post-connect command is typed there.
- Tests, red first (9 red, then green): route-plain-terminal, windows-launch,
  pty-manager-route (the folder, and the home folder with one line when the folder is not
  there), pty-ssh-partner-folder (a Terminal only session's cd line, its guards, none with
  a post-connect command). The live device check's Terminal only tab now opens in a folder
  of the run's (remote_helper_e2e).
- A fix line in the 2.1.3-beta.37 changelog entry.

### What stays open

- Usual SSH path, a Terminal only tab with a post-connect command: the command is typed at
  the first prompt in the home folder and no folder line follows. Ordering a folder line
  around that command is pty-manager.ts work (SSH statusline blast radius), not given to
  this lane.
- Usual SSH path on a Windows host whose config says auto, not Windows: the line is POSIX
  and the partner's rule types it at a prompt match (cmd.exe refuses `cd --`); a Terminal
  only tab now shares that accepted case.
- zsh Ctrl-C: not built. The candidate (zsh TRAPS_ASYNC) runs the stop while the program
  still runs, so a program that takes Ctrl-C itself (a REPL, psql, an inner ssh) would
  share the terminal with the new shell. Evidence to read first, on the remote-helper-e2e
  macOS legs (zsh login shell), device check step, with a Ctrl-C sent without waiting for
  the program: the program's process group, the terminal's foreground group and when the
  trap runs, and the same for a typed line at an interactive zsh. A race: one run may not
  show it.

### ADR-009 note (for the pre-stable round)

Two touches near a security path, neither new in kind: the folder a remote launch starts
in (the helper's launch spec cwd, already held to `remoteFolderProblem` and
`launchFolderProblem` and given to the holder as a field, never a shell word), and a line
typed into a remote shell (the partner's `cd -- <folder>`, held to `remoteFolderProblem`
and quoted by `posixFolderOperand`, now typed for a Terminal only tab too). Betas skip the
pass by the owner's rule; both go in the pre-stable round.
