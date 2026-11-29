## 2026-11-29 -- 2.1.3-beta.22: the typed-path image paste route deleted (aicc_planning#459)

ADR-032 kept the 2.1.3-beta.20 path route for one beta behind a test switch
(an unpackaged run with CCC_E2E_PATH_ROUTE=1) so the beta.21 gate could run
both routes in one job, and scheduled its deletion for beta.22. Branch
`chore/b22-delete-path-route`, from origin/beta 34417bb1.

Deleted: the switch (`src/main/paste/path-route.ts`) and each place that read
it (the paste module's `path-route` answer, Snap's path answer,
`pty:submitPrompt`'s image branch and the `clipboard:saveImage` channel); the
bracketed path paste of both CLIs and Codex's Ctrl+U take-back (the run
screens' `image` members and `submitImage`); the typed "sentence path" lines
(Codex's composer line, Claude Code's 'enter' line) and the plain terminal's
typed path in the renderer; the providers' `pathRouteLine`; the preload's
`pty.submitImage` and `clipboard.saveImage` bridges; the tests of all of
these; the snap-e2e gate's path-route group (its timeout drops from 95 to 75
minutes by the job's own press-count rule).

Kept, untouched in behaviour: the old SSH path's tool route (main saves the
picture and answers `fetch`; the renderer types the request naming the file
for the host fetch tool), whose renderer test now enters through
`sendFetchRequestFor`; vision screenshots' ADR-030 target. The clipboard
route's tests are unchanged apart from dropping their path-route cases and
stubs.

New guard: `tests/unit/main/path-route-deleted.test.ts` runs under the
switch's own conditions and goes red with the route put back (shown by
reverting `src/` to origin/beta with these tests in place: 11 cases red across
it, `run-screen-doors-wired`, `screenshot-button-capture-order` and the
session-input ownership list). The WP1 legacy Codex ledger and manifest were
reconciled with the manifest tool (nine deleted test rows dropped,
`imageTransfer.ts` resolved, two new test rows).

Security-sensitive paths touched (IPC handlers, preload): the ADR-009 pass is
deferred for betas and owed on aicc_planning#320.
