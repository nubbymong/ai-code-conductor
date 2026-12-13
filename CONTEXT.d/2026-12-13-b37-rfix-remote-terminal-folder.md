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
  same hand-over window, where a second Ctrl-C ends the program too. Also checked, and not
  this case: the holder refuses input frames once INPUT_QUEUE_FRAMES wait for a program that
  stopped reading (helper/src/serve.rs, CODE_BUSY), the one path that drops input; in the
  reported run the host terminal echoed the `^C`, so it was taken.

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

### Review fix round

- `partnerFolderLine` makes no line where the flow types a post-connect command (any text,
  spaces too) or a container's entry at the first prompt, the rule pty-manager keeps. Before,
  such a Terminal only tab got a line never typed: the partner's sign-in reading ran on every
  read of its post-connect phase, and the user's first key logged that a folder line was given
  up.
- Through the session helper, a Terminal only tab that enters a container (its Runtime, or a
  legacy docker post-connect command) starts in the home folder again (`plainTerminalLaunchOf`),
  as on the usual path, where no folder line comes before the container's entry: such a
  config's folder is one inside the container, so the host shell started there showed the
  fallback line on every open.
- The Feature Guide (and Ask Conductor) said a remote Terminal only tab opens at home; it now
  says the config's remote folder on both paths, and Known issues has one entry for the usual
  path: the partner's rules apply; a host whose first prompt is not a shell can get the line
  (workaround: Remote directory empty or `~`); an After connecting, run command still opens at
  home (workaround: `cd`, the folder and `&&` in the command, or the session helper).
- The changelog line trimmed to state and action.
- zsh Ctrl-C, a reading in the device check (remote_helper_e2e, Linux bash and macOS zsh
  legs): SIGINT sent to the wrapper's shell alone while its program runs, the case a Ctrl-C in
  the hand-over window makes. It records the process groups (the program's and the terminal's
  foreground group), whether the shell's stop ran at once or only once the program ended, and
  the same at the interactive shell after it (the usual path's prompt). It asserts only that a
  Ctrl-C to the terminal then leaves an interactive shell, the tab not ended. Readings:
  `ctrl-c-shell-only` in the leg's readings, and a line in the job's log.

### What stays open

- Usual SSH path, a Terminal only tab with a post-connect command: the command is typed at
  the first prompt in the home folder and no folder line follows. Ordering a folder line
  around that command is pty-manager.ts work (SSH statusline blast radius), not given to
  this lane.
- Usual SSH path on a Windows host whose config says auto, not Windows: the line is POSIX
  and the partner's rule types it at a prompt match (cmd.exe refuses `cd --`); a Terminal
  only tab now shares that accepted case.
- zsh Ctrl-C: not built, and the roadmap item is half done: do not mark the zsh Ctrl-C report
  as in beta. The candidate (zsh TRAPS_ASYNC) does not fit: under `zsh -il -c` job control
  (MONITOR) is on, so a program in its own foreground group gets the terminal's SIGINT and
  zsh does not, and TRAPS_ASYNC changes nothing for a program that takes Ctrl-C itself (a
  REPL, psql). It acts only in the hand-over window, where it would start the new shell while
  the program just started still owns the terminal. What the device check's reading showed
  in CI run 49088052016 (at d2da4cc1e), alike on zsh (macos-arm64, macos-x64) and on bash
  (linux-x64, linux-arm64): the program has its own process group and holds the terminal
  (its pgid is the terminal's foreground group: pgid = tpgid); a SIGINT to the shell alone
  does not stop it at once (stopAtOnce false); the program runs on, at the wrapper and at
  the interactive shell after it; the shell answered a terminal Ctrl-C about 1 s later. The
  hand-over window itself was NOT timed: the interactive half sends SIGINT straight to the
  shell's pid, which a terminal Ctrl-C reaches only inside that window. So parity (the lost
  first Ctrl-C is the shell's own hand-over window, as on the usual path and a local tab, not
  the wrapper's) is still an inference, not a reading. The report stays open: not in beta,
  not labelled in-beta, and the roadmap item is not done.
- `partnerFolderLine`'s `_sessionId` is unused; drop it the next time pty-manager.ts is open.
  pty-manager's log lines for the line still say "partner".

### CI

- Lane run 49083088145 at 86988cd21: green.
- Fix-round run 49088052016 at the tip d2da4cc1e: red on one leg only, Remote helper e2e
  (windows-x64), tests/e2e/remote-app-machine.spec.ts:2083 (the saved password test): the
  first Insights click after a relaunch got no answer in 30 s. Not re-run, and not counted as
  green anywhere: the tip has no fully green run. Its reading is a dated sighting in the start
  stall fragment (CONTEXT.d/2026-12-13-b37-start-stall-evidence.md). The CI decision for this
  lane is that reading together with the beta.37 aggregate's own CI run after the merge.

### ADR-009 note (for the pre-stable round)

Two touches near a security path, neither new in kind: the folder a remote launch starts
in (the helper's launch spec cwd, already held to `remoteFolderProblem` and
`launchFolderProblem` and given to the holder as a field, never a shell word), and a line
typed into a remote shell (the partner's `cd -- <folder>`, held to `remoteFolderProblem`
and quoted by `posixFolderOperand`, now typed for a Terminal only tab too). Betas skip the
pass by the owner's rule; both go in the pre-stable round.

Wider than the partner's: a partner's host is a shell host (its session runs there), but a
Terminal only tab can point at any host: a jump-host menu, network equipment, a host that asks
for a code at a prompt ending in `$ # > ~ %` with no sign-in word. The partner's sign-in check
is a word list, so such a prompt is a prompt match and gets `cd -- <folder>` whenever the
Remote directory is not home; at a code prompt that is one failed attempt. Known issues says so,
with the workaround (Remote directory empty or `~`). Candidate hardening for the round, both in
pty-manager.ts: type a Terminal only tab's line only where the session's own prompt pattern
also matches, or only on a config whose OS is set to unix.
