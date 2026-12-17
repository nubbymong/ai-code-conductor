## 2026-12-17 -- OPT40 PR 1: the performance proof runs in CI (beta.40)

What changed. `scripts/perf` (the installed-app harness, until now the Windows test VM
only) runs on a GitHub-hosted Windows runner and counts what the stable notes will
quote, side by side for 2.1.2, 2.1.3-beta.39 and a candidate. CI and scripts only: no
app code, no changelog line, no user-facing surface to sweep.

- Guard (`lib/guard.cjs`): a GitHub-hosted runner (`GITHUB_ACTIONS=true` and
  `RUNNER_ENVIRONMENT=github-hosted`) is accepted beside the Hyper-V test VM, still with
  `CCC_PERF_TEST_VM=1`; a desktop that sets one by mistake, a self-hosted runner, Linux
  and macOS are refused; each run's record says which kind of machine it was.
- Counted from outside, the same for every build (`lib/page-probes.cjs`, `lib/applog.cjs`,
  `lib/probes.cjs`): every file call of main by file name (synchronous = on its thread,
  callback and promise = not), the lines added to `app.log` an hour and their five
  commonest shapes, messages to the window a second by kind, the processes the app
  starts, and the window's and main's heap after a forced collection. A figure with no
  reading is "not measured", never 0.
- Stand-in CLI (`fake-claude.js`, `fake-mode.js`): `--load hooks=2` sends 6 KB hook
  events twice a second as the settings file it was started with (`--settings`) says: a
  POST to its loopback http hook (2.1.2), or one start of the helper's hook command with
  the event on stdin for a held session (beta.39 and after: `switchHooksToHelper` swaps the
  http hooks for it). Off by default and off when the file names neither.
- `run-matrix.cjs --day`: ten tabs for two hours (30 pieces of output, 2 status ticks and
  2 hook events a second each), read at 5 min, 30 min, the end, and after 10 min at rest;
  the key figure is the MB an hour from minute 30 to the end.
- `report.cjs --builds <a> <b> [<c>]` writes `stable-notes.md`: one column per build in the
  order given, each cell the mean of its runs with the spread (the day's one run), "not
  measured" where a build cannot give the cell, a spread of a quarter of the mean or more
  starred.
- `ci.yml`: dispatch input `perf_measure` (with `perf_builds`, `perf_parts`, `perf_quick`)
  starts `perf-plan`, `perf-measure` (one windows-2025 leg per build and part) and
  `perf-report`. The published 2.1.2 and 2.1.3-beta.39 installers are downloaded from this
  repository's releases and refused, and deleted, unless their SHA-256 is the pinned one in
  `scripts/perf/builds.json` (checked again just before the installer runs); the candidate
  is this run's own installer job's. Not a required check, nothing published.

Limits, written where the table is read. The runner draws terminals without a graphics
card, so the window's figures compare builds and are not those of a desktop; Windows only.
File calls are main's thread only (a worker thread's calls, a function taken from `fs`
before the probe was put in, a `FileHandle`'s own methods and `fs.watch` are not seen). The
day is one run: no spread. Hook events are sent as each build's own settings file says, so
2.1.2 and a held session of beta.39 and after carry the same 20 events a second at 10 tabs;
the second route costs a helper process start for each (counted under "Processes started an
hour"). The stand-in starts the helper directly where Claude Code goes through Git Bash, so
its processor cost is a little under the real one. The table says how many reached the window
and adds a "not like for like" line when a build got under half of the busiest one's.

What the first dispatch (quick, run 50031233490) found and fixed: the stand-in sent an empty
transcript_path, which 2.1.2 answers with a warning line on every event (72,000 lines an hour
that were the stand-in's, not the app's); the process-start watcher needed 29 of the 30 s it
had to arm on a loaded runner (now 150 s); `report.cjs --builds` did not make the folder of
`--out`. The harness opened 10 of 10 and 25 of 25 tabs by click in both builds, 2.1.2
included, so the stop rule (its words in one table, or new sessions instead of resumed ones)
did not come into play.

For the pre-stable security round (ADR-009 touches; betas skip the adversarial pass, so
they are listed here, none is an unfixed finding): the job downloads and RUNS published
installers on a hosted runner, pinned by SHA-256 and checked before the run, with
`contents: read`, no secret and no token passed to the harness; the harness opens debug
ports (9333 and 9229, loopback) on the runner for the app it started and `lib/guard.cjs`
refuses it anywhere but the test VM or a hosted runner; the stand-in CLI sends HTTP to
the address in its settings file, loopback only, and now STARTS a program a settings file
names, so `hookTarget` accepts exactly one command shape: a program called `aicc-helper`
inside the staging root, in `hook` mode, a store inside the root and a session id of the
helper's pattern, read the way a shell reads it, anything a shell would act on refused,
no shell used, at most eight running (tests: perf-fake-claude.test.ts); `ci-measure.cjs
install` and `measure`, which run an installer for the user, refuse any machine but a
hosted Windows runner before anything is hashed or run. No change to IPC, preload, MCP, PTY
argv, credentials or the updater.

Review round, 17 Dec (an independent review of 5d22fd09e found four major and five minor
or nit points; each has a red test first and a fix):

- The stand-in carried no hook load for held sessions (above): now it starts the helper's
  hook command, so 2.1.2 and beta.39 are loaded alike.
- The probe wrapped 19 of the app's 31 synchronous fs forms and left out the ones only the
  newer builds call (`fsyncSync` in `atomic-write.ts`): all 31 are wrapped, a test reads
  `FS_SYNC` from `main-thread-timing.ts` so the lists cannot drift, descriptor calls are a
  row of their own, their time is in the held thread's.
- A held session's CLI, shell and console host are not in main's process tree (the holder
  is detached), so a beta.39 window read 0 sessions live and 0 terminals: their tree under
  the staging root's holders is walked, a window with no CLI row says not measured, a
  window or day with fewer CLIs than tabs gives no figure and the table names it.
- `ci-measure.cjs install` and `measure` ask the machine guard first.
- Processes started: a reused pid no longer carries a stranger in, what a long-lived child
  starts counts, and the figure is given only when the watcher armed in time and was heard
  (a tick every 10 s) to the end of the stretch; else not measured, with the reason.
- No wrapped window gives no message rate (not 0.0); the quoted sentence says what the app
  figure holds (Electron, the helper and its holders, the vision browser); a pinned install
  refuses a null exit status; the unread size pin and `windowTops` are gone.
- Not done in this round: the candidate leg (this run's installer, `windows_installer` and
  `perf_builds=...,candidate` in one dispatch) has never been dispatched; its first use is
  the measure PRs 4 to 6 are judged by. The full-length day of run 50041312030 (head
  5d22fd09e, before these fixes) was still running when this round ended.

Left for later PRs. OPT40 PRs 2 to 7 (the optimisations the table is read against) are not
started: the figures from this PR are their baseline. Owner question default, not asked
here: the cloud agent engine stays as it is.

Reviews owed (process): a spec-compliance review and a code-quality review by someone who
did not write this.
