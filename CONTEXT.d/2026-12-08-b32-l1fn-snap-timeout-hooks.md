## 2026-12-08 -- beta.32 lane L1: the Snap e2e timeout counts every hook (#555)

Round: the independent recheck of L1f (branch tip d2ea2a819), finding 1, a NIT. Base c13fb10ef.
This entry supersedes the figures in `2026-12-08-b32-l1-window-motion.md` ("56, 81 and 86", the
"8.5" and "2" minutes, and its note that the probe sum comes to 76): the job's timeout is now
57, 89 and 87 minutes for no paste part, `probe` and `gate`.

### What was wrong

The job's timeout is a sum of the bounds its specs set. Playwright 1.63 gives every beforeAll,
afterAll and test a slot of its own at the project timeout (`timeSlot` in the worker; 30 s in
`playwright.config.ts`) unless the spec sets one, so a close hook counts. The last round's sum
left the close hook of both new specs out, and the test could not see it: its regex read only
literal `test.setTimeout(...)` calls, and its Accounts figure was a typed constant.

- Accounts check (`accounts-page.spec.ts`): two hooks and three tests, none sets a bound, so
  5 x 30 s = 2.5 minutes, not 2.
- Motion check (`window-motion.spec.ts`): a start hook at 150 s, two tests at 180 s, and a close
  hook at the config's 30 s = 9 minutes, not 8.5. Together the two checks add 11.5, not 10.5.
- Pre-existing, in the same line and comment, fixed here under the owner's rule for issues that
  were already there: the probe base. From `snap-windows.spec.ts`: PW2 is a 60 s start hook, a
  120 s test and a close hook at 30 s = 3.5 minutes (the header said 2); a PW1 group is a 210 s
  start, a 540 s test and a 120 s close = 14.5 minutes. So `probe` is 45 + 3.5 + 2 x 14.5 = 77.5
  before the two checks (the header said 70, the last round's note said 76) and 89 with them.
- The header said the Accounts check uploads "reports and readings". It writes no readings: it
  uploads its JSON report and its Playwright files. The motion check uploads its report, its
  readings and its Playwright files.

### What changed

- `.github/workflows/ci.yml`: `timeout-minutes` is 87 for `gate`, 89 for `probe`, 57 otherwise;
  the header shows each sum (PW2's 3.5, every close hook, 45 + 2 x 14.8 = 74.7 for `gate`, the
  Accounts and motion slots, 11.5 together) and the upload sentence is corrected. `probe` is
  above `gate` because PW2 and the PW1 groups run a long test each, where `gate`'s groups run
  eight short ones. A dispatch of the job with the paste part set to `probe` is not run in this
  lane; the figure is derived, never raised to answer a red run.
- `tests/unit/scripts/snap-e2e-job.test.ts`, the timeout test: every figure is read from a spec.
  A file's slots are its `test.beforeAll`, `test.afterAll` and `test(` lines; each is the config's
  timeout unless a `test.setTimeout(` literal gives it its own. The config's timeout is read from
  `playwright.config.ts`. The Accounts spec is pinned to two hooks, three tests and no bound of
  its own; the motion spec to two hooks, two tests and bounds 150 s, 180 s, 180 s. Part three is
  read from `snap-windows.spec.ts`: its constants, its gate's press count, and the expressions
  and the three start hooks and three close hooks the sums mirror must still be there. A spec
  with a `beforeEach`, an `afterEach`, `test.slow` or a `configure({ ... timeout })` is refused,
  because the count does not hold for it.

### Proof

- The new test is red against the old figures (56 expected 57 for the dispatch with no paste
  part) and green at 57, 89 and 87. WP1's gate test and the job test were green before and are
  green after (see the lane's report for the counts).
- 14 mutants, each red on its own assertion and restored after: each of the three figures moved
  down and the gate's up; a close hook that sets its own bound in the Accounts spec and in the
  motion spec; the Accounts close hook removed; the project timeout doubled; a `beforeEach` in
  the motion spec; the PW1 start constant raised; PW2's start, a PW1 test bound and a gate close
  hook changed; one gate press removed.

### Security

ADR-009 (#320): no security-sensitive path is touched. The change is a workflow timeout figure,
a comment and a unit test; no permission, secret, action pin, IPC, preload, argv, credential,
updater or window setting changes.

### For the integration owner

The WP1 ledger's evidence text for the paste gate (line 14258 of the ledger file) still says in
the present tense that the paste gate's timeout is 75 minutes (the figure of beta.22, true
then). It is the orchestrator's file, so it was not edited here; route it to L11.
