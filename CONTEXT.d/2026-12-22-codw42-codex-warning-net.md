## 2026-12-22 -- The warnings a Codex launch draws are caught in CI, and two things that came with them are mended (lane CODW42, PR 2; #845, #859)

- The net. Codex 0.179.0 warns about keys the app sets on -c, and nothing went
  red. The conformance run now starts every launch line the app builds (a
  session's two sets of entries, new and resumed; the review, analysis,
  Insights and agent runs) and fails on a warning naming a key or a flag of
  that run that is not on the reviewed list. In the F6 block, whose Codex now
  starts with a session's own flags, it reads the count under the footer, the
  words F2 shows, and the count again at 120 and at 50 columns. The list
  allows the effort and the reviewer on a session and agents.enabled on a
  background run, from 0.179.0, and requires each to be seen.
- The narrow pane. Under 58 columns Codex draws the row under its footer
  without the shortcuts hint, and under 40 columns the count without its
  words; the app read neither. Both rows are read now.
- The footer itself (the same run, after its first pass). A narrow pane also
  wraps the line under the prompt, the model and folder, onto two or three
  rows. On two the app read the prompt but no model or effort; on three it
  read nothing and typed nothing. It now reads both from the first row, and a
  footer of any number of rows where each follows the one above by Codex's
  own wrap. The unit tests hold the recorded rows. A part of a folder longer
  than a whole row is still not read. Under a wrapped footer Codex draws rows of
  its own (the side conversation, a paste on its way, a key's hint): those
  listed are not taken for more of the thread's title, and nothing under a row
  cut with an ellipsis is taken for the footer. A title that itself begins a
  row with such words is refused too. Only the rows of app/side.rs, footer.rs
  and passive_hints.rs are listed: another row of Codex's under a title that
  ends whole near the edge can still read as title. "to close" and "to
  archive" are left out of the list, as a title's last row can end with them.
- The last spinner title (#859). One spinner title that follows the title at
  rest, with no other for 2 s, is no turn; two or more, or one whose
  predecessor the app never saw, keep 15 s. A wait for a ready prompt that
  gives up now logs what held it, with none of the screen's text. The live
  paste check no longer waits for the turn before its Snap to be over. The
  renderer's own readings of the title (the close and Restart warnings) use no
  clock and are unchanged.
- ADR-009 note (the pass is held to the one round before stable): no launch
  line, IPC channel or credential path changes; session-flags.ts changes in
  comments only. composer-submit.ts and session-screen.ts change when the app
  types into a session: a single spinner title now holds it back for 2 s
  instead of 15, and a prompt over a footer wrapped onto three rows or more is
  now taken as ready. A question on screen is still read from the screen,
  never from the title, and a turn's own busy row still holds it back.
- ADR-049 is amended (the routes read, and what lifts the warning).
- CI, all three on b381c1833. After it come this fragment, merges of the
  integration branch, and the refusal of Codex's own rows above, which the unit
  tests hold; CI runs that on the merged tip:
  run 51133018485, the gate with 0.179.0, green on Windows, macOS and Linux.
  Read, not gates: run 51147282629 (prove red), red as meant, both new cases
  named on every Codex job; run 51147287735 (0.180.0-alpha.21), the launch
  line case red naming web_search and model_reasoning_effort in background
  runs and nothing in a session, the screen case green. On Windows two typing
  cases were red there too: 8,000 characters were not drawn in time (0.179.0
  draws them late there as well, and the cases allow it for 0.179.0 only).
  No product code was changed for an alpha.
- Left for later: PR 3 of this lane moves the background runs' effort to
  exec's own flag from 0.180.0. Until then the net is expected to go red on
  0.180.0 for web_search and model_reasoning_effort in a background run. A
  session on 0.180.0 keeps showing the warning.
