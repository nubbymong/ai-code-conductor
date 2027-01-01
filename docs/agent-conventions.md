# Agent & contributor conventions

Working conventions for AI agents and contributors in this repo. Read this
before making changes. It expands on `AGENTS.md` (the canonical, cross-tool agent
brief; `CLAUDE.md` just imports it via `@AGENTS.md`) and complements `README.md`
(what the product is) and `CONTRIBUTING.md` (contributor mechanics).

## Build, run, test

```bash
npm run dev          # dev with HMR (prefer the `ccc` launcher — see below)
npm run build        # production build (electron-vite)
npm run typecheck    # tsc --noEmit (node + web projects)
npm run test:unit    # vitest (fast; run `npx vitest run` for one-shot)
npm run test:e2e     # Playwright
```

- **Run dev via `ccc`** when you can — it isolates dev data from prod and cleans
  up all dev processes on exit. See `docs/dev-alongside-prod.md`.
- Some logging/db tests are **native** (better-sqlite3 built for Electron's ABI):
  `npm run test:unit:native` / `*.native.test.ts`.

## Architecture (where things live)

- **Main** (`src/main/`): Electron main — PTY (node-pty), IPC handlers
  (`src/main/ipc/`, one file per domain), config/session persistence, statusline,
  vision MCP, cloud agents, tokenomics, the forked logging/tokenomics workers.
- **Renderer** (`src/renderer/`): React 19 SPA, Zustand stores
  (`src/renderer/stores/`), xterm.js terminals (WebGL addon), Tailwind v4.
- **Preload** (`src/preload/`): the typed IPC bridge — ALL renderer↔main traffic.
- **Shared** (`src/shared/`): types + IPC channel constants used by both sides.

## Hard constraints (don't violate)

- **Renderer never imports Node** (`path`, `fs`, …) — go through IPC/preload.
- **`src/main/data-paths.ts` stays electron-free** (it runs inside the hooks
  utilityProcess). No `electron` imports; there's a unit test guarding this.
- **IPC channels** are declared once in `src/shared/ipc-channels.ts` and typed in
  both the preload `ElectronAPI` interface and `src/renderer/types/electron.d.ts`.
  Add a channel in all three places. The one exception is the Snap overlay's own
  page: its two channels are declared in `ipc-channels.ts` and spelled out again in
  its own sandboxed preload, `src/preload/snap-overlay.ts`, which must build to one
  file (`tests/unit/main/snap-overlay.test.ts` holds the two equal).
- **No default exports** except a React component that is the sole export of its
  file.
- **Terminal perf:** a terminal keeps 1,000 lines and the earlier ones are read back into a second one of 10,000 (ADR-071), neither raised; only chunk PTY writes > 256B; never
  queue all writes.
- **Per-tab state says what it holds, where it takes it.** A main-process module
  that keeps something for a tab (a map keyed by the session id) calls
  `hold(tabId, row, release)` from `src/main/sessions/release-table.ts` at the
  line that first stores it, under a row of the release table marked `held`,
  with one release function per row that takes the tab's id. The table lets go
  of it at that row's own place: a cleanup row at every cleanup walk, a
  session-end row at the session's end, a tab-close row at the tab's close (bar
  one: where a start may go on with the session before it (`goesOn`), its own
  kill leaves `idleMarks`, and `letGoAtNewRun` lets go of it before the new
  process is started, where it does not go on; a session kept for a tab that
  ends with no take-over lets go of it through `letGoAtKeptEnd`). A
  hold never refuses, never lets go at once, and never keeps the tab's record.
  Do not add a call by id to `pty-manager.ts` for such state; a new kind of
  holding gets a new held row in the table. A row stays fixed (a call by id)
  only when its release is more than a let-go or must run at every walk, and
  then its `fixed` says why. The teardown ledger checks every held row (stored
  means held; after the row's walk, not held). A test locks this contract
  (`tests/unit/architecture/session-contract-lock.test.ts`, ADR-050): a new
  map or set keyed by a tab's id anywhere in main fails it unless it is held,
  and so does a new call in the pty:kill handler after the close, in
  `endRun` or in `finishSession`, a new fixed row, or a new door named after
  the second provider on the core's or the launch bindings' interfaces (name
  it for what it does, for any provider). What cannot move yet is
  on its one list, `tests/wp1/session-contract.json`, whose numbers only go
  down: raising one is a change a reviewer sees.
- **One menu.** Every right-click and `...` menu is drawn by one part,
  `src/renderer/components/ui/ItemMenu.tsx`, and a `...` trigger is its
  `DotsButton`. A menu is one pure function of its items beside its surface
  (entries: item, rule, label, block), mounted by the surface only while open;
  the part places it, owns its keys, closes it and keeps a press outside it
  from reaching anything. Words follow `ui/menuWords.ts`: sentence case, the
  ellipsis only on an item that asks before it acts, one name per action, no
  sentences, red for end, delete and remove; a refused item says why in one to
  four words. Do not build a menu by hand (`role="menu"`, `menuitem`), and
  give `aria-haspopup="menu"` only to `DotsButton` or to a trigger pinned
  where its part is mounted. A label two menus share is written once, in
  `menuWords.ts`: the scan
  (`tests/unit/architecture/one-menu.test.ts`) fails it, pins every
  `onContextMenu` and every mount of the part, and holds that every menu of
  the inventory (1 to 43) is on the part: nothing is owed. The pins of what
  each menu says are in `tests/unit/renderer/menu-pins.test.tsx`.
  An item can carry one layer to the side (`sub`: a command bar section's Colour):
  a press or Right opens it beside the menu, inside the window
  (`placeMenuSide`), Left or Escape closes it; the part has that one level
  and no more, so a menu that wants a second level is a design question, not
  a third part. A switch is `check` (a menuitemcheckbox), a choice `tick` (a
  menuitemradio); `keepOpen` is for an item a user presses several times in a
  row (the watchdog checks), and `runFrom` hands an item its own element when
  what it opens points at it (Start another). The sidebar's menus are pure
  functions in `sidebar/sidebarMenus.tsx`, a session row's in
  `sidebar/SessionContextMenu.tsx`, a tab's in `TabBar.tsx`, the command
  bar's in `command-bar/menus.tsx` (a button's, a tool's, Partner's, a
  section's, the bar's own, a band's, Add's) and Snap's in
  `ScreenshotButton.tsx`. Where a button or a section shows is said in
  `lib/shows-in-words.ts`'s words (All configs, This config only), never
  re-derived; a layer that picks one of several places ticks the current one
  and leaves it with nothing to run.
- **One config editor, every config field in one closed table.** A saved config is
  made and edited in `components/ConfigEditor.tsx` and nowhere else.
  `components/config-editor/places.ts` is a `Record` over each of the config's
  own fields, and each assistant's options are listed in its window package
  (`providers/<id>`, `configForm`): a field is set by one row of the editor or
  is *carried* (stored, round-tripped, set by no row, with where it is written
  said beside it). Add a field to a type and the typecheck fails until its table
  names its row; `tests/unit/renderer/config-editor-fields.test.tsx` holds it
  again. The rows of an assistant's options are data (label, control, choices,
  the field each reads and writes) that the editor draws, so the editor never
  compares a provider name (ADR-056). A machine is picked from the Machine tray,
  never typed; secrets leave through `utils/configSecrets.ts` and their results
  are checked.
- **An assistant's own options are reached through its packages.** A config and
  a saved tab keep them where the package's options part says (an assistant
  without one: `harnessOptions.<id>`), read and written by `readOptions` and
  `writeOptions` (`src/shared/providers/options.ts`). Which of them count,
  and what main checks of them, is the package's; app code names no assistant's
  options field.
- **An assistant is added by its package, not by editing the app.** Three tests under
  `tests/unit/architecture/` say how far that is true and refuse a step back.
  `provider-name-ratchet.test.ts` counts checks against an assistant's name;
  `closed-harness-lists.test.ts` counts the places that have to name every assistant (a
  `Record` over an id type, a union of two ids, an id written as a key) and, apart, the
  pairs of names that differ only by an assistant's id inside them: each keeps an exact
  number per file, lowered with the change that takes one out and never raised.
  `third-harness.test.ts` registers a made-up assistant, Kite
  (`tests/fixtures/third-harness/`), and asks at the surfaces of its table whether it
  is carried there; `tests/wp1/third-harness-missing.json` names those of them that do
  not yet, and a change that mends one takes it out. New code asks the registry and lets
  the package say its own value.
- **dev/prod isolation:** new dev-only behavior gates on `!app.isPackaged` and
  must be a no-op when packaged. New long-lived ports must be split dev/prod (see
  `resolveHooksPort` / `resolveConductorMcpPort`). The vision browser's port is the
  system's; `resolveCdpPort` splits the name of its profile folder. See ADR-001.
- **A page's effects run again each time its tab is shown.** A page (the ones
  `components/PageHost.tsx` keeps) is hidden with React's Activity, which lets
  every effect go at a hide and sets every one up again at a show, whatever its
  deps. What resets, fills, focuses, selects or scrolls on a change uses
  `useOnChange` / `useOnChangeLayout` (`stores/paneOcclusionStore.ts`: once at
  first set-up and once per change of its keys, never because a page was shown),
  and what must end only at a real close (a sign-in the user started, a flag
  that says a screen is still there) uses `usePageCloseEffect`. Do not write a
  `useEffect` that calls a setter, `focus()`, `select()` or `scrollIntoView()`
  for this, or keep a ref to remember what it last did: the scan
  `tests/unit/architecture/page-effects-run-once.test.ts` fails it, unless it is
  named there with a one-line reason (its list only shrinks).
  Key an effect on what it MIRRORS (an id, a name), never on an ask. The hook
  compares with the keys of its last run, and a hidden page runs none, so a key
  that leaves and comes back while the page is hidden is no change. A link or
  request that a parent hands down and takes back (a Settings tab, a Feature
  Guide card, a Logs jump) carries its own identity, a counter or a new object
  per ask, and the effect is keyed on that: the same tab asked again is a new
  ask.

## Tests and probes never act on a real home

- **Every vitest run is home-isolated.** `tests/helpers/home-isolation.ts` is the
  first setup file of `vitest.config.ts` and `vitest.native.config.ts` (both run
  in forks): the home variables (HOME, USERPROFILE, APPDATA, LOCALAPPDATA, both CLI
  config-folder overrides, and the XDG folders off Windows) point at a fresh
  folder per worker, re-asserted before every test, and the app's data folder
  (`CCC_E2E_DATA_DIR`) is pinned per test file under the worker's temp folder. The
  guard in `tests/helpers/home-guard-core.mjs` then throws
  `TEST_ISOLATION_VIOLATION`, even when the code under test catches it, for: the
  wrapped fs calls (deletes, moves, writes, creates, write-flag opens and reads, fd
  and FileHandle calls on a real-home file) aimed at a real home; child_process,
  ChildProcess and node-pty spawns whose working folder, child environment (home,
  temp, XDG, git and npm config variables, and the CLI and app
  config-folder variables) or a path written in an argument is in a real home; a
  `cd` / `chdir` / `pushd` (glued forms such as `cd/d`, `cd\` and `cd..`
  included) or PowerShell `Set-Location` / `sl` / `Push-Location` into or above a
  real home, a drive or filesystem root that holds one included, in a shell line
  (exec, `shell: true`, `cmd /c`, `sh -c`, `pwsh -Command`); worker_threads
  Workers other than a toolchain worker (a script in the project's own
  `node_modules`, such as esbuild's, which starts with the guard loaded first and
  no preload in its execArgv); `process.execve`; and `process.binding('fs')`. The
  executable itself is allowed, and so are the running node binary as the command
  word of a hook command written in an argument (never as an operand), a node
  script and the command word (that position only) of a `cmd /c` / `sh -c` line
  inside the real npm or nvm folder. The temp folder, a CI runner's `RUNNER_TEMP`
  (only `<work>/_temp` beside the checkout; a CI step's own home inside it stays
  protected) and the checkout are not real homes. An unlink, rm or rename acts on a
  link itself, so a link into a home as the last component, written without a
  trailing separator, is not refused there.
  Node children load the same guard through NODE_OPTIONS, and a child env that omits
  a home or temp variable gets it filled in.
- **Not covered:** native addons (they write natively); a non-node child beyond
  its environment, working folder and arguments (a native tool that finds the
  profile through the OS, e.g. to expand `~`, reaches the real one); shell
  re-assembly of an argument (quotes or carets inside a word, `%VAR%` / `$VAR`, a
  PowerShell `-EncodedCommand`, a relative path after a `cd` the guard did not
  see); anything started outside these entry points; a refusal inside a toolchain
  worker fails that worker's call but is not recorded in the test. Keep those on
  temporary folders yourself.
- Never loosen the guard to make a test pass: use `os.homedir()` / `os.tmpdir()`
  (already isolated) or mock the code that reaches the real location.
  `originalHomeEnv()` is for locating tools, never for writing.
- **Probes and fake CLIs outside vitest** start with
  `node --import <file URL of tests/helpers/probe-guard.mjs>` and an env from
  `isolatedProbeEnv(root)` (a fresh env with every home variable inside `root`),
  never the inherited `process.env`. On Windows `--import` needs a `file:` URL or
  a `./relative` path. A probe vitest config (`--config`) does not inherit
  `vitest.config.ts`: it must list `tests/helpers/home-isolation.ts` first in its
  `setupFiles` and set `pool: 'forks'`.
- `vitest.live.config.ts` is deliberately not covered (real ssh, real keys).

## Session isolation (parallel agents)

- **One session = one worktree = one branch.** Several agents run against this
  repo at once. Claim your own before you change anything:
  `node scripts/session-guard.mjs claim --base beta` (or `adopt`, if you are
  already in a worktree made for you).
- **Never work in the primary checkout or another session's worktree.** Their
  branch can change under you, and they may hold uncommitted work. A
  `PreToolUse` hook enforces this — writes and mutating git outside the worktree
  you own are denied. `CCC_SESSION_GUARD=off` is the escape hatch.
- Prefer `git -C "<your worktree>" …` over relying on the current directory.
- Before adding commits to an existing PR branch, check
  `git log --oneline origin/<head>..<local-branch>` — a local ref can carry
  unpushed commits that are not part of that PR.
- Full guide: `docs/session-isolation.md`; rationale in ADR-012.

## Branching & review

- Branch off `beta`; PR back into `beta`. `beta` is never frozen; releases
  stabilize on their own `release/vX.Y.Z` branch (see `CONTRIBUTING.md`).
- Protected branches (`beta`/`main`) require a **code-owner (@nubbymong)** review
  — you cannot self-approve. CI (`Test` matrix, Win + macOS) is gated on a
  `ci-run` PR label. A push to the PR cancels the run it replaced; another
  label change does not start the tests again; a docs-only PR skips the suite
  on Windows and macOS and still reports green.
- **Beta cadence (AGENTS.md, ADR-028):** the owner approves a beta's scope
  before it is built; one review round per beta on a frozen head (one pass,
  one fix batch, one confirmation, then a narrow check of any later fix diff;
  off the security-sensitive paths that round is one independent review);
  majors and anything the beta introduces are fixed before the cut, minors in
  older nearby code become tickets for the next beta; the version bump rides
  in the last content PR; the beta release reuses green CI for the same tree;
  desktop testing is done on the released beta, so a PR into `beta` needs no
  desktop-test label (only the stable promotion PR into `main` does).
- Commit messages: imperative subject, explain the *why*; end with the
  `Co-Authored-By:` trailer when authored with an assistant.

## Feature map

The app is mapped as layer > feature > element in `src/shared/feature-map` (ADR-065), and
`tests/unit/architecture/feature-map.test.ts` judges it against the code. An element is one thing a user
can see or touch: a button, a menu item, a pill, a dot, a count, a field, a switch, a hover, a notice, a
shortcut, a drag handle.

- **You change a screen element, you change its map element in the same PR.** The judge reads every site in
  `src/renderer` (`tests/unit/architecture/renderer-scan.ts`). A file's count of sites not on the map is in
  `NOT_YET.elements`; it is exact and only goes down. A new site fails, and the judge says so: the count
  never rises, so map the new element. It names the features that list the file, prints an entry per site that
  has a test id (an id stub, the anchor, the kinds the scan derived, a slot for what an action does, for
  states and for the hover), every one of them, and lists the line of every site that has none, which wants a
  `data-testid` first. A count that falls is lowered to the
  number the judge gives. A new screen file starts at zero. A lane that adds a menu, setting, page, shortcut, tip, guide entry
  or knowledge section adds its node, or the rest of that list rises above its ceiling
  (`CEILINGS` in the judge). A ceiling is lowered by the PR that maps something, and never raised.
- **The anchor is the test id the element already has** (`data-testid`, or a menu entry's `testId`). Add no
  second attribute. An element with no test id gets one in the PR that maps its layer. An id a file only
  hands to a shared control (`testId`) is drawn in that control's file, so the element says its own kinds; a
  `title` written beside the id (on the same element, or in the same object) is that control's hover, and the
  element carries `hover`. A menu item is
  `{ menu, item }` (item `*` for rows the data draws; `testid` too where its row has one that a walk names),
  a shortcut `{ shortcut }`, a fixed key
  `{ chord, file }`, a page `{ page }`, a Settings row `{ setting }`. A test id that ends in `*` is a prefix
  (a template such as `tab-extra-args-mark-${kind}`), and no other element may claim an id it covers.
- **The kinds are a closed list of nine**, and an element may carry several. Seven are derived from the code,
  and the judge fails an element that lacks one its site shows: `action` (a click or press; a double-click is
  the same element's second gesture, written in its `does`), `choice` (a switch, option, select, ticked menu
  item), `input` (a field you type in), `hover` (a `title` or a hover card), `status` (shows a state by itself
  and changes without you), `context` (a right-click), `drag`. Two are declared: `key` (backed by a shortcut)
  and `notice` (appears unasked). A menu is an element with no kind of its own and its items as children, one
  for each literal entry id its function writes, or a row function of the same file that it calls (the
  function is named in `menu-inventory.ts`).
- **A state is named once, in `states.ts`**: an id, the word the user reads and what it means in a few words.
  A word is listed once, so one word means one thing everywhere. Where the app draws the word from a table
  (`CARD_STATE_SAY`, `LINK_WORDS`, `TOAST_WORDS`), name the table and each state's key in `says`, and add the
  table to `TABLES` in `feature-map-world.ts`; the judge compares the table's word with the vocabulary's.
  Every status and choice lists its states.
- **Names are as the user sees them**: an action is one to three words. Every hover says what it shows. No two
  keys of a layer are one key.
- **Links live in the map.** A feature links the knowledge section (or one paragraph of it, by its opening
  words) and the guide entries (src/shared/guide) that explain it; a tip names its node with its `map` field (a
  tip's id never changes: a user's saved usage is keyed by it). `app-knowledge.ts` is not edited for the map.
  A link by paragraph is `{ section, starts, covers }`: `covers` quotes the words of that paragraph that explain
  the feature, so a reader can see whether they do, and the judge fails the link when the paragraph no longer
  begins with `starts` or says `covers`. It cannot tell whether the words you chose are about the feature: read
  them.
- **Say what each thing does.** Every name, `where`, state meaning and layer name is non-blank, and an action
  (a menu item included) has a `does`. A slot of the printed entry (`<as seen>`, `<what it does>`,
  `<what it shows>`) left as it is counts as blank: paste the entry, then fill it. A state a table has no word for is `null` in `says.keys`.
- **What the scan sees.** A site is an intrinsic element a user can touch or read, with the props it writes and
  the ones it spreads from an object the same file holds (`{...common}`, `{...handlers(x)}`, an inline
  object); a role or type a condition decides is read in every value it can result in. A `summary` is a site.
  A spread name is read in the function the element is in first, then those around it, then the file; a name
  written inside an object that is spread (a function's own local const, a local function it calls) is read from
  where that object is written, not from where the element is.
  One gap is known: a spread of a prop the file receives (`{...rest}`) cannot be read from here. No site is
  missed because of it today: `ColourChip` (rows/RowParts.tsx) takes only `aria-hidden` and `aria-label` in its
  rest, and the callers of `TrayRow` (machines/parts.tsx) pass only `style` and `data-` attributes. `TrayRow`
  would become a site if a caller passed a handler or a title, and five sites spread a received prop that may add
  a kind (KeepRunningDialog, rows/RowParts, sidebar/Badges, ui/Dialog, ui/NoticeDialogParts). The walk of the
  running app is what will close it.
- **Every feature has a guide entry** (`tests/unit/architecture/guide-walks.test.ts`): name its walk in the
  feature's `guide` list. That test also holds every page of the app to an entry, every walk to parts that are
  still there and every step to the rules of a step. Something nobody opens goes on its short list, with why.
- **Every feature says what each assistant does with it** (`assistants`), or `none` with why no assistant matters (4
  to 40 words). For each assistant the app registers: at most one line that is `same` (what it does, up to 25 words)
  or `differs` (what is different and meant, up to 40), and any number of `gap` lines (what is missing or wrong, up to
  40, each with a public issue of its own), at least one line in all. An assistant that has the feature has its `same`
  or `differs` line beside its gaps; a gap stands alone only where the assistant lacks the whole feature. A line is at
  least four words, and no two lines of a feature read alike unless both are `same` lines of two assistants. A
  `differs` line quotes what the screen shows for it (`says`: two words or eight letters, from a string or the text
  between tags of a `.ts` or `.tsx` file under `src/renderer` or `src/shared`, never a comment, the map, a test or the
  value of `testId`, `data-testid`, `data-ux-id`, `className`, `id` or `key`), or
  `says: null`, which means somebody looked and found no words. Read each line from the code: on this computer, through
  the session helper, on another machine and on each system. A new feature and a changed one say it in the same pull
  request. `node scripts/feature-map.mjs sides` prints them all.
- `npm run feature-map:page` draws the map as one page at `.ccc-canvas/feature-map/index.html`; the release
  sweep renders it on the Agent Canvas, and its "nothing explains it" report is the list of elements that need
  a tip or a line of guide text.

## Documentation protocol (CARP)

- **Running log:** add a dated fragment under `CONTEXT.d/` for your work (see
  `CONTEXT.d/README.md`). `CONTEXT.md` is generated + gitignored — never commit
  it.
- **Architecture decisions:** add an ADR under `architecture/decisions/`
  (`YYYY-MM-DD-adr-NNN-title.md`).
- **README / AGENTS.md:** update only on a *structural* change (new subsystem,
  changed conventions), not per feature.
- Don't add status/summary docs; summarize in the PR. Keep docs at the right
  scope (root = project-wide; subdir = component-specific).
