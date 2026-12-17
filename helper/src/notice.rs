//! The tray's notice (2.1.3-beta.38, RECP3 PR 2; the window is Windows
//! only): one small window, owned by the tray process (`tray.rs`), that says
//! once when the app closes while agent sessions are held, and once when it
//! stops answering, as the owner approved it (helper tray v1).
//!
//! When it comes up (`Rules`), from the facts the tray reads and nothing else:
//! - one notice a closure (the app process gone with agent sessions held) and
//!   one a stall (the app runs, and every held session it had attached has
//!   been let go of for `tray::SETTLE`; from 2.1.3-beta.38 also its window
//!   hung or its page not answering, `tray::app_stalled`, with or without a
//!   session held): none again in the same closure or stall, until the app is
//!   back or answers and then goes again;
//! - a stall's notice comes only once the app has been silent for
//!   `NOTICE_AFTER` (20 s, `Facts::quiet`, `tray::quiet_for`). The icon and
//!   its tip say it sooner (`tray::HUNG_AFTER`, 10 s, for a window that does
//!   not answer; `tray::SETTLE` for sessions let go of), so a freeze of ten
//!   or fifteen seconds shows the amber icon and no window. Once it is up it
//!   stays until the app answers, even when a sleep counts the silence again;
//! - none after a clean quit (no running mark: `tray::Went::Quit`);
//! - none while the app restarts for an update (the mark says "update")
//!   unless it is still gone `UPDATE_QUIET` (two minutes) later;
//! - none for a sleep: the tray starts the silence count again at a look that
//!   comes long after it was due (`tray::slept`), and a stall first seen at
//!   such a late look, or within `tray::WOKE_QUIET` of Windows saying the PC
//!   woke (`tray::woke`), is not the app's, so it gives no notice;
//! - no closure notice with no agent session held;
//! - it goes by itself when the app is back or answers, or (closed) nothing
//!   is held, and Close hides it until the next closure or stall.
//!
//! What it says (`Says`): the closed form "AI Code Conductor closed" and "5
//! sessions are still running. They wait 27 minutes for the app, then end.",
//! with Open app (which does what the tray menu's Open does) and Close; the
//! stall form (2.1.3-beta.38, RECP3 PR 3) "AI Code Conductor is not
//! responding" and "Your 5 sessions are safe. Give it a minute before ending
//! it." ("Give it a minute before ending it." with none held), with Close
//! only. The minutes are
//! the tray's own countdown (`tray::left_after`, whole minutes rounded down),
//! and the text changes in place as the tray reads again, only when the
//! words do (`Words`). Its title bar shows the key alone (`KEY_ICON`), as
//! the approved design does, whatever the tray's light.
//!
//! Its geometry (`layout`, `place`): a 446 by 186 client area at 100% under
//! Windows' own title bar, 16 px to the sides and 12 px above, a 36 px status
//! tile, the title and the sentence beside it, and a 64 px band at the bottom
//! with Close 16 px from the right and 15 px from the bottom and Open app
//! 8 px before it, each 122 by 34; every length is scaled from its 96-dpi
//! value for the monitor the window is on. It sits 16 px (scaled) in from the
//! lower right of the primary monitor's work area, and stays there: its title
//! bar does not move it.
//!
//! Its colours (`Scheme`, `scheme_of`): the approved design's light set
//! (`LIGHT`); the app's own dark set (`DARK`, each colour one of the dark
//! tokens in `src/renderer/styles.css`, named beside it) with a dark title bar
//! while Windows' apps are in dark mode (`AppsUseLightTheme` is 0); and
//! Windows' own colours while high contrast is on, which wins over both. They
//! are read again when Windows says the colours or settings changed
//! (`WM_SETTINGCHANGE`), so a notice that is open follows the change. Every
//! text of the dark set is at least 4.5:1 on the ground it is drawn on
//! (`Palette::texts`, `contrast`).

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
/// How long the app must have been silent before a stall's notice comes up
/// (`Facts::quiet`). The tray's icon turns amber sooner: a freeze of ten or
/// fifteen seconds is seen there and gives no window.
pub const NOTICE_AFTER: Duration = Duration::from_secs(20);
/// The title bar's icon: the key alone, with no light (`helper/assets/tray/key.ico`,
/// made by `scripts/export-tray-icons.mjs` from the approved notice's key).
pub const KEY_ICON: &[u8] = include_bytes!("../assets/tray/key.ico");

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

/// The stall form's ask, after what it says of the sessions held (none: alone).
pub const STALL_ASK: &str = "Give it a minute before ending it.";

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
            Says::NotResponding { sessions: 0 } => STALL_ASK.to_string(),
            Says::NotResponding { sessions: 1 } => format!("Your 1 session is safe. {STALL_ASK}"),
            Says::NotResponding { sessions } => format!("Your {sessions} sessions are safe. {STALL_ASK}"),
        }
    }

    /// Whether it offers Open app (the closed form); the stall form has Close only.
    pub fn opens(&self) -> bool {
        matches!(self, Says::Closed { .. })
    }

    /// What the window shows for it.
    pub fn words(&self) -> Words {
        Words { title: self.title(), sentence: self.sentence(), opens: self.opens() }
    }
}

/// What the window shows: its title, its sentence, and whether it offers
/// Open app. The window sets its words only when these change, not at each
/// look: a closed notice's time left differs at every look, its whole
/// minutes do not, and words set again for nothing are drawn again and read
/// out again by a screen reader.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Words {
    pub title: String,
    pub sentence: String,
    pub opens: bool,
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
    /// The look came long after it was due: the PC slept (`tray::slept`);
    /// or it comes within `tray::WOKE_QUIET` of Windows saying the PC woke
    /// (`tray::woke`).
    pub late: bool,
    /// How long the app has been silent: the longest of its silences
    /// (`tray::quiet_for`), none when it is not (zero). A stall's notice
    /// waits for `NOTICE_AFTER` of it.
    pub quiet: Duration,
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
    /// This stall has been silent for `NOTICE_AFTER` at some look: the notice
    /// is due, and stays due while the stall lasts (a sleep counts the silence
    /// again, and the window that was up stays up).
    waited: bool,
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
            self.waited = false;
        }
        if episode == Some(Episode::Stall) && facts.quiet >= NOTICE_AFTER {
            self.waited = true;
        }
        if self.hidden {
            return None;
        }
        match (episode, facts.app, facts.shown) {
            (Some(Episode::Closure), Some(App::Gone { gone_for, went }), Shown::Closed { sessions, left }) => {
                let quiet = went == Went::Quit || (went == Went::Update && gone_for < UPDATE_QUIET);
                (sessions > 0 && !quiet).then_some(Says::Closed { sessions, left })
            }
            // 2.1.3-beta.38: a stall shows with none held too (the app's own
            // stall, `tray::app_stalled`, needs no held session).
            // The stall is the icon's from its first look; the window waits for `NOTICE_AFTER`.
            (Some(Episode::Stall), _, Shown::NotResponding { sessions } | Shown::Running { sessions }) => self.waited.then_some(Says::NotResponding { sessions }),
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

/// A colour as `0xRRGGBB`.
pub type Rgb = u32;

/// Every colour the notice draws, as `0xRRGGBB`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Palette {
    /// The window's ground, behind the tile, the title and the sentence.
    pub surface: Rgb,
    /// The band at the bottom, behind the buttons, and its line above it.
    pub band: Rgb,
    pub line: Rgb,
    /// The title, and the sentence.
    pub text: Rgb,
    pub text2: Rgb,
    /// Open app: its face and its words.
    pub primary: Rgb,
    pub primary_text: Rgb,
    /// Close, and Open app greyed: the face, its edge, the edge's lower side,
    /// the words, and the greyed words (`muted`).
    pub button: Rgb,
    pub button_line: Rgb,
    pub button_bottom: Rgb,
    pub button_text: Rgb,
    pub muted: Rgb,
    /// The status tile: its disc and its glyph.
    pub tint: Rgb,
    pub ink: Rgb,
}

/// The light set, as the owner approved it (helper tray v1).
pub const LIGHT: Palette = Palette {
    surface: 0xf3f4f7,
    band: 0xebecef,
    line: 0xd5d6d9,
    text: 0x1b1d23,
    text2: 0x535760,
    primary: 0x0b5cbf,
    primary_text: 0xffffff,
    button: 0xfcfdfd,
    button_line: 0xe4e4e4,
    button_bottom: 0xcacaca,
    button_text: 0x1b1d23,
    muted: 0x8a8d94,
    tint: 0xfff2d9,
    ink: 0x925500,
};

/// The dark set: the app's own dark palette (the dark tokens in
/// `src/renderer/styles.css`; `tests/unit/helper-notice-dark-palette.test.ts`
/// keeps each colour equal to the token named beside it, and checks the
/// contrast ratios). The tile's disc is the app's own amber tint, the warning
/// colour at 20% over the surface; its glyph is the warning colour.
pub const DARK: Palette = Palette {
    surface: 0x1c2430,       // --surface-raised
    band: 0x111720,          // --surface-panel
    line: 0x33404f,          // --border-strong
    text: 0xeef2f7,          // --text-primary
    text2: 0xa8b2c0,         // --text-secondary
    primary: 0x2f9bff,       // --brand
    primary_text: 0x0a0e13,  // --text-on-brand
    button: 0x222c39,        // --surface-overlay
    button_line: 0x33404f,   // --border-strong
    button_bottom: 0x33404f, // --border-strong
    button_text: 0xeef2f7,   // --text-primary
    muted: 0x8c949d,         // --text-muted
    tint: 0x464336,          // --status-warning at 20% over --surface-raised
    ink: 0xecc14e,           // --status-warning
};

/// Which colours the notice has now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scheme {
    /// The approved design.
    Light,
    /// Windows' apps are in dark mode: the app's dark set and a dark title bar.
    Dark,
    /// Windows' own colours, whatever else is set.
    HighContrast,
}

/// The scheme from what Windows says now: whether high contrast is on, and
/// `AppsUseLightTheme` of the signed-in user (0: apps are dark; None: the
/// value is not there, as before Windows 10 1809, so light). High contrast
/// wins over dark.
pub fn scheme_of(high_contrast: bool, apps_use_light_theme: Option<u32>) -> Scheme {
    if high_contrast {
        Scheme::HighContrast
    } else if apps_use_light_theme == Some(0) {
        Scheme::Dark
    } else {
        Scheme::Light
    }
}

impl Scheme {
    /// The colours the notice paints itself; None for high contrast, which
    /// is Windows' own (the system's window, text and highlight colours).
    pub fn palette(self) -> Option<Palette> {
        match self {
            Scheme::Light => Some(LIGHT),
            Scheme::Dark => Some(DARK),
            Scheme::HighContrast => None,
        }
    }

    /// Whether the title bar is Windows' dark one.
    pub fn dark_title_bar(self) -> bool {
        self == Scheme::Dark
    }
}

/// A pressed button's face: a tenth darker, each channel on its own.
pub fn darker(c: Rgb) -> Rgb {
    let part = |shift: u32| ((c >> shift) & 0xFF) * 9 / 10;
    part(0) | (part(8) << 8) | (part(16) << 16)
}

/// The contrast ratio of two colours as WCAG 2 gives it: 1.0 for the same
/// colour, 21.0 for black on white; 4.5 is the least for text.
pub fn contrast(a: Rgb, b: Rgb) -> f64 {
    fn channel(c: u32) -> f64 {
        let c = f64::from(c & 0xFF) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    }
    let luminance = |c: Rgb| 0.2126 * channel(c >> 16) + 0.7152 * channel(c >> 8) + 0.0722 * channel(c);
    let (x, y) = (luminance(a), luminance(b));
    (x.max(y) + 0.05) / (x.min(y) + 0.05)
}

impl Palette {
    /// Every text the notice draws, each with its colour and the ground it is
    /// drawn on (`sys::paint_notice`, `paint_button` and `static_colours`):
    /// the title and the sentence on the surface, Close and Open app on their
    /// faces (and on the pressed faces), Open app greyed on Close's face, and
    /// the tile's glyph on its disc.
    pub fn texts(&self) -> [(&'static str, Rgb, Rgb); 8] {
        [
            ("the title", self.text, self.surface),
            ("the sentence", self.text2, self.surface),
            ("Close", self.button_text, self.button),
            ("Close pressed", self.button_text, darker(self.button)),
            ("Open app", self.primary_text, self.primary),
            ("Open app pressed", self.primary_text, darker(self.primary)),
            ("Open app greyed", self.muted, self.button),
            ("the tile's glyph", self.ink, self.tint),
        ]
    }
}

/// The window itself, on Windows: one per tray process, made at its first
/// showing and kept, hidden, until the tray ends. It runs on the tray's own
/// thread (the tray's loop dispatches its messages) and is drawn here, as
/// the approved design draws it: the surface, the band and its line, and the
/// amber tile; the title and the sentence in two of Windows' own static
/// controls; the buttons in a class of their own. Its colours are the
/// approved light set, or the app's dark set with a dark title bar while
/// Windows' apps are dark (`Scheme`), and Windows' high contrast colours
/// replace every colour while it is on; they are read again at each
/// `WM_SETTINGCHANGE` (and the other colour and display messages), so an open
/// notice follows a change. Every length follows the display's scale
/// (`WM_DPICHANGED`).
///
/// It stays where it is put, at the lower right of the primary display's
/// work area: its title bar answers as a border, not a caption, and a move
/// from its system menu is refused, so a drag never takes it to a monitor of
/// another scale and back. A change of scale, of the work area or of the
/// colours puts it in place again (`arrange`).
///
/// It never takes the keyboard focus: it is made with `WS_EX_NOACTIVATE`,
/// shown with `SW_SHOWNOACTIVATE`, answers a press with `MA_NOACTIVATE`, and
/// its buttons are drawn here and set nothing's focus (a standard button
/// sets its own focus when it is pressed, which activates its window).
///
/// Unsafe code: the window, its controls and their drawing. Each block says
/// why it is sound (`// SAFETY:`); `tests/unsafe_notes.rs` keeps that so.
/// user32 and gdi32 stay delay-loaded (`helper/.cargo/config.toml`), and
/// nothing of shcore is called. advapi32 (`RegGetValueW`, for `AppsUseLightTheme`)
/// and dwmapi (`DwmSetWindowAttribute`, for the dark title bar) are loaded from
/// the system folder at the call, as the tray's other libraries are, so no
/// other mode loads them and the program's imports do not change.
#[cfg(windows)]
#[allow(unsafe_code)]
pub mod sys {
    use super::{darker, layout, place, scaled, scheme_of, Layout, Rect, Says, Scheme, Words, CLASS, CLOSE_BUTTON, OPEN_BUTTON};
    use crate::tray::PRODUCT;
    use crate::winproc::wide;
    use std::cell::{Cell, RefCell};
    use std::ffi::c_void;
    use windows_sys::Win32::Foundation::{GetLastError, COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::{
        BeginPaint, CreateCompatibleBitmap, CreateCompatibleDC, CreateFontW, CreatePen, CreateSolidBrush, DeleteDC, DeleteObject, DrawTextW, Ellipse, EndPaint, FillRect, GetDC, GetMonitorInfoW,
        GetStockObject, GetSysColor, GetTextFaceW, InvalidateRect, LineTo, MonitorFromPoint, MoveToEx, Polyline, RedrawWindow, ReleaseDC, RoundRect, SelectObject, SetBkColor, SetBkMode, SetBrushOrgEx,
        SetStretchBltMode, SetTextColor, StretchBlt, COLOR_GRAYTEXT, COLOR_HIGHLIGHT, COLOR_HIGHLIGHTTEXT, COLOR_WINDOW, COLOR_WINDOWTEXT, DT_CENTER, DT_NOPREFIX, DT_SINGLELINE, DT_VCENTER, HALFTONE,
        HBRUSH, HDC, HFONT, HGDIOBJ, MONITORINFO, MONITOR_DEFAULTTOPRIMARY, NULL_BRUSH, NULL_PEN, PAINTSTRUCT, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE, SRCCOPY,
    };
    use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
    use windows_sys::Win32::UI::HiDpi::{AdjustWindowRectExForDpi, GetDpiForWindow};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, GetClientRect, GetDlgCtrlID, GetDlgItem, GetParent, IsWindowVisible, LoadCursorW, PostMessageW, RegisterClassExW, SendMessageW, SetWindowPos,
        SetWindowTextW, ShowWindow, SystemParametersInfoW, HWND_TOPMOST, ICON_BIG, ICON_SMALL, IDC_ARROW, MA_NOACTIVATE, SPI_GETHIGHCONTRAST, SWP_NOACTIVATE, SWP_NOZORDER, SW_HIDE, SW_SHOWNA,
        SW_SHOWNOACTIVATE, WM_CLOSE, WM_COMMAND, WM_CTLCOLORSTATIC, WM_DISPLAYCHANGE, WM_DPICHANGED, WM_ERASEBKGND, WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MOUSEACTIVATE, WM_MOUSEMOVE, WM_PAINT, WM_SETFONT,
        WM_SETICON, WM_SETTINGCHANGE, WM_SYSCOLORCHANGE, WM_THEMECHANGED, WNDCLASSEXW, WS_CAPTION, WS_CHILD, WS_CLIPCHILDREN, WS_DISABLED, WS_EX_NOACTIVATE, WS_EX_TOPMOST, WS_SYSMENU, WS_VISIBLE,
    };

    /// The controls, by their ids (`GetDlgItem`; tests/notice_window.rs reads them so).
    const OPEN_ID: i32 = 1;
    const CLOSE_ID: i32 = 2;
    const TITLE_ID: i32 = 3;
    const TEXT_ID: i32 = 4;
    /// The buttons' own class.
    const BUTTON_CLASS: &str = "aicc-helper notice button";
    const STATIC_CLASS: &str = "STATIC";
    /// The window: Windows' own title bar with its close button; never
    /// activated, above other windows.
    const STYLE: u32 = WS_CAPTION | WS_SYSMENU | WS_CLIPCHILDREN;
    const EX_STYLE: u32 = WS_EX_NOACTIVATE | WS_EX_TOPMOST;
    /// The type faces, Windows 11's first.
    const FACES: [&str; 2] = ["Segoe UI Variable Text", "Segoe UI"];
    /// The tile is drawn this many times larger, then shrunk, so its edges are smooth.
    const TILE_SCALE: i32 = 4;
    /// A button's corner radius at 100%.
    const RADIUS: i32 = 4;
    /// Windows' "class already exists" error.
    const ERROR_CLASS_ALREADY_EXISTS: u32 = 1410;
    // winuser.h and wingdi.h
    const SS_LEFT: u32 = 0x0000;
    const SS_LEFTNOWORDWRAP: u32 = 0x000C;
    const SS_NOPREFIX: u32 = 0x0080;
    const SS_ENDELLIPSIS: u32 = 0x4000;
    const MK_LBUTTON: usize = 0x0001;
    const HCF_HIGHCONTRASTON: u32 = 0x0001;
    /// winreg.h: `HKEY_CURRENT_USER`, as the header casts it (sign-extended).
    const HKEY_CURRENT_USER: usize = 0x8000_0001u32 as i32 as isize as usize;
    /// `RRF_RT_REG_DWORD`: a value of the type DWORD only.
    const RRF_RT_REG_DWORD: u32 = 0x0000_0010;
    /// Where Windows keeps whether apps are light or dark: `AppsUseLightTheme`.
    const PERSONALIZE_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize";
    const APPS_USE_LIGHT_THEME: &str = "AppsUseLightTheme";
    /// dwmapi.h: the title bar in its dark form (attribute 20 from Windows 10
    /// version 2004; 19 before it).
    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    const DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_2004: u32 = 19;
    /// `RDW_FRAME`: the title bar and border are drawn again too.
    const RDW_FRAME: u32 = 0x0400;
    const TRANSPARENT_BACKGROUND: i32 = 1;
    const PS_SOLID: i32 = 0;
    const PS_INSIDEFRAME: i32 = 6;
    const DEFAULT_CHARSET: u32 = 1;
    const CLEARTYPE_QUALITY: u32 = 5;
    const FW_NORMAL: i32 = 400;
    const FW_SEMIBOLD: i32 = 600;
    const WM_NCHITTEST: u32 = 0x0084;
    const WM_SYSCOMMAND: u32 = 0x0112;
    const SC_MOVE: usize = 0xF010;
    const HTCAPTION: LRESULT = 2;
    const HTBORDER: LRESULT = 18;

    type Proc = unsafe extern "system" fn(HWND, u32, WPARAM, LPARAM) -> LRESULT;
    type AnyFn = unsafe extern "system" fn() -> isize;
    /// advapi32 `RegGetValueW` (hkey, sub key, value, flags, type, data, size).
    type RegGetValueFn = unsafe extern "system" fn(usize, *const u16, *const u16, u32, *mut u32, *mut c_void, *mut u32) -> i32;
    /// dwmapi `DwmSetWindowAttribute` (window, attribute, value, its size).
    type SetWindowAttributeFn = unsafe extern "system" fn(HWND, u32, *const c_void, u32) -> i32;

    /// What was pressed on the notice.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Asked {
        Open,
        Close,
    }

    /// HIGHCONTRASTW (winuser.h).
    #[repr(C)]
    struct HighContrast {
        size: u32,
        flags: u32,
        scheme: *mut u16,
    }

    /// The notice's colours (`Palette`, in Windows' byte order): the approved
    /// design's light set, the app's dark set, or Windows' own while high
    /// contrast is on.
    #[derive(Clone, Copy)]
    struct Colours {
        high: bool,
        /// The dark set is in use: the title bar is Windows' dark one.
        dark: bool,
        surface: COLORREF,
        band: COLORREF,
        line: COLORREF,
        text: COLORREF,
        text2: COLORREF,
        primary: COLORREF,
        primary_text: COLORREF,
        button: COLORREF,
        button_line: COLORREF,
        button_bottom: COLORREF,
        button_text: COLORREF,
        muted: COLORREF,
        tint: COLORREF,
        ink: COLORREF,
    }

    /// `0xRRGGBB` as Windows holds a colour.
    const fn rgb(hex: u32) -> COLORREF {
        ((hex >> 16) & 0xFF) | (hex & 0xFF00) | ((hex & 0xFF) << 16)
    }

    fn high_contrast() -> bool {
        let mut hc = HighContrast { size: std::mem::size_of::<HighContrast>() as u32, flags: 0, scheme: std::ptr::null_mut() };
        // SAFETY: `hc` is a whole HIGHCONTRASTW (its size field says so), a
        // local the call writes.
        let read = unsafe { SystemParametersInfoW(SPI_GETHIGHCONTRAST, hc.size, &mut hc as *mut HighContrast as *mut c_void, 0) } != 0;
        read && hc.flags & HCF_HIGHCONTRASTON != 0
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

    /// `AppsUseLightTheme` of the signed-in user, read now: 0 when apps are
    /// dark. None when it cannot be read (the value is not there before
    /// Windows 10 1809). advapi32 is loaded from the system folder at this
    /// call, so no mode but the tray's asks for it.
    fn apps_use_light_theme() -> Option<u32> {
        let get = export::<RegGetValueFn>(system_library("advapi32.dll")?, b"RegGetValueW\0")?;
        let (key, value) = (wide(PERSONALIZE_KEY), wide(APPS_USE_LIGHT_THEME));
        let mut data = 0u32;
        let mut size = std::mem::size_of::<u32>() as u32;
        // SAFETY: `get` is `RegGetValueW` (the type its documentation gives);
        // `key` and `value` are NUL-ended and live through the call; `data`
        // and `size` are locals of the size the call is told (a DWORD).
        let status = unsafe { get(HKEY_CURRENT_USER, key.as_ptr(), value.as_ptr(), RRF_RT_REG_DWORD, std::ptr::null_mut(), &mut data as *mut u32 as *mut c_void, &mut size) };
        (status == 0).then_some(data)
    }

    /// The title bar in Windows' dark form while `dark`, and its light form
    /// otherwise. A Windows that does not know the attribute leaves it as it
    /// was. dwmapi is loaded from the system folder at this call.
    fn title_bar(window: HWND, dark: bool) {
        let Some(set) = system_library("dwmapi.dll").and_then(|module| export::<SetWindowAttributeFn>(module, b"DwmSetWindowAttribute\0")) else {
            return;
        };
        let on = i32::from(dark);
        for attribute in [DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_USE_IMMERSIVE_DARK_MODE_BEFORE_2004] {
            // SAFETY: `set` is `DwmSetWindowAttribute` (the type its
            // documentation gives); `window` is the notice; `on` is a local
            // BOOL of the size the call is told, alive through it.
            let done = unsafe { set(window, attribute, &on as *const i32 as *const c_void, std::mem::size_of::<i32>() as u32) };
            if done >= 0 {
                return;
            }
        }
    }

    /// The colours now: read each time they are asked for, so a change
    /// Windows makes while the notice is open is picked up at the next
    /// `rescale`.
    fn colours() -> Colours {
        let scheme = scheme_of(high_contrast(), apps_use_light_theme());
        if let Some(p) = scheme.palette() {
            return Colours {
                high: false,
                dark: scheme == Scheme::Dark,
                surface: rgb(p.surface),
                band: rgb(p.band),
                line: rgb(p.line),
                text: rgb(p.text),
                text2: rgb(p.text2),
                primary: rgb(p.primary),
                primary_text: rgb(p.primary_text),
                button: rgb(p.button),
                button_line: rgb(p.button_line),
                button_bottom: rgb(p.button_bottom),
                button_text: rgb(p.button_text),
                muted: rgb(p.muted),
                tint: rgb(p.tint),
                ink: rgb(p.ink),
            };
        }
        let system = |index| {
            // SAFETY: a plain call that reads one of the system's colours.
            unsafe { GetSysColor(index) }
        };
        let (window, text) = (system(COLOR_WINDOW), system(COLOR_WINDOWTEXT));
        Colours {
            high: true,
            dark: false,
            surface: window,
            band: window,
            line: text,
            text,
            text2: text,
            primary: system(COLOR_HIGHLIGHT),
            primary_text: system(COLOR_HIGHLIGHTTEXT),
            button: window,
            button_line: text,
            button_bottom: text,
            button_text: text,
            muted: system(COLOR_GRAYTEXT),
            tint: window,
            ink: text,
        }
    }

    /// The fonts, brush, colours and lengths at one scale.
    struct Paint {
        dpi: u32,
        layout: Layout,
        colours: Colours,
        surface: HBRUSH,
        title: HFONT,
        text: HFONT,
        button: HFONT,
        strong: HFONT,
    }

    impl Paint {
        fn new(dpi: u32) -> Paint {
            let layout = layout(dpi);
            let colours = colours();
            Paint {
                dpi,
                layout,
                colours,
                surface: brush(colours.surface),
                title: font(layout.title_px, FW_SEMIBOLD),
                text: font(layout.text_px, FW_NORMAL),
                button: font(layout.button_px, FW_NORMAL),
                strong: font(layout.button_px, FW_SEMIBOLD),
            }
        }

        /// Every object made, deleted once; none is selected anywhere by now.
        fn free(self) {
            for object in [self.surface, self.title, self.text, self.button, self.strong] {
                delete(object);
            }
        }
    }

    thread_local! {
        /// The notice's fonts, brush, colours and lengths, while it exists.
        static PAINT: RefCell<Option<Paint>> = const { RefCell::new(None) };
        /// What was pressed, for the tray's loop.
        static ASKED: Cell<Option<Asked>> = const { Cell::new(None) };
        /// The button held down, by its id (0: none).
        static PRESSED: Cell<i32> = const { Cell::new(0) };
        /// The app named a program to open.
        static CAN_OPEN: Cell<bool> = const { Cell::new(false) };
        /// The two classes are registered.
        static REGISTERED: Cell<bool> = const { Cell::new(false) };
    }

    fn with_paint<R>(f: impl FnOnce(&Paint) -> R) -> Option<R> {
        PAINT.with(|p| p.try_borrow().ok().and_then(|p| p.as_ref().map(f)))
    }

    /// Put `new` in place and free what was there (or `new`, while the old
    /// one is being read).
    fn set_paint(new: Option<Paint>) {
        let old = PAINT.with(|p| match p.try_borrow_mut() {
            Ok(mut p) => std::mem::replace(&mut *p, new),
            Err(_) => new,
        });
        if let Some(old) = old {
            old.free();
        }
    }

    fn delete(object: HGDIOBJ) {
        if !object.is_null() {
            // SAFETY: an object made here, selected nowhere now, deleted once.
            unsafe { DeleteObject(object) };
        }
    }

    fn brush(colour: COLORREF) -> HBRUSH {
        // SAFETY: a plain call; the brush made is deleted once, by its owner.
        unsafe { CreateSolidBrush(colour) }
    }

    fn pen(style: i32, width: i32, colour: COLORREF) -> HGDIOBJ {
        // SAFETY: a plain call; the pen made is deleted once, by its owner.
        unsafe { CreatePen(style, width.max(1), colour) }
    }

    /// Whether `font` is of the face `face` (the font mapper gives another
    /// face for one the system does not have).
    fn is_face(font: HFONT, face: &str) -> bool {
        // SAFETY: the screen's device context, released below.
        let screen = unsafe { GetDC(std::ptr::null_mut()) };
        if screen.is_null() {
            return true;
        }
        let mut name = [0u16; 64];
        // SAFETY: `screen` is live and `font` a live font, put back below;
        // `name` is a local of the length given.
        let n = unsafe {
            let before = SelectObject(screen, font);
            let n = GetTextFaceW(screen, name.len() as i32, name.as_mut_ptr());
            SelectObject(screen, before);
            n
        };
        // SAFETY: the context taken above, released once.
        unsafe { ReleaseDC(std::ptr::null_mut(), screen) };
        let end = name.iter().position(|u| *u == 0).unwrap_or(name.len());
        n > 0 && String::from_utf16_lossy(&name[..end]).eq_ignore_ascii_case(face)
    }

    /// A font of `px` pixels and `weight`, in Windows 11's face where the
    /// system has it, else in Segoe UI.
    fn font(px: i32, weight: i32) -> HFONT {
        let make = |face: &str| {
            let face = wide(face);
            // SAFETY: `face` is NUL-ended and lives through the call; the
            // font made is deleted once, by its owner.
            unsafe { CreateFontW(-px, 0, 0, 0, weight, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, face.as_ptr()) }
        };
        for face in FACES {
            let font = make(face);
            if !font.is_null() && is_face(font, face) {
                return font;
            }
            delete(font);
        }
        make(FACES[FACES.len() - 1])
    }

    /// Fill `r` of `dc` with `colour`.
    fn fill(dc: HDC, r: Rect, colour: COLORREF) {
        let paint = brush(colour);
        if paint.is_null() {
            return;
        }
        let rect = RECT { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        // SAFETY: `dc` is a live device context of this thread; `rect` and
        // the brush live through the call.
        unsafe { FillRect(dc, &rect, paint) };
        delete(paint);
    }

    /// Run `f` with `pen` and `brush` selected into `dc`, then put back what
    /// was there.
    fn with_objects(dc: HDC, pen: HGDIOBJ, brush: HGDIOBJ, f: impl FnOnce()) {
        // SAFETY: `dc` is live and both are live objects; the ones before are
        // put back below.
        let (old_pen, old_brush) = unsafe { (SelectObject(dc, pen), SelectObject(dc, brush)) };
        f();
        // SAFETY: the objects `SelectObject` gave back, each put back once.
        unsafe {
            SelectObject(dc, old_pen);
            SelectObject(dc, old_brush);
        }
    }

    /// The amber status tile: a disc and a terminal's glyph (the approved
    /// design's, in its 36 px units), drawn `TILE_SCALE` times larger and
    /// shrunk with halftone, so its edges are smooth.
    fn draw_tile(dc: HDC, tile: Rect, c: &Colours) {
        let size = tile.width();
        if size <= 0 {
            return;
        }
        let big = size * TILE_SCALE;
        // SAFETY: `dc` is live; the context made is deleted below.
        let memory = unsafe { CreateCompatibleDC(dc) };
        // SAFETY: `dc` is live; the bitmap made is deleted below.
        let bitmap = unsafe { CreateCompatibleBitmap(dc, big, big) };
        if !memory.is_null() && !bitmap.is_null() {
            // SAFETY: both were made above; the bitmap before is put back below.
            let before = unsafe { SelectObject(memory, bitmap) };
            fill(memory, Rect { left: 0, top: 0, right: big, bottom: big }, c.surface);
            let u = |v: f32| (v * big as f32 / 36.0).round() as i32;
            // SAFETY: stock objects, never deleted.
            let (no_pen, hollow) = unsafe { (GetStockObject(NULL_PEN), GetStockObject(NULL_BRUSH)) };
            let disc = brush(c.tint);
            let ring = if c.high { pen(PS_INSIDEFRAME, u(1.0), c.ink) } else { std::ptr::null_mut() };
            with_objects(memory, if ring.is_null() { no_pen } else { ring }, disc, || {
                // SAFETY: `memory` has the pen and the brush selected.
                unsafe { Ellipse(memory, 0, 0, big, big) };
            });
            // The glyph's 22 by 18 box sits at (7, 9) in the tile.
            let at = |x: f32, y: f32| POINT { x: u(7.0 + x), y: u(9.0 + y) };
            let (corner, far) = (at(1.75, 1.75), at(20.25, 16.25));
            let chevron = [at(6.0, 6.8), at(8.7, 9.0), at(6.0, 11.2)];
            let rule = [at(11.4, 11.6), at(16.0, 11.6)];
            let stroke = pen(PS_SOLID, u(1.5), c.ink);
            with_objects(memory, stroke, hollow, || {
                // SAFETY: `memory` has the pen and the hollow brush selected;
                // the points live through the calls.
                unsafe {
                    RoundRect(memory, corner.x, corner.y, far.x, far.y, u(5.0), u(5.0));
                    Polyline(memory, chevron.as_ptr(), chevron.len() as i32);
                    Polyline(memory, rule.as_ptr(), rule.len() as i32);
                }
            });
            // SAFETY: `dc` is live; halftone asks for the brush origin to be
            // set after it, which the second call does.
            unsafe {
                SetStretchBltMode(dc, HALFTONE);
                SetBrushOrgEx(dc, 0, 0, std::ptr::null_mut());
            }
            // SAFETY: both contexts are live and the bitmap is `big` square.
            unsafe { StretchBlt(dc, tile.left, tile.top, size, size, memory, 0, 0, big, big, SRCCOPY) };
            // SAFETY: the bitmap `SelectObject` gave back, put back once.
            unsafe { SelectObject(memory, before) };
            for object in [disc, ring, stroke] {
                delete(object);
            }
        }
        delete(bitmap);
        if !memory.is_null() {
            // SAFETY: the context made above, deleted once, last.
            unsafe { DeleteDC(memory) };
        }
    }

    fn paint_notice(window: HWND) {
        // SAFETY: PAINTSTRUCT is plain data; all zero bytes is its empty value.
        let mut ps: PAINTSTRUCT = unsafe { std::mem::zeroed() };
        // SAFETY: `window` is the notice, painted on its own thread; the
        // paint is ended below.
        let dc = unsafe { BeginPaint(window, &mut ps) };
        if dc.is_null() {
            return;
        }
        with_paint(|p| {
            let (l, c) = (&p.layout, &p.colours);
            let line = scaled(1, p.dpi).max(1);
            fill(dc, Rect { left: 0, top: 0, right: l.width, bottom: l.band_top }, c.surface);
            fill(dc, Rect { left: 0, top: l.band_top, right: l.width, bottom: l.band_top + line }, c.line);
            fill(dc, Rect { left: 0, top: l.band_top + line, right: l.width, bottom: l.height }, c.band);
            draw_tile(dc, l.tile, c);
        });
        // SAFETY: the paint begun above, ended once.
        unsafe { EndPaint(window, &ps) };
    }

    fn paint_button(window: HWND) {
        // SAFETY: a plain call on this button.
        let id = unsafe { GetDlgCtrlID(window) };
        let primary = id == OPEN_ID;
        let enabled = !primary || CAN_OPEN.with(|c| c.get());
        let pressed = enabled && PRESSED.with(|p| p.get()) == id;
        // SAFETY: PAINTSTRUCT is plain data; all zero bytes is its empty value.
        let mut ps: PAINTSTRUCT = unsafe { std::mem::zeroed() };
        // SAFETY: `window` is one of the notice's buttons, painted on its own
        // thread; the paint is ended below.
        let dc = unsafe { BeginPaint(window, &mut ps) };
        if dc.is_null() {
            return;
        }
        let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        // SAFETY: `r` is a local the call writes.
        unsafe { GetClientRect(window, &mut r) };
        with_paint(|p| {
            let c = &p.colours;
            let (face, edge, bottom, ink, font) = match (primary, enabled) {
                (true, true) => (c.primary, c.primary, c.primary, c.primary_text, p.strong),
                (true, false) => (c.button, c.button_line, c.button_bottom, c.muted, p.strong),
                (false, _) => (c.button, c.button_line, c.button_bottom, c.button_text, p.button),
            };
            let face = if pressed && !c.high { darker(face) } else { face };
            fill(dc, Rect { left: 0, top: 0, right: r.right, bottom: r.bottom }, c.band);
            let radius = scaled(RADIUS, p.dpi);
            let width = scaled(1, p.dpi).max(1);
            let border = pen(PS_INSIDEFRAME, width, edge);
            let inside = brush(face);
            with_objects(dc, border, inside, || {
                // SAFETY: `dc` has the pen and the brush selected.
                unsafe { RoundRect(dc, 0, 0, r.right, r.bottom, radius * 2, radius * 2) };
            });
            delete(border);
            delete(inside);
            if bottom != edge {
                // The bottom edge a shade darker, as Windows draws a button.
                let shade = pen(PS_SOLID, width, bottom);
                // SAFETY: a stock object, never deleted.
                let hollow = unsafe { GetStockObject(NULL_BRUSH) };
                with_objects(dc, shade, hollow, || {
                    let y = r.bottom - (width + 1) / 2;
                    // SAFETY: `dc` has the pen selected.
                    unsafe {
                        MoveToEx(dc, radius, y, std::ptr::null_mut());
                        LineTo(dc, r.right - radius, y);
                    }
                });
                delete(shade);
            }
            let words = wide(if primary { OPEN_BUTTON } else { CLOSE_BUTTON });
            let mut area = r;
            // SAFETY: `dc` is live; `font` is a live font, put back below;
            // `words` is NUL-ended and `area` a local, both alive through the calls.
            unsafe {
                let before = SelectObject(dc, font);
                SetBkMode(dc, TRANSPARENT_BACKGROUND);
                SetTextColor(dc, ink);
                DrawTextW(dc, words.as_ptr(), -1, &mut area, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
                SelectObject(dc, before);
            }
        });
        // SAFETY: the paint begun above, ended once.
        unsafe { EndPaint(window, &ps) };
    }

    /// The title's and the sentence's colours: their text on the surface.
    fn static_colours(window: HWND, dc: HDC, control: HWND) -> Option<LRESULT> {
        // SAFETY: a plain call on the notice.
        let title = unsafe { GetDlgItem(window, TITLE_ID) };
        with_paint(|p| {
            let ink = if control == title { p.colours.text } else { p.colours.text2 };
            // SAFETY: `dc` is the control's device context, handed to this message.
            unsafe {
                SetTextColor(dc, ink);
                SetBkColor(dc, p.colours.surface);
            }
            p.surface as LRESULT
        })
    }

    fn dpi_of(window: HWND) -> u32 {
        // SAFETY: a plain call on the notice.
        match unsafe { GetDpiForWindow(window) } {
            0 => 96,
            dpi => dpi,
        }
    }

    /// The primary display's work area: the notice sits at its lower right.
    fn work_area() -> Rect {
        // SAFETY: a plain call; the primary display always answers it.
        let monitor = unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) };
        // SAFETY: MONITORINFO is plain data; all zero bytes is its empty value.
        let mut info: MONITORINFO = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        // SAFETY: `info` is a local the call writes, its size field set.
        if unsafe { GetMonitorInfoW(monitor, &mut info) } == 0 {
            return Rect { left: 0, top: 0, right: 1024, bottom: 768 };
        }
        let w = info.rcWork;
        Rect { left: w.left, top: w.top, right: w.right, bottom: w.bottom }
    }

    /// The controls where the layout puts them, and the window, its client
    /// area the layout's size, at the lower right of the work area.
    fn arrange(window: HWND) {
        let Some((dpi, l)) = with_paint(|p| (p.dpi, p.layout)) else {
            return;
        };
        for (id, r) in [(TITLE_ID, l.title), (TEXT_ID, l.text), (OPEN_ID, l.open), (CLOSE_ID, l.close)] {
            // SAFETY: plain calls on the notice's own controls.
            unsafe { SetWindowPos(GetDlgItem(window, id), std::ptr::null_mut(), r.left, r.top, r.width(), r.height(), SWP_NOZORDER | SWP_NOACTIVATE) };
        }
        let mut outer = RECT { left: 0, top: 0, right: l.width, bottom: l.height };
        // SAFETY: `outer` is a local the call writes.
        unsafe { AdjustWindowRectExForDpi(&mut outer, STYLE, 0, EX_STYLE, dpi) };
        let size = (outer.right - outer.left, outer.bottom - outer.top);
        let (x, y) = place(work_area(), size, dpi);
        // SAFETY: a plain call on the notice, which it does not activate.
        unsafe { SetWindowPos(window, HWND_TOPMOST, x, y, size.0, size.1, SWP_NOACTIVATE) };
    }

    /// The title's and the sentence's fonts.
    fn give_fonts(window: HWND, title: HFONT, text: HFONT) {
        for (id, font) in [(TITLE_ID, title), (TEXT_ID, text)] {
            // SAFETY: plain calls on the notice's own controls; the font
            // outlives its use there (the next one is given before it is freed).
            unsafe { SendMessageW(GetDlgItem(window, id), WM_SETFONT, font as WPARAM, 1) };
        }
    }

    /// Everything again at `dpi`, with the colours as they are now.
    fn rescale(window: HWND, dpi: u32) {
        let paint = Paint::new(dpi);
        let dark = paint.colours.dark;
        give_fonts(window, paint.title, paint.text);
        set_paint(Some(paint));
        title_bar(window, dark);
        arrange(window);
        // SAFETY: a plain call on the notice: it, its title bar and its controls are drawn again.
        unsafe { RedrawWindow(window, std::ptr::null(), std::ptr::null_mut(), RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN | RDW_FRAME) };
    }

    fn set_text(window: HWND, id: i32, text: &str) {
        let text = wide(text);
        // SAFETY: a plain call on the notice's own control; `text` is
        // NUL-ended and lives through the call.
        unsafe { SetWindowTextW(GetDlgItem(window, id), text.as_ptr()) };
    }

    /// The notice's messages. Each press is only noted, for the tray's loop.
    ///
    /// # Safety
    ///
    /// Windows calls it on this thread, with a message for the window `make`
    /// made and that message's own parameters.
    unsafe extern "system" fn notice_proc(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match message {
            WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
            WM_COMMAND => {
                match (wparam & 0xFFFF) as i32 {
                    OPEN_ID if CAN_OPEN.with(|c| c.get()) => ASKED.with(|a| a.set(Some(Asked::Open))),
                    CLOSE_ID => ASKED.with(|a| a.set(Some(Asked::Close))),
                    _ => {}
                }
                0
            }
            // The title bar's close button: Close, never the end of the window.
            WM_CLOSE => {
                ASKED.with(|a| a.set(Some(Asked::Close)));
                0
            }
            WM_ERASEBKGND => 1,
            WM_PAINT => {
                paint_notice(window);
                0
            }
            WM_CTLCOLORSTATIC => match static_colours(window, wparam as HDC, lparam as HWND) {
                Some(answer) => answer,
                // SAFETY: the message and parameters Windows passed, handed on as they came.
                None => unsafe { DefWindowProcW(window, message, wparam, lparam) },
            },
            // Its title bar does not move it (see the module's sys comment):
            // a press there is a border's, and the system menu's Move does nothing.
            WM_NCHITTEST => {
                // SAFETY: the message and parameters Windows passed, handed on as they came.
                let hit = unsafe { DefWindowProcW(window, message, wparam, lparam) };
                if hit == HTCAPTION {
                    HTBORDER
                } else {
                    hit
                }
            }
            WM_SYSCOMMAND if (wparam & 0xFFF0) == SC_MOVE => 0,
            // The window does not move, so a new scale is its monitor's own:
            // everything again at it, in the same place (the rect Windows
            // suggests is for a window that was dragged).
            WM_DPICHANGED => {
                rescale(window, (wparam & 0xFFFF) as u32);
                0
            }
            WM_SETTINGCHANGE | WM_SYSCOLORCHANGE | WM_THEMECHANGED | WM_DISPLAYCHANGE => {
                let dpi = with_paint(|p| p.dpi).unwrap_or_else(|| dpi_of(window));
                rescale(window, dpi);
                // SAFETY: the message and parameters Windows passed, handed on as they came.
                unsafe { DefWindowProcW(window, message, wparam, lparam) }
            }
            // SAFETY: the message and parameters Windows passed, handed on as they came.
            _ => unsafe { DefWindowProcW(window, message, wparam, lparam) },
        }
    }

    /// Whether a button is held down; a button is drawn again when that changes.
    fn press_state(window: HWND, down: bool) {
        // SAFETY: a plain call on this button.
        let id = unsafe { GetDlgCtrlID(window) };
        let was = PRESSED.with(|p| p.get());
        let now = if down {
            id
        } else if was == id {
            0
        } else {
            was
        };
        if now == was {
            return;
        }
        PRESSED.with(|p| p.set(now));
        // SAFETY: a plain call on this button.
        let notice = unsafe { GetParent(window) };
        for changed in [was, now] {
            if changed != 0 {
                // SAFETY: plain calls on the notice's own button: it is drawn again.
                unsafe { InvalidateRect(GetDlgItem(notice, changed), std::ptr::null(), 0) };
            }
        }
    }

    /// A button's messages: pressed with the mouse without taking the focus
    /// (a release over the button it went down on is its press).
    ///
    /// # Safety
    ///
    /// Windows calls it on this thread, with a message for one of the
    /// notice's buttons and that message's own parameters.
    unsafe extern "system" fn button_proc(window: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match message {
            WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
            WM_LBUTTONDOWN => {
                press_state(window, true);
                0
            }
            WM_MOUSEMOVE if wparam & MK_LBUTTON == 0 => {
                press_state(window, false);
                0
            }
            WM_LBUTTONUP => {
                // SAFETY: a plain call on this button.
                let id = unsafe { GetDlgCtrlID(window) };
                if PRESSED.with(|p| p.get()) == id {
                    press_state(window, false);
                    // SAFETY: a post to the notice that owns this button; it
                    // reads only the id.
                    unsafe { PostMessageW(GetParent(window), WM_COMMAND, id as WPARAM, window as LPARAM) };
                }
                0
            }
            WM_ERASEBKGND => 1,
            WM_PAINT => {
                paint_button(window);
                0
            }
            // SAFETY: the message and parameters Windows passed, handed on as they came.
            _ => unsafe { DefWindowProcW(window, message, wparam, lparam) },
        }
    }

    /// The notice's two classes, registered once.
    fn register() -> bool {
        if REGISTERED.with(|r| r.get()) {
            return true;
        }
        // SAFETY: a null name asks for this program's own module, which lives
        // as long as the process.
        let instance = unsafe { GetModuleHandleW(std::ptr::null()) };
        // SAFETY: a plain call for a system cursor, which is never freed.
        let arrow = unsafe { LoadCursorW(std::ptr::null_mut(), IDC_ARROW) };
        for (name, handler) in [(CLASS, notice_proc as Proc), (BUTTON_CLASS, button_proc as Proc)] {
            let class = wide(name);
            // SAFETY: WNDCLASSEXW is plain data; all zero bytes is its empty value.
            let mut wc: WNDCLASSEXW = unsafe { std::mem::zeroed() };
            wc.cbSize = std::mem::size_of::<WNDCLASSEXW>() as u32;
            wc.lpfnWndProc = Some(handler);
            wc.hInstance = instance;
            wc.hCursor = arrow;
            wc.lpszClassName = class.as_ptr();
            // SAFETY: `wc` is whole and `class` lives through the call, which
            // copies the name.
            if unsafe { RegisterClassExW(&wc) } == 0 {
                // SAFETY: a plain call, made at once after the one whose error it reads.
                if unsafe { GetLastError() } != ERROR_CLASS_ALREADY_EXISTS {
                    return false;
                }
            }
        }
        REGISTERED.with(|r| r.set(true));
        true
    }

    /// The window and its controls, hidden, sized and placed.
    fn make(can_open: bool) -> Option<HWND> {
        if !register() {
            return None;
        }
        CAN_OPEN.with(|c| c.set(can_open));
        // SAFETY: a null name asks for this program's own module, which lives
        // as long as the process.
        let instance = unsafe { GetModuleHandleW(std::ptr::null()) };
        let (class, title) = (wide(CLASS), wide(PRODUCT));
        let work = work_area();
        // SAFETY: `class` and `title` are NUL-ended and live through the call;
        // no parent, menu or creation parameter. It is made hidden on the
        // primary display, so it takes that display's scale.
        let window = unsafe { CreateWindowExW(EX_STYLE, class.as_ptr(), title.as_ptr(), STYLE, work.left, work.top, 100, 100, std::ptr::null_mut(), std::ptr::null_mut(), instance, std::ptr::null()) };
        if window.is_null() {
            return None;
        }
        let paint = Paint::new(dpi_of(window));
        title_bar(window, paint.colours.dark);
        let (button, statics) = (wide(BUTTON_CLASS), wide(STATIC_CLASS));
        let controls = [
            (TITLE_ID, statics.as_ptr(), SS_LEFTNOWORDWRAP | SS_NOPREFIX | SS_ENDELLIPSIS, ""),
            (TEXT_ID, statics.as_ptr(), SS_LEFT | SS_NOPREFIX, ""),
            (OPEN_ID, button.as_ptr(), if can_open { 0 } else { WS_DISABLED }, OPEN_BUTTON),
            (CLOSE_ID, button.as_ptr(), 0, CLOSE_BUTTON),
        ];
        for (id, class, style, words) in controls {
            let words = wide(words);
            // SAFETY: `class` and `words` are NUL-ended and live through the
            // call; the control is the notice's child, its id in the menu's place.
            let control = unsafe { CreateWindowExW(0, class, words.as_ptr(), WS_CHILD | WS_VISIBLE | style, 0, 0, 0, 0, window, id as isize as *mut c_void, instance, std::ptr::null()) };
            if control.is_null() {
                // SAFETY: the window made above, destroyed once, with its controls.
                unsafe { DestroyWindow(window) };
                paint.free();
                return None;
            }
        }
        give_fonts(window, paint.title, paint.text);
        set_paint(Some(paint));
        arrange(window);
        Some(window)
    }

    /// The notice's window: made at its first showing and kept, hidden,
    /// until this is dropped (before the icons it shows are destroyed).
    pub struct Notice {
        window: HWND,
        can_open: bool,
        said: Option<Words>,
        icon: *mut c_void,
    }

    impl Notice {
        /// Nothing is made yet. `can_open`: the app named a program to open;
        /// else Open app is greyed, as the menu's Open is.
        pub fn new(can_open: bool) -> Notice {
            Notice { window: std::ptr::null_mut(), can_open, said: None, icon: std::ptr::null_mut() }
        }

        /// Show `says`, with `icon` (the key, `KEY_ICON`, made by the tray
        /// and alive while this is) in the title bar: the same window, its
        /// words changed in place when they change, and brought up without
        /// being activated when it was hidden.
        pub fn show(&mut self, says: Says, icon: *mut c_void) {
            if self.window.is_null() {
                match make(self.can_open) {
                    Some(window) => self.window = window,
                    None => return,
                }
            }
            let window = self.window;
            let words = says.words();
            if self.said.as_ref() != Some(&words) {
                set_text(window, TITLE_ID, &words.title);
                set_text(window, TEXT_ID, &words.sentence);
                // SAFETY: plain calls on the notice's own control.
                unsafe { ShowWindow(GetDlgItem(window, OPEN_ID), if words.opens { SW_SHOWNA } else { SW_HIDE }) };
                self.said = Some(words);
            }
            if icon != self.icon {
                for which in [ICON_SMALL, ICON_BIG] {
                    // SAFETY: a plain message to the notice; the icon outlives
                    // it (the tray destroys its icons after the notice).
                    unsafe { SendMessageW(window, WM_SETICON, which as WPARAM, icon as LPARAM) };
                }
                self.icon = icon;
            }
            // SAFETY: a plain call on the notice.
            if unsafe { IsWindowVisible(window) } == 0 {
                arrange(window);
                // SAFETY: a plain call: shown without being activated, so the
                // keyboard stays where it was.
                unsafe { ShowWindow(window, SW_SHOWNOACTIVATE) };
            }
        }

        pub fn hide(&mut self) {
            if !self.window.is_null() {
                // SAFETY: a plain call on the notice.
                unsafe { ShowWindow(self.window, SW_HIDE) };
            }
        }
    }

    impl Drop for Notice {
        fn drop(&mut self) {
            if !self.window.is_null() {
                // SAFETY: the window `make` made, destroyed once, with its controls.
                unsafe { DestroyWindow(self.window) };
                self.window = std::ptr::null_mut();
            }
            set_paint(None);
        }
    }

    /// What was pressed on the notice since the last ask, taken.
    pub fn asked() -> Option<Asked> {
        ASKED.with(|a| a.take())
    }
}
