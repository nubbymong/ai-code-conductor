## 2026-12-12 -- beta.36 lane SNAPD12: D12's slowing is reached by search, not assumed from the CDP rate

Lane SNAPD12 (branch fix/b36-snap-d12-throttle, base 34d7dd11c). Test only: no product code.

### What failed

CI run 48932433404 (windows-2025, Snap e2e) failed in tests/e2e/snap-windows.spec.ts D12 on its own
precondition, "the page slowed to at least half of each rate", before any press was judged. The D12
log line read: rate 4, 89 ms at rate 1 and 409 ms at the rate (4.6 times); rate 20, 89 ms and 810 ms
(9.1 times). Half of 20 is 10 times, so the check refused the 20. The runs before and after passed,
and the lane that saw it had not touched the spec. CDP's Emulation.setCPUThrottlingRate is what the
test asks for; the slowing the page takes varied from run to run (the run D12 was written from read
4.4 and 25 times at the same two rates).

### Why the precondition stays strong

D12 proves the Snap menu is out of every picture when the page is slow. Before the fix it guards, the
menu showed in 0 of 6 pictures at 4 times and 6 of 6 at 20 times, so a run whose page was only about
9 times slower would not show the fix working at 20. Loosening the check to pass 9.1 times, or just
asking CDP for more, would have thrown that power away. The test must run with the page really slowed
about 20 times.

### What changed (tests/e2e/snap-windows.spec.ts, tests/e2e/helpers/cpu-slowing.ts)

- Each slowed part (target 4, target 20) now searches for a CDP rate that reaches its target. It
  reads the loop's base time at rate 1 (the median of 3, after a warm-up), then the loop at the
  target rate (the median of 3); while the slowing is under 0.8 of the target it raises the rate
  (times 1.5, rounded, at least one more) and reads again, up to 3 times the target. The rate that
  reached it is the one that part's presses use.
- The precondition is now "every part reached at least 0.8 of its target within the ceiling". It
  fails only when even 3 times the target does not, with a message naming the part, every rate tried
  and the factor read at each. 0.8 of the target is stricter than the old half of the rate; what
  changed is that the rate is raised until the page gets there.
- The search is a small pure function (nextSlowing) in the helper, which imports no Playwright.
- The D12 log line and readings.menuSlowing now carry target, rate, atOneMs, atRateMs, factor,
  reached and every rate tried. A press label is still named for its target (x20-rectangle-1); its
  read's rate field is the rate that was used.
- Cost: each rate tried is 3 loops of about 0.09 s times the slowing. Worst case, a part that never
  reaches its target (rates 20, 30, 45 and 60 on this run's 0.455 of the rate), is about 20 s for the
  20 and a few seconds for the 4, inside the 60 s the test's timeout holds above its presses. No
  timeout was changed.

### Proof

tests/unit/e2e-cpu-slowing.test.ts (runs on every CI test leg) takes the readings of this run (the
old check refuses the 20, the new search raises it to 30 and 45; the 4 is accepted at once) and of
the 2026-11 run (4.4 and 25 times: both accepted at the first rate). Run against the old rule it
fails 8 of 31 tests, among them this run's 810 ms reading. Edge cases: exactly 0.8 of the target; the
ceiling is tried and never passed; a reading that is not a number never reaches; every step rises, so
the search ends. The test also reads the spec, so the old half-rate check cannot come back
unnoticed. The e2e itself runs only in CI.
