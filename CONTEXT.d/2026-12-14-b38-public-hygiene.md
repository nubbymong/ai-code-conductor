## 2026-12-14 -- HYG38 PR 1: a guard against naming the private planning repository (beta.38)

This repository is public, and the work is planned in a private repository.
PR 1 of the public-repo hygiene lane adds a guard test that fails a new
mention of that repository or of a ticket filed there, and rewrites every
mention that is not a plain comment: test titles and strings, workflow step
names and comments, the tips, the installer script, a notes field that
ships, and the instruction files. The plain comments (about 5,100 lines) are
PR 2, a later run that goes alone; the guard's ceiling holds them until then.

Branch `chore/b38-public-hygiene`, base `d553ecd5d`. The ceiling was first
set while the beta.38 aggregate still stood at the base. Before the CI
dispatch the aggregate had moved to `e977832dd` (the button dialog's named
secrets); it was merged in at `5c7bed82d` with no conflict, and counted
again: its 26 new commits add no reference, so the count on the merged tip,
and the ceiling, stayed 5135; the review round below took both to 5133.

### The guard

`tests/unit/scripts/planning-references.test.ts`. One `git grep` lists the
matching lines of tracked files only (it asks git, as
`tests/unit/scripts/mjs-eol.test.ts` does), so no ignored or generated file
is read. The pattern is built from the upstream watch's `PLANNING_REPO`
constant, and the made-up references its own cases test are joined from
parts, so the file passes its own rules. Three rules:

1. None from here on. In a code file (`.ts .tsx .mts .cts .js .mjs .cjs`) a
   line that holds a reference is a comment line: it starts with `//`, `/*`
   or `*`, or the reference comes after a `//` that starts a comment (a `//`
   inside a URL or a quoted string does not). No line of
   `.github/workflows/`, the tips, the
   training steps, the Feature Guide text, the changelog, `CHANGELOG.md`,
   `README.md`, the user guide, `CONTRIBUTING.md`, `docs/versioning.md`,
   `.claude/skills/`, `build/`, `resources/` or `package.json` holds one.
2. The closed list, each file at its exact count, with its reason in the
   test (below).
3. One ceiling, `OTHER_LINES_CEILING = 5133` (5132 from the beta.38
   merge, below), for every other tracked file together. It only goes
   down; PR 2 takes it to zero and deletes the rule.

It runs git, so it is on the host-safe list of
`tests/unit/meta/host-quarantine-allowlist.json` with its reason.

Dropped for fewer parts: listing the files with `git ls-files` and reading
each in the test (one `git grep` reads the same files and skips binaries
itself), and a per-file ceiling (one number is enough until PR 2).

### The count

At the base: 5,718 lines in 1,744 of 5,386 tracked files (the brief's count
at its read commit was 5,751 / 1,753 / 5,288). On the tip: 5,181 lines in
1,717 files. By area, lines/files before and after:

- tests/unit 2,173/774 to 1,799/761; tests/e2e 92/12 to 76/12; tests/live
  86/20 to 70/19; tests/wp1 365/9 to 363/8
- src/renderer 593/195 to 544/191; src/main 1,218/209 to 1,216/209
- .github/workflows 67/3 to 5/1; build 7/1 to 0; resources 3/1 to 0;
  .claude/skills 2/2 to 0; CONTRIBUTING.md 1 to 0; docs/versioning.md 1 to 0;
  AGENTS.md 2 to 1; scripts/ci 15/6 to 14/6
- unchanged (PR 2): CONTEXT.d 595/361, architecture 86/11, src/shared
  153/47, src/preload 23/1, helper 121/61, docs/remote 51/2, the rest

537 reference lines were rewritten in place: 496 by deleting the reference
alone (nothing added), 41 with plain words in its place, taken from the
code beside it. 18 lines with no reference changed with them (a bracket
that a reference closed one line down, one reflowed installer sentence, the
plain-name check's fixtures, the rest of the AGENTS.md paragraph). No file
gained or lost a line, apart from the
new guard and its four allowlist lines; `src/main/pty-manager.ts` is not
touched.

### The closed list (26 lines in 5 files)

- `AGENTS.md` 1: where tickets live, with the link.
- `scripts/ci/upstream-cli-watch.mjs` 7: the `PLANNING_REPO` constant, the
  token secret it reads (its name holds the repository's), what that step
  does, and its log lines.
- `.github/workflows/upstream-cli-watch.yml` 5: the secret passed to the
  step that notes a failure there, that step's name, and its comments.
- `tests/unit/scripts/upstream-cli-watch.test.ts` 10 and
  `tests/unit/scripts/upstream-cli-watch-workflow.test.ts` 3: they hold the
  script and the workflow to the repository and the secret by name.

The brief named four files; the fifth, the workflow test, names the secret
on three code lines and cannot work without them. Each file's line that only
cited the watch's ticket was rewritten.

### Frozen (22 lines in 6 files), never edited

Found by hashing every matching file (raw, LF and CRLF) and its blob id
against every 64- and 40-hex string in tracked files:

- `docs/wp1/evidence/ci-matrix.md` 2: sha256 in `tests/wp1/traceability.json`.
- `helper/probes/p19-record.cjs` 2: sha256 in eight recorded screens.
- `helper/probes/c7-scenarios.json` 1 and `helper/probes/h74-scenarios.json`
  1: sha256 in two and six recorded screens.
- `helper/probes/p11-probe.cjs` 1: sha256 in ADR-030.
- `docs/wp1/evidence/claude-settings-isolation-2026-09-21.md` 15: kept as
  the brief lists it, a dated evidence record; no recorded hash pins it.

### Renamed, and every place that quoted them

- Test titles and strings: tests/unit/main 122 lines, tests/unit/renderer
  145, the rest of tests/unit 94, plus 14 in the two workflow tests (10 with
  a reference, 4 fixture lines with them), tests/e2e 16, tests/live 16,
  tests/wp1 2. Each title keeps its meaning and stays
  unique in its file (checked against the base by a scratch script); no
  workflow or summary script quotes one.
- `ci.yml`: 12 step names of the remote helper legs and the summary row the
  two legs print for the journals script, quoted only by
  `tests/unit/scripts/remote-helper-e2e-job.test.ts` and
  `tests/unit/scripts/b32-capture-job.test.ts`, changed in the same commit.
- `tests/unit/main/startup-script-deploys.test.ts` finds the pick folder
  sweep by its comment in `src/main/index.ts`; that comment and the test
  changed together.

### Proof

- Parsed with js-yaml before and after: `ci.yml` equal but the 14 paths
  renamed (12 names, the row in two run scripts); its comments commit, and
  `release.yml` and the watch workflow, equal on every path.
- The 21 changed files under `src/` and `scripts/`, transformed by esbuild
  with comments dropped, are equal before and after, but one:
  `src/main/logging/transcripts-db.ts`, whose line is an SQL comment inside
  the schema string (SQLite ignores it; the stored statement is unchanged).
- The model catalogue's JSON is equal apart from 3 of its 53 notes lines;
  every changed installer line is a `;` comment before and after.
- Red first: the guard went red on `0865696a2` (rules 1.1, 1.2 and 2) and
  green on `db05263d8`. Mutants, each alone: a test title with a reference,
  a workflow step name with one, the name spelled with a hyphen, a comment
  over the ceiling, a line added to `AGENTS.md`, and the name in the guard's
  own file each turned their named case red.

### The claim, and what it does not cover

Outside the closed list above, no test title, no string in TypeScript or
JavaScript code, no workflow, no instruction file and no file that ships as
written (`build/`, `resources/`, `package.json`) names the private planning
repository or a ticket of it.
5,133 lines in 1,706 other files still do: comments in code, the dated
records and docs, the text fields of four test data files and two recorded
screens, and a few docstrings and two strings in Python probe scripts that
never ship. The ceiling holds them. 26 lines in 5 files address the
repository on purpose; 22 lines in 6 frozen files stay.

Covered: the repository's name (underscore or hyphen, any case) and the
planning-number forms. Not covered: a bare hash number (a public pull request
or issue number has the same shape); git history and old commit messages;
text on GitHub itself (PR and issue text, release notes).

### The review round

An independent review of PR 1 found one string the guard let through, and
smaller points; all are fixed on top, in new commits.

- One string in test code still named the repository and a ticket: the
  marker in `tests/unit/renderer/app-lifecycle-wiring.test.ts` that finds
  the startup try block's comment in `src/renderer/App.tsx` by its text.
  Rule 1.1 had taken the `//` inside that string for a comment's start. The
  comment and the marker were rewritten together, and the guard now takes
  the first `//` outside a quoted string (' " or a backtick, with backslash
  escapes). The review read every matching code line with a parser's
  comment ranges and found this the only line where the guard and the
  parser disagreed; the stricter guard passes the whole tree.
- Where a reference left a bracket, a qualifier beside it still pointed into
  the ticket: item 5 of it, part 1 of it, its recheck, its follow-up, its
  review round, a finding of its review, a number found with it. 25 lines in
  21 files drop it in place (two are comments in src); no title became a
  duplicate in its file.
- The step-name check's made-up fixtures, and one WP1 decision fixture,
  reused ticket numbers; they now use 12. A comment beside them gave the
  step's quoting a reason the step name no longer holds; it now says only
  what the line reads.
- The `AGENTS.md` paragraph is reflowed in its ten lines, none over 80
  columns.
- The guard passes its pattern to git after `-e`, holds by a case that a
  closed-list file inside a folder rule 1.2 reads counts for its own exact
  number, and gives the live count in rule 3's title and failure.
- Not taken: holding rule 3 to equality. It would close the room a removed
  comment leaves, but every lane that deletes a commented line would turn
  red, and two lanes lowering the same constant would collide; the brief
  models the ceiling on `PTY_MANAGER_LINE_CAP`, which also fails only when
  over. The live count makes that room visible instead.
- Left as the review advised: the screen corpus's `ticket` field name (a
  design change, for PR 2 or later). Bare numbers that stand first in a
  bracket with their own words (`#24 regression gate` in `ci.yml`, `#315` in
  a sidebar test, `#519` in an end-to-end title) were bare before and stay
  out of scope.

After the round: 5,181 lines in 1,717 files; the ceiling 5133, in 1,706
files. Proof, each mutant alone and then restored: the quote check removed
turns the new in-memory rule 1.1 case red; the old marker put back turns
the live rule 1.1 red on that line; rules 2 and 1.2 swapped in `judge`
turn the new ordering case red; `-e` removed turns the dash case red (git
prints its usage); the ceiling one below the count turns rule 3 red with
"5133 lines against the ceiling's 5132". The three src files changed, read
by esbuild with comments dropped, are equal before and after. Before the
push the aggregate had moved again, to `45c38ead2` (Agent tools PR 2):
merged in at `e8e3f1f7b` with no conflict and counted again, its 34 new
commits add no reference, so the count and the ceiling stay as above.

### Owner questions, defaults taken

1. The sweep's size: PR 1 lands in beta.38; PR 2 runs alone once the S2
   chain has merged, or in beta.39's first slot.
2. The dated records: rewritten like everything else, as PR 2's last commit.
3. The four files that must name it: they keep it on the closed list, and
   AGENTS.md's sentence asking a code PR to link its ticket becomes the
   plain-words rule. CONTRIBUTING.md and the LoopReady and StartLoop skills
   say "the private planning workspace".

### ADR-009 note (for the pre-stable round)

No ADR-009 path is touched in substance. Workflows: comments and step names
of `ci.yml`, two comments of `release.yml`, one comment of the upstream watch
workflow; no job, condition, permission, secret or command changed (parsed
equal, above). `src/main/index.ts`: one comment line. The transcript database
schema: one SQL comment inside its string. The installer script: comments.
The upstream watch script: one comment. Instruction files: a convention
sentence. The review round: comments in three renderer components and test
titles, strings and fixtures; none on an ADR-009 path. No dependency moved.
None of the rewrites turned a reference to security work into a description
of it.

### Open points

- The guard's ceiling is the count on the aggregate tip `45c38ead2` merged
  in. If the aggregate moves again before this merges, the merge is counted
  again and the constant set to the count on that tip; a lane that turns the
  aggregate red on the guard fixes its own new line. (Done at the beta.38
  merge, below.)
- The installer guard's app-builder-lib pin is red on this PC only: the
  shared local install has 26.15.3, the lockfile 26.18.0. CI installs from
  the lockfile.

### At the beta.38 merge

Merged into the beta.38 aggregate after the Codex parity PR 2, with no
conflict: seven files changed on both sides (the strip, the tips, the
training steps and four tests) merged apart, each keeping the aggregate's
content with this lane's one-line rewrite on top.

The count on the merged tree was 5133 against the ceiling's 5133. The
Codex parity merge brought one reference in, a comment it moved from
useRestartSession.ts into the new run's cleared list (`NEW_RUN_CLEARED`,
sessionStore.ts, the comment over `autoCompactLevel`); it now says its
subject in plain words alone. The count is 5132, in 1,706 other files
(5,180 lines in 1,717 files in all), and `OTHER_LINES_CEILING` is set to
it: lowered, never raised.

The recheck's two NITs, fixed on top of the merge:
- `ci.yml`, the logind leg's comment: "Then (its review) a real Claude
  Code tab there" lost its bracket, which had named the ticket whose
  review added the check. The lane's added lines hold no other bracket
  left with only "its", "it", "item N of it" or "part N of it".
- The guard: a URL in JSX text, outside any quote, is code. The same file
  without the condition that a comment's `//` stands first or after a space
  fails that case; with it, all 15 tests pass.

The WP1 gate is green on the merged tree: the manifest's predicate and
path digests and its 1,284 matched paths are those committed, so the
lane's test titles moved no legacy Codex row. No file:line this fragment,
the other beta.38 fragments or ADR-040 to ADR-053 cite in a file this lane
changed has moved: the lane changes no file's line count but the host
quarantine allowlist's (four lines, which nothing cites), and none of
the cited lines is one it rewrote.
