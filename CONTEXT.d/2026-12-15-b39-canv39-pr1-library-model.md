## 2026-12-15 -- CANV39 PR 1: the Library model and the state model as code facts (beta.39)

The Agent Canvas uplift starts with the part nobody sees: one pure module in main
that derives everything the new Library page will draw, and one place where a
canvas row's state is decided. No screen changes in this PR, so no changelog
entry and no surface to sweep. Branch `feat/b39-canvas-library-model`, base
`acf9d79f9`. The point of the order: the page (PRs 5 and 6) reads only this
module's output, so a state or a count can be wrong in one place and be fixed in
one place, instead of in the 45 places the stores spell it today.

### What changed

- `src/main/canvas/canvas-rules.ts` (new): the pure store predicates moved out of
  `canvas-store.ts` and `canvas-session-link.ts` with no behaviour change:
  `sameFsPath`, `isLiveOrUnknown`, `isSettled`, `isResumeCandidate`,
  `sameProjectDir`, `sameProjectDirExactCase`, `sameWorkspace`, the format-control
  clean, and `CanvasReviewDebt`. Both files import them back; `canvas-store.ts`
  still re-exports `isSettled`, `sameProjectDir`, `sameProjectDirExactCase` and the
  two types, so every existing importer and test is untouched. One addition:
  `reviewDebtOfSnapshot`, the review debt of an already-read snapshot, with a
  parity test against `getReviewCountsForCanvas`.
- `src/main/canvas/library-model.ts` (new) and the types in `src/shared/canvas.ts`:
  `deriveLibraryModel` (records, a review reader, the asking session, a liveness
  oracle, a clock and a time zone in; scope, In progress, the approved plan,
  Signed off by date group, No project and the counts the checks assert out), and
  `deriveRowState`, the one derivation of a row's state, into six members:
  needs-you, with-agent, nothing-owed, paused, signed-off, not-listed.
  `rowWordOf` is the one place a state becomes a word. Both end in `assertNever`,
  so a seventh state fails the typecheck (shown: deleting a case turns `npm run
  typecheck` red). The model reads no file and no clock, and reads a finished
  canvas's rounds only for a query within a budget (R20). It runs in main: the
  privacy rule (in-flight work is private to the live session that holds it)
  needs main's session registry, and a filter the renderer applies is a filter
  that shipped the data first.
- `CanvasCompletion` gained two optional fields, `closedFrom` and `closedBy`, as
  types only. The store loader still keeps `{ at, by }` and nothing else, so no
  stored record changes; PR 4 teaches the loader and the Close action.
- `scripts/canvas-store-tools.mjs` (new): the as-of view and the anonymiser, below.

### The facts it is built on (numbers only; the owner's store, as of 2026-12-15T12:46:06Z)

135 canvases, none unreadable; 130 visible, 5 draft only; 83 mockups, 32 plans, 15
test packs (by each canvas's newest shown version); 121 completed, 8 of them on a
rejection; 9 visible and unfinished (1 needs the user, 6 with the agent, 2
approved and not signed off). 4 projects of 120, 10, 2 and 1 canvases, and 2
canvases with no project; 3 configs of 117, 10 and 1, and 7 canvases with no
config stamp; no project holds two configs and no config two projects. 19 owning
sessions; 1 canvas whose owner differs from its creator. 10 exact repeated titles
holding 21 canvases. 50 plan versions, 17 with open questions.

Seen from the session at work (VIEW A: it owns the newest canvas and is the only
one running): 115 of the project's 120 canvases are listed (5 draft only), 13
are another project's, 2 have no project. In progress: 4 rows (1 owned, reading
With agent at v2; 3 Paused). Signed off: 111 canvases in 103 rows (7 subjects
that returned hold 15 canvases), 72 mockups, 27 plans, 12 packs, 10 this
session's, plus the 1 approved plan taken out of its group. Groups, in canvases:
Today 2, Last 7 days 23, Earlier in December 17, November 18, October 14,
September 27, August 9 (rows 2, 18, 16, 18, 13, 26, 9). 5 Signed off rows read
Rejected. 4 canvases can be resumed (Resume on 3 rows); 100 are view only, 98 of
them in this config. Seen from a NEW session in the same project and config with
nothing running (VIEW B): 4 Paused rows, none owned, 5 canvases can be resumed
(Resume on 4 rows), none are this session's, 110 are view only.

Row states over the project's 120 canvases: VIEW A 110 signed-off, 1 with-agent,
4 paused (3 Paused rows and 1 canvas joined under a returning subject), 5
not-listed (draft only); VIEW B 110 signed-off, 5 paused, 5 not-listed; in both,
13 not-listed as another project's. The 2 canvases with no project read
signed-off in both views; that is stated by the local check and not asserted
(`noProjectStates` stays null in `library-model-expected.ts` until someone has
looked at it).

### The real-store check, and what it found

`tests/unit/canvas/library-model.real-store.test.ts` runs the model on a read-only
copy of that store (skipped everywhere but where `CCC_CANVAS_REAL_STORE` names
one; fails, never skips, for a folder inside the repo or beside a CONFIG folder;
reads with readdir and readFile only). The copy was taken after the as-of moment,
so the as-of view cuts it back first: 1 version, 1 completion and 1 settled
round, and that round's 1 note, were later than the moment and are put back; no
canvas, verdict, submission or note was. Every number above matched on the first
run, none was edited to make it match. The numbers line it printed:

```
CANVAS-REAL-STORE-NUMBERS {"asOf":"2026-12-15T12:46:06Z","cuts":{"canvases":0,"versions":1,"verdicts":0,"priorVerdicts":0,"completions":1,"awaiting":0,"reviews":0,"submissions":0,"settlements":1,"notes":0,"noteReverts":1},"store":{"canvases":135,"unreadable":0,"visible":130,"draftOnly":5,"kinds":{"mockups":83,"plans":32,"packs":15},"completed":121,"completedOnRejection":8,"unfinishedVisible":9,"unfinishedNeedsYou":1,"unfinishedWithAgent":6,"unfinishedApprovedNotSignedOff":2,"projects":[120,10,2,1],"noProject":2,"configs":[117,10,1],"noConfigStamp":7,"projectsWithManyConfigs":0,"configsInManyProjects":0,"owners":19,"ownerDiffersFromCreator":1,"repeatedExactTitles":10,"repeatedExactTitleCanvases":21,"planVersions":50,"planVersionsWithOpenQuestions":17},"viewA":{"project":120,"visibleInProject":115,"otherProject":13,"noProject":2,"inProgress":{"rows":4,"owned":1,"paused":3},"ownedRow":{"state":"with-agent","version":"v2"},"signedOff":{"canvases":111,"rows":103,"joinedSubjects":7,"joinedCanvases":15,"kinds":{"mockups":72,"plans":27,"packs":12},"thisSession":10,"rowsShowingRejected":5},"approvedPlan":1,"groupCanvases":[["Today",2],["Last 7 days",23],["Earlier in December",17],["November",18],["October",14],["September",27],["August",9]],"groupRows":[["Today",2],["Last 7 days",18],["Earlier in December",16],["November",18],["October",13],["September",26],["August",9]],"canResume":{"canvases":4,"rows":3},"viewOnly":100,"viewOnlySameConfig":98,"configsInProject":1,"rowStates":{"signed-off":110,"with-agent":1,"not-listed":5,"paused":4},"notListedOtherProject":13},"viewB":{"inProgress":{"rows":4,"owned":0,"paused":4},"canResume":{"canvases":5,"rows":4},"thisSession":0,"viewOnly":110,"signedOff":{"canvases":111,"rows":103},"rowStates":{"signed-off":110,"paused":5,"not-listed":5},"notListedOtherProject":13},"noProjectStates":{"viewA":{"signed-off":2},"viewB":{"signed-off":2}}}
```

Findings, none of which moves a number:

- The raw files and the store's own loader differ in one way. Read through the
  loader (`canvas-store.ts` `sanitizeRecord`), 11 versions that a later version
  replaced and that the file leaves without a verdict come back stamped
  `superseded` by the system. The model reads the same numbers off the raw records
  and off what the stores read back (both are asserted); the fixture test states
  the count (11) instead of tuning it.
- In VIEW A and VIEW B only the asking session runs, so the privacy rule (a live
  session's unfinished work is not another session's to see) never fires on them.
  A third view runs each other session that owns unfinished work in turn and
  asserts its work leaves the page and the withheld count is right; it goes red
  under the mutant that drops the rule.
- The model's subject key folds Unicode (NFKC, any script) where the data story's
  counter folded ASCII only. On this store the two agree on every count above, so
  no title is read differently; a store with accented titles could differ and the
  real-store check would say so.
- No canvas in this store is resumable AND owes review debt, so a model that
  ignored the debt (mutant `resume-without-review-debt`) is red on the hand-made
  cases and stays green on the real store and the fixture. The hand-made cases are
  the proof for that rule.

### The as-of view and the anonymiser (`scripts/canvas-store-tools.mjs`)

A copy of the store is taken later than the moment the data story was counted, so
`asOfView` cuts it back: a canvas, version, verdict, prior verdict, completion or
round created later is dropped; a round submitted later goes back to a draft; a
round settled later goes back to submitted with its notes as they were; a note
addressed later goes back to open. What a copy cannot undo is named, not
guessed: a canvas that changed owner by a Resume after the moment shows its later
owner; a canvas deleted, a note deleted, a completion cleared by a Reopen, an
archive flag set later are as the copy has them.

`anonymiseStore` keeps every count, stamp (verbatim), verdict, round and note
state, and the structure of every word: free text is rewritten word by word
through one map to made-up words of the same length and case (each carries a
rare letter, q, x, z or j, and none equals any word of the source), so two titles
that were one subject stay one subject and two that were not stay two; the
structural tokens (`v2`, `round 3`, the five HTML entities, punctuation, em
dashes) stay. Project folders become `C:\work\<made-up word>`, config names
`Config A`, `Config B`, account labels `Account A`, ids are minted in the shapes
the store reads, and the signature, conversation id, profile id and anything off
the allowlist are dropped and counted. Two checks run on the output before a byte
is written, and either failing exits 2 with no file: NEGATIVE (nothing of the
source survives: a title word of four letters or more, a path segment, a config
name, a session label, an account label, a pack name, a build label, an id, a note
or verdict text) and POSITIVE (every word in every free-text field is minted or
structural, every id is in the store's shape, no field is off the allowlist). A
refusal names the kind of leak and a count, never the value. The tool refuses a
source inside the repo or beside a CONFIG folder, and writes one file, directly
inside `tests/fixtures/canvas-library/`.

The committed `store.anon.json` is its output for the moment above: 135 canvases,
249 versions, 121 completed, 133 rounds, 159 notes, 1742 made-up words (listed in
the file's `words`, for the reader). A separate mechanical scan (a different
implementation, over every string of every source file) found 0 source words in
the fixture's free text, 0 whole source strings, 0 source ids, no `@`, no URL, no
user folder; the only non-ASCII characters are 4 en dashes and 7 em dashes.
Timestamps are kept verbatim: they are numbers, and the groups depend on them.
What structure-preserving costs, stated: word lengths and repeats survive, so a
reader can guess a one- or two-letter function word; no content word can be
recovered.

### Tests, red first, and the mutants

Each new test file was committed red and then green, except where it pins what
exists:

- `library-model.test.ts` (R1 to R20) and `canvas-row-state.test.ts` (the 45-row
  table, the six states, the words): red because the module did not exist, green
  with it.
- `canvas-state-transitions.test.ts` (T1 to T16, X1 to X7 through the real stores
  in a temp folder; a refused edge asserts the refusal AND that the files, the
  in-memory record and the derived state are unchanged): pins today's store, so it
  is green from its first commit; each edge was shown red once against a mutant of
  the store line it pins.
- `canvas-store-tools.test.ts`: red because the script did not exist; green with it.
- `library-model.fixture.test.ts`: red because the fixture did not exist; green
  with it. `library-model.real-store.test.ts` is local only, green on its first
  run.

Mutants shown red (name: the edit): model (library-model.test.ts)
`subject-key-no-version-drop`, `head-by-createdAt`, `draft-only-visible`,
`privacy-dropped`, `no-project-in-project`, `kind-from-first-version`,
`this-session-rows`, `today-by-calendar-day`, `resume-without-review-debt`; state
(canvas-row-state.test.ts) `show-only-not-listed`, `with-agent-from-live-round-only`,
`needs-you-disagrees-with-queue`, and the deleted switch case that fails the
typecheck; transitions `T1-draft-read-as-ready`, `T2-promoted-draft-stays-draft`,
`T3-show-read-as-review`, `T4-no-supersede`, `T5-verdict-not-written`,
`T5b-submit-leaves-draft`, `T6-no-auto-sign-off`, `T7-chat-approval-signs-off`,
`T8a-render-after-decision-is-draft`, `T8b-reopen-keeps-verdict`, `T9-force-is-dead`,
`T10a-user-completion-refused-after-chat-approval`, `T10b-agent-completion-stamped-user`,
`T11-render-after-approval-is-draft`, `T12-T13-liveness-ignored`,
`T12-ended-session-not-resumable`, `T14-resume-does-not-move-owner`,
`T15-reopen-keeps-completed`, `T16-dismiss-keeps-record`,
`X1-comes-back-by-title-onto-signed-off`, `X1-bound-signed-off-canvas-is-rendered-onto`,
`X2-settled-note-moves`, `X3-agent-completes-over-debt`,
`X3-agent-completes-on-its-own-chat-approval`, `X4-agent-can-approve-a-note`,
`X5-owner-live-ignored`, `X5-owner-moved-ignored`, `X5-signed-off-ignored`,
`X5-workspace-ignored`, `X6-reopen-by-non-owner`, `X7-private-canvas-listed`,
`X7-draft-only-visible`, `parity-debt-live-rounds-not-counted`; store tools
(canvas-store-tools.test.ts) `asof-keeps-later-verdict`, `-completion`, `-version`,
`-settlement`, `-submission`, `-round`, `anonymiser-passes-one-title-word`,
`-one-note`, `-session-id`, `-config-name`, `-path-segment`,
`anonymiser-case-variants-merged`, `positive-check-skipped`,
`negative-check-skipped`, `refusal-still-writes`, `out-anywhere`,
`source-inside-repo-allowed`, `source-beside-config-allowed`; the real-store and
fixture tests are red under `privacy-dropped`, `today-by-calendar-day`,
`kind-from-first-version`, `draft-only-visible`; the fixture test also under
`this-session-rows`. Honest gaps: `X2` has no mutant on the render path that wakes
a settled round (that path throws a refusal before it could wake it; the
note-moves edge is the red one); the as-of cut of a canvas created later is
shadowed by the cut of its versions (the version-cut mutant reads red on it).

### Deviations from the plan, said plainly

- Commit order: the model test and the state table were committed red together
  (the module absent) rather than the state table against a `deriveRowState` that
  throws; the rules move was committed between the red tests and the model. There
  is no stub that throws anywhere in history.
- `deriveRowState`, `rowWordOf` and the union landed in the same commit as the
  model (one module, one commit), not in a separate step.
- The transitions test has no red commit (it pins today's store); its red is the
  mutant list above.

### ADR-009 note

PR 1 touches no IPC channel, no preload, no Conductor MCP tool, no PTY argument,
no credential code, no updater path and no `webPreferences`. It moves pure
predicates (`sameWorkspace`, `sameProjectDir`, `sameProjectDirExactCase`,
`isSettled`) that sit behind the destructive cross-session guards (Resume,
Dismiss, completion) into `canvas-rules.ts` with no behaviour change, shown by the
existing resume, readonly-boundary, completion and settled-machine suites passing
untouched and by the new transitions test pinning the refused edges. It adds one
script that reads a private copy of the owner's store and writes a committed
fixture; its protection is the two checks above and the tests that prove each
refusal, and the round that reads those two checks and the test proving refusal is
the pre-stable ADR-009 pass (not run in a beta). A separate reader still owes the
fixture a pass for any real word.

### What PR 1 leaves for the later PRs

- PR 2, questions as data: T19, T20, X8 and X10 (the answers, the held Approve).
- PR 3: the snapshot (a canvas page read without reading its files each time).
- PR 4: `closedFrom` and `closedBy` in the store loader, the one read channel the
  page uses to ask this module for its model, and Close from Paused (T17, T18, X9).
- PRs 5 and 6: the screens, reading only this module's output; the changelog
  entries and the surface sweep belong there.
- The 2 no-project canvases' states are printed, not asserted; the orchestrator
  decides when `noProjectStates` is filled in.
