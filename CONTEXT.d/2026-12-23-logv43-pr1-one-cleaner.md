## 2026-12-23 -- LOGV43 PR 1: one place cleans every line, and the Verbose switch goes

Part of #849.

- One place cleans every line of app.log before it is written or printed
  (src/main/log-clean.ts, used by debug-logger.ts). A stack stands under its
  record, indented by four spaces.
- Log calls name a person's or a program's text by its kind and length, and an
  account by its id. tests/unit/architecture/log-no-private-text.test.ts reads
  the log calls in src/main that it can know by name, and lists those that
  still put a value of one of its listed names (prompt, input, text, line,
  output, stderr and the like) into a message, each with its reason.
- The Verbose switch is gone, and what it wrote with it. debug-capture.ts,
  DebugPanel.tsx, utils/inputDiagnostics.ts, the debug and trace levels, the
  beta baseline, the switch's channels and claude:debug go. A tool call writes
  one line at its end. A figure that cannot be read is warned once, when it
  begins.
- Settings, General: App log has one button, Open logs folder, with each
  account's log folders under it. A saved debugMode is not read and is gone at
  the next save.

ADR-009 note. Touches preload and IPC (channels removed, one kept), the hooks
gateway, the built-in tools server and pty-manager.ts (log calls, and one
listener removed). What to try: get a line of its own, a secret or an address
past the cleaner into app.log (line breaks, a cut at 32 KB, odd characters, two
arguments), and call a removed channel.

Left for PR 2: each line says what it is about (machine, config, start, session,
account, and the feature that wrote it), and the keepers write here instead of
lists of their own. Left for PR 3: the reading once a minute, the marks and the
helper's lines, and the hourly records go.
