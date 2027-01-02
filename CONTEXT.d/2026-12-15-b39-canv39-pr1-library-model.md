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
  `reviewDebtOfSnapshot`, the review debt of an already-read snapshot, which is
  now the ONE definition of the four debt counts: `getReviewCountsForCanvas` (the
  review store) takes draftNotes, openNotes, addressedNotes and liveRounds from it
  (review round, below).
- `src/main/canvas/library-model.ts` (new) and the types in `src/shared/canvas.ts`:
  `deriveLibraryModel` (records, a review reader, the asking session, a liveness
  oracle, a clock and a time zone in; scope, In progress, the approved plan,
  Signed off by date group, No project and the counts the checks assert out), and
  `deriveRowState`, the one derivation of a row's state, into six members:
  needs-you, with-agent, nothing-owed, paused, signed-off, not-listed.
  `rowWordOf` (a row) and `partWordOf` (a part of a joined row), side by side, are
  the only places a state becomes a word. Each switch ends in `assertNever`, over
  the model's own union AND over the four upstream unions the derivation folds
  (the artefact phase, a note's state, a decision's state, a version's verdict):
  adding a member to any of them fails `npm run typecheck` at library-model.ts
  (shown for each, review round below). The model reads no file and no clock, and reads a finished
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
`needs-you-disagrees-with-queue` (a circular case, replaced by the real-store
comparison in the transitions suite: see the review round), and the deleted switch
cases that fail the typecheck; transitions `T1-draft-read-as-ready`, `T2-promoted-draft-stays-draft`,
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

- The anonymised fixture carries no decision inbox: `readStoreCopy` records only
  whether `decision-inbox.json` exists, so the plan's "decision-inbox lines are
  rebuilt from the remapped ids" is not done and the delivered fold (the five-way
  merge M8) is exercised by the hand-made cases and the transitions suite, not by
  real or fixture data.
- `owedFor` is not an input of the model. The model counts a draft round as the
  composer's alone (inventory 20: it changes nothing on the row), so it has no use
  for `owedFor`'s needs-you/with-agent split, which it derives itself through the
  phase and the note fold.
- Commit order: the model test and the state table were committed red together
  (the module absent) rather than the state table against a `deriveRowState` that
  throws; the rules move was committed between the red tests and the model. There
  is no stub that throws anywhere in history.
- `deriveRowState`, `rowWordOf` and the union landed in the same commit as the
  model (one module, one commit), not in a separate step.
- The transitions test has no red commit (it pins today's store); its red is the
  mutant list above.

### Defaults taken (the owner's open questions; each can be answered later)

- Q9, show-and-tell work the user has seen but that owes no review: listed as
  nothing owed, with the word Shown (not empty, not off the page).
- Q2, a joined history canvas that is unfinished, not owned and resumable by this
  session: opens read-only, because this session could take it over with Resume
  anyway. It is the joined part's flag, not the head of a Paused row's (that row is
  acted on by Resume and Close).
- Q6, Resume between two configs of one project: today's rule, which refuses it
  (`sameWorkspace`); such a canvas is listed with no action. No project in the
  data has two configs, so it has never happened.
- The time zone of the data story's groups is UTC (its months are UTC); the page
  passes the asking time zone.
- A nothing-owed canvas whose anchor is anything but an approval (a dismissed one,
  which a forced Mark complete stamps and a Reopen leaves; a superseded one) reads
  **Closed**, quietly. This is new in the review round and is the builder's call,
  not the plan's: the plan's union had only Approved, Shown and Archived, and
  worded a canvas the user never approved as Approved. The store holds none today
  (no dismissed version, inventory 19), so no number moves. Open for the designer
  and the orchestrator: keep the word Closed or choose another.
- A joined part is worded Approved, Rejected or Open from its STATE: a signed-off
  canvas is Approved (Rejected when it was signed off on a rejection) and is never
  Open; an unfinished one reads what its anchor says. A forced sign-off over an
  unreviewed version therefore reads Approved as a part, because the three words
  the plan allows a part have no fourth; same open question.

### Review round on PR 1 (an independent Opus review found 3 major, 5 minor, 5 nit)

Every finding was fixed or answered, each with a test that is red without it (red
commit `7388e1806`, then the fixes). What each came to:

1. MAJOR, the exhaustiveness claim overreached. Only the model's own unions were
   exhaustive; `ArtifactPhase` was filtered by an if, nothing switched over
   `AnnotationState`, `DecisionState` never reached the model. Fixed: `ballOf`
   switches over the phase's kind; `noteBucketOf` folds the seven note states into
   open, answered and closed (the live round's counts are taken through it, and a
   test holds them equal to the phase's); `deliveredOf` folds the five decision
   states (a test holds it equal to the decision inbox's own `isDelivered` for
   each); the verdict unions are switched. `undeliveredReviewsOf` became
   `decisionsOf` (review id to decision state) so the state reaches the fold; the
   model has no production caller yet, so nothing else changed. The header says
   exactly how far the guarantee reaches. Deletion mutants, each `tsc` red at
   library-model.ts: the `settled` case of the phase switch, the `stale` case of
   `noteBucketOf`, the `pulled` case of `deliveredOf`, the `withdrawn` case of the
   verdict switch, the `paused` case of `partOutcomeOf`. Added-upstream mutants,
   each `tsc` red at library-model.ts: a new `AnnotationState`, a new
   `DecisionState`, a new `ArtifactPhase` kind, a new verdict state.
2. MAJOR, the queue-parity test was circular. The queue (the Canvas button) counts
   the store's `awaitingReview` slot; the test set that slot by hand on the cases
   where it expected needs-you. Fixed: that case is gone from the row-state suite
   (which now compares the row with the pane's `artifactPhaseOf` and says so), and
   the real comparison is made in the transitions suite: `stateAs` asserts, on
   every read of a canvas the session owns, that the row says needs-you exactly
   when the record carries the slot the REAL store set or cleared, across every
   edge of the file. It is red when a verdict stops clearing the slot or a ready
   render stops setting it (26 and 15 tests), and the model reading the slot
   instead of the open versions is red on the pinned divergence. THE FINDING: the
   premise "both from artifactPhaseOf" is wrong, and the two DO part, in two
   shapes. (a) In the owner's store, one canvas, a test pack of 12 builds, reads
   needs-you at its newest build while the Canvas button counts nothing for it. The
   cause is read from its two files (all 14 unfinished canvases, the 9 visible and
   the 5 draft only, were asked as their owner; the other 13 agree), and it is a
   TRUE STATE OF THE STORE, not a model bug:
   it is a record from before the slot existed. The slot (`awaitingReview`) arrived
   with `6d9cae874` on 23 Aug; every one of this canvas's 12 versions was rendered on
   20 Aug (`versions[].createdAt`), so no render ever set it and its `canvas.json`
   has no `awaitingReview` key (and no `completed`). Its 12 versions carry no
   `verdict` in the raw file (none is a draft, a show-and-tell or archived; all 12
   are `mode: uat`, one run). The store's loader stamps v1 to v11 `superseded` (the
   heal in the real-store findings) and leaves v12 with no verdict, so `openVersionOf`
   returns v12: the row says Needs you, and so do the pane's phase
   (`artifactPhaseOf`), the completion guard and the resume gate, which all read
   `openVersionIdsOf`. The queue reads only the slot, which is absent. Its one round
   (`reviews.json`: 1 review, `status: resolved`, no `settled` stamp, submitted on 20
   Aug) is on v4, an older build, with 1 note in state `dismissed` (`closedBy` user,
   `closedFrom` addressed): it is not a live round and says nothing about v12. An
   earlier reading of this item guessed "a round answered before a submit carried its
   verdict"; the fields contradict it (the round is on v4, not v12, and a submit
   clears a slot that was never set). The canvas has a `cwd` and no `configId`, and
   is in a different project from the one the checks ask in (the 120-canvas one), so
   that project's Library does not list it. Where it shows (PRs 5 and 6, the Library page's In progress):
   Needs you to its own session; a Paused row (was needs-you, Resume and, from PR 4,
   Close) to a new session in its own project; nothing to a session in any other
   project; and the Canvas button counts 0 on every screen.
   (b) By the code, a mockup left open under a plan the user then approved parts
   the same way (the slot follows the newest ready render and a verdict on it
   clears it): this is the only disagreement the code CAN produce today, and it is
   pinned by name in `canvas-state-transitions.test.ts` ("PINNED DIVERGENCE"),
   together with the completion guard, which agrees with the row (it refuses Mark
   complete). The queue's own derivation is out of this lane, so neither side was
   changed. The orchestrator decides, on shape (b): should the queue read the open
   versions, or the row the slot? The legacy record in (a) goes either way: the
   queue reading open versions counts it, and the row reading the slot would hide a
   version the completion guard still treats as owed. Until then the front page can
   say Needs you on a canvas the Canvas button does not count.
3. MAJOR, rule comments. R4, R5, R9, R10, R11, R13, R14, R15 (and R6, R19, R20)
   now each sit where the rule is applied, say "Rests on:" with the stored field,
   and give the fact of the owner's store; `library-model.test.ts` holds all of R1
   to R20 to it (red for 11 of them before; mutant: a rule's name removed from its
   comment).
4. MINOR, a dismissed or superseded anchor read Approved, and a joined part had a
   second word source. Fixed as in "Defaults taken" above; mutants
   `anchor-always-approved`, `part-outcome-from-verdict-only` and
   `closed-worded-approved` are red.
5. MINOR, the fragment missed items: this section and "Defaults taken" are them;
   the deviations below name the decision inbox and `owedFor`; the PR 3 line is
   corrected.
6. MINOR, `CCC_CANVAS_REAL_OUT` made the real-store test a writer. Removed; the
   numbers line goes to stdout (a run under an agent hides `console`); the fixture
   test fails if the file names a write (mutant: a `writeFileSync` added is red).
7. MINOR, the review debt was counted twice. `getReviewCountsForCanvas` now takes
   its four counts from `reviewDebtOfSnapshot`. The five review-store suites that
   cover it are marked HOST QUARANTINE (they change folder rights) and cannot run
   on the author's PC; they run in CI. The transitions test asserts the absolute
   numbers on data the real stores made (1, 0, 1, 1; zero after a forced Mark
   complete), red under mutants of the one function (`liveRounds: 0`, answered
   notes not counted). `liveRounds` is still the number of submitted rounds,
   counted by a loop, so a record with two rounds of one id counts as before.
8. NIT, `viewOnly` was set on Paused heads. Now only the joined history behind the
   head is read-only (R15, Q2); `facts.viewOnly` is unchanged. Mutant
   `paused-head-read-only` is red. PR 4's widening of `canvas:getReadonly` is for
   the joined history only, as this flag now says.
9. NIT, the joined facts followed the query. They count every listed subject now.
   Mutant `joined-facts-follow-the-query` is red.
10. NIT, an owned Needs you canvas that is not its subject's head sits inside a
    Signed off row (R10 as written). Not changed: PINNED by a test that says so.
    Open for the designer and the owner: should an owned Needs you or With agent
    canvas always lead its subject, as its own row in In progress? (The owner's
    store has none: its one joined unfinished canvas is a paused one.)
11. NIT, format controls in the build label, the config name and the stored
    session label are stripped, as the title and the path are. Mutants
    `build-label-uncleaned` and `config-name-uncleaned` are red.
12. NIT, the fixture was committed before a separate reader read it. The reviewer
    then compared it with the read-only copy: 0 owner ids, 0 config, session or
    account labels, no owner word in any free text beyond the fixed tokens (work,
    config, account, amp) and single letters, 0 path segments except the enum
    value `uat`; the only full-text matches were the note texts `approved` and
    `rejected`, which are also enum values. Nothing leaked. The fixture test has run
    on the two Windows legs only (the dispatch asked for `windows_tests`); the Linux
    and macOS legs run it in the aggregate's full run, and no project path in the
    data has a case or separator variant, so `sameProjectDir` answers the same on
    every platform.
13. NIT, the `isResumeCandidate` doc block sat above `isSettled`'s. Moved onto
    `isResumeCandidate`; comment only. (The wall-clock bound in the 2,000-canvas
    case is now a count of review reads plus a 20 s ceiling, so a slow runner does
    not flake it.)

The local real-store check was re-run after the fixes: 8 tests green, and the
numbers line is byte for byte the one above.

### ADR-009 note

PR 1 touches no IPC channel, no preload, no Conductor MCP tool, no PTY argument,
no credential code, no updater path and no `webPreferences`. It moves seven pure
predicates (`sameFsPath`, `isLiveOrUnknown`, `isSettled`, `isResumeCandidate`,
`sameProjectDir`, `sameProjectDirExactCase`, `sameWorkspace`) that sit behind the
destructive cross-session guards (Resume, Dismiss, completion) into
`canvas-rules.ts` with no behaviour change, and the
review round made `getReviewCountsForCanvas` (the completion guard's input) take
its four debt counts from `reviewDebtOfSnapshot` (same numbers; the round should
read that one call and the transitions test's absolute debt numbers), shown by the
existing resume, readonly-boundary, completion and settled-machine suites passing
untouched and by the new transitions test pinning the refused edges. It adds one
script that reads a private copy of the owner's store and writes a committed
fixture; its protection is the two checks above and the tests that prove each
refusal, and the round that reads those two checks and the test proving refusal is
the pre-stable ADR-009 pass (not run in a beta). The post-commit read of the
fixture for any real word was done by the first reviewer, not by its author:
review round item 12 records it (0 owner ids, labels or path segments).

### What PR 1 leaves for the later PRs

- PR 2, questions as data: T19, T20, X8 and X10 (the answers, the held Approve).
- PR 3: a snapshot of a canvas that is not on screen never answers with an empty
  page, and the two August fixes (a tall page scrolls in Sketch; Sketch pressed
  again gives the pointer back) pinned by a test each.
- PR 4: `closedFrom` and `closedBy` in the store loader, the one read channel the
  page uses to ask this module for its model, and Close from Paused (T17, T18, X9).
- PRs 5 and 6: the screens, reading only this module's output; the changelog
  entries and the surface sweep belong there.
- The 2 no-project canvases' states are printed, not asserted; the orchestrator
  decides when `noProjectStates` is filled in.
