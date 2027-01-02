## 2026-12-13 -- beta.37 lane TRAY37: the helper's tray icon on Windows

Lane TRAY37 (branch feat/b37-helper-tray, base e1d21c0ec, the beta.37 integration branch). The owner
approved helper tray v1 on 2026-12-13 (canvas 2b505ffb): four states, a native menu, no notice
window. A first builder was stopped mid-build; this round finished it.

### What the user gets

On Windows, while either session helper setting is on, one notification-area icon per store and
Windows user session, run by the helper (`aicc-helper tray`), started by the app once the helper is
ready, and outliving the app:

- grey "AI Code Conductor is starting" until its first reading;
- green "AI Code Conductor: 5 sessions running" while the app process runs;
- amber "AI Code Conductor is not responding. 5 sessions still running" when every held session the
  app had attached has been let go of for 15 s (SETTLE). A holder lets the app's connection go after
  60 s with nothing from it (serve.rs IDLE_TIMEOUT; the app pings every 15 s), so amber means no word
  from the app for about 75 s. With no session ever seen attached there is nothing to tell by, and the
  icon stays green;
- red "AI Code Conductor closed. 5 sessions end in 1 min, or when it opens" when the app process is
  gone while agent sessions are held. The countdown is each holder's away clock (120 s as the app
  starts them) less the holder's own look (APP_LOOK_EVERY 1 s plus its clock TICK 250 ms, serve::TICK
  made public for this), in whole minutes rounded down, "under a minute" below 60 s: it never
  promises more than the holders keep, so the app's 120 s reads "1 min" from the first moment. The
  tray looks again 1 ms past each minute edge, else every 5 s. The app's next start ends them at
  once (manager.ts, the crash path's clearAgent), so the tip says "or when it opens" and the menu's
  header "opening ends them" (Open is the menu's default item), unless the app closed for an update:
  the running mark it leaves in the folder that holds the store (app-running.json) then says
  "update", that start keeps them for their tabs (keptAtStart), and the tip is the owner's words
  alone. The tray reads the mark once, as the app goes (before a next start writes its own); no
  mark, a mark that does not read, or the "kept" reason (a run that ended while an update's session
  still waited for its tab, whose start keeps that one and ends the rest) all keep the warning.
  The Feature Guide, the user guide and the changelog say the same.

The app gone with no agent session held: the tray ends itself. Plain terminals are neither counted
nor ended. The menu is Windows' own: a greyed two-line header ("AI Code Conductor closed" over
"5 sessions held . 1 min left . opening ends them", with middle dots; after an update the last part
is left out), then Open AI Code Conductor (default item; starts
the installed app with the user's own environment, CreateEnvironmentBlock, as the Start menu does;
greyed in a dev run) and End all sessions (greyed with none held). End all asks in a TaskDialog
("End 5 sessions?", button "End 5 sessions", Cancel the default, Escape cancels; a message box with
Cancel the default if the dialog cannot load), then sends `term.end` to each agent holder held when
the menu opened, as the app's End does. The icon and its tip change only when what they show changes
(tray.rs Look), not at each reading; nothing is animated.

### Kept from the stopped builder, and what changed

Kept: helper/tests/tray.rs (states, texts, parse, store key, icon frames), the four ICOs and
scripts/export-tray-icons.mjs with its test (commit 268d73fe8; it landed before the feature commit,
against the planned order, and was not reordered), store.rs is_agent and held, and the pure part of
tray.rs (decide, texts, Silence, ico_frames, parse, end_held). Changed: left_after also subtracts
serve::TICK (a holder's last look can be 1.25 s before the app went, not 1 s), next_look wakes at the
minute edge (a red tip read "2 min" up to 5 s after only 1 min was left), the starter reports
"AICC-TRAY ended" when a new tray found its app gone with nothing held, and `--end` answers
"AICC-TRAY kept" while sessions are held. New: the whole Windows part (mod sys), main.rs and askpass.rs
naming `tray` and `__tray`, the Cargo feature, helper/tests/tray_process.rs, and the app side.

### How it is built

- The starter finds a running tray by its hidden window (class "aicc-helper tray", title from an
  FNV-1a key of the store path) and hands it the new app process (WM_APP message, answered within
  5 s, SMTO_ABORTIFHUNG); a tray from another helper copy (an older version's folder) is ended and a
  new one started; otherwise it starts the hidden mode `__tray` with detach.rs spawn_detached (out of
  the app's job when allowed, nothing inherited but standard error), the way `hold --detach` does,
  and waits up to 10 s for its window. One tray per store: a named mutex `Local\aicc-helper-tray-<key>`.
- The tray waits on the app process handle, a change notification on the store folder (holders
  rewrite their record on attach and let-go, remove it at their end) and its window messages
  (MsgWaitForMultipleObjects), and reads records with store::held (no probing, nothing removed),
  only when a fact can have changed: the app process ends or another is handed over, the store
  changes, the menu opens or closes, or a due look (kept as an instant) comes. A pointer over the
  icon, or any other message, reads nothing. When the store's change notification cannot be had, or
  stops working, it reads every 5 s in every state instead (green included); nothing logs that, as
  the tray's standard error is a pipe nobody reads once it is up.
- One tray per store, not per Windows user session as the brief says: the installed app keeps one
  store per Windows user (its helper folder), so in use that is one tray per session. A dev run
  keeps its data apart (`ccc`), so its store and tray are its own; a tray for both would watch one
  store and leave the other's sessions unseen, or end them. Kept on purpose, for the orchestrator to
  accept as a deviation.
- A tray the app's job keeps (a job that forbids breakaway, detach.rs in_starters_job) ends with the
  app's job; the starter now says so: "AICC-TRAY started <pid> inside-job", with a note on standard
  error as `hold --detach` gives for a holder, and the app takes that line as started.
- shell32 (Shell_NotifyIconW), comctl32 (TaskDialogIndirect, loaded under an activation context made
  from shell32's Common Controls 6 manifest, resource 124 then 2) and userenv are loaded from System32
  at run time, so no other helper mode loads them and the PE import check (user32, gdi32, shcore
  delay-loaded) is unchanged. Every unsafe block has its own SAFETY note (tests/unsafe_notes.rs now
  covers tray.rs).
- App side (manager.ts): once the helper is ready, on Windows, with either setting on, `tray` runs from
  the checked copy (checkedExe), once a run, with the store, `process.pid` and, when packaged,
  `process.execPath` for Open (app-wiring.ts passes these; a manager given no `tray` starts none, so
  the manager's other tests are unchanged). The start is awaited before old helper folders are
  removed, so an older version's tray is ended first. A setting switched on after a start with both
  off starts it then. At a normal quit, once the quit's terminals have ended, the app runs
  `tray --end`; a tray still holding agent sessions answers "kept" and ends by itself later.
  app-wiring.ts is touched (one property) because the manager is made there.

### Proof

Rust runs in CI only (no toolchain on this PC): the helper job builds and tests on windows-2025,
windows-11-arm, macOS and Linux. The Windows unit tests in tray.rs check the two structure sizes
(976 and 160 bytes), that Shell_NotifyIconW and TaskDialogIndirect load, that each embedded icon makes
a real HICON at each size, the user environment block, the mutex, and the wait rounding;
tests/tray_process.rs runs the real starter and tray (one per store, hand-over, `--end`, self-end
after the app goes, exit 3 for a second `__tray`, usage errors, exit 4 off Windows, and, from the
review round, a held agent session: its record written into the store, `--end` answers kept, the
tray stays after its app goes, and ends once the session's holder is gone). No test reads the
icon in the notification area or opens the menu or dialog: a CI runner has no user at a taskbar, so
no real screenshot of the tray is possible there. vitest: tests/unit/main/session-helper-tray.test.ts
(10 cases) and one case in session-helper-app-wiring.test.ts, red first (commit 01d861de4), green with
4109bcdc2. The review round added two vitest cases (a started line with inside-job; the mark's name
and the "update" reason the manager writes), red first (0d5db7928: 2 failed of 12), green with
de4616e19 and e5980a25a; and Rust tests for the red warning, the mark, Look and the started line
(52b858352, ahead of its fix de4616e19; they name what the fix adds, so they cannot build without it).

### ADR-009 note (for the pre-stable round)

Security-relevant surface added, deferred to the pre-stable ADR-009 round as the owner set for betas:

- A new helper process started by the app: src/main/session-helper/manager.ts builds the argv
  (`tray --store <store> --app-pid <pid> [--open <exe>]`, and `tray --store <store> --end`) from the
  app's own store path, its own pid and process.execPath, no user input, and runs the checked helper
  copy with execFile (no shell). The tray then outlives the app, detached from its job.
- Win32 shell APIs from the helper: Shell_NotifyIconW, TaskDialogIndirect under an activation context
  borrowed from shell32's manifest, CreateEnvironmentBlock, CreateProcessW of the `--open` path (an
  absolute .exe path the app gave), each library loaded from System32 only.
- A hidden top-level window any process on the same desktop can find and message: HAND (watch
  another pid), END (end if no agent session is held) and QUIT (end now). The worst a same-user,
  same-desktop process gets is a tray that watches the wrong process or ends; it cannot end a session
  through these messages.
- End all ends every held agent session (term.end to each holder by its record's endpoint and nonce),
  only after the TaskDialog confirmation, Cancel the default.
- The tray reads every store record through store.rs held, read only: a record counts while its pid
  is alive and did not start after the record was written; nothing is removed and no holder is asked.
- The tray reads the app's running mark (app-running.json, at most 4 KiB) in the folder that holds
  the store, to choose its red wording. A same-user process that can write that folder could make it
  say "update" and so leave the "opening ends them" warning out; it cannot end or keep a session
  through it.
- helper/src/askpass.rs HELPER_COMMANDS gains `tray` and `__tray`, so a run with the askpass token
  (AICC_ASKPASS_TOKEN) set and either word first is that command, never an ssh password answer. This
  narrows the gate; the app never passes the token to the tray (manager.ts helperEnv passes only
  HELPER_ENV_NAMES), and no answer path changed.

No IPC channel, preload, Conductor MCP server or updater code is touched; the only credential code
touched is the askpass.rs command list above.

### Open points

- The "opening ends them" warning sits in the tip and the menu's header, not on the Open item itself
  (the item keeps the owner's words).
- Amber reads the holders' attach state: an app that let go of every session on purpose while it
  runs would read as not responding after 15 s.
- Windows 11 shows a new notification-area icon in the overflow (behind the arrow) until the user pins
  it; the guide says so.
- While the menu or the End all confirmation is open, the icon does not change.
