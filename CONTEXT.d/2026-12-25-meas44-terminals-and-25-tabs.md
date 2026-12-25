## 2026-12-25 -- beta.44 lane MEAS44 PR 1: a measure of held terminals, and 25 tabs counted again

Scripts and tests only; nothing under src, helper or build changed.

- A new part of the performance harness, `terminals`: 12 and then 25 plain
  local terminals in each build in turn on one runner, two rounds, after one
  pass of 12 that is not measured. A terminal
  counts as up only when its screen shows what its typed command printed, and a
  reading with a shell missing from any sample, or a helper process that cannot
  be told apart, gives no figure. The table splits the whole into the app's own
  processes, the session helper with its holders, the shells and the console
  hosts. See scripts/perf/README.md, "Plain terminals".
- 2.1.3-beta.43 is pinned in builds.json by the digest of its published
  installer, the same one its CHECKSUMS.txt gives.
- Why the last measure had no 25 tab figure for its candidate, and one run's
  only for beta.42: every session was running. The report took each process
  whose number any harness process had at any time of the run, before or after
  it, as the harness's own, and Windows gives a number out again, so a CLI, a
  shell or a holder of the app was left out of a window, with its memory and
  processor. One reading of beta.42 and both readings of the candidate lost a
  session that way. Fixed in report.cjs: what is in the app's tree or a
  holder's, or names the staging root, keeps its own role. The records of that
  run read 25 of 25 in every window with the fix, and no other figure of the
  earlier measures moves by more than its spread.
- The quit question job with the real Claude Code still holds no terminal
  through the session helper: it starts the CLI from the test itself and runs no
  app, so the helper being always on changes nothing there.

Left for later: a quit case that runs the real CLI under a built session helper
holder; the reading of the full run.

### Lines for the beta.44 entry

- What is new: none, nothing a user sees.
- App knowledge, tips and the top README: none, no line of them is made untrue.
