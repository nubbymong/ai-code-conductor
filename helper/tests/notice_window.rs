//! The notice window itself (2.1.3-beta.38, RECP3 PR 2; `src/notice.rs`
//! `sys`), as the tray process shows it on Windows: the real tray, started
//! as the app starts it, over a store of the test's own with made-up held
//! agent sessions (each record names a stand-in holder, `aicc-helper wait`)
//! and an app process that is already gone, its crash mark left beside the
//! store as a crash leaves it. Read from outside the process, as a user's
//! screen reader would: exactly one window of the notice class, its client
//! area (446 by 186 at 100%), its styles (it never takes the keyboard focus),
//! its title, sentence and buttons, the same window with new words after a
//! second reading, Close hiding it until the next closure, the app's next
//! start and close showing it again, and the tray's exit removing it. Open
//! app is greyed when the app named no program to open, and otherwise starts
//! the app from a folder whose name has a space, an accent and an
//! apostrophe. The stall form reads its own title and has Close only, and a
//! stall that begins as the PC wakes gives none. From 2.1.3-beta.38 (RECP3
//! PR 3) the stall form says "Your 1 session is safe. Give it a minute before
//! ending it.", and the app's own stall gives it with no session held: its
//! page not answering by its running mark (its own pid only, never while the
//! mark says "update"), and its window hung (a window of this test's process
//! whose thread stops taking messages: from SMF38 shown at the tray's first
//! ask, by Windows' own word); each goes once the app answers. The title bar shows the key
//! alone whatever the tray's light, and does not move the window. From
//! 2.1.3-beta.39 (FRZ39) the stall form comes only once the app has been
//! silent for NOTICE_AFTER, 20 s (the icon says it sooner), and in Windows'
//! dark mode (the signed-in user's AppsUseLightTheme, which these tests set
//! and put back) the window is dark with a dark title bar and follows a
//! change of the setting while it is open: its colours are read from its own
//! device context, its title bar from the screen where the screen shows it
//! (a runner's setup page can cover the desktop). A PNG of the real window,
//! each form, a PNG of its own client area, and a note of what each colour
//! check read (`notice-colours.txt`) go beside the Windows helper build
//! (`target/helper-windows`, the Helper job's upload) when the desktop lets
//! the screen be read.
#![cfg(windows)]

use aicc_helper::notice;
use aicc_helper::store::{self, Lifetime, Record};
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, POINT, RECT};
use windows_sys::Win32::Graphics::Gdi::{
    BitBlt, ClientToScreen, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits, GetMonitorInfoW, MonitorFromWindow, RedrawWindow, ReleaseDC, SelectObject,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, MONITORINFO, MONITOR_DEFAULTTONEAREST, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE, SRCCOPY,
};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, TerminateProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE};
use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowW, GetClassNameW, GetClientRect, GetDlgItem, GetForegroundWindow, GetWindowLongPtrW, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsWindow, IsWindowVisible, PostMessageW,
    SendMessageTimeoutW, GWL_EXSTYLE, GWL_STYLE, SMTO_ABORTIFHUNG, WM_COMMAND, WM_GETICON, WM_GETTEXT, WM_GETTEXTLENGTH, WM_LBUTTONDOWN, WM_MOUSEACTIVATE,
};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE_CLI: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");

/// The notice's controls, by their ids (notice.rs `sys`).
const OPEN_ID: i32 = 1;
const CLOSE_ID: i32 = 2;
const TITLE_ID: i32 = 3;
const TEXT_ID: i32 = 4;
// winuser.h
const WS_CAPTION: isize = 0x00C0_0000;
const WS_EX_TOPMOST: isize = 0x0000_0008;
const WS_EX_NOACTIVATE: isize = 0x0800_0000;
const WS_DISABLED: isize = 0x0800_0000;
const MA_NOACTIVATE: isize = 3;
const HTCLIENT: isize = 1;
const HTCAPTION: usize = 2;
const HTBORDER: usize = 18;
const ICON_SMALL: usize = 0;
const WM_NCHITTEST: u32 = 0x0084;
const WM_POWERBROADCAST: u32 = 0x0218;
const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;
/// The tray's hidden window's class (tray.rs `sys`); its title is `tray::window_title` of the store.
const TRAY_CLASS: &str = "aicc-helper tray";

/// A tab's agent hold on Windows waits this long (manager.ts AGENT_AWAY_SECS).
const AGENT_AWAY: u64 = 1800;

/// One test at a time: each reads the foreground window and the screen.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

fn serial() -> std::sync::MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner())
}

/// Sizes in physical pixels, as the notice's own (per-monitor aware v2).
fn physical_pixels() {
    // SAFETY: a plain call that sets this thread's DPI awareness.
    unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
}

fn run(args: &[&str]) -> Output {
    Command::new(HELPER).args(args).stdin(Stdio::null()).output().expect("run aicc-helper")
}

fn text_of_output(o: &Output) -> String {
    format!("exit {:?}\nstdout: {}\nstderr: {}", o.status.code(), String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr))
}

/// A folder of the test's own holding the store, as the app keeps it:
/// the running mark sits beside the store. Removed at the end.
struct Root {
    dir: PathBuf,
    store: PathBuf,
}

impl Root {
    fn new(name: &str) -> Root {
        let dir = std::env::temp_dir().join(format!("aicc-notice-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let store = dir.join("store");
        std::fs::create_dir_all(&store).expect("make the store");
        Root { dir, store }
    }

    fn store_arg(&self) -> String {
        self.store.to_str().expect("a Unicode temp folder").to_string()
    }

    /// The mark a crash leaves: the running app's own, never removed.
    fn crash_mark(&self, pid: u32) {
        std::fs::write(self.dir.join("app-running.json"), format!(r#"{{"v":1,"pid":{pid},"at":{}}}"#, store::now_ms())).expect("write the mark");
    }
}

impl Drop for Root {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// An app stand-in: runs until its standard input ends, or it is ended.
struct App(Child);

impl App {
    fn start() -> App {
        App(Command::new(HELPER).arg("wait").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().expect("start the stand-in app"))
    }

    fn pid(&self) -> u32 {
        self.0.id()
    }

    /// The app goes, as a crash takes it.
    fn end(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }

    /// The id of an app process that has already gone.
    fn gone() -> u32 {
        let mut app = App::start();
        let pid = app.pid();
        app.end();
        pid
    }
}

impl Drop for App {
    fn drop(&mut self) {
        self.end();
    }
}

/// A held agent session: its record, as a holder writes it, naming a
/// stand-in holder started before the record. Its end leaves the record.
struct Held {
    child: Child,
    rec: Record,
    store: PathBuf,
}

impl Held {
    fn write(store: &Path, session: &str, label: &str, attached: bool) -> Held {
        Held::write_away(store, session, label, attached, AGENT_AWAY)
    }

    /// A held session on a clock of `away` seconds.
    fn write_away(store: &Path, session: &str, label: &str, attached: bool, away: u64) -> Held {
        assert!(store::is_agent(session), "{session}");
        let child = Command::new(HELPER).arg("wait").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().expect("start the stand-in holder");
        let random = "0".repeat(aicc_helper::transport::ENDPOINT_RANDOM_HEX);
        let rec = Record {
            session: session.to_string(),
            label: label.to_string(),
            pid: child.id(),
            endpoint: aicc_helper::transport::endpoint_name(session, &random),
            nonce: "0123456789abcdef0123456789abcdef".to_string(),
            helper: aicc_helper::VERSION.to_string(),
            started: store::now_ms(),
            lifetime: Lifetime::Away(away),
            attached,
            child: "running".to_string(),
            code: None,
        };
        let held = Held { child, rec, store: store.to_path_buf() };
        store::write(store, &held.rec).expect("write the held session's record");
        held
    }

    /// The holder takes the app's connection, or lets it go.
    fn attached(&mut self, attached: bool) {
        self.rec.attached = attached;
        store::write(&self.store, &self.rec).expect("write the held session's record again");
    }

    fn end(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        self.end();
    }
}

/// The tray a start reported: ended at the end of the test if it still runs.
struct Tray(u32);

impl Drop for Tray {
    fn drop(&mut self) {
        if aicc_helper::pids::alive(self.0) {
            let _ = Command::new("taskkill").args(["/F", "/PID", &self.0.to_string()]).output();
        }
    }
}

fn start_tray(args: &[&str]) -> Tray {
    let o = run(args);
    let out = String::from_utf8_lossy(&o.stdout);
    let pid = out.trim().strip_prefix("AICC-TRAY started ").map(|p| p.strip_suffix(" inside-job").unwrap_or(p)).and_then(|p| p.parse::<u32>().ok());
    assert!(o.status.success(), "{}", text_of_output(&o));
    Tray(pid.unwrap_or_else(|| panic!("no started line: {}", text_of_output(&o))))
}

fn wide_to_string(units: &[u16]) -> String {
    let n = units.iter().position(|u| *u == 0).unwrap_or(units.len());
    String::from_utf16_lossy(&units[..n])
}

fn class_of(window: HWND) -> String {
    let mut buf = [0u16; 128];
    // SAFETY: `buf` is a local of the length given.
    let n = unsafe { GetClassNameW(window, buf.as_mut_ptr(), buf.len() as i32) };
    wide_to_string(&buf[..n.max(0) as usize])
}

fn pid_of(window: HWND) -> u32 {
    let mut pid = 0u32;
    // SAFETY: `pid` is a local the call writes.
    unsafe { GetWindowThreadProcessId(window, &mut pid) };
    pid
}

struct Search {
    pid: u32,
    found: Vec<HWND>,
}

/// # Safety
///
/// EnumWindows calls it with `data` the `Search` it was given.
unsafe extern "system" fn each_window(window: HWND, data: LPARAM) -> BOOL {
    // SAFETY: `data` is the `Search` `notices` passed, alive through the enumeration.
    let search = unsafe { &mut *(data as *mut Search) };
    if pid_of(window) == search.pid && class_of(window) == notice::CLASS {
        search.found.push(window);
    }
    1
}

/// Every window of the notice class the process `pid` has, shown or not.
fn notices(pid: u32) -> Vec<HWND> {
    let mut search = Search { pid, found: Vec::new() };
    // SAFETY: `search` lives through the call, which hands it to `each_window`.
    unsafe { EnumWindows(Some(each_window), &mut search as *mut Search as LPARAM) };
    search.found
}

fn visible(window: HWND) -> bool {
    // SAFETY: a plain call; any handle.
    unsafe { IsWindowVisible(window) != 0 }
}

fn alive(window: HWND) -> bool {
    // SAFETY: a plain call; any handle.
    unsafe { IsWindow(window) != 0 }
}

fn until(wait: Duration, mut done: impl FnMut() -> bool) -> bool {
    let end = Instant::now() + wait;
    while Instant::now() < end {
        if done() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    done()
}

/// The notice the tray `pid` shows, once it is up.
fn shown_notice(pid: u32, wait: Duration) -> HWND {
    let mut window: HWND = std::ptr::null_mut();
    let up = until(wait, || {
        let found = notices(pid);
        window = found.first().copied().unwrap_or(std::ptr::null_mut());
        found.len() == 1 && visible(window)
    });
    assert!(up, "no notice came up within {wait:?} (windows of its class: {})", notices(pid).len());
    window
}

/// A window's text, asked of its own process (WM_GETTEXT is carried across).
fn text_of(window: HWND) -> String {
    let mut length: usize = 0;
    // SAFETY: a message the system carries across processes; `length` is a local.
    unsafe { SendMessageTimeoutW(window, WM_GETTEXTLENGTH, 0, 0, SMTO_ABORTIFHUNG, 5000, &mut length) };
    let mut buf = vec![0u16; length + 1];
    let mut copied: usize = 0;
    // SAFETY: `buf` holds `buf.len()` units and lives through the call.
    unsafe { SendMessageTimeoutW(window, WM_GETTEXT, buf.len(), buf.as_mut_ptr() as LPARAM, SMTO_ABORTIFHUNG, 5000, &mut copied) };
    wide_to_string(&buf)
}

fn title_bar_text(window: HWND) -> String {
    let mut buf = [0u16; 256];
    // SAFETY: `buf` is a local of the length given.
    let n = unsafe { GetWindowTextW(window, buf.as_mut_ptr(), buf.len() as i32) };
    wide_to_string(&buf[..n.max(0) as usize])
}

fn item(window: HWND, id: i32) -> HWND {
    // SAFETY: a plain call; any handle.
    let child = unsafe { GetDlgItem(window, id) };
    assert!(!child.is_null(), "the notice has no control {id}");
    child
}

fn rect_of(window: HWND) -> RECT {
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    // SAFETY: `r` is a local the call writes.
    unsafe { GetWindowRect(window, &mut r) };
    r
}

fn client_of(window: HWND) -> (i32, i32) {
    let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    // SAFETY: `r` is a local the call writes.
    unsafe { GetClientRect(window, &mut r) };
    (r.right - r.left, r.bottom - r.top)
}

fn dpi_of(window: HWND) -> u32 {
    // SAFETY: a plain call; any handle.
    unsafe { GetDpiForWindow(window) }
}

fn work_area_of(window: HWND) -> notice::Rect {
    // SAFETY: a plain call; any handle.
    let monitor = unsafe { MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST) };
    // SAFETY: MONITORINFO is plain data; all zero bytes is its empty value.
    let mut info: MONITORINFO = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
    // SAFETY: `info` is a local the call writes, its size field set.
    unsafe { GetMonitorInfoW(monitor, &mut info) };
    let w = info.rcWork;
    notice::Rect { left: w.left, top: w.top, right: w.right, bottom: w.bottom }
}

fn long_of(window: HWND, which: i32) -> isize {
    // SAFETY: a plain call; any handle.
    unsafe { GetWindowLongPtrW(window, which) }
}

/// A button's press, as the button sends it to its window.
fn press(window: HWND, id: i32) {
    let button = item(window, id);
    // SAFETY: a post to a live window; BN_CLICKED is 0, so wParam is the id.
    unsafe { PostMessageW(window, WM_COMMAND, id as usize, button as LPARAM) };
}

/// What the window answers a mouse press that would activate it.
fn mouse_activate(window: HWND) -> isize {
    let mut answer: usize = 0;
    let lparam = (WM_LBUTTONDOWN as isize) << 16 | HTCLIENT;
    // SAFETY: a message with no pointer in it; `answer` is a local.
    unsafe { SendMessageTimeoutW(window, WM_MOUSEACTIVATE, window as usize, lparam, SMTO_ABORTIFHUNG, 5000, &mut answer) };
    answer as isize
}

fn icon_of(window: HWND) -> usize {
    let mut icon: usize = 0;
    // SAFETY: a message with no pointer in it; `icon` is a local.
    unsafe { SendMessageTimeoutW(window, WM_GETICON, ICON_SMALL, 96, SMTO_ABORTIFHUNG, 5000, &mut icon) };
    icon
}

/// The tray's hidden window, which Windows' broadcasts reach.
fn tray_window(store: &Path) -> HWND {
    let class: Vec<u16> = TRAY_CLASS.encode_utf16().chain(std::iter::once(0)).collect();
    let title: Vec<u16> = aicc_helper::tray::window_title(store).encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: `class` and `title` are NUL-ended and live through the call.
    let window = unsafe { FindWindowW(class.as_ptr(), title.as_ptr()) };
    assert!(!window.is_null(), "no tray window for {}", store.display());
    window
}

/// Windows tells a window the PC woke from sleep, as it tells every top-level one.
fn tell_woke(window: HWND) {
    let mut answer: usize = 0;
    // SAFETY: a message with no pointer in it; `answer` is a local.
    unsafe { SendMessageTimeoutW(window, WM_POWERBROADCAST, PBT_APMRESUMEAUTOMATIC, 0, SMTO_ABORTIFHUNG, 5000, &mut answer) };
}

/// What the window answers for a point in its title bar, a little above its client area.
fn title_bar_hit(window: HWND) -> usize {
    let mut origin = POINT { x: 0, y: 0 };
    // SAFETY: `origin` is a local the call writes.
    unsafe { ClientToScreen(window, &mut origin) };
    let (width, _) = client_of(window);
    let (x, y) = (origin.x + width / 2, origin.y - notice::scaled(8, dpi_of(window)));
    let lparam = (((y as u16 as u32) << 16) | (x as u16 as u32)) as i32 as LPARAM;
    let mut answer: usize = 0;
    // SAFETY: a message with no pointer in it; `answer` is a local.
    unsafe { SendMessageTimeoutW(window, WM_NCHITTEST, 0, lparam, SMTO_ABORTIFHUNG, 5000, &mut answer) };
    answer
}

fn foreground() -> HWND {
    // SAFETY: a plain call.
    unsafe { GetForegroundWindow() }
}

/// The text a session's count and minutes give, read back as numbers.
fn minutes_in(sentence: &str, prefix: &str, suffix: &str) -> u64 {
    let middle = sentence.strip_prefix(prefix).and_then(|s| s.strip_suffix(suffix)).unwrap_or_else(|| panic!("{sentence:?} is not {prefix:?}..{suffix:?}"));
    middle.parse::<u64>().unwrap_or_else(|_| panic!("{sentence:?}: {middle:?} is not a number of minutes"))
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for b in bytes {
        crc ^= u32::from(*b);
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
        }
    }
    !crc
}

fn adler32(bytes: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for x in bytes {
        a = (a + u32::from(*x)) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

fn png_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let mut body = kind.to_vec();
    body.extend_from_slice(data);
    out.extend_from_slice(&body);
    out.extend_from_slice(&crc32(&body).to_be_bytes());
}

/// A PNG of RGBA rows, its data in stored deflate blocks: std only.
fn png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let row = width as usize * 4;
    let mut raw = Vec::with_capacity((row + 1) * height as usize);
    for y in 0..height as usize {
        raw.push(0);
        raw.extend_from_slice(&rgba[y * row..(y + 1) * row]);
    }
    let mut z = vec![0x78, 0x01];
    let blocks: Vec<&[u8]> = raw.chunks(65_535).collect();
    for (i, block) in blocks.iter().enumerate() {
        z.push(u8::from(i + 1 == blocks.len()));
        let n = block.len() as u16;
        z.extend_from_slice(&n.to_le_bytes());
        z.extend_from_slice(&(!n).to_le_bytes());
        z.extend_from_slice(block);
    }
    z.extend_from_slice(&adler32(&raw).to_be_bytes());
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    png_chunk(&mut out, b"IHDR", &ihdr);
    png_chunk(&mut out, b"IDAT", &z);
    png_chunk(&mut out, b"IEND", &[]);
    out
}

/// The window as it is on the screen, as RGBA rows from the top; None
/// when the desktop does not let the screen be read.
fn screen_of(window: HWND) -> Option<(u32, u32, Vec<u8>)> {
    let r = rect_of(window);
    grab(std::ptr::null_mut(), r.left, r.top, r.right - r.left, r.bottom - r.top)
}

/// The window's own client area, as it drew it, as RGBA rows from the top:
/// read from the window's device context, not from the screen, so it does not
/// depend on what the desktop lets a screen capture see (the windows-11-arm
/// runner's screen shows its wallpaper where the notice is). None when it
/// cannot be read.
fn client_pixels(window: HWND) -> Option<(u32, u32, Vec<u8>)> {
    let (w, h) = client_of(window);
    grab(window, 0, 0, w, h)
}

/// `w` by `h` pixels of the device context of `owner` (the whole screen when
/// null) from (`x`, `y`), as RGBA rows from the top.
fn grab(owner: HWND, x: i32, y: i32, w: i32, h: i32) -> Option<(u32, u32, Vec<u8>)> {
    if w <= 0 || h <= 0 {
        return None;
    }
    // SAFETY: `owner`'s device context (the screen's when null), released below.
    let screen = unsafe { GetDC(owner) };
    if screen.is_null() {
        return None;
    }
    // SAFETY: `screen` is live; the context made is deleted below.
    let memory = unsafe { CreateCompatibleDC(screen) };
    // SAFETY: `screen` is live; the bitmap made is deleted below.
    let bitmap = unsafe { CreateCompatibleBitmap(screen, w, h) };
    let mut pixels = vec![0u8; w as usize * h as usize * 4];
    let mut ok = !memory.is_null() && !bitmap.is_null();
    if ok {
        // SAFETY: both are live; the old object is put back below.
        let before = unsafe { SelectObject(memory, bitmap) };
        // Layered windows over the screen are wanted; a window's own area has none over it.
        let how = if owner.is_null() { SRCCOPY | CAPTUREBLT } else { SRCCOPY };
        // SAFETY: both contexts are live and the bitmap is w by h.
        ok = unsafe { BitBlt(memory, 0, 0, w, h, screen, x, y, how) } != 0;
        // SAFETY: the object `SelectObject` gave back, put back once.
        unsafe { SelectObject(memory, before) };
    }
    if ok {
        // SAFETY: BITMAPINFO is plain data; all zero bytes is its empty value.
        let mut info: BITMAPINFO = unsafe { std::mem::zeroed() };
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            biHeight: -h,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            biSizeImage: 0,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        };
        // SAFETY: `pixels` holds w by h pixels of 4 bytes; the bitmap is in no context now.
        ok = unsafe { GetDIBits(memory, bitmap, 0, h as u32, pixels.as_mut_ptr() as *mut c_void, &mut info, DIB_RGB_COLORS) } == h;
    }
    // SAFETY: each made above, freed once.
    unsafe {
        if !bitmap.is_null() {
            DeleteObject(bitmap);
        }
        if !memory.is_null() {
            DeleteDC(memory);
        }
        ReleaseDC(owner, screen);
    }
    if !ok {
        return None;
    }
    for px in pixels.chunks_mut(4) {
        px.swap(0, 2);
        px[3] = 255;
    }
    Some((w as u32, h as u32, pixels))
}

/// A PNG of the window beside the Windows helper build, when the desktop allows.
fn keep_picture(window: HWND, name: &str) {
    // The tray paints the window at its next turn of its message loop: a
    // picture taken the moment the window is up can catch the title bar
    // over a client area not painted yet (what lay beneath shows through).
    std::thread::sleep(Duration::from_millis(1000));
    let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join("helper-windows");
    match screen_of(window) {
        Some((w, h, rgba)) if std::fs::create_dir_all(&folder).is_ok() => {
            let path = folder.join(name);
            match std::fs::write(&path, png(w, h, &rgba)) {
                Ok(()) => eprintln!("the notice as it was on the screen: {} ({w} by {h})", path.display()),
                Err(e) => eprintln!("the notice's picture could not be written: {e}"),
            }
        }
        _ => eprintln!("the desktop did not let the screen be read: no picture of the notice"),
    }
    // The window's own client area too: where the screen shows something else
    // (a runner's setup page over the desktop), this is the notice itself.
    if let Some((w, h, rgba)) = client_pixels(window) {
        if std::fs::create_dir_all(&folder).is_ok() {
            let path = folder.join(name.replace(".png", "-own.png"));
            if std::fs::write(&path, png(w, h, &rgba)).is_ok() {
                eprintln!("the notice's own client area: {} ({w} by {h})", path.display());
            }
        }
    }
}

/// One line of what a colour check read, beside the pictures (the Helper
/// job's upload), so a run says what it saw and not only that it passed.
fn keep_note(line: &str) {
    use std::io::Write;
    let folder = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join("helper-windows");
    if std::fs::create_dir_all(&folder).is_err() {
        return;
    }
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(folder.join("notice-colours.txt")) {
        let _ = writeln!(file, "{line}");
    }
}

/// The app process the tray `tray` started from `exe`, found by its parent and its file.
fn started_from(tray: u32, exe: &Path) -> Option<u32> {
    let name = exe.file_name()?.to_str()?.to_lowercase();
    let want = std::fs::canonicalize(exe).ok()?;
    // SAFETY: a plain call; the snapshot is closed below.
    let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snap.is_null() || snap as isize == -1 {
        return None;
    }
    // SAFETY: PROCESSENTRY32W is plain data; all zero bytes is its empty value.
    let mut entry: PROCESSENTRY32W = unsafe { std::mem::zeroed() };
    entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
    let mut found = None;
    // SAFETY: `snap` is live and `entry` a local with its size set.
    let mut more = unsafe { Process32FirstW(snap, &mut entry) } != 0;
    while more {
        if entry.th32ParentProcessID == tray && wide_to_string(&entry.szExeFile).to_lowercase() == name {
            // SAFETY: a plain call; the handle is closed below.
            let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, entry.th32ProcessID) };
            if !process.is_null() {
                let mut buf = [0u16; 1024];
                let mut n = buf.len() as u32;
                // SAFETY: `buf` holds `n` units; the call writes at most that.
                let ok = unsafe { QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut n) } != 0;
                // SAFETY: the handle opened above, closed once.
                unsafe { CloseHandle(process) };
                let image = PathBuf::from(String::from_utf16_lossy(&buf[..n as usize]));
                if ok && std::fs::canonicalize(&image).ok().as_deref() == Some(want.as_path()) {
                    found = Some(entry.th32ProcessID);
                    break;
                }
            }
        }
        // SAFETY: as above.
        more = unsafe { Process32NextW(snap, &mut entry) } != 0;
    }
    // SAFETY: the snapshot opened above, closed once.
    unsafe { CloseHandle(snap) };
    found
}

fn end_process(pid: u32) {
    // SAFETY: a plain call; the handle is closed below.
    let process = unsafe { OpenProcess(PROCESS_TERMINATE, 0, pid) };
    if !process.is_null() {
        // SAFETY: the handle opened above, ended and closed once.
        unsafe {
            TerminateProcess(process, 1);
            CloseHandle(process);
        }
    }
}

const SESSION_A: &str = "ag0123456789abcdef0123456789abcd";
const SESSION_B: &str = "agfedcba9876543210fedcba98765432";
const SESSION_C: &str = "ag00112233445566778899aabbccddee";

#[test]
fn one_notice_window_when_the_app_closes_updated_in_place_hidden_by_close_and_gone_with_the_tray() {
    let _one = serial();
    physical_pixels();
    let root = Root::new("closed");
    let dead = App::gone();
    root.crash_mark(dead);
    let mut first = Held::write(&root.store, SESSION_A, "Terminal 1", false);
    let before = foreground();
    let store_arg = root.store_arg();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &dead.to_string()]);
    let window = shown_notice(tray.0, Duration::from_secs(15));
    // Exactly one window of the notice class.
    assert_eq!(notices(tray.0).len(), 1);
    // The client area: 446 by 186 at 100%, scaled at any other scale.
    let dpi = dpi_of(window);
    eprintln!("the notice's monitor is at {dpi} dpi");
    assert_eq!(client_of(window), (notice::scaled(446, dpi), notice::scaled(186, dpi)), "at {dpi} dpi");
    if dpi == 96 {
        assert_eq!(client_of(window), (446, 186));
    }
    // It never takes the keyboard focus: no-activate, a press does not
    // activate it, and the foreground window is the one before it came up.
    let ex = long_of(window, GWL_EXSTYLE);
    assert_ne!(ex & WS_EX_NOACTIVATE, 0, "the notice can be activated: ex style {ex:#x}");
    assert_ne!(ex & WS_EX_TOPMOST, 0, "the notice is not above other windows: ex style {ex:#x}");
    assert_eq!(mouse_activate(window), MA_NOACTIVATE, "a press would activate the notice");
    assert_ne!(foreground(), window, "the notice took the foreground");
    assert_eq!(foreground(), before, "the foreground window changed when the notice came up");
    // Windows' own title bar with the product's name and its key icon.
    assert_ne!(long_of(window, GWL_STYLE) & WS_CAPTION, 0, "no native title bar");
    assert_eq!(title_bar_text(window), "AI Code Conductor");
    assert_ne!(icon_of(window), 0, "no icon in the title bar");
    // The words and the buttons, as approved.
    assert_eq!(text_of(item(window, TITLE_ID)), "AI Code Conductor closed");
    let said = text_of(item(window, TEXT_ID));
    let left = minutes_in(&said, "1 session is still running. It waits ", " minutes for the app, then ends.");
    assert!((27..=29).contains(&left), "{said}");
    let (open, close) = (item(window, OPEN_ID), item(window, CLOSE_ID));
    assert_eq!((text_of(open), text_of(close)), ("Open app".to_string(), "Close".to_string()));
    assert!(visible(open) && visible(close));
    for button in [open, close] {
        let r = rect_of(button);
        assert_eq!((r.right - r.left, r.bottom - r.top), (notice::scaled(122, dpi), notice::scaled(34, dpi)), "a button at {dpi} dpi");
    }
    // With no app to open (no --open), Open app is greyed, as the menu's Open is.
    assert_ne!(long_of(open, GWL_STYLE) & WS_DISABLED, 0, "Open app is live with nothing to open");
    assert_eq!(long_of(close, GWL_STYLE) & WS_DISABLED, 0, "Close is greyed");
    // At the lower right of the work area.
    let r = rect_of(window);
    assert_eq!((r.left, r.top), notice::place(work_area_of(window), (r.right - r.left, r.bottom - r.top), dpi));
    // A second reading: the same window, new words.
    let mut second = Held::write(&root.store, SESSION_B, "Terminal 2", false);
    assert!(until(Duration::from_secs(10), || text_of(item(window, TEXT_ID)).starts_with("2 sessions are still running. They wait ")), "{}", text_of(item(window, TEXT_ID)));
    let said = text_of(item(window, TEXT_ID));
    minutes_in(&said, "2 sessions are still running. They wait ", " minutes for the app, then end.");
    assert_eq!(notices(tray.0), vec![window], "not the same, single window");
    assert!(visible(window));
    // Close hides it, for the rest of this closure: past a look of the
    // tray's own (every 5 s while the app is gone) and a store change.
    press(window, CLOSE_ID);
    assert!(until(Duration::from_secs(5), || !visible(window)), "Close did not hide the notice");
    let third = Held::write(&root.store, SESSION_C, "Terminal 3", false);
    std::thread::sleep(Duration::from_secs(7));
    assert!(alive(window) && !visible(window), "the notice came back in the same closure");
    assert_eq!(notices(tray.0).len(), 1);
    // The app's next start takes the tray (the starter hands it over), and
    // that app then goes as a crash takes it: the next closure, the notice again.
    let mut next = App::start();
    let handed = run(&["tray", "--store", &store_arg, "--app-pid", &next.pid().to_string()]);
    assert_eq!(String::from_utf8_lossy(&handed.stdout).trim(), "AICC-TRAY handed", "{}", text_of_output(&handed));
    std::thread::sleep(Duration::from_secs(1));
    assert!(!visible(window), "the notice is up while the app runs");
    root.crash_mark(next.pid());
    next.end();
    assert!(until(Duration::from_secs(10), || visible(window)), "no notice for the next closure");
    assert_eq!(notices(tray.0), vec![window]);
    assert!(text_of(item(window, TEXT_ID)).starts_with("3 sessions are still running."), "{}", text_of(item(window, TEXT_ID)));
    // The tray's exit removes it: no session held, the tray ends.
    first.end();
    second.end();
    drop(third);
    assert!(until(Duration::from_secs(15), || !alive(window)), "the notice outlived the sessions");
    assert!(until(Duration::from_secs(10), || !aicc_helper::pids::alive(tray.0)), "the tray did not end");
}

#[test]
fn open_app_starts_the_app_from_a_folder_with_a_space_an_accent_and_an_apostrophe() {
    let _one = serial();
    physical_pixels();
    let root = Root::new("open");
    let folder = root.dir.join("O'Neill Caf\u{e9} Apps");
    std::fs::create_dir_all(&folder).expect("make the app's folder");
    let exe = folder.join("AI Code Conductor.exe");
    std::fs::copy(FAKE_CLI, &exe).expect("put a stand-in app there");
    let dead = App::gone();
    root.crash_mark(dead);
    let mut held = Held::write(&root.store, SESSION_A, "Terminal 1", false);
    let store_arg = root.store_arg();
    let exe_arg = exe.to_str().expect("a Unicode temp folder").to_string();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &dead.to_string(), "--open", &exe_arg]);
    let window = shown_notice(tray.0, Duration::from_secs(15));
    // With the app's program named, Open app is live: the picture is the
    // approved notice, the primary button blue.
    assert_eq!(long_of(item(window, OPEN_ID), GWL_STYLE) & WS_DISABLED, 0, "Open app is greyed with an app to open");
    keep_picture(window, "notice-closed.png");
    press(window, OPEN_ID);
    let mut started = None;
    assert!(until(Duration::from_secs(10), || {
        started = started_from(tray.0, &exe);
        started.is_some()
    }), "Open app started nothing from {}", exe.display());
    end_process(started.expect("the app it started"));
    held.end();
    assert!(until(Duration::from_secs(15), || !aicc_helper::pids::alive(tray.0)), "the tray did not end");
}

#[test]
fn the_stall_form_says_not_responding_with_close_only_and_goes_when_the_app_answers() {
    let _one = serial();
    physical_pixels();
    let root = Root::new("stall");
    let app = App::start();
    let mut held = Held::write(&root.store, SESSION_A, "Terminal 1", true);
    let store_arg = root.store_arg();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &app.pid().to_string()]);
    // The tray reads the store at its start and sees the session attached;
    // then the holder lets the app's connection go, as one does once the
    // app has sent nothing for its idle time.
    std::thread::sleep(Duration::from_secs(2));
    assert!(notices(tray.0).iter().all(|w| !visible(*w)), "a notice while the app answers");
    held.attached(false);
    // The icon turns amber after SETTLE (15 s) of this silence; the window
    // waits for NOTICE_AFTER (20 s) of it, so there is none at 16 s.
    std::thread::sleep(aicc_helper::tray::SETTLE + Duration::from_secs(1));
    assert!(notices(tray.0).iter().all(|w| !visible(*w)), "a notice before the app had been silent for NOTICE_AFTER");
    let window = shown_notice(tray.0, Duration::from_secs(30));
    assert_eq!(text_of(item(window, TITLE_ID)), "AI Code Conductor is not responding");
    assert_eq!(text_of(item(window, TEXT_ID)), "Your 1 session is safe. Give it a minute before ending it.");
    assert!(!visible(item(window, OPEN_ID)), "the stall form has Close only");
    assert!(visible(item(window, CLOSE_ID)));
    assert_eq!(text_of(item(window, CLOSE_ID)), "Close");
    assert_eq!(mouse_activate(window), MA_NOACTIVATE);
    keep_picture(window, "notice-stall.png");
    // 2.1.3-beta.39 (FRZ39): the owner's 17 Dec freeze showed this notice white
    // and yellow beside a dark app. Windows' apps go dark while it is open: the
    // notice follows, the app's dark set and a dark title bar, then goes light
    // and back as the setting does (WM_SETTINGCHANGE). (Dark from its first
    // showing is the closed form's test below.)
    let theme = AppsTheme::set(0);
    settings_changed(window);
    check_drawn(window, notice::DARK, true);
    keep_picture(window, "notice-stall-dark.png");
    AppsTheme::write(Some(1));
    settings_changed(window);
    check_drawn(window, notice::LIGHT, false);
    AppsTheme::write(Some(0));
    settings_changed(window);
    check_drawn(window, notice::DARK, true);
    drop(theme);
    // The app answers again: the notice goes by itself.
    held.attached(true);
    assert!(until(Duration::from_secs(10), || !visible(window)), "the notice stayed once the app answered");
    drop(app);
    drop(held);
    drop(tray);
}

#[test]
fn a_stall_that_begins_as_the_pc_wakes_gives_no_notice() {
    let _one = serial();
    physical_pixels();
    let root = Root::new("woke");
    let app = App::start();
    let mut held = Held::write(&root.store, SESSION_A, "Terminal 1", true);
    let store_arg = root.store_arg();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &app.pid().to_string()]);
    // The tray reads the store at its start and sees the session attached:
    // the app answers, so no look is due and a sleep makes none late.
    std::thread::sleep(Duration::from_secs(2));
    // The PC wakes; the holder lets the app's connection go, as one does
    // after a sleep longer than its idle time, and the app is slow to come
    // back: past SETTLE, NOTICE_AFTER and the tray's looks (the stall form's
    // own test sees its notice 20 s into the silence), and within WOKE_QUIET,
    // no notice.
    tell_woke(tray_window(&root.store));
    held.attached(false);
    std::thread::sleep(Duration::from_secs(35));
    assert!(aicc_helper::tray::WOKE_QUIET > Duration::from_secs(35 + 5));
    assert!(notices(tray.0).iter().all(|w| !visible(*w)), "a notice for a stall that began as the PC woke");
    held.attached(true);
    drop(app);
    drop(held);
    drop(tray);
}

#[test]
fn the_title_bar_shows_the_key_whatever_the_light_and_does_not_move_the_window() {
    let _one = serial();
    physical_pixels();
    let root = Root::new("key");
    let dead = App::gone();
    root.crash_mark(dead);
    // A tab's session on its 30 minutes: amber.
    let mut long = Held::write(&root.store, SESSION_A, "Terminal 1", false);
    let store_arg = root.store_arg();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &dead.to_string()]);
    let window = shown_notice(tray.0, Duration::from_secs(15));
    let key = icon_of(window);
    assert_ne!(key, 0, "no icon in the title bar");
    // A session of five minutes and a second: counted, and the first held
    // session now ends within five minutes, so the light turns red.
    let mut short = Held::write_away(&root.store, SESSION_B, "Terminal 2", false, 301);
    assert!(until(Duration::from_secs(10), || text_of(item(window, TEXT_ID)).starts_with("2 sessions are still running. They wait ")), "{}", text_of(item(window, TEXT_ID)));
    let left = minutes_in(&text_of(item(window, TEXT_ID)), "2 sessions are still running. They wait ", " minutes for the app, then end.");
    assert!(left <= 4, "the first session ends within five minutes: {left}");
    // The title bar's icon is the key, the same as before the light changed.
    assert_eq!(icon_of(window), key, "the title bar's icon followed the tray's light");
    // Its title bar answers as a border: a drag there does not move it.
    assert_eq!(title_bar_hit(window), HTBORDER, "the title bar is a caption a drag moves (HTCAPTION is {HTCAPTION})");
    long.end();
    short.end();
    assert!(until(Duration::from_secs(15), || !aicc_helper::pids::alive(tray.0)), "the tray did not end");
}

/// Windows' "apps use light theme" value of the signed-in user, set for a
/// test and put back afterwards, even when the test fails (2.1.3-beta.39,
/// FRZ39). The tray reads it when the notice is made and at each setting
/// change, as Windows' own settings page makes it.
struct AppsTheme {
    before: Option<u32>,
}

const PERSONALIZE: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
const WM_SETTINGCHANGE: u32 = 0x001A;

impl AppsTheme {
    fn read() -> Option<u32> {
        let o = Command::new("reg").args(["query", PERSONALIZE, "/v", "AppsUseLightTheme"]).stdin(Stdio::null()).output().ok()?;
        if !o.status.success() {
            return None;
        }
        let text = String::from_utf8_lossy(&o.stdout).to_string();
        let value = text.split_whitespace().skip_while(|w| *w != "REG_DWORD").nth(1)?;
        u32::from_str_radix(value.trim_start_matches("0x"), 16).ok()
    }

    fn write(value: Option<u32>) {
        let mut reg = Command::new("reg");
        match value {
            Some(v) => {
                let data = v.to_string();
                reg.args(["add", PERSONALIZE, "/v", "AppsUseLightTheme", "/t", "REG_DWORD", "/d", data.as_str(), "/f"]);
            }
            None => {
                reg.args(["delete", PERSONALIZE, "/v", "AppsUseLightTheme", "/f"]);
            }
        }
        let _ = reg.stdin(Stdio::null()).output();
    }

    /// Apps are light (1) or dark (0) from now on; the user's own value comes back at the drop.
    fn set(value: u32) -> AppsTheme {
        let before = AppsTheme::read();
        AppsTheme::write(Some(value));
        AppsTheme { before }
    }
}

impl Drop for AppsTheme {
    fn drop(&mut self) {
        AppsTheme::write(self.before);
    }
}

/// Windows tells every top-level window its settings changed, as its settings page does after a change of colours.
fn settings_changed(window: HWND) {
    let mut answer: usize = 0;
    // SAFETY: a message with no pointer in it; `answer` is a local.
    unsafe { SendMessageTimeoutW(window, WM_SETTINGCHANGE, 0, 0, SMTO_ABORTIFHUNG, 5000, &mut answer) };
}

/// The screen's colour at each of `points`, given from the notice's client
/// area's top left (a negative `y` is its title bar); None when the screen
/// cannot be read.
fn pixels_at(window: HWND, points: &[(i32, i32)]) -> Option<Vec<[u8; 3]>> {
    let (w, h, rgba) = screen_of(window)?;
    let r = rect_of(window);
    let mut origin = POINT { x: 0, y: 0 };
    // SAFETY: `origin` is a local the call writes.
    if unsafe { ClientToScreen(window, &mut origin) } == 0 {
        return None;
    }
    let mut seen = Vec::new();
    for &(x, y) in points {
        let (px, py) = (origin.x - r.left + x, origin.y - r.top + y);
        if px < 0 || py < 0 || px >= w as i32 || py >= h as i32 {
            return None;
        }
        let at = (py as usize * w as usize + px as usize) * 4;
        seen.push([rgba[at], rgba[at + 1], rgba[at + 2]]);
    }
    Some(seen)
}

/// The window's own colour at each of `points` (client area, from its top
/// left; none above it), as it drew them; None when they cannot be read.
fn client_pixels_at(window: HWND, points: &[(i32, i32)]) -> Option<Vec<[u8; 3]>> {
    let (w, h, rgba) = client_pixels(window)?;
    let mut seen = Vec::new();
    for &(x, y) in points {
        if x < 0 || y < 0 || x >= w as i32 || y >= h as i32 {
            return None;
        }
        let at = (y as usize * w as usize + x as usize) * 4;
        seen.push([rgba[at], rgba[at + 1], rgba[at + 2]]);
    }
    Some(seen)
}

/// What a failed colour check was looking at, for its message: the value
/// Windows holds, the window's size and place, whether it shows, and the
/// screen's colour on a grid over the window (client area's top left; a
/// negative `y` is the title bar).
fn describe(window: HWND) -> String {
    let r = rect_of(window);
    let mut out = format!("AppsUseLightTheme {:?}; the window {}x{} at {},{}, shown {}; its own client area:", AppsTheme::read(), r.right - r.left, r.bottom - r.top, r.left, r.top, visible(window));
    for y in [4, 60, 100, 150, 180] {
        let row: Vec<String> = [4, 120, 300, 440]
            .into_iter()
            .map(|x| match client_pixels_at(window, &[(x, y)]) {
                Some(p) => format!("{:02x}{:02x}{:02x}", p[0][0], p[0][1], p[0][2]),
                None => "------".to_string(),
            })
            .collect();
        out.push_str(&format!(" y{y}: {}", row.join(" ")));
    }
    out.push_str("; the screen:");
    for y in [-6, 4, 40, 80, 120, 150, 180] {
        let row: Vec<String> = [4, 60, 120, 200, 300, 400]
            .into_iter()
            .map(|x| match pixels_at(window, &[(x, y)]) {
                Some(p) => format!("{:02x}{:02x}{:02x}", p[0][0], p[0][1], p[0][2]),
                None => "------".to_string(),
            })
            .collect();
        out.push_str(&format!(" y{y}: {}", row.join(" ")));
    }
    out
}

/// Mark all of the notice to be painted again. It is painted at the tray's next
/// turn of its message loop (nothing is waited for here: the colour check polls),
/// so a part of it that was not painted when it was first read, or was painted
/// while something covered it, is painted now. Only `check_drawn` calls it, and
/// only after a read of ten seconds did not find the colours and the screen shows
/// the surface of neither colour set at the notice's corner: a repaint from outside
/// on every read, or on a screen that shows the notice in its OLD colours, would make
/// the check pass on a notice that never asks to be redrawn on a change of colours.
fn paint_again(window: HWND) {
    // SAFETY: a plain call on a window of the tray (it may be gone, which fails
    // quietly); no rectangle and no region: the whole window and its children.
    unsafe { RedrawWindow(window, std::ptr::null(), std::ptr::null_mut(), RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN) };
}

/// Whether a pixel is `want` (`0xRRGGBB`), give or take the screen's rounding.
fn is_colour(got: [u8; 3], want: u32) -> bool {
    let want = [(want >> 16) as u8, (want >> 8) as u8, want as u8];
    got.iter().zip(want).all(|(g, w)| g.abs_diff(w) <= 3)
}

/// The notice is drawn in `set`: its surface above the title and its band
/// under the buttons, read from the window's own device context (not from the
/// screen: the windows-11-arm runner's screen shows its wallpaper where the
/// notice is), and its title bar dark when `dark_bar`, light when not, read
/// from the screen where the screen shows the notice (a title bar is not in
/// the window's own area). Waited for, as the window draws itself at its next
/// turn, and read without forcing a paint: the notice has to redraw itself on a
/// change of colours. Only where the colours are not found after ten seconds AND
/// the screen shows the surface of neither colour set at the notice's corner (a
/// desktop covers it, as on the windows-11-arm runner) is the notice marked to be
/// painted again and read for ten seconds more, and a line in `notice-colours.txt`
/// says it needed a second paint, with what `describe` read before it. Where the
/// screen shows the notice, in either set's colours (windows-2025), nothing is ever
/// forced: a notice that kept its old colours shows the other set's surface there,
/// so it fails. Where nothing can be read (or all of
/// it is black: no colour of the dark set is pure black), nothing is checked and
/// the test says so, as `keep_picture` does.
fn check_drawn(window: HWND, set: notice::Palette, dark_bar: bool) {
    let inside = [(4, 4), (4, 150)];
    let mut own: Option<Vec<[u8; 3]>> = None;
    // One read of the window's own colours: done when they are the set's, or cannot be read, or are all black.
    let poll = |own: &mut Option<Vec<[u8; 3]>>| -> bool {
        *own = client_pixels_at(window, &inside);
        match own.as_ref() {
            None => true,
            Some(p) if p[0] == [0, 0, 0] && p[1] == [0, 0, 0] => true,
            Some(p) => is_colour(p[0], set.surface) && is_colour(p[1], set.band),
        }
    };
    let mut drawn = until(Duration::from_secs(10), || poll(&mut own));
    if !drawn {
        // The surface of either set, not only the wanted one: a notice that did not redraw itself
        // shows its OLD colours on a screen that shows it, and must fail, not be painted for.
        let notice_on_screen = pixels_at(window, &[(4, 4)])
            .map(|s| is_colour(s[0], notice::LIGHT.surface) || is_colour(s[0], notice::DARK.surface))
            .unwrap_or(false);
        if !notice_on_screen {
            keep_note(&format!("wanted {:06x} over {:06x}: the notice needed a second paint ({})", set.surface, set.band, describe(window)));
            paint_again(window);
            drawn = until(Duration::from_secs(10), || poll(&mut own));
        }
    }
    let Some(p) = own.filter(|p| p[0] != [0, 0, 0] || p[1] != [0, 0, 0]) else {
        eprintln!("the window's own colours could not be read: the notice's colours were not checked");
        keep_note(&format!("wanted {:06x} over {:06x}: the window's own colours could not be read, nothing checked", set.surface, set.band));
        return;
    };
    if !drawn {
        // A desktop that covers the notice (the windows-11-arm runner's setup page, on the
        // screen over the whole window): the window's surface is drawn in its colour, and its
        // band reads what the desktop shows at that place, which the screen shows there too
        // and does not show the notice's surface. Its own colours there are the desktop's, not
        // the notice's, so they say nothing about the notice: said, not checked. A notice drawn
        // in the wrong colours reads in them on the screen too, wherever the screen shows it,
        // and fails below.
        let surface_on_screen = pixels_at(window, &[(4, 4)]).map(|s| is_colour(s[0], set.surface)).unwrap_or(false);
        let band_is_desktops = pixels_at(window, &[(4, 150)]).map(|s| s[0] == p[1]).unwrap_or(false);
        if is_colour(p[0], set.surface) && !surface_on_screen && band_is_desktops {
            eprintln!("the desktop covers the notice's band: its own colours there are the desktop's, so its band was not checked");
            keep_note(&format!("wanted {:06x} over {:06x}: the window drew its surface {:02x?}; its band reads {:02x?}, what the screen shows there, so it was not checked ({})", set.surface, set.band, p[0], p[1], describe(window)));
            return;
        }
    }
    assert!(drawn, "the notice is not drawn in {:06x} over {:06x}: its surface {:02x?}, its band {:02x?}. {}", set.surface, set.band, p[0], p[1], describe(window));
    // The title bar: only where the screen shows this window (its surface and band are what the window drew), waited for four seconds.
    let on_screen = |s: &[[u8; 3]]| is_colour(s[0], set.surface) && is_colour(s[1], set.band);
    let mut bar = None;
    let bar_right = until(Duration::from_secs(4), || {
        bar = pixels_at(window, &[(4, 4), (4, 150), (300, -6)]);
        match &bar {
            None => true,
            // Not on the screen (yet): wait for it, and skip once the wait is over.
            Some(s) if !on_screen(s) => false,
            Some(s) => s[2].iter().all(|c| *c < 0x70) == dark_bar,
        }
    });
    match bar {
        Some(s) if on_screen(&s) => {
            assert!(bar_right, "the title bar is not {}: {:02x?}. {}", if dark_bar { "dark" } else { "light" }, s[2], describe(window));
            keep_note(&format!("wanted {:06x} over {:06x}: the window drew {:02x?} and {:02x?}; its title bar, read from the screen, is {:02x?} ({})", set.surface, set.band, p[0], p[1], s[2], if dark_bar { "dark" } else { "light" }));
        }
        _ => {
            eprintln!("the screen does not show the notice here: its title bar was not checked");
            keep_note(&format!("wanted {:06x} over {:06x}: the window drew {:02x?} and {:02x?}; its title bar was not checked, the screen does not show the notice", set.surface, set.band, p[0], p[1]));
        }
    }
}

/// The closed form is dark from its first showing in Windows' dark mode, Open
/// app included, and light again once apps are light (the approved design, as
/// before). The stall form's follow of a change while it is open is in its
/// own test above.
#[test]
fn the_closed_notice_is_dark_in_windows_dark_mode_and_light_in_light_mode() {
    let _one = serial();
    physical_pixels();
    let root = Root::new("darkclosed");
    let dead = App::gone();
    root.crash_mark(dead);
    let held = Held::write(&root.store, SESSION_A, "Terminal 1", false);
    let theme = AppsTheme::set(0);
    let store_arg = root.store_arg();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &dead.to_string()]);
    let window = shown_notice(tray.0, Duration::from_secs(15));
    assert_eq!(text_of(item(window, TITLE_ID)), "AI Code Conductor closed");
    check_drawn(window, notice::DARK, true);
    keep_picture(window, "notice-closed-dark.png");
    AppsTheme::write(Some(1));
    settings_changed(window);
    check_drawn(window, notice::LIGHT, false);
    keep_picture(window, "notice-closed-light.png");
    drop(theme);
    drop(held);
    drop(tray);
}

/// The running mark the app writes while it runs, with its page's state
/// (manager.ts writeMarker, noteWindowStall).
fn write_mark(root: &Root, pid: u32, extra: &str) {
    std::fs::write(root.dir.join("app-running.json"), format!(r#"{{"v":1,"pid":{pid},"at":{}{extra}}}"#, store::now_ms())).expect("write the mark");
}

/// 2.1.3-beta.38 (RECP3 PR 3): the app says its page does not answer in its
/// running mark; the tray, at its window look, shows the stall form with no
/// session held, in the words for none, and it goes once the mark says the
/// page answers. A mark with another app's pid, or one that says "update",
/// gives none.
#[test]
fn the_apps_page_not_answering_by_its_mark_gives_the_stall_form_with_no_session_held() {
    let _one = serial();
    physical_pixels();
    let root = Root::new("page");
    let app = App::start();
    write_mark(&root, app.pid(), "");
    let store_arg = root.store_arg();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &app.pid().to_string()]);
    // Another app's mark, and an update's, say nothing about this one.
    write_mark(&root, app.pid() + 1, r#","window":"unresponsive""#);
    std::thread::sleep(aicc_helper::tray::WINDOW_LOOK * 2 + Duration::from_secs(2));
    assert!(notices(tray.0).iter().all(|w| !visible(*w)), "a notice for another app's mark");
    write_mark(&root, app.pid(), r#","reason":"update","window":"unresponsive""#);
    std::thread::sleep(aicc_helper::tray::WINDOW_LOOK * 2 + Duration::from_secs(2));
    assert!(notices(tray.0).iter().all(|w| !visible(*w)), "a notice while the mark says update");
    // Its own mark says its page does not answer.
    write_mark(&root, app.pid(), r#","window":"unresponsive""#);
    // The icon follows at the next look at the mark; the window waits for
    // NOTICE_AFTER of the page's silence from that look, so none for 15 s.
    std::thread::sleep(aicc_helper::tray::WINDOW_LOOK * 3);
    assert!(notices(tray.0).iter().all(|w| !visible(*w)), "a notice before the page had been silent for NOTICE_AFTER");
    let window = shown_notice(tray.0, aicc_helper::notice::NOTICE_AFTER + aicc_helper::tray::WINDOW_LOOK * 3);
    assert_eq!(text_of(item(window, TITLE_ID)), "AI Code Conductor is not responding");
    assert_eq!(text_of(item(window, TEXT_ID)), "Give it a minute before ending it.");
    assert!(!visible(item(window, OPEN_ID)), "the stall form has Close only");
    assert!(visible(item(window, CLOSE_ID)));
    keep_picture(window, "notice-stall-none-held.png");
    // The page answers: the notice goes by itself.
    write_mark(&root, app.pid(), "");
    assert!(until(aicc_helper::tray::WINDOW_LOOK * 3, || !visible(window)), "the notice stayed once the page answered");
    assert!(aicc_helper::pids::alive(tray.0), "the tray runs on while its app runs");
    drop(app);
    assert!(until(Duration::from_secs(15), || !aicc_helper::pids::alive(tray.0)), "the tray did not end once its app went with nothing held");
}

/// A visible top-level window of this process, made on a thread of its own
/// that takes no message until told to answer, and then takes them until
/// told to stop, when it destroys the window.
struct StandInWindow {
    answer: std::sync::Arc<std::sync::atomic::AtomicBool>,
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl StandInWindow {
    fn hung() -> StandInWindow {
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;
        use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, DispatchMessageW, PeekMessageW, TranslateMessage, MSG, PM_REMOVE, WS_POPUP, WS_VISIBLE};
        let (answer, stop) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
        let (made_tx, made_rx) = std::sync::mpsc::channel::<bool>();
        let (a, st) = (answer.clone(), stop.clone());
        let thread = std::thread::spawn(move || {
            let class: Vec<u16> = "STATIC".encode_utf16().chain(std::iter::once(0)).collect();
            let title: Vec<u16> = "aicc hung app stand-in".encode_utf16().chain(std::iter::once(0)).collect();
            // SAFETY: `class` and `title` are NUL-ended and live through the
            // call; a system class needs no instance; the window is destroyed
            // on this thread, below.
            let window = unsafe { CreateWindowExW(0, class.as_ptr(), title.as_ptr(), WS_POPUP | WS_VISIBLE, 0, 0, 120, 40, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null()) };
            let _ = made_tx.send(!window.is_null());
            // Hung: no message is taken.
            while !a.load(Ordering::SeqCst) && !st.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(100));
            }
            // SAFETY: MSG is plain data; all zero bytes is its empty value.
            let mut msg: MSG = unsafe { std::mem::zeroed() };
            while !st.load(Ordering::SeqCst) {
                // SAFETY: `msg` is a local the call writes; this thread's windows.
                while unsafe { PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_REMOVE) } != 0 {
                    // SAFETY: `msg` is the message just taken.
                    unsafe {
                        TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            if !window.is_null() {
                // SAFETY: the window this thread made, destroyed once, here.
                unsafe { DestroyWindow(window) };
            }
        });
        assert!(made_rx.recv_timeout(Duration::from_secs(10)).unwrap_or(false), "the stand-in window was not made");
        StandInWindow { answer, stop, thread: Some(thread) }
    }

    fn answer(&self) {
        self.answer.store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

impl Drop for StandInWindow {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::SeqCst);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

#[link(name = "user32", kind = "raw-dylib")]
unsafe extern "system" {
    /// This process's windows are never hidden behind Windows' ghost.
    fn DisableProcessWindowsGhosting();
}

/// 2.1.3-beta.38 (RECP3 PR 3; SMF38): the app's window stops answering (its
/// thread takes no message): at its window look the tray asks it with
/// WM_NULL and SMTO_ABORTIFHUNG. A window Windows already counts as hung
/// makes that ask come back at once, and with Windows' word
/// (IsHungAppWindow) the tray's icon says so at that first ask (the unit
/// tests, `an_ask_windows_gives_up_on_at_once_is_a_hang_at_once`). From
/// 2.1.3-beta.39 (FRZ39) the stall form, with no session held, in the words
/// for none, comes only once the window has gone unanswered for NOTICE_AFTER,
/// 20 s: none 11 s into the stall, one at 20 s. Once the window answers
/// again, it goes. The app here is this test's own process, which owns the
/// stand-in window.
#[test]
fn the_apps_hung_window_gives_the_stall_form_and_it_goes_once_the_window_answers() {
    use aicc_helper::notice::NOTICE_AFTER;
    use aicc_helper::tray::{ANSWER_WAIT, WINDOW_LOOK};
    let _one = serial();
    physical_pixels();
    // The tray finds the app's window among its visible ones, and Windows can
    // hide a hung window behind its ghost: this test reads the tray's rule,
    // not whether a ghost came before its first look.
    // SAFETY: a plain call with no arguments; it only marks this process.
    unsafe { DisableProcessWindowsGhosting() };
    let root = Root::new("hung");
    let window = StandInWindow::hung();
    // Windows counts a window hung once its thread has taken no message for
    // 5 s, and not while its process is still in its start feedback (at most
    // 12 s from the process's start, which came before the window's). Waited
    // out here, the tray's first ask, a WINDOW_LOOK after it starts, meets a
    // window Windows already counts as hung, and comes back at once.
    std::thread::sleep(Duration::from_secs(8));
    let me = std::process::id();
    write_mark(&root, me, "");
    let store_arg = root.store_arg();
    let tray = start_tray(&["tray", "--store", &store_arg, "--app-pid", &me.to_string()]);
    let tray_pid = tray.0;
    // The first ask is a WINDOW_LOOK after the start, and the stall is 11 s
    // old WINDOW_LOOK + 11 s after it: the icon says it by now, and the
    // window, which waits for NOTICE_AFTER from that first ask, is not up.
    std::thread::sleep(WINDOW_LOOK + Duration::from_secs(11));
    assert!(notices(tray_pid).iter().all(|w| !visible(*w)), "a notice 11 s into the stall");
    // At 20 s of it, the window: with a margin for the tray's looks and the window's own start.
    let shown = shown_notice(tray_pid, NOTICE_AFTER + ANSWER_WAIT + Duration::from_secs(10));
    assert_eq!(text_of(item(shown, TITLE_ID)), "AI Code Conductor is not responding");
    assert_eq!(text_of(item(shown, TEXT_ID)), "Give it a minute before ending it.");
    assert!(!visible(item(shown, OPEN_ID)), "the stall form has Close only");
    window.answer();
    assert!(until(aicc_helper::tray::WINDOW_LOOK * 3, || !visible(shown)), "the notice stayed once the window answered");
    drop(window);
    let end = run(&["tray", "--store", &store_arg, "--end"]);
    assert_eq!(String::from_utf8_lossy(&end.stdout).trim(), "AICC-TRAY end asked", "{}", text_of_output(&end));
    assert!(until(Duration::from_secs(10), || !aicc_helper::pids::alive(tray_pid)), "the tray did not end when asked");
    drop(tray);
}
