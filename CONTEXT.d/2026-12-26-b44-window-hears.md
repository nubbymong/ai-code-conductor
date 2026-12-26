## 2026-12-26 -- beta.44: a window that hears no key is loaded again at its start (#816, ADR-064 amended)

- **What was measured.** Two builds started in turns on ten hosted Windows machines (windows-2025 x64 and
  windows-11-arm), 50 minutes each, every start pressed as a user presses (run 51884778408): 2.1.3-beta.43
  (e870059f9) 3 windows without input in 5,148 starts, the beta.44 candidate (7714d5135) 12 in 5,118. Nine of the
  12 came on one machine; six machines had none for either build. In all 15 the page ran and had seen no press.
- **What is done.** `src/main/window-hears.ts`: on Windows the answer to the page's first question
  (`setup:isComplete`, `src/main/ipc/setup-handlers.ts`) waits until the page has heard a key main sent it (F24). A
  page that is drawn, visible and answering and that heard none of ten is loaded again, twice in a row at most. By
  then the page has read no config and opened no tab. Every other case is left unjudged, five seconds at most.
- **What it costs.** In the built app on both Windows versions the healthy page answered 3 to 14 ms after its
  question, under the splash too (run 51892210555, ten starts as a user makes them).
- **What proves it.** Unit tests with a stand-in window (`tests/unit/main/window-hears.test.ts`,
  `setup-first-question.test.ts`); a spec in the built app (`tests/e2e/window-hears.spec.ts`, a step of the Snap e2e
  dispatch) in which main's keys reach no page before the second, or never: the reload, the app after it and a press
  are the app's own. No test can make Chromium lose a window's input, so the rate is read by starting it again and
  again.
- **What is not known.** Why beta.44's starts meet it more often than beta.43's.
- **Reading the log.** One line a start: `[window] the page hears keys: N ms after its first question`; a page that
  was loaded again says so in a warning before it.
