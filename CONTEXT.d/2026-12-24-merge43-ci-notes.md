## 2026-12-24: the long notes of ci.yml moved to docs/ci-notes.md

GitHub starts no run of a workflow file over 512,000 bytes: the run ends at once
as `startup_failure` and no job says why. `ci.yml` had grown to 505,283 bytes,
and the next job would have crossed the line.

The twelve longest comment blocks moved, words unchanged, to `docs/ci-notes.md`,
one heading per job or step, with one line left at each place that names the
heading. The file is now 453,746 bytes. The parsed workflow is the same object
before and after, and every line that is not a comment is unchanged.

`tests/unit/scripts/ci-workflow-size.test.ts` holds the file at 490,000 bytes or
less and checks that each heading named exists. The one test that read a moved
sentence (the perf measure job's) reads it from the notes now. A new long note
belongs in the notes, not in ci.yml.
