## 2027-01-01 -- A unit test's hook has the limit of a test (#1021)

- `vitest.config.ts` sets `hookTimeout` to the value of `testTimeout`: 30 s,
  120 s on Windows on Arm. It had the runner's own 10 s.
- Why: in ci run 53155539918 the `Test (macos-latest)` machine gave no output
  for 18, 16, 11 and 11 s. A test that ran through one of those pauses took
  16.9 s and passed; the clean-up after another was stopped at 10 s, the only
  red of the run.
- `vitest.native.config.ts` the same: 15 s for both.
- Nothing waits longer and no test is tried again: the limit only says when a
  hook counts as stuck. `ci-cadence.test.ts` holds the limits of both files.
