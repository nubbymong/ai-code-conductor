## 2026-12-26 -- beta.44: a fill the window never answered failed the helper not-started check

- CI run 51881207372, job 160400724253 (Snap e2e, windows-2025), at 7714d5135:
  the third start of `tests/e2e/helper-not-started.spec.ts` got no answer to any
  press (four `[click-stall]` lines, each made through the DOM; the page visible,
  focused and drawing, its round trip 2 ms). The next step was a fill of the
  Folder row, and it ran out its own 30 s: typing takes the same input path, and
  only the presses had a way through. The other checks of that job passed, as did
  every other job of both runs of that commit.
- A new `fillOrRead` (`tests/e2e/helpers/launch-stall.ts`) is the fill's form of
  `clickOrRead`: a fill that is not answered is read once and the value set
  through the DOM, and the field must then hold it. The config editor helper's
  three fills go through it. The Codex helper's `openSession` and the spec's
  partner toggle, the unguarded presses the same start would have met next, go
  through `clickOrRead`.
- Tests only; the cause stays open (issue 816's class) and no app code changes.
  Unit tests were red first (`tests/unit/e2e-config-editor-presses.test.ts`).
