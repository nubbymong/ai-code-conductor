## 2026-12-01 -- A session start makes its folders owner-only off the main thread

aicc_planning#451, for 2.1.3-beta.24. On Windows the first local Claude Code start of a run held
the main thread for every icacls run its spawn made: each writer (the status-URL file, the
settings file, the MCP config into `~/.claude`, and the canvas plugin's six folders) makes its
folder owner-only and then writes, in one synchronous call, and "owner-only" is icacls started
with `execFileSync`. Fifteen runs back to back; 1.15-1.36 s stalls under load on the beta.20
forced-load CI runs.

- **The work moves ahead of the spawn, not out of the writers.** `pty:spawn` now holds a local
  Claude Code start (not SSH, not terminal-only, not Codex) as a prepared spawn while
  `spawn-folders-ahead.ts` hardens `~/.claude` and, with the built-in tools on, rebuilds the
  canvas plugin, every icacls run started by `execFile` and awaited. What it proves goes into
  the memo that was already there (folders proven owner-only, ten minutes, tied to the folder's
  file identity) and the plugin's own memo, so the spawn's writers find their folders done and
  start nothing. Every writer still hardens its folder and only then writes, on the main thread,
  exactly as before; the start writes no token file.
- **One sequence, two drivers.** The hardening (`readThenHardenDirAcl`) is now a generator that
  asks for icacls runs; `hardenDirAclWindows` answers them with `execFileSync` as it always did,
  and `hardenCredentialDirOffThread` with `execFile`. The plugin's rebuild is one generator too
  (`rebuildSteps`), so the two builds cannot differ in order: each folder is made, then made
  owner-only, before anything is made inside it. A test runs both drivers over every folder
  shape and requires the same runs in the same order.
- **One read is added, off the thread.** A folder the sequence wrote is not remembered by the
  write; the off-thread step makes the next call's proving read itself. A read during which any
  folder was forgotten (a failed write) is not remembered.
- **Nothing to recover.** The bug was a UI freeze; nothing bad was left on disk.
- **Out of scope, still on the main thread:** a profile's home and its `.claude` (setupProfileLinks)
  on its first start in ten minutes, the Ask Conductor help folder, and the config folder at
  start. Each is behind the same memo, so it costs once per ten minutes.
