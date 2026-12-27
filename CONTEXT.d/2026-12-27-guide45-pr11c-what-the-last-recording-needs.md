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
- Your other computers says since 2.2 (the Machines page is in no release before this line) and Snap since 1.1
  (the changelog's first screenshots).

### ADR-009 note

Release tooling; the app gains no channel, permission, argument or credential handling. What ships changes only in
the walk files (more views, two versions) and in the guide's search index, which has no entry left for a feature
without steps.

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
- app-knowledge: none. Nothing it says is made untrue.
- Tips: none.
- README: the six picture lines, in this lane.

### Left

The last recording of all 32 walks from the reviewed commit, its sheets looked at, and `accept.cjs`.
