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

Review round 1 (the code-quality review's findings) finished what only the
route read: the renderer's fetch request lost its helper-tab branch (a tab
through the session helper is answered by main's remote route, never
`fetch`, so Snap on the path route was its last caller; beta.21's comment had
scheduled it to go with the route), so the old SSH path's request is the one
write it was in 2.1.3-beta.20; `codexDraftIsImagePlaceholder` (the C6
take-back's reading) went with its cases; the image door's two wait aliases
were folded into the clipboard paste's constants, values unchanged; stale
comments naming `CLIPBOARD_SAVE_IMAGE` now name `saveClipboardImage`; the
renderer's `codex-image-paste.test.ts`, left holding only `codexTextTyped`'s
wrapped-composer cases, moved to `tests/unit/shared/codex-text-typed-wrap.test.ts`;
and the ledger rows of every file this branch changed carry a beta.22 entry.
The guard gained a case for the leftovers. Found on the way and not changed
here: Settings, Custom Commands, Snap, "Button colour" has never coloured the
Snap button (the button read the setting and ignored it since v1.3.0); the
dead read was removed, and the setting itself is left for its own fix.

The recheck after round 1 tidied three leftovers, with no change in
behaviour: the Snap capture-order test's store mock, dead since that read
went, is gone; the renderer's `image-transfer-helper.test.ts`, which no longer
tests a helper tab, is renamed `image-transfer-fetch-request.test.ts` for
what it holds (its history kept, its citations and ledger row moved); and the
one-line `sendFetchRequest` wrapper is folded into `sendFetchRequestFor`,
which now carries the history in one doc.

Security-sensitive paths touched (IPC handlers, preload): the ADR-009 pass is
deferred for betas and owed on aicc_planning#320.
