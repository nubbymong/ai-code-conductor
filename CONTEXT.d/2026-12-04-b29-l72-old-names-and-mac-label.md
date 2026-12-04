## 2026-12-04 -- beta.29 step L7.2: the old Linux-only helper names deleted, and the remote label names the Mac

Two items on the beta.29 integration branch, after lanes L5, L5.11 and L6 merged
(aicc_planning#490).

Step L7.2 (plan sections 7.7 and D15). Lane L1 added the host helper table beside the
Linux-only names of before it; L3 moved src off them and L5 moved the live files. The search
the step asks for (git grep over src, scripts and tests, live files included, for the
manifest.ts names of the L3.4 scan list plus the packaging scripts' LINUX_HELPERS and
helperManifest) found 155 lines before: manifest.ts itself, the two packaging scripts, and
unit tests only. No live file and no src file outside manifest.ts named one.

- The unit tests that still called an old name were moved to the host table's names first,
  each asserting what it did before: the review gate's own-record cases (the Linux rows of
  HOST_HELPER_ROWS), the arch handlers test (hostHelperManifest with --only-present),
  machines-arch.test.ts (hostHelperRow, and its table case on the Linux rows), the e2e job
  test (the linux-x64 row's dev place) and manifest.test.ts (its Linux blocks read through the
  host reader).
- Then the names went: fifteen exports and the private reader in manifest.ts (the Linux rows
  name their dev places themselves, as the Mac rows do, and manifestEntry takes the path it
  reads), LINUX_HELPERS in verify-bundled-helper.mjs, and helperManifest, the two-row writer
  built on it. The cases that tested only a deleted name went with it; the host table's own
  cases pin the same paths, dev places and file checks.
- The L3.4 scan test is now an absence guard: no file under src/, manifest.ts included, names
  an old name; manifest.ts exports exactly the kept names (so the export reader cannot pass by
  reading nothing); the packaging scripts export neither LINUX_HELPERS nor helperManifest.
  Re-adding one name to manifest.ts and one to the writer turned three cases red.
- After: 20 lines, all inside the two absence guards (the scan test's name list and the e2e
  job test's OLD_NAMES pattern), none a caller.

The remote label and a Windows host's refusal. The Settings switch read "(Linux, preview)" and
Add refused a config whose remote OS is Windows with "This preview adds Linux machines only.",
though beta.29 adds Macs. L6's review round 1 changed both and round 2 took them back out, as
outside L6's files; plan step L4.1 had kept the Windows sentence. They now read "(Linux and
Mac, preview)" and "This preview adds Linux and Mac machines only." (as route.ts already words
its own Windows refusal), with the tour's Remote row, the renderer fixture, the tour pin and a
pin in beta29-release-copy.test.ts. A test comment that said this build adds Linux machines
only now says what its test build carries. This is the lead's call, under the owner's standing
rule to decide by what the user sees; the owner may override it. No other surface quotes
either string, and the What's New entry does not name the label's parenthesis.

Checks: typecheck; every unit test that imports or reads a changed file (host-quarantined ones
left to CI), the seven workflow-reader tests, the WP1 traceability test and the legacy gate
(first and last, green, its matched paths unchanged); the CI guards over the touched tests.
