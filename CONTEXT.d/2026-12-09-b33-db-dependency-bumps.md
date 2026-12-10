## 2026-12-09 -- beta.33 lane DB: the pre-cut dependency roll-in (Dependabot #777 to #781) and the open alerts

The pre-cut security roll-in for beta.33. The owner, 2026-09-25: "Before you cut the next beta
release ensure you check the code scanning security and dependabot stuff please" and "just make
sure it rolls in any outstanding dependabot PR or security issue that's been found prior to last
stable release from the github code scanning and vulnerabilities." Applied as: the cut includes
every open Dependabot pull request against beta and fixes every open alert it can. The owner's
standing rule for betas: no ADR-009 attack pass; one round runs before stable.

Branch build/b33-db-dependency-bumps, base 5d9de2947 (loop/beta/beta33-aggregate). One commit
per bump, and three bumps have a follow-up test commit that goes with them: vitest is
1be361569 plus a61cfcb88 (the sequencer test fails under vitest 4), jsdom is cd3ed78dd plus
ad3b14179 (two of the adapted renderer tests fail under jsdom 30), electron is 3fc13dfdf plus
cfb2f2f8d (the Node pairing test fails on 45 without it). c56bf1209 (the alerts) and the floors
commit (the review round, below) edit the lockfile or the version floors on top of all of them,
so dropping a bump means dropping its pair, taking its line out of
tests/unit/meta/dependency-floors.test.ts, and regenerating the lockfile. The pull requests were
read only (never commented on, merged or closed). The lane's node_modules is shared with other
lanes, so every lockfile change was made with
`npm install --package-lock-only --ignore-scripts` and checked with
`npm ls --package-lock-only`; local tests still run the old versions, and CI's `npm ci` is the
proof for the new ones.

### The five pull requests

- #778 marked 18.0.11 to 18.4.0 (89ebb567a). A minor: parser fixes and generic return types.
  The one call site, `src/renderer/utils/markdownSanitizer.ts`, casts `marked.parse` to a string
  and its output still goes through the same DOMPurify allowlists. mermaid keeps its own marked 16.
- #779 electron 44.11.3 to 45.6.1 (3fc13dfdf, and cfb2f2f8d). Chromium 156, Node 24.23, V8 15.6.
  Electron 45's breaking changes, each against the app's use:
  - contentTracing writes only the Perfetto protobuf format. The window-motion e2e and the perf
    harness parsed the recording as JSON. `scripts/perf/lib/trace-events.cjs` (`traceEvents`,
    :297) reads either format into the same events (a track event's name, inline or interned,
    and its track's pid); bytes that are neither are an error, never an empty count. Used at
    `scripts/perf/run-matrix.cjs:278`, `:436` and `tests/e2e/window-motion.spec.ts:59`, `:286`;
    `tests/unit/scripts/perf-trace-events.test.ts` builds Perfetto traces field by field.
  - A sandboxed preload no longer has `Buffer` in scope. The app's own preloads use none (their
    import closure is `electron` and `src/shared`). The previous Snap (electron-screenshots
    0.6.2, its newest release; the only Snap on macOS and Linux) sends `Buffer.from(arrayBuffer)`
    from its sandboxed preload on OK and Save, which would throw under 45.
    `src/main/previous-snap-buffer.ts` (`givePreviousSnapItsBuffer`, :53) gives that one page's
    preload world (999, `PRELOAD_WORLD_ID`, :32) a frozen `Buffer.from` that returns a Uint8Array
    over the same bytes (`PREVIOUS_SNAP_BUFFER_CODE`, :35), only where the world has none, on each
    load; `src/main/screenshot-capture.ts:257` calls it when the package is made.
    `tests/unit/main/previous-snap-buffer.test.ts` runs the package's real preload as 45 runs a
    sandboxed one.
  - The Node of the new major: `tests/unit/scripts/ci-node-version.test.ts:51` pairs Electron 45
    with Node 24 (45.0.0 shipped Node v24.22.0, 45.6.0's release notes say "Updated Node.js to
    v24.23.0" and 45.6.1's say nothing more of it), the Node every workflow already sets.
    It was red on the bump (two of its four tests) and is green with the pair.
  - Not reached: screen capture now asks as `display-capture` (no renderer asks for display
    capture: Snap captures in main through desktopCapturer; the default session's handler decides
    by requester, not by name, and the account and browser partitions refuse all but the
    clipboard writes they name); every window and view is sandboxed, so the `window.open` process
    rule changes nothing; no `getUserMedia` desktop source, heap profiling, DevTools extension,
    worker Node integration or `requestStorageAccessFor`; no file descriptor is handed to anything
    but Node's `fs`, and none that is written or re-moded is inside the archive. The 46 permission names in the request and check handler typings are
    the same in 44 and 45. The macOS floor stays 13. The node project type-checks against 45's
    `electron.d.ts` with no error. The synchronous `safeStorage` calls are deprecated in 45 and
    removed in 46: they still work and are left for the move to 46.
- #777 vitest 4.1.12 to 5.1.2 (1be361569). The lockfile change is line for line the pull
  request's. One change reaches the repo: `clearMocks` is on by default, which would wipe every
  mock's calls before each test; the suite was written for 4, so each of the five configs sets
  `clearMocks: false` (`vitest.config.ts:46`, `vitest.native.config.ts:18`,
  `vitest.live.config.ts:21`, `scripts/ci/b32-capture.vitest.config.ts:16`,
  `scripts/ci/b32-capture-facts.vitest.config.ts:18`): the same behaviour. Not reached: no hoisted
  `vi.mock`, `vi.unmock` or `vi.hoisted` below a file's top level; no unawaited `resolves` or
  `rejects`; no `test.sequential`, `toThrow('')`, Temporal, snapshot, worker id, `resolveConfig`,
  `populateGlobal`, `@vitest/expect` or removed entry point (`vitest/node` keeps `BaseSequencer`,
  which `WeightedShardSequencer` extends); every json reporter run names its `outputFile.json`;
  no blob or merged reports; the one `-t` pattern in a script reads the whole name; Node 24 and
  22 are inside the new floor; vite 7.3.8 is inside its peer range. One test did reach a change:
  `BaseSequencer.sort` now asks the run's cache for `getTestSpecificationResult` and reads file
  sizes from the disk, where 4 called `getFileTestResults` and `getFileStats`. The fake context
  in `tests/unit/scripts/shard-by-weight.test.ts:126` offered only the old calls, and CI run
  48433757737 failed it (Test part 3, both Windows legs). a61cfcb88 gives it the new call; the
  sequencer and the config are unchanged.
- #780 jsdom 30.0.1 to 31.0.1 (cd3ed78dd). The lockfile change is line for line the pull
  request's. A dev dependency: only the renderer unit tests run in it. Its breaking changes: the
  optional canvas backend moves to `@napi-rs/canvas` (neither is installed, as before); a JSDOM
  may return a partly parsed document while a blocking script loads (the two tests that build one
  run no script that loads anything); a new CSS engine whose serialisation can differ, and focus
  that leaves an element that stops being focusable a task later. Those last two are what the
  four renderer tests that jsdom 30.1 turned red in beta.32 read (CONTEXT.d
  2026-12-09-b32-d32n-dependency-bumps.md); they cannot run on the lane's machine, so the Windows
  test parts are the proof. jsdom still takes undici through the repo's override (7.30.2) and
  uses the same four undici names as 30.0.1. CI run 48433757737 failed eight renderer tests in
  six files on both Windows legs; in each the app sets the same style as before and only jsdom's
  read-back changed, so ad3b14179 adapts the tests and changes no source file:
  - a unitless line-height reads back in pixels (`canvas-empty-state.test.tsx:254`);
  - `color-mix(..., transparent)` reads back as `transparent 74%`
    (`footer-identity-pills.test.tsx:318`);
  - a percentage reads back at six figures, 16.6667% (`canvas-evidence-recall.test.tsx:150`);
  - `background: transparent` reads back as `none`, so the dead buttons are read by their
    parts (`canvas-plan-review-gate.test.tsx:310`, `:351`);
  - `rgb(from red r g b)` now computes to `color(srgb 1 0 0)`, as in Chromium, which the contrast
    parser reads, so the two "does not resolve" fixtures use `color(prophoto-rgb ...)` like their
    sibling (`canvas-bridge-exemptions.test.ts:181`, `:210`);
  - blurring an iframe whose own document holds focus leaves focus there in jsdom 31, while
    Chromium hands it back to the page, so the pause-shield test checks the shield's blur call
    on the focused frame (`canvas-testing-evidence.test.tsx:346`).
- #781 vite 7.3.8 to 8.4.1: BLOCKED, not taken. electron-vite builds the app, and the repo's
  electron-vite (`^5.0.0`; 5.0.0 is the only 5.x release) declares the peer
  `vite ^5.0.0 || ^6.0.0 || ^7.0.0`. A lockfile resolution with vite 8 in a scratch copy of the
  manifests reports "Could not resolve dependency: peer vite@^5.0.0 || ^6.0.0 || ^7.0.0 from
  electron-vite@5.0.0". The electron-vite that takes vite 8 is 6.0.0, a major of the build tool
  itself and not one of the open pull requests; electron-vite is not forced or patched. vite 8
  also replaces rollup and esbuild with rolldown and oxc, so the move to electron-vite 6 and
  vite 8 is its own change.
- #649, the one other open Dependabot pull request (it targets main, so it is not one of the
  five; read only): @modelcontextprotocol/sdk 1.31.0, http-cache-semantics 4.3.0, proxy-addr
  2.0.8 and source-map-js 1.2.2. Three are already at or above its version on this branch (sdk
  1.32.2, proxy-addr 2.0.8, source-map-js 1.2.2). http-cache-semantics stays at 4.2.0: the
  advisory behind the bump (GHSA-ch52-4w7c-c8xp) was withdrawn by GitHub on 2026-10-28, so there
  is no alert to close and no reason to move a build-tool dependency a minor for it. The pull
  request is superseded on this branch; it needs no action here.

### The alerts

Dependabot scans main only. 53 alerts were open when last read (1 critical, 25 high, 20 medium,
7 low); each was compared with every copy this branch's lockfile resolves. 45 are fixed here
(most by the beta.32 floors already on beta, the rest by this round), 8 stay open.

| Alerts | Package | Severity | main | this branch | First patched | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| 203 | proxy-addr | critical | 2.0.7 | 2.0.8 | 2.0.8 | fixed |
| 260 | cross-spawn | high | 7.0.6 | 7.1.2 | 7.1.0 | fixed |
| 259 | ws | high | 7.5.11 (nested), 8.21.3 | 7.5.14 (nested), 8.23.1 | 7.5.14 | fixed |
| 258, 257, 223, 222 | dompurify | high, medium, low, low | 3.4.16 | 3.5.1 | 3.5.0 | fixed |
| 255 | tar | high | 7.5.22 | 7.5.24 | 7.5.24 | fixed by this lane |
| 256, 254, 253, 252, 251, 249, 248, 247 | tar | medium, 7 high | 7.5.22 | 7.5.24 | 8.0.0 | open: no compatible fix |
| 246, 245, 244, 243, 242, 208 | hono | 5 medium, low | 4.13.8 | 4.13.18 | 4.13.16 | fixed |
| 241, 240 | @hono/node-server | medium | 2.0.12 | 2.1.8 | 2.1.6 | fixed |
| 239, 238, 237, 236, 228 | undici | 4 high, medium | 7.30.0 | 7.30.2 | 7.30.1 | fixed |
| 224 | undici (node-gyp's) | high | 6.29.0 | 6.29.1 | 6.29.1 | fixed |
| 234, 212, 211, 210, 209, 207 | @modelcontextprotocol/sdk | 4 high, 2 medium | 1.30.0 | 1.32.2 | 1.32.0 | fixed |
| 233, 232, 231, 225 | fast-uri | 2 low, 2 medium | 3.1.8 | 3.1.9 | 3.1.9 | fixed |
| 230 | ip-address | medium | 10.7.3 | 10.7.6 | 10.7.4 | fixed |
| 229 | body-parser | high | 2.3.0 | 2.4.0 | 2.4.0 | fixed |
| 221, 220 | electron | high | 44.5.1 | 45.6.1 | 44.9.1 | fixed |
| 219, 216 | @vitest/mocker | medium | 4.1.11 | 5.1.2 | 4.1.12 | fixed |
| 218, 217, 215, 214, 213 | vite | high, 3 medium, low | 7.3.5 | 7.3.8 | 7.3.7 | fixed |
| 205 | katex | low | 0.16.45 | 0.18.10 | 0.18.2 | fixed |
| 204 | source-map-js | high | 1.2.1 | 1.2.2 | 1.2.2 | fixed |

The alert fix (c56bf1209): the `tar` override moves from `^7.5.21` to `^7.5.24` (a patch inside
7.5; app-builder-lib's `^7.5.7` and node-gyp's `^7.5.4` both take it), and a new `unzipper`
override `^0.12.4` locks 0.12.5 inside app-builder-lib's own `^0.12.3` (npm audit, which reads the
same advisory database, flags 0.12.3 as high; Dependabot had not raised it yet). Both are build
tooling and never ship.

The 8 tar alerts left open are fixed only in tar 8, a new API (no Node streams or callbacks, no
subpath exports). The newest electron-builder (26.18) still declares tar `^7.5.7`, and node-gyp 12,
which @electron/rebuild 4.2 takes, pipes tar 7's extract stream, so tar 8 would break packaging
and the native rebuild. electron-builder 27 (alpha) moves to tar 8. npm audit also lists moderate
findings in electron-builder's tree (minimatch, glob, @electron/asar and the packages over them)
whose fixes are majors of those packages; they are build tooling too and are not moved here.

`tests/unit/meta/dependency-floors.test.ts` holds this round: tar 7.5.24 and unzipper 0.12.4 (both
overrides, every copy in the lockfile) and the top-level copies of electron 45.6.1, vitest 5.1.2,
jsdom 31.0.1 and marked 18.4.0, so a later merge that brings an old override or lock back turns it
red. With the package.json values put back, its first test fails with one line per package.

Code scanning: 0 open alerts on beta and 0 repo-wide (18 dismissed, 8 fixed). CodeQL analyses
only main (weekly; the latest on 2026-12-09), so beta itself has no analysis of its own.

### ADR-009 note for #320 (no adversarial pass in this beta; one round runs before stable)

Electron 44 to 45 is a runtime major. At the boundary: the renderer and main processes move to
Chromium 156 and Node 24.23; a sandboxed preload loses Electron's `Buffer`, `setImmediate`,
`clearImmediate` and the `events`, `timers` and `url` shims; screen capture asks the permission
handler as `display-capture` where it asked as `media`. What the app keeps exactly as it was: every
window's and view's web preferences (sandbox, context isolation, no Node integration), every
session's permission request and check handlers, the updater's verification path, and the fuses
(the repo sets none). One page gains code: the previous Snap's preload world gets a constant,
frozen `Buffer.from` that wraps bytes it already has; its page, session, sandbox and permissions
are unchanged, and the page's own scripts cannot reach that world.

What holds it: `tests/unit/main/canvas-permission-names.test.ts` (every permission name the
installed typings declare is refused to canvas content; the 45 typings declare the same 46),
`tests/unit/account-web-partition-permissions.test.ts`, `tests/unit/main/webview-manager-guards.test.ts`,
`tests/unit/main/canvas-content-egress.test.ts`, `tests/unit/main/previous-snap-buffer.test.ts`
(a simulation of the preload) and, in a real Electron 45, `tests/e2e/snap-windows.spec.ts` D8.1: it
calls the previous Snap's own page `window.screenshots.ok` and `.save` and main must receive the
four bytes it sent. CI run 48443700226 (snap_e2e, head 02abd1b61) passed it in 914 ms; run
48443785828 (the same spec with the shim's one call switched off, a temporary commit that was
reverted next) failed exactly D8.1 with Electron's "Script failed to execute", so the test tells
the two apart and Electron 45 does need the shim there; on CI, the Windows test parts and the Windows build and native tests (`npm ci` with 45, the native
rebuild of node-pty and better-sqlite3 for its ABI 150, the native suite), the snap-e2e leg (the
built app's Snap and the window-motion trace), the remote helper legs, the paste e2e readings and
the Windows installer leg (packaging with 45, install, the update paths). D8.1 runs on the Windows
runner only. For the pre-stable round (#320): the previous Snap's OK and Save under 45 on macOS and
Linux, where it is the only Snap, and a real press there (the picture, not four bytes).

Checks only the VM can do, for the candidate run: the installed app starts on 45; the native
modules (node-pty, better-sqlite3) load in the packaged app; on the Windows desktop the previous
Snap's OK and Save give main a real picture (D8.1 holds the bytes); on macOS and Linux the same
presses (no CI leg reaches them); screen capture and the Snap on the desktop; the auto-updater offers and installs
the 45 build over the 44 one.

### What CI did not run, and what is owed before the cut

CI run 48438020153 (head 93ffcfb40) is green, and it is a Windows run. A dispatch cannot start
`Test (macos-latest)` or `Test (ubuntu-latest)` (the `test` job in ci.yml runs on a push or on a
pull request labelled `ci-run`), so the unit suite, the typecheck and the native rebuild have run
under vitest 5, jsdom 31 and Electron 45 on Windows only (x64 and arm64). The tests that skip on
Windows (20, 52, 48 and 63 in the four parts) have not run under the new versions on any system.
The paste e2e legs prove only that the app rebuilds and launches on macOS and Linux. Owed: the
aggregate pull request's `ci-run`, with `Test (macos-latest)` and `Test (ubuntu-latest)` green,
before the cut.

The proof is also for base 5d9de2947. The aggregate (005d96c1d) has since merged SB, which changes
25 renderer test files, and V5 is still to come; those tests have run only under jsdom 30 and
vitest 4. jsdom 31's read-back turned 8 tests red in this lane, so new ones may follow. A read of
the aggregate's changed tests by text (not run) finds these reading focus or style back and so
worth watching: `switch-account-dialog.test.tsx` (`document.activeElement`, six reads),
`sidebar-reorder.test.tsx` (focus and blur), `sidebar-panel-tabs.test.ts` (focus, `style.width`),
`sessionrow-card.test.ts` (a style custom property, `backgroundColor`, `boxShadow`, a percentage
width), `quick-start-panel.test.tsx` and `configrow-identity-colour.test.ts` (a custom property).
`sidebar-card-contrast.test.ts` reads the stylesheet text itself and no style from jsdom. Owed:
merge DB last, as planned; dispatch the full Windows parts on the merged aggregate and let the
pull request's macOS and Linux `Test` legs run; adapt any read-back test the way ad3b14179 did
(the test only, no source change).

### Review round (an independent review of 93ffcfb40, nine findings, all taken)

- The previous Snap's OK and Save had no CI proof: D8.1 added (02abd1b61, wording 4949339a1), shown
  green and shown red above.
- The mac and Linux legs unrun, and the aggregate's drift since the base: the section above.
- The floors this round took were not pinned: the floors commit, above.
- #649 not mentioned: its entry, above.
- "One commit per bump" while three have a pair: the branch paragraph names them.
- A comment on the shim's earlier-Electron case was inaccurate: corrected (393b6fe83, comment only).
- A literal U+FEFF in `perf-trace-events.test.ts`: now the plain escape, with a check that the input
  starts with the three BOM bytes (371f9ce20); with the reader's BOM handling off the test goes red.
- Node 24.22 against 24.23: 45.6.1 ships 24.23.0 (45.6.0's release notes), and the fragment says so
  throughout. The earlier commit message of 3fc13dfdf already said 24.23.

### beta.33 surface lines

- Changelog (the cut writes it): "Built on Electron 45 (Chromium 156, Node 24). Dependency
  updates include this round's security fixes."
- Known issues, tips, the Feature Guide, the tour, README: nothing (nothing a user sees changes).
