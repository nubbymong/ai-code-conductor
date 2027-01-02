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
  starts `perf-plan`, `perf-measure` (ONE probes leg for every build, which installs,
  measures and uninstalls each in turn and does the whole round twice, A B C A B C; one
  windows-2025 day leg for each build) and `perf-report`. The published 2.1.2 and 2.1.3-beta.39 installers are downloaded from this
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
hour", and the commonest names in the "Commonest" lines). No processor cell holds that cost:
the probes send no hook events, and the day's sampler counts a process only when two readings
5 s apart hold it, so the short processes read 0.01 %; the table says so. The table says how
many hook events reached the window and adds a "not like for like" line when a build got
under half of the busiest one's.

What each dispatch showed, as it stands (all in nubbymong/ai-code-conductor, `ci.yml`,
branch chore/b40-perf-proof-in-ci; none quotes the app, they are the check that the proof runs):

- 50031233490 (head 6bc79e1d1, quick): the four legs were green, the table job FAILED:
  `report.cjs --builds` did not make the folder of `--out`. Also found: the stand-in sent an
  empty transcript_path, which 2.1.2 answers with a warning line on every event (72,000
  lines an hour that were the stand-in's); the process-start watcher needed 29 of the 30 s
  it had to arm on a loaded runner (now 150 s). Fixed. The harness opened 10 of 10 and 25
  of 25 tabs by click in both builds, so the stop rule did not come into play.
- 50036812604 (head 79a93b14b, quick, builds 2.1.2 and 2.1.3-beta.39): all five jobs green.
- 50041312030 (head 5d22fd09e, FULL, before the first review round's fixes): all green; each
  probes run took 28 min 41 s and 28 min 37 s, the legs about 58 min; each day leg took about
  2 h 13 min from its start. **Its day must not be quoted**: its own day report gives
  2.1.3-beta.39 0.0 hook events a second against 20.0 for 2.1.2, so the two days carried
  different loads. Its probes were each build on a runner of its own, with different
  processors (2.1.2 on 2,445 MHz, beta.39 on 2,596 MHz; the days on 2,445 and 2,300 MHz).
- 50060708450 (head 13f6d15ae, quick, after the first round's fixes): all green. Both probes
  on 2,596 MHz (the clock only: the name was not read then, so this does not show they shared
  a processor), the days on 2,445 and 2,793 MHz; hook events 20.0 and 19.6 a second. A quick
  run's table is a check that the harness runs, not a figure.
- 50076018327 (head 34f6dc16b, quick, builds 2.1.2, 2.1.3-beta.39 and the candidate): the
  first run with the one-runner probes leg and the first with the candidate. The three day legs
  and the table were green; the probes leg took five of its six turns in 55 minutes (about
  10.4 minutes a turn with install and uninstall; each uninstall checks that the app is gone
  and none reported a failure. All three builds install into the same folder, so finding no
  second app would prove nothing) and FAILED on a download: the first fetch of the pinned
  2.1.3-beta.39 installer ended with "fetch failed", so that build has one probes run, not
  two. All three builds' probes ran on one processor (a Xeon 8573C at 2,300 MHz) and the table
  carried no (!); the candidate's day ran on another (an EPYC 7763 at 2,445 MHz), which the
  table names. Fixed: a download is tried three times with a wait, and says why when it gives
  up. A quick run's table is a check, not a figure.
- 50091864029 (head 4b9acf86e, quick, builds 2.1.2, 2.1.3-beta.39 and the candidate, the tip of
  the lane before this merge): every perf job green. The one red job of the run was "Install
  the test installer on windows-2025", where PowerShell took over 60 s to read the registry; it
  is not this lane's (the lane changes nothing under scripts/ci), and the same job passed on the
  same commit in the full run below. All three builds' probes ran on one processor (an EPYC 9V74
  at 2,596 MHz); the days ran on an EPYC 9V74, an EPYC 9V45 (also 2,596 MHz) and an EPYC 7763
  (2,445 MHz). A quick run's table is a check, not a figure.
- 50107641451 (head 4b9acf86e, FULL, builds 2.1.2, 2.1.3-beta.39 and the candidate): the
  first full run with the one-runner probes leg, and the BEFORE table of the PRs after this one. All
  perf jobs green, no tab lost, 19.9 to 20.0 hook events a second for all three builds, every build's
  probes on one processor (a Xeon Platinum 8573C at 2,300 MHz), no cell starred. 2.1.2 / beta.39 /
  candidate, the processor in % of one core (the mean of two runs, the spread at most 9.3):
  - at rest with 10 tabs 7.6 / 10.3 / 10.1; 10 working tabs 103.6 / 171.3 / 170.6; 25 working tabs
    171.8 / 218.1 / 214.0. The probes send no hook events. By process at 10 working tabs (first run):
    the window 67 / 112 / 114, the graphics process 13 / 32 / 32, main 20 / 23 / 22, the holders 0 / 4 / 4.
    So the beta uses more than 2.1.2, and the window's drawing is most of it: at one working tab the window
    lays out 4,320 times a minute where 2.1.2 does it 1,873 times. Why is not known yet and has its own lane.
  - one run each: memory after the start 1,251 / 1,257 / 1,143 MB and after the day 1,405 / 1,248 / 1,242 MB;
    the growth an hour 28.3 / 3.0 / 5.9 MB; file calls an hour 458,857 / 243,663 / 243,177, of which
    215,882 / 322 / 127 held main's thread, for 28.8 / 0.02 / 0.01 s; processes started an hour
    0 / 79,617 / 81,834 (the hook events' helper and its console host), which no processor figure holds.
- The runs after it are named in the PR, not here: this file is committed before them.

The second review round, 17 Dec (an Opus recheck and an escalated review of 13f6d15ae; where
they differed the escalated ruling won; each point has a red test first and a fix):

- One cycle rate for a results folder. The sampler reads the processor's cycle counter rate on
  a spinning thread at the start of each window, and under load it read LOW (2,436 million a
  second at rest, 2,055 and 1,980 at 25 tabs on a 2,445 MHz runner; one two-hour window read 740
  against 2,290 at rest), so percentages read high. The report now uses the highest header of
  the folder, or the processor's MHz when no window read within 2 % of it, and keeps each
  window's own reading in report.json. Corrected cells: run 50041312030 10 working tabs 98.8
  (spread 3.5) against 133.6 (2.5), 25 tabs 178.1 (1.7) against 214.4 (6.7); run 50060708450
  79.0 against 132.0 and 146.5 against 197.6 (2.1.2 against beta.39); at rest unchanged.
- The table names the processor of each build's probes and days, and stars the processor cells
  (!) when the probes did not all run on one processor: 2.1.2 under the same load read 99 and 79 %
  of a core on 2,445 and 2,596 MHz (two dispatches, one full and one quick with shorter windows:
  evidence, not a measured law; the third round below says what a later run showed).
- The probes of every build run on ONE runner, in turn (A B C A B C): one probes leg
  installs, measures and uninstalls each build, each from a clean staging root, and does the
  whole round twice, so the spread beside a cell is two rounds on one runner. Time: a run
  took 28.6 minutes on the runner, three builds twice is about 3 hours, the leg is limited to
  255 minutes (the plan refuses a leg over 300); the day stays a leg for each build, 210
  minutes (it took about 2 h 13). The upload runs on always() so a leg stopped by its limit
  still keeps the runs it finished.
- The table says no processor cell holds a hook event's cost or the cost of the short helper
  processes (counted, not costed), the README's "a little lower than the real one" is gone,
  and the commonest processes started an hour join the "Commonest" lines.

The third review round, 17 Dec (an Opus recheck of 4b9acf86e: three minor points and one nit; the
code and test points have a red test first, the text points are in the fix commit and the docs commit):

- The same build has read up to 30 % apart between dispatches, even at the same clock, not "up to
  a fifth on two processors". With 10 working tabs, both at 2,596 MHz, beta.39 read 132.0 in run
  50060708450 and 171.1 in run 50091864029 (2.1.2: 79.0 and 97.6; both quick runs). A clock does not
  name a processor: in run 50091864029 an EPYC 9V74 and an EPYC 9V45 both report 2,596 MHz. So a
  processor figure compares only with the other builds of the same probes leg (one runner, one
  dispatch); OPT40 PRs 4, 5 and 6 are judged against the beta.39 column of their own dispatch, never
  against an earlier table, and this PR's table is not the baseline of a later dispatch. The table
  says so under the figures. Where only the clock was read (the folders of run 50060708450) it
  prints "name not recorded" beside it, and two folders with the same clock and no name are starred
  (!) with a line that says they cannot be shown to have shared a processor: the missing star did
  not prove it. The README, the table's own line, and the comments in guard.cjs,
  sample-processes.ps1, ci-measure.cjs and ci.yml no longer say "a fifth".
- Processes started: the "Commonest" line said "not measured" for 2.1.2 beside its own row, 0.0 an
  hour. A build whose process-start watcher was heard to the end of the day and saw none now reads
  "none"; one whose watcher was not heard stays "not measured". A test for each case.
- Nothing in this round touches a path of ADR-009: report.cjs (the table's words and its comparison
  of processors), the README, comments, and tests.
- Leftovers: the uninstall's proof (above), the planLegs comment (it gave 41 minutes a run and 2 h 45
  for the day; it now gives the 28.6 minutes and 2 h 13 the limits are built on) and the header of the
  ci-measure test (it said a leg per build and part) are corrected. The A/B/A part, which runs on the
  test VM and not in CI, now has a test that reads one out of a folder whose headers differ through
  analyseFolder: with the folder's rate dropped where analyseFolder calls abParts it reads 14.27 for
  10 and fails.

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
install`, `measure` and `probes`, which run an installer for the user and, in the probes
leg, UNINSTALL a build, refuse any machine but a hosted Windows runner before anything is
hashed, run or removed. The uninstall (new in round 2) ends the processes whose executable
lies under the install folder, runs that folder's own uninstaller silently and waiting
(`/S` and `_?=<folder>`), deletes the folder and checks the app gone; it acts only on a
folder directly under the user's `Programs` that holds the app and exactly one uninstaller,
and refuses anything else before it ends, runs or removes anything. Published installers
stay pinned by SHA-256 (downloaded once for each build, checked again before each install).
No change to IPC, preload, MCP, PTY argv, credentials or the updater.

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
- The first round did not dispatch the candidate (this run's installer, `windows_installer` and
  `perf_builds=...,candidate` in one dispatch); it is in the second round's dispatches.

Left for later PRs. OPT40 PRs 2 to 7 (the optimisations the table is read against) are not
started. Each is read against the beta.39 column of its own dispatch, never against this PR's
table: a processor figure compares only with the other builds of the same probes leg (the third
round above). Owner question default, not asked here: the cloud agent engine stays as it is.

Reviews owed (process): a spec-compliance review and a code-quality review by someone who
did not write this.
