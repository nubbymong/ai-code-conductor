## 2026-12-02 -- beta.26: password sign-in through the remote session helper (ADR-030 P2; planning #487)

Premise re-checked at 981a076a (the b26 remote track, after #485 and #486): OPEN. `routeSshTab`
sent every tab whose config keeps a password the usual way (`if (ssh.password) return
today('password')`, "the session helper uses key sign-in only in this preview"), the Machines
page refused to add such a config (`candidates()`, `hasPassword`), every exec ran with
`BatchMode=yes`, and the user-facing copy listed password sign-in as not through the helper.
ADR-030's probe P2 ran (its one failure: an askpass in a folder whose name has a letter outside
ASCII is never started by the Windows ssh client); the askpass itself was not built.

- **The askpass (`helper/src/askpass.rs`, `main.rs`).** The session helper program is ssh's
  `SSH_ASKPASS` (`SSH_ASKPASS_REQUIRE=force`, OpenSSH 8.4+). With `AICC_ASKPASS_TOKEN` set and a
  first argument that is none of the helper's commands (a test pins the usage line against the
  list), it sends one line, `AICC-ASKPASS 1 <token> <prompt as hex>`, to the endpoint in
  `AICC_ASKPASS_ENDPOINT` (Windows: `\\.\pipe\aicc-askpass-<32 hex>`, through the transport's
  identification-only connect; Linux: `askpass.sock` in a 0700 folder of the user's, the peer's
  uid checked), and prints the answer only for `ok <hex>` (no zero byte or line end, at most
  1024 bytes). It writes nothing to standard error and wipes its buffers.
- **The server (`src/main/remote-helper/askpass.ts`, no Electron).** `AskpassBroker`: one
  lazily opened endpoint per run, a random 32-byte token per ssh. It releases the saved password
  once per ssh, only at ssh's own `<user>@<host>'s password: ` prompt whose user is the target's
  and whose host is the target's or a name `ssh -G` gives it (hostname, hostkeyalias), and reads
  at most 4 prompts; a passphrase, a host key question, a code and a keyboard-interactive
  prompt are refused. A password the machine refused (255 and `Permission denied` after a
  release) is not sent again for that target and that password (a salted print) until the user
  presses Check or Add (`retry`) or saves another password, so automatic steps cannot lock an
  account. `savedPasswordFor` reads the configs of that host, port and user: one password, or
  none with a reason (they differ; the credential store did not open it). Refused before ssh
  starts, with the reason: no helper program, its path not ASCII, ssh older than 8.4, a password
  past 1024 bytes or with a line break. Nothing logs a password or a token.
- **ssh (`ssh-exec.ts`).** A machine whose config keeps a password: `BatchMode=no`,
  `NumberOfPasswordPrompts=1`, `PreferredAuthentications=publickey,password`, and
  `StrictHostKeyChecking=yes` even on a first connection (a new key is never accepted with a
  password in play). The lease's variables join the allow-list's; the password is in no argument,
  variable or file. A refusal starts no ssh (`signInRefused`, final); the lease's words name a
  refused password (`signInNote`); the key-only words now say what to do about a passphrase.
- **Route and Machines.** `RouteInput.passwordSignIn` (the broker's `problem()`, null when it can
  run): such a tab goes through the helper on the same checks as a key tab, every shape (Claude
  Code, Codex, a Terminal only tab, a partner, SSH and SSH Persistent, a post-connect command);
  where it cannot, `ROUTE_WHY.password` names why after a colon (absent: `PASSWORD_SIGN_IN_ABSENT`),
  and a Codex config starts nothing with `HELPER_ONLY_STEP.password`. The Add list offers such a
  config by the same rule; Add and Check call `retry`. The broker is built on Windows only, in
  `remote-machines-handlers.ts` (program `bundledHelperPath`, password `loadCredential`). A host
  sign-in tab may now use a password config (`signInConfigFor`, key configs first).
- **Scope kept honest.** A key's passphrase is not answered (every step is a connection of its
  own, so it would be asked many times): agent only, a known issue. Not built: the in-process SSH
  library P2's decision line named; the non-ASCII folder and an ssh before 8.4 keep the usual path
  with a known issue. The Node named pipe has libuv's default security, not the helper's
  owner-only descriptor; the token, one ssh's own, is what gates a release (ADR-009 pass, #320).
- **Tests.** `askpass.test.ts` (broker: prompt rules, once, cap, tokens, hosts, refusal and retry,
  `savedPasswordFor`, the real pipe or socket round trip), `ssh-exec-password.test.ts`,
  `route-password.test.ts`, the password cases in `machines.test.ts` and `pty-manager-route.test.ts`;
  the route tests that pinned `ROUTE_WHY.password` now pin the composite reason; Rust:
  `askpass.rs` unit tests and `helper/tests/askpass.rs` (the program against a stand-in server on
  Windows and Linux). Live: `tests/live/remote-password.live.ts` in the dispatch-only
  `remote_helper_e2e` job, against a second sshd on 127.0.0.1:2223 with password sign-in on and key
  sign-in off and a random password of the run in a 0600 file: a key-only control refused; Add,
  Check and a Terminal only tab with the password released once per ssh; a wrong password refused,
  held back, retried by Check; a name with an unknown host key refused before any release with
  known_hosts unchanged; Remove; the password in no argv, environment, log line or reading.
- **Not reachable live, and why.** The Windows ssh client and the app's named pipe (the runner is
  Linux; the pipe server is unit tested on Windows, the helper's Windows askpass by the Helper
  job), a non-ASCII app folder and an ssh before 8.4 (refused before ssh, unit tested), a
  keyboard-interactive-only host and a passphrase key (not answered by design).
