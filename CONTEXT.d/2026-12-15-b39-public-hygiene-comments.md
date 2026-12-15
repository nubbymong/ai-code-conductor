## 2026-12-15 -- HYG39 PR 2: the comments and the dated records name no private planning ticket; the guard is one rule (beta.39)

This repository is public, and the work is planned in a private repository.
PR 1 (beta.38, `2026-12-14-b38-public-hygiene.md`) added the guard and
rewrote every mention that was not a plain comment; its ceiling held the
rest. PR 2 takes the rest to zero: the comments in `src/`, `helper/`,
`tests/`, `scripts/`, `docs/` and the style sheet, the text fields of five
data files, and, as its last commit, the dated records (`CONTEXT.d/` and
`architecture/decisions/`). Then the guard keeps one rule.

Branch `chore/b39-public-hygiene-comments`, base `b1209e4bc` (the beta.38
aggregate, code-complete). The count at the base matched the brief: 5,132
lines in 1,706 files outside the lists, 26 lines in 5 files on the closed
list, 22 lines in 6 frozen files. Before the last push the aggregate stood at
`1a663e9c8` (2.1.3-beta.38 as released, the user-facing sweep and the
version); it was merged in with no conflict, and counted again: its 15 new
commits add no reference.

### The count, by area (lines/files at the base, then after)

- tests/unit 1,786/759; tests/wp1 363/8; tests/e2e 76/12; tests/live 70/19;
  tests/integration 7/5; tests/helpers 5/4; tests/fixtures 1/1: all to 0
- src/main 1,216/209 to 10/2 (both frozen, below); src/renderer (the style
  sheet with it) 543/191, src/shared 153/47, src/preload 23/1: to 0
- helper/src 57/20, helper/probes 32/19, helper/tests 21/13,
  helper/fixtures 4/3, helper/.cargo 1/1, helper/README.md 1/1: to 0
  (helper/probes keeps its four frozen files' lines)
- scripts 24/16, docs/remote 51/2, docs/wp2 17/3: to 0
- CONTEXT.d 595/361 and architecture/decisions 86/11: to 0 (the last commit)

Outside the two lists: 0 lines. 5,122 reference lines were rewritten (the
other 10 are the two frozen SSH files): 5,027 by deleting the reference
alone, nothing added (58 of them took their whole line with them, as when a
line was only the reference), and 95 with plain words in its place, taken
from the code or the record beside it. Counted by a scratch script that pairs
each changed line with its new text. No ticket text was copied, and every
reference to security work was deleted with nothing in its place.

### The guard: one rule

`tests/unit/scripts/planning-references.test.ts`. No line of a tracked file
names the private planning repository (underscore or hyphen, any case) or a
planning number, but in the files of the closed list and the frozen list,
each at its exact count with its reason. Rule 3 (the ceiling and its
constant) is gone; so are rule 1.1 (a reference allowed in a comment line)
and rule 1.2's list of files that may hold none, which every file outside the
lists now is. A comment, a test title, a string, a workflow step name and a
line of a record fail alike. The pattern is still built from the upstream
watch's `PLANNING_REPO` constant, and the made-up references the cases test
are joined from parts with the number 12.

The commit that makes the guard one rule leaves the dated records out of it
(`DATED_RECORDS`); the last commit rewrites them and takes that out, so the
last commit can be dropped alone and the guard stays green.

### The closed list (26 lines in 5 files), unchanged

`AGENTS.md` 1, `scripts/ci/upstream-cli-watch.mjs` 7,
`.github/workflows/upstream-cli-watch.yml` 5,
`tests/unit/scripts/upstream-cli-watch.test.ts` 10,
`tests/unit/scripts/upstream-cli-watch-workflow.test.ts` 3; reasons as PR 1
gave them, and in the test.

### Frozen (32 lines in 8 files), never edited

- PR 1's six: `docs/wp1/evidence/ci-matrix.md` 2 (its sha256 in
  `tests/wp1/traceability.json`); `docs/wp1/evidence/claude-settings-isolation-2026-09-21.md`
  15 (a dated evidence record); `helper/probes/p19-record.cjs` 2,
  `helper/probes/c7-scenarios.json` 1, `helper/probes/h74-scenarios.json` 1
  (their sha256 in recorded screens); `helper/probes/p11-probe.cjs` 1 (its
  sha256 in ADR-030).
- New: `src/main/statusline-watcher.ts` 5 and
  `src/main/providers/claude/ssh-shim.ts` 5. Both are in the SSH statusline
  blast radius, where a change, a comment included, waits for the live SSH
  matrix (AGENTS.md). This lane ran no live matrix and touched no radius file
  but `src/main/pty-manager.ts`, comment lines only, as its brief allowed.

### Proof, per commit and over the whole range

- Code: 1,278 of 1,279 changed `.ts .tsx .js .mjs .cjs` files are equal
  under esbuild with comments dropped, and every changed line is a comment
  line. The one not equal is the guard (its ceiling constant moved each
  commit, then went). Eight lines changed only in a trailing `//` comment
  whose code is identical (`pty-manager.ts` 2, `src/shared/ipc-channels.ts` 6).
- Rust, TOML, shell, Python, PowerShell, YAML: 47 of 49 have the same code
  lines with comment lines, `<# #>` blocks and docstrings dropped. The other
  two are probe scripts under `helper/probes/` that never ship: one string
  literal each changed, a `#` header line the probe writes into a throwaway
  home folder for the CLI it probes.
- JSON, parsed: equal but for string fields, each listed:
  `helper/fixtures/local.json` (`_doc`, 2), two recorded screens under
  `helper/fixtures/screens/` (`source`, 1 each),
  `tests/unit/main/spawn-site-inventory.json` (`reason`, 8),
  `tests/wp1/traceability.json` (`reason`, 1), and the WP1 ledger under
  `tests/wp1/` (`evidence`, `note`, `resolvedEvidence`: 354), in a commit of
  its own with its four gate tests run.
- CSS: equal with comments dropped. Markdown: prose, 8 docs files and the
  373 records.
- No test title changed. No file got longer: 55 files are one to three lines
  shorter (40 before the records, 15 in them). `src/main/pty-manager.ts`
  stays at 6,954 lines, so `PTY_MANAGER_LINE_CAP` stays 6954.
- Each text-reading test that names a changed file ran green after its
  commit (the one red case is environmental, below); the guard ran green at
  every ceiling, and at zero.
- Mutants, each alone and then restored byte for byte: a test title with a
  reference, a workflow step name with one, a comment with one, the name
  with a hyphen in a doc, a line more in `AGENTS.md`, and the name in the
  guard's own file each turned their named case red.

Environmental, not this lane: `installer-branding-guard.test.ts` reads
electron-builder's version from the shared `node_modules` junction, which is
older than the lock; CI installs from the lock.

### Defaults taken

1. PR 1 landed in beta.38 and stopped new references; PR 2 rolled to
   beta.39's first slot and ran alone.
2. The dated records are rewritten like everything else, as PR 2's last
   commit, so the guard is one rule with no date in it.
3. The files that must address the repository keep it, on the closed list at
   exact counts; the upstream watch keeps the name in its constant (not a
   repository variable), and `AGENTS.md` stays as PR 1 left it.

### ADR-009 note (betas skip the pass; for the pre-stable round)

Comments only, on these security-sensitive paths: the IPC handlers
(`src/main/ipc/`, 20 files) and `src/preload/index.ts`;
`src/main/conductor-mcp-server.ts`; PTY and remote argument building
(`src/main/pty-manager.ts`, `src/main/claude-direct-launch.ts`, 23 files
under `src/main/remote-helper/`); credential code
(`src/main/credential-store.ts`, `src/main/remote-helper/askpass.ts`,
`src/shared/command-secret.ts`, `helper/src/askpass.rs`); the updater
(`src/main/github-update.ts`); the main window's setup (`src/main/index.ts`);
and the session helper (`helper/src/`, its tests and probes). Proof: every
TypeScript and JavaScript file among them is equal under esbuild with
comments dropped, and every Rust file has the same code lines with comment
lines dropped. No code token changed.

### Points left open

- The WP1 ledger is edited in its own commit. The brief also names it as the
  orchestrator's file; if that commit is dropped, the ledger goes on the
  frozen list at 354 lines.
- The two SSH statusline files stay frozen until a lane that runs the live
  SSH matrix rewrites their ten comment lines.
- One commit message (the helper's) says six frozen probe files keep their
  bytes; four of the six frozen files are probes.

### The claim, and what it does not cover

No tracked file names the private planning repository or a ticket of it,
outside 26 lines in 5 files that address the repository and 32 lines in 8
frozen files, each listed above and in the guard.

Covered: the repository's name (underscore or hyphen, any case) and the
planning-number forms. Not covered: bare numbers (a public pull request or
issue number has the same shape); git history and old commit messages; text
on GitHub itself (PR and issue text, release notes).
