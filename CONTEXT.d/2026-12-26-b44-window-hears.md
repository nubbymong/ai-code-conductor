## 2026-12-26 -- beta.44: a window that hears no key is loaded again at its start (#816, ADR-064 amended)

- **What was measured.** Two builds started in turns on ten hosted Windows machines (windows-2025 x64 and
  windows-11-arm), 50 minutes each, every start pressed as a user presses (run 51884778408): 2.1.3-beta.43
  (e870059f9) 3 windows without input in 5,148 starts, the beta.44 candidate (7714d5135) 12 in 5,118. Nine of the
  12 came on one machine; six machines had none for either build. In all 15 the page ran and had seen no press.
- **What is done.** `src/main/window-hears.ts`: on Windows the answer to the question the page asks before
  it reads its config (`setup:isComplete`, `src/main/ipc/setup-handlers.ts`) waits until the page has heard a key main
  sent it (F24). A page that is drawn, visible and answering and that heard none of ten is loaded again, twice in a row
  at most. By then the page has read no config and opened no tab. Every other case is left unjudged, five seconds at
  most.
- **What it costs.** In the built app on both Windows versions the healthy page answered 3 to 14 ms after its
  question, under the splash too (run 51892210555, ten starts as a user makes them). Over 5,713 healthy starts of the
  proof run below the check held the answer 8 ms at the median, 37 ms at the 95th of 100, over 100 ms in 119 and
  475 ms at most; start and first press of the two builds are alike (machine by machine the median start was from
  39 ms shorter to 8 ms longer).
- **What proves it.** Unit tests with a stand-in window (`tests/unit/main/window-hears.test.ts`,
  `setup-first-question.test.ts`); a spec in the built app (`tests/e2e/window-hears.spec.ts`, a step of the Snap e2e
  dispatch) in which main's keys reach no page before the second, or never: the reload, the app after it and a press
  are the app's own. No test can make Chromium lose a window's input, so the rate is read by starting it again and
  again.
- **The proof by numbers.** The candidate without the check (7714d5135) and the same line with it (db57a31b2),
  started in turns on ten hosted Windows machines for 60 minutes, one press a start (run 51892665221): without it 37
  windows without input in 5,751 starts, with it 0 in 5,757. 44 windows were loaded again, each once, never twice and
  never a page of unknown state, and each then took its press. All 37 and all 44 were on windows-11-arm, none on
  windows-2025. No reading shows, page by page, that each of the 44 had been deaf.
- **Where it rose.** Seven states of the code between the two betas, started in turns on eleven machines (run
  51890834554, 11,551 starts): the two builds before the session helper holds every terminal on this computer gave 14
  windows without input in 3,285 starts, the five from that change on 73 in 8,266. From that change on a start takes
  about 0.14 s longer (median) and on windows-11-arm the first press is answered about 80 ms later, while the page's
  own times (its load, its first paint) move by 16 ms at most. All 87 were on windows-11-arm; none in 5,866 starts on
  windows-2025.
- **What is not known.** The cause inside the browser engine. The change with which the fault became about twice as
  often is known; why that change does it is not.
- **Reading the log.** One line a start: `[window] the page hears keys: N ms after its first question`; a page that
  was loaded again says so in a warning before it.
