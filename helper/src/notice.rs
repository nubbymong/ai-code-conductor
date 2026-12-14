//! The tray's notice (2.1.3-beta.38, RECP3 PR 2; the window is Windows
//! only): one small window, owned by the tray process (`tray.rs`), that says
//! once when the app closes while agent sessions are held, and once when it
//! stops answering, as the owner approved it (helper tray v1).
//!
//! When it comes up (`Rules`), from the facts the tray reads and nothing else:
//! - one notice a closure (the app process gone with agent sessions held) and
//!   one a stall (the app runs, and every held session it had attached has
//!   been let go of for `tray::SETTLE`): none again in the same closure or
//!   stall, until the app is back or answers and then goes again;
//! - none after a clean quit (no running mark: `tray::Went::Quit`);
//! - none while the app restarts for an update (the mark says "update")
//!   unless it is still gone `UPDATE_QUIET` (two minutes) later;
//! - none for a sleep: the tray starts the silence count again at a look that
//!   comes long after it was due (`tray::slept`), and a stall first seen at
//!   such a late look is not the app's, so it gives no notice;
//! - none with no agent session held;
//! - it goes by itself when the app is back or answers, or nothing is held,
//!   and Close hides it until the next closure or stall.
//!
//! What it says (`Says`): the closed form "AI Code Conductor closed" and "5
//! sessions are still running. They wait 27 minutes for the app, then end.",
//! with Open app (which does what the tray menu's Open does) and Close; the
//! stall form "AI Code Conductor is not responding" and "5 sessions are still
//! running. End only AI Code Conductor.", with Close only. The minutes are
//! the tray's own countdown (`tray::left_after`, whole minutes rounded down),
//! and the text changes in place as the tray reads again.
//!
//! Its geometry (`layout`, `place`): a 446 by 186 client area at 100% under
//! Windows' own title bar, 16 px to the sides and 12 px above, a 36 px status
//! tile, the title and the sentence beside it, and a 64 px band at the bottom
//! with Close 16 px from the right and 15 px from the bottom and Open app
//! 8 px before it, each 122 by 34; every length is scaled from its 96-dpi
//! value for the monitor the window is on. It sits 16 px (scaled) in from the
//! lower right of that monitor's work area.

use crate::tray::{minutes_text, App, Shown, Went, PRODUCT};
use std::time::Duration;

/// The window's class.
pub const CLASS: &str = "aicc-helper notice";
/// The client area at 100%, in pixels.
pub const CLIENT_WIDTH: i32 = 446;
pub const CLIENT_HEIGHT: i32 = 186;
/// The space to the sides of the message, and above it.
pub const PAD_X: i32 = 16;
pub const PAD_Y: i32 = 12;
/// The band of buttons at the bottom.
pub const BAND: i32 = 64;
/// Each button, at least.
pub const BUTTON_WIDTH: i32 = 122;
pub const BUTTON_HEIGHT: i32 = 34;
/// Between the two buttons, and under them.
const BUTTON_GAP: i32 = 8;
const BUTTON_BOTTOM: i32 = 15;
/// The status tile: its side, its space after the padding, and before the text.
const TILE: i32 = 36;
const TILE_IN: i32 = 5;
const TILE_GAP: i32 = 15;
/// The title's line, and the space under it before the sentence.
const TITLE_LINE: i32 = 22;
const TEXT_GAP: i32 = 5;
/// The type sizes, in pixels at 100%.
const TITLE_PX: i32 = 17;
const TEXT_PX: i32 = 15;
const BUTTON_PX: i32 = 14;
/// From the lower right of the work area.
pub const MARGIN: i32 = 16;
/// The buttons' words.
pub const OPEN_BUTTON: &str = "Open app";
pub const CLOSE_BUTTON: &str = "Close";
/// How long an update's own restart is given before the notice says the app
/// closed.
pub const UPDATE_QUIET: Duration = Duration::from_secs(120);

/// A rectangle in pixels, its right and bottom edges outside it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    pub fn width(&self) -> i32 {
        self.right - self.left
    }

    pub fn height(&self) -> i32 {
        self.bottom - self.top
    }
}

/// `v` pixels at 96 dpi, at `dpi`, rounded half up (0 dpi reads as 96).
pub fn scaled(v: i32, dpi: u32) -> i32 {
    let dpi = if dpi == 0 { 96 } else { i64::from(dpi) };
    ((i64::from(v) * dpi + 48) / 96) as i32
}

/// Where everything in the client area goes, at one scale.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Layout {
    pub width: i32,
    pub height: i32,
    pub tile: Rect,
    pub title: Rect,
    pub text: Rect,
    /// The band's top edge; its line is the row of pixels just under it.
    pub band_top: i32,
    pub open: Rect,
    pub close: Rect,
    pub title_px: i32,
    pub text_px: i32,
    pub button_px: i32,
}

/// The client area at `dpi`: each length scaled from its 96-dpi value, the
/// buttons set from the right and bottom edges.
pub fn layout(dpi: u32) -> Layout {
    let s = |v: i32| scaled(v, dpi);
    let (width, height) = (s(CLIENT_WIDTH), s(CLIENT_HEIGHT));
    let (pad_x, pad_y) = (s(PAD_X), s(PAD_Y));
    let band_top = height - s(BAND);
    let tile_left = pad_x + s(TILE_IN);
    let tile = Rect { left: tile_left, top: pad_y, right: tile_left + s(TILE), bottom: pad_y + s(TILE) };
    let text_left = tile.right + s(TILE_GAP);
    let title = Rect { left: text_left, top: pad_y, right: width - pad_x, bottom: pad_y + s(TITLE_LINE) };
    let text = Rect { left: text_left, top: title.bottom + s(TEXT_GAP), right: width - pad_x, bottom: band_top - pad_y };
    let bottom = height - s(BUTTON_BOTTOM);
    let top = bottom - s(BUTTON_HEIGHT);
    let close = Rect { left: width - pad_x - s(BUTTON_WIDTH), top, right: width - pad_x, bottom };
    let open = Rect { left: close.left - s(BUTTON_GAP) - s(BUTTON_WIDTH), top, right: close.left - s(BUTTON_GAP), bottom };
    Layout { width, height, tile, title, text, band_top, open, close, title_px: s(TITLE_PX), text_px: s(TEXT_PX), button_px: s(BUTTON_PX) }
}

/// Where a window of `outer` size (its whole frame) goes on a monitor whose
/// work area is `work`, at `dpi`: `MARGIN` in from the lower right, its left
/// and top edges kept on the work area.
pub fn place(work: Rect, outer: (i32, i32), dpi: u32) -> (i32, i32) {
    let margin = scaled(MARGIN, dpi);
    ((work.right - margin - outer.0).max(work.left), (work.bottom - margin - outer.1).max(work.top))
}

/// What the notice says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Says {
    /// The app is gone; `left` is the first held session's time left, None
    /// when none has a clock.
    Closed { sessions: usize, left: Option<Duration> },
    /// The app runs and does not answer.
    NotResponding { sessions: usize },
}

impl Says {
    pub fn title(&self) -> String {
        match self {
            Says::Closed { .. } => format!("{PRODUCT} closed"),
            Says::NotResponding { .. } => format!("{PRODUCT} is not responding"),
        }
    }

    pub fn sentence(&self) -> String {
        let sessions = match *self {
            Says::Closed { sessions, .. } | Says::NotResponding { sessions } => sessions,
        };
        let (running, they, wait, end) = if sessions == 1 { ("1 session is".to_string(), "It", "waits", "ends") } else { (format!("{sessions} sessions are"), "They", "wait", "end") };
        match *self {
            Says::Closed { left: Some(left), .. } => format!("{running} still running. {they} {wait} {} for the app, then {end}.", minutes_text(left)),
            Says::Closed { left: None, .. } => format!("{running} still running. {they} {wait} for the app."),
            Says::NotResponding { .. } => format!("{running} still running. End only {PRODUCT}."),
        }
    }

    /// Whether it offers Open app (the closed form); the stall form has Close only.
    pub fn opens(&self) -> bool {
        matches!(self, Says::Closed { .. })
    }
}

/// What the tray read at one look.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Facts {
    /// The app process (None before the first reading).
    pub app: Option<App>,
    /// What the tray shows for it (`tray::decide`).
    pub shown: Shown,
    /// Every held session has been let go of after one was seen attached
    /// (`tray::Silence`), for however short a time.
    pub silent: bool,
    /// The look came long after it was due: the PC slept (`tray::slept`).
    pub late: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Episode {
    Closure,
    Stall,
}

/// When the notice comes up, and what it says (see the module comment).
#[derive(Debug, Default)]
pub struct Rules {
    episode: Option<Episode>,
    /// Closed by the user, or begun at a late look: nothing is shown until
    /// the next closure or stall.
    hidden: bool,
}

impl Rules {
    pub fn new() -> Rules {
        Rules::default()
    }

    /// What the notice shows after this look; None: it is not up.
    pub fn look(&mut self, facts: Facts) -> Option<Says> {
        let episode = match (facts.app, facts.shown) {
            (Some(App::Gone { .. }), Shown::Closed { .. }) => Some(Episode::Closure),
            (Some(App::Running), Shown::NotResponding { .. }) => Some(Episode::Stall),
            // The silence count started again after a sleep: the same stall,
            // until the app answers.
            (Some(App::Running), Shown::Running { .. }) if facts.silent && self.episode == Some(Episode::Stall) => Some(Episode::Stall),
            _ => None,
        };
        if episode != self.episode {
            self.episode = episode;
            // A new closure or stall is a new notice; a stall first seen at a
            // late look is a sleep's, not the app's.
            self.hidden = facts.late && episode == Some(Episode::Stall);
        }
        if self.hidden {
            return None;
        }
        match (episode, facts.app, facts.shown) {
            (Some(Episode::Closure), Some(App::Gone { gone_for, went }), Shown::Closed { sessions, left }) => {
                let quiet = went == Went::Quit || (went == Went::Update && gone_for < UPDATE_QUIET);
                (sessions > 0 && !quiet).then_some(Says::Closed { sessions, left })
            }
            (Some(Episode::Stall), _, Shown::NotResponding { sessions } | Shown::Running { sessions }) if sessions > 0 => Some(Says::NotResponding { sessions }),
            _ => None,
        }
    }

    /// Close: hidden until the next closure or stall.
    pub fn close(&mut self) {
        if self.episode.is_some() {
            self.hidden = true;
        }
    }
}
