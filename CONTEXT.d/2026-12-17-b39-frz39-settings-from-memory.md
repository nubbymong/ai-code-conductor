## 2026-12-17 -- FRZ39: settings answered from memory, the stall notice dark and 20 s late, a ratchet on synchronous calls, a quieter hook feed line (beta.39)

Built on 40e15debb (the beta.39 aggregate), branch fix/b39-settings-from-memory. Three
parts, from the owner's report of 17 Dec 2026 ("the app just hung briefly the taskbar gave
a notification which didnt look great was white and yellow text"). No Rust toolchain on the
author's PC: the Rust half is written, reviewed by reading and proved by the Helper job
(see "How it was checked").

### The incident, from the owner's own freeze records

- 00:13:37Z on 17 Dec: the main thread held 11,552 ms in `fs.existsSync` of settings.json,
  reached by `readConfig` < `readWatchdogSettings` < `silenceWindowMs` < the watchdog
  timer, while drive F: (a ReFS Dev Drive) did not answer for 11,129 ms.
- Across the beta.38 freeze records, 29 of the 44 main-thread freezes since beta.34 are that
  call (longest 54 s). The hourly file-call counts say why: over 48 hour rows, `existsSync`
  of settings.json 32,493 calls (677 an hour, slowest 11,424 ms) and `readFileSync` of it
  62,176 calls (1,295 an hour).

### Part 1: settings from memory (`src/main/config-kept.ts`, `src/main/config-manager.ts`)

`readConfig('settings')` answers from the text kept after its last good read or write.
config-kept.ts imports nothing and holds the rules; config-manager.ts decides which key
(`KEPT_CONFIG_KEYS`, `config-manager.ts:264`: `settings` only) and gives it the async file
calls (`keptIo`, `:273`). What a caller gets is a fresh `JSON.parse` of the kept text each
time, so no caller can change what is kept (rule f, by construction; all 27 one-line
`readConfig('settings')` call sites in src/main were read, none writes into its result).

- (a) The first read of a run reads the file, as before (`config-manager.ts:322` keeps it).
- (b) `writeConfig` keeps the text it wrote only after the write succeeded (`:495`).
- (c) A changed resources folder drops it: the kept entry names its file path and a read
  for another path is a first read. The old first-run bug (a kept value of the old folder
  served for the new one) is proved by a mutant (M2 below).
- (d) An outside change is noticed by an async stat: one in flight at most, one every
  `KEPT_CHECK_EVERY_MS` (5 s, `config-kept.ts:86`) at most, started by a read. If the
  modified time or size moved, a READ ON A WORKER THREAD (`config-read-offthread.ts`, the
  worker's own text in `config-read-worker.cjs`) replaces the kept text if it parses and
  keeps the old one if not. A clock set back makes a check due. A result of a check that an
  own write or a folder change overtook is discarded. See "Review round" for why the read is
  on a worker thread and not `fs.promises.readFile`.
  THE BOUND, as it is (the first version of this note said "a few seconds behind", which was
  only true while something reads every few seconds): a check starts only when something
  reads, at the first read at least 5 s after the last one began, and that read is answered
  with the text from before. An outside change shows from the first read after a check that
  began after the change has ended. While something reads every few seconds (the watchdog's
  timer does, but only while the watchdog is on, and it is off by default) that is one
  interval plus the check's own time. When nothing reads for a long time there is no bound:
  the first read after a quiet hour is answered with text as old as the last check, so one
  launch after a hand edit can use the setting from before it (hooks on or off, logging,
  Sentinel read settings this way: `hooks/index.ts:86`, `pty-manager.ts:1492`,
  `logging/logging-service.ts:60`, `sessions/launch-bindings.ts:337`, `sentinel/index.ts:193`). A change made
  in this app is never behind: the save replaces what is kept (b). The readConfigChecked
  callers (list under g) see an outside edit at once, so the two can disagree for that
  while. A slow timer that starts the same stat on its own would give a true bound; it was
  not built (it keeps a timer alive for a rare hand edit, and the owner's incident was the
  hot reads); beta.40 may add it.
- (e) A failed, absent or unparseable read is never kept; the same bad stamp is not tried
  or logged twice. A kept file that is GONE later (its stat says ENOENT) is dropped when
  its volume still answers (an asynchronous stat of the path's root), so the next read
  looks for the file as a first read does and says absent, as the file does; a volume that
  does not answer, or any other error (EIO, EACCES), keeps the last copy and logs ONE line,
  not one per check (a later good check resets that).
- (f) See above. `logs-wipe.ts:82` is the one read-modify-write of settings and reads
  `{ fresh: true }`, so it never writes back a copy a few seconds old.
- (g) `readConfigChecked` is unchanged except that it drops the kept entry when it moves an
  unparseable file aside (`config-manager.ts:446`). It does not use memory: its callers
  need the outcome (ok, absent, unparseable, failed), so they stay on a direct read:
  conductor-tools-switch.ts:66, index.ts:801, provider-accounts.ts:42 and :84,
  providers/compose.ts:49, session-helper/app-wiring.ts:81, tokenomics-service.ts:108,
  upgrade-move-handlers.ts:55. About 618 `readFileSync` of settings.json an hour (by the
  hour rows) are theirs; they are not on the watchdog's timer. Listed for beta.40.

The watchdog needed no change: `readWatchdogSettings`, `silenceWindowMs`, its timer and the
reads at watchdog-manager.ts:391, :598, :786 and :791 all end in `readConfig`, and its pass
touches no other file. Proved against a stalled file system, not a mock of the manager
(`tests/unit/main/watchdog/watchdog-settings-memory.test.ts`): five minutes of timer passes
with zero synchronous file calls, and a save is seen by the next pass.

Who else reads the other hot files, and how often (hour rows), none changed here, all for
beta.40, since each is read by its own module and not through `readConfig` on a timer:
reviews.json (`canvas/canvas-review-store.ts:181`, about 190 stat and read an hour),
account-web-sessions.json (`account-web/session-store.ts:28`, about 113), github-cache.json
(`github/cache/cache-store.ts:13`, about 69 `existsSync`), remote-machines.json
(`ipc/remote-machines-handlers.ts:247`, about 68), session-state.json and its clear-owed
mark (`session-state.ts`, about 1). No other config key is read through `readConfig` by a
timer, so no key was added to the kept set.

NOT in this lane, beta.40, not fixed here: the second harness's rollout reader (`readNew`
in its `providers/<harness>/telemetry.ts`, about 840 opens an hour, four freezes up to
24 s), and the `icacls` call at start (`windowsAclEntries`, 23 s on 15 Dec).

### Part 2: the stall notice (`helper/src/notice.rs`, `helper/src/tray.rs`)

(a) Colours. The notice has three schemes (`Scheme`, `scheme_of`, `notice.rs:406`): light,
exactly as approved; dark, when `AppsUseLightTheme` is 0 for the signed-in user; and
Windows' own colours while high contrast is on, which wins over dark. The dark set (`DARK`,
`notice.rs:374`) is the app's own dark tokens from `src/renderer/styles.css`, each named
beside it in the source and held equal by `tests/unit/helper-notice-dark-palette.test.ts`:
surface --surface-raised, band --surface-panel, lines --border-strong, title
--text-primary, sentence --text-secondary, Open app --brand with --text-on-brand,
Close --surface-overlay, greyed --text-muted, and the amber tile the app's own tint (the
warning colour at 20% over the surface) with the warning colour for its glyph. The title bar
is Windows' dark one (`DwmSetWindowAttribute`, immersive dark mode, `notice.rs:688`). The
colours are read again at each `WM_SETTINGCHANGE` (and the other colour messages), through
`rescale` (`:1122`), so an open notice follows a change in either direction; the title bar
is set at the same time and redrawn with `RDW_FRAME`. The registry read and the DWM call are
loaded from the system folder at the call (advapi32 and dwmapi), so the program's imports
and Cargo.toml's feature list do not change.

Contrast, WCAG 2 (ratio of text to the ground it is drawn on; every one at least 4.5:1):

| text | on | dark | light (approved, unchanged) |
| --- | --- | --- | --- |
| the title | surface | 13.89 | 15.32 |
| the sentence | surface | 7.29 | 6.58 |
| Close | its face | 12.56 | 16.53 |
| Close, pressed | face a tenth darker | 13.41 | 13.10 |
| Open app | its face | 6.68 | 6.37 |
| Open app, pressed | face a tenth darker | 5.46 | 7.48 |
| Open app, greyed | Close's face | 4.60 | 3.26 |
| the tile's glyph | the tile's disc | 5.81 | 5.38 |

The light set is left as the owner approved it. Its greyed Open app (a disabled control,
which WCAG 1.4.3 leaves out) is below 4.5:1 and stays; this is said so it is not read as
met. Every other light text is above 4.5:1.

(b) Timing. DEFAULT TAKEN: the notice comes only when the app has been silent for **20 s**
(`notice::NOTICE_AFTER`, `notice.rs:102`); the other reading of the brief was 10 s, as
today. The tray icon is unchanged: amber at `HUNG_AFTER` (10 s) for a window that does not
answer, at `SETTLE` (15 s) for sessions let go of, at the next look at the mark for a page.
"Silent for" is the longest of the three silences the tray sees (`tray::quiet_for`,
`tray.rs:494`): the sessions' (`Silence`), the window's run of unanswered asks
(`Hang::quiet`, `:440`) and the page's (`Since`, `:448`, from the running mark). `Rules`
(`notice.rs:264`-`:309`) holds one new fact, `waited`: the stall's window is due once a
look sees `quiet >= NOTICE_AFTER`, and stays due for the stall (a sleep counts the silence
again, and the window that was up stays up). The sleep and wake rules are untouched: whether
a stall is a sleep's is still judged at the look that first sees it (`late`), and a sleep's
stall stays hidden however long the 20 s then take. The loop looks again when the notice
can come (`until_notice`, `tray.rs:500`, used at `:2142`). The notice's words are as
approved.

How it reads: a freeze of 11 s shows the amber icon and no window; one of 20 s shows both.

User-facing text: the Feature Guide and the User Guide say when the window comes (after 20
seconds of silence, the icon sooner) and that it follows Windows' dark mode and high
contrast (`src/shared/app-knowledge.ts` the notice paragraph, `docs/USER_GUIDE.md` its
notice paragraph, and the test's copy of the paragraph). What's New has one line each for
the settings fix, the dark window and the 20 s wait (`src/renderer/changelog.ts`,
`CHANGELOG.md`).

### Part 3: the ratchet and the hook feed line

- `tests/unit/architecture/sync-fs-ratchet.test.ts` with its baseline
  `sync-fs-ratchet.json`: the count of synchronous file and process calls per file in
  src/main may fall and never rise. A failure names the file and says to read off the main
  thread; `SYNC_FS_RATCHET_WRITE=1` rewrites the baseline after a fall. Three worker files
  that run off the main thread are listed by name and not counted. The baseline writes the
  second harness's name in a path as a tilde (`keyOf`): the WP1 gate matches any file that
  spells that name, and a baseline listing the harness's source files would have been a new
  entry in its ledger (it was, on the first run, and the gate failed on it). At the beta.39
  merge the counts were read again on the merged tree: the other lanes since 40e15debb and the
  channel-rule removal left every file's count equal to its number, so no number moved.
- The hook feed line (`session-helper/manager.ts`, `HookFeedLog`, `:463`) is written only
  when something was refused or a held or spent time passed `HOOK_FEED_NOTABLE_MS` (1 s,
  half the hook's own 2 s deadline in `helper/src/hook.rs`), plus at most one summary an
  hour (`HOOK_FEED_SUMMARY_EVERY_MS`). Nothing reads the line (searched src, scripts,
  helper, docs and tests: only its own unit test).

### Review round (an independent Opus review of 39983d7d7, all findings answered)

- MAJOR, a save lost to the check's read (Windows). `fs.promises.readFile` opens, reads and
  closes in separate turns of the event loop, so the main thread's own handle on
  settings.json stays open between them. A rename over a file with ANY open handle fails
  with EPERM on Windows (reproduced here on ReFS, Node 24.18: no handle OK; a plain
  synchronous handle EPERM; a promise handle EPERM), and `atomicWriteFileSync` waits out the
  rename with the main thread blocked, so the handle could never close and the save was
  lost (the review measured 150 of 150 first attempts). The base had no asynchronous reader
  of this file, so "every write path keeps its behaviour" (g) was not met. Fixed two ways:
  (1) the check's read runs on a worker thread (`config-read-worker.cjs`, run by
  `config-read-offthread.ts` as an eval worker with a 30 s end), where the file is opened,
  read and closed inside ONE synchronous call: the main thread holds no handle at any time,
  and a save that meets the worker's millisecond waits it out in the rename retry. (2) The
  routine re-read is gone: right after an own write or a first read, one asynchronous stat
  names the file's time and size (`adoptStamp`; taken only when the size is the text's own
  size), so the first check after the app's own save is a stat and not a read. The gap that
  leaves is written in `adoptStamp`: another program replacing the file in the few
  milliseconds between our read or write and that stat, with text of exactly the same size.
  Regression test `tests/unit/config-manager-save-while-checking.test.ts` (real
  config-manager, real folder, real atomic writer; the unit-test isolation guard refuses a
  worker thread, so the worker's own unchanged text runs in a child process, which is also a
  separate thread of control that reads in one synchronous call): 16 rounds, each lets the
  check run k turns (0 to 7), blocks the main thread 3 ms as a rename retry does, and saves.
  RED without the fix (the read made `fs.promises.readFile` again): 25 saves lost; with it,
  none. Also `tests/unit/main/config-read-offthread.test.ts` (the worker body on real files,
  the wrapper with a stand-in worker: answers, errno, shapes, time-out, one answer).
- MAJOR, What's New said more than the data supports. `readConfigChecked` still reads
  settings.json on the main thread (521 to 970 reads an hour in the 23 full hour rows before
  the incident), so a stall can still meet one of those. The line now says the most common
  cause is gone (the watchdog's read, behind 29 of the 44 recorded freezes), that a hand
  edit can take a while to show, and that other reads can still wait on a stalled drive.
- MINOR, the "few seconds" bound: stated as it is under (d) above and in the comments of
  `config-kept.ts` and `config-manager.ts`.
- MINOR, a deleted settings.json was served for the rest of the run: now dropped when its
  volume answers (see (e)); a volume that does not answer keeps the copy and says so once.
  Tests in `config-kept.test.ts` (gone and volume up, gone and volume down, another error,
  a read that fails, said once, said again after a good check) and `config-manager-memory.test.ts`
  (a real file deleted: the next read says none and agrees with `readConfigChecked`; a drive
  that answers ENOENT everywhere keeps the copy and logs once).
- MINOR, the windows-11-arm Helper Test step (14 min 20 s of its 15 min limit with the
  final head; an earlier run of this lane timed out there): `.github/workflows/ci.yml` is not
  this lane's file, so it was NOT changed here. The merge into beta.39 took the recommendation:
  the Helper job's Test step has 20 minutes (the job's own limit stays 30; the rest of that leg's
  job took 1 min 37 s), and so do the helper's other test steps that a test holds to the same
  limit (the arm64 Linux job, the macOS job, release.yml's Windows on Arm job).
- The first CI run of this round (49972864520, head d36afb162) failed on windows-11-arm
  in the closed notice's colour check, and nowhere else (every other job green): the
  window's surface read in the dark set, but its band and the middle of its sentence read
  what the desktop shows there (the runner's setup page, which the screen shows over the
  whole window), for all ten seconds the check polled. Nothing of this round touched the
  Rust but a comment; the check had passed on the three earlier green runs. The cause is
  inferred from the log, not seen: a part of the notice was not painted over, or was painted
  while something covered it, on that runner's desktop. The check marked the whole notice to
  be painted again before each read (`paint_again`, nothing waited for), and where the
  surface is drawn right, the screen does not show the notice's surface and the band reads
  exactly what the screen shows at that place, it says so in `notice-colours.txt` and does
  not fail. A notice drawn in the wrong colours still fails wherever the screen shows it
  (windows-2025). The Rust is not compiled or run on the author's PC; the Helper job proves it.
- The Opus recheck's one MINOR, taken at the beta.39 merge (test code only, helper/src
  unchanged): the forced repaint before every read would have made the check pass on a notice
  that never asks to be redrawn on a change of colours (the new colours are stored, and the
  test painted them). `check_drawn` now reads for ten seconds with nothing forced, as before
  that round. Only if that fails AND the screen shows the surface of neither colour set at
  the notice's corner does it write a line in `notice-colours.txt` saying the notice needed a
  second paint, with what `describe` read, call `paint_again` and read for ten seconds more.
  Where the screen shows the notice (windows-2025), in either set's colours, nothing is
  forced: a notice that did not redraw itself shows its old colours there and fails. (As first
  written, the test compared the screen with the NEW set's surface only, so the old colours
  were forced a repaint and the test passed; corrected in 2.1.3-beta.40, test code only.) A
  passing read costs what it did. The Helper job on the aggregate proves it; it was not
  compiled on the author's PC.
- NIT, the comment lines of `write_mark` that had landed above `struct AppsTheme` in
  `helper/tests/notice_window.rs` are back above `fn write_mark` (comment only).
- NIT, the ratchet fails when a count FALLS or a listed file has none left or is gone, and
  says to lower the number (`SYNC_FS_RATCHET_WRITE=1`), so the room a removed call leaves
  cannot let a new one in unseen (as `provider-name-ratchet.test.ts` already does). Shown red
  by raising one number and listing a file that does not exist.

### ADR-009 note (for the pre-stable round)

config-manager serves settings that switch hooks and logging, so this is read as touching
a security-adjacent module, but it adds no IPC channel, no credential or keychain code, no
PTY argument construction, no change to the updater's verification path and no Electron
`webPreferences`; no runtime dependency changed. The review round adds one worker thread:
the app's own fixed text (`config-read-worker.cjs`, inlined at build time like the other
workers, nothing loaded from the app archive at run time), started from the main process
only, with an empty environment, given one path the main process built from its resources
folder, and answering one message whose shape is checked (a text, or an errno-shaped code).
It reads one file and nothing else, and no renderer can reach it. Settings are not served to anything that
did not read them before; the kept text is the file's own text. The Rust half loads two
system libraries from the system folder only (`LOAD_LIBRARY_SEARCH_SYSTEM32`) and reads one
per-user registry value. No SSH statusline file was touched (pty-manager.ts,
providers/claude/ssh-shim.ts, ui-detection.ts, ssh-tmux*.ts, ansi-strip.ts and
statusline-watcher.ts are untouched), so the live SSH matrix does not apply.

### How it was checked, and what was not

- Part 1: `config-kept.test.ts` (rules, fake file system), `config-manager-memory.test.ts`
  (the real manager over a wrapped file system that counts synchronous calls and can stall,
  cases a to g and a thousand reads with no synchronous call), `watchdog-settings-memory`,
  `logs-wipe-fresh-settings`. Mutants, each red then restored green: no memory at all (13
  failed; on the watchdog test 2 failed, listing the synchronous file calls of the freeze),
  M2 no drop on a folder change (5, the first-run bug), M3 keep before the write succeeded
  (1), M5 no drop when a file is quarantined (1), M6 no keep on an own write (5), M7 no
  one-in-flight guard (1), M8 no interval (5), M9 the hook feed always writing (4), M10
  logs-wipe not fresh (1). Review round, each red then restored green (config-kept and
  config-manager-memory together unless named): M11 no stamp named after a write or first
  read (6 failed), M12 a gone file not dropped (2), M13 a failure said at every check (6),
  M14 the volume's answer ignored (3), M16 a stamp taken without the size check (1), M15 the
  check's read made `fs.promises.readFile` again (`config-manager-save-while-checking`: 25
  of its 32 saves lost; none lost with the worker). One mutant
  survived: M4, keeping unparsed text. It is equivalent: a defensive `dropKept` in
  `readConfig` (the `catch` after `JSON.parse`) makes the same read fall through to the
  file, so no observable difference exists.
- Part 2 in the unit suite: `helper-notice-dark-palette.test.ts` (the tokens, the ratios,
  the texts list) was mutated twice (a low-contrast sentence colour, a token off by one) and
  failed both times. The Rust tests (`helper/tests/notice.rs`: scheme choice and a change
  while open, the 4.5:1 ratios, the light set unchanged, 11 s versus 20 s for the window,
  the sessions and the page, the sleep and wake rules; `helper/tests/notice_window.rs`: the
  real tray, the 11 s and 20 s waits, and a dark and a light read of the real window) run in
  the Helper job: the first file on all four legs, the second on the two Windows legs. The
  colour read takes the surface and band from the window's own device context, and the title
  bar (which is not in that area) from the screen, waiting four seconds for the screen to show
  the notice. The stall form's test carries the change-while-open check (dark, light, dark)
  and the closed form's test the dark first showing. This matters for time: the windows-11-arm
  Helper job's Test step has a 15 minute limit and ran 14 minutes 14 s with this lane's tests;
  a run with a 10 s title bar wait in each of five checks timed out at the limit. The Windows
  tests that wait for the tray (the stall waits are now 20 s) are most of that; a longer limit
  for that step is a change to ci.yml, which this lane did not make and the merge did (20).
  On the windows-11-arm runner the screen shows a Windows setup page over the desktop (its
  picture of the notice is that page: the first colour check read the page and failed), so
  there the title bar is not read and the test says so; the dark title bar is read on
  windows-2025. Each run writes `notice-colours.txt` (what each check read) and the pictures
  (`notice-stall-dark.png`, `notice-closed-dark.png`, the light one, and a `-own.png` of the
  window's own area for each) beside the Windows helper build in the job's upload. Not compiled
  or run on the author's PC.
- Not run on the author's PC because they are HOST QUARANTINE files: config-dir-follows-
  resources, config-manager-read-failures, persist-latch and eight more that reach the real
  config manager or settings. They need `windows_tests` on the aggregate.
