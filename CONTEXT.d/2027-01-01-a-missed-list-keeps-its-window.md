## 2027-01-01 -- A missed list keeps its window in the Codex conformance test (#1014)

- On 7514ebfab the newest Codex's job on macOS had one red: case (l), the narrow window, did not find its conversation after `/resume` within 30 seconds, and the test kept nothing of the screen. The same step, repeated 826 times on GitHub's Macs, never missed, so the cause is not known.
- The case now records, before it fails, the whole window, whether Codex still runs, the newest files in its home and the last lines of its newest logs, and keeps Codex's log database in the run's artifact (`whatIsThere`, `comes` in `tests/integration/codex-real-cli-conformance.test.ts`). The other waits of the same block that left nothing to read do the same. What each waits for, and how long, is as before: no second try, no longer wait.
- `ci.yml`: the flag-drift suite of a Codex job runs when a case before it failed too, as the question-in-place check beside it does. It was skipped on that job.
