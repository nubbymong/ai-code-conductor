## 2026-12-02 -- beta.26: review fix round for a CLI tab's post-connect command through the session helper (planning #486)

The independent review of 3a9e3d66 (fix/b26-remote-shapes) found one MAJOR, two MINOR and three
NIT findings. All are fixed on this branch, each in its own commit naming planning #486.

- **MAJOR: the command saw the wrapper's arguments.** `POST_CONNECT_CLI_WRAPPER` ran the user's
  command (`eval`) while `$1` to `$3` (the session's folder, the stand-in's folder, the CLI's
  name) and the CLI's program and arguments were still its positional parameters. A script the
  command sources with no arguments of its own shares them in bash, zsh and dash, so a setup
  script that reads `$1` as its folder (Yocto's `oe-init-build-env`) took the session's folder,
  and one that shifts its arguments away left `cd`, `shift 3` and `exec "$@"` with nothing: no
  CLI, no line, the tab ended. Now the wrapper keeps `$1` to `$3` in `aicc_dir`, `aicc_bin` and
  `aicc_cli`, keeps the CLI's program and arguments in `aicc_exec` as single-quoted words
  (`KEEP_CLI_ARGS`: parameter expansion and builtins only, a `'` written `'\''`), clears them
  with `set --`, runs the command, and only after it gives the CLI's back with
  `eval "set -- $aicc_exec"`. The eval is not wrapped in a function (a `declare` in the command
  would then be local). argv is unchanged (each argument stays its own, under the holder's
  per-argument limit). Probed under Git for Windows' bash, sh (bash's POSIX mode) and dash:
  `$#` is 0 in a sourced script, and eleven awkward arguments (quotes alone and at either end, an
  empty one, a newline, a backslash, `$HOME *`) reach the CLI whole after `set --` and `shift`
  in the command; the old text gave the script 18 arguments and refused the shift.
- **MINOR: a harmless failure starts no assistant, and Restart fails the same way.** The failed
  line now ends "If the command can fail for a harmless reason, end it with ; true in the
  config's After connecting, run, and <CLI> starts anyway." A known issue says the same, with
  what the usual path does instead (it asks whether to launch anyway); the Machines section, the
  Settings switch text, the route line, the tip and the user guide carry the workaround.
- **MINOR: a sign-in tab never takes its config's command, now tested on both sides.** A renderer
  test opens a sign-in tab from a config with a post-connect command and a saved sudo password and
  checks its `sshConfig` holds the target alone; a main test spawns a sign-in whose ssh carries a
  command and checks the launch has neither the wrapper nor `AICC_POST_CONNECT`.
- **NITs.** The #486 fragment's Open bullet says what is true now (a sign-in tab borrows such a
  config's target, never its command); the Machines page's route line says a Codex session in
  the sudo and shell cases starts nothing and says what to change; the beta.26 changelog line
  (kept out of the repo until the cut) matches the #485 line's precision.
- **Tests.** `route-post-connect-cli.test.ts` (the wrapper pinned again, and its arguments
  cleared before the command and given back only after it), `post-connect-sh.test.ts` (HOST
  QUARANTINE, CI only: a sourced script sees `$#` 0 and shifts none of the CLI's; a command that
  sets and shifts leaves the eleven awkward arguments whole; the failed line's hint),
  `app-knowledge-post-connect-cli.test.ts` (new), `host-sign-in-post-connect.test.ts` (new), and a
  sign-in case in `host-accounts-launch.test.ts`. Live (`remote-helper-device.live.ts`, the
  dispatch-only `remote_helper_e2e` job): e2e-d8-4 sources a setup script that prints `$#` and
  shifts, then reads the fake CLI's own command line on the host against the launch's.
- **Not reachable here.** `post-connect-sh.test.ts` and the live step run only on CI (this PC
  has no zsh, and the quarantine keeps real-shell tests off it); the probes above stand in for
  bash and dash. The ADR-009 pass on the wrapper (remote exec) stays deferred to pre-stable by
  the owner's beta rule (planning #320).
