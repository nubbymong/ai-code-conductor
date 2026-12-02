## 2026-12-02 -- beta.26: sudo and a Terminal only tab's container through the remote session helper (ADR-030 parity row Containers and sudo; planning #488)

Premise checked at bd10fd16 (the b26 remote track, after #485, #486 and #487): OPEN. `routeSshTab`
kept every tab with a container on the usual path (`today('container')`), and every tab whose
config saves a sudo password for its post-connect command (`today('sudo')`, "which the session
helper does not type in this preview"); the user-facing copy listed both as not through the helper.
No helper capability carried a sudo prompt to the app. The planning #487 recheck item C1 was fixed
first, in its own commit.

- **The asker (`helper/src/sudo.rs`, `main.rs`).** The session helper program is sudo's
  `SUDO_ASKPASS`. With `AICC_SUDO_TOKEN` set and a first argument that is none of the helper's
  commands, it reads the session's record with the store's strict reader, connects to the holder
  as the list mode does, acks `core` and `sudo` (never `local`), sends one `sudo.ask` {id, token,
  prompt} and prints only a `sudo.answered` password; anything else exits 1 with nothing printed.
  `not-connected` (no app attached yet) is asked again every quarter second for at most 30 s. It
  writes nothing to standard error.
- **The holder (`serve.rs`, protocol section 15, capability `sudo`).** Offered last, on every
  system. An ask from a connection that acked `sudo` without `local` goes to the connection
  attached to the terminal when that one acked `sudo` beside `local`, under its attach gate, as
  `sudo.ask` {ask, token, prompt} with the holder's number; the app's `sudo.answer` {id, ask,
  secret?} goes back as `sudo.answered` or `declined`. At most 4 asks open, one per asker
  (`busy`); a connection that goes takes its asks with it (`not-connected` to their askers). The
  holder reads neither the token nor the password.
- **The app (`session.ts`, `index.ts`, `connection.ts`, `protocol.ts`).** A tab whose config saves
  a sudo password and has a post-connect command gets a fresh 32-byte token per start
  (`newSudoToken`), carried in the launch's environment with the store, the session and the helper
  path; the password is in no launch, argument, variable, file or log line. The fixed wrappers'
  `SUDO_STEP` takes those variables out of the shell's environment and makes `sudo`, for the
  command alone, `command sudo -A` with them given back to it (`SUDO_FORGET` drops the function
  after). The connection acks `sudo` only when asked and offered; `RemoteDriver.answerSudo` gives
  the saved password to the first ask carrying that launch's token (compared in constant time),
  once, before the CLI's first hook event or status line and within 120 s, and declines every
  other ask, with a log line naming why (never the token or the password).
- **Route (`route.ts`).** The `sudo` reason is gone: a saved sudo password goes through the helper
  for a Terminal only, Claude Code or Codex tab. A Terminal only tab whose Runtime is a container
  goes through the helper on the post-connect checks: `plainTerminalOf` joins its command and
  `composeRuntimeCommand(runtime)` with `&&`, so the container is entered in its login shell and
  leaving it is the shell on the machine; partners never enter. A CLI tab in a container keeps the
  usual path (`container`, now saying why: its CLI would run where the helper is not). Any tab
  whose Runtime the app does not compose (a container name or folder it refuses, an unknown
  Runtime type) keeps the usual path, which refuses it and says why (`containerUnread`); a Codex
  config starts nothing with `HELPER_ONLY_STEP.containerUnread`.
- **Scope kept honest.** One answer per start: a second sudo on a machine set to ask every time
  (`timestamp_timeout=0`) fails, a known issue with the workaround (one `sudo sh -c`). Only a sudo
  the command calls by that name is answered (not one inside a script, `/usr/bin/sudo`, `su`,
  `doas`, or one typed later). The threat model of the token and the asker is left for the
  pre-stable ADR-009 pass (planning #320), with the files named in the report. The Rust was not
  compiled on the authoring machine (no cargo there): CI's Helper job is its first compile.
- **Tests.** `remote-sudo.test.ts` (launch variables, token, specs, the answer window, once, wrong
  token, a hook event and a status line closing it), `session-helper-connection-sudo.test.ts` (ack,
  strict ask reading, answer sending and holder errors), the fake holder's `sudo` support, the
  route tests (container and `containerUnread` cases, sudo now through), `pty-manager-route` (a
  Terminal only container through the helper; the sudo answer through the fake holder for a
  Terminal only and a Claude Code tab), the pinned wrapper text in `helper-protocol.md`;
  `post-connect-sh.test.ts` gains the sudo function's cases per shell (CI and VM only). Rust:
  `sudo.rs` unit tests and `helper/tests/sudo.rs`. Live: `tests/live/remote-sudo.live.ts` in the
  dispatch-only `remote_helper_e2e` job, with a sudo that asks for a random password of the run
  (sudoers limited to the container engine) and a running container: plain sudo answered; a
  Terminal only tab entering the container with the engine's sudo answered; a wrong password
  given once, sudo's next try declined and the command failing; a CLI stand-in wrapper's sudo
  answered; Remove.
- **Not reachable live, and why.** A Claude Code or Codex CLI itself (none on the runner; the
  wrapper is driven with a stand-in), the CLI's first hook event closing the window (unit tested),
  `timestamp_timeout=0` (the runner's sudoers is not changed beyond one rule), the Windows ssh
  client and the app's named pipe (the runner is Linux), a rootless engine with no sudo, and a
  login shell outside the sh family (unit tested on the route).
