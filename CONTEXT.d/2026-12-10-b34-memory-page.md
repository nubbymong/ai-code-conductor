## 2026-12-10 -- beta.34 lane MB: the Memory page v2, the simple tree

Base 1bfe445af (beta after 2.1.3-beta.33). Builds the approved "Memory page"
mockup v2 (canvas fd965bf6, approved 2026-12-10 with no notes; v1 was
rejected). The owner's aim: accurate visibility of memory and how it
connects across machines, sessions and accounts. Importance weights and
memory shared across sessions come later.

What the page is now. One tree, a card per machine:

- This computer, read in a worker thread on main (`src/main/memory-map.ts`,
  `src/main/memory-map-worker.cjs`, channel `memory:map`). No file call of the
  reading runs on the main thread (freeze tracking). Bounded: 512 project
  folders, 20,000 names a folder, 600 folder listings to find the projects,
  4 MiB read of any one file, 60 s.
- Each machine you added, through its session helper's new `memory` mode
  (counts and sizes only, never a note name or any file text;
  `helper/src/memory.rs`, documented in docs/remote/helper-protocol.md, "The
  memory mode"). Asked only when the machine's last Check passed; otherwise
  Not read, with the last read time of this run of the app. A helper from
  before this mode answers a usage error and the machine reads No answer
  until its helper is updated.
- Per card: the global rules (`~/.claude/CLAUDE.md`, "All N accounts"), then
  one row per project memory folder: rules files (AGENTS.md is Not loaded
  where a CLAUDE.md beside it does not import it), the notes count, the
  MEMORY.md fill against Claude Code's load limit (the larger of lines/200
  and bytes/25 KB; bands 50/90; Near limit, Over limit) as the Accounts v2
  pie at 18 px, the running sessions as chips that open their tab, and Used
  by: the accounts of the running sessions only. Left behind marks a key no
  folder answers to any more.
- An opened project lists its files with In index / Not in index, and Open,
  Reveal and Copy path (This computer), Copy path only elsewhere. Delete is
  kept where the old page had it, This computer's notes only, through the
  unchanged `memory:delete` (its schema, its path bound, its destructive-path
  check, the ACCOUNT_MEMORY_DELETE_SHOWN refusal).
- Search over every file name the readings give.

Not built here (open for the orchestrator): weights, sharing, editing, Codex
memory (the old page's list of each Codex account's memories is gone with the
dashboard; its components stay in the tree, unused, for the WP1 inventory),
Ask Conductor, light mode. The last read time is kept for the run of the
app, not saved.

Security-sensitive paths this lane touches, for planning #320 (betas skip
the ADR-009 pass until the pre-stable round):

- IPC, new: `memory:map`, `memory:open`, `memory:reveal`
  (`src/main/ipc/memory-handlers.ts`), and `machines:remote:memory`
  (`src/main/ipc/remote-machines-handlers.ts`). Each answers the app
  window's main frame only. Open acts only on a `.md` file the last reading
  listed that is a plain file now (not a link); Reveal only on a path the
  last reading listed; a device id must match its pattern.
- Preload: `memory.map`, `memory.open`, `memory.reveal`,
  `machines.remote.memory` (`src/preload/index.ts`).
- The session helper: the `memory` mode (`helper/src/memory.rs`,
  `helper/src/main.rs`, `helper/src/askpass.rs` HELPER_COMMANDS).
- The fixed remote scripts: `memory` in `src/main/remote-helper/scripts.ts`
  and `scripts-windows.ts` (through the launcher, as `tools`), run by
  `src/main/remote-helper/machines.ts` readMemory; the line is read strictly
  by `src/main/memory-remote.ts` readMemoryLine.
