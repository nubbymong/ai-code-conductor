## 2026-12-26 -- GUIDE45 PR 9: every walk's parts on the feature map, and what a step points at always in the picture

### Counted again on this base, before any change

The plan's counts are of 25 Dec. On this base (beta.45 with GUIDE45 PR 2, 4, 5, 6 and 8 and SET45 PR 4
in it), by the recorder's own rule (the parts a walk's acts, expectations, rings and views name,
looked up on the map by file and test id):

- Parts the 32 walks name that the map does not hold: 221 distinct parts in 80 files.
- On the map's own count of what is not held: 34 menus, 80 settings, 11 pages, 5 shortcuts,
  19 assistant items, 29 usage ids, 14 guide entries, 19 help topics, no tour steps.
- Unmapped elements: 1131 in 221 files.

### What landed

- What a step points at (its ring at rest, each ring's own view, an open list, the button the pointer
  goes to) is inside the picture at every size of the window. The view is picked as before and moves
  by the least that brings it in; where the thing is larger than the stage the size goes down, never
  under half. One rule in `guide/view.ts`, the recorder's copy in `lib/boxes.cjs` held equal by a
  test, and the recorder now judges every walk at the large stage and at the smallest one; a view
  with no smallest size of its own (the whole window) is judged at the size it is picked at there.
- Tokenomics: the two cost cards are ringed whole, and the Range buttons say which span is chosen
  (`aria-pressed`). Services: the figures of the app's own processes in these pictures are sample
  figures given to the recorder alone, and the walk's note says so. The recorder measures a scrolled
  step's view after its acts and finds a numbered part of a view by its place.
- Every part the walks name has a test id and stands on the map, with no word, colour, order or size
  of a screen changed (the window's close button is `window-close-button`). The walks name their parts
  by those ids, and a few steps gained a ring the recorder could not place before.
- On the map, against this base: pages off the map 11 to 0, guide entries 14 to 0, help topics 19 to
  0; the tour field and its ceiling are gone; elements off the map 1131 in 221 files to 1044 in 211.
  The list of features without a guide entry is one list of reasons. All seven tools under a session
  are on it; Artifacts has no walk because it opens claude.ai with a person's own sign-in, which no
  sample data has.
- Off the map among the parts the walks name: a session's card named by its session (by design) and
  the three parts of the drawing library inside the sketch (the library's own, no test id of ours).
- The guide's field: search words in the walks, so that ordinary questions open the feature and step
  that answer them (`tests/unit/shared/guide-search.test.ts`); the search rule is unchanged. A test
  holds that Open as a session hands on a question another place asked after the answer.
- Transcripts has one step more, a conversation from another machine: the sample machine of the
  other-machine walks, as sample data (`states/transcripts.cjs`); nothing reaches a machine.

**ADR-009 note.** No path of the adversarial table changes: the renderer gains test ids, one
`aria-pressed` and the guide's own view arithmetic. The recorder scripts run on hosted runners; the
Transcripts hook writes only inside the stage's own folders.

### Left for later

- Snap, Sessions come back and Ask a question have no recorded steps.
- The 1044 elements still off the map, and the menus, settings and tips counted by the other ceilings.
- The name in the Ask welcome lines (NAME45 PR 2).

### Lines for the beta.45 entry

- What is new: none of its own.
- App knowledge, tips, README: nothing is made untrue by this change.
