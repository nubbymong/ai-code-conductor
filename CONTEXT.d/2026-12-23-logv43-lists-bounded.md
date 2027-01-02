## 2026-12-23 -- LOGV43: the log's list rule has one bound for a whole text (#849)

- `src/main/log-clean.ts`: the rule for a list or an object under a secret's name is now two small readers and a loop
  instead of one pattern. What it takes out is the same. New is `UNCLOSED_MAX`: the text read behind brackets that are
  never closed is counted over the whole text, and past the bound the rest of the text goes, unread.
- Why: the CI run of the merge of three lanes had one shape of "a text made to be slow to read" at 533 ms, over the
  test's 500 ms. The test's bound stays as it was; the same shape now takes under a millisecond.
- `cleanLogTail` always leaves out the spare part it reads in front of the tail, also where cleaning made the text shorter.
- The review before the release candidate takes this with the rest of the cleaner (ADR-009).
