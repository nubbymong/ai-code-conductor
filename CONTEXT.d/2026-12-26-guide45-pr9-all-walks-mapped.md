## 2026-12-26 -- GUIDE45 PR 9: every walk's parts on the feature map, and what a step points at always in the picture

### Counted again on this base

The plan's counts are of 25 Dec. These are of this base (beta.45 with GUIDE45 PR 2, 4, 5, 6 and 8 and
SET45 PR 4 in it). The walks' parts are counted before and after by one rule, the recorder's own lookup
(`mapIdOf`, scripts/guide-walks/lib/map.cjs). One part is one thing one file of the app draws, found by
its test id, id, tour id, label, button name, section id or drawing-tool name; all sessions' cards are one
part, found by their session; it counts once however many walks, steps and views name it. A terminal's
line and a part of the canvas's own web page are not the app's code and are not counted. Counted are all
the parts a walk file names (its setup, acts, expectations, rings and views).

- Parts the 32 walks name that the map does not hold: 207 parts in 78 files before, 3 parts in 1 file
  after.
- Before, on the map's own count of what is not held: 34 menus, 80 settings, 11 pages, 5 shortcuts,
  19 assistant items, 29 usage ids, 14 guide entries, 19 help topics, no tour steps.
- Before, unmapped elements: 1131 in 221 files.

### What landed

- What a step points at (its ring at rest, each ring's own view, an open list, the button the pointer
  goes to) is inside the picture at every size of the window. The view is picked as before and moves
  by the least that brings it in; where the thing is larger than the stage the size goes down, never
  under half. One rule in `guide/view.ts`, the recorder's copy in `lib/boxes.cjs` held equal by a
  test, and the recorder now judges every walk at the large stage and at the smallest one; a view
  with no smallest size of its own (the whole window) is judged at the size it is picked at there.
- Tokenomics: the two cost cards are ringed whole, and the Range buttons say which span is chosen
  (`aria-pressed`). The recorder measures a scrolled step's view after its acts and finds a numbered
  part of a view by its place.
- The Services pictures show a quiet app. For the recorder alone, the app's own CPU and memory are
  sample figures and what the window reads holds no stall, no freeze and nothing under This week
  (`running/services.cjs`); the sessions' and the helper's figures are the recording machine's own.
- With no session to watch, the Watchdog's row in Services reads idle (it read stopped, under a head
  that said all running), and its Restart says No session to watch. One rule in
  `services/servicesModel.ts`; the Services walk's pictures show the row and are taken again with the
  whole recording.
- A walk is recorded in one folder in both themes, with the app's home in it named for the sample person,
  so a path the app shows reads the same in both (`record.cjs`; the stage's launcher takes the home from
  `CCC_STAGE_HOME`). The recorder and the launcher reach the app's main process through the performance
  harness's one client.
- Every part the walks name has a test id and stands on the map, with no word, colour, order or size
  of a screen changed (the window's close button is `window-close-button`). The walks name their parts
  by those ids, and a few steps gained a ring the recorder could not place before.
- On the map, against this base: pages off the map 11 to 0, guide entries 14 to 0, help topics 19 to
  1; the tour field and its ceiling are gone; elements off the map 1131 in 221 files to 1043 in 211.
  The one topic left is the Overview: it is one paragraph about the whole app, so no one part is
  explained by it, and its ceiling stays at 1. Every other topic is linked from the part it explains, in
  words that name that part (the Watchdog from its items in the session menu, the names from the app's
  name in the title bar). Sentinel's menu and the Add account form have ids of their own.
  The list of features without a guide entry is one list of reasons. All seven tools under a session
  are on it; Artifacts has no walk because it opens claude.ai with a person's own sign-in, which no
  sample data has.
- Off the map among the parts the walks name: the three parts of the drawing library inside the sketch
  (the library's own, no test id of ours). A session's card, named by its session, is found on the map.
- The guide's field: search words in the walks, so that ordinary questions open the feature and step
  that answer them (`tests/unit/shared/guide-search.test.ts`); the search rule is unchanged. A test
  holds that Open as a session hands on a question another place asked after the answer.
- Transcripts has one step more, a conversation from another machine: the sample machine of the
  other-machine walks, as sample data (`states/transcripts.cjs`); nothing reaches a machine. Its first
  step names both ways in, the left panel and Transcripts under a session.

**ADR-009 note.** No path of the adversarial table changes: the renderer gains test ids, one
`aria-pressed` and the guide's own view arithmetic. The recorder scripts run on hosted runners; the
Transcripts hook writes only inside the stage's own folders.

### Left for later

- Snap, Sessions come back and Ask a question have no recorded steps.
- The 1043 elements still off the map, and the menus, settings and tips counted by the other ceilings.
- The name in the Ask welcome lines (NAME45 PR 2).

### Lines for the beta.45 entry

- What is new: none of its own.
- App knowledge, tips, README: nothing is made untrue by this change.
