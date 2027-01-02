## 2026-12-10 -- beta.34 lane NS: the tab's name is Claude Code's session name, both ways

What changed. The app now hands Claude Code the tab's name at every start
(`--name`), and a `/rename` inside Claude Code renames the tab. The user never
types `--name` and it is not a setting. The name is the tab's own name, else
its config's (TerminalView passes it as `configLabel` on every pty:spawn), so a
fresh start, a Restart, an exact resume, Restart and pick a conversation, a
carried conversation and an account switch all carry the name as it is then.
A rename in the app while Claude Code runs is handed over at the next start;
nothing is typed into a running session.

The old comment in pty-manager.ts ("--name is deliberately NOT passed") is
retired. `--name` works on Claude Code 2.1.332 (capture runs 48125486280 and
48139820044: the prompt border and the terminal title carry the name). The
April 2026 removal (v1.3.2) was the PowerShell line's quoting, not the option.

### Per tab kind (how each one was proved)

- Local tab, direct start on Windows (native claude.exe): `--name` and the
  name as one argument after the app's options, before the user's words,
  written by `windowsArgument`. No shell reads it. Proved:
  session-name-launch.test.ts (direct, C runtime and CommandLineToArgvW models,
  hostile names) and pty-session-name-local.test.ts (real spawnPty, Windows).
- Local tab, line typed into the shell (every start off Windows; on Windows
  the Start in PowerShell switch, an npm install, the resume list): the name
  rides a new session variable `CCC_SESSION_NAME` (set in pty-manager before
  the shell starts, from `sessionNameEnvValue`), and the line carries only
  `--name ${env:CCC_SESSION_NAME}` or `--name "$CCC_SESSION_NAME"`, as Ask
  Conductor's question already does. On Windows the line starts with
  `$PSNativeCommandArgumentPassing = 'Legacy'`, and the value is the name in
  double quotes with `"` as U+201D, `%` as U+FF05, `!` as U+FF01 (kept where Claude Code is an .exe) and no trailing backslash.
  So PowerShell 5.1, PowerShell 7 (Legacy), cmd.exe for npm's claude.cmd, and
  both Windows argument rules read it back as one argument. Off Windows the
  name arrives exactly. Proved: session-name-launch.test.ts (binder x parser
  matrix with a cmd.exe syntax check; real sh, bash, zsh, dash, ksh with stub
  programs, off Windows in CI) and pty-session-name-local.test.ts (fresh,
  exact resume, resume list, Restart after an app rename, Ask, empty name).
- Local tab through the session helper: the helper is handed the same
  program, arguments and environment as node-pty, so it carries the same
  name. Its status comes from the same local bridge.
- Legacy SSH tab (the usual SSH path): on a POSIX host `--name '<name>'`
  single-quoted in claudeAppFlags, which the tmux wrapper quotes again. A name
  whose quoted form passes 150 characters (many apostrophes) has each `'` as
  U+2019, so the line stays inside the 4096-byte terminal line. On a Windows
  host it is `--name "<Windows form>"` in claudeCommonFlags, which cmd.exe
  reads as text. Proved: session-name-launch.test.ts (sh word model, the tmux
  wrapper round trip, real shells nested off Windows) and
  pty-session-name-ssh.test.ts (real spawnPty SSH branch: bare, reconnect,
  tmux, Windows host, Restart after a rename, no name).
- Remote machine through the session helper: `RemoteLaunchOptions.sessionName`
  (from `configLabel`, none for Ask Conductor or a sign-in tab) becomes
  `--name <name>` in claudeRemoteArgs, before the resume arguments. It is
  exact on a POSIX machine (argv through the wrapper's positional
  parameters). On a Windows machine it is the Windows form, which its cmd.exe
  and PowerShell lines never refuse. Proved: remote-session-name.test.ts
  (claudeRemoteArgs, the package launch per flavour, remoteLaunchOf, an npm
  shim's cmd.exe line through checkLaunch).

### /rename picked up

Source: the status line's `session_name`, not the transcript's custom-title
record. Claude Code documents it as the name set with `--name` or `/rename`,
else its generated title. It reaches the app on every helper and local
transport with no new remote script. The transcript record has no remote read
today and would need one. The local bridge forwards it as `sessionName` (first
200 characters). The helper's status keeps `session_name` (added to
CLAUDE_STATUS_KEEP) and maps it. The renderer (lib/sessionNamePickup.ts) takes
a reported name only when it changes, within one run and one conversation
(transcript path), in a conversation that has reported the tab's own name.
The tab takes it through the store's one rename path (new `nameSession`,
which `renameSession` now calls), cleaned and cut to the rename field's 80
characters. Because of these rules:
- a rename in the app is not undone by the old name;
- Claude Code's generated title for an unnamed conversation (after
  `/clear <name>`) is never taken;
- a background agent's updates do not hide a /rename;
- a new run starts again;
- an Ask Conductor tab keeps its name.
Proved: session-name-pickup.test.tsx (the real hook, store and router) and
statusline-session-name.test.ts.

Not on a legacy SSH tab yet. Its status comes from the SSH status line shims
in providers/claude/ssh-shim.ts, which carry fixed fields and no
`session_name`. That file is in the SSH statusline blast radius and was not
this lane's. The change is one field in the status object of both shims
(SSH_STATUSLINE_SHIM and SSH_STATUSLINE_SHIM_WINDOWS:
`sessionName: data.session_name`), followed by the live SSH matrix. A legacy
SSH tab still gets the name at its start.

### Codex

The pinned Codex CLI (0.155.1) has no name option at its start. Its help
(tests/fixtures/codex/cli/0.155.1/help/help.txt) lists only -c, -i, -m, -p,
-s, -C, -a, -h and -V. Its TUI has `/rename` (tui-slash-popup.txt), and resume
and archive take a session name. No verified record says where that name is
written. So a Codex tab's name stays the app's own: nothing is passed and
nothing is read back. Nothing was run to find this.

### ADR-009 notes (betas skip the pass)

- PTY argv construction: pty-manager.ts (the local variable, the SSH POSIX
  and Windows-host flags), spawn-claude-command.ts (`--name` and the
  reference, the PowerShell Legacy lead, excluded from cmdReadLineRefusal
  because its value is written for cmd.exe), claude-direct-launch.ts (one
  argument).
- Remote launch argv: providers/claude/remote-launch.ts claudeRemoteArgs and
  remote-helper/index.ts remoteLaunchOf.
- A new app-owned environment variable, CCC_SESSION_NAME. It is stripped from
  the inherited environment (buildClaudeLocalSpawn) and visible to Claude Code
  and its child processes (the tab's name, not a secret).
- Text from the session now changes app state: a local or remote Claude Code
  session (a host through the helper) can rename its tab. The name is display
  text. It is bounded at 200 in the bridge and the helper mapping, 256 in the
  watcher's sanitiser, and cleaned and cut to 80 before the tab takes it. It
  reaches the next launch only as data, by the quoting above, which the tests
  drive with hostile names.
- No new remote script, no helper (Rust) change, no IPC channel change.

Open: docs/remote/helper-protocol.md lists the status keep list as built and
does not yet name `session_name` (not this lane's file). A name that starts
with `-` relies on Claude Code reading the argument after `--name` as its
value; it is still one argument on every route.
