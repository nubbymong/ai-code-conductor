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
  15 (the brief froze it as pinned evidence, but no tracked file records its
  hash: see the points left open); `helper/probes/p19-record.cjs` 2,
  `helper/probes/c7-scenarios.json` 1, `helper/probes/h74-scenarios.json` 1
  (their sha256 in recorded screens); `helper/probes/p11-probe.cjs` 1 (its
  sha256 in ADR-030).
- New: `src/main/statusline-watcher.ts` 5 and
  `src/main/providers/claude/ssh-shim.ts` 5. The lane's brief gave it no
  edit to either: of the SSH status line files it lists as out of reach
  unless the scope gives them, the scope names only `src/main/pty-manager.ts`
  (comment lines only, which this lane rewrote). Neither file records a hash.
  The next change given one rewrites its five lines and lowers the count.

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
- No test title changed in the sweep (the fix round below renamed one case
  of the guard itself). No file got longer: 55 files are one to three lines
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

### Fix round, after the independent review

- The two SSH status line files are frozen for the reason that holds (the
  brief gave the lane no edit to them), in the guard and above; the old
  reason pointed at a live check the repository has retired.
- Twelve places a line-based deletion had left broken (mostly a reference
  that began a line, the word leading into it left on the line above) read
  as sentences again, each rewritten in place: nine in code and tests
  (`askpass.ts` twice, `tabViewKeys.ts`, `useSwitchAccount.ts`,
  `machine-reason-words.ts`, three unit tests and the remote password live
  test; 12 lines in 8 files), and three in records (the
  update-keeps-held-terminals, crash-resume-newest and context-meter review
  fragments). A pointer into a review finding with no subject goes whole, as
  the sweep did elsewhere. Found by the review and by a scratch scan of
  every change block for a joining word left before a cut.
- The guard's first case is named for what it asserts, and a new case (with
  its in-memory twin) holds every listed file to a reason that is not empty.
  Red first: with one reason emptied the guard passed all 12 cases; with the
  new case it fails 1 of 14, and the twin fails 1 of 14 when `unexplained()`
  returns nothing.
- Proof for the round: the eight code and test files are equal under
  esbuild with comments dropped; no code or test file is longer or shorter but
  the guard.

### Defaults taken

1. PR 1 landed in beta.38 and stopped new references; PR 2 rolled to
   beta.39's first slot and ran alone.
2. The dated records are rewritten like everything else, as PR 2's last
   commit, so the guard is one rule with no date in it.
3. The files that must address the repository keep it, on the closed list at
   exact counts; the upstream watch keeps the name in its constant (not a
   repository variable), and `AGENTS.md` stays as PR 1 left it.

### ADR-009 note (betas skip the pass; for the pre-stable round)

Every file under the ADR-009 path table that this lane touched had comment-only
edits, proved byte-equal under esbuild with comments dropped (the Proof
section: TypeScript and JavaScript files equal with comments dropped, Rust files
with the same code lines once comment lines are dropped). No code token changed,
except two string literals in two probe scripts under `helper/probes/` that
never ship. The list below was made by matching the lane's changed files
(`git diff --name-only 22528ba15 20247ee11`, 1,717 files) against the path
table in `.claude/skills/adversarial-review/SKILL.md`, by name and then by
content (the files that name `webPreferences`, a navigation handler, a
keychain or a hash read). The fix round edits comments in
`src/main/remote-helper/askpass.ts` again, with the same proof.

- The renderer-to-main trust boundary: the IPC handlers (`src/main/ipc/`, 20
  files), `src/preload/index.ts`, and `src/shared/ipc-channels.ts` (6
  trailing comments on code lines, the code on each line unchanged), among the
  files in the diff.
- The Conductor MCP server, the browser vision and the hooks gateway:
  `src/main/conductor-mcp-server.ts`, `src/main/vision-manager.ts`,
  `src/main/canvas-mcp-tool.ts`, `src/main/codex-review-mcp-tool.ts`,
  `src/main/hooks/hooks-gateway.ts`, `src/main/services/hooks-gateway-proxy.ts`
  and `src/main/services/hooks-host-core.ts`, among the files in the diff.
- PTY and remote argument building: `src/main/pty-manager.ts` (2 trailing
  comments on code lines), `src/main/claude-direct-launch.ts`,
  `src/main/spawn-claude-command.ts`, `src/main/spawn-folders-ahead.ts`,
  `src/main/sanitize-restored-spawn-options.ts`, `src/main/ssh-program.ts`,
  `src/main/login-env.ts`, `src/main/providers/claude/spawn.ts`,
  `src/main/providers/codex/local-launch.ts`, the two `remote-launch.ts` files,
  `src/main/sessions/launch-bindings.ts`, `src/main/sessions/kept-launches.ts`,
  `src/main/hooks/helper-hook-commands.ts`,
  `src/shared/container-command.ts`, `src/shared/extra-args.ts`, the 7 files
  under `src/main/session-helper/`, 23 files under `src/main/remote-helper/`,
  and the session helper itself (`helper/src/`, 20 files, its tests and
  probes), among the files in the diff.
- Credential, token and account-profile code: `src/main/credential-store.ts`,
  `src/main/remote-helper/askpass.ts`, `src/shared/command-secret.ts`,
  `helper/src/askpass.rs`, `src/main/account-profiles.ts`,
  `src/main/account-auth-info.ts`, `src/main/account-web/sign-in.ts`,
  `src/main/account-web/sign-in-link.ts`,
  `src/main/claude-account-identity.ts`,
  `src/main/provider-account-registry.ts`, `src/main/provider-accounts.ts`,
  `src/main/session-accounts.ts`, `src/main/local-sign-in-tab.ts`,
  `src/main/hooks/session-token-files.ts`,
  `src/main/providers/core/accounts-service.ts`,
  `src/main/usage/account-usage.ts`,
  `src/main/providers/claude/statusline-gather.ts`,
  `src/main/github/github-config-store.ts`, `src/main/canvas/canvas-store.ts`,
  `src/shared/account-auth.ts`, `src/shared/account-web-session.ts`,
  `src/shared/remote-sign-in.ts` and `src/shared/host-accounts.ts`, among the
  files in the diff.
- The updater and the checksum reads: `src/main/github-update.ts`,
  `src/main/update-handover.ts`, `src/main/ipc/update-handlers.ts`,
  `src/main/remote-helper/manifest.ts`, `scripts/verify-bundled-helper.mjs`,
  `scripts/fetch-locked-arch-packages.mjs`,
  `scripts/ci/windows-install-check.mjs` and `scripts/release-gate.mjs`, among
  the files in the diff.
- Path resolution under the user-selected resources folder:
  `src/main/data-paths.ts`, `src/main/dev-data-root.ts`,
  `src/main/config-manager.ts`, `src/main/config-dir-follow.ts`,
  `src/main/script-folders.ts`, `src/main/picture-save.ts` and
  `src/main/pictures-sweep.ts`, among the files in the diff (other files in it
  read or write under the folder too).
- The main window's setup and the files that name `webPreferences` or a
  navigation handler: `src/main/index.ts`, `src/main/account-web/sign-in-link.ts`
  and `src/main/ipc/github-handlers.ts`, among the files in the diff.

No file under `.github/workflows/` (the release signing steps) and no
`package.json` (the dependency table) is in the lane's diff.

### The aggregate run on the base: two red jobs, unproven

The `ci.yml` dispatch on the aggregate at `e1d6ef5e0` (run 49468174757, with the
Windows test parts and Snap e2e) had two red jobs. Both are recorded as runner
timing failures that are not proven to be one, not as defects of this lane or
of the base:

- Test part 2 of 4 (windows-2025), job 152281648329:
  `tests/unit/main/installer-nsis-behaviour.test.ts`, the case "installer pass:
  closes this user's copies" failed with "ccc-probe-app.exe's window is up:
  expected false to be true" (`startCopy`, a 10 s wait for the probe's ready
  file).
- Snap e2e (windows-2025), job 152281648381: `tests/e2e/hang-record.spec.ts:213`
  (the first test, "main held 10 s"; at :340 once SNAP39 PR 1 is merged),
  the known start stall (`LaunchStallError`, the escape unanswered); 4
  hang-record tests did not run.

The same tree family was green at run 49455740484. Neither failure is
reproduced or explained by a code change in the lane, and neither is closed by
a code change here: each stays unproven until a second reading on the same tree
family.

The second reading: the next `ci.yml` dispatch on the aggregate (run
49487792411, attempt 1, with the Windows test parts and Snap e2e, at the
aggregate after the harness definition PR 1 merge, `2046065da`) was green in
full, including Test part 2 of 4 (windows-2025, job 152346694743) and Snap e2e
(windows-2025, job 152346694674). Neither job was re-run. Two reds on one run
and two greens on the next, where the only change between them is the harness
definition's types, judge, claims and tests (no installer test, no Snap spec),
is the reading of runner timing, as recorded; it does not prove it, and the
start stall stays a known failure to watch.

### Points left open

- The WP1 ledger is edited in its own commit. The brief also names it as the
  orchestrator's file; if that commit is dropped, the ledger goes on the
  frozen list at 354 lines.
- The two SSH status line files stay frozen until a change is given them;
  the orchestrator can give a follow-up both files (ten comment lines, the
  same in-place rewrite and proof).
- The brief froze the WP1 settings-isolation evidence as pinned by its
  sha256, but no tracked file records that hash (raw, LF and CRLF checked;
  `tests/wp1/traceability.json` has no record for it). The orchestrator
  chooses: rewrite its 15 lines in a droppable commit of their own and take
  it off the frozen list, or keep it frozen as the brief said.
- The records are rewritten in two commits: the sweep's last commit and the
  fix round's records commit on top of it, which is the branch's last and
  must go with it. If both are dropped, this fragment's records counts ("to
  0") and its claim need the 681 record lines added back; the revert brings
  back the guard's dated-record exemption, and merges with the guard as it
  is now with no conflict (checked).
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
