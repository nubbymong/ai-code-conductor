## 2026-12-10 -- beta.34 lane MB: Memory page v2, review round 2 fixes

One fix round on lane MB (branch feat/b34-memory-page, base 1bfe445af) for the
independent recheck of round 1: two findings (one MINOR, one NIT), both about
the git facts the worker and the helper report so the page can place a running
session. Each fix has a test that goes red with the fix taken out. No
changelog entry (the cut writes it).

### What changed

- Worktree cap and Partial (MINOR): round 1 capped a repository's other
  worktrees at 32 and set the reading's `truncated` flag when the cap cut the
  list, so a machine that keeps many agent worktrees (or stale entries left
  after a worktree folder was deleted without `git worktree prune`) showed
  Partial on its card with every memory folder, note and rules file read in
  full. The list only places a session, so the cap no longer touches
  `truncated`, in the worker and in the helper. The cap is now 256
  (`MEMORY_WORKTREES_MAX`, the worker's `LIMITS.worktrees`, the helper's
  `MAX_WORKTREES`); the app's strict reader accepts that many. Past it the
  extra worktrees are left off silently; a session in one of them falls back
  to the exact key. helper-protocol.md says so.
- A submodule is a repository (NIT): `git` was true only where `.git` is a real
  folder, so a session started inside a submodule landed on the outer
  repository's row even where the submodule has a memory row of its own, which
  is the one Claude Code keys it by. A `.git` file now counts as a repository
  root where it names a git folder that is a plain folder holding `HEAD` and no
  `commondir` (a submodule's, or one set up with a separate git folder). A
  worktree's `.git` file names a git folder that holds `commondir`, so it is
  still no repository of its own; a `.git` file naming nothing, or a folder
  with no `HEAD`, is none either. The worktrees of such a repository are read
  from that git folder, not from `<project>/.git/worktrees`, so a submodule's
  own worktrees place sessions on the submodule's row. The page's
  deepest-repository rule is unchanged: a session in the submodule goes to the
  submodule's row, one elsewhere in the outer repository to the outer row.

### Tests

- `tests/unit/main/memory-map-worker.test.ts`: a submodule with a worktree of
  its own, a worktree of the outer repository, a `.git` file naming no git
  folder, and the placement of sessions on those rows; 33 worktrees all named
  with the reading whole, and MEMORY_WORKTREES_MAX + 20 cut to the cap with
  the reading still whole.
- `tests/unit/main/memory-map.test.ts`, `tests/unit/remote-helper/machine-memory.test.ts`:
  the cap read from the shared constant, a line with that many worktrees read
  whole, one more refused.
- `helper/src/memory.rs`: the same three cases (33 worktrees, past the cap, a
  submodule beside a worktree and a hollow `.git` file) for the helper. Not
  compiled on this PC (no Rust toolchain); CI's helper jobs build and run
  them, so the helper's mutants were not run here.

### Security-sensitive paths, for planning #320 (betas skip ADR-009 until the pre-stable round)

- The session helper's `memory` mode (`helper/src/memory.rs`) and the worker
  (`src/main/memory-map-worker.cjs`) now read one more small file: a project's
  `.git` file (a plain file, never a link, 4 KiB at most, one line). The path it
  names is resolved against the project folder and checked with three
  `lstat` calls (the folder, its `commondir`, its `HEAD`); only a yes or no
  leaves the machine, as `git`. The worktrees of such a repository are read
  from `<named folder>/worktrees/*/gitdir` exactly as before (a plain file, 4
  KiB, kept only as a full path ending in `.git`). Nothing is written, started
  or changed; no IPC, preload, MCP, argv, credential or updater surface is
  touched; the strict reader in `src/main/memory-remote.ts` is unchanged apart
  from the shared cap.

### Limits, known

- A repository nested in another with no memory folder of its own puts its
  sessions on the outer repository's row (as in round 1).
- Past 256 worktrees a repository's later ones (by folder name) place no
  session; the exact key decides there.
- A `.git` file or git folder that is itself a link is not followed: that
  project is not seen as a repository, and its sessions fall back to the exact
  key.
