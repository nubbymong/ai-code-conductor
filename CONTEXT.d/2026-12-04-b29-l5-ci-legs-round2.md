## 2026-12-04 -- beta.29 lane L5, first part: round 2 of the review fixes

The recheck of the first part's review round left two findings; both are fixed in new commits.

- The real-ci review run's dead-port guard (FAIL_CLOSED_ENV in tests/live/remote-review.live.ts) set
  each proxy name in both cases. That environment reaches the host in the helper's run request, and
  the helper refuses a request that names a variable twice with the case ignored
  (helper/src/run.rs parse_request, exit 1 with nothing started), so every run on a real-ci leg
  would have been refused before it started, and a check for "a run with no stand-in fails to
  connect" would have passed on that refusal. The guard now holds the upper-case names only (the
  helper's run gives the program exactly the request's environment, so nothing lower-case is there
  to override them). The job test pins the four names and that the names a real-ci run sends stay
  distinct once upper-cased, read from the sources; it goes red with the lower-case pairs back in.
  No leg runs the mode, so no result changed.
- The vitest sweep over both e2e jobs: a report must now start with $REMOTE_HELPER_OUT/ (a literal
  path elsewhere, which the upload would leave out, was passing), and vitest steps are found by
  /\bvitest(?![-\w.])/ so a step that only names a report is no longer taken for one. One mutant for
  each in the self-check; each was shown red under the old code.
