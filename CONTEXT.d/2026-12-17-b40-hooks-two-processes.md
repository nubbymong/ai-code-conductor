## 2026-12-17 -- HOOK40 PR 1 (OPT40 PR 8): a hook event of a held Claude Code session starts the helper itself, two processes on Windows instead of four

**What changed.** The settings file of a held Claude Code session (`switchHooksToHelper`, local and
on a host) now names the helper's hook mode as a program and its arguments (`command` = the
helper, `args` = `hook --store <store> --session <id>`, no shell) when the Claude Code the tab will
run is known to be at least `HOOK_ARGS_MIN_CLAUDE` (2.1.278: the larger of 2.1.139, from which Claude Code starts such an entry itself,
and the oldest Claude Code the app has proved). Claude Code 2.1.139 and later start such an entry themselves;
on Windows that takes a hook event from four processes (Git's launcher, Git's bash, the helper, its
console host) to two, and on macOS and Linux from two to one. Anything else keeps the command string
byte for byte: a Claude Code the app has not read yet, one that does not read as a version, an older one,
and a container tab (its Claude Code is the container's own). A Claude Code before 2.1.139 does not know
`args`: it would start the helper with no mode, which ends with 1, so its events would be lost (a helper from
before beta.40 ends with 2, which refuses every tool call), and the program form is written only for a version known to be at least that floor (`HOOK_ARGS_MIN_CLAUDE`,
`helper-hook-commands.ts`; `compareVersions` counts a text that is no version as older than all).
The status line command and the other provider's hook path are not touched.

**Where the version comes from.** Local tab: `peekClaudeCliVersion()`, the cache the boot and on-demand
`--version` probes fill, read at once and never waited for; main hands it to the helper wiring
(`setClaudeVersionSource`, `index.ts`) because the harness-outside-packages ratchet (WP1 R8) refuses a
new importer of `claude-cli-version.ts`. Unknown at a launch: the shell form and one log line a run
(`[session-helper] hook events start through a shell: the version of Claude Code is not known ...`).
Host tab: the version in the host's own record (`RemoteMachineRecord.claudeVersion`, the last Check's
read), never a question to the host at launch. The manager asks at each launch and the writer is given
what it asked.

**Boot clean-up.** `runsHelperHookModeFor` (boot-cleanup.ts) reads both forms: the command string as
before, and a program named `aicc-helper` (`.exe`) with exactly the five `args` of the hook mode and the
holder's id. A user's own command with other arguments, or another program with the same words, is not it.

**ADR-009.** PR 1 touches the argument building for a process start: YES, the program and arguments
of the app's own hook command in the settings file, local and on hosts, and it removes a shell from that
path (no quoting of the helper's path, the store or the session id is left to a shell, so none can
be misread by one). Checks kept: `launcherPath` on the helper's path and the store, the helper's session
id pattern, both forms null (the session keeps its hooks on the gateway) where they fail. A beta skips the
adversarial pass; this is the list of what it would be run on. The fix round adds no security-sensitive path: the manager's count of
launches is a counter and a log line with no path, store or session in it; the hand-over check, the recorder's print for a prompt and the stand-in model's `watch`
are CI test code that never ships; the report and harness changes start nothing.

**Red evidence (how each test failed before the code).** `session-hooks-helper-block.test.ts` 6 then 8
failed (`HOOK_ARGS_MIN_CLAUDE` undefined, `helperHookEntry is not a function`, the program form's deep
equal); `boot-cleanup-own-files.test.ts` 3 failed; `session-helper-manager.test.ts` 8 failed (193 of 201
passed); `session-helper-app-wiring.test.ts` 2 failed (34 passed); `windows-provider-launch.test.ts` 5
failed (20 passed); `hook-program-lib.test.ts` could not import its module; the harness
`perf-fake-claude.test.ts` 16 failed against the old stand-in (2 baseline rows that move, 14 new);
`perf-plan.test.ts` 15, `perf-report.test.ts` 11 failed and `perf-hook-pairs.test.ts` had no module
against the old scripts. The real Claude Code case (`claude-cli-conformance.test.ts`, "at the floor and
later: a hook entry of a program and its arguments is started by the CLI itself, with the arguments as written and no shell between"; it was titled "2.1.139 and later: ..." when this was run) with
`conformance_prove_red` went red in 6 of 6 legs (minimum and newest, Windows, macOS, Linux), each
naming `the hook program form (prove red)`; without it all 6 legs are green: the CLI started the
program, parent the CLI's own pid, the arguments as written, for SessionStart, UserPromptSubmit,
PreToolUse, PostToolUse and Stop. Fix round, red before green: `perf-hook-pairs.test.ts` 4 failed (no `waitsOf`), then 1 failed (Defender's live state); `perf-plan.test.ts` 1 failed (no `newRunRec`);
`perf-report.test.ts` 6 failed (the label's fixed ten, the 0.54 fallback, the two contradicting sentences, the waits); `perf-fake-claude.test.ts` 1 failed (the two exports);
`session-helper-manager.test.ts` 2 failed (the count lines; 203 of 205 passed); `hook-handover-lib.test.ts` could not import its module. With the run record's `hooks` taken out again, `perf-plan.test.ts`
and `perf-report.test.ts` go red in 4 tests; with the boot sweep stopping at the first hook it finds, one of the new mixed-form tests goes red.
The first Windows dispatch of that case failed (the stand-in's Read
tool did not run because the run folder had its 8.3 short name); fixed by using the long name.
A second finding of the CI: the Rust stand-in CLI (`aicc-fake-cli`, announces 2.1.332) ran only the
command string through the shell, so a held tab's SessionStart hook ended 127 on windows-x64
(`remote-app-machine.spec.ts` direct start, held); the stand-in now starts an entry with `args` as a
program with no shell (record launcher `program`), as the real CLI does.

**MOVES (baseline tests whose assertions changed).**
- `tests/unit/scripts/perf-fake-claude.test.ts`: the row that reads the command the app writes now also
  expects `form: 'shell'`; the row that started the helper once for each event with no shell now starts the
  shell form through the shell, as Claude Code does (`bash -c` on Windows, `sh -c` elsewhere), four
  processes on Windows where the stand-in started two.
- `tests/unit/scripts/perf-plan.test.ts`: the probes plan's run list gains `hooks-n10` before `starts`.
- `tests/unit/scripts/perf-report.test.ts`: the stable table has ten rows, the two hook rows after the
  processor rows.
- Fix round (review of this PR): `perf-report.test.ts` "says that no processor cell holds the cost of a hook event ..." now says "no probes or day processor cell" and pins where the cost is (the two hook rows), its old wording
  contradicting the rows beside it; `perf-hook-pairs.test.ts` drops the unused `meanWaitMs` test for the `waitsOf` ones and its `machine-cpu.ps1` test reads Defender's live state first; `perf-fake-claude.test.ts` reads a file's first
  target through a helper of its own (`hookTargets` in file order), the single-target reader being gone from the stand-in's exports (the 20 call sites changed their callee, no assertion moved).
- None of the nine entries' shape rows in `session-hooks-writer.test.ts`, `boot-cleanup.test.ts` and
  `session-hooks-writer-secret-mode.test.ts` moved: with no version given the writer is the shell form,
  byte for byte. `tests/fixtures/claude-local-launch-characterisation.json` is unchanged. (Those suites
  and `claude-cli-conformance.test.ts` are host quarantine: not run locally, run in CI.)

**Defaults taken.** Loopback port: yes, on this computer only; PR 1 needs no port. The brief's rule
"an installed pin wins" does not apply: a pin is not used by any launch since 2.1.1-beta.3, and where one
exists is the SSH radius (not touched); a cached older version errs to the safe shell form. The version of a
host is its record's, so a host whose Claude Code was downgraded after its last Check would get a
program form it cannot read: the Check refreshes the record. The local side has the same window:
`peekClaudeCliVersion` keeps the version it first read for the whole run (`ensureClaudeCliVersion` returns
at once when it holds one), so a Claude Code downgraded below 2.1.139 while the app runs (after the run read 2.1.278 or later) gets a held tab the
program form from a CLI that does not know `args`. The events are then lost and no tool call is refused: the helper
started with no mode ends with 1 (it ended with 2 until this beta), and on Windows the path fails in bash with 127. The
version is also read only from Claude Code's own line of `--version` (`parseClaudeCliVersion`), so a version another
program printed first is not taken for it, and a text with no such line is a version not known: the shell form.
That strict reading is this computer's only. Another machine's version comes from that machine's record, which
`parseClaudeVersion` (`src/main/providers/claude/discovery.ts`) fills more loosely: it takes any version number the
text starts with, whether or not `(Claude Code)` follows it.
**Decided at the merge (the orchestrator):** `HOOK_ARGS_MIN_CLAUDE` is the larger of 2.1.139 and the app's
proved minimum (`CLAUDE_MIN_MANAGED_CLI_VERSION`, 2.1.278: the app's preflight blocks versions under it and the
real CLI is run in CI at 2.1.278 and at the newest only), so a Claude Code between the two, which knows `args` by
its documentation and which the app has not proved, gets the shell form. The value is written out in
`helper-hook-commands.ts`, not imported: the WP1 boundaries refuse the import (R4, a new deep import into the Claude
package; R2, Codex's hook path reaches that file, so Codex would then reach the Claude package), so
`session-hooks-helper-block.test.ts` pins it to the larger of the two, and a raise of the app's minimum fails that test
until the constant follows. Red first: that pin and the new test of a version between the two (2.1.139 to 2.1.277)
failed against 2.1.139 and went green with 2.1.278; the tests that wrote the program form with 2.1.139 now use the
floor. The downgrade window above is unchanged (the version is read once a run). No other case reaches the program form from a CLI that cannot read it: no launch uses a
legacy pin (`pinnedCli` is never set), an unread or unparseable version gets the shell form, and a container
tab's record has no version. `RemoteLaunchMachine` is left alone: the
launch takes the record's two fields through a local intersection type. The hooks window of the pairs is the
probes' own, not twice it, so a probes run stays inside the 40 minutes the CI leg gives it
(`ci-measure.cjs` is not changed). The machine reading is the system's idle, kernel and user time, not idle
cycles (cycles need the clock rate; the per-process sampler's cycle rate is its own). The hook rows are
Windows only (machine-cpu.ps1).

**User-facing sweep.** Changelog (What's New and CHANGELOG.md): added. `app-knowledge.ts`, tips, the tour
and the README screenshots need nothing: no screen, no setting and no workaround is added.

**Left for PR 2 and PR 3.** The process start itself: each event still starts the helper once (two
processes on Windows, one elsewhere). A Claude Code before 2.1.278 and one the app has not read yet keep the shell form
(four processes an event on Windows, two elsewhere); a container tab keeps it too (its Claude Code is the container's own,
in Linux: a shell and the helper, two). Tabs restored at the app's start, before the boot `--version` probe has answered,
are the usual case of "not read yet": each keeps the shell form for its whole life, so the gain is cut by as many tabs as
were launched in that gap. The manager now counts them (`claudeVersionFor`): one line when the version is read says
how many launches before it went through a shell, and a run that never reads it says the count at the 10th, 100th, ... launch.
PR 1 does not move an event off the process start and adds no port; the cost per event is read by the hooks off/on pairs of the
probes (below), which is where PR 2 and PR 3 are judged.

**Measured: run 50149882376 (head 1a1ff14d3), three builds: 2.1.2, 2.1.3-beta.39 and this candidate.** Each build ran
two probes runs and one day on windows-2025 runners, in one dispatch; the probes of the three builds ran on one processor
type (AMD EPYC 7763, 2445 MHz, 4 logical CPUs), so their processor figures compare with each other and with nothing from another
dispatch. Defender's setting read off (the run's reading was the setting, `Get-MpPreference`; its live state was not read) in every hooks window; with Defender's live check off, the per-event costs here read lower than on a user's PC (P16 put Defender at about 20 ms an event), and the GO verdict below holds either way, since Defender only adds cost. The stable table's rows are starred: the spread of each is a quarter
of its mean or more, so they are readings, not figures to quote in public text. Every number below is from that run's files
(the stable notes, each folder's `report.json`, the hooks windows' `machine-cpu`, `samples` and `window` files, the day's start trace).

*The day's start trace: what each event starts under the app* (ten working tabs, the day's load of 2 hook events a second a tab, minute 30 to the end).

| Build | Processes started in the day | By name | Per helper start | Helper starts a second | Hook events reaching the window a second |
| :-- | --: | :-- | --: | --: | --: |
| 2.1.2 (http hooks) | none | none | - | 0.0 | 20.0 |
| 2.1.3-beta.39 (shell form) | 163,046 | bash.exe 81,317, conhost.exe 40,872, aicc-helper.exe 40,852 | 3.99 | 7.7 | 16.7 |
| candidate (program form) | 124,743 | conhost.exe 62,337, aicc-helper.exe 62,404 | 2.00 | 11.7 | 19.8 |

Per event it is four processes in beta.39 (two bash.exe, the helper and its console host) and two in the candidate (the helper and its console host), no bash.exe at
all: the by-name ratios hold (bash.exe 1.99 and conhost.exe 1.00 for each helper start in beta.39, conhost.exe 1.00 in the candidate), and ten long-lived parent processes
(about 10,000 helper starts each, 98 from one other) started every helper in the candidate's day trace: the ten stand-in CLIs started the helper directly, with no bash between. **The hourly counts are lower bounds**, not counts: the start trace read only 46 % (beta.39: 7.7 helper starts a second
against 16.7 events a second that reached the window) and 59 % (candidate: 11.7 against 19.8) of the starts the events must have made, so "109,905" and "84,105" an hour
are floors, and the ratio between them is not the saving (the true saving is the per-event 4 to 2). The first reading of this paragraph explained the hour falling by less than half by the
candidate carrying more events; that was wrong, the trace's loss is the larger part of it. Why fewer events reached the window with the shell form (16.7 against 19.8 a second) is not read: the stand-in
drops an event that finds eight of its helper processes running, and the day's report does not print the drops (an inference, kept as one).

*The hooks off/on pairs: what an event costs the whole machine* (ten working tabs at 0.54 hook events a second each, about 52 s windows, four pairs a build: two a probes run, the second pair turned round).
The stand-ins sent 5.34 to 5.49 events a second in every on window of every build, so the builds are compared at one rate.

| Build | Pair 1 (probes 1) | Pair 2 | Pair 3 (probes 2) | Pair 4 | Mean, processor seconds an hour | Spread | Milliseconds an event |
| :-- | --: | --: | --: | --: | --: | --: | --: |
| 2.1.2 (http, 3 ms median wait) | 32 | -120 | 129 | 160 | 50 | 280 | 2.6 |
| 2.1.3-beta.39 (shell form) | 3303 | 3060 | 2150 | 2124 | 2659 | 1179 | 137.2 |
| candidate (program form) | 409 | 1166 | 1051 | 319 | 737 | 847 | 37.4 |

Every candidate pair (the largest 1166) is below every beta.39 pair (the smallest 2124), and the candidate's milliseconds an event are 27 % of beta.39's: the plan's target for PR 1 (at most half) is met on this runner.
The machine's busy time rose by 0.47 to 0.57 cores from short-lived processes (those no sampler sees: the machine's rise less the long-lived processes' own) in beta.39, 0.14 to 0.20 in the candidate and about 0 (-0.07 to +0.04) in 2.1.2.
The wait of an event at the stand-in CLI, from the start of its hook process to its end, middle and 95th percentile (read from the on windows' own records, which `waitsOf` now reads for every later run):
2.1.2 3 and 5 ms (676 events a probes run), beta.39 112 and 203 ms then 107 and 196 ms, candidate 34 and 63 ms then 33 and 53 ms (about 700 events a run each): PR 1 takes the wait of an event to a third of beta.39's here. The plan's
7.5 figure for PR 3 (under 5 ms) is judged against this.

*The app's processor with the hook events' processes costed (percent of one core; the probes' cell holds no hook event, the hooks row holds what the events cost the whole machine, so the two add).*

| Build | Processor with 10 working tabs (the probes' cell) | Hook events costed (hooks row, 0.54 a second a tab, / 36) | Both | More than 2.1.2 | Of that, the hook events (less 2.1.2's own 1.4) | Not the hook events |
| :-- | --: | --: | --: | --: | --: | --: |
| 2.1.2 | 101.3 (spread 9.0) | 1.4 | 102.7 | - | - | - |
| 2.1.3-beta.39 | 169.0 (spread 1.1) | 73.9 | 242.9 | +140.2 | 72.5 (52 %) | 67.7 |
| candidate | 167.1 (spread 7.7) | 20.5 | 187.6 | +84.9 | 19.1 (22 %) | 65.8 |

**So the hook events' processes explain about half of beta.39's gap to 2.1.2 (72 of 140 points) and about a fifth of the candidate's (19 of 85). They do not explain it.** About 66 to 68 points of one core
remain in both builds, equally, at the probes' load, which sends no hook event: this is not the hook route. From the probes' per-process table at 10 working tabs (mean of the two runs; the 2.1.2 window of probes 1 is the
app's own figure, not cycle counts, marked `a`): the app's window (renderer) 65.1 in 2.1.2, 109.3 in beta.39 and 108.8 in the candidate (+44); the graphics process 14.8, 33.4 and 33.1 (+18); the session helper's
holder 4.0 and 3.9 (2.1.2 has none); main 20.0, 21.5 and 20.4 (+0 to +1.5). That is the window and the graphics process, about +62 of the 66 to 68. It is **open point A** below, not fixed here.

**GO line.** The line for PR 2 and PR 3 is 72 processor seconds an hour (2 % of one core) at ten tabs and 0.54 hook events a second a tab: at or under it, stop and close the lane.
The candidate reads 737 (every pair 319 or more), over the line by a factor of four to sixteen on any pair taken (ten on the mean): **GO for PR 2 and PR 3.** (The estimate in the brief was about 410.)

**Open points from the measurement (named, not fixed here).**
- A. The window and graphics gap at ten working tabs with no hook event: about +62 points of one core over 2.1.2, equal in beta.39 and the candidate (so not from the hook route). Not read further here; it needs its own lane (a per-process comparison of 2.1.2 against beta.39 at the probes' load). Cause and fix since, in that lane: DRAW40 found the sidebar meters' transitions restarting on every status line, and its PR 2 makes them move by whole percents, building on `perf/b40-meter-whole-percent`; the figure for it is DRAW40's to publish, not this fragment's.
- B. In beta.39 the window process rose with the hook events on in all four pairs (+0.08 to +0.24 cores, and the other Electron processes +0.05 to +0.15); in 2.1.2 the window read -0.04 to +0.04 (the other Electron processes -0.01 to +0.07) and in the candidate -0.07 to +0.20 with mixed signs (the others -0.02 to +0.03). Whether the window does extra work for each hook event in beta.39 (what `hooks:event` costs it), and why the candidate does not show it, is not read.
- C. The start trace under-counts (above), so the day's "processes started an hour" is a floor. A trace that does not lose events (or the stand-in's own count of the processes it started) is needed before that row is quoted as a count.
- D. The 2.1.2 probes 1 window at 10 working tabs holds the app's own figure, not cycle counts (`a`); its spread (9.0) is the largest of the three builds'.

**The reading in this fragment is of run 50149882376 at head 1a1ff14d3, before the fix round's report changes (the label "an hook event", the missing rate, the notes' sentences); the round's changes
change no number and no code the run measured.**

**What the fix round (independent review of this PR) changed.**
- The report: the run record carries the hooks rate (`newRunRec`; the report read "?" and the notes fell back to a literal 0.54), the notes' sentences say what is true now (the shell form goes through the shell; the two hook rows
  cost the events; no probes or day cell does), the rows' label names the working tabs of the run, the waits of an event at the CLI are read from the on windows (`waitsOf`), Defender's state is read from its live check, and two unused exports of the stand-in
  (`hookTarget`, `isBusyMode`) and the unused mean wait are gone.
- The manager counts the launches that went to the shell form for want of a version (above).
- Promise P8 on the new route: the real-CLI case now has the program print, for a prompt only, the one line the hook mode prints to hand decisions over, and the stand-in model says whether it reached the model
  (`tests/integration/hook-handover-lib.ts`; the stand-in's `watch` option, test-only code). In a prove-red dispatch the program prints nothing and the check goes red naming itself.
- The boot sweep's tests write a file with both forms.
- `HOOK_ARGS_MIN_CLAUDE` was not changed by the fix round (a constant the plan names); it was changed at the merge, by the orchestrator's decision (see the defaults). A start of the helper with no mode ends with 1 instead of 2 since the fixes of the release's review.

**What the merge changed (the recheck's findings and the orchestrator's rulings).**
- `HOOK_ARGS_MIN_CLAUDE` is 2.1.278, the larger of 2.1.139 and the app's proved minimum (see the defaults); the What's New line and `CHANGELOG.md` say 2.1.278.
- The folder report's heading says `hook events at a rate that was not read` where the run record has no rate (it printed `?`; only a record from before `newRunRec` reaches it). The manager's count lines say the launches were `written without the program form`: the count is of the launches asked while the version was not known, so one whose switch was then refused, and which stayed on the gateway, is in it too.
- Defender's live check: the reading above now says the per-event costs read lower than on a user's PC where it is off (the recheck's finding).
- Open point A has its cause and its fix (DRAW40, above).
- DRAW40 PR 1 (the drawing part of the measurement: `scripts/perf` `run-matrix.cjs`, `report.cjs`, `README.md` and `lib/probes.cjs`) is not in this branch yet. It merges later with its PR 2 and resolves against this lane's changes to the same files then; nothing of it was taken here.

**CI at the tip (ee43541b3), which run to read.** Run 50198965632 is the full plan the orchestrator dispatched on the tip (windows_tests, remote_helper_e2e, perf_measure and claude_rc_version 2.1.352): green in every job that ran (35 passed, 21 skipped by the workflow's own conditions, none failed): Test parts 1 to 4 on windows-2025 and on windows-11-arm, Build and native tests on both, Remote helper e2e on all six systems, Claude Code CLI minimum and rc on Windows, macOS and Linux, Codex CLI minimum and pinned, Changelog in sync, and the Perf measure plan, day legs, probes leg and table. Its perf legs measured the two baseline builds only (2.1.2 and 2.1.3-beta.39: the plan's matrix names no candidate), so the tip's harness (`newRunRec`, `machine-cpu.ps1`) ran in the probes leg's four hooks-n10 runs (two builds, two rounds); the candidate's own figures are the reading of run 50149882376 below. Run 50195929745 is the tests alone (windows_tests and claude_rc_version 2.1.352) and is green. Run 50195998807 is the deliberate prove-red of the real-CLI case (all six legs red, by design) and is not a result: a reader that takes the newest run on the branch sees red.
