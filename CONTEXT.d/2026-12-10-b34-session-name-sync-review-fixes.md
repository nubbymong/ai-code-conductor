## 2026-12-10 -- beta.34 lane NS: the review round on the session name sync

An independent review of the NS build (fragment
2026-12-10-b34-session-name-sync.md) found two MAJOR, five MINOR and three
NIT points. This round fixes eight in code and records the three that this
lane's files cannot settle.

### Fixed

- A helper tab on another machine now tells its conversations apart. Its
  status carries no transcript path from the host, so every update fell
  under one key in the name pickup, and after a /clear (or an in-session
  /resume) there the new conversation's generated title renamed the tab.
  The helper status now gives the conversation's id (Claude Code's
  session_id, in its own UUID shape only) as `conversationId`, and the
  pickup keys on the transcript path, else that id.
- The Windows shells' form of a name ends in neither a backslash nor
  whitespace: the whole trailing run of both goes at once. `a\ \` used to
  leave `a\`, whose backslash escaped the closing quote, so the name swallowed
  the arguments after it (local PowerShell, npm and resume-list line, and a
  Windows SSH host).
- A user's own `--name`, `--name=` or `-n` in a config's extra arguments
  now names the session alone: the app hands over no name at that start and
  logs one line. Before, two names went, the user's won, and neither
  direction of the sync worked.
- The legacy SSH line on a POSIX host carries the name in printable ASCII
  only: runs of plain ASCII in single quotes, and every apostrophe and
  non-ASCII character as its UTF-8 bytes through printf's octal escapes
  (`"$(printf \\303\\243)"`). The line is typed into the host's interactive
  shell, and bash's readline in the C or POSIX locale reads a byte past 0x7f
  as a Meta key (the second byte of a-tilde is M-#, which comments the line
  out). The word is bounded at 400 characters as the tmux wrapper carries
  it; a longer name is cut from its end until it fits, so the line stays
  inside the terminal's 4096 bytes. The old U+2019 fallback for apostrophes
  and its comparison mapping are gone.
- The name cleaner keeps the zero-width joiner and non-joiner (emoji
  sequences, Persian and Indic words). It still turns control characters,
  the line and paragraph separators, the direction controls and the byte
  order mark into spaces.
- The local bridge and the helper mapping cut a reported name at 128 code
  points (at most 256 UTF-16 units). At 200, an astral name passed the
  watcher's 256-unit bound and was dropped whole.
- TerminalView's literal `'default'` (its word for a tab with no name) is
  no name at launch, as main already reads it for the canvas. No renderer or
  IPC change; the logs label keeps it.
- Three comments corrected (the helper's Windows line doubles a trailing
  backslash rather than refusing it; what session_name holds; the bound).

Proved: each new test was run red against the code before its fix and
green after it (session-name-pickup, remote-session-name,
statusline-session-name, session-name, session-name-launch,
pty-session-name-local, pty-session-name-ssh).

### Not fixed here, and why

- A /rename on a legacy SSH tab still does not rename the tab. It needs one
  field in both SSH status line shims (providers/claude/ssh-shim.ts,
  SSH_STATUSLINE_SHIM and SSH_STATUSLINE_SHIM_WINDOWS: `sessionName:
  data.session_name`). That file is in the SSH statusline blast radius and
  was not given to this lane. The orchestrator decides whether a lane takes
  it. A legacy SSH tab still gets the name at its start.
- A /rename typed after a /clear or an in-session /resume is not taken until
  the next start, on every tab kind: that conversation has not yet carried
  the tab's name, and session_name cannot tell a /rename from Claude Code's
  generated title. The transcript's custom-title record could, for a local
  tab, but no transcript reader hands its records to the renderer today.
  The Feature Guide now says so.
- Whether Claude Code 2.1.332 applies `--name` to a resumed conversation
  that already has a name is not recorded live. The capture runs 48125486280
  and 48139820044 recorded `--name` on a fresh start and `/rename`. Restart,
  an exact resume, a carried conversation and an account switch all launch
  `--resume <id> --name <tab>`. If Claude Code kept the old name there, the
  tab would hand its name over but the sync would stop for that run. One
  capture leg (scripts/ci/b32-capture.cjs: resume a renamed conversation
  with another `--name`, then read the prompt border and the status
  session_name) would settle it. That harness and its CI leg are not this
  lane's files.

### ADR-009 notes for planning #320 (betas skip the pass)

In addition to the build's list:
- The helper status now carries the host's conversation id to the renderer
  as `conversationId`: host-controlled, UUID shape only, used only as a map
  key in the name pickup, never as a route.
- The legacy SSH line on a POSIX host now holds a command substitution for a
  name with an apostrophe or a non-ASCII character: `printf` with a format
  of backslashes and octal digits only, built by the app, never from text
  the shell reads as code.
- The user's extra arguments are read for `--name` or `-n` to decide
  whether the app's name goes.
