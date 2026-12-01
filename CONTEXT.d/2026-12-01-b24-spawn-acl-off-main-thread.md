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
- **The same fifteen runs, none added.** A folder the sequence wrote is not remembered by the
  write. For `~/.claude`, whose writers ask that memo, the start makes the proving read itself,
  off the thread: the read the spawn made at its next writer. The plugin's folders are not read
  again (the spawn checks that tree, not the memo), so the plugin's rebuild asks icacls exactly
  what the synchronous rebuild asks. A read during which any folder was forgotten (a failed
  write) is not remembered.
- **Review round.** The off-thread write runs have no output limit (`maxBuffer: Infinity`), so
  icacls is never killed part-way through a write for what it prints; the time limit bounds
  them. The folders are awaited before the launch's own walk of PATH, so the walk is asked after
  that wait too. Two starts at once share one plugin rebuild, and a pair learned while an
  off-thread learning read runs stays the pair; each rule has a case that fails without it.
  The two `execFile(ICACLS` sites are in the spawn-site inventory, and the new suite is listed
  host-safe (its icacls is a fake in memory).
- **Recheck round.** Whether to wait for the folders is asked again at the wait, for a session
  start held for any other wait (the scripts folders, the start's steps, the Claude Code
  lookup), as the walk of PATH is: what was true when the hold was decided can change while it
  waits, and a spawn that skipped the wait would harden on the main thread, or rebuild the plugin
  under another start's rebuild. A sign-in tab counts as a Claude Code launch but writes none of
  these files, so it is neither held for them nor waits for them. The one line in `index.ts` that
  arms the step is pinned by a source check, and the plugin's join being released, the folder
  join keeping a later caller's entry, and a folder not retried within its ten minutes each have
  a case that fails without them.
- **Third review round.** The plugin's rebuild, in both drivers, hands out only a tree whose
  every folder it made itself, or no plugin (the session then starts without it and nothing is
  remembered, so the start's ten-minute not-ready memo applies). Each folder is made once
  (`mkdirOnce`: not recursively, not over anything already there), each folder below the root
  under a parent this rebuild made, once that parent's hardening has answered; a parent that is
  gone, or an entry already there, means no plugin. Each folder must still be the one this
  rebuild made (its file identity, never a link's) when its hardening answers, and again, the
  root first, before the tree is handed out. A folder it cannot make owner-only is logged and the
  rebuild goes on, as it always did. A start waits for its folders at most
  `SPAWN_FOLDERS_WAIT_MS` (one icacls run's time limit and as long again), then goes on, and the
  spawn's writers do their folders themselves, as before; the work runs on to its own end. New
  cases: off-thread reads and writes that do not end on their own with an answer (an error, a
  time-out, a signal, an exit code), the time limit on every off-thread run, a synchronous
  rebuild while the off-thread one waits on each folder, the root or a folder below it that
  cannot be made owner-only (the tree is still handed out, each folder made once), a root made
  again with every folder below it kept (the last check refuses it), and the folders asked only
  once the Claude Code start lookup has answered.
- **Nothing to recover.** The bug was a UI freeze; nothing bad was left on disk.
- **Out of scope, still on the main thread:** a profile's home and its `.claude` (setupProfileLinks)
  on its first start in ten minutes, the Ask Conductor help folder, and the config folder at
  start. Each is behind the same memo, so it costs once per ten minutes.
