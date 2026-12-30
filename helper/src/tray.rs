//! The helper's tray icon (2.1.3-beta.37, lane TRAY37; Windows only): one
//! notification-area icon per store and Windows user session, run by the
//! helper and started by the app, that outlives the app, so a user whose app
//! hung or closed sees what became of the sessions the helper still holds.
//!
//! ```text
//! aicc-helper tray --store <folder> --app-pid <n> [--open <app .exe>] [--agents]
//! aicc-helper tray --store <folder> --end
//! ```
//!
//! `tray` is the starter the app runs once it has the helper ready. With no
//! tray for the store it starts one (the hidden mode `__tray`, with the same
//! options) the way `hold --detach` starts a holder (`detach.rs`: out of the
//! app's job when the job allows it, no console, nothing inherited but its
//! standard error), waits up to `START_WAIT` for its window, prints
//! `AICC-TRAY started <pid>` and exits 0 (with `inside-job` after the pid,
//! and a note on standard error, when the app's job did not let the tray
//! leave it: that tray ends with the app's job, as `hold --detach` notes for
//! a holder; `AICC-TRAY ended` when the new tray
//! found its app already gone with nothing held, and ended before its window
//! was seen). With a tray already running from this same program it hands
//! that tray the new app process instead, and prints `AICC-TRAY handed`; a
//! tray running from another copy of the helper (an older version's folder)
//! is ended, and a new one starts. `--end` asks the running tray to end,
//! which it does only while no agent session is held: it prints
//! `AICC-TRAY end asked`, `AICC-TRAY kept` when sessions are held (the tray
//! stays, and ends by itself once they have), or `AICC-TRAY none` with no
//! tray running. Exit status: 0 as above; 1 when the tray could not be
//! started or did not answer; 2 on a usage error; 4 on macOS and Linux,
//! which have no tray.
//!
//! A tray is single: it holds the mutex `Local\aicc-helper-tray-<key>`, the key
//! a hash of the store's path (`store_key`). The installed app keeps one store
//! per Windows user (in its helper folder), so that is one tray per Windows
//! user session. A dev run keeps its data apart from the installed app's, so
//! its store, and its tray, are its own: one tray for both would watch one
//! store and leave the other's sessions unseen, or end them. The hidden mode
//! exits 3 when another tray holds it.
//!
//! What it shows, from facts the helper has and nothing else (`decide`), as
//! the owner approved it (helper tray v1, from 2.1.3-beta.38 on the keepers'
//! own clock; drawn flat from 2.2.0: the mark on a tile, one plain dot whose
//! colour is the state, which the tooltip says in words):
//! - grey: it has started and has no first reading yet;
//! - green: the app process runs and answers;
//! - amber: agent sessions are held and the app is not there for
//!   them (its process runs but has let go of every held session for `SETTLE`,
//!   which a holder does after `serve::IDLE_TIMEOUT` of silence on a
//!   connection the app pings every 15 s; or its process is gone, closed,
//!   crashed or ended in Task Manager, and the first held session ends more
//!   than `RED_WITHIN` from now), or its window or page does not answer, with
//!   or without a session held (from RECP3 PR 3, `with_stall`);
//! - red: the app process is gone and the first
//!   held session ends within `RED_WITHIN` (5 minutes).
//!
//! Each held session ends its away time after the app went (a tab's agent
//! hold waits 30 minutes, manager.ts `AGENT_AWAY_SECS`; `serve.rs`
//! `counted_away`), less the holder's one-second look and its clock tick.
//! The time left is that in whole minutes rounded down, never more than the
//! holders keep, and the tray looks again the moment its whole minutes change,
//! which is also the moment the light turns red. The tip reads "AI Dev
//! Conductor closed. 5 sessions held, 27 minutes left." and the menu's header
//! "5 sessions held · 27 min left". The app's next start takes them back (a
//! start after a crash keeps each live session for its tab, as an update's
//! does), so nothing here says that opening the app ends them.
//!
//! The notice (`notice.rs`) is this process's too: one window when the app
//! closes with agent sessions held and when it stops answering, with the same
//! words; its rules are there.
//!
//! From 2.1.3-beta.38 (RECP3 PR 3) the tray also tells when the app itself
//! stops answering, with no session held as with some:
//! - every `WINDOW_LOOK` while the app process runs, and at no other time, it
//!   asks the app's top-level window (its first visible one with no owner,
//!   then that same window while it is the app's: Windows hides a hung one
//!   behind its ghost) for `WM_NULL` with `SendMessageTimeoutW` and
//!   `SMTO_ABORTIFHUNG`, waiting at most `ANSWER_WAIT`; from 2.1.3-beta.38
//!   (SMF38) a window is hung (`Hang`, `hang_verdict`) only when Windows
//!   itself says so (the ask came back at once, before `ANSWER_WAIT`,
//!   unanswered, and `IsHungAppWindow` agrees: `ask_of`) or once unanswered
//!   asks span `HUNG_AFTER` (10 s), none answered between them (the asks are
//!   all it sees). The window not answering is the main process not
//!   answering; two stalls of about a second, a look apart, are not a hang;
//! - at the same look it reads the running mark, where the app says its
//!   window's page does not answer (`"window":"unresponsive"`, manager.ts
//!   `noteWindowStall`, from Electron's unresponsive and responsive events:
//!   window-watch.ts, the beta.34 freeze tracking's own watch);
//! - either one shows the app as not responding (`with_stall`: the same amber
//!   icon, tip and notice as a silent app; no new state or colour), and both
//!   clearing ends it. Neither counts while the mark says "update"
//!   (`app_stalled`), and a stall that begins within `WOKE_QUIET` of a wake
//!   gives no notice, as before;
//! - from 2.1.3-beta.39 (FRZ39) the icon and its tip say it as they did (at
//!   `HUNG_AFTER` for a window that does not answer, at `SETTLE` for sessions
//!   let go of), and the notice waits until the app has been silent for
//!   `notice::NOTICE_AFTER` (20 s): the longest of the three silences
//!   (`quiet_for`: the sessions', `Hang::quiet` and the page's `Since`), looked
//!   at again when it can reach that (`until_notice`). A freeze of ten or
//!   fifteen seconds shows the amber icon and no window.
//!
//! With `--agents` (the app routes agent sessions through the helper, on by
//! default from 2.1.3-beta.38) the tray's first start for a store shows one
//! quiet Windows notification from its icon (`FIRST_TITLE`, `first_text`;
//! `NIF_INFO` with `NIIF_NOSOUND` and `NIIF_RESPECT_QUIET_TIME`, no large
//! icon), once per Windows user and store: once Windows has taken it, the tray
//! leaves the mark `TOLD` in the store, and a store that has it is not told
//! again. Nothing is written in the app's resources folder.
//!
//! A look that comes `SLEPT` or more after it was due came after the PC slept: the silence count
//! starts again (`Silence::restart`), so a sleep is never read as an app that stopped answering.
//! While the app runs and answers no look is due, so a sleep then makes no look late: the tray
//! hears Windows say the PC woke (`WM_POWERBROADCAST`), and a stall that begins within `WOKE_QUIET`
//! of it (`woke`) is the sleep's, so it gives no notice; the icon still says it.
//! The running mark the app leaves beside the store (`MARK`, manager.ts
//! `markReason`) says "update" when the app closed for an update (`Went`):
//! the notice then waits for the new version.
//!
//! Once the app process is gone and no agent session is held, the tray ends.
//! It counts the agent sessions the app comes back for only (`counted`): a
//! tab's, on its 30-minute clock. A plain terminal is neither counted nor
//! ended here, and neither is an agent hold on a clock of `RED_WITHIN` or
//! less, which is a run of the app's own (Insights' report, on the helper's
//! two-minute default; the next start ends it) or a session an older version
//! started.
//!
//! It reads the store when the store changes (a holder rewrites its record on
//! each attach and let-go, and removes it at its end), when the app process
//! ends (it waits on its handle), when a starter hands it another app
//! process, when its menu opens and closes, once the silence can reach
//! `SETTLE`, and every `CLOSED_LOOK` while the app is gone (a holder that
//! crashed leaves its record), and at no other message: a pointer over the
//! icon reads nothing. When the store's change notification cannot be had (or
//! stops working), it reads the store every `CLOSED_LOOK` in every state
//! instead. The icon and its tip change only when what they show changes
//! (`Look`), not at each reading. Nothing is animated.
//!
//! Its menu (left click, right click or the keyboard) is Windows' own: a
//! greyed two-line header, then "Open AI Dev Conductor" (the default item;
//! it starts the installed app with the user's own environment, as the Start
//! menu does; greyed when the app named no installed program to open) and
//! "End all sessions" (greyed with none held). End all asks first, in a
//! Windows task dialog that names the operation ("End 5 sessions"), Cancel
//! the default and Escape cancelling; then it ends each agent session held
//! when the menu opened as the app's End does (`term.end` to its holder).
//!
//! The pieces that are not Windows' own (the states, texts, command line,
//! store key, icon frames and the ending of held sessions) are here for every
//! system, so their tests run on each OS the Helper job runs on. The icons are
//! embedded (`helper/assets/tray/`, made by `scripts/export-tray-icons.mjs`);
//! nothing is drawn at run time.
//!
//! Unsafe code: on Windows only, the window, the notification-area icon, the
//! menu, the dialog, the mutex, the waits and the app's start. shell32
//! (Shell_NotifyIconW), comctl32 (TaskDialogIndirect), userenv
//! (CreateEnvironmentBlock) and the activation-context calls are loaded from
//! the system folder at run time, so no other mode loads them, and user32,
//! gdi32 and shcore stay delay-loaded (`helper/.cargo/config.toml`). Each
//! block says why it is sound (`// SAFETY:`); `tests/unsafe_notes.rs` keeps
//! that so.
#![allow(unsafe_code)]

use crate::client::Client;
use crate::frame::{Body, Frame};
use crate::json::Value;
use crate::store::{self, Lifetime, Record};
use std::collections::HashSet;
use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{Duration, Instant};

/// The starter's name (`main.rs`; askpass.rs HELPER_COMMANDS).
pub const COMMAND: &str = "tray";
/// The tray's own mode, which the starter starts; not a public command.
pub const HIDDEN: &str = "__tray";
/// The product, as every text here and the notice's name it: the build's
/// (build.rs reads the app's package.json `build.productName`, and falls back
/// to `version_info::FALLBACK_PRODUCT`), so a rename needs no change here and
/// the keeper's version resource names the same product.
pub const PRODUCT: &str = env!("AICC_PRODUCT_NAME");
/// The menu's default item.
pub const OPEN_ITEM: &str = concat!("Open ", env!("AICC_PRODUCT_NAME"));
/// The menu's item that ends every held agent session.
pub const END_ALL_ITEM: &str = "End all sessions";
/// How long every held session stays let go of before the tray calls the
/// app not responding: one ping of the app's, so a connection the app makes
/// again at once does not turn the icon amber.
pub const SETTLE: Duration = Duration::from_secs(15);
/// How often the tray reads the store while the app is gone.
pub const CLOSED_LOOK: Duration = Duration::from_secs(5);
/// The light turns red once the first held session ends within this.
pub const RED_WITHIN: Duration = Duration::from_secs(5 * 60);
/// A look that comes this long or more after it was due came after the PC
/// slept: the longest wait the tray asks for is `SETTLE`.
pub const SLEPT: Duration = Duration::from_secs(60);
/// How long after the PC wakes a stall that begins is the sleep's, not the
/// app's (`woke`): a holder lets the app's connection go once the app has
/// sent nothing for `serve::IDLE_TIMEOUT` (a sleep longer than that does it
/// at the wake), the silence then needs `SETTLE` to read as a stall, and
/// `CLOSED_LOOK` more covers the record's write and the looks' own timing.
pub const WOKE_QUIET: Duration = Duration::from_secs(crate::serve::IDLE_TIMEOUT.as_secs() + SETTLE.as_secs() + CLOSED_LOOK.as_secs());
/// Each icon's frames, in pixels.
pub const SIZES: [u32; 7] = [16, 20, 24, 32, 40, 48, 64];
/// The first word of each line the starter prints.
pub const LINE: &str = "AICC-TRAY";
/// How long the starter waits for a new tray's window.
pub const START_WAIT: Duration = Duration::from_secs(10);
/// How long ending one held session may take.
pub const END_WAIT: Duration = Duration::from_secs(10);
/// The app's running mark, in the folder that holds the store (manager.ts
/// MARKER): there while the app runs, removed at a normal quit, and written
/// again with `"reason":"update"` when an update lets go of its sessions.
pub const MARK: &str = "app-running.json";
/// The longest mark read: the app's is under 100 bytes.
const MARK_MAX_BYTES: u64 = 4096;
/// The word after the pid on the starter's line for a tray left in the
/// app's job (`detach::Detached::in_starters_job`), which ends with that job.
pub const INSIDE_JOB: &str = "inside-job";
pub const EXIT_FAILED: u8 = 1;
pub const EXIT_USAGE: u8 = 2;
/// The hidden mode: another tray holds this store's mutex.
pub const EXIT_ANOTHER: u8 = 3;
/// macOS and Linux: there is no tray.
pub const EXIT_NOT_HERE: u8 = 4;

/// How often the tray asks the app's window to answer, and reads the running
/// mark for its page, while the app process runs (`Hang`, `app_stalled`).
pub const WINDOW_LOOK: Duration = Duration::from_secs(5);
/// How long an unbroken run of unanswered asks of the app's window spans
/// before the tray calls it hung on its own reading (`hang_verdict`): two
/// asks a `WINDOW_LOOK` apart never do, so two stalls of about a second do
/// not read as hung. Windows' own word needs no span: it counts a window
/// hung once its thread has taken no message for 5 seconds, and then an ask
/// under `SMTO_ABORTIFHUNG` comes back at once (`Ask::HungByWindows`).
pub const HUNG_AFTER: Duration = Duration::from_secs(10);
/// How long one ask of the app's window waits for its answer.
pub const ANSWER_WAIT: Duration = Duration::from_secs(1);
/// The mark, in the store, that the tray has told this Windows user it keeps
/// sessions (`FIRST_TITLE`); manager.ts STORE_TOLD.
pub const TOLD: &str = ".told";
/// The first notice's title.
pub const FIRST_TITLE: &str = "Sessions are kept here";

const USAGE: &str = "usage: aicc-helper tray --store <folder> (--app-pid <n> [--open <app .exe>] [--agents] | --end)";

/// The four icons, one a state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Light {
    Grey,
    Green,
    Amber,
    Red,
}

impl Light {
    pub const ALL: [Light; 4] = [Light::Grey, Light::Green, Light::Amber, Light::Red];

    /// The light's ICO, as embedded.
    pub fn icon(self) -> &'static [u8] {
        match self {
            Light::Grey => &include_bytes!("../assets/tray/grey.ico")[..],
            Light::Green => &include_bytes!("../assets/tray/green.ico")[..],
            Light::Amber => &include_bytes!("../assets/tray/amber.ico")[..],
            Light::Red => &include_bytes!("../assets/tray/red.ico")[..],
        }
    }

    #[cfg_attr(not(windows), allow(dead_code))]
    fn index(self) -> usize {
        match self {
            Light::Grey => 0,
            Light::Green => 1,
            Light::Amber => 2,
            Light::Red => 3,
        }
    }
}

/// How the app went, by the running mark it left beside the store (`MARK`;
/// manager.ts `writeMarker`, `markReason`). The notice reads it
/// (`notice::Rules`); what is shown in the notification area does not.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Went {
    /// No mark: a normal quit removes it (and asks each held session to
    /// end), so the notice says nothing.
    Quit,
    /// The mark says "update": the app closed for an update, and the new
    /// version takes the sessions back, so the notice waits for it
    /// (`notice::UPDATE_QUIET`).
    Update,
    /// A mark that does not say "update": a crash, an end in Task Manager,
    /// or a run that ended while a session an update kept still waited for
    /// its tab ("kept"); a mark that is there but does not read counts as
    /// one too, so a notice is never left out for a crash.
    Crashed,
}

/// How the app went, by the mark's bytes (None: no mark).
pub fn went_of(mark: Option<&[u8]>) -> Went {
    match mark {
        None => Went::Quit,
        Some(bytes) if crate::json::parse(bytes).ok().map_or(false, |v| v.get("reason").and_then(Value::as_str) == Some("update")) => Went::Update,
        Some(_) => Went::Crashed,
    }
}

/// The mark in the folder that holds `store`, read now (at most
/// `MARK_MAX_BYTES`; a longer one is not the app's): Ok(None) when it is not
/// there, Err when it is there and cannot be read.
pub fn read_mark(store: &Path) -> Result<Option<Vec<u8>>, ()> {
    let path = store.parent().ok_or(())?.join(MARK);
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(()),
    };
    let mut bytes = Vec::new();
    if file.take(MARK_MAX_BYTES + 1).read_to_end(&mut bytes).is_err() || bytes.len() as u64 > MARK_MAX_BYTES {
        return Err(());
    }
    Ok(Some(bytes))
}

/// How the app went, by the mark in the folder that holds `store`, read now
/// (`read_mark`). Only a mark that is not there reads as a quit: one that
/// cannot be opened or read is a crash's.
pub fn went(store: &Path) -> Went {
    match read_mark(store) {
        Ok(mark) => went_of(mark.as_deref()),
        Err(()) => Went::Crashed,
    }
}

/// Whether the running mark says the page of the window of the app process
/// `app_pid` does not answer (`"window":"unresponsive"`; manager.ts
/// `noteWindowStall`). Only the mark that process wrote (its `pid`) counts: a
/// mark an earlier run left (a crash while its page did not answer) says
/// nothing about this one. A mark that does not read says nothing.
pub fn page_stalled_of(mark: Option<&[u8]>, app_pid: u32) -> bool {
    mark.and_then(|bytes| crate::json::parse(bytes).ok())
        .map_or(false, |v| v.get("pid").and_then(Value::as_u64) == Some(u64::from(app_pid)) && v.get("window").and_then(Value::as_str) == Some("unresponsive"))
}

/// Whether the app process `app_pid`, running, does not answer: its window is
/// hung (`Hang`) or its mark says its page does not answer. Neither counts
/// while the mark says "update": the app is closing for an update, which the
/// notice's update rule covers (`notice::UPDATE_QUIET`).
pub fn app_stalled(window_hung: bool, mark: Option<&[u8]>, app_pid: u32) -> bool {
    went_of(mark) != Went::Update && (window_hung || page_stalled_of(mark, app_pid))
}

/// What one ask of the app's window found (`window_answers`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ask {
    /// It answered within `ANSWER_WAIT`.
    Answered,
    /// It did not answer within `ANSWER_WAIT`.
    Missed,
    /// It came back unanswered at once, before `ANSWER_WAIT`: Windows already
    /// counts the window as hung (`SMTO_ABORTIFHUNG` does not wait for one).
    HungByWindows,
}

/// One ask from what it came back with (`window_answers`): whether it was
/// answered, how long it waited, and whether Windows counts the window as
/// hung (`IsHungAppWindow`). Unanswered at once, before `ANSWER_WAIT`, with
/// Windows' word: `HungByWindows`. Unanswered at once without it (a window
/// gone between the look and the ask), or after the wait: `Missed`.
pub fn ask_of(answered: bool, waited: Duration, hung_by_windows: bool) -> Ask {
    if answered {
        Ask::Answered
    } else if waited < ANSWER_WAIT && hung_by_windows {
        Ask::HungByWindows
    } else {
        Ask::Missed
    }
}

/// An unbroken run of unanswered asks of the app's window (`hang_verdict`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Misses {
    /// The run's first ask.
    pub since: Instant,
    /// Whether Windows called the window hung during the run
    /// (`Ask::HungByWindows`).
    pub windows_said: bool,
}

/// The hang rule, pure (`Hang::look`): from the run of misses before this
/// ask (None: no run), this ask at `now` (None: the app has no window to
/// ask), the run after it and whether the window is hung. It is hung only
/// when Windows itself says so (an ask that came back at once, unanswered:
/// `Ask::HungByWindows`, which holds for the rest of the run) or once the
/// run spans `HUNG_AFTER`, so two short stalls a look apart never read as
/// hung. An answer, or no window to ask, ends a run.
pub fn hang_verdict(run: Option<Misses>, ask: Option<Ask>, now: Instant) -> (Option<Misses>, bool) {
    let run = match ask {
        Some(Ask::Answered) | None => return (None, false),
        Some(Ask::Missed) => run.unwrap_or(Misses { since: now, windows_said: false }),
        Some(Ask::HungByWindows) => Misses { windows_said: true, ..run.unwrap_or(Misses { since: now, windows_said: true }) },
    };
    (Some(run), run.windows_said || now.saturating_duration_since(run.since) >= HUNG_AFTER)
}

/// The app's window, asked at each `WINDOW_LOOK`, judged by `hang_verdict`.
#[derive(Debug, Default)]
pub struct Hang {
    run: Option<Misses>,
}

impl Hang {
    pub fn new() -> Hang {
        Hang::default()
    }

    /// One ask at `now` (None: the app has no window to ask, starting or
    /// closing). Whether it is hung.
    pub fn look(&mut self, ask: Option<Ask>, now: Instant) -> bool {
        let (run, hung) = hang_verdict(self.run, ask, now);
        self.run = run;
        hung
    }

    /// A new app process: what the old one's window did says nothing about it.
    pub fn reset(&mut self) {
        self.run = None;
    }

    /// The PC slept (`slept`): a miss under way counts from `now`, and what
    /// Windows said before the sleep no longer stands, so a sleep is never
    /// read as a hung window.
    pub fn restart(&mut self, now: Instant) {
        if let Some(run) = self.run.as_mut() {
            *run = Misses { since: now, windows_said: false };
        }
    }

    /// How long the window has gone unanswered, as of `now`: the run of
    /// misses so far (None: it answered, or there is no window to ask).
    pub fn quiet(&self, now: Instant) -> Option<Duration> {
        self.run.map(|run| now.saturating_duration_since(run.since))
    }
}

/// When something began, while it holds: the app's page not answering
/// (`page_stalls`), whose running mark says it does but not for how long.
#[derive(Debug, Default)]
pub struct Since {
    at: Option<Instant>,
}

impl Since {
    pub fn new() -> Since {
        Since::default()
    }

    /// One look at `now`: it holds, or it does not (which ends it).
    pub fn look(&mut self, holds: bool, now: Instant) {
        if holds {
            self.at.get_or_insert(now);
        } else {
            self.at = None;
        }
    }

    /// How long it has held, as of `now`; None while it does not.
    pub fn age(&self, now: Instant) -> Option<Duration> {
        self.at.map(|at| now.saturating_duration_since(at))
    }

    /// The PC slept (`slept`): what held counts from `now`.
    pub fn restart(&mut self, now: Instant) {
        if self.at.is_some() {
            self.at = Some(now);
        }
    }

    /// A new app process, or none: nothing holds.
    pub fn reset(&mut self) {
        self.at = None;
    }
}

/// Whether the app's mark says its page does not answer, and the app is not
/// closing for an update (`app_stalled`'s page half).
pub fn page_stalls(mark: Option<&[u8]>, app_pid: u32) -> bool {
    went_of(mark) != Went::Update && page_stalled_of(mark, app_pid)
}

/// How long the app has been silent: the longest of its silences, each as
/// long as the tray has seen it unbroken (the held sessions let go of, the
/// window's unanswered asks, the page's mark). Zero when none holds. The
/// notice of a stall waits for `notice::NOTICE_AFTER` of it; the icon does not.
pub fn quiet_for(sessions: Option<Duration>, window: Option<Duration>, page: Option<Duration>) -> Duration {
    [sessions, window, page].into_iter().flatten().max().unwrap_or(Duration::ZERO)
}

/// How long until a stall of `quiet` has lasted `notice::NOTICE_AFTER`, when
/// the tray must look again for its notice; None once it has.
pub fn until_notice(quiet: Duration) -> Option<Duration> {
    crate::notice::NOTICE_AFTER.checked_sub(quiet).filter(|left| !left.is_zero())
}

/// The decision with the app's own stall (`app_stalled`) in it: an app that
/// runs and does not answer is not responding, as a silent one is, with the
/// same icon, tip and notice. Every other decision stands.
pub fn with_stall(decision: Decision, stalled: bool) -> Decision {
    match decision {
        Decision::Show(Shown::Running { sessions }) if stalled => Decision::Show(Shown::NotResponding { sessions }),
        other => other,
    }
}

/// The first notice's text.
pub fn first_text() -> String {
    format!("If {PRODUCT} crashes or updates, your sessions keep running for 30 minutes. Quitting ends them.")
}

/// Whether this Windows user has been told about `store` (`TOLD` there).
pub fn told(store: &Path) -> bool {
    store.join(TOLD).exists()
}

/// Leave the mark that this Windows user has been told about `store`.
pub fn mark_told(store: &Path) -> std::io::Result<()> {
    std::fs::OpenOptions::new().write(true).create(true).truncate(false).open(store.join(TOLD)).map(|_| ())
}

/// Whether a tray started with `start` gives the first notice: the app routes
/// agent sessions through the helper and this store has not been told.
pub fn first_notice_due(start: &Start) -> bool {
    start.agents && !told(&start.store)
}

/// The app process the tray was handed, as it last saw it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum App {
    Running,
    /// Gone this long ago (the tray saw it end, or could not find it), and
    /// how it went.
    Gone { gone_for: Duration, went: Went },
}

/// What a read of the store gives the tray.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Reading {
    /// The held agent sessions.
    pub sessions: usize,
    /// The shortest away clock among them; None when none has one.
    pub away: Option<Duration>,
}

/// Whether the tray counts `rec`: an agent session the app comes back for.
/// The app gives each tab's agent hold on Windows a 30-minute clock
/// (manager.ts `AGENT_AWAY_SECS`). A hold whose whole clock is `RED_WITHIN`
/// or less is not one: a run of the app's own (Insights' report keeps the
/// helper's two-minute default, and the next start ends it), or a session a
/// version before 2.1.3-beta.38 started. Counted, it would turn the light red
/// the moment the app went, and the count and the minutes would speak for
/// sessions that do not wait half an hour. A hold with no clock is counted.
pub fn counted(rec: &Record) -> bool {
    store::is_agent(&rec.session)
        && match rec.lifetime {
            Lifetime::Away(secs) => Duration::from_secs(secs) > RED_WITHIN,
            Lifetime::UntilEnded => true,
        }
}

impl Reading {
    /// The held agent sessions of `records` (records of running holders)
    /// that the tray counts (`counted`).
    pub fn of(records: &[Record]) -> Reading {
        let mut reading = Reading::default();
        for rec in records.iter().filter(|r| counted(r)) {
            reading.sessions += 1;
            if let Lifetime::Away(secs) = rec.lifetime {
                let away = Duration::from_secs(secs);
                reading.away = Some(reading.away.map_or(away, |a| a.min(away)));
            }
        }
        reading
    }
}

/// What the icon, its tip and the menu's header say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shown {
    Starting,
    Running { sessions: usize },
    NotResponding { sessions: usize },
    /// The app is gone; `left` is how long until the first held session
    /// ends by its clock, None when none has a clock.
    Closed { sessions: usize, left: Option<Duration> },
}

/// What the tray does after a reading.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Decision {
    Show(Shown),
    End,
}

/// The state from the facts: the app process (None before the first
/// reading), the held agent sessions, and how long every held session has
/// been let go of after one was seen attached (`Silence`).
pub fn decide(app: Option<App>, reading: Reading, silent_for: Option<Duration>) -> Decision {
    match app {
        None => Decision::Show(Shown::Starting),
        Some(App::Running) if silent_for.map_or(false, |s| s >= SETTLE) => Decision::Show(Shown::NotResponding { sessions: reading.sessions }),
        Some(App::Running) => Decision::Show(Shown::Running { sessions: reading.sessions }),
        Some(App::Gone { .. }) if reading.sessions == 0 => Decision::End,
        Some(App::Gone { gone_for, .. }) => Decision::Show(Shown::Closed { sessions: reading.sessions, left: reading.away.map(|away| left_after(away, gone_for)) }),
    }
}

/// How long a held session with the away clock `away` still runs, the app
/// process gone `gone_for` ago: its clock runs from the holder's last look
/// that found the process. The holder's clock thread wakes every
/// `serve::TICK` and looks once `serve::APP_LOOK_EVERY` has passed, so that
/// look is at most both before the process went.
pub fn left_after(away: Duration, gone_for: Duration) -> Duration {
    away.saturating_sub(crate::serve::APP_LOOK_EVERY + crate::serve::TICK).saturating_sub(gone_for)
}

/// Just past the moment the countdown's whole minutes change.
const MINUTE_EDGE: Duration = Duration::from_millis(1);

/// How long until `left_text(left)` reads another minute: None while it
/// reads "under a minute", which it does down to 0.
fn until_minutes_change(left: Duration) -> Option<Duration> {
    let secs = left.as_secs();
    if secs < 60 {
        return None;
    }
    Some(left - Duration::from_secs(secs / 60 * 60) + MINUTE_EDGE)
}

/// When the tray must read again with no event to wake it: while the app is
/// gone, every `CLOSED_LOOK` (a holder that crashed leaves its record) and
/// sooner when the countdown's whole minutes change before then; once the
/// silence would reach `SETTLE`. None: on the next event only.
pub fn next_look(shown: &Shown, silent_for: Option<Duration>) -> Option<Duration> {
    match (shown, silent_for) {
        (Shown::Closed { left, .. }, _) => Some(left.and_then(until_minutes_change).map_or(CLOSED_LOOK, |change| change.min(CLOSED_LOOK))),
        (Shown::Running { .. }, Some(silent)) => Some(SETTLE.saturating_sub(silent)),
        _ => None,
    }
}

/// "no sessions", "1 session", "5 sessions".
pub fn sessions_text(n: usize) -> String {
    match n {
        0 => "no sessions".to_string(),
        1 => "1 session".to_string(),
        n => format!("{n} sessions"),
    }
}

/// The time left in whole minutes, rounded down; under one, "under a minute".
pub fn left_text(left: Duration) -> String {
    match left.as_secs() {
        s if s < 60 => "under a minute".to_string(),
        s => format!("{} min", s / 60),
    }
}

/// The same, spelled out: "27 minutes", "1 minute", "under a minute".
pub fn minutes_text(left: Duration) -> String {
    match left.as_secs() / 60 {
        0 => "under a minute".to_string(),
        1 => "1 minute".to_string(),
        n => format!("{n} minutes"),
    }
}

/// Whether a look that was due at `due` and comes at `now` came after the
/// PC slept: `SLEPT` or more late. No look due, never.
pub fn slept(due: Option<Instant>, now: Instant) -> bool {
    due.map_or(false, |due| now.checked_duration_since(due).map_or(false, |late| late >= SLEPT))
}

/// Whether a look at `now` comes within `WOKE_QUIET` of the PC's last wake
/// (`resumed`, when Windows said so): a stall that begins then is the
/// sleep's (`notice::Facts::late`). No wake heard, never.
pub fn woke(resumed: Option<Instant>, now: Instant) -> bool {
    resumed.map_or(false, |at| now.checked_duration_since(at).map_or(true, |since| since < WOKE_QUIET))
}

fn capitalized(text: String) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => text,
    }
}

impl Shown {
    pub fn light(&self) -> Light {
        match self {
            Shown::Starting => Light::Grey,
            Shown::Running { .. } => Light::Green,
            Shown::NotResponding { .. } => Light::Amber,
            Shown::Closed { left: Some(left), .. } if *left <= RED_WITHIN => Light::Red,
            Shown::Closed { .. } => Light::Amber,
        }
    }

    /// The icon's tip (at most 127 UTF-16 units, as Windows holds).
    pub fn tooltip(&self) -> String {
        match *self {
            Shown::Starting => format!("{PRODUCT} is starting"),
            Shown::Running { sessions } => format!("{PRODUCT}: {} running", sessions_text(sessions)),
            Shown::NotResponding { sessions: 0 } => format!("{PRODUCT} is not responding"),
            Shown::NotResponding { sessions } => format!("{PRODUCT} is not responding. {} still running", sessions_text(sessions)),
            Shown::Closed { sessions, left: Some(left) } => format!("{PRODUCT} closed. {} held, {} left.", sessions_text(sessions), minutes_text(left)),
            Shown::Closed { sessions, left: None } => format!("{PRODUCT} closed. {} held.", sessions_text(sessions)),
        }
    }

    /// What the notification area shows for this state.
    pub fn look(&self) -> Look {
        Look { light: self.light(), tip: self.tooltip() }
    }

    /// The menu's greyed header: its first line, and its second.
    pub fn header(&self) -> (String, Option<String>) {
        match *self {
            Shown::Starting => (format!("{PRODUCT} is starting"), None),
            Shown::Running { sessions } => (format!("{PRODUCT} is running"), Some(capitalized(format!("{} running", sessions_text(sessions))))),
            Shown::NotResponding { sessions: 0 } => (format!("{PRODUCT} is not responding"), Some("No sessions running".to_string())),
            Shown::NotResponding { sessions } => (format!("{PRODUCT} is not responding"), Some(capitalized(format!("{} still running", sessions_text(sessions))))),
            Shown::Closed { sessions, left } => {
                let mut second = format!("{} held", sessions_text(sessions));
                if let Some(left) = left {
                    second.push_str(&format!(" \u{b7} {} left", left_text(left)));
                }
                (format!("{PRODUCT} closed"), Some(capitalized(second)))
            }
        }
    }
}

/// What the notification area shows: the icon and its tip. The tray changes
/// them only when this changes, not at each reading: a closed reading's time
/// left differs at every one, its whole minutes do not.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Look {
    pub light: Light,
    pub tip: String,
}

/// The starter's words for a tray it started: `started <pid>`, and
/// `inside-job` after them for a tray left in the app's job.
pub fn started_words(pid: u32, in_starters_job: bool) -> String {
    if in_starters_job {
        format!("started {pid} {INSIDE_JOB}")
    } else {
        format!("started {pid}")
    }
}

/// End all's confirmation: its question, and the button that ends them.
pub fn confirm_texts(n: usize) -> (String, String) {
    let what = sessions_text(n);
    (format!("End {what}?"), format!("End {what}"))
}

/// Whether the app has gone quiet: every held session let go of, after the
/// tray saw one of them attached while this app process ran. A holder lets
/// the app's connection go only after `serve::IDLE_TIMEOUT` with nothing from
/// it (and at the app's own detach), so with no session seen attached there
/// is nothing to tell by, and nothing is called silent.
#[derive(Debug, Default)]
pub struct Silence {
    seen: HashSet<String>,
    since: Option<Instant>,
}

impl Silence {
    pub fn new() -> Silence {
        Silence::default()
    }

    /// Look at the held sessions now (each id, and whether it is attached):
    /// how long the app has been silent, or None.
    pub fn look(&mut self, held: &[(&str, bool)], now: Instant) -> Option<Duration> {
        for (sid, attached) in held {
            if *attached {
                self.seen.insert(sid.to_string());
            }
        }
        self.seen.retain(|s| held.iter().any(|(sid, _)| *sid == s.as_str()));
        let silent = !held.is_empty() && held.iter().all(|(_, attached)| !*attached) && held.iter().any(|(sid, _)| self.seen.contains(*sid));
        if silent {
            let since = *self.since.get_or_insert(now);
            Some(now.saturating_duration_since(since))
        } else {
            self.since = None;
            None
        }
    }

    /// A new app process: what the old one attached says nothing about it.
    pub fn reset(&mut self) {
        self.seen.clear();
        self.since = None;
    }

    /// The PC slept (`slept`): a silence under way counts from `now`, so a
    /// sleep is never read as an app that stopped answering. The holders let
    /// the app's connection go after a sleep longer than their idle time, and
    /// the app connects again once it runs: it has `SETTLE` from now.
    pub fn restart(&mut self, now: Instant) {
        if self.since.is_some() {
            self.since = Some(now);
        }
    }
}

/// One frame of an ICO: its side in pixels, and its PNG.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IconFrame<'a> {
    pub size: u32,
    pub png: &'a [u8],
}

/// The frames of an ICO (`scripts/export-tray-icons.mjs` packIco): square
/// ones only. An error says what is wrong with the file.
pub fn ico_frames(ico: &[u8]) -> Result<Vec<IconFrame<'_>>, String> {
    let u16_at = |at: usize| ico.get(at..at + 2).map(|b| u16::from_le_bytes([b[0], b[1]]));
    if u16_at(0) != Some(0) || u16_at(2) != Some(1) {
        return Err("not an icon file".to_string());
    }
    let count = usize::from(u16_at(4).ok_or("not an icon file")?);
    let mut frames = Vec::with_capacity(count);
    for i in 0..count {
        let at = 6 + 16 * i;
        let entry = ico.get(at..at + 16).ok_or("the icon names more frames than it holds")?;
        let side = |b: u8| if b == 0 { 256 } else { u32::from(b) };
        let (width, height) = (side(entry[0]), side(entry[1]));
        if width != height {
            return Err(format!("frame {i} is not square"));
        }
        let bytes = u32::from_le_bytes([entry[8], entry[9], entry[10], entry[11]]) as usize;
        let offset = u32::from_le_bytes([entry[12], entry[13], entry[14], entry[15]]) as usize;
        let png = offset.checked_add(bytes).and_then(|end| ico.get(offset..end)).ok_or_else(|| format!("frame {i} runs past the end of the file"))?;
        frames.push(IconFrame { size: width, png });
    }
    Ok(frames)
}

/// The frame to draw at `want` pixels: the smallest that is at least that
/// large (Windows scales it down), else the largest.
pub fn pick<'a>(frames: &'a [IconFrame<'a>], want: u32) -> Option<&'a IconFrame<'a>> {
    frames.iter().filter(|f| f.size >= want).min_by_key(|f| f.size).or_else(|| frames.iter().max_by_key(|f| f.size))
}

/// The width and height a PNG's IHDR gives; None when it is not a PNG.
pub fn png_size(png: &[u8]) -> Option<(u32, u32)> {
    if png.len() < 24 || !png.starts_with(b"\x89PNG\r\n\x1a\n") || &png[12..16] != b"IHDR".as_slice() {
        return None;
    }
    let be = |at: usize| u32::from_be_bytes([png[at], png[at + 1], png[at + 2], png[at + 3]]);
    Some((be(16), be(20)))
}

/// A tray to start (or to hand the app process to).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Start {
    pub store: PathBuf,
    pub app_pid: u32,
    /// The app to start from the menu: an absolute path to an .exe.
    pub open: Option<PathBuf>,
    /// 2.1.3-beta.38: the app routes agent sessions through the helper
    /// (`--agents`), so a first start for the store gives the first notice.
    pub agents: bool,
}

/// What the command line asks for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Request {
    Start(Start),
    End { store: PathBuf },
}

/// The starter's options (and the hidden mode's, which takes a `Start`):
/// each once, nothing unknown, the store an absolute folder, the app
/// process id 1 or more, `--open` an absolute path ending in `.exe`,
/// `--agents` with a start only, and `--end` with `--store` alone.
pub fn parse(args: &[String]) -> Result<Request, String> {
    let (mut store, mut pid, mut open, mut end, mut agents) = (None::<String>, None::<String>, None::<String>, false, false);
    let mut i = 0;
    while i < args.len() {
        let name = args[i].as_str();
        if name == "--end" || name == "--agents" {
            let flag = if name == "--end" { &mut end } else { &mut agents };
            if *flag {
                return Err(format!("{name} is given twice"));
            }
            *flag = true;
            i += 1;
            continue;
        }
        let slot = match name {
            "--store" => &mut store,
            "--app-pid" => &mut pid,
            "--open" => &mut open,
            _ => return Err(format!("unknown option {name}")),
        };
        let value = args.get(i + 1).ok_or_else(|| format!("{name} needs a value"))?;
        if slot.is_some() {
            return Err(format!("{name} is given twice"));
        }
        *slot = Some(value.clone());
        i += 2;
    }
    let store = match store {
        Some(s) if Path::new(&s).is_absolute() => PathBuf::from(s),
        Some(_) => return Err("--store must be an absolute folder".to_string()),
        None => return Err("tray needs --store".to_string()),
    };
    if end {
        if pid.is_some() || open.is_some() || agents {
            return Err("--end takes --store alone".to_string());
        }
        return Ok(Request::End { store });
    }
    let app_pid = match pid.as_deref().map(str::parse::<u32>) {
        Some(Ok(p)) if p > 0 => p,
        Some(_) => return Err("--app-pid needs a process id".to_string()),
        None => return Err("tray needs --app-pid or --end".to_string()),
    };
    let open = match open {
        None => None,
        Some(o) => {
            let path = PathBuf::from(o);
            let exe = path.extension().map_or(false, |e| e.eq_ignore_ascii_case("exe"));
            if !path.is_absolute() || !exe {
                return Err("--open must be the absolute path of an .exe".to_string());
            }
            Some(path)
        }
    };
    Ok(Request::Start(Start { store, app_pid, open, agents }))
}

/// A path's key: FNV-1a (64 bits) of its text in lower case, with no
/// separator at its end. Windows paths are not case-sensitive.
pub fn store_key(path: &Path) -> u64 {
    let text = path.to_string_lossy().to_lowercase();
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in text.trim_end_matches(['/', '\\']).bytes() {
        hash ^= u64::from(b);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// The title of the tray's hidden window, which the starter finds it by.
pub fn window_title(store: &Path) -> String {
    format!("aicc-helper tray {:016x}", store_key(store))
}

/// The mutex that keeps the tray of `store` single.
pub fn mutex_name(store: &Path) -> String {
    format!("Local\\aicc-helper-tray-{:016x}", store_key(store))
}

/// End each held session of `records` as the app's End does: connect to its
/// holder, answer its hello, ask `term.end`, and wait for `term.ended` or the
/// connection's end, up to `END_WAIT` each, all at once. How many are ended
/// (one that could not be asked counts once its holder is gone).
pub fn end_held(records: &[Record]) -> usize {
    std::thread::scope(|scope| {
        let ends: Vec<_> = records.iter().map(|rec| scope.spawn(move || end_one(rec) || !crate::pids::alive(rec.pid))).collect();
        ends.into_iter().map(|end| end.join().unwrap_or(false)).filter(|ended| *ended).count()
    })
}

fn end_one(rec: &Record) -> bool {
    let mut client = match Client::to_record(rec, END_WAIT) {
        Ok(c) => c,
        Err(_) => return false,
    };
    if client.ack().is_err() || client.send(Value::obj(vec![("t", Value::str("term.end")), ("id", Value::uint(1))])).is_err() {
        return false;
    }
    let deadline = Instant::now() + END_WAIT;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return false;
        }
        match client.recv(left) {
            Ok(Some(Frame { body: Body::Json(v), .. })) if v.get("t").and_then(Value::as_str) == Some("term.ended") => return true,
            Ok(Some(_)) => {}
            // The holder closed the connection: it has ended.
            Ok(None) => return true,
            Err(_) => return false,
        }
    }
}

fn strings(raw: &[OsString]) -> Option<Vec<String>> {
    raw.iter().map(|a| a.to_str().map(str::to_string)).collect()
}

// Written with writeln!, not eprintln!: a tray's standard error is a pipe
// the starter stops reading once the tray is up.
fn usage(msg: &str) -> ExitCode {
    let _ = writeln!(std::io::stderr(), "aicc-helper: {msg}\n{USAGE}");
    ExitCode::from(EXIT_USAGE)
}

/// `aicc-helper tray`: start the tray, hand it the app process, or ask it to
/// end (see the module comment).
pub fn command(raw: &[OsString]) -> ExitCode {
    let args = match strings(raw) {
        Some(a) => a,
        None => return usage("tray takes Unicode arguments only"),
    };
    let request = match parse(&args) {
        Ok(r) => r,
        Err(e) => return usage(&e),
    };
    #[cfg(windows)]
    {
        sys::command(&request)
    }
    #[cfg(not(windows))]
    {
        let _ = request;
        let _ = writeln!(std::io::stderr(), "aicc-helper: the tray is for Windows only");
        ExitCode::from(EXIT_NOT_HERE)
    }
}

/// `aicc-helper __tray`: the tray itself, until it ends.
pub fn hidden(raw: &[OsString]) -> ExitCode {
    let start = match strings(raw).as_deref().map(parse) {
        Some(Ok(Request::Start(start))) => start,
        _ => return ExitCode::from(EXIT_USAGE),
    };
    #[cfg(windows)]
    {
        ExitCode::from(sys::run(&start))
    }
    #[cfg(not(windows))]
    {
        let _ = start;
        ExitCode::from(EXIT_NOT_HERE)
    }
}

/// The tray on Windows: the starter, the window, the notification-area icon,
/// the menu, the confirmation, the app's start and the waits. Each unsafe
/// block has its own `SAFETY:` note (`tests/unsafe_notes.rs`).
#[cfg(windows)]
mod sys {
    use super::{
        app_stalled, ask_of, confirm_texts, counted, decide, end_held, first_notice_due, first_text, ico_frames, mark_told, mutex_name, next_look, page_stalls, pick, quiet_for, read_mark, slept, started_words,
        until_notice, went, window_title, with_stall, woke, App, Ask, Decision, Hang, Light, Look, Reading, Request, Shown, Silence, Since, Start, Went, ANSWER_WAIT, CLOSED_LOOK, END_ALL_ITEM, EXIT_ANOTHER,
        EXIT_FAILED, FIRST_TITLE, HIDDEN, LINE, OPEN_ITEM, PRODUCT, START_WAIT, WINDOW_LOOK,
    };
    use crate::cmdline::build_command_line;
    use crate::detach::{self, DetachedChild};
    use crate::notice::{self, Facts};
    use crate::store::{self, Record};
    use crate::winproc::{self, close, wide};
    use std::cell::{Cell, RefCell};
    use std::ffi::{c_void, OsString};
    use std::io::{Read, Write};
    use std::os::windows::ffi::OsStringExt;
    use std::path::{Path, PathBuf};
    use std::process::ExitCode;
    use std::thread::JoinHandle;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{GetLastError, BOOL, ERROR_ALREADY_EXISTS, HANDLE, HWND, INVALID_HANDLE_VALUE, LPARAM, LRESULT, POINT, WAIT_FAILED, WAIT_OBJECT_0, WPARAM};
    use windows_sys::Win32::Security::{TOKEN_DUPLICATE, TOKEN_IMPERSONATE, TOKEN_QUERY};
    use windows_sys::Win32::Storage::FileSystem::{FindCloseChangeNotification, FindFirstChangeNotificationW, FindNextChangeNotification, FILE_NOTIFY_CHANGE_FILE_NAME, FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SIZE};
    use windows_sys::Win32::System::ApplicationInstallationAndServicing::{ActivateActCtx, CreateActCtxW, ACTCTXW};
    use windows_sys::Win32::System::Diagnostics::Debug::{SetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX, SEM_NOOPENFILEERRORBOX};
    use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
    use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;
    use windows_sys::Win32::System::Threading::{
        CreateMutexW, GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW, CREATE_UNICODE_ENVIRONMENT, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        STARTUPINFOEXW, STARTUPINFOW,
    };
    use windows_sys::Win32::UI::HiDpi::{GetDpiForSystem, GetSystemMetricsForDpi, SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        AllowSetForegroundWindow, AppendMenuW, CreateIconFromResourceEx, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyIcon, DestroyMenu, DestroyWindow, DispatchMessageW, EnumWindows,
        FindWindowW, GetCursorPos, GetSystemMetrics, GetWindow, GetWindowThreadProcessId, IsHungAppWindow, IsWindow, IsWindowVisible, MessageBoxW, MsgWaitForMultipleObjects, PeekMessageW, PostMessageW, PostQuitMessage, RegisterClassExW, RegisterWindowMessageW,
        SendMessageTimeoutW, SetForegroundWindow, SetMenuDefaultItem, TrackPopupMenuEx, TranslateMessage, IDOK, LR_DEFAULTCOLOR, MB_DEFBUTTON2, MB_ICONWARNING, MB_OKCANCEL, MB_SETFOREGROUND,
        MF_GRAYED, MF_SEPARATOR, MF_STRING, MSG, PM_REMOVE, QS_ALLINPUT, SMTO_ABORTIFHUNG, SMTO_BLOCK, SM_CXSMICON, TPM_BOTTOMALIGN, TPM_NONOTIFY, TPM_RETURNCMD, TPM_RIGHTALIGN, TPM_RIGHTBUTTON,
        GW_OWNER, WM_APP, WM_CLOSE, WM_CONTEXTMENU, WM_LBUTTONUP, WM_NULL, WM_QUIT, WM_RBUTTONUP, WNDCLASSEXW, WS_EX_TOOLWINDOW, WS_POPUP,
    };

    /// The hidden window's class; its title is `window_title` of the store.
    const CLASS: &str = "aicc-helper tray";
    /// The icon's number among this window's icons.
    const ICON_ID: u32 = 1;
    /// The notification area's messages about the icon.
    const CALLBACK: u32 = WM_APP + 1;
    /// From the starter: take this app process (its id in wParam) in place of
    /// the one before.
    const HAND: u32 = WM_APP + 2;
    /// From the starter: end, if no agent session is held.
    const END: u32 = WM_APP + 3;
    /// From a starter of another copy of the helper: end now.
    const QUIT: u32 = WM_APP + 4;
    /// The tray's answer to HAND, and to an END it carries out.
    const ANSWER_TAKEN: usize = 1;
    /// The tray's answer to an END while sessions are held.
    const ANSWER_KEPT: usize = 2;
    /// How long a starter waits for a running tray's answer, or for another
    /// copy's tray to go.
    const ANSWER_WAIT_MS: u32 = 5000;
    /// The menu's two items.
    const ITEM_OPEN: usize = 1;
    const ITEM_END_ALL: usize = 2;
    /// The confirmation's End button (its Cancel is the dialog's own).
    const BUTTON_END: i32 = 100;
    /// `IDCANCEL`.
    const BUTTON_CANCEL: i32 = 2;
    /// `INFINITE`.
    const FOREVER: u32 = u32::MAX;
    /// `WAIT_TIMEOUT`: the wait's time ran out.
    const TIMED_OUT: u32 = 0x0000_0102;
    // shellapi.h
    const NIM_ADD: u32 = 0;
    const NIM_MODIFY: u32 = 1;
    const NIM_DELETE: u32 = 2;
    const NIM_SETVERSION: u32 = 4;
    const NIF_MESSAGE: u32 = 0x01;
    const NIF_ICON: u32 = 0x02;
    const NIF_TIP: u32 = 0x04;
    const NIF_SHOWTIP: u32 = 0x80;
    /// A notification from the icon (2.1.3-beta.38: the first notice).
    const NIF_INFO: u32 = 0x10;
    /// Its icon is `balloon_icon` (the key), small: no `NIIF_LARGE_ICON`.
    const NIIF_USER: u32 = 0x04;
    /// No sound.
    const NIIF_NOSOUND: u32 = 0x10;
    /// Held back while the user is in quiet time (a new user's first hour,
    /// presentation mode, focus assist).
    const NIIF_RESPECT_QUIET_TIME: u32 = 0x80;
    const NOTIFYICON_VERSION_4: u32 = 4;
    /// `NIN_SELECT` (WM_USER): a click on the icon, or Space on it.
    const NIN_SELECT: u32 = 0x0400;
    /// `NIN_KEYSELECT`: Enter on the icon.
    const NIN_KEYSELECT: u32 = NIN_SELECT | 1;
    // commctrl.h
    const TDF_ALLOW_DIALOG_CANCELLATION: i32 = 0x0008;
    const TDCBF_CANCEL_BUTTON: i32 = 0x0008;
    /// `TD_WARNING_ICON`, `MAKEINTRESOURCEW(-1)`.
    const TD_WARNING_ICON: usize = 0xFFFF;
    // winbase.h
    const ACTCTX_FLAG_ASSEMBLY_DIRECTORY_VALID: u32 = 0x0004;
    const ACTCTX_FLAG_RESOURCE_NAME_VALID: u32 = 0x0008;
    /// The manifest resources of shell32.dll that name Common Controls 6, in
    /// the order they are tried.
    const SHELL32_MANIFESTS: [u16; 2] = [124, 2];
    /// `CreateIconFromResourceEx`'s format version for icons.
    const ICON_FORMAT: u32 = 0x0003_0000;
    // winuser.h: Windows tells every top-level window the PC woke.
    const WM_POWERBROADCAST: u32 = 0x0218;
    const PBT_APMRESUMESUSPEND: usize = 0x0007;
    const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;

    /// `NOTIFYICONDATAW` as shellapi.h lays it out on 64-bit Windows, the
    /// helper's two Windows builds (976 bytes; the tests check it). Windows
    /// reads its fields; this program only writes them.
    #[allow(dead_code)]
    #[repr(C)]
    struct NotifyIconData {
        size: u32,
        window: HWND,
        id: u32,
        flags: u32,
        callback: u32,
        icon: *mut c_void,
        tip: [u16; 128],
        state: u32,
        state_mask: u32,
        info: [u16; 256],
        version: u32,
        info_title: [u16; 64],
        info_flags: u32,
        guid: [u32; 4],
        balloon_icon: *mut c_void,
    }

    /// `TASKDIALOG_BUTTON` (commctrl.h packs it to 1 byte).
    #[allow(dead_code)]
    #[repr(C, packed(1))]
    struct TaskDialogButton {
        id: i32,
        text: *const u16,
    }

    /// `TASKDIALOGCONFIG` (commctrl.h packs it to 1 byte; 160 bytes on 64-bit
    /// Windows, the tests check it). The two icon unions are their string form.
    #[allow(dead_code)]
    #[repr(C, packed(1))]
    struct TaskDialogConfig {
        size: u32,
        parent: HWND,
        instance: *mut c_void,
        flags: i32,
        common_buttons: i32,
        window_title: *const u16,
        main_icon: *const u16,
        main_instruction: *const u16,
        content: *const u16,
        button_count: u32,
        buttons: *const TaskDialogButton,
        default_button: i32,
        radio_count: u32,
        radios: *const TaskDialogButton,
        default_radio: i32,
        verification: *const u16,
        expanded_information: *const u16,
        expanded_control: *const u16,
        collapsed_control: *const u16,
        footer_icon: *const u16,
        footer: *const u16,
        callback: *const c_void,
        callback_data: isize,
        width: u32,
    }

    type AnyFn = unsafe extern "system" fn() -> isize;
    type NotifyFn = unsafe extern "system" fn(u32, *const NotifyIconData) -> BOOL;
    type TaskDialogFn = unsafe extern "system" fn(*const TaskDialogConfig, *mut i32, *mut i32, *mut BOOL) -> i32;
    type CreateEnvironmentFn = unsafe extern "system" fn(*mut *mut c_void, HANDLE, BOOL) -> BOOL;
    type DestroyEnvironmentFn = unsafe extern "system" fn(*const c_void) -> BOOL;

    thread_local! {
        /// The menu was asked for, at this point on the screen.
        static MENU_AT: Cell<Option<(i32, i32)>> = const { Cell::new(None) };
        /// A starter handed over this app process.
        static HANDED: Cell<Option<u32>> = const { Cell::new(None) };
        /// Explorer started again: the icon is added again.
        static ADD_AGAIN: Cell<bool> = const { Cell::new(false) };
        /// The message Explorer sends when it starts ("TaskbarCreated").
        static TASKBAR_CREATED: Cell<u32> = const { Cell::new(0) };
        /// The icon speaks version 4: the point is in its messages' wParam.
        static VERSION_4: Cell<bool> = const { Cell::new(false) };
        /// The store this tray reads.
        static STORE: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
        /// When Windows last said the PC woke.
        static RESUMED: Cell<Option<Instant>> = const { Cell::new(None) };
    }

    /// A library from the system folder only, kept for the life of this process.
    fn system_library(name: &str) -> Option<*mut c_void> {
        let name = wide(name);
        // SAFETY: `name` is NUL-ended and lives through the call; the handle
        // the call returns is never freed.
        let module = unsafe { LoadLibraryExW(name.as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32) };
        if module.is_null() {
            None
        } else {
            Some(module)
        }
    }

    /// The export `name` (NUL-ended) of `module`, read as the function type `F`.
    fn export<F: Copy>(module: *mut c_void, name: &'static [u8]) -> Option<F> {
        if std::mem::size_of::<F>() != std::mem::size_of::<AnyFn>() {
            return None;
        }
        // SAFETY: `module` is a library `system_library` loaded and never
        // freed, and `name` is NUL-ended.
        let any = unsafe { GetProcAddress(module, name.as_ptr()) }?;
        // SAFETY: `F` is a function pointer type of the size of `AnyFn`
        // (checked above), and each caller names the type the export's own
        // documentation gives.
        Some(unsafe { std::mem::transmute_copy::<AnyFn, F>(&any) })
    }

    /// `Shell_NotifyIconW`, from shell32, which only this mode loads.
    struct Shell {
        notify: NotifyFn,
    }

    impl Shell {
        fn load() -> Option<Shell> {
            let module = system_library("shell32.dll")?;
            Some(Shell { notify: export(module, b"Shell_NotifyIconW\0")? })
        }

        fn call(&self, message: u32, data: &NotifyIconData) -> bool {
            // SAFETY: `data` is a whole NOTIFYICONDATAW (its size field says
            // so) that lives through the call.
            unsafe { (self.notify)(message, data) != 0 }
        }
    }

    /// The system folder (System32).
    fn system_folder() -> Option<PathBuf> {
        let mut buf = [0u16; 260];
        // SAFETY: `buf` is a local of the length given.
        let n = unsafe { GetSystemDirectoryW(buf.as_mut_ptr(), buf.len() as u32) } as usize;
        if n == 0 || n >= buf.len() {
            return None;
        }
        Some(PathBuf::from(OsString::from_wide(&buf[..n])))
    }

    /// The task dialog of Common Controls 6. This program has no manifest of
    /// its own, so it borrows shell32's, which names Common Controls 6: an
    /// activation context made from it is made active on this thread for the
    /// life of the process, and comctl32 is loaded under it. None when that
    /// cannot be had: End all then asks with a message box (Cancel the default).
    fn task_dialog() -> Option<TaskDialogFn> {
        let folder = system_folder()?;
        let source = wide(folder.join("shell32.dll"));
        let directory = wide(&folder);
        for id in SHELL32_MANIFESTS {
            let context = ACTCTXW {
                cbSize: std::mem::size_of::<ACTCTXW>() as u32,
                dwFlags: ACTCTX_FLAG_RESOURCE_NAME_VALID | ACTCTX_FLAG_ASSEMBLY_DIRECTORY_VALID,
                lpSource: source.as_ptr(),
                wProcessorArchitecture: 0,
                wLangId: 0,
                lpAssemblyDirectory: directory.as_ptr(),
                lpResourceName: usize::from(id) as *const u16,
                lpApplicationName: std::ptr::null(),
                hModule: std::ptr::null_mut(),
            };
            // SAFETY: `context` is whole and the strings it names live through
            // the call; a context made is kept for the life of the process.
            let handle = unsafe { CreateActCtxW(&context) };
            if handle.is_null() || handle == INVALID_HANDLE_VALUE {
                continue;
            }
            let mut cookie: usize = 0;
            // SAFETY: `handle` is the context just made and `cookie` a local;
            // the context stays active on this thread until the process ends.
            if unsafe { ActivateActCtx(handle, &mut cookie) } == 0 {
                continue;
            }
            if let Some(show) = system_library("comctl32.dll").and_then(|module| export::<TaskDialogFn>(module, b"TaskDialogIndirect\0")) {
                return Some(show);
            }
        }
        None
    }

    /// No dialog for a failing library: there is no one to answer one.
    fn quiet_errors() {
        // SAFETY: a plain call that sets this process's error mode.
        unsafe { SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX) };
    }

    /// Sizes in physical pixels, so the icon's frame and the menu are sharp.
    fn per_monitor_scale() {
        // SAFETY: a plain call that sets this process's DPI awareness; one
        // that fails (it was set already) leaves it as it was.
        unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    }

    /// This store's tray mutex, held while this process runs: `EXIT_ANOTHER`
    /// when another tray holds it.
    fn single(store: &Path) -> Result<usize, u8> {
        let name = wide(mutex_name(store));
        // SAFETY: `name` is NUL-ended and lives through the call; no security
        // attributes, and no ownership asked for.
        let mutex = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
        // SAFETY: a plain call, made at once after the one whose error it reads.
        let error = unsafe { GetLastError() };
        if mutex.is_null() {
            return Err(EXIT_FAILED);
        }
        if error == ERROR_ALREADY_EXISTS {
            // SAFETY: the handle just made, closed once.
            unsafe { close(mutex as usize) };
            return Err(EXIT_ANOTHER);
        }
        Ok(mutex as usize)
    }

    /// The small icon's size at the system's scale, in pixels.
    fn icon_size() -> i32 {
        // SAFETY: plain calls that read the system's scale and the small
        // icon's size at it.
        let size = unsafe { GetSystemMetricsForDpi(SM_CXSMICON, GetDpiForSystem()) };
        if size > 0 {
            return size;
        }
        // SAFETY: a plain call.
        let size = unsafe { GetSystemMetrics(SM_CXSMICON) };
        if size > 0 {
            size
        } else {
            16
        }
    }

    /// `light`'s icon at `size` pixels, from its embedded frame; null when it
    /// cannot be made.
    fn make_icon(light: Light, size: i32) -> *mut c_void {
        icon_of(light.icon(), size)
    }

    /// The icon of the embedded ICO `ico` at `size` pixels; null when it
    /// cannot be made.
    fn icon_of(ico: &'static [u8], size: i32) -> *mut c_void {
        let frames = match ico_frames(ico) {
            Ok(frames) => frames,
            Err(_) => return std::ptr::null_mut(),
        };
        let frame = match pick(&frames, size.max(1) as u32) {
            Some(frame) => *frame,
            None => return std::ptr::null_mut(),
        };
        // SAFETY: `frame.png` is a whole PNG embedded in this program, read
        // through the call; the icon made is destroyed once, by its owner.
        unsafe { CreateIconFromResourceEx(frame.png.as_ptr(), frame.png.len() as u32, 1, ICON_FORMAT, size, size, LR_DEFAULTCOLOR) }
    }

    /// The hidden window the icon and the starters talk to.
    fn make_window(store: &Path) -> Option<HWND> {
        let class = wide(CLASS);
        // SAFETY: a null name asks for this program's own module, which lives
        // as long as the process.
        let instance = unsafe { GetModuleHandleW(std::ptr::null()) };
        // SAFETY: WNDCLASSEXW is plain data; all zero bytes is its empty value.
        let mut wc: WNDCLASSEXW = unsafe { std::mem::zeroed() };
        wc.cbSize = std::mem::size_of::<WNDCLASSEXW>() as u32;
        wc.lpfnWndProc = Some(window_proc);
        wc.hInstance = instance;
        wc.lpszClassName = class.as_ptr();
        // SAFETY: `wc` is whole and `class` lives through the call, which
        // copies the name.
        if unsafe { RegisterClassExW(&wc) } == 0 {
            return None;
        }
        let title = wide(window_title(store));
        // SAFETY: `class` and `title` are NUL-ended and live through the call;
        // the window has no parent, menu or creation parameter, and is never shown.
        let window = unsafe { CreateWindowExW(WS_EX_TOOLWINDOW, class.as_ptr(), title.as_ptr(), WS_POPUP, 0, 0, 0, 0, std::ptr::null_mut(), std::ptr::null_mut(), instance, std::ptr::null()) };
        if window.is_null() {
            None
        } else {
            Some(window)
        }
    }

    /// Where to open the menu: the point the icon's message carries
    /// (version 4), else the mouse pointer.
    fn menu_point(wparam: WPARAM) -> (i32, i32) {
        if VERSION_4.with(|v| v.get()) {
            let x = (wparam & 0xFFFF) as u16 as i16 as i32;
            let y = ((wparam >> 16) & 0xFFFF) as u16 as i16 as i32;
            return (x, y);
        }
        let mut at = POINT { x: 0, y: 0 };
        // SAFETY: `at` is a local the call writes.
        unsafe { GetCursorPos(&mut at) };
        (at.x, at.y)
    }

    /// How many agent sessions `store` holds now; none when it cannot be read.
    fn agents_held(store: &Path) -> usize {
        store::held(store).map_or(0, |records| Reading::of(&records).sessions)
    }

    /// The hidden window's messages. Each only notes what was asked, for the
    /// loop in `watch`, so nothing here waits or opens a window of its own:
    /// the menu's and the dialog's own loops run this too.
    ///
    /// # Safety
    ///
    /// Windows calls it on this thread, with a message for the window
    /// `make_window` made and that message's own parameters.
    unsafe extern "system" fn window_proc(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match message {
            CALLBACK => {
                // Version 4 says what was done (a click, Enter, Space, the
                // menu key or Shift+F10); before it, the mouse's own messages.
                let event = (lparam as usize & 0xFFFF) as u32;
                let asked = if VERSION_4.with(|v| v.get()) { matches!(event, WM_CONTEXTMENU | NIN_SELECT | NIN_KEYSELECT) } else { matches!(event, WM_LBUTTONUP | WM_RBUTTONUP) };
                if asked {
                    let at = menu_point(wparam);
                    MENU_AT.with(|m| m.set(Some(at)));
                }
                0
            }
            HAND => match u32::try_from(wparam) {
                Ok(pid) if pid > 0 => {
                    HANDED.with(|h| h.set(Some(pid)));
                    ANSWER_TAKEN as LRESULT
                }
                _ => 0,
            },
            WM_POWERBROADCAST => {
                if matches!(wparam, PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND) {
                    RESUMED.with(|r| r.set(Some(Instant::now())));
                }
                // SAFETY: the message and parameters Windows passed, handed on as they came.
                unsafe { DefWindowProcW(window, message, wparam, lparam) }
            }
            END => {
                let held = STORE.with(|s| s.borrow().as_deref().map(agents_held)).unwrap_or(0);
                if held > 0 {
                    return ANSWER_KEPT as LRESULT;
                }
                // SAFETY: a plain call on this thread, which runs the tray's loop.
                unsafe { PostQuitMessage(0) };
                ANSWER_TAKEN as LRESULT
            }
            QUIT | WM_CLOSE => {
                // SAFETY: a plain call on this thread, which runs the tray's loop.
                unsafe { PostQuitMessage(0) };
                0
            }
            m if m != 0 && m == TASKBAR_CREATED.with(|t| t.get()) => {
                ADD_AGAIN.with(|a| a.set(true));
                0
            }
            // SAFETY: the message and parameters Windows passed, handed on as they came.
            _ => unsafe { DefWindowProcW(window, message, wparam, lparam) },
        }
    }

    /// The icon's data for `window`, all else empty.
    fn icon_data(window: HWND) -> NotifyIconData {
        // SAFETY: NotifyIconData is plain data (numbers, arrays and pointers);
        // all zero bytes is its empty value.
        let mut data: NotifyIconData = unsafe { std::mem::zeroed() };
        data.size = std::mem::size_of::<NotifyIconData>() as u32;
        data.window = window;
        data.id = ICON_ID;
        data
    }

    /// `text` as the tip's NUL-ended UTF-16, cut to what it holds.
    fn put_tip(tip: &mut [u16; 128], text: &str) {
        put_units(tip, text);
    }

    /// `text` as NUL-ended UTF-16 in `buf`, cut to what it holds.
    fn put_units(buf: &mut [u16], text: &str) {
        let units: Vec<u16> = text.encode_utf16().take(buf.len() - 1).collect();
        buf[..units.len()].copy_from_slice(&units);
        buf[units.len()] = 0;
    }

    /// 2.1.3-beta.38: the first notice, from the icon that is there: one quiet
    /// Windows notification (no sound, held back in quiet time, the key as its
    /// small icon). True when Windows took it.
    fn tell_first(shell: &Shell, window: HWND, key: *mut c_void) -> bool {
        let mut data = icon_data(window);
        data.flags = NIF_INFO;
        put_units(&mut data.info_title, FIRST_TITLE);
        put_units(&mut data.info, &first_text());
        data.info_flags = NIIF_USER | NIIF_NOSOUND | NIIF_RESPECT_QUIET_TIME;
        data.balloon_icon = key;
        shell.call(NIM_MODIFY, &data)
    }

    /// What `found_window` is handed: the app's process, and its first
    /// visible top-level window with no owner, once found.
    struct WindowSearch {
        pid: u32,
        found: HWND,
    }

    /// EnumWindows' callback: stop at the first visible top-level window with
    /// no owner that the app's process runs.
    ///
    /// # Safety
    ///
    /// Only EnumWindows calls it, from `app_window`, with that call's
    /// `WindowSearch` as `lparam`.
    unsafe extern "system" fn found_window(window: HWND, lparam: LPARAM) -> BOOL {
        // SAFETY: `lparam` is the address of the WindowSearch `app_window`
        // hands EnumWindows, which lives through that call, the only one that
        // calls this, on this thread.
        let search = unsafe { &mut *(lparam as *mut WindowSearch) };
        let mut pid: u32 = 0;
        // SAFETY: `pid` is a local the call writes; `window` is the one
        // Windows handed this callback.
        unsafe { GetWindowThreadProcessId(window, &mut pid) };
        if pid != search.pid {
            return 1;
        }
        // SAFETY: a plain call on the window Windows handed this callback.
        let visible = unsafe { IsWindowVisible(window) } != 0;
        // SAFETY: a plain call on the window Windows handed this callback.
        let owned = !unsafe { GetWindow(window, GW_OWNER) }.is_null();
        if visible && !owned {
            search.found = window;
            return 0;
        }
        1
    }

    /// The app's top-level window: its first visible one with no owner.
    fn app_window(pid: u32) -> Option<HWND> {
        let mut search = WindowSearch { pid, found: std::ptr::null_mut() };
        // SAFETY: `found_window` reads `search` only during this call, which
        // `search` outlives.
        unsafe { EnumWindows(Some(found_window), &mut search as *mut WindowSearch as LPARAM) };
        (!search.found.is_null()).then_some(search.found)
    }

    /// Whether `window` is still a window of the process `pid`, shown or not:
    /// Windows hides a hung window while it shows its ghost in its place, and
    /// the hidden one is still the app's to ask.
    fn window_of(window: HWND, pid: u32) -> bool {
        // SAFETY: a plain call; it answers for any value, a window or not.
        if unsafe { IsWindow(window) } == 0 {
            return false;
        }
        let mut owner: u32 = 0;
        // SAFETY: `owner` is a local the call writes.
        unsafe { GetWindowThreadProcessId(window, &mut owner) };
        owner == pid
    }

    /// Ask the app's window to answer (`WM_NULL`), waiting at most
    /// `ANSWER_WAIT`; a window Windows already counts as hung is not waited
    /// for (`SMTO_ABORTIFHUNG`), and the ask comes back at once (`ask_of`).
    /// The window is the one asked last while it is still the app's
    /// (`window_of`: a ghosted one is hidden), else its first visible one
    /// with no owner (`app_window`), kept in `last`. None: the app has no
    /// such window.
    fn window_answers(pid: u32, last: &mut HWND) -> Option<Ask> {
        if last.is_null() || !window_of(*last, pid) {
            *last = app_window(pid).unwrap_or(std::ptr::null_mut());
        }
        if last.is_null() {
            return None;
        }
        let window = *last;
        let mut answer: usize = 0;
        let asked = Instant::now();
        // SAFETY: `answer` is a local the call writes; a window that does not
        // answer is given up on after the wait.
        let sent = unsafe { SendMessageTimeoutW(window, WM_NULL, 0, 0, SMTO_ABORTIFHUNG, ANSWER_WAIT.as_millis() as u32, &mut answer) };
        let waited = asked.elapsed();
        // SAFETY: a plain call; it answers for any value, a window or not.
        let hung_by_windows = sent == 0 && unsafe { IsHungAppWindow(window) } != 0;
        Some(ask_of(sent != 0, waited, hung_by_windows))
    }

    /// Put `look` (an icon and its tip) in the notification area: changed
    /// when it is there, added when it is not (the first time, and after
    /// Explorer starts again). True when it is there now.
    fn show(shell: &Shell, window: HWND, icons: &[*mut c_void; 4], look: &Look, added: bool) -> bool {
        let mut data = icon_data(window);
        data.flags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP;
        data.callback = CALLBACK;
        data.icon = icons[look.light.index()];
        put_tip(&mut data.tip, &look.tip);
        if added && shell.call(NIM_MODIFY, &data) {
            return true;
        }
        if shell.call(NIM_ADD, &data) {
            data.version = NOTIFYICON_VERSION_4;
            let version_4 = shell.call(NIM_SETVERSION, &data);
            VERSION_4.with(|v| v.set(version_4));
            return true;
        }
        // One of this window's that is there already.
        !added && shell.call(NIM_MODIFY, &data)
    }

    /// What the menu asked for.
    enum Choice {
        Nothing,
        Open,
        EndAll,
    }

    fn append(menu: *mut c_void, flags: u32, id: usize, text: Option<&str>) {
        let text = text.map(|t| wide(t));
        let at = text.as_ref().map_or(std::ptr::null(), |t| t.as_ptr());
        // SAFETY: `menu` is live and `text`, when given, NUL-ended and alive
        // through the call, which copies it.
        unsafe { AppendMenuW(menu, flags, id, at) };
    }

    /// Windows' own menu at `at`: the greyed two-line header, then Open (the
    /// default item) and End all, each greyed when it cannot be done.
    fn show_menu(window: HWND, shown: &Shown, at: (i32, i32), can_open: bool, can_end: bool) -> Choice {
        // SAFETY: a plain call; the menu made is destroyed once, below.
        let menu = unsafe { CreatePopupMenu() };
        if menu.is_null() {
            return Choice::Nothing;
        }
        let (first, second) = shown.header();
        append(menu, MF_STRING | MF_GRAYED, 0, Some(first.as_str()));
        if let Some(second) = &second {
            append(menu, MF_STRING | MF_GRAYED, 0, Some(second.as_str()));
        }
        append(menu, MF_SEPARATOR, 0, None);
        append(menu, MF_STRING | if can_open { 0 } else { MF_GRAYED }, ITEM_OPEN, Some(OPEN_ITEM));
        append(menu, MF_STRING | if can_end { 0 } else { MF_GRAYED }, ITEM_END_ALL, Some(END_ALL_ITEM));
        // SAFETY: `menu` is the menu made above.
        unsafe { SetMenuDefaultItem(menu, ITEM_OPEN as u32, 0) };
        // A notification-area menu closes on a click elsewhere only when its
        // window came forward first, and a message follows the menu.
        // SAFETY: `window` is this thread's live window.
        unsafe { SetForegroundWindow(window) };
        // SAFETY: `menu` and `window` are live; with TPM_RETURNCMD the call
        // returns the item chosen, 0 for none.
        let chosen = unsafe { TrackPopupMenuEx(menu, TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON | TPM_RIGHTALIGN | TPM_BOTTOMALIGN, at.0, at.1, window, std::ptr::null()) };
        // SAFETY: a post to this thread's live window.
        unsafe { PostMessageW(window, WM_NULL, 0, 0) };
        // SAFETY: the menu made above, destroyed once.
        unsafe { DestroyMenu(menu) };
        match usize::try_from(chosen) {
            Ok(ITEM_OPEN) => Choice::Open,
            Ok(ITEM_END_ALL) => Choice::EndAll,
            _ => Choice::Nothing,
        }
    }

    /// End all's confirmation: Windows' task dialog, which names the operation
    /// on its question and its button, Cancel the default and Escape
    /// cancelling; a message box with Cancel the default when the dialog
    /// cannot be shown. True only when the End button was chosen.
    fn confirm(dialog: Option<TaskDialogFn>, sessions: usize) -> bool {
        let (question, button) = confirm_texts(sessions);
        let (title, question, button) = (wide(PRODUCT), wide(&question), wide(&button));
        if let Some(task) = dialog {
            let buttons = [TaskDialogButton { id: BUTTON_END, text: button.as_ptr() }];
            let config = TaskDialogConfig {
                size: std::mem::size_of::<TaskDialogConfig>() as u32,
                parent: std::ptr::null_mut(),
                instance: std::ptr::null_mut(),
                flags: TDF_ALLOW_DIALOG_CANCELLATION,
                common_buttons: TDCBF_CANCEL_BUTTON,
                window_title: title.as_ptr(),
                main_icon: TD_WARNING_ICON as *const u16,
                main_instruction: question.as_ptr(),
                content: std::ptr::null(),
                button_count: buttons.len() as u32,
                buttons: buttons.as_ptr(),
                default_button: BUTTON_CANCEL,
                radio_count: 0,
                radios: std::ptr::null(),
                default_radio: 0,
                verification: std::ptr::null(),
                expanded_information: std::ptr::null(),
                expanded_control: std::ptr::null(),
                collapsed_control: std::ptr::null(),
                footer_icon: std::ptr::null(),
                footer: std::ptr::null(),
                callback: std::ptr::null(),
                callback_data: 0,
                width: 0,
            };
            let mut pressed: i32 = 0;
            // SAFETY: `config` is whole (its size field says so) and every
            // string and button it names lives through the call; the radio
            // and check box answers are not asked for.
            let result = unsafe { task(&config, &mut pressed, std::ptr::null_mut(), std::ptr::null_mut()) };
            if result >= 0 {
                return pressed == BUTTON_END;
            }
        }
        // SAFETY: `question` and `title` are NUL-ended and live through the
        // call; the box has no owner window.
        let answer = unsafe { MessageBoxW(std::ptr::null_mut(), question.as_ptr(), title.as_ptr(), MB_OKCANCEL | MB_DEFBUTTON2 | MB_ICONWARNING | MB_SETFOREGROUND) };
        answer == IDOK
    }

    /// The user's own environment, as Windows makes it for a new program of
    /// theirs (what the Start menu starts the app with), not this process's,
    /// which came from the app. None when it cannot be made.
    fn user_environment() -> Option<Vec<u16>> {
        let module = system_library("userenv.dll")?;
        let create: CreateEnvironmentFn = export(module, b"CreateEnvironmentBlock\0")?;
        let destroy: DestroyEnvironmentFn = export(module, b"DestroyEnvironmentBlock\0")?;
        let mut token: HANDLE = std::ptr::null_mut();
        // SAFETY: this process's own pseudo handle, and `token` a local the
        // call writes.
        if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY | TOKEN_DUPLICATE | TOKEN_IMPERSONATE, &mut token) } == 0 {
            return None;
        }
        let mut block: *mut c_void = std::ptr::null_mut();
        // SAFETY: `token` is the token just opened and `block` a local the
        // call writes; nothing of this process's own environment is taken.
        let made = unsafe { create(&mut block, token, 0) };
        // SAFETY: the token opened above, closed once.
        unsafe { close(token as usize) };
        if made == 0 || block.is_null() {
            return None;
        }
        // SAFETY: CreateEnvironmentBlock made `block`: NUL-ended UTF-16
        // strings with one NUL more after the last.
        let units = unsafe { block_units(block as *const u16) };
        // SAFETY: the block made above, destroyed once, after its last read.
        unsafe { destroy(block) };
        Some(units)
    }

    /// The units of an environment block up to and with its two final NULs.
    ///
    /// # Safety
    ///
    /// `block` points at an environment block: NUL-ended UTF-16 strings with
    /// one NUL more after the last, all readable.
    unsafe fn block_units(block: *const u16) -> Vec<u16> {
        let mut n = 0;
        // SAFETY: every unit read is the block's own: a unit after a NUL is
        // read only to see whether it is the final one.
        while unsafe { *block.add(n) != 0 || *block.add(n + 1) != 0 } {
            n += 1;
        }
        // SAFETY: the n + 2 units up to and with the two NULs are the block's own.
        unsafe { std::slice::from_raw_parts(block, n + 2) }.to_vec()
    }

    /// Start the installed app as the Start menu does: by its own path, in its
    /// own folder, with the user's own environment and nothing inherited; it
    /// may bring its window forward.
    fn open_app(exe: &Path) {
        let folder = match exe.parent() {
            Some(folder) => folder,
            None => return,
        };
        let environment = user_environment();
        let app = wide(exe);
        let cwd = wide(folder);
        let line = build_command_line(&[exe.to_string_lossy().into_owned()]);
        // SAFETY: STARTUPINFOEXW is plain data; all zero bytes is its empty value.
        let mut startup: STARTUPINFOEXW = unsafe { std::mem::zeroed() };
        startup.StartupInfo.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
        let flags = if environment.is_some() { CREATE_UNICODE_ENVIRONMENT } else { 0 };
        // SAFETY: `app` and `cwd` are NUL-ended UTF-16 and `line` a string,
        // all alive through the call; `startup` names no handle and none is
        // inherited; the environment block, when given, is whole.
        let started = unsafe { winproc::create_process_env(&app, &line, &cwd, &startup, flags, false, environment.as_deref()) };
        if let Ok(info) = started {
            // SAFETY: a plain call: the app may bring its window forward.
            unsafe { AllowSetForegroundWindow(info.dwProcessId) };
            // SAFETY: the two handles the start returned, each closed once.
            unsafe {
                close(info.hThread as usize);
                close(info.hProcess as usize);
            }
        }
    }

    /// The app process the tray was handed: its handle while it runs; once
    /// it has gone, when, and how (the mark it left beside the store, read
    /// once as it went, before a next start writes its own).
    struct AppWatch {
        pid: u32,
        /// The app's window the tray last asked (`window_answers`); null
        /// until one is found.
        window: HWND,
        process: usize,
        gone: Option<(Instant, Went)>,
    }

    impl AppWatch {
        fn open(pid: u32, store: &Path) -> AppWatch {
            // SAFETY: a plain call; null when no process has the id or it
            // cannot be opened. The handle is closed once, by `went` or Drop.
            let process = unsafe { OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) } as usize;
            let mut watch = AppWatch { pid, window: std::ptr::null_mut(), process, gone: None };
            if process == 0 || !matches!(winproc::exit_code(process), Ok(None)) {
                watch.went(store);
            }
            watch
        }

        fn handle(&self) -> Option<HANDLE> {
            (self.process != 0).then_some(self.process as HANDLE)
        }

        /// The process has ended (or could not be watched).
        fn went(&mut self, store: &Path) {
            if self.process != 0 {
                // SAFETY: the handle `open` got, closed once.
                unsafe { close(self.process) };
                self.process = 0;
            }
            if self.gone.is_none() {
                self.gone = Some((Instant::now(), went(store)));
            }
        }

        fn state(&self) -> App {
            match self.gone {
                None => App::Running,
                Some((at, went)) => App::Gone { gone_for: at.elapsed(), went },
            }
        }
    }

    impl Drop for AppWatch {
        fn drop(&mut self) {
            if self.process != 0 {
                // SAFETY: the handle `open` got and `went` did not close.
                unsafe { close(self.process) };
            }
        }
    }

    /// A change notification on the store folder: a holder writes its record
    /// on each attach and let-go, and removes it at its end.
    struct StoreWatch(usize);

    impl StoreWatch {
        fn open(store: &Path) -> Option<StoreWatch> {
            let path = wide(store);
            // SAFETY: `path` is NUL-ended and lives through the call; the
            // handle is closed once, by Drop.
            let handle = unsafe { FindFirstChangeNotificationW(path.as_ptr(), 0, FILE_NOTIFY_CHANGE_FILE_NAME | FILE_NOTIFY_CHANGE_LAST_WRITE | FILE_NOTIFY_CHANGE_SIZE) };
            if handle.is_null() || handle == INVALID_HANDLE_VALUE {
                None
            } else {
                Some(StoreWatch(handle as usize))
            }
        }

        fn handle(&self) -> HANDLE {
            self.0 as HANDLE
        }

        /// Wait for the next change; false when that cannot be asked.
        fn again(&self) -> bool {
            // SAFETY: the live handle `open` got.
            unsafe { FindNextChangeNotification(self.0 as HANDLE) != 0 }
        }
    }

    impl Drop for StoreWatch {
        fn drop(&mut self) {
            // SAFETY: the handle `open` got, closed once.
            unsafe { FindCloseChangeNotification(self.0 as HANDLE) };
        }
    }

    /// Every message waiting for this thread, handled; true at WM_QUIT.
    fn pump() -> bool {
        // SAFETY: MSG is plain data; all zero bytes is its empty value.
        let mut msg: MSG = unsafe { std::mem::zeroed() };
        loop {
            // SAFETY: `msg` is a local the call writes; any window of this thread.
            if unsafe { PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) } == 0 {
                return false;
            }
            if msg.message == WM_QUIT {
                return true;
            }
            // SAFETY: `msg` is the message just taken.
            unsafe {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }

    /// A wait's length in whole milliseconds, rounded up, never `FOREVER`.
    fn millis(wait: Duration) -> u32 {
        let ms = wait.as_nanos().div_ceil(1_000_000);
        u32::try_from(ms).unwrap_or(FOREVER).min(FOREVER - 1)
    }

    /// The tray itself, until it ends (`hidden`): its exit status.
    pub(super) fn run(start: &Start) -> u8 {
        quiet_errors();
        let mutex = match single(&start.store) {
            Ok(mutex) => mutex,
            Err(code) => return code,
        };
        per_monitor_scale();
        let code = match (Shell::load(), make_window(&start.store)) {
            (Some(shell), Some(window)) => {
                let dialog = task_dialog();
                let taskbar = wide("TaskbarCreated");
                // SAFETY: `taskbar` is NUL-ended and lives through the call.
                let created = unsafe { RegisterWindowMessageW(taskbar.as_ptr()) };
                TASKBAR_CREATED.with(|t| t.set(created));
                STORE.with(|s| *s.borrow_mut() = Some(start.store.clone()));
                let size = icon_size();
                let icons = Light::ALL.map(|light| make_icon(light, size));
                // The notice's title bar shows the key alone, whatever the light.
                let key = icon_of(notice::KEY_ICON, size);
                watch(start, &shell, dialog, window, &icons, key);
                shell.call(NIM_DELETE, &icon_data(window));
                for icon in icons.into_iter().chain(std::iter::once(key)) {
                    if !icon.is_null() {
                        // SAFETY: an icon `make_icon` made, destroyed once,
                        // after the icon left the notification area.
                        unsafe { DestroyIcon(icon) };
                    }
                }
                // SAFETY: the window made above, destroyed once, last.
                unsafe { DestroyWindow(window) };
                0
            }
            _ => EXIT_FAILED,
        };
        // SAFETY: the mutex made above, closed once, at the end.
        unsafe { close(mutex) };
        code
    }

    /// The tray's loop: read the facts when one can have changed, show them
    /// when what is shown changes, and wait for the next one. The notice
    /// (`notice.rs`) is read at the same looks, so it adds no wake of its own;
    /// it is dropped at the end, before `run` destroys the icons it shows.
    fn watch(start: &Start, shell: &Shell, dialog: Option<TaskDialogFn>, window: HWND, icons: &[*mut c_void; 4], key: *mut c_void) {
        let mut app = AppWatch::open(start.app_pid, &start.store);
        let mut store_watch = StoreWatch::open(&start.store);
        let mut silence = Silence::new();
        let mut rules = notice::Rules::new();
        let mut note = notice::sys::Notice::new(start.open.is_some());
        // Grey until the first reading is in.
        let mut now = Shown::Starting;
        let mut shown = now.look();
        let mut added = show(shell, window, icons, &shown, false);
        // 2.1.3-beta.38: the first notice, once per Windows user and store,
        // from the icon once it is there (now, or once it is added again
        // after Explorer starts); the mark is left once Windows took it, so a
        // tray that could not show it tries again at its next add or start.
        let mut first_due = first_notice_due(start);
        let first_icon = if key.is_null() { icons[Light::Green.index()] } else { key };
        if first_due && added && tell_first(shell, window, first_icon) {
            let _ = mark_told(&start.store);
            first_due = false;
        }
        // 2.1.3-beta.38: the app's own stall (its window hung, or its page not
        // answering by the running mark), looked at every WINDOW_LOOK while
        // its process runs, and at no other time.
        let mut hang = Hang::new();
        // 2.1.3-beta.39 (FRZ39): how long its page has not answered by the
        // mark, for the notice's wait (`notice::NOTICE_AFTER`).
        let mut page = Since::new();
        let mut stalled = false;
        let mut probe_at: Option<Instant> = Some(Instant::now() + WINDOW_LOOK);
        let mut records: Vec<Record> = Vec::new();
        // The store is read only when a fact can have changed: at the start,
        // when the app process ends or another is handed over, when the store
        // changes, when the menu opens and closes, and at `look_at`. Any other
        // message (a pointer over the icon) reads nothing.
        let mut due = true;
        let mut look_at: Option<Instant> = None;
        // When Windows last said the PC woke.
        let mut resumed: Option<Instant> = None;
        let mut ending: Vec<JoinHandle<usize>> = Vec::new();
        loop {
            if pump() {
                break;
            }
            if let Some(at) = RESUMED.with(|r| r.take()) {
                resumed = Some(at);
            }
            // Open app or Close on the notice: either one hides it until the
            // next closure or stall; Open app starts the app as the menu's
            // Open does.
            if let Some(asked) = notice::sys::asked() {
                if asked == notice::sys::Asked::Open {
                    if let Some(exe) = &start.open {
                        open_app(exe);
                    }
                }
                rules.close();
                note.hide();
            }
            if let Some(pid) = HANDED.with(|h| h.take()) {
                app = AppWatch::open(pid, &start.store);
                silence.reset();
                hang.reset();
                page.reset();
                stalled = false;
                probe_at = Some(Instant::now() + WINDOW_LOOK);
                due = true;
            }
            if app.state() != App::Running {
                // Gone: no window to ask; what it did says nothing more.
                probe_at = None;
                page.reset();
                if stalled {
                    stalled = false;
                    due = true;
                }
            } else if let Some(at) = probe_at.filter(|at| Instant::now() >= *at) {
                let asked = Instant::now();
                if slept(Some(at), asked) {
                    hang.restart(asked);
                    page.restart(asked);
                }
                let hung = hang.look(window_answers(app.pid, &mut app.window), asked);
                let mark = read_mark(&start.store).ok().flatten();
                page.look(page_stalls(mark.as_deref(), app.pid), asked);
                let now_stalled = app_stalled(hung, mark.as_deref(), app.pid);
                if now_stalled != stalled {
                    stalled = now_stalled;
                    due = true;
                }
                probe_at = Some(Instant::now() + WINDOW_LOOK);
            }
            if ADD_AGAIN.with(|a| a.take()) {
                added = false;
            }
            let menu = MENU_AT.with(|m| m.take());
            if menu.is_some() || look_at.map_or(false, |at| Instant::now() >= at) {
                due = true;
            }
            if due {
                due = false;
                let at = Instant::now();
                // A look that comes long after it was due came after the PC
                // slept: a silence under way counts again from now. That look,
                // and any within WOKE_QUIET of Windows saying the PC woke, is
                // late for the notice: a stall that begins at it is the
                // sleep's (no notice for a sleep).
                let after_sleep = slept(look_at, at);
                if after_sleep {
                    silence.restart(at);
                }
                let late = after_sleep || woke(resumed, at);
                records = store::held(&start.store).unwrap_or_default();
                let attached: Vec<(&str, bool)> = records.iter().map(|r| (r.session.as_str(), r.attached)).collect();
                let silent_for = silence.look(&attached, at);
                let state = app.state();
                now = match with_stall(decide(Some(state), Reading::of(&records), silent_for), stalled) {
                    Decision::End => break,
                    Decision::Show(now) => now,
                };
                // How long the app has been silent, by its longest silence:
                // the icon says a stall at once, the notice waits for
                // `notice::NOTICE_AFTER` of this.
                let quiet = if state == App::Running { quiet_for(silent_for, hang.quiet(at), page.age(at)) } else { Duration::ZERO };
                match rules.look(Facts { app: Some(state), shown: now, silent: silent_for.is_some(), late, quiet }) {
                    Some(says) => note.show(says, if key.is_null() { icons[now.light().index()] } else { key }),
                    None => note.hide(),
                }
                let mut wait = next_look(&now, silent_for);
                // A stall whose notice is not due yet: look again when it is.
                if let (Shown::NotResponding { .. }, Some(left)) = (now, until_notice(quiet)) {
                    wait = Some(wait.map_or(left, |w| w.min(left)));
                }
                if store_watch.is_none() {
                    wait = Some(wait.map_or(CLOSED_LOOK, |w| w.min(CLOSED_LOOK)));
                }
                look_at = wait.map(|w| Instant::now() + w);
            }
            let look = now.look();
            if look != shown || !added {
                let was = added;
                added = show(shell, window, icons, &look, added);
                shown = look;
                if first_due && added && !was && tell_first(shell, window, first_icon) {
                    let _ = mark_told(&start.store);
                    first_due = false;
                }
            }
            if let Some(at) = menu {
                // The sessions the menu's header counts, and End all ends.
                let agents: Vec<Record> = records.iter().filter(|r| counted(r)).cloned().collect();
                let choice = show_menu(window, &now, at, start.open.is_some(), !agents.is_empty());
                // A second ask that came while the menu was open (Enter sends two).
                MENU_AT.with(|m| m.set(None));
                match choice {
                    Choice::Open => {
                        if let Some(exe) = &start.open {
                            open_app(exe);
                        }
                    }
                    Choice::EndAll => {
                        if confirm(dialog, agents.len()) {
                            ending.push(std::thread::spawn(move || end_held(&agents)));
                        }
                    }
                    Choice::Nothing => {}
                }
                // What changed while the menu or the dialog was open. The
                // look that was due meanwhile is not late for a sleep: the
                // menu and the dialog held this loop.
                due = true;
                look_at = None;
                continue;
            }
            let wake_at = match (look_at, probe_at) {
                (Some(a), Some(b)) => Some(a.min(b)),
                (a, b) => a.or(b),
            };
            let wait = wake_at.map(|at| at.saturating_duration_since(Instant::now()));
            let mut handles: Vec<HANDLE> = Vec::with_capacity(2);
            let app_at = app.handle().map(|h| {
                handles.push(h);
                handles.len() - 1
            });
            let store_at = store_watch.as_ref().map(|w| {
                handles.push(w.handle());
                handles.len() - 1
            });
            // SAFETY: `handles` holds live handles (the app process's and the
            // store watch's) and lives through the call.
            let woke = unsafe { MsgWaitForMultipleObjects(handles.len() as u32, handles.as_ptr(), 0, wait.map_or(FOREVER, millis), QS_ALLINPUT) };
            if woke == WAIT_FAILED {
                std::thread::sleep(CLOSED_LOOK);
                due = true;
                continue;
            }
            // The wait ran out: a look is due when its time was the wait's; a
            // window look's time alone asks the window (above) and reads
            // nothing else.
            if woke == TIMED_OUT && look_at.map_or(false, |l| probe_at.map_or(true, |p| l <= p)) {
                due = true;
            }
            let signalled = woke.checked_sub(WAIT_OBJECT_0).map(|i| i as usize).filter(|i| *i < handles.len());
            if signalled.is_some() && signalled == app_at {
                app.went(&start.store);
                due = true;
            }
            if signalled.is_some() && signalled == store_at {
                due = true;
                if !store_watch.as_ref().map_or(false, StoreWatch::again) {
                    store_watch = None;
                }
            }
        }
        drop(note);
        for end in ending {
            let _ = end.join();
        }
    }

    // The starter writes with writeln!, not println!: a closed standard
    // output is no panic.
    fn say(words: &str) -> ExitCode {
        let mut out = std::io::stdout().lock();
        let _ = writeln!(out, "{LINE} {words}");
        let _ = out.flush();
        ExitCode::SUCCESS
    }

    fn fail(msg: &str) -> ExitCode {
        let _ = writeln!(std::io::stderr(), "aicc-helper: {msg}");
        ExitCode::from(EXIT_FAILED)
    }

    /// The running tray of `store`, by its hidden window.
    fn find(store: &Path) -> Option<HWND> {
        let class = wide(CLASS);
        let title = wide(window_title(store));
        // SAFETY: `class` and `title` are NUL-ended and live through the call.
        let window = unsafe { FindWindowW(class.as_ptr(), title.as_ptr()) };
        (!window.is_null()).then_some(window)
    }

    /// The process that runs `window`, and its program.
    fn program_of(window: HWND) -> Option<(u32, PathBuf)> {
        let mut pid: u32 = 0;
        // SAFETY: `pid` is a local the call writes.
        unsafe { GetWindowThreadProcessId(window, &mut pid) };
        if pid == 0 {
            return None;
        }
        // SAFETY: a plain call; the handle is closed once, below.
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if process.is_null() {
            return None;
        }
        let mut buf = vec![0u16; 32_768];
        let mut len = buf.len() as u32;
        // SAFETY: `buf` holds `len` units and `len` is a local the call writes.
        let read = unsafe { QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) };
        // SAFETY: the handle opened above, closed once.
        unsafe { close(process as usize) };
        if read == 0 {
            return None;
        }
        Some((pid, PathBuf::from(OsString::from_wide(&buf[..len as usize]))))
    }

    /// The same file, as Windows names are compared: in any case.
    fn same_file(a: &Path, b: &Path) -> bool {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    }

    /// Ask the tray's `window` and wait for its answer, at most
    /// `ANSWER_WAIT_MS`; None when it did not answer.
    fn ask(window: HWND, message: u32, wparam: usize) -> Option<usize> {
        let mut answer: usize = 0;
        // SAFETY: `answer` is a local the call writes; a tray that hangs is
        // given up on, not waited for.
        let sent = unsafe { SendMessageTimeoutW(window, message, wparam, 0, SMTO_ABORTIFHUNG | SMTO_BLOCK, ANSWER_WAIT_MS, &mut answer) };
        (sent != 0).then_some(answer)
    }

    /// End a tray of another copy of the helper, and wait for it to go.
    fn end_other(window: HWND, pid: Option<u32>) {
        let process = match pid {
            // SAFETY: a plain call; the handle, when there is one, is closed once below.
            Some(pid) => unsafe { OpenProcess(PROCESS_SYNCHRONIZE, 0, pid) },
            None => std::ptr::null_mut(),
        };
        let _ = ask(window, QUIT, 0);
        if !process.is_null() {
            let _ = winproc::exit_code_within(process as usize, ANSWER_WAIT_MS);
            // SAFETY: the handle opened above, closed once.
            unsafe { close(process as usize) };
        }
    }

    /// How a start of the hidden mode went.
    enum Spawned {
        /// Its pid, and whether it is left in the app's job.
        Started { pid: u32, in_job: bool },
        /// It found its app gone with nothing held, and ended.
        Ended,
        /// Another tray for the store holds its mutex.
        Another,
        Failed(String),
    }

    /// What a tray that failed wrote on its standard error, as ": <words>".
    fn said(child: &mut DetachedChild) -> String {
        let mut text = Vec::new();
        if let Some(err) = child.stderr.take() {
            let _ = err.take(4096).read_to_end(&mut text);
        }
        let text = String::from_utf8_lossy(&text);
        let text = text.trim();
        if text.is_empty() {
            String::new()
        } else {
            format!(": {text}")
        }
    }

    /// Start the hidden mode for `start` and wait for its window.
    fn spawn(start: &Start, exe: &Path) -> Spawned {
        let mut args = vec![HIDDEN.to_string(), "--store".to_string(), start.store.to_string_lossy().into_owned(), "--app-pid".to_string(), start.app_pid.to_string()];
        if let Some(open) = &start.open {
            args.push("--open".to_string());
            args.push(open.to_string_lossy().into_owned());
        }
        if start.agents {
            args.push("--agents".to_string());
        }
        // No other thread of this process starts a child meanwhile, as
        // `spawn_detached` needs: the starter has no other thread.
        let started = match detach::spawn_detached(exe, &args, &start.store) {
            Ok(started) => started,
            Err(e) => return Spawned::Failed(format!("could not start the tray: {e}")),
        };
        let in_job = started.in_starters_job;
        if in_job {
            let _ = writeln!(std::io::stderr(), "aicc-helper: note: this process's job does not let a process leave it, so the tray runs inside the job and ends when the job does");
        }
        let mut child = started.child;
        let pid = child.id();
        let until = Instant::now() + START_WAIT;
        loop {
            if find(&start.store).is_some() {
                return Spawned::Started { pid, in_job };
            }
            match child.try_wait() {
                Ok(Some(status)) => {
                    return match status.code() {
                        Some(0) => Spawned::Ended,
                        Some(code) if code == i32::from(EXIT_ANOTHER) => Spawned::Another,
                        _ => Spawned::Failed(format!("the tray (process {pid}) exited before it was ready ({status}){}", said(&mut child))),
                    };
                }
                Ok(None) => {}
                Err(e) => return Spawned::Failed(format!("the tray (process {pid}) could not be waited for: {e}")),
            }
            if Instant::now() >= until {
                let _ = child.kill();
                return Spawned::Failed(format!("the tray (process {pid}) did not show its window in {} s", START_WAIT.as_secs()));
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    /// `aicc-helper tray` (see the module comment).
    pub(super) fn command(request: &Request) -> ExitCode {
        match request {
            Request::Start(start) => start_tray(start),
            Request::End { store } => end_tray(store),
        }
    }

    fn start_tray(start: &Start) -> ExitCode {
        let exe = match std::env::current_exe() {
            Ok(exe) => exe,
            Err(e) => return fail(&format!("cannot find this program: {e}")),
        };
        // Made when it is missing, so the tray can watch it.
        if let Err(e) = store::prepare(&start.store) {
            return fail(&format!("the store {} cannot be used: {e}", start.store.display()));
        }
        // Twice at most: a tray another starter started meanwhile is found
        // and handed the app process on the second pass.
        for _ in 0..2 {
            if let Some(window) = find(&start.store) {
                match program_of(window) {
                    Some((_, program)) if same_file(&program, &exe) => {
                        return match ask(window, HAND, start.app_pid as usize) {
                            Some(ANSWER_TAKEN) => say("handed"),
                            _ => fail("the running tray did not take the app process"),
                        };
                    }
                    other => end_other(window, other.map(|(pid, _)| pid)),
                }
            }
            match spawn(start, &exe) {
                Spawned::Started { pid, in_job } => return say(&started_words(pid, in_job)),
                Spawned::Ended => return say("ended"),
                Spawned::Another => {}
                Spawned::Failed(why) => return fail(&why),
            }
        }
        fail("another tray for this store started and did not answer")
    }

    fn end_tray(store: &Path) -> ExitCode {
        let window = match find(store) {
            Some(window) => window,
            None => return say("none"),
        };
        match ask(window, END, 0) {
            Some(ANSWER_TAKEN) => say("end asked"),
            Some(ANSWER_KEPT) => say("kept"),
            _ => fail("the running tray did not answer"),
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn the_shell_and_dialog_structures_have_the_sizes_windows_reads() {
            assert_eq!(std::mem::size_of::<NotifyIconData>(), 976);
            assert_eq!(std::mem::size_of::<TaskDialogConfig>(), 160);
            assert_eq!(std::mem::size_of::<TaskDialogButton>(), 12);
        }

        #[test]
        fn the_notification_area_call_and_the_task_dialog_load() {
            assert!(Shell::load().is_some(), "Shell_NotifyIconW from shell32");
            assert!(task_dialog().is_some(), "TaskDialogIndirect from Common Controls 6");
        }

        #[test]
        fn each_embedded_icon_makes_a_windows_icon_at_each_size() {
            for light in Light::ALL {
                for size in super::super::SIZES {
                    let icon = make_icon(light, size as i32);
                    assert!(!icon.is_null(), "{light:?} at {size} px");
                    // SAFETY: the icon just made, destroyed once.
                    unsafe { DestroyIcon(icon) };
                }
            }
            // The notice's title bar's key, at each size too.
            for size in super::super::SIZES {
                let icon = icon_of(notice::KEY_ICON, size as i32);
                assert!(!icon.is_null(), "the key at {size} px");
                // SAFETY: the icon just made, destroyed once.
                unsafe { DestroyIcon(icon) };
            }
            assert!(icon_size() >= 16);
        }

        #[test]
        fn the_user_environment_is_a_whole_block_of_the_users_own() {
            let block = user_environment().expect("CreateEnvironmentBlock");
            assert!(block.len() > 2 && block.ends_with(&[0, 0]), "{} units", block.len());
            let text = String::from_utf16_lossy(&block).to_ascii_uppercase();
            assert!(text.contains("SYSTEMROOT="), "no SystemRoot in the user's environment");
        }

        #[test]
        fn the_mutex_keeps_one_tray_per_store() {
            let store = std::env::temp_dir().join(format!("aicc-tray-mutex-{}", std::process::id()));
            let first = single(&store).expect("the first tray takes the mutex");
            assert_eq!(single(&store).err(), Some(EXIT_ANOTHER));
            // SAFETY: the mutex `single` made above, closed once.
            unsafe { close(first) };
            let again = single(&store).expect("free again once closed");
            // SAFETY: the mutex `single` made just now, closed once.
            unsafe { close(again) };
        }

        #[test]
        fn a_wait_is_whole_milliseconds_rounded_up_and_never_forever() {
            assert_eq!(millis(Duration::ZERO), 0);
            assert_eq!(millis(Duration::from_micros(1)), 1);
            assert_eq!(millis(Duration::from_millis(1)), 1);
            assert_eq!(millis(Duration::from_micros(5_000_001)), 5001);
            assert_eq!(millis(Duration::from_secs(u64::MAX / 4)), FOREVER - 1);
        }
    }
}
