## 2026-12-20 -- The conversation build never ended on runs with gaps in their row numbers (2.1.3-beta.41, #821)

A hotfix on the released beta.40, one change.

**What happened.** beta.40 turns an older Logs index into conversations once (ADR-060). For a new file it looks
for the older conversation it continues (`findJoin`, `src/main/logging/transcripts-db.ts`), with a binary search
over a run's row numbers (`lowerBoundIdx`). The search read the first row at or after the middle and, when that row
was late enough, set the upper bound to that row's number. The older clean-up removes rows and renumbers none, so a
run has gaps. When the middle fell in a gap just below the upper bound, the row found was the one at the bound, the
bound stayed, and the search went on for good: in the logging process, which is one thread, so it answered nothing,
indexed nothing and used one core. The page showed its placeholder. The next start of the app met the same run.

**The fix.** The upper bound becomes the middle itself. No row lies between the middle and the row found, so the
answer is the same, and the range gets smaller on every turn.

**Evidence.** On a copy of a real index (1,380 runs, 1,054,281 rows, 989 of the 1,222 runs with rows having gaps):
the released code, with the search's reads counted and stopped at 100,000 in a step, hit that limit on three runs
before the trial was ended there; the fixed code built all of it in 5.7 seconds, at most 195 reads in a step, no run
left out, and each list of the Logs page was then read in about 5 ms or less.

**Tests.** `tests/unit/logging/conversations-row-gaps.native.test.ts`: five fixed patterns of gaps, 60 made-up ones,
and rows stored while a session runs. An endless loop in one thread can't be timed out by the runner, so the test counts
the search's reads. Six of its eight tests fail on beta.40.

**Not here.** Nothing notices a logging process that is up but answers nothing: Services said it was listening, and
the page had no words for it. That and a loading state for the page come in a later beta.
