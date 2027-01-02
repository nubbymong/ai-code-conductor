## 2027-01-02 -- A window that draws nothing at a start on Windows mends itself (#1047)

- **The fault.** On GitHub's Windows machines, which have no graphics card, the
  first start of the app on a fresh machine now and then left an empty window.
  Chromium's graphics process was there and used no processor time; the page was
  loaded and answered, and no frame came. Seen once in 20 first starts of run
  53250535524 and in none of its 500 later ones, and before that in the screen
  tests of runs 53037026527 and 53245124741.
- **What brings the page back**, tried in that start in this order: a redraw,
  another size, hide and show, a place on the screen: nothing. Ending the
  graphics process: Chromium starts a new one by itself and the page draws.
- **The mend** (`src/main/first-draw.ts`). Only on Windows, and only where the
  window had to be shown without `ready-to-show` (#921): half a second after its
  show the page is asked whether it is visible and has drawn nothing. Only a
  plain yes ends the graphics process, at most twice in a start, and each time
  the log says so. Every other start does what it did.
- **Lines in app.log**, all with `[window]`: `the page is loaded and has drawn
  nothing: the graphics process is ended and a new one starts by itself (1 of
  2)`, then `the page draws since the graphics process was ended (1 of 2)`, or
  `the page still draws nothing after ...`.
- **The test** (`tests/e2e/window-hears.spec.ts`, fourth case) stops the
  graphics process from outside, which gives the same empty window every time.
- `log-facts.test.ts` measures the cost of 10,000 log lines in processor time
  now. By the clock the same work took from 0.25 to 1.3 seconds on GitHub's
  machines, and one run was red for it (53250316083).
