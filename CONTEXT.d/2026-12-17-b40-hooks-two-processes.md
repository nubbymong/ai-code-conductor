## 2026-12-17 -- HOOK40 PR 1 (OPT40 PR 8): a hook event of a held Claude Code session starts the helper itself, two processes on Windows instead of four

**What changed.** The settings file of a held Claude Code session (`switchHooksToHelper`, local and
on a host) now names the helper's hook mode as a program and its arguments (`command` = the
helper, `args` = `hook --store <store> --session <id>`, no shell) when the Claude Code the tab will
run is known to be 2.1.139 or later. Claude Code 2.1.139 and later start such an entry themselves;
on Windows that takes a hook event from four processes (Git's launcher, Git's bash, the helper, its
console host) to two, and on macOS and Linux from two to one. Anything else keeps the command string
byte for byte: a Claude Code the app has not read yet, one that does not read as a version, an older one,
and a container tab (its Claude Code is the container's own). A Claude Code before 2.1.139 does not know
`args`: it would start the helper with no mode, which exits 2 and refuses every tool call, so the program
form is written only for a version known to be at least 2.1.139 (`HOOK_ARGS_MIN_CLAUDE`,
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
adversarial pass; this is the list of what it would be run on.

**Red evidence (how each test failed before the code).** `session-hooks-helper-block.test.ts` 6 then 8
failed (`HOOK_ARGS_MIN_CLAUDE` undefined, `helperHookEntry is not a function`, the program form's deep
equal); `boot-cleanup-own-files.test.ts` 3 failed; `session-helper-manager.test.ts` 8 failed (193 of 201
passed); `session-helper-app-wiring.test.ts` 2 failed (34 passed); `windows-provider-launch.test.ts` 5
failed (20 passed); `hook-program-lib.test.ts` could not import its module; the harness
`perf-fake-claude.test.ts` 16 failed against the old stand-in (2 baseline rows that move, 14 new);
`perf-plan.test.ts` 15, `perf-report.test.ts` 11 failed and `perf-hook-pairs.test.ts` had no module
against the old scripts. The real Claude Code case (`claude-cli-conformance.test.ts`, "2.1.139 and
later: a hook entry of a program and its arguments is started by the CLI itself") with
`conformance_prove_red` went red in 6 of 6 legs (minimum and newest, Windows, macOS, Linux), each
naming `the hook program form (prove red)`; without it all 6 legs are green: the CLI started the
program, parent the CLI's own pid, the arguments as written, for SessionStart, UserPromptSubmit,
PreToolUse, PostToolUse and Stop. The first Windows dispatch of that case failed (the stand-in's Read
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
- None of the nine entries' shape rows in `session-hooks-writer.test.ts`, `boot-cleanup.test.ts` and
  `session-hooks-writer-secret-mode.test.ts` moved: with no version given the writer is the shell form,
  byte for byte. `tests/fixtures/claude-local-launch-characterisation.json` is unchanged. (Those suites
  and `claude-cli-conformance.test.ts` are host quarantine: not run locally, run in CI.)

**Defaults taken.** Loopback port: yes, on this computer only; PR 1 needs no port. The brief's rule
"an installed pin wins" does not apply: a pin is not used by any launch since 2.1.1-beta.3, and where one
exists is the SSH radius (not touched); a cached older version errs to the safe shell form. The version of a
host is its record's, so a host whose Claude Code was downgraded after its last Check would get a
program form it cannot read: the Check refreshes the record. `RemoteLaunchMachine` is left alone: the
launch takes the record's two fields through a local intersection type. The hooks window of the pairs is the
probes' own, not twice it, so a probes run stays inside the 40 minutes the CI leg gives it
(`ci-measure.cjs` is not changed). The machine reading is the system's idle, kernel and user time, not idle
cycles (cycles need the clock rate; the per-process sampler's cycle rate is its own). The hook rows are
Windows only (machine-cpu.ps1).

**User-facing sweep.** Changelog (What's New and CHANGELOG.md): added. `app-knowledge.ts`, tips, the tour
and the README screenshots need nothing: no screen, no setting and no workaround is added.

**Left for PR 2 and PR 3.** The process start itself: each event still starts the helper once (two
processes on Windows, one elsewhere) and a Claude Code before 2.1.139, one the app has not read yet and
a container tab still start four on Windows. PR 1 does not move an event off the process start and adds no
port; the cost per event is now read by the hooks off/on pairs of the probes (below), which is where PR 2
and PR 3 are judged.

**Measured, one dispatch (run 50149882376, head 1a1ff14d3, three builds: 2.1.2, 2.1.3-beta.39 and
this candidate, each a day of ten working tabs at the day's load of 2 hook events a second a tab, windows-2025
runners).** The day's start trace names what each hook event starts under the app:

| Build | Processes started in the day | By name | Per helper start | An hour | Hook events reaching the window a second |
| :-- | --: | :-- | --: | --: | --: |
| 2.1.2 (http hooks) | none | none | - | 0.0 | 20.0 |
| 2.1.3-beta.39 (shell form) | 163,046 | bash.exe 81,317, conhost.exe 40,872, aicc-helper.exe 40,852 | 3.99 | 109,905 | 16.7 |
| candidate (program form) | 124,743 | conhost.exe 62,337, aicc-helper.exe 62,404 | 2.00 | 84,105 | 19.8 |

So each event starts two processes where it started four (the shell form's two bash.exe, the helper and its
console host become the helper and its console host). The hour's count falls by less than half because the candidate
carries more events: 16.7 events a second reached the window with the shell form against 19.8 (the stand-in drops an
event that finds eight of its helper processes running, and the slower shell form meets that limit more often; an
inference, the day's report does not print the drops).

**The hooks off/on pairs (what an event costs the machine).** Added to the probes plan as the run `hooks-n10`
(README, "The hooks off/on pairs"); ran end to end in a quick dispatch (run 50164704432, 20 s windows,
2.1.2 and 2.1.3-beta.39 only, stamped "not to be quoted"): the stand-ins sent 5.4 events a second in the on
windows and none in the off windows (131 events in the 24 s of one on window against none in the off window),
Defender's live check was off, 4 logical CPUs; beta.39 read 2911 processor seconds an hour (spread 823,
148 ms an event) and 2.1.2 265 (spread 941, 13.5 ms an event), both starred as too noisy at that window
length. The full figures (60 s windows, two pairs a build, the candidate's column) come from the probes leg
of run 50149882376, which was still running when this was written: they are in that run's "Perf measure table"
job (stable-notes.md, rows "Processor seconds an hour for hook events" and "Milliseconds of processor a hook event
costs"). The reading that follows from them (the app's processor with the events' processes costed, build against
build, and whether the difference to 2.1.2 is explained) is not made here without them; a processor figure compares only with the
other builds of the same probes leg of the same dispatch.
