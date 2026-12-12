## 2026-12-12 -- beta.36 lane SNAPD12B: D12's overlay waits grow with the slowing their part reached, and an overshoot is stepped back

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
must meet in the press stayed at the one fixed number, whatever slowing that part reached.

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
  D12's press passes `waitMs`; every other caller of pressNew is untouched.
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

### Open

The four presses before the failing one took 0.69 to 1.15 s at the same slowing, so the fifth ran out
10 s: at least nine times its neighbours. A wait that scales with the slowing helps if that overlay was
late; if it was lost (an overlay request the slowed page never sent) it only moves the failure to the
longer wait. The readings tell which: a long menuOverlayMs on a green press is late, a red press after
the longer wait is lost. Not changed here: the product code that makes the press.
