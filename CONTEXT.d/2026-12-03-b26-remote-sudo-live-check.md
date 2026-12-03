## 2026-12-03 -- planning #488 live check fix round: sudo-rs on the runner, and a sudo that asks for nothing

The first dispatch of the Remote helper e2e job at 540a87d45 went red in two of the sudo check's
eight steps (the wrong saved password, and a second sudo after `sudo -k`): each timed out
waiting for `[sudo] password` in the tab. The unit suite and the Helper job (its terminal test of
the asker included) were green at that head. The job's readings (`sudo-readings.json`, what each
tab showed) and its set-up log gave the cause: the runner image is now ubuntu-26.04, whose `sudo`
is sudo-rs.

- **The wrong-password step (the test's premise).** The tab showed
  `sudo: Authentication failed, try again.` then `[sudo: authenticate] Password: `: the app
  answered the first try, declined the next, and the asker asked in the terminal as designed.
  The step waited for the original sudo's prompt text, which sudo-rs never gives. The asker
  writes the prompt sudo gave it, so the live file now reads either sudo's prompt (`PROMPT`),
  waits for the app's decline first (a clearer failure), and counts prompts with the same pattern
  in the steps that must show none (on sudo-rs those passed with nothing checked).
- **The second-sudo step (a real fault).** The tab showed
  `--reset-timestamp cannot be used together with --askpass`: the wrappers' `sudo` function made
  the command's `sudo -k` into `sudo -A -k`, which sudo-rs refuses (the original sudo takes it),
  so the command failed before its second sudo. On a machine with sudo-rs, any post-connect
  command with `sudo -k`, `-K`, `-V` or `-h` would have failed the same way on the helper path,
  where the usual path runs it. Decision: those forms, alone, and their long names, run as typed,
  with no `-A` and none of the askpass variables (`SUDO_ASKS_NOTHING` in session.ts); `-k` with a
  command after it asks, so it keeps `-A`. Not changed: the asker (Rust), which did what the
  protocol says; its comments, the protocol and the Rust test's comment no longer say that sudo
  counts a failed try when the asker has no terminal (the original sudo stops asking instead).
- **State between steps.** Each live step now leaves no tab open, no machine in use and no sudo
  time stamp of the account's (`sudo -K` over ssh, noted in the readings), passed or failed, so
  a red step cannot turn the next one red. The control step notes which sudo the runner has.
  This file changes no account password, so there is none to put back.
- **Tests.** `remote-sudo.test.ts`: the step's pinned text, and the forms that ask for nothing
  read out of it (red under the old text, a form dropped, or `-A` given to them);
  `post-connect-sh.test.ts` (CI only): each form run as typed on every sh-family shell, and
  `sudo -k x` still `sudo -A`. The protocol's pinned wrappers, section 15's prose and ADR-030's
  parity row say the same. The live file cannot run off the CI runner; it was type-checked with
  a strict tsconfig and read against the code step by step. That type-check also found the
  driver tests' connection stand-in in `remote-sudo.test.ts` passed where a HolderConnection is
  typed (eight errors the project's typecheck, which skips tests, never saw); it now goes
  through one cast.
- **Security notes for planning #320.** Touched: `src/main/remote-helper/session.ts`
  (`SUDO_STEP`), `tests/live/remote-sudo.live.ts`, `tests/unit/remote-helper/remote-sudo.test.ts`,
  `tests/unit/remote-helper/post-connect-sh.test.ts`, `helper/src/sudo.rs` and
  `helper/tests/sudo.rs` (comments only), the protocol and ADR-030. A form run as typed is given
  no token, store, session or askpass, so it carries less than before; no password is in any
  argument, variable or log line.
