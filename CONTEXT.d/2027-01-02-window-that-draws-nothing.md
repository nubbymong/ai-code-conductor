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
  show the page is asked whether it has drawn. Only a page that says it is
  visible, was loaded more than two seconds ago and has drawn nothing has the
  graphics process ended, and that once in a start: Chromium counts the ends and
  gives up at the third within a few minutes. A page that is hidden, was only
  just loaded or does not answer in time is asked again, five times in all.
- **A page brought back may hear nothing.** In two of the three real cases seen
  with the mend (132 first starts, runs 53251748337, 53253662337 and
  53254130958) the page drew and got none of ten keys, and the check of #816
  loaded it again, with 20 and 138 ms of its five seconds left. So that check
  waits while the window is shown and its page is empty
  (`src/main/window-hears.ts`): at most twenty seconds from its question
  instead of five. No other start waits longer.
- **Lines in app.log**, all with `[window]`: `the page is loaded and has drawn
  nothing: the graphics process is ended and a new one starts by itself`, then
  `the page draws since the graphics process was ended`, or that it still draws
  nothing, or that it is not known.
- **The test** (`tests/e2e/window-hears.spec.ts`, fourth case) stops the
  graphics process from outside. Such a window is empty every time; unlike the
  real fault its page hears its keys once it draws, so the two checks together
  are held by `tests/unit/main/first-draw.test.ts` with a page played there.
- `log-facts.test.ts` measures the cost of 10,000 log lines in processor time
  now. By the clock the same work took from 0.25 to 1.3 seconds on GitHub's
  machines, and one run was red for it (53250316083).
