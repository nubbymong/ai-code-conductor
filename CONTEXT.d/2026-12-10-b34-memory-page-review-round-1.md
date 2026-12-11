## 2026-12-10 -- beta.34 lane MB: Memory page v2, review round 1 fixes

One fix round on lane MB (branch feat/b34-memory-page, base 1bfe445af) for
the independent review of the Memory page v2 build: one MAJOR, five MINOR,
three NIT, fixed in eight commits, each with a test that goes red with its
fix taken out. No changelog entry (the cut writes it).

### What changed

- Copy (MAJOR): the Feature Guide card, README, PRIVACY.md, the onboarding
  card on conversation indexing and the user guide described the replaced
  dashboard (KPI strip, charts, reading drawer, frontmatter, recent sessions,
  other assistants' account memories). All now describe the tree. The card
  gets a variant for when Claude Code is off (its sessions do not load what
  the page shows) and the neutral shell shot until step-memory.jpg is
  recaptured.
- Last read time: kept across a restart in CONFIG/memory-reads.json
  (`memoryReads`, at most 256 machines, read back strictly).
- Partial: a machine card whose reading a bound cut short says so.
- A note deleted while a reading runs no longer comes back: memory:delete
  tells the reading service, which queues a fresh reading after the one
  running (stamped with its start time), and the page keeps a deleted path
  hidden until a reading begun after the delete lands.
- Where a session runs: by Claude Code's own key, not by folder prefix. A
  git repository's folder holds every folder in it and its other worktrees
  (the worker and the helper now report `git` and `worktrees`), else the
  exact key of the start folder; a remote `~` path is matched through the
  machine's mangled home. Git containment goes first, so a session in a
  repository's sub-folder lands on the repository even where an older
  memory folder for that sub-folder exists, as Claude Code loads it.
- Copy path on another machine names `.claude/CLAUDE.md` where that is the
  file (the helper's `in_dot_claude`).
- Search: a project found by a file opens even where it was closed by hand,
  unless toggled during that search; "N more" holds for that search only.
- Removed: memory:writeFrontmatter and memory:recentSessions (handlers,
  constants, preload entries, types, the store's parts), the unused
  `onOpenSessionLogs` prop, and the second sessions-by-project pass.

### Security-sensitive paths, for planning #320 (betas skip ADR-009 until the pre-stable round)

- IPC/preload, removed: `memory:writeFrontmatter` (it wrote files) and
  `memory:recentSessions`; nothing in the app called either.
- IPC, still exposed with no page caller: `memory:scan` and `memory:read`
  (read-only; their checks stay pinned by memory-account-ipc.test.ts). The
  old dashboard's components and store stay too, unused, held by the WP1
  inventory; their removal is a later lane's.
- IPC, changed: `memory:delete` now also marks the reading stale; what it
  accepts and refuses is unchanged.
- Config: a new renderer key `memoryReads` (config:save), machine id to a
  time, read back strictly (here or a device id; a positive whole number).
- The session helper's `memory` mode (`helper/src/memory.rs`): new fields
  `git` (the project's `.git` is a real folder, not a link), `worktrees`
  (reads each `.git/worktrees/<name>/gitdir`, a folder entry, 4 KiB, at most
  32, kept only as a full path ending in `.git`) and `in_dot_claude`; main
  reads each strictly (`src/main/memory-remote.ts`).
  Not compiled on this PC (no Rust toolchain); CI's helper jobs build and
  test it.
- The worker (`src/main/memory-map-worker.cjs`): the same `.git` reads, with
  the same bounds, on this computer.

### Limits, known

- A repository nested in another with no memory folder of its own puts its
  sessions on the outer repository's row.
- Another machine's worktrees count only where its helper reports them
  (an older helper does not); there the exact key decides.
