## 2026-12-12 -- beta.36 lane SNAPD12B: D12's overlay waits grow with the slowing their part reached, an overshoot is stepped back, and a red overlay wait says what main did

Lane SNAPD12B (branch fix/b36-snap-d12-overlay-wait, base e037995d2). Test only: no product code.
Follows lane SNAPD12 (the search for a CDP rate that reaches each target slowing).

### What failed

CI run 48962568028 (windows-2025, Snap e2e, integration tip 08bc61b3e) failed in
tests/e2e/snap-windows.spec.ts D12 at pressNew's first wait (`expect.poll(() =>
overlayPages(app).length, { timeout: OVERLAY_MS ... }).toBe(displays.length)`), reached through
pressReadingMenu: expected 1 overlay page, received 0 after the fixed 10 s. It was the fifth press of
the 20 times part. The D12 log line read: target 4 reached at rate 4 (4.46 times; 81 ms at rate 1,
362 ms at the rate), target 20 reached at rate 20 (27.02 times; 2191 ms). The four presses of that
part before the failing one showed their overlay 690, 705, 723 and 1148 ms after the click (the
control's and the 4 times part's, 277 to 492 ms). The parent tips 2124da521 and 2e350bbe0 passed.

So the search had done its job (more slowing than the target, not less), and the wait that the page
must meet in the press stayed at the one fixed number, whatever slowing that part reached. That much
is true; that the fixed wait caused the red is not shown by the readings (see the review round).

### What D12 must keep

D12 proves the Snap menu is out of every picture when the page is slow, about 4 and about 20 times.
Before the fix it guards, the menu showed in 0 of 6 pictures at 4 times and 6 of 6 at 20 times.
Nothing here lowers that: the presses still run at the rate the search reached, never under 0.8 of the
target, and the menu-in-picture assertions are as they were. No timeout is raised for a part not slowed.

### What changed (tests/e2e/helpers/cpu-slowing.ts, tests/e2e/snap-windows.spec.ts)

- scaledWaitMs(base, factor): a wait the slowed page must meet is the base wait times the factor that
  part reached over 10, never under the base wait, at most 6 times it, in whole ms. The control (rate
  1) and a part slowed 10 times or less (4.41, 4.46) keep 10 s; 26.73 and 27.02 times give 26.73 s and
  27.02 s; 60 times or more give 60 s.
- pressNew takes `waitMs` (default OVERLAY_MS) for its two waits that run while the page is slowed (the
  overlay page count, and each overlay page's picture). They are the only fixed waits D12 runs from
  just before the Rectangle click to overlayUp; from overlayUp the page is at rate 1 again, and the
  rest of the press (the overlay going, the saved picture, the typed key) keeps its waits. Only
  D12's press passes `waitMs`; every other caller of pressNew keeps OVERLAY_MS.
- readSlowing takes the base wait and records the part's `waitMs` next to its rate and factor, so the
  D12 log line shows the final rate, factor and scaled wait of each part.
- Overshoot step back: when the search accepts a rate whose factor is above 2 times the target, it
  reads one rate lower (the rate over 1.5, rounded) and keeps it only if that still reaches 0.8 of the
  target. Once, not repeated; a rate already read short is not read again. readSlowing now keeps the
  rate, factor and loop time of the rate the search ended on (the step back when it held), not the last
  one tried. Neither recorded run overshot (4.46 against 8, 27.02 against 40), so the step back is a
  bound for the next run, not what this failure needed.
- The spec header's D12 lines say all of this.

### Proof

tests/unit/e2e-cpu-slowing.test.ts takes the factors on record (4.41, 4.46, 26.73, 27.02) and the cap
for the scaled wait, the edges of the overshoot (exactly 2 times is kept; just over steps back; the
step back reaching, falling short, not a number, or still overshooting), and reads the spec's source
(pressNew's two waits use the press's wait, only D12's press passes one, LAUNCH_MS, TAB_MS,
OVERLAY_MS, CANCEL_MS and PRESS_TEST_MS keep their numbers). Against the old helper 20 of its 56
tests failed; against the old spec 7 of its 64. The e2e itself runs only in CI.

### Review round

The review found the cause of run 48962568028's red still unknown, and the readings not behind "the
wait must grow with the factor":

- Main's own '[snap] overlay pages ready in N ms' (menuOverlayReadyMs) took 107 to 145 ms at the 20
  in that run, as the control's 100 to 124. The test's overlay time at the 20 (0.69 to 1.15 s) was
  about 2 times the control's (0.28 to 0.49 s), not 27 times. The fixed 10 s already left about 9
  times the slowest press.
- A product path gives exactly "Expected 1, Received 0", and no longer wait helps it: when the helper
  misses its 2 s bound or cannot start, or the overlay fails, the new Snap falls back
  (src/main/snap/engine.ts, '[snap] new engine: ...; the previous Snap takes this press') and the
  previous Snap's window opens, which overlayPages does not count.
- The red read none of main's lines, and the run's artifact held only part one's launch lines and a
  page snapshot, so late, fallback and lost could not be told apart.
- The branch's first CI run (48969357989 on 3c26947f0, every job green) read 4.4 and 26.56 times
  (waits 10 s and 26.56 s); its slowest press at the 20 took 709 ms, so it never used the longer wait.

So the scaled wait stays as a bound, and a red overlay wait now says what main did with the press:

- pressNew wraps its two overlay waits (bounds unchanged: the press's wait, OVERLAY_MS when none is
  given). On a red one, overlayWaitFailed looks on 5 s more for the overlay (RED_WAIT_LOOK_ON_MS),
  then reads main's '[snap]' and '[screenshot]' lines since the press, the URLs of app.windows() (a
  previous Snap's window would show), every page main holds (webContents.getAllWebContents, with its
  type, so the previous Snap's BrowserView shows too) and the app page's Snap menu and button (a menu
  still open means the click never reached its handler; a disabled button means the renderer's press
  is still waiting). Each read is bounded at 2 s, and a read that fails still throws the wait's own
  error.
- It records them in the readings under the press's label (readings.menuOverlayWaitFailure for D12,
  which D12's log line carries too; readings.codexOverlayWaitFailure for part two's presses, which
  codex-readings.json takes) and throws overlayWaitLine, the record, then the wait's own error.
- overlayWaitOutcome (helpers/cpu-slowing.ts) names the outcome: fallback (main's fallback line, or a
  '[snap] previous engine:' line), late (the overlay was up in the look), unseen (main says its pages
  were ready, the test did not see them), other (main said something else: no desktop, a capture that
  failed) or lost (no '[snap]' or '[screenshot]' line from main since the press, nor in the look).
- tests/unit/e2e-cpu-slowing.test.ts pins the outcomes with main's lines in the shapes engine.ts,
  overlay.ts and screenshot-capture.ts write them, the first line of each outcome, and the spec's
  source (the waits wrapped with their bounds unchanged, the reads, the record under the label, D12's
  log line). Against the helper and spec before this round its 27 new cases failed and its 64 others
  passed; after it, 91 of 91 pass.

### Open

What run 48962568028's fifth press at the 20 (x20-rectangle-3) came to is still not known; the next red says which of
these it was:

- late: the overlay came, after the wait. On a green press it shows as a long menuOverlayMs; on a red
  one as `late, the overlay was up N ms after the wait`.
- fallback: main's '[snap] new engine: ...; the previous Snap takes this press' line (why, and the
  helper's time, are in it). No longer wait helps; the cause is the helper or the overlay.
- lost: no '[snap]' or '[screenshot]' line from main since the press, nor in the 5 s look after the
  wait; the record's onPage then says whether the page's menu was still open or its press still
  running.

A red after the longer wait is not by itself proof of lost: the outcome in the error says which. Not
changed here: the product code that makes the press.

### 2026-12-12 -- lane SNAPD12C: two test-only NITs from the independent check of the merge (056bb2d27)

Lane SNAPD12C (branch fix/b36-snap-d12-nits, base 056bb2d27, CI run 48974118396 green on the merge).
Test only: no product code, no wait bound changed (OVERLAY_MS, CANCEL_MS, TAB_MS, LAUNCH_MS and
PRESS_TEST_MS are the same numbers; a red wait still always fails the test with its own error).

- The look after a red overlay wait was not bounded by the time the test had left. overlayWaitFailed
  looked on 5 s, read a check still running (up to 2 s) and made two evidence reads (up to 2 s each):
  up to 11 s. A red in the pictures stage of a 30 s press test (two 10 s waits) could pass the test's
  timeout, and Playwright then reported only "Test timeout of 30000ms exceeded", the evidence and the
  wait's own error lost. redWaitLookOnMs (helpers/cpu-slowing.ts) gives the look as 5 s cut to the time
  left once the three reads and a 1 s margin are paid for (7 s), none when less is left; a test with no
  timeout keeps the whole look. The spec knows when the test began (a file-level beforeEach) and passes
  test.info().timeout and the time run. The reads keep their 2 s bound. The record's lookOnMs and the
  error's first line carry the look that was made, and say so when none was. Only the look gives way: a
  red with under about 5 s left in the test (the two reads alone) can still meet the test's own
  timeout. On the one-display CI runner a press test's red in the pictures stage leaves 9.9 s, so it
  gets a look of 2.9 s and its reads.
- The step back could land under a rate that read short. After the ceiling cut the rate over 1.5 falls
  between earlier readings: 20, 30, 45, 60 (cut from 68) overshooting stepped back to 40, under the 45
  that read short; target 4 read 4, 6, 9, 12 and stepped back to 8, under the 9. One more slowed
  reading, and noise could keep a rate below one that read short. nextSlowing now steps back only when no
  rate in [back, hit) was read, so both paths keep the rate that overshot with no extra reading; a first
  hit with nothing read near it still steps back as before.

Proof: tests/unit/e2e-cpu-slowing.test.ts, 107 of 107 pass. Against the base helper and spec, 19 of its
cases failed (5 for the step back: the ceiling-cut path, its target-4 twin, the readings alone, the
range's edges and 1 property over 8000 noisy searches; 8 for the look's arithmetic; 1 for its wording; 5
for the spec's source). The e2e itself runs only in CI.
