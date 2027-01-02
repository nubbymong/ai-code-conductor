## 2026-12-22 -- The Windows native tests write their databases in the runner's own temp folder (#839)

**What is shown.** In one run of the merged beta.42 work (windows-2025), two native tests passed their 15 s at the same moment: `a v1 database migrates at open`
(16.7 s, about 2 s in the green run before) and `stepping to the end gives the same rows` in `transcripts-cleanup.native.test.ts` (17.3 s, 0.5 s before). Both
ended at 08:05:01 UTC, and other SQLite tests in the same half minute took many times their usual time. That fits the disk those tests write to standing still
for about 16 s; it was not measured. They write to TEMP, which is on the runner's system disk (C:); the job's own disk is D:.

**What changed.** `ci.yml`, the Build and native tests job only: the native test step gets TEMP and TMP from `runner.temp`, for that step, and the step before it
prints how long 50 small flushed writes take in the old folder and in the new one (`scripts/ci/flush-write-timing.mjs`), so that the next red can be read beside
what the disks did just before. The stepping test takes 1024 ids a step instead of 256: three steps over its file, each its own commit, instead of about a dozen,
and it asks for at least three. No native test counts on TEMP being on C: (their `C:/` paths are data stored in the database, not files opened). No limit is
raised and no retry added.

**What is not shown.** That D: never stalls, or that it stalls less than C:. The print runs before the tests, so a stall that begins during them does not show in
it. #839 stays open.
