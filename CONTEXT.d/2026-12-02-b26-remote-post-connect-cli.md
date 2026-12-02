## 2026-12-02 -- beta.26: a Claude Code or Codex tab's post-connect command through the remote session helper (ADR-030 D8; planning #486)

Premise re-checked at 105c73ad (fix/b26-remote-shapes, after #485): OPEN. `routeSshTab` still sent
every CLI tab with a post-connect command the usual way (`if (!i.shellOnly) return
today('postCommand')`, `ROUTE_WHY.postCommand` "it runs a post-connect command"), and a Codex
config with one started nothing (`HELPER_ONLY_WHY.postCommand`). The Terminal only shape was done
by #485 on this branch.

- **Route (`src/main/remote-helper/route.ts`).** The `shellOnly` gate is gone: a CLI tab's
  post-connect command goes through the helper as a Terminal only tab's does, with the same two
  exceptions and their honest reasons, `ROUTE_WHY.sudo` (a sudo password saved for the command:
  the usual path types it at the command's sudo prompt, the helper types nothing) and
  `ROUTE_WHY.postCommandShell` (a login shell outside the sh family), and a third of a CLI tab's
  own, `ROUTE_WHY.postCommandOpens` (below). A Codex config in any of them starts nothing and
  says so (its `HELPER_ONLY_STEP`). `ROUTE_WHY.postCommand`, `HELPER_ONLY_WHY.postCommand` and
  `HELPER_ONLY_STEP.postCommand` are gone: no shape is left that they would name.
- **A command that opens a shell of its own (`src/shared/post-connect-shape.ts`).** Through the
  helper the command is a step before the CLI, so after `sudo -i`, `su`, `ssh inner`, a tmux or
  screen attach, `docker exec -it`, `nix develop` or any `exec` the CLI would start only once
  that shell ends, on this machine, as this user; the usual path types the CLI into that shell.
  D14 (no saved shape worse off) keeps such a tab on the usual path: a reading of the command's
  text (simple commands, quoted words, getopt-read options; it looks past sudo, doas, env and the
  like) that knows the usual ways in. A Terminal only tab's command is not read (its shell comes
  after the command either way, D20). A way in it does not know stays a known issue with a
  workaround.
- **Launch (`remoteLaunchSpec`, `session.ts`; `remoteLaunchOf`, `index.ts`).** With a command
  (a `PreLaunch`, its text and the CLI's name), `argv` is the login shell `-il -c` with the fixed
  `POST_CONNECT_CLI_WRAPPER`, then the shell's path, the session's folder, the stand-in's folder
  or empty, the CLI's name, and the CLI's program and arguments exactly as without the command;
  `cwd` is the home folder (where the usual path types the command); the command is in `env` as
  `AICC_POST_CONNECT`, never in `argv` or a log line (the log line says only ", its post-connect
  command first"). The wrapper unsets the variable, runs the command (`eval`), and on status 0
  goes to the session's folder (the usual path's setup line does `cd -- <remote folder>` after
  the command), puts the stand-in first on PATH after what the command put there, unsets its own
  variables and execs the CLI, with what the command exported. A failed command, one stopped by
  Ctrl-C (the #485 stop guard), or a folder not there: one line saying why, and the user's shell,
  interactive, in its place. `exit` in the command ends the tab with its status. Sign-in
  (`signInPty`) never runs the config's command.
- **A #485 fix found here (own commit).** bash exports a function under an rc file's `set -a`
  (also in its POSIX mode), so the #485 wrapper's `exit` and `logout` reached the shell after the
  command and every bash started from it, where an `exit` passed by a script's EXIT trap.
  `forgetOnBash` unsets the wrapper's functions on bash before the shell or the CLI takes its
  place, on every way out. Probed with Git for Windows' bash under `BASH_ENV`: leaked on all
  three ways out before, none after.
- **Deviations from D8's text, recorded in ADR-030's D8 note.** The CLI starts in the session's
  folder, not the folder the command left; the plain shell is opened at once, not offered behind
  a button; a prompt or function the command sets without exporting it does not carry over.
- **Tests.** `route-post-connect-cli.test.ts` (new: route decisions, launch shapes, the wrapper
  pinned, the protocol document carrying both wrappers, `remoteLaunchOf` for Claude Code and
  Codex); `post-connect-shape.test.ts` (new: 63 ways in and 47 steps); `post-connect-sh.test.ts`
  (new, HOST QUARANTINE, CI only: both wrappers on /bin/sh, bash, dash and zsh where present,
  `set -a` under BASH_ENV on bash); the route, Codex and persistent tests moved from
  "post-connect keeps the usual path" to the sudo, shell and opens-a-shell cases and a spawn
  through the helper; the case guard lists the CLI wrapper. Live (`remote-helper-device.live.ts`,
  the dispatch-only `remote_helper_e2e` job): a Claude Code tab's command first in the home
  folder, then the fake CLI in the session's folder with the export and without the variable,
  nothing on a command line or in a log; a failing command and a Ctrl-C'd loop leave no CLI, one
  line and a shell.
- **Not reachable live, and why.** A login shell outside the sh family, a saved sudo password,
  a command that opens a shell, password or passphrase sign-in (#487) and containers (#488)
  keep the usual path; zsh, dash and ksh as the login shell (the runner's is bash;
  `post-connect-sh.test.ts` runs the wrapper text under those shells, with no terminal, so Ctrl-C
  there is from local probes only); a real Codex CLI on the runner.
- **Open.** A sign-in tab from the Machines page can borrow the target of a config with a
  post-connect command (`signInConfigFor` takes such a config), and never its command (the tab's
  `sshConfig` carries the target alone, and `signInPty` drops `postCommand`; both tested since
  the review fix round); a Codex session in Plan mode whose command takes about two minutes or
  more misses its `/plan` (REMOTE_FIRST_COMMAND_WAIT_MS), a known issue with a workaround; a
  command that opens a shell in a way the reading does not know runs the CLI only after that
  shell ends, on this machine, a known issue with a workaround; the Watchdog's clock runs from the
  launch, the command's time included; the adversarial pass on route, session, index and
  post-connect-shape (PTY argv, remote exec) is deferred to pre-stable by the owner's beta rule
  (planning #320).
