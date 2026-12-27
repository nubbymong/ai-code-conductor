## 2026-12-27 -- GUIDE45 PR 11, step 11.1 and the Snap walk: the last three features show their steps

### What landed

- Ask a question, Sessions come back after an update, and Snap each have 5 recorded steps. All 32
  features of the guide now have steps; `STILL_TO_COME` is empty (the constant and what reads it stay
  for the second pass).
- Ask: the sample Claude Code answers the walk's own question with the sentences of the Session marks
  walk, in the form the app reads a text-only run in. The answer comes 35 seconds after it is asked, so
  the pictures of the question under way are taken first.
- Sessions come back: the sample data folder is that of the version before (2.1.2); the app is closed
  with Keep running and started again on the same data. A new hook kind, `closed/<name>.cjs`, runs
  between the two. The computer's name the second page fills in is the sample's, not the recording
  machine's.
- Snap: the app runs at the screen's own scale on a 1920 by 1080 runner screen, nothing is emulated,
  and each picture is asked for at the pictures' scale. No picture is asked for while Snap takes its
  own: the first recording showed Snap's page at twice the size for that reason.
- The sample session's figures are one for each step, so two recordings of a step show the same.
- The two Snap pictures of its own page (steps 2 and 3) hold the screen as Snap took it, at the
  screen's own scale, so their text is softer than the other pictures'. That is what Snap shows on
  such a screen.

### ADR-009 note: what the recorder's new acts can do, and where they run

All of it is the recorder of the guide's pictures (`scripts/guide-walks/`): nothing ships in the app,
and `record.cjs` refuses to run anywhere but a GitHub-hosted Windows runner.

- `closed/<name>.cjs` runs in the recorder between a restart's close and new start, and writes the
  sample data folder the run made.
- `running/coming-back.cjs` replaces one reading of the app under recording (the computer's name) in
  its main process, through the harness the recorder already uses.
- `before/snap.cjs` sets the runner's screen size; it refuses off a GitHub-hosted runner.
- An act with `"on": "snap"` gives the walk's pointer and keys to Snap's page of the app under
  recording, over the same debugging port as before; that page is photographed and its text is read
  for private words like the window's.

### Lines for the beta.45 entry

- What is new: none of its own. The Feature Guide's line covers it.
- app-knowledge: none. Nothing it says is made untrue.
- Tips: none.
- README: none here (the second pass writes the guide's text and pictures).

### Left for the second pass

The last recording of all 32, `recorded.json`, `accept.cjs`, the README, the changelog, the version,
the sweep of what a user reads, and taking `STILL_TO_COME` away.
