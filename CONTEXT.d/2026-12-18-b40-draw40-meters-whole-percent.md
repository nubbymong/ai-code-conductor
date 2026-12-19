## 2026-12-18 -- DRAW40 PR 2: the context bars and the 5h and 7d bars move by the whole percent they show (beta.40)

What changed. The context meter on each session card, the context bar in the status strip and the 5h and 7d bars
take the whole percent their figure shows, held to 0 to 100, instead of the exact share. New file
`src/renderer/lib/meterWidth.ts` (`meterWidth(share): string`, "64%"; a share that is not a number is "0%"), used by
`SessionRow.tsx` (the `context-meter-fill` span), `SessionStatusStrip.tsx` (the span in `strip-context-track`) and
`terminal/RateLimitBar.tsx` (the fill in the progressbar). The `.meter-fill` width transition in `styles.css`, the
rate-limit bar's transition class, `shownPct`, the colours, the aria values and `contextPercent.ts` are as they were. One
line in the existing beta.40 entry of the changelog (in the middle of the entry, so a lane that appends to it has nothing to settle).

Why. Found by PR 1's drawing part (run 50152256698: one GitHub-hosted Windows runner, no graphics card). A bar with a
width transition restarts it on every change of its width. The card's context meter has a 500 ms transition and its
width was the exact share from `statusContextReading` (tokens over the auto-compact level, 64.025, 64.25, 64.4895 across
three status lines), which changes on every status line of a working session. The trace read width transitions on
`context-meter-fill` starting 2 times a second with one working tab and 20 with ten, running 97 % and 99 % of the time
(2.1.2: 0.1 and 0.5 starts, 5 % and 25 %, because its reading was the whole percent Claude Code sends); each is a style
pass, a layout, a paint and a commit on the window's main thread. With the "whole meters" switch put on in the running
window (the same rounding, the transition kept) the window and GPU process took 19.5 points less at 1 working tab and
64.1 less at 10, and layouts a second fell to 39.2 and 40.4. The strip's bar had the same exact share without a
transition (2 layouts a second); the 5h and 7d bars set their width from the reading as it arrives (a fraction is possible) and
have a 300 ms transition. Nothing here says a build is faster or lighter than 2.1.2; the figures are one runner's.

What the figures must show after this PR (the candidate column of a dispatch of this branch, read in `stable-notes.md`):
layouts a second at 1 and 10 busy tabs from 71.9 and 77.2 to 45 or fewer; frames made a second at 1 busy tab from 64.2 to
45 or fewer; the width transition on `context-meter-fill` running under 30 % of the 10-tab trace (99 % before); the
whole-meters switch reading "no more than the spread". If a figure does not move, that is a finding to report, not a
reason to throttle anything. The figures of this PR's own dispatch are written in the "Run" section at the end, after the run.

Defaults taken (the plan's defaults, confirmed by the orchestrator; the plan's three questions to the owner stay open and can be
answered later). Bars move by whole percents. The card's effects (gradient, masked edge,
shadow) keep their look and are read again after this PR, when the drawing run shows what is left of the 21.3 and 62.6 points
they took in the candidate. The Copilot chip bar is left to beta.41.

Other fed widths in the renderer, looked at and left (a `git grep` of inline widths set from a value, and of `transition-[width]`,
`transition: width`, `transition-all`): `components/github/AiUsageChip.tsx` (the Copilot chip, `transition-[width]`),
`AiUsagePopover.tsx`, `settings/CopilotMeterSettings.tsx` and `tokenomics/GitHubCopilotCard.tsx` (the Copilot pools'
bars): their figures come from GitHub's poll, not from a status line, so they are not on the status line's path, and the
chip bar is beta.41's by the plan's default. `command-bar/chips.tsx` (`ReservedLabel`, `transition: 'width 150ms ease'`; the grep for
`transition: width` did not match its quoted form, which the second review found): a measured label width, fed by the label's text
and not by a share, so not on the status line's path. `tokenomics/CostByConfig.tsx`, `IndexingState.tsx`, `KpiRow.tsx`,
`memory/ProjectsRankedList.tsx` and `TrainingWalkthrough.tsx`: fed by the page's own data or by a step, not by a status line.
`Sidebar.tsx` and `AgentCanvasPane.tsx` widths, `services/servicesCss.ts` and `styles.css` (`.canvas-resume-dot`,
`.restart-word`, `.q2-line`): fixed or chosen widths, not a share.

Tests, red first. `tests/unit/renderer/meter-width.test.ts` (the rounding, the ends, the hold, a share that is not a number);
`context-meter-one-reading.test.tsx`: a new test where 256,100, 257,000 and 257,958 of 400k (64.025, 64.25 and 64.4895 %) leave
both widths at "64%" and 262,000 (65.5 %) moves both to "66%", the figures staying 64 and 66; its two pins of the old
widths became whole percents (64.5 to 64, and 72.5 and 86.25 to 73 and 86); `rate-limit-bar.test.tsx`: 40.4, 40.1 and 40.6
fill "40%", "40%" and "41%" with the figure, and the fill is held to 0 to 100 with the aria values unchanged. The red commit
failed for the named reason (the exact share as text, "64.025%", "40.4%"). Six mutants each turned a test red and were put back:
the card's meter on the exact share, the strip's bar on it, the rate-limit fill on it, `meterWidth` without `Math.round`, without
the 0 to 100 hold, and with only NaN read as empty. `sessionrow-card.test.ts` ("26%" and "0%") and the `{ stripBar: 15,
cardMeter: 15 }` pin are unchanged and green. Verified: every unit test that imports one of the three components (50 files),
every test that reads the changelog (45 files), the perf, architecture and meta suites, typecheck, and the WP1 gate and
traceability tests. The guards script ends red on one test that does not touch this change:
`installer-branding-guard.test.ts` pins `app-builder-lib` at 26.18.0 and the shared `node_modules` of this machine holds
26.15.3 (the file and `package.json` are the same as at the lane base); CI installs from the lock file.

ADR-009 note: no listed path is touched (renderer components for bars, one pure function, a changelog line).
User-facing surfaces: the changelog line only. The tips library, the Feature Guide knowledge (`app-knowledge.ts`) and the README
name the context bar and the rate-limit meters but say nothing of how they move, so nothing else changes.

Left for later PRs of the lane and other lanes: the title bar (its statuses are STAT40's), the tab row and the Copilot bars (beta.41). The card's
effects are read again (see Run): the candidate's take 1.2 and 6.1 points at 1 and 10 busy tabs (beta.39 18.0 and 58.7). What the window still
draws more than 2.1.2 is the terminal, and the guard still names the candidate in four counts (see Run, "What is left"): no throttle here.

Run (the CI proof of this branch). Two dispatches, each made once and never re-run (attempt 1 both), with the same inputs: `perf_measure`
true, `perf_builds` `2.1.2,2.1.3-beta.39,candidate`, `perf_parts` `probes,drawing`, `windows_installer` true, `windows_tests` true, `snap_e2e`
true. The figures are read from each run's own `stable-notes.md`, in the order 2.1.2, 2.1.3-beta.39, candidate. A count (frames, layouts, a
share of a trace) compares across legs and runs; a processor figure compares only with the other builds of its own leg of its own run. The plan's
figures from before this PR (71.9, 77.2 and 64.2) are drawing-leg figures, so the drawing section judges them, with the probes' counts beside
them (the plan wants those at 45 or fewer too).
- Run 50194253039, head 7e5cdf3c1 (the code of this PR is the same as at the branch's tip; since then only a comment of
  `meterWidth.ts`, the perf harness and the fragments changed). Its probes leg, its drawing leg and its table job succeeded (the table job
  ended 03:51:54Z). Outside the perf legs: Build and native tests, the four Windows test parts on windows-2025 and on windows-11-arm, the
  test installer and its install and update jobs, and Changelog in sync all succeeded; `window-motion.spec.ts` passed 2 of 2 in the Snap e2e
  job ("every test ran once and passed"). The same job failed in `snap-windows.spec.ts` (D7 FORCED FAILURE run 1: Electron closed under
  the test), a spec this lane does not touch: the beta.40 aggregate's run 50198073622 fails the same job on another of that spec's tests (D2
  RECTANGLE run 1); so the run as a whole is red on that one job.
- Run 50208889605, head 204e036f9 (the tip of this branch): every job that ran succeeded, the probes leg (ended 05:35:11Z), the drawing leg
  (ended 05:22:26Z), the table job (ended 05:35:46Z) and the Snap e2e job (windows-2025) included. The probes leg took about 185 minutes and the drawing leg about 173.

Run 50194253039, head 7e5cdf3c1.

How often the window draws (the probes leg, on an AMD EPYC 7763; two runs of each build, 12 pairs judged, none unread), 2.1.2, 2.1.3-beta.39, candidate:

| Figure | 2.1.2 | 2.1.3-beta.39 | candidate |
| --- | ---: | ---: | ---: |
| frames made a second, 1 working tab | 31.9 | 64.0 | 38.8 |
| frames drawn a second, 1 working tab | 31.9 | 62.1 | 38.7 |
| layouts a second, 1 working tab | 31.2 | 70.9 | 37.2 |
| frames made a second, 10 working tabs | 62.7 | 63.6 | 45.4 |
| frames drawn a second, 10 working tabs | 31.6 | 63.6 | 36.2 |
| layouts a second, 10 working tabs | 40.0 | 77.9 | 42.1 |

The guard line, as printed:

> **Draws more than 2.1.2:** 2.1.3-beta.39, frames the window makes a second, 1 working tab: 64.0 against 31.9; candidate, frames the window makes a second, 1 working tab: 38.8 against 31.9; 2.1.3-beta.39, frames the window draws a second, 1 working tab: 62.1 against 31.9; candidate, frames the window draws a second, 1 working tab: 38.7 against 31.9; 2.1.3-beta.39, layouts a second, 1 working tab: 70.9 against 31.2; candidate, layouts a second, 1 working tab: 37.2 against 31.2; 2.1.3-beta.39, frames the window draws a second, 10 working tabs: 63.6 against 31.6; candidate, frames the window draws a second, 10 working tabs: 36.2 against 31.6; 2.1.3-beta.39, layouts a second, 10 working tabs: 77.9 against 40.0. The drawing part (`perf_parts: drawing`) says what asks for it.

What draws the window (the drawing leg, one run of each build, on an AMD EPYC 9V74; the processor in percent of one core, which compares only inside this table), 2.1.2, 2.1.3-beta.39, candidate:

| Figure | 2.1.2 | 2.1.3-beta.39 | candidate |
| --- | ---: | ---: | ---: |
| window and GPU process, 1 busy tab | 45.6 | 69.2 | 57.4 |
| layouts a second, 1 busy tab | 31.0 | 72.0 | 37.8 |
| frames made a second, 1 busy tab | 31.8 | 64.2 | 38.8 |
| window and GPU process, 10 busy tabs | 71.7 | 135.2 | 81.1 |
| layouts a second, 10 busy tabs | 36.0 | 76.8 | 39.8 |
| frames made a second, 10 busy tabs | 55.5 | 64.1 | 48.9 |
| width transition on context-meter-fill, share of the 10 s trace, 1 busy tab | 5 % | 97 % | 5 % |
| width transitions started a second, 1 busy tab | 0.10 | 2.00 | 0.10 |
| width transition on context-meter-fill, share of the 10 s trace, 10 busy tabs | 25 % | 100 % | 23 % |
| width transitions started a second, 10 busy tabs | 0.50 | 20.10 | 0.50 |

Points of the window and GPU process taken when a part is put away in the running window (1 busy tab, then 10; the spread of the two readings beside it in brackets; "within" is no more than the spread, "over" is more than it), 2.1.2, 2.1.3-beta.39, candidate:

| Part put away | 2.1.2 | 2.1.3-beta.39 | candidate |
| --- | ---: | ---: | ---: |
| meters by whole percent (the whole-meters switch) | -0.6 (2.8, within) and 0.1 (0.6, within) | 7.5 (2.2, over) and 52.9 (1.7, over) | 1.5 (2.9, within) and -3.8 (5.1, within) |
| the cards' effects (shadows, filters, blends, masks) | 1.5 (1.0, over) and 1.6 (2.2, within) | 18.0 (2.0, over) and 58.7 (1.3, over) | 1.2 (0.6, over) and 6.1 (0.0, over) |
| the sidebar | 0.7 (1.8, within) and 8.4 (11.5, within) | 9.9 (2.4, over) and 58.9 (4.5, over) | 2.5 (0.4, over) and 2.6 (0.4, over) |
| the terminal | 42.3 (0.9, over) and 54.7 (8.1, over) | 44.2 (1.4, over) and 57.0 (0.5, over) | 52.1 (1.5, over) and 62.5 (0.4, over) |

Run 50208889605, head 204e036f9.

How often the window draws (the probes leg, on an AMD EPYC 7763; two runs of each build, 12 pairs judged, none unread), 2.1.2, 2.1.3-beta.39, candidate:

| Figure | 2.1.2 | 2.1.3-beta.39 | candidate |
| --- | ---: | ---: | ---: |
| frames made a second, 1 working tab | 32.0 | 64.0 | 38.8 |
| frames drawn a second, 1 working tab | 32.0 | 62.5 | 38.7 |
| layouts a second, 1 working tab | 31.4 | 70.8 | 37.4 |
| frames made a second, 10 working tabs | 62.7 | 64.0 | 46.5 |
| frames drawn a second, 10 working tabs | 31.3 | 64.1 | 36.5 |
| layouts a second, 10 working tabs | 39.6 | 77.3 | 41.7 |

The guard line, as printed:

> **Draws more than 2.1.2:** 2.1.3-beta.39, frames the window makes a second, 1 working tab: 64.0 against 32.0; candidate, frames the window makes a second, 1 working tab: 38.8 against 32.0; 2.1.3-beta.39, frames the window draws a second, 1 working tab: 62.5 against 32.0; candidate, frames the window draws a second, 1 working tab: 38.7 against 32.0; 2.1.3-beta.39, layouts a second, 1 working tab: 70.8 against 31.4; candidate, layouts a second, 1 working tab: 37.4 against 31.4; 2.1.3-beta.39, frames the window draws a second, 10 working tabs: 64.1 against 31.3; candidate, frames the window draws a second, 10 working tabs: 36.5 against 31.3; 2.1.3-beta.39, layouts a second, 10 working tabs: 77.3 against 39.6. The drawing part (`perf_parts: drawing`) says what asks for it.

What draws the window (the drawing leg, one run of each build, on an AMD EPYC 7763; the processor in percent of one core, which compares only inside this table), 2.1.2, 2.1.3-beta.39, candidate:

| Figure | 2.1.2 | 2.1.3-beta.39 | candidate |
| --- | ---: | ---: | ---: |
| window and GPU process, 1 busy tab | 47.2 | 68.9 | 60.2 |
| layouts a second, 1 busy tab | 30.9 | 71.1 | 37.2 |
| frames made a second, 1 busy tab | 31.4 | 64.1 | 38.0 |
| window and GPU process, 10 busy tabs | 74.0 | 139.9 | 83.5 |
| layouts a second, 10 busy tabs | 35.3 | 76.4 | 39.7 |
| frames made a second, 10 busy tabs | 62.2 | 64.2 | 49.2 |
| width transition on context-meter-fill, share of the 10 s trace, 1 busy tab | 5 % | 97 % | 5 % |
| width transitions started a second, 1 busy tab | 0.10 | 2.00 | 0.10 |
| width transition on context-meter-fill, share of the 10 s trace, 10 busy tabs | 25 % | 99 % | 19 % |
| width transitions started a second, 10 busy tabs | 0.50 | 20.00 | 0.40 |

Points of the window and GPU process taken when a part is put away in the running window (1 busy tab, then 10; the spread of the two readings beside it in brackets; "within" is no more than the spread, "over" is more than it), 2.1.2, 2.1.3-beta.39, candidate:

| Part put away | 2.1.2 | 2.1.3-beta.39 | candidate |
| --- | ---: | ---: | ---: |
| meters by whole percent (the whole-meters switch) | 3.6 (7.0, within) and -0.2 (0.3, within) | 5.4 (6.1, within) and 55.3 (0.2, over) | 5.4 (12.4, within) and -0.4 (2.2, within) |
| the cards' effects (shadows, filters, blends, masks) | 1.3 (0.2, over) and -0.2 (0.4, within) | 19.0 (0.5, over) and 60.7 (1.0, over) | 2.7 (1.1, over) and 8.8 (2.3, over) |
| the sidebar | 0.6 (0.1, within) and 4.9 (0.8, over) | 9.0 (0.0, over) and 59.6 (3.3, over) | 1.0 (1.2, within) and 6.5 (0.4, over) |
| the terminal | 42.6 (0.9, over) and 50.0 (0.8, over) | 43.3 (1.2, over) and 63.0 (2.0, over) | 54.4 (1.6, over) and 64.9 (1.0, over) |

Read against what the figures were to show (the list under "What the figures must show after this PR"). Run 50208889605, on the tip, drawing leg
then probes leg: layouts a second at 1 and 10 busy tabs 37.2 and 39.7 (probes 37.4 and 41.7 working tabs), all 45 or fewer (beta.39 of the same run 71.1
and 76.4); frames made a second at 1 busy tab 38.0 (probes 38.8), 45 or fewer (beta.39 64.1); the width transition on `context-meter-fill` ran
19 % of the 10 s trace at 10 busy tabs, under 30 % (beta.39 99 %, 2.1.2 25 %), and started 0.40 times a second against 0.50 in 2.1.2; the
whole-meters switch took no more than the spread at both counts (5.4 against 12.4, and -0.4 against 2.2). Run 50194253039 reads the same: 37.8 and
39.8 layouts, 38.8 frames made at 1 busy tab, 23 %, and the whole-meters switch within its spread (1.5 against 2.9, -3.8 against 5.1). Neither run has
a "Not complete" line, and "Not read" is said only of the tab row in 2.1.2, which has none. The two shares of the trace (23 % and 19 %) were counted before a transition
that was already running when the trace began was counted from the trace's first event (the fix after this merge, scripts/perf/lib/drawing.cjs
`animationsOf`): they read at most 5 points low, so at most 28 % and 24 %, still under 30 %, and 2.1.2 is counted the same way.

What is left (no throttle and no code change here). The guard still names the candidate, in four counts: run 50194253039, frames made at 1 working tab
38.8 against 31.9, frames drawn at 1 working tab 38.7 against 31.9, layouts at 1 working tab 37.2 against 31.2 and frames drawn at 10 working tabs 36.2
against 31.6; run 50208889605, 38.8 against 32.0, 38.7 against 32.0, 37.4 against 31.4 and 36.5 against 31.3 (in both runs it names beta.39 in five
counts). The plan asked for this to be reported as read, not for a clean line. What the candidate still draws more than 2.1.2 for is the terminal
(drawing leg; the first figure of each pair is run 50194253039 and the second run 50208889605):
- At 1 busy tab the terminal is the only node that asked for a layout: 37.0 and 37.7 a second against 31.7 and 30.7 in 2.1.2. Putting away the
  meters, motion, effects, sidebar, title bar, tab row or strip leaves the layouts a second at 37.0 to 38.2 and 36.7 to 37.8; hiding the terminal
  leaves 0.8 and 0.8.
- Hiding the terminal takes 52.1 points at 1 busy tab and 62.5 at 10 in the candidate against 42.3 and 54.7 in 2.1.2 (run 50208889605: 54.4 and 64.9
  against 42.6 and 50.0). In run 50194253039 that difference, 9.8 and 7.8 points, is most of the gap between the candidate and 2.1.2 in the window
  and GPU process as it is, 11.8 and 9.4.
- beta.39 reads the same once its meters are held whole (39.6 layouts a second at 1 busy tab, run 50194253039), so this is older than this PR and
  this PR did not cause it.
- The PR 1 fragment ruled the terminal's extra pieces of output out ("xterm draws once a frame however many arrive"). That was read while the
  meters drew a frame on every refresh, when the terminal had a part in about 30 layouts a second in both builds, and it does not hold as written
  once the meters are whole. These runs do not count the pieces of output either, so they do not prove them the cause: they are open again.
- The causes table of a drawing run comes from a second trace of 3 s, not the 10 s trace whose transition share is given above. In the candidate's 3 s
  trace at 10 busy tabs a transition ran 34 % of the time (0.67 starts a second; 2.1.2's 3 s trace held none), so `span.meter-fill
  [context-meter-fill]: Style changed` reads 30.0 layouts a second (18.0 alone) in run 50194253039 and 21.7 (15.7 alone) in run 50208889605: a
  reading of those 3 s, not of the 10 s traces' 23 % and 19 %. In the 10 s traces the width transitions start as often as in 2.1.2 (0.50 and 0.40
  against 0.50 at 10 busy tabs) and the whole-meters switch takes no more than the spread, so this PR left nothing behind. The table now says in a line
  of its own which trace it comes from (the fix after this merge).
- Hand-on to the optimisation lane (OPT40 PR 5, the terminal's output): it is judged by frames made and layouts a second at 1 busy tab (38.8 and 37.2
  in run 50194253039, 31.9 and 31.2 in 2.1.2), not by "nothing moves", and its own dispatch counts the pieces of output a second.
Nothing here says the candidate draws less than, or as little as, 2.1.2: it draws more than it by the counts above. Each run's figures are one
runner's.
