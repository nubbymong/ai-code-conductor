## 2026-12-14 -- beta.38 SMF38: a pasted picture in a held tab, proved in CI; the tray's hang rule

Lane SMF38 of 2.1.3-beta.38, branch fix/b38-paste-held-and-hang, base
1619aa507. Two parts: A proves the image paste in a Claude Code tab the
session helper holds and retires its known issue; B makes the tray's hang
rule stop reading two short stalls as a hung app.

**Part A: the held legs.**
- The gap. No job pasted into a held tab with the real Claude Code: every
  e2e seed saves agentSessionsThroughHelper off, and the Paste e2e job put
  the session helper beside out/main only after its paste runs (the
  unpackaged app reads it there: install.ts bundledHelperPath). No held-only
  defect was found in the code; the reading was simply missing.
- Paste e2e (macOS, Ubuntu). The helper is built and put beside out/main
  before the first paste run. With paste_e2e=readings, one more run per
  system with PASTE_E2E_HELD=1 (Linux in the xclip state): the seed turns
  the route on past its one-time move, the spec finds the tab's holder in
  this run's store (`<data>/helper/store`, the record labelled with the
  tab's id) before any press, and reads Claude Code's rows alone. Readings'
  timeout 70 to 77 minutes for the new leg.
- Snap e2e (windows-2025). GATE C4 runs twice: in a direct tab, then in a
  held one (same presses, same grades, every one asserted). The held group
  puts the job's helper build beside out/main itself and takes away only
  what it put, so every later check meets the job as before. The gate's
  timeout 169 to 184 (14.8 minutes for the new group).
- The pins (paste-e2e-job.test.ts, snap-e2e-job.test.ts) were red against
  the base first: 6 and 2 failures.
- A red in a later check, fixed. In run 49286116892 the held group's data
  folder could not be removed (EPERM) and the Services shots' start after
  it got no key: the step's only red in the last 28 runs of the job. The
  helper's tray and server run from the helper's copy in the data folder
  and outlive an app that is ended rather than quit. The held group now
  ends every process whose program path or command line names its data
  folder, removes the folder, and saves its close (gate-c4-held-closed).
  Run 49291297282: it ended 5 (three aicc-helper.exe, node.exe,
  claude.exe), removed the folder, and the Services shots passed.

**Part A: the proof (run 49291297282, head 835f6ba52, every job green).**
- macOS held (Paste e2e, step "Run the paste end-to-end check, held
  (macOS)"): holder found and running; 4 of 4 rows (image-focused,
  image-outside, text-chord, copied-file) saw the placeholder (62 to 556
  ms) and the turn carried the picture; "every test ran once and passed (1
  passed, 4 skipped)".
- Linux held, xclip (step "Run the paste end-to-end check, held, xclip
  (Linux)"): holder found and running; 3 of 3 rows saw the placeholder (55
  to 474 ms) and the turn carried the picture; "every test ran once and
  passed (1 passed, 4 skipped)".
- Windows held (Snap e2e, GATE C4 held): the tab in a holder of the run's
  store before the presses; 8 of 8 presses at grades 0 to 3 "Snap: sent",
  the picture in the turn (png 200x120, pixels equal); "54 passed".
- The same held legs were green in run 49286116892 (head e64574498).
- So every held leg is green: neither class of failure (the picture never
  reaches the CLI, or the app cannot see [Image #N]) shows on any system.
  The known issue is deleted from app-knowledge.ts, and the beta.38
  changelog line now says the paste into a held tab is checked on Windows,
  macOS and Linux (CHANGELOG.md regenerated).

**Part B: the tray's hang rule (helper/src/tray.rs).**
- Before: hung once an unbroken run of missed asks spanned HUNG_AFTER (5
  s), so two stalls of about 1 s, a look (5 s) apart, read as hung.
- Now: the pure `hang_verdict` calls the window hung only when Windows
  itself does (`Ask::HungByWindows`: the ask under SMTO_ABORTIFHUNG came
  back at once, before ANSWER_WAIT, unanswered, and IsHungAppWindow agrees;
  `ask_of`), which holds for the rest of the run of misses, or once
  unanswered asks span HUNG_AFTER, now 10 s. An answer, or no window to
  ask, ends a run; a sleep starts it again and Windows' word before it no
  longer stands. The WOKE_QUIET and update rules, the renderer's signal,
  the tray's states, colours and words and the 30-minute clock are as they
  were.
- Red first: run 49280882978 (head d44ae8750), every Helper leg (windows-2025,
  windows-11-arm, macos-latest, macOS x86-64 under Rosetta, ubuntu-latest,
  ubuntu-24.04-arm): "test result: FAILED. 25 passed; 4 failed" in
  tests/tray.rs, the four new tests (two_stalls_of_about_a_second_five_
  seconds_apart_are_not_a_hang, an_ask_windows_gives_up_on_at_once_is_a_
  hang_at_once, unbroken_unanswered_asks_spanning_ten_seconds_are_a_hang,
  an_answer_or_no_window_to_ask_starts_the_count_again). Green: run
  49283184997 (head cf7ea126d), then with the wiring in runs 49286116892
  and 49291297282.

**ADR-009.** The tray change is in the helper binary (helper/src/tray.rs:
the hang rule, and window_answers now also calls IsHungAppWindow, user32,
delay-loaded as before): name it for the pre-stable round. Nothing else
here is of an ADR-009 kind (e2e specs, their pins, the Paste and Snap job
steps, a known issue's text, a changelog line).

**Open points.**
1. The sessions-outlive-app fragment's open points (PR 3) 1 (with its
   owner step on this known issue) and 2 are answered here: 1 by Part A,
   2 by Part B. That fragment is not edited (CONTEXT.d/README.md: never
   edit another entry's); this one is their record.
2. On the building PC the repo-wide guards ended red on one file,
   installer-branding-guard.test.ts: the shared node_modules has
   app-builder-lib 26.15.3 where the lockfile pins 26.18.0. Not this lane's
   change; CI installs from the lockfile.
