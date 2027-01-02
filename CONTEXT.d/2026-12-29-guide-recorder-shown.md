# 2026-12-29 - The guide's recorder reads what of a part shows

- `scripts/guide-walks/lib/shown.cjs`: `shownOf` says where an element's parts
  show, and whether any of its words are cut, by an ellipsis or by a box above
  them that clips. The status strip draws a reset time whole or leaves it on a
  second line that its row clips, with no ellipsis.
- `scripts/guide-walks/record.cjs`: a part a walk marks `uncut` stops the walk
  when `shownOf` says cut, and a part laid out as its children alone (a limit's
  meter) gets the box of what shows of them, which the guide's ring is drawn
  from.
- Tests: `tests/unit/scripts/guide-walks-shown.test.ts`, run from the
  function's text, as the page gets it.

Nothing for the 2.2.0-rc.1 entry, the help texts, the tips or the README.

The same day, two more points of a recording:

- `scripts/readme-shots/stage/stage-root.js`: `processIdentity` asks Windows for
  the process itself (Get-Process) and says `undefined` when it could not be
  told, `null` only when there is no such process. ps writes its start time in
  one form (`psLocale`), and a path keeps its letters on every system.
  `launch.js stop` asks again after a look that failed, and after the third it
  fails; no app is left open in silence.
  `lib/again.cjs` lists the processes a walk left the same way.
- `saidOf` (`lib/shown.cjs`): a part's title is kept as one line, as its name
  is. A title of two lines (an account's address, then what a press does) read
  as one address in the check for private text.
- Tests: `tests/unit/scripts/readme-stage-not-ours.test.ts`,
  `readme-stage.test.ts`, `perf-guard.test.ts` and `guide-walks-shown.test.ts`.
