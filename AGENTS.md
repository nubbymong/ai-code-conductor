# AI Dev Conductor — agent & contributor brief

Canonical instructions for any AI agent or contributor working in this repo. This
is the cross-tool standard file (read by Claude Code via `@AGENTS.md` in
`CLAUDE.md`, and directly by Codex, Cursor, Copilot, and others). Read it before
making changes.

Multi-session Claude Code terminal orchestrator built with Electron 44 + React 19
+ TypeScript.

## Session isolation — do this FIRST

Several agents run against this repo simultaneously. **One session = one worktree
= one branch.** Before changing anything, claim your own:

```bash
node scripts/session-guard.mjs claim --base beta   # or: adopt (already in one)
```

Work only in the directory it prints, and prefer `git -C "<that dir>" …` over
relying on the current directory. Never work in the primary checkout or another
session's worktree — their branch can change under you and they may hold
uncommitted work. A `PreToolUse` hook denies writes and mutating git outside the
worktree you own; `CCC_SESSION_GUARD=off` is the escape hatch. See
`docs/session-isolation.md` and ADR-012.

## Ticket creation & premise review — policy

**Where tickets live (durable governance).** Internal tickets, work items, and
plans are filed in the private planning workspace
[`nubbymong/aicc_planning`](https://github.com/nubbymong/aicc_planning) (its
Issues + Planning Project) — NOT in this repository's issue tracker, which is
reserved for public error reporting (external/user-filed bugs) and public
interfacing. Implementation still lands here (code, PRs, releases), and this
repository is public: a commit, a PR and a tracked file say the work in plain
words and name no ticket of the private repository (checked by
`planning-references.test.ts`). Where tickets live is mirrored in the planning
repo's `AGENTS.md`; the premise review below applies wherever a ticket is filed.

**Every repo change starts from a GitHub issue, and every issue carries a premise
review.** Two standing gates bracket a change: a *premise* review at creation, and
an *adversarial* review before merge (ADR-009). This is the first one.

Before you file an issue — whether you are a human or an agent — state its
**premise** and check it holds:

- **The problem, and the evidence it is real.** Not "X would be nice" but "X is
  broken/absent, here is where (`file:line`), here is what happens." Ground it in
  the code as it is now, not as you remember it.
- **Why it is still open.** This repo moves fast; a surprising amount of proposed
  work is already shipped or half-shipped. Check recent merges before asserting a
  problem exists — a STALE premise is the most common and most wasteful defect.
- **Why now / what it blocks.** Enough for triage to place it on a release line.

An agent that files an issue **must** include a short premise-assessment section in
the body (problem · evidence · still-open · why-now). An issue without one is
incomplete and should be sent back, exactly as a security-sensitive PR without an
adversarial pass would be.

For the existing backlog that predates this policy, the `/LoopReady` skill runs the
premise review in bulk (a cheap Fable fan-out) and labels each ticket
`loop-ready` / `loop-needs-human`; `/StartLoop` re-checks the premise once more
before spending real model budget executing it. See
`.claude/skills/LoopReady/SKILL.md` and `.claude/skills/StartLoop/SKILL.md`. These
are this repository's own; they encode its `beta` / session-guard /
ADR-009 / label conventions and are not the aai-core loop skills.

## Build & Run

```bash
npm run dev          # Development with HMR (prefer the `ccc` launcher — see below)
npm run build        # Production build (electron-vite)
npm run typecheck    # tsc --noEmit
npm run test:unit    # vitest
npm run test:e2e     # playwright
npm run test         # both
```

- Prefer the `ccc` launcher for dev — it isolates dev data from prod and cleans
  up all dev processes on exit. See `docs/dev-alongside-prod.md`.
- **Never run `npm install` in a worktree — use `npm ci` (#226).** `npm install`
  rewrites the tree and can leave it looking fully installed while Electron's own
  binary is absent: `node_modules/electron/` exists, `package.json` is satisfied
  and `npm ls` is clean, but `path.txt` and `dist/electron.exe` are gone. The
  repo's `postinstall` only prepares the two native addons, so nothing replaces
  them. electron-vite then dies with an opaque `Error: Electron uninstall`, the
  launcher window closes instantly, and the real message is only in
  `dev-logs/ccc-dev-*.log`. `predev` (`scripts/preflight-electron.mjs`) now
  detects this and re-runs Electron's installer before dev starts, but the rule
  stands: `npm ci`, and it must be run in the worktree you are working in.

## Architecture

- **Main process** (`src/main/`): Electron main, PTY management (node-pty), IPC handlers, config persistence, statusline, vision MCP server, cloud agents, tokenomics
- **Renderer** (`src/renderer/`): React 19 SPA with Zustand stores, xterm.js terminals, Tailwind CSS v4
- **Preload** (`src/preload/`): IPC bridge - all renderer↔main communication goes through typed channels
- **Shared** (`src/shared/`): Types and IPC channel constants used by both processes
- **Helper** (`helper/`): the Rust session helper (ADR-029, ADR-030). Its own Cargo project, built and tested by the `Helper (os)` CI job; the release build alone ships in the installer (`resources/helper/`), with the static Linux builds (x86-64 from 2.1.3-beta.17, arm64 from 2.1.3-beta.19) and their hash manifest beside it in the Windows installer for remote machines, and `src/main/session-helper/` runs it for plain and partner terminals when Settings turns it on (off by default). See `helper/README.md`

### Key patterns

- IPC handlers are in `src/main/ipc/` - one file per domain (pty, config, logs, etc.)
- Config persistence via `src/main/config-manager.ts` - JSON files in a user-selected resources directory
- Stores in `src/renderer/stores/` - Zustand, hydrated from config on startup
- Terminal rendering via xterm.js with WebGL addon
- Every session on another machine goes through that machine's session helper (`src/main/remote-helper/`, the Rust source under `helper/`): the app starts it over ssh with node-pty, and the helper owns the shell, the status line, the attention signal and the Conductor tools there (ADR-030, ADR-046, ADR-059). There is no ssh/tmux session path, no remote setup script and no reverse tunnel

## Coding Conventions

- No default exports (except React components that are the sole export of their file)
- Tailwind v4 with `@theme` in `src/renderer/styles.css` - no tailwind.config file
- Catppuccin Mocha color palette (base, mantle, crust, surface0-2, overlay0-2, subtext0-1, text, etc.)
- Never import Node.js modules (path, fs, etc.) in renderer - use IPC
- A screen element a user can see or touch (button, menu item, switch, field, hover, status mark, right-click, drag) is on the feature map (`src/shared/feature-map`): change it, change its map element in the same PR, or `tests/unit/architecture/feature-map.test.ts` fails and prints the element to add (a count of unmapped sites only goes down). See `docs/agent-conventions.md` ("Feature map")
- Never use `\u{...}` Unicode escapes in JSX - esbuild doesn't support them. Use `String.fromCodePoint()` or SVG
- PTY writes: only chunk large pastes (>256B). Never queue all writes - causes severe input lag
- xterm.js scrollback: a terminal keeps 1,000 lines (`TERMINAL_SCROLLBACK_LINES`); earlier ones are drawn from main's copy of what it was sent into a second terminal of 10,000 lines (ADR-071). Do not raise either: a higher live scrollback costs up to ~1GB of RAM per terminal

## Testing

- Unit tests: `vitest` in `tests/unit/`
- E2E tests: Playwright in `tests/e2e/`
- Run `npx vitest run` for fast unit test feedback
- Tests mock Electron APIs - no real PTY/window in unit tests
- A test file headed `HOST QUARANTINE` (links, ACLs, registry keys, real processes or installers) runs only on GitHub Actions or a test VM. Both vitest configs leave those files out of any other run and say how many. Off those two, the line straight after each header throws before the file runs anything, wherever it is started from (`scripts/host-quarantine.mjs`, #830). A new file with the header needs that line, and `vi` in its import from vitest; the header test says which. Set `CCC_HOST_QUARANTINE=run` only on a test VM, never on a developer's own machine; `CI=true` does not open it

## Beta cadence

Owner rules of 2026-11-13 and 2026-11-14 (ADR-028). A beta is meant to ship within 24 hours of its scope being approved. Where an older habit or doc disagrees, these win.

1. **The owner approves the scope of each beta before it is built.** Each beta carries at least one architecture simplification and one process simplification. Do not start building an unapproved scope, and do not grow an approved one: a new idea is a ticket for the next beta.
2. **One review round per beta, on a frozen head.** Freeze the head, then review once. On security-sensitive paths the adversarial pass is that round, and its lenses count as the two reviews a change needs (does it do what was agreed; is it correct and tested) — do not run a separate spec or quality review of the same diff on top. A change that touches no security-sensitive path gets one independent review on the frozen head, by a reviewer who did not write it, covering both what was agreed and whether it is correct and tested, with the same shape and no repeat loop. The round is **one pass, one fix batch, one confirmation**. A fix made after the confirmation gets a narrow check of that fix diff only, never a new full pass. There is no "repeat until clean". **Frozen head:** no more commits to the reviewed files once the review starts. **Narrow check:** one independent attacker, on the fix diff only (off the security paths: one independent reviewer); it does not re-read the rest of the change.
3. **Majors, and anything the beta itself introduces, are fixed before the cut.** A minor finding in older code near the change is not fixed in this beta: it gets a ticket in the private planning repo for the next one. (An unfixed vulnerability is never a ticket — see "Security embargo".)
4. **The beta release reuses green CI for the same tree** instead of running the suite again (`release.yml`, the `ci-reuse` job). A stable release always runs the suite itself.
5. **The version bump rides in the last content PR of a beta** — the `package.json` version and the changelog entry go in with the last change. There is no separate version-bump PR.
6. **CI runs only what a change touches; a superseded run is cancelled; a label change does not restart the tests.** See "What CI runs" below.
7. **No new release-evidence gate is added.** Do not add a check, label, marker or report that a release must show; if one seems needed, ask the owner.
8. **Security paths keep the adversarial pass, and the owner still merges every PR.**
9. **Desktop testing is at release level on beta and pre-release on stable, not per PR.** The owner desktop-tests the *released* beta build, and that test is an input to the stable promotion. A PR into `beta` (or a `release/*` line) never needs a `desktop-tested` / `runtime-validated` / `skip-desktop-test` label: its `Desktop test gate` check reports success. Only a PR into `main` (the stable promotion, `release/vX.Y.Z` → `main`) must carry one. Do not ask the owner for a desktop test, or for one of those labels, to merge a beta PR. An agent still cannot see the running app: say "not desktop-verified" in the PR, never claim it works on screen.

What CI runs (`.github/workflows/ci.yml`):

- A push to a PR cancels the run on the commit it replaced. A push to `main` and a release are never cancelled. A run started again by hand ("Re-run all jobs") runs apart: it never cancels the run on the PR's newest commit, and a later push does not cancel it.
- The OS test matrix and the Codex conformance matrix run on a PR that carries `ci-run`. Adding any other label, or removing a label, does not run them again: the results already reported for the commit stand. To run the tests again without a push, remove `ci-run` and add it back. Editing a PR's title or description does not run them either; changing its base branch does, because the merge under test is then another one.
- `Desktop test gate` (rule 9) runs on every PR event and is decided inside the job (`scripts/ci/desktop-gate.mjs`): success on any base but `main`, the label requirement on `main`. It decides from the PR as it is now, read from GitHub, not from the event that started the run, so re-running an old run cannot bring back a green the PR no longer earns; if the PR cannot be read the check fails and says to re-run it. It is decided again on a label change and when the base branch changes, so a PR cannot pass on a `beta` base and keep that green after being retargeted to `main`.
- A PR that changes only documentation (Markdown, `docs/`, `CONTEXT.d/`, `architecture/`) skips the suite on Windows and macOS; `Test (windows-2025)` and `Test (macos-latest)` still report green, because they are required checks. Linux always runs the whole suite. Never gate the `test` job, or the Windows jobs, on paths at the job or workflow level: a job skipped as a whole never reports and the PR waits forever. Windows runs its suite in four parts side by side; the job named `Test (windows-2025)` waits for them and passes only when every part passed.
- For the beta release to reuse CI, the last content PR must be a PR into `beta`, rebased on it, carry `ci-run`, be green, and be the last merge before the cut. If any of that is missing the release runs the full suite, as it always did — nothing to fix, it is only slower.

## Release Process

RC-branch model (adopted with #89): `beta` is never frozen — features merge there continuously; each release stabilizes on its own branch.

- Feature/fix work: branch off `beta`, PR back into `beta` (owner review + green CI required)
- To cut a beta: the last content PR carries the version bump and the changelog entry (Beta cadence, rule 5); once the owner has merged it, `gh workflow run release.yml --ref beta -f channel=beta -f skip_vt=false` and watch it to green. The run's `Reuse green CI (beta only)` job says whether the suite was reused or run
- To stabilize a release: cut `release/vX.Y.Z` from `beta`; on that branch bump `package.json` (e.g. `2.0.0-rc.2`), commit `build(release): <version>`, push, then `gh workflow run release.yml --ref release/vX.Y.Z -f channel=beta -f skip_vt=false` and watch it to green
- RC-branch fixes are back-ported to `beta`; features never merge into a release branch
- Prerelease tags: `-beta.N` and `-rc.N` — both ride the beta update channel; rc outranks beta, final outranks rc
- Promote to stable: desktop-test the released beta/rc build first (Beta cadence, rule 9) and put `desktop-tested` (or `runtime-validated`) on the promotion PR — that PR is the one place the `Desktop test gate` asks for a label; then merge `release/vX.Y.Z` → `main`, run the release workflow from `main` with `channel=stable`, then delete the release branch
- **Targeted stable patch (ADR-027).** A patch to a qualified stable may carry its WP1 evidence forward instead of requalifying: cut `release/vX.Y.Z` from the previous stable's tag on `main`, commit `tests/wp1/carry-forward.json` declaring every non-neutral file changed since `boundHead` with named regression tests, an owner decision under `docs/wp1/` and the ADR-009 PR, and merge that PR into `main` as a merge commit (its parents must be the base and the PR head). Both the suite and the gate read the declaration only as committed. The candidate check judges it (only Markdown and the manifest may change under neutral paths; once a base has the rule, its gate files are frozen); the release gate's check 5 requires ci.yml's push run on the merge commit completed and its three Test jobs (one per OS) green, an ADR-009 PASS at the PR's final head, and the base tag the repository's latest published release, made by release.yml (author `github-actions[bot]`), on the base commit; on every stable cut the gate also reads the paths changed since `boundHead` from git itself, outside the suite. Caps: 16 files; in counted paths (outside `tests/`, `.github/` and two release scripts proven never packaged) 600 lines, no added line over 1000 characters and at most 64 KiB added, counted cumulatively from `boundHead`. Delete the file before the next qualified stable (the suite fails until it is gone)
- Changelog is generated from `src/renderer/changelog.ts` (single source; also drives the in-app "What's New" modal). Before a release, add the version's entry there, run `npm run changelog` to refresh `CHANGELOG.md`, and commit both. `release.js` already syncs the version line; the release workflow auto-populates the GitHub release notes from the same file (`scripts/gen-changelog.js --notes <version>`) — no hand-pasting. CI (`Changelog in sync`) fails on drift
- **Guide pictures** are recorded and accepted after the version and the changelog, or the release gate refuses the cut: [scripts/guide-walks/README.md](scripts/guide-walks/README.md)
- **User-facing surface sweep — required before any release.** The changelog is not the only thing a user reads, and the others have no CI guard, so they drift silently: beta.15 shipped with a README describing features that were never built, and a tips library whose newest entry predated the Agent Canvas, the Feature Guide and pages-as-tabs by two months. For every feature added or changed since the last release, walk this list and either update the surface or record that it needs nothing:
  - `src/renderer/changelog.ts` — What's New + `CHANGELOG.md` (CI-guarded, the only one that is)
  - `src/shared/app-knowledge.ts` — the Feature Guide reference AND what "Ask Conductor" knows; **add a known-issues entry for anything shipping with a live workaround**, so users are not left believing a bug has no fix
  - `src/renderer/tips-library.ts` — a tip for anything discoverable that a user would not find alone; delete tips for removed features
  - the setup + the Feature Guide cards — a new page or panel that no card mentions is invisible
  - `README.md` and `docs/features.md` — screenshots included; a shot of a superseded UI is worse than none
  - the feature map — run `npm run feature-map:page` and render `.ccc-canvas/feature-map/index.html` on the Agent Canvas (the `agent-canvas` skill); its "nothing explains it" report lists the elements that need a tip, a line of guide text or a card (`docs/agent-conventions.md`, "Feature map")
  - the release notes in `src/renderer/changelog.ts` — name the CVE (or GHSA) id of every publicly known runtime vulnerability the release fixes, dependency ones included
  - `.bestpractices.json` and the project's OpenSSF Best Practices entry — update both when an answer changes
- Commits/PR titles follow Conventional Commits, enforced by a Husky `commit-msg` hook and the `PR Title` workflow (`commitlint.config.js`)
- **Security-sensitive changes need an adversarial-review PASS before merge is recommended** (ADR-009). Touching IPC/preload, the Conductor MCP server, PTY argv construction, credential/keychain code, the updater's verification path, Electron `webPreferences`, or bumping a *runtime* dependency's major version? Run `/adversarial-review` — independent attacker sub-agents, not a re-read of your own diff. The author never attacks their own change. Docs/styling/changelog-only work is exempt. Unsure → it's required (fail closed). Dismissing a CodeQL/Dependabot alert as a false positive goes through the same pass. The pass is the beta's one review round (Beta cadence, rule 2): one pass, one fix batch, one confirmation, then a narrow check of any later fix diff — not a loop
- **Required means run it, not offer it.** When the change touches one of those paths, dispatch the pass — do not stop and ask whether to. "It spawns several agents" and "I wrote it so I can't review it" are the reasons the skill exists, not reasons to defer; the author orchestrates and the sub-agents attack. The skill is model-tiered for cost: `fable` scopes the surface and runs a thesis-assertion check, then `opus`/`sonnet` attack only what that narrowed down. Writing security-sensitive code and leaving the gate unrun is the one outcome to avoid
- **Beta exception (owner decision, 2026-11-15).** A beta release may merge a change with its adversarial pass owed. Every owed pass is listed, and all of them run in one security round before the stable release; nothing reaches stable with a pass owed. This defers the pass; it does not skip it, and the embargo rules below still apply in full
- The live SSH matrix (tests/live/ssh-statusline-*) is retired (owner, 2026-11-22). A check that the session helper works across devices (the test VMs, the Mac, Linux hosts) replaces it when the remote helper needs one. Its packs and harness are deleted (2.1.3-beta.40, ADR-059), and `src/main/pty-manager.ts` has no SSH branch to guard.
- Issue lifecycle: label an issue `in-beta` (don't close it) when its fix merges to `beta`. When an rc is cut, the milestone's open `in-beta` issues are relabeled `in-release` AUTOMATICALLY (the `roll-rc` job in `release.yml`, `scripts/roll-issues-into-release.mjs`) — the fix is in a cut release candidate, one step past beta. Closing on promotion to `main` is AUTOMATIC too (`.github/workflows/close-in-beta-on-promotion.yml`, #134) and keys off either lifecycle label — an unlabeled issue is never rolled or closed, so applying `in-beta` on the beta merge is the step that matters. See CONTRIBUTING.md ("Issue lifecycle")
- Release-line labels: an issue/PR carries exactly one release label. The line in work is 2.2 (the release that was to be 2.1.3 ships as 2.2.0). Before a line's x.y.0 ships, that is the line label (`release-2.2`, every `in-beta` issue included, so "what ships in 2.2?" stays accurate); once x.y.0 has shipped, patch work carries the patch label (`release-2.2.1`, then `release-2.2.2`, ...) and NOT the line label — the reconciler reads a leftover `release-2.2` on an in-beta issue as the same line rather than a contradiction, but new labelling uses the patch label. Work deferred past the line in work takes none of its labels: it is `backlog`, or carries a later line's label once that line is named. **`in-beta` (or `in-release`) with another line's label is a contradiction** — either lifecycle label means the fix already ships in the line in work. See CONTRIBUTING.md ("Release-line labels")
- Issue disposition — nothing in limbo (#437): every open issue carries exactly ONE disposition — a `release-<x.y>` line (or, once that line's x.y.0 has shipped, a `release-<x.y.z>` patch label), or `backlog` / `triage` / `wontfix` / `duplicate` / `excluded`. When you touch an issue, leave it with a disposition (a new issue defaults to `triage`); once it is committed (`in-beta` / `in-release` / `loop-claimed` / `loop-in-progress` / `loop-done`) give it a release label (the line label before x.y.0 ships, the patch label after). `.github/workflows/issue-disposition.yml` reconciles this on a schedule — it auto-adds `triage` and (for `in-beta`/`in-release`) the active release label (the line, or the next patch once x.y.0 has shipped), and flags the rest for a human. See CONTRIBUTING.md ("Issue disposition")
- GitHub Actions builds Windows (.exe) + macOS (.dmg) + Linux (.AppImage, experimental) installers; the release job tags the exact built commit (`--target`) so the in-app updater orders releases correctly
- Linux builds on ubuntu-latest → glibc 2.39 floor (Ubuntu 24.04+/Rocky 10+); older distros need a container build. Vision on Linux requires a deb/rpm Chrome/Chromium (snap confinement blocks the CDP profile dir)
- Never commit secrets, .env files, or personal paths

## Security embargo — read before writing ANY doc about a security finding

**This repository is public. Anything that gets pushed is publication.** If you have found
or been handed an unfixed vulnerability, it does not go into a `CONTEXT.d/` fragment, an
ADR, a commit message, a branch name, the changelog, an issue, or a PR — it goes into a
private GitHub Security Advisory, and the fix is developed in the private fork attached to
that advisory. See `SECURITY.md` ("Embargo") for the rule and
`docs/security-embargo-runbook.md` for the **executable procedure**.

You can do this yourself — you do not need to be the repo owner. Private vulnerability
reporting is enabled, so any account can file the advisory and get a private fork. The
obvious API call is the wrong one: `POST .../security-advisories` needs admin and 403s;
`POST .../security-advisories/reports` is the open one. Do not conclude from that 403 that
you have no private channel (ADR-011).

**File it with `node scripts/file-advisory.mjs` (`--dry-run` first). Do not hand-build the
payload and do not call the endpoint directly.** The report needs `vulnerabilities[]` and
`cvss_vector_string`, and omitting either returns a **bodyless `500`, not a `422`** naming the
field — which reads as a GitHub outage and is not one. Read
`docs/security-embargo-runbook.md` BEFORE the first API call, not after it fails: the
procedure is already written down, and re-deriving it from the GitHub docs cost five wasted
attempts and a wrong diagnosis (#207). The script also refuses a description file written
inside the repo, because `CONTEXT.d/` is tracked.

`CONTEXT.d/` is the trap. The running log *feels* like a scratch notebook and is in fact a
tracked file; a fragment describing a live bug is a disclosure with a repro attached. A
fragment written during an embargo may say *that* a finding exists and was routed
privately — never the component, the mechanism, or the repro. The public record (fragment,
changelog entry, advisory) is written **after** the fix ships, all at once.

The squash-merge body is the second trap: GitHub pre-fills it with every commit subject on
the branch, so a PR whose history ever named the mechanism publishes it at merge, after
everything else was scrubbed, and a public merge commit cannot be amended (#616). Merge
such a PR with a hand-written body (`gh pr merge --squash --body "..."`), never the default.

## Showing visual work — use the Agent Canvas

**Anything the user has to LOOK at goes on the Agent Canvas, not into an HTML
file you tell them to open.** A mockup, a proposed screen, a design comparison,
the built site — invoke the `agent-canvas` skill and `canvas_render` it. They
annotate it in place, anchored to the elements they are pointing at, and you
fetch the notes as one review.

This is written here because it keeps being missed: the file is the artifact,
the canvas is the mechanism, and an agent that has seen `.canvas-scratch/*.html`
in the repo reproduces the artifact and drops the mechanism. Two separate
sessions did exactly that on 2026-08-20.

Two traps worth knowing before you hit them:

- **The canvas serves ONLY this session's configured project folder and the
  worktree the app set aside for it.** A scratch or temp directory is refused, and
  the standing "put temporary files in the scratchpad" instruction does not
  apply to anything you intend to render. Write it under
  `<your worktree>/.ccc-canvas/`.
- **A render is a handover.** Batch what you know, render once, then stop
  touching that surface until their notes arrive. Rendering again while they are
  annotating means they are marking up something already stale.

## Documentation protocol (CARP)

- **Running log:** add a dated fragment under `CONTEXT.d/` for your work (see `CONTEXT.d/README.md`). `CONTEXT.md` is generated + gitignored — never commit it.
- **Architecture decisions:** add an ADR under `architecture/decisions/` (`YYYY-MM-DD-adr-NNN-title.md`).
- **README / AGENTS.md:** update only on a *structural* change (new subsystem, changed conventions), not per feature.
- Don't add status/summary docs; summarize in the PR. Keep docs at the right scope.

## Deeper references

- `.claude/skills/adversarial-review/SKILL.md` — the adversarial review pass required for security-sensitive changes (ADR-009), plus the path table that decides when it applies.
- `.claude/skills/LoopReady/SKILL.md`, `.claude/skills/StartLoop/SKILL.md` — the model-tiered autonomous-backlog pair (premise-review fan-out → labelled plan → autonomous run to PRs), and `docs/loop-autonomy.md` for the contract a "don't ask" run must respect and the blockers it cannot cross.
- `docs/security-embargo-runbook.md` — the executable procedure for an unfixed vulnerability: who can do what, the `gh` recipes, the private-fork workflow, and the traps (ADR-011).
- `docs/agent-conventions.md` — the detailed agent/contributor conventions (hard constraints, IPC channel rules, branching & review).
- `CONTRIBUTING.md` — contributor mechanics, commit-message format, changelog workflow.
- `docs/versioning.md` — versioning scheme, prerelease suffixes, update channels, rolling re-release vs. version bump.
- `architecture/decisions/` — ADRs (the *why* behind architectural/tooling calls).
- `docs/session-isolation.md` — running parallel agents without collisions (`scripts/session-guard.mjs`, the `PreToolUse` hook, ADR-012).
- `docs/dev-alongside-prod.md`, `docs/USER_GUIDE.md`, `docs/code-signing.md` — operational guides.
