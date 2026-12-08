## 2026-12-08 -- beta.31 lane L5rmn: the recheck's two NITs on lane L5r (planning #533, #303)

Premise: the independent recheck of lane L5r (branch tip 0b162d92d) found two NITs, both about
what a later change elsewhere could do silently. Authority as for lane L5r: the owner approved
the beta.31 scope on 2026-12-07, and plan v4 the same day. The owner's standing rule for bugs
that were already there (2026-11-01): fix them, do not leave them as issues. This round changes
no screen, no setting and nothing a user can see today: the hidden-tab read period is still
2 s, and a read of a screen still goes through the same path.

### What changed

- `ACCOUNT_PROMPT_POLL_HIDDEN_MS` (SwitchAccountChoice.tsx) had no lower limit. It is the 3 s
  found-within bound less `HIDDEN_OUTPUT_FLUSH_MS`, and that constant lives in
  hiddenOutputQueue.ts (#303). Raised to 3000 or more, the difference was 0 or negative, and a
  `setInterval` at that period reads every hidden Claude Code tab almost continuously: a far
  worse cost than the regression L5r fixed, with nothing at the line to warn. The sum is now
  `accountPromptHiddenPollMs(foundMs, flushMs)`, which never returns less than
  `ACCOUNT_PROMPT_POLL_MS` (the period of the tab in front, 1 s). Today's value is unchanged
  (3000 - 1000 = 2000).
- At the floor the 3 s bound no longer holds (the screen of a hidden tab lags by the flush
  interval, and the read comes every 1 s). That is a choice for whoever raises the flush
  interval, so a test pins the pair: the hidden period plus the flush interval must not exceed
  the found-within bound. A flush interval raised past 2000 ms fails it, with a message that
  says why.
- `quietScreenRead` (hiddenOutputQueue.ts) took `read: () => T`, which accepts a read that
  returns a Promise. An async reader would call `prepareScreenRead` after the `finally` had put
  the counter back to 0, so its read would be an ordinary one and the batching regression would
  come back with no type error. The signature is now
  `read: () => T extends PromiseLike<unknown> ? never : T`: a Promise result (a Promise, a
  thenable, a union with one) is a type error, and the result keeps its own type. The doc says
  that `read` must be synchronous.

### Tests

- `tests/unit/renderer/quiet-screen-read-type.test.ts` (7 cases, new). `npm run typecheck` does
  not look at `tests/`, and the repo's TypeScript is the native build, which has no in-process
  compiler API, so the test runs the repo's own `tsc` once over five snippets that import the
  real source, and reads its diagnostics. A synchronous read has none and keeps its result type
  (a wrong assignment is an expected error in the snippet); an async arrow, `Promise.resolve`, a
  union with a Promise and a `PromiseLike` each have an error. It shows that the run can fail
  both ways: tsc exits with errors and reports, and no snippet fails on its import (a missing
  module would make every refusal pass for nothing). The snippets live in a per-run folder
  under the system temp folder, removed afterwards.
- That test starts a real process, so it carries the host quarantine header and runs in CI and
  on the test VM only, never on the owner's machine. It did not at first: the first dispatch of
  this lane (CI run 47978695584, at 358a52820) failed on both Windows images in Test part 1 of 4
  on one file alone, `tests/unit/meta/host-quarantine-headers.test.ts`, which named this test as
  a suite that starts processes with no header. Every other file in that run passed, so
  this test is not among the failures on either Windows image. The local guard run had not
  caught it because the runner on this PC skips that meta file (its own comments say "host
  quarantine"), so the guard that checks the header never ran here. The test was run on this PC
  before it had the header (seven runs, each about one second: the repo's own tsc on five
  small files); it plants no link and changes no ACL.
- `tests/unit/renderer/account-prompt-hidden-tab.test.tsx` (now 28 cases, 8 new): the hidden
  period is 2000 today; it stays at 1000 for flush intervals of 2000, 2500, 3000, 3500 and
  10000; it is never below 1000 across 0 to 20000 in steps of 250; the pair keeps the 3 s bound.

### Mutants (each restored after its run, checked byte for byte; every pin red without its change)

The three that test the type pin ran before the host quarantine header went on; the test can no
longer be run on this PC, so its mutants are not repeatable here, only in CI and on the VM.

- The floor removed (the plain difference): red, the four flush intervals above 2000 and the
  never-below case (5 of 28). The 2000 case passes there, as it must: the difference is 1000.
- `HIDDEN_OUTPUT_FLUSH_MS` raised to 2500 in hiddenOutputQueue.ts (what a later change would
  do): red, the pair test and the "2 s today" case, with the found-within moments that the
  longer lag breaks (9 of 28).
- The signature back to `read: () => T`: red, all four refusals and the tsc-reported case
  (5 of 7).
- The narrowing on `Promise` instead of `PromiseLike`: red, the thenable case alone (1 of 7).
- A wrong path to the source in the type test: red, the import guard (2 of 7: the guard, and the
  synchronous case, which then fails on its import). The four refusals pass there, which is why
  the guard exists.

### Left for whoever owns TerminalView.tsx (not this lane's file)

The cleaner form of the quiet read is an option that travels with the read itself: a
`{ quiet: true }` argument to `readSessionScreen`, carried through `screenRegistry` to the
reader TerminalView registers, which would pass it to `prepareScreenRead`. Then the quiet scope
would be a fact of the call, not a module counter around a synchronous callback, and an async
reader could not lose it. It needs TerminalView.tsx, which lane L5r and this round do not own,
so the counter and its type guard stand until then.

### ADR-009 (for #320, the pre-stable round)

Renderer only: no IPC channel, preload, PTY argv, main process or SSH statusline file is
touched. The clamp can only make a poll less frequent than an unclamped one would be, never more
frequent than the front tab's; the type change is compile-time only and changes no emitted
behaviour. The new test starts the repo's `tsc` as a child process on files it writes itself in
a per-run temp folder; it takes no input from outside the repo and sends nothing anywhere.
