## 2026-12-14 -- Linux: a terminal closes with the app (beta.38, LFD38, #791)

### The defect

On Linux, after the app crashed or was killed, a session it had open could
keep running, unseen, beside the one the user resumed. node-pty 1.2.0-beta.15
opens each terminal with forkpty. Its child marks every descriptor from 3
close-on-exec before it starts the program, but node-pty's own copy of the
master, in the app, was only made non-blocking (src/unix/pty.cc, the
parent's `default:` case of PtyFork's non-Apple path). libuv on Linux closes
nothing a child was not given, so every child the app started while a
terminal was open held that master as long as it ran. With a master still
open the terminal gets no hang-up when the app dies, and its CLI runs on.
macOS is not affected (libuv starts every child there with
POSIX_SPAWN_CLOEXEC_DEFAULT). Windows is not affected (its long-lived
children go through the session helper, and node-pty compiles no unix
source there). The crash recovery lane recorded it as an open point
("Linux: a resume list that outlives a killed app") with its mechanism
inferred, not measured.

### The measurement (red before the fix)

Run 49206284391 (ci.yml, `paste_e2e=readings`), head 0fe6dc41c (the tests,
no fix). Paste e2e (ubuntu-latest): failure, step "Run the crash resume
check", both route states, all three new checks red. Paste e2e
(macos-latest): success. The readings (crash-keepers-readings.json, and one
`[crash-keepers]` log line each):

- `vision-masters-linux-route-off {"browser":6408,"fds":126,"ptmx":2}` and
  `vision-masters-linux-route-on {"browser":7484,"fds":180,"ptmx":2}`: the
  vision browser on this run's port held 2 terminal masters. Its pid is above
  both resume lists' (6387, 6398; route on 7462, 7474): it started after both
  tabs' terminals, so it held both.
- `resume-lists-linux-route-off`: listed both pickers (`node
  <data>/resources/scripts/resume-picker.js --settings
  <data>/home/.claude/settings-crash-keepers-a.json ...`, and `-b`) and the
  CLI stand-in under each (`sleep 3600`, pids 6395, 6407); `leftAfterKill`:
  all four, 10 s after SIGKILL. Route on the same (7462, 7474, 7470, 7482).
- `teardown-linux-route-off`: the sweep found a resume list again (pid 6919,
  tab A's, from the NEXT start, beside a new vision browser, pid 7043). So
  the next start does not always reuse the first run's browser, as the crash
  lane read it: here it started its own, after its own tab A, and that one
  held tab A's master. The mechanism is the same either way.
- macOS, the same run: `resume-lists-darwin-route-off` listed one picker and
  its stand-in, `leftAfterKill: []`; the teardown found no resume list. (On
  macOS only tab A has a resume list, both route states: the app refuses
  tab B's account there. Measured in review round 1 below; the wait that
  first read this ended by its timeout.)

### The fix

`scripts/node-pty-close-on-exec.mjs` (no dependency) puts one line into
node-pty's `src/unix/pty.cc` before it is built: in the parent's case of
PtyFork's non-Apple path, right after the non-blocking check, node-pty's own
`SetCloseOnExec(master)`, inside `#if defined(__linux__)`, failing as that
check fails. It knows node-pty 1.2.0-beta.15 only (package.json pins it
exactly); another version, or the anchor found zero or two times, stops it
with one line and writes nothing; run twice it changes nothing; it reads no
argument and writes one file under node_modules/node-pty. No file under
src/main changes and no child is started differently.

It runs in every place that builds node-pty from source, with the same
command (`node scripts/node-pty-close-on-exec.mjs`): the postinstall off
Windows, before its rebuild (never on Windows); one line above the rebuild
inside each of the eight run blocks below (every CI and release install is
`npm ci --ignore-scripts`, so a postinstall-only change would be missing
from all of them); `package:mac` and `package:linux`, before
electron-builder. The guard in `tests/unit/scripts/node-pty-close-on-exec.test.ts`
holds each place to it, and holds every macOS or Linux electron-builder step
in a workflow (it rebuilds node-pty again) to come after a step of its job
that ran it. ADR-051 says why native, why at the source, and when it goes.

### The proof (green after the fix)

Run 49207503671 (`paste_e2e=readings`, `windows_tests=true`, `helper=true`,
`remote_helper_e2e=true`), head faeba5dbd (the fix):

- Paste e2e (ubuntu-latest): success. `vision-masters-linux-route-off
  {"browser":6232,"fds":105,"ptmx":0}`, `vision-masters-linux-route-on
  {"browser":7219,"fds":75,"ptmx":0}` (each browser again started after both
  resume lists); `resume-lists-linux-route-off` and `-on`: two pickers and
  two stand-ins listed, `leftAfterKill: []`; both teardowns: no resume list.
  Step "Rebuild native modules": `node-pty-close-on-exec: node-pty
  1.2.0-beta.15: src/unix/pty.cc now marks the terminal's master
  close-on-exec on Linux`.
- Paste e2e (macos-latest): success (the unchanged control).
- Every other job it ran: success (the CLI conformance legs on three systems,
  the Helper jobs on three systems and arm64 Linux, the six remote helper e2e
  legs, the Windows build and native tests on both Windows runners, and Test
  parts 2 to 4 on both), except Test part 1 of 4 on windows-2025 and
  windows-11-arm: `tests/unit/meta/host-quarantine-headers.test.ts` flagged
  the new native case (`pty-master-not-inherited.native.test.ts (processes)`)
  for lacking the host quarantine header. Fixed in e1b8b499c (the header;
  nothing else), proven by run 49210247647 (`windows_tests=true`), head
  0cb4a905d: success, 17 of 17 jobs; Test part 1 of 4 on both Windows
  runners `Test Files 577 passed | 2 skipped (579)`,
  `Tests 11088 passed | 4 expected fail | 20 skipped (11112)`, with
  `host-quarantine-headers.test.ts (12 tests)` passed.

The ptmx count in the vision browser: 2 before (both route states), 0 after
(both route states).

### The matrix: the eight run blocks that build node-pty

Ran green with the line, in run 49207503671 (each log has the script's
"now marks" line, then "rebuild done"):

1. ci.yml paste-e2e "Rebuild native modules": ubuntu-latest and
   macos-latest.
2. ci.yml codex-conformance "Rebuild native modules": the pinned and the
   minimum legs on ubuntu-latest and macos-latest (Windows skips the step).
3. ci.yml remote-helper-e2e, the linux-x64 entry's build step.
4. ci.yml remote-helper-e2e-macos, the macos-arm64 entry's build step.

Not run by this lane:

5. ci.yml test "Rebuild native modules" (macOS and Linux): no dispatch input
   runs the test job; it first runs on the aggregate's pull request into
   beta, with the native case below.
6. ci.yml probe-p19 "Rebuild node-pty": not dispatched (out of scope).
7. and 8. release.yml build-macos and build-linux "Rebuild native modules":
   first run at the beta.38 release build. The guard holds their text; the
   release build itself was not run (never by a lane).

Never "all builds proven": four of eight blocks ran.

### The tests, red and green

- `tests/unit/scripts/node-pty-close-on-exec.test.ts` (the text change in
  memory on node-pty's own source, and the guard): red at 0fe6dc41c, 10 of
  11 (the script missing; no build path ran it; the guard saw exactly the
  eight blocks and three packaging steps); green at faeba5dbd (local, and in
  run 49207503671's Windows unit parts).
- `tests/unit/native/pty-master-not-inherited.native.test.ts` (the real
  binary under Electron-as-Node: the master closed in a plain child, a
  control descriptor handed over on purpose open): written at 0fe6dc41c. No
  dispatch runs its job, so this lane never saw it red in CI; its first run
  is the aggregate's pull request into beta (macOS and Linux). The control is
  what shows it can see an inherited descriptor. Its missing host quarantine
  header turned `tests/unit/meta/host-quarantine-headers.test.ts` red at
  0fe6dc41c (seen in run 49207503671; the local runner skips that guard
  file), green at e1b8b499c (run 49210247647).
- `tests/e2e/crash-keepers.spec.ts`, the macOS and Linux test, both route
  states, three soft checks recorded before any fails the test: red at
  0fe6dc41c on Linux (run 49206284391), green on macOS; green on both at
  faeba5dbd (run 49207503671). No timeout of the job or of a test was raised.
  Review round 1 changed its resume-list wait (each tab's list by name, the
  wait ends when each tab that can start has one, up to 45 s; on a Mac tab A
  alone, and the refusal of tab B is a soft check of its own): see below.
- `tests/unit/scripts/paste-e2e-job.test.ts` pins the spec's sweep text: red
  at 0fe6dc41c (local), green at 9d595d91b.
- Following the fix at faeba5dbd: the postinstall's tests (a refused change
  fails the install, nothing rebuilt), `tests/unit/main/bundled-conpty.test.ts`
  (it pins the postinstall's call list on macOS and Linux; not in the brief's
  list, changed for that reason), and the pins in ci-cadence, paste-e2e-job
  and remote-helper-e2e-job.

### Review round 1 (an independent review: two MINOR, one NIT)

All three fixed, in new commits on top; none was wrong.

1. MINOR, a tree built before never compiled the line. @electron/rebuild
   (run by the postinstall and by electron-builder, neither with `--force`)
   leaves a module alone when `build/<Release|Debug>/.forge-meta` matches
   the architecture and ABI, and node-pty's own version had not changed, so on
   a macOS or Linux dev tree built before, the script logged that the line
   went in and the binary, and a locally packaged AppImage, kept the defect.
   CI and release installs are fresh (`npm ci`, no build folder) and were not
   affected. Fix: when the script writes the change it first clears both notes
   (before the write: a note that cannot be cleared stops it with the source
   unchanged, so the next run clears it again), so the next rebuild compiles
   it. Four new cases in `tests/unit/scripts/node-pty-close-on-exec.test.ts`:
   the notes of both build types go before the write, a second run and a
   refusal clear nothing, a note that cannot be cleared stops it before the
   write, the same on real files in a per-run temp folder (the build folder's
   other files untouched), and a pin on what the installed @electron/rebuild
   does. Red at e35ba0468 (3 failed, 12 passed; the pin is green by design),
   green at 6b026ae6d (that file, the postinstall's and bundled-conpty's:
   3 files, 51 of 51). Not added: a probe of `build/Release/pty.node` for the line's
   message after each rebuild. It would add a line to eight run blocks and
   cannot be tried on this PC; the Paste e2e's ptmx reading and the native
   case already read the built binary's behaviour.
2. MINOR, the macOS wait for two resume lists always ended by its timeout.
   A reading was needed, not a guess: round 1's spec change records when each
   tab's list is first seen and, for a tab with none, the app's process tree,
   its launch log lines and the window. Run 49214423493 (`paste_e2e=readings`,
   head 863d40f66): Linux, both pickers at once (20 ms, 24 ms) and their CLI
   stand-ins at 20 and 296 ms (route off), 24 and 303 ms (route on),
   `missing: []`, green. (These times count from when the wait began, which
   on Linux is after the vision-masters read, not from when both tabs were
   shown; the reading's key said `msAfterBothShown` then and says
   `msAfterWaitBegan` since the recheck, below.) macOS, both route states,
   tab B never opened one in 45 s, and its log line says why:
   `[profiles] session crash-keepers-b: the spawn after the wait failed:
   [profiles] refusing a managed Claude launch: On a Mac, only your normal
   Claude sign-in can be used, so this account cannot start it. Choose your
   primary account and try again.` (MAC_NON_PRIMARY_REFUSAL, `src/main/
   account-profiles.ts`; the Feature Guide knowledge already says it.) Tab B
   is on the second seeded account, which is not the primary one. So it was
   never a late start and never a defect: the app's rule, which this check
   had read as one list that did not come. Fix: the spec expects a list from
   each tab that can start (both; on a Mac tab A alone), the wait ends the
   moment each has one (no fixed delay, no fallback that accepts fewer), a tab
   without one is a soft failure recorded with what shows why, and on a Mac
   the refusal of tab B in the app's log is itself a soft check. A pin in
   `tests/unit/scripts/paste-e2e-job.test.ts` holds the spec to this: red at
   0e15b472d, green at 21ab6d8cf. The check on macOS still covers one tab's
   list and its CLI; that is all the app starts there.
   The round's own full dispatch (run 49215905405, head 1b4c2756f, green, all
   jobs, attempt 1) then showed a gap in the new wait: it took any process
   under a tab's picker for the CLI, and on macOS (route off) the picker's
   first children are git and the developer tools' license check, so the wait
   ended on them, `listed` held picker, git and the license check and no
   `sleep 3600` stand-in, and the kill check held none there (route on
   listed it; Linux listed its stand-ins, by timing). Fixed: the stand-in is
   named once (`STAND_IN_SLEEP`, what the stand-in execs), written from that
   and looked for under the picker by it; the pin gained those three lines,
   red at the commit before the spec change, green at it.
3. NIT, a window the ADR did not name. The flag is set after forkpty returns,
   so a fork and exec on another thread of the main process in between would
   hand the master to its child. Not reachable today (ADR-051, Consequences):
   `PtyFork` is one synchronous call; no other thread of the main process
   starts a child from JavaScript on Linux (the worker that does,
   `first-start-worker.cjs`, runs on Windows only; the other three workers,
   the freeze watchdog's two and the Memory page's reader,
   `memory-map-worker.cjs`, start none); Chromium's launcher closes the descriptors it was not given
   (read in its source, not measured here). Written in the ADR and in the
   ADR-009 note below.

### Recheck (FINDINGS: one MINOR, two NIT), settled at the merge into beta.38

The recheck of round 1 found three more; all fixed on the beta.38 aggregate
after the lane's merge, none wrong.

1. MINOR, the Mac refusal check read the app's log once. Tab B's start
   begins when it is shown, and its refusal follows the project-settings
   gate (55 ms later in run 49214423493), while tab A's list can be there at
   the wait's first look, so that single read held by timing, not by design.
   Fix: a wait of at most 15 s (`REFUSAL_WAIT_MS`) that ends the moment the
   line is there, the ms it took in the `tab-b-refused` reading, still a soft
   check. A pin in `tests/unit/scripts/paste-e2e-job.test.ts` requires the
   wait and no single read: red at 78f843cc4 (1 failed, 20 passed), green at
   c998d71b3.
2. NIT, the timeline's key said its times count from when both tabs were
   shown; they count from when the wait began. Renamed `msAfterWaitBegan`;
   the same pin file requires it: red at ae1f64f86, green at 46e0c6d39.
3. NIT, the window note counted two other workers in the main process;
   there are three (the freeze watchdog's two and the Memory page's reader),
   and none starts a child. ADR-051 and this fragment say so now.

### Owner question, default taken

"This is the repo's first change to a dependency's own source ...": not
answered while the owner was away ("Don't block work on questions which can
be answered later."). The default was built: the one-line patch to
node-pty's Linux source, put in by a small script before every source build,
with a test that fails any build path compiling node-pty without it, and an
ADR (051) that says when it is deleted. The other reading (change no
dependency; start each long-running child with the terminals covered) was
not built.

### Simplification

Of the designs that met the brief, the one with the fewest parts: one line
at the source of every terminal. Dropped: patch-package (a new dependency
whose hook CI never runs); a launcher that closes descriptors at each
detached start (`/bin/sh` cannot close above 9, six call sites, a child of a
child still inherits); covering each master through the child's stdio list
(the same gaps); moving the terminals into a process of their own (not
small).

### User-facing surfaces

The changelog: one fix line in the 2.1.3-beta.38 entry, CHANGELOG.md
regenerated (192eb1faf); it carries no issue number because an entry's lines
carry no "#" (the release copy tests). Feature Guide, Ask Conductor's
knowledge, tips, tour and README: nothing (no screen, no setting, no word
changes; a leftover process going away is not discoverable and has no
workaround to list).

### What moved since the brief's read commits

The brief's file:line came from a79fa2ebb and c549d40ba. At the base
961627098: node-pty's pty.cc, postinstall-native.mjs, package.json and
crash-keepers.spec.ts lines matched exactly; the workflows had moved: the
ci.yml blocks' rebuild lines were at :339, :1578, :1764, :2577, :4118 and
:5007, release.yml's at :1222 and :1460, the native unit step at ci.yml :362, the
crash resume check step at ci.yml :2727, and the workflow tests' pins at
ci-cadence.test.ts :458, paste-e2e-job.test.ts :141 and
remote-helper-e2e-job.test.ts :2669 and :3474. While the lane ran, the beta.38 aggregate
moved to 466cde1d6 (S2.10 merged with ADR-050, 23 commits); none of its
files is one this lane touches, and this ADR moved from 050 to 051. At the
merge into beta.38 the aggregate was at 7bc3049e7 (S2.10 and RECP3 PR 2);
still none of its files is one this lane touches, so no line cited here
moved (the ci.yml and release.yml lines above are the base's, before the
lane's one line in each block).

### Open points

- The native case (`tests/unit/native/pty-master-not-inherited.native.test.ts`)
  has never run where it asserts. Its only steps are the test job's native
  step (Test, macos-latest and ubuntu-latest), which runs on a push to main
  or a `ci-run` pull request and on no dispatch input (checked again on the
  beta.38 aggregate), and the Windows build's native step, where it is
  skipped. Its first run is the beta.38 aggregate's pull request into beta.

- The same line belongs upstream in node-pty. Not offered by this lane (it
  opens nothing outside the repo).
- The packaged app's binary rests on the release build's rebuild blocks
  (whose electron-builder step rebuilds again from the same changed source)
  and on the guard, not on a run of the packaged app.
- `npm run rebuild` (`electron-rebuild`) does not run the script itself. On
  macOS and Linux the postinstall has already put the line in and cleared the
  "already built" note, so the rebuild after it compiles it; only an install
  that skipped scripts and then ran `npm run rebuild` would build without it.
- A tree where the earlier script (before review round 1) wrote the line and
  its rebuild was skipped keeps the source change and an unpatched binary:
  the script then finds the line there and clears nothing. None is known:
  the earlier script ran only in CI's fresh trees, and never on this PC's
  shared install. A Linux tree that is unsure deletes
  `node_modules/node-pty/build` and rebuilds.
- Linux only: the flag is set after forkpty returns (ADR-051, Consequences,
  "a residual window"); not reachable today.
- Local guard run: `tests/unit/main/installer-branding-guard.test.ts` fails
  on this machine because the shared install holds app-builder-lib 26.15.3
  while the lockfile pins 26.18.0 (unchanged by this lane); CI's fresh
  install is not affected.

### ADR-009 note (for the pre-stable round)

Betas defer the adversarial pass (owner, 2026-11-15); no pass was run.
Touched:

1. The native terminal layer: one flag on the app's own copy of each
   terminal's master, set in node-pty's Linux fork path. A runtime
   dependency's source is changed at build time (not a version bump); by the
   fail-closed rule it counts as sensitive.
2. Build steps of ci.yml and release.yml: one line in eight existing run
   blocks, two of them in the release build. Read-only, no secret, no new
   action, no permission change; the script reads node-pty's package.json and
   pty.cc and writes that one file under node_modules/node-pty. Also
   package.json's `package:mac` and `package:linux`, and the postinstall.

Not touched: PTY argv and PTY spawn options (no argument, environment or
option of any spawn changes; no file under src/main changes), IPC and
preload, the Conductor MCP server, credential or keychain code, the updater's
verification path, webPreferences. SSH status line blast radius: none of its
files. For the pre-stable round: a build path that compiles node-pty without
the line; a child that still reaches a master; the script made to write
elsewhere (it now also removes two named notes, `build/Release/.forge-meta`
and `build/Debug/.forge-meta`, under node_modules/node-pty, and nothing
else). The window between forkpty's return and the flag (ADR-051): only a
fork and exec on another thread of the main process in that call's few
instructions would reach it, and none starts one on Linux today; re-ask it if
a thread that starts children is added to the main process.
