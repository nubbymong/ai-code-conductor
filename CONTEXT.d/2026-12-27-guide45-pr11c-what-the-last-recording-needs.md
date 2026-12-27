## 2026-12-27 -- GUIDE45 PR 11: what the last recording of all 32 walks needs

### What landed

- The two passes of PR 11 are one branch, and the findings the first pass left are mended: the test of the
  once-for-each-start visit fails when that rule is taken away, and a new case holds that a walk's setup hands the
  visit to its film. Of the other unheld places in the recorder that one was the most useful; the others run in
  every walk's recording, which shows a fault there.
- `STILL_TO_COME` is gone with what read it: a whole list of pictures, the guide's own check and each walk's button
  take all 32 features, and a test says each has 4 to 12 steps.
- The README's six pictures: `scripts/guide-walks/readme.json` lists them, the recorder measures their views,
  `accept.cjs` cuts them out of the accepted packs (`readme-cut.py`) and names each in `recorded.json`, and README
  shows them where its text speaks of each part.
- Older screenshots that no file, published release or open issue names are removed. The ones that only history
  names (dated fragments, records, tests of earlier betas) stay.
- The four versions on the setup's guide page are the first public release whose tree has the feature: your other
  computers since 2.2 (the Machines page is in no release before this line), Snap and Tokenomics since 1.3 (the
  oldest public release has the Snap button and the Tokenomics page).

### What the review of the pass mended

- The canvas picture's view named the pane's own test id, a word the start measure looks for in the start scripts,
  and the walk files load with the window. It takes other parts of the pane, and a test holds that no file under
  `src` but a late part's own writes its word.
- A guide sentence that names a press says when the press comes: the account window, this computer's files, a
  conversation that is open, two accounts, credits used this month, a decision before Submit, the Mac's key.
- `compare.py` and `readme-cut.py` read and lay a pack through `packfile.py`; the pack's mark is written once.
- A walk whose README picture lacks a part, or is cut at a step the walk has not, ends naming the picture and the
  part. The trial found one: the Transcripts view listed a close button that page does not draw.
- A walk with no steps is refused by name instead of being left out of a run.
- The status line's picture is the start of the line, with the prompt above it. A terminal part of a view is now the
  last row that holds its words, as where the part is shown or pressed.
- README, the user guide and the app's own guide say that Finish setting up shows Codex where a saved config uses it.
- A walk's dark and light pictures could stand a terminal row apart: the app's redraw nudge takes a row and gives it
  back, and a console of Windows leaves the text a row up where the program is told of no resize. The sample CLI now
  asks where its cursor is and draws again when its screen was moved, and reads how many rows its console has and
  draws again when that differs from its last drawing, which covers one that drew while the row was away.
- The account under the terminal is said with its conditions (a second account of the session's assistant; on a Mac a
  local Claude Code session keeps its account), in the walk, the app's own guide and the user guide, and the lines of
  Accounts and Saved configs promise nothing that one account or a Mac cannot do.

### ADR-009 note

Release tooling; the app gains no channel, permission, argument or credential handling. What ships changes only in
the walk files (views, three versions, sentences), a few sentences of the app's own guide, two tips on changing
accounts, one sentence of the browser's start page and the guide's search index,
which has no entry left for a feature without steps.

- `accept.cjs` now starts Python on the packs it has just checked against the run's own artifact and held to their
  walks. It writes each pack it needs and the job into a temporary folder of its own. `CCC_PYTHON`, set by the
  person who runs it, names the program; otherwise `python`, then `python3`.
- A picture's name in `readme.json` and in `recorded.json` is `guide-<words>.png` and no path, so nothing is written
  outside `docs/screenshots` (or the folder of `--out`).
- `recorded.json` may name README pictures. Neither the release's gate, the builds nor the app reads them.
- What an attacker should try: a file name with a path in the list; a view box outside the window or a very large
  pad; a pack whose layer names a picture it does not hold; a list that names one file twice.

### What the accepting commit adds

`accept.cjs` writes all of it: `src/shared/guide/recorded.json` and the six files `docs/screenshots/guide-*.png`.
Until that commit README's six image lines name files that are not in the tree.

### Lines for the beta.45 entry

- What is new: none of its own. The Feature Guide's line covers it.
- app-knowledge: after an update Finish setting up shows Codex where a saved config uses it, and Switch account is
  said with what a Mac does (in this lane).
- Tips: the two on changing accounts say that it takes two accounts, and one has a text for the Mac (in this lane).
- README: the six picture lines and the sentence about Codex, in this lane.

### Left

The last recording of all 32 walks from the reviewed commit, its sheets looked at, and `accept.cjs`.
