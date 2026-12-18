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

Left for later PRs of the lane and other lanes: the card's effects (the next drawing run says what they still cost), the
title bar (its statuses are STAT40's), the tab row and the output pieces, and the Copilot bars (beta.41).

Run (the CI proof of this branch). Every dispatch below has the same inputs: `perf_measure` true, `perf_builds`
`2.1.2,2.1.3-beta.39,candidate`, `perf_parts` `probes,drawing`, `windows_installer` true, `windows_tests` true, `snap_e2e` true.
- Run 50194253039, head 7e5cdf3c1 (the code of this PR is the same as at the branch's tip; since then only a comment of
  `meterWidth.ts`, the perf harness and the fragments changed). Outside the perf legs: Build and native tests, the four Windows
  test parts on windows-2025 and on windows-11-arm, the test installer and its install and update jobs, and Changelog in sync all
  succeeded; `window-motion.spec.ts` passed 2 of 2 in the Snap e2e job ("every test ran once and passed"). The same job failed
  in `snap-windows.spec.ts` (D7 FORCED FAILURE run 1: Electron closed under the test), a spec this lane does not touch: the beta.40
  aggregate's run 50198073622 fails the same job on another of that spec's tests (D2 RECTANGLE run 1). Its perf legs were still
  running when this was written (a probes leg is two rounds of every build, about 3 hours; the drawing leg about 70 minutes a
  build); GitHub serves no log of a running job.
- The run dispatched on this branch's last commit after the second review (its id and result are in the lane's report).
- The figures are NOT in this fragment yet: no perf figure of this PR has been read. They are read from the run's own
  `stable-notes.md` and drawing tables, not from this text: the candidate's and 2.1.2's rows of "How often the window draws", the
  guard line ("Draws more than 2.1.2" naming the candidate, or none), the share of the 10-tab trace in which the width
  transition on `context-meter-fill` ran (99 % before), and the "whole meters" switch row. If a figure does not move, that is a
  finding to report, not a reason to throttle anything. Until they are written here this PR is not to be merged
  (the second review's major finding).
