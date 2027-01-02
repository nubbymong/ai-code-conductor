//! A stored picture on a Windows host's clipboard (2.1.3-beta.30, plan step
//! L4.6; ADR-032 R1 and probe PR4; protocol section 15). On a Windows host
//! each CLI reads a pasted picture from that machine's own clipboard, never
//! from a typed path: Claude Code reads CF_DIB (WinForms
//! `Clipboard.GetImage()`), and a reader such as arboard the registered `PNG`
//! format, then CF_DIBV5, which Windows makes from CF_DIB. So once a holder
//! there has stored a picture (`paste::Upload::finish_removed`), it puts it on
//! the clipboard of its own window station, where its CLI runs as its
//! descendant. Each SSH connection is its own logon with its own window
//! station, so this is never the console user's clipboard (PR4).
//!
//! The holder never reads the picture (ADR-030 row 4). It starts this
//! program once more, as the hidden mode `__clipboard <name>`, in the
//! picture's folder, holding none of the holder's handles, with no console,
//! and waits `WAIT` for it; one still running then, or when the holder is
//! ending (`WriterGuard::stopping`), is ended and waited for (`END_WAIT`: its
//! handle on the picture closes with it), and the answer names that; a
//! holder already ending starts none. The holder starts it only when the bytes it took begin as the name's type
//! does (`Kind::signature`), and removes the picture once the mode has ended,
//! whatever it answered (helper 0.5.0, lane MACP41, stage 4: `picture` is
//! offered there, and `clipboard` no longer is). A build with debug
//! assertions may pass the mode a second argument, a delay in milliseconds,
//! to hold the picture open that long before it is read (a test's way of
//! outlasting `WAIT`); a release build refuses it.
//!
//! The mode checks the name (`paste::picture_name`, so it is a plain name in
//! the folder it was started in) and opens the file once (`open_picture`):
//! not a link, at most `paste::MAX_PICTURE`, beginning as its type does. That
//! one open is kept, with no write, delete or rename allowed to anyone else,
//! until the picture is decoded, so what GDI+ reads is the file that was
//! checked and the `PNG` format holds the bytes of that same file. It decodes
//! it with GDI+, Windows' own `gdiplus.dll` loaded from the system folder
//! only, with no codec but Windows' own, and takes at most `MAX_PIXELS`. The
//! pixels are written once, into the global memory the clipboard takes
//! (`dib_into`), so at most one copy of them exists beside GDI+'s own. Then,
//! from a message-only window of its own, it empties the clipboard and writes
//! CF_DIB (32 bits a pixel, rows from the bottom) and, for a PNG, the `PNG`
//! format holding the file's own bytes. The clipboard's earlier content is not
//! saved or restored (ADR-032 decision 5). The mode then ends; what it wrote
//! stays on the clipboard.
//!
//! Exit status (`Failed::text`): 0 put; 2 usage; 3 the file is not there, not a
//! plain file, over 20 MiB or not readable; 4 it does not begin as its type
//! does; 5 Windows could not read the picture; 6 it is over `MAX_PIXELS`;
//! 7 the clipboard could not be opened or written.
//!
//! What is here for every system: the CF_DIB layout, the pixel cap and the
//! texts, so their unit tests run on each OS the Helper job runs.
//!
//! Unsafe code: on Windows only, the calls the mode cannot make otherwise:
//! starting the mode and ending it (the holder's side), loading GDI+ and
//! calling its flat functions, the global memory and the clipboard. Each
//! block holds one call or one short run of them and says why it is sound
//! (`// SAFETY:`); `tests/unsafe_notes.rs` keeps that so.
#![allow(unsafe_code)]

use crate::picture::Delivery;
use std::time::Duration;

/// The hidden mode's name (`main.rs`; askpass.rs HELPER_COMMANDS).
pub const COMMAND: &str = "__clipboard";
/// The most pixels a picture put on the clipboard may have: 2^25, an 8K
/// display's 7680 by 4320 and a little more (128 MiB as CF_DIB).
pub const MAX_PIXELS: u64 = 1 << 25;
/// How long the holder waits for the mode: within the 10 s in which it
/// answers `file.stored` (`paste::REPLY_WITHIN`).
pub const WAIT: Duration = Duration::from_secs(8);
/// How long the holder waits, after ending a mode that did not end by
/// itself, for it to be gone: the picture it held open can be removed then.
/// `WAIT` and this, and the removal's tries (`paste::REMOVE_WITHIN`), stay
/// within the 10 s of `paste::REPLY_WITHIN`.
pub const END_WAIT: Duration = Duration::from_millis(500);

pub const EXIT_PUT: u8 = 0;
pub const EXIT_USAGE: u8 = 2;
pub const EXIT_FILE: u8 = 3;
pub const EXIT_NOT_ITS_TYPE: u8 = 4;
pub const EXIT_UNREADABLE: u8 = 5;
pub const EXIT_TOO_LARGE: u8 = 6;
pub const EXIT_NO_CLIPBOARD: u8 = 7;

/// Why the mode did not put the picture, for the holder's answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Failed {
    /// The mode ended with this exit status (not 0).
    Status(u32),
    /// The mode could not be started.
    NotStarted,
    /// The mode did not end within `WAIT`, or the holder was ending: it was
    /// ended, and waited for.
    Hung,
    /// The mode could not be waited for: it was ended.
    NotWaited,
}

impl Failed {
    /// The fixed text of the `io` answer for it: closed, naming the clipboard,
    /// and holding nothing of the picture or the machine.
    pub fn text(self) -> &'static str {
        match self {
            Failed::Status(2) => "the clipboard mode was not given one picture's name",
            Failed::Status(3) => "the stored picture could not be read for the clipboard",
            Failed::Status(4) => "the stored file does not begin as a picture of its type, so the clipboard has none",
            Failed::Status(5) => "Windows could not read the picture for the clipboard",
            Failed::Status(6) => "the picture is over the clipboard's pixel limit",
            Failed::Status(7) => "the clipboard could not be opened or written",
            Failed::Status(_) => "the clipboard mode ended with a status it does not give",
            Failed::NotStarted => "the clipboard mode could not be started",
            Failed::Hung => "the clipboard mode did not end in time",
            Failed::NotWaited => "the clipboard mode could not be waited for",
        }
    }

    /// The answer to the picture: bytes that do not begin as their type are
    /// `wrong-type`, as on a Mac; any other failure is `io` with its text.
    pub fn delivery(self) -> Delivery {
        match self {
            Failed::Status(c) if c == u32::from(EXIT_NOT_ITS_TYPE) => Delivery::WrongType,
            other => Delivery::Failed(other.text()),
        }
    }
}

/// Whether a picture `width` by `height` pixels may be put on the clipboard:
/// neither is 0, and it has at most `MAX_PIXELS`.
pub fn within_cap(width: u32, height: u32) -> bool {
    width > 0 && height > 0 && u64::from(width) * u64::from(height) <= MAX_PIXELS
}

/// The size of a BITMAPINFOHEADER, the whole header of the CF_DIB written.
pub const DIB_HEADER: usize = 40;

/// The size of the CF_DIB of a picture `width` by `height` pixels: the header,
/// then 4 bytes a pixel. None when it is over the cap (or 0 by anything).
pub fn dib_len(width: u32, height: u32) -> Option<usize> {
    if !within_cap(width, height) {
        return None;
    }
    Some(DIB_HEADER + width as usize * 4 * height as usize)
}

/// Write the CF_DIB of a picture `width` by `height` pixels into `out`, which
/// must be exactly `dib_len` bytes: a BITMAPINFOHEADER (one plane, 32 bits a
/// pixel, BI_RGB, a positive height for rows from the bottom), then the rows,
/// the bottom one first. `row(y)` is row `y` counted from the top, 4 bytes a
/// pixel (blue, green, red, alpha), exactly `width` pixels long. False, with
/// `out` unchanged, when `out` is not that size or the picture is past the
/// cap; false, with `out` part written, when a row is not that long.
pub fn dib_into<'a, F: Fn(usize) -> &'a [u8]>(out: &mut [u8], width: u32, height: u32, row: F) -> bool {
    match dib_len(width, height) {
        Some(len) if out.len() == len => {}
        _ => return false,
    }
    let row_len = width as usize * 4;
    out[0..4].copy_from_slice(&(DIB_HEADER as u32).to_le_bytes());
    out[4..8].copy_from_slice(&(width as i32).to_le_bytes());
    out[8..12].copy_from_slice(&(height as i32).to_le_bytes());
    out[12..14].copy_from_slice(&1u16.to_le_bytes());
    out[14..16].copy_from_slice(&32u16.to_le_bytes());
    // BI_RGB, the image's size, no resolution, no colour table.
    out[16..20].copy_from_slice(&0u32.to_le_bytes());
    let size = (out.len() - DIB_HEADER) as u32;
    out[20..24].copy_from_slice(&size.to_le_bytes());
    out[24..DIB_HEADER].fill(0);
    // The first row written is the bottom one.
    for (i, dst) in out[DIB_HEADER..].chunks_exact_mut(row_len).enumerate() {
        let src = row(height as usize - 1 - i);
        if src.len() != row_len {
            return false;
        }
        dst.copy_from_slice(src);
    }
    true
}

/// CF_DIB of a picture `width` by `height` pixels, `bgra` its pixels row by
/// row from the top, 4 bytes each (blue, green, red, alpha), as `dib_into`
/// lays it out. None when `bgra` is not exactly that many pixels or the
/// picture is past the cap.
pub fn dib(width: u32, height: u32, bgra: &[u8]) -> Option<Vec<u8>> {
    let len = dib_len(width, height)?;
    if bgra.len() != len - DIB_HEADER {
        return None;
    }
    let row = width as usize * 4;
    let mut out = vec![0u8; len];
    dib_into(&mut out, width, height, move |y| &bgra[y * row..(y + 1) * row]).then_some(out)
}

#[cfg(windows)]
pub use sys::{command, open_picture, put};

#[cfg(windows)]
mod sys {
    use super::{dib_into, dib_len, within_cap, Failed, COMMAND, END_WAIT, EXIT_FILE, EXIT_NOT_ITS_TYPE, EXIT_NO_CLIPBOARD, EXIT_PUT, EXIT_TOO_LARGE, EXIT_UNREADABLE, EXIT_USAGE, WAIT};
    use crate::paste::{self, Kind};
    use crate::picture::WriterGuard;
    use crate::winproc::{self, close, wide};
    use std::ffi::c_void;
    use std::fs::{File, OpenOptions};
    use std::io::Read;
    use std::os::windows::fs::OpenOptionsExt;
    use std::path::Path;
    use std::process::ExitCode;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{GlobalFree, HANDLE, HWND};
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
    use windows_sys::Win32::System::Diagnostics::Debug::{SetErrorMode, SEM_FAILCRITICALERRORS, SEM_NOGPFAULTERRORBOX, SEM_NOOPENFILEERRORBOX};
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock};
    use windows_sys::Win32::System::Threading::{TerminateProcess, STARTUPINFOEXW, STARTUPINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow};

    /// `DETACHED_PROCESS`: the mode gets no console.
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    /// `HWND_MESSAGE`: the parent of a message-only window.
    const MESSAGE_ONLY: isize = -3;
    /// `CF_DIB`.
    const CF_DIB: u32 = 8;
    /// `GMEM_MOVEABLE`, the memory the clipboard takes.
    const GMEM_MOVEABLE: u32 = 0x0002;
    /// `FILE_SHARE_READ` alone: while the file is open, anyone else may read it
    /// and no one may write it, delete it or rename another file over it.
    const SHARE_READ: u32 = 0x0000_0001;
    /// `FILE_FLAG_OPEN_REPARSE_POINT`: a link is opened as itself, never followed.
    const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    /// How long the mode tries to open the clipboard, which another program
    /// may hold for a moment.
    const OPEN_WAIT: Duration = Duration::from_secs(3);
    /// How often the holder looks whether the mode has ended, and whether
    /// it is itself ending.
    const POLL: Duration = Duration::from_millis(50);
    /// The longest delay a build with debug assertions passes the mode.
    const MAX_DELAY_MS: u64 = 60_000;

    /// A block of global memory (`GlobalAlloc`, moveable), the form the clipboard takes.
    type Memory = *mut c_void;

    /// The holder's side: put the picture stored at `picture` on the
    /// clipboard of this process's window station, through the mode, and
    /// return once the mode is over: ended and waited for when it did not
    /// end within `WAIT`, or when the holder is ending (`guard`), so the
    /// caller may remove the file; a holder already ending starts none. An
    /// error says why, for the holder's answer.
    pub fn put(picture: &Path, guard: &WriterGuard) -> Result<(), Failed> {
        let name = picture.file_name().and_then(|n| n.to_str()).filter(|n| paste::picture_name(n).is_some());
        let (dir, name) = match (picture.parent(), name) {
            (Some(dir), Some(name)) => (dir, name),
            _ => return Err(Failed::Status(u32::from(EXIT_USAGE))),
        };
        // A holder that is ending starts no writer: its end waits for the
        // writers it counts, so one started after the stop is seen here, before
        // a process exists. A guard taken before the stop is waited for by the
        // end, and the poll below sees the stop.
        if guard.stopping() {
            return Err(Failed::NotStarted);
        }
        let exe = std::env::current_exe().map_err(|_| Failed::NotStarted)?;
        let app = wide(&exe);
        let cwd = wide(dir);
        // The name is ASCII (`picture_name`), so the line needs no quoting. A
        // build with debug assertions passes the mode its delay, if the
        // holder was given one (`picture::debug_delay_ms`).
        let line = match crate::picture::debug_delay_ms() {
            Some(ms) => format!("aicc-helper {COMMAND} {name} {ms}"),
            None => format!("aicc-helper {COMMAND} {name}"),
        };
        // SAFETY: STARTUPINFOEXW is plain data; all zero bytes is its empty value.
        let mut startup: STARTUPINFOEXW = unsafe { std::mem::zeroed() };
        startup.StartupInfo.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
        // SAFETY: `app` and `cwd` are NUL-ended UTF-16 and `line` a string, all
        // alive through the call; `startup` names no handle and the call is
        // told to inherit none.
        let info = unsafe { winproc::create_process(&app, &line, &cwd, &startup, DETACHED_PROCESS, false) }.map_err(|_| Failed::NotStarted)?;
        // SAFETY: the thread handle `create_process` returned, closed here once.
        unsafe { close(info.hThread as usize) };
        let process = info.hProcess as usize;
        let started = Instant::now();
        let out = loop {
            match winproc::exit_code_within(process, POLL.as_millis() as u32) {
                Ok(Some(0)) => break Ok(()),
                Ok(Some(code)) => break Err(Failed::Status(code)),
                Ok(None) if guard.stopping() || started.elapsed() >= WAIT => {
                    end(process);
                    break Err(Failed::Hung);
                }
                Ok(None) => {}
                Err(_) => {
                    end(process);
                    break Err(Failed::NotWaited);
                }
            }
        };
        // SAFETY: the process handle `create_process` returned, closed here once,
        // after its last use.
        unsafe { close(process) };
        out
    }

    /// End the mode the holder started, whose process handle is `process`,
    /// and wait (`END_WAIT`) for it to be gone: the picture it held open is
    /// closed with it.
    fn end(process: usize) {
        // SAFETY: `process` is the open handle of the mode, held by `put` until
        // it closes it after this call.
        unsafe { TerminateProcess(process as HANDLE, 1) };
        let _ = winproc::exit_code_within(process, END_WAIT.as_millis() as u32);
    }

    /// The mode: `__clipboard <name>` in the picture's folder, and in a build
    /// with debug assertions `__clipboard <name> <delay ms>`.
    pub fn command(args: &[String]) -> ExitCode {
        let (name, delay) = match args {
            [name] if paste::picture_name(name).is_some() => (name.as_str(), None),
            [name, ms] if cfg!(debug_assertions) && paste::picture_name(name).is_some() => match ms.parse::<u64>() {
                Ok(ms) if ms <= MAX_DELAY_MS => (name.as_str(), Some(ms)),
                _ => return ExitCode::from(EXIT_USAGE),
            },
            _ => return ExitCode::from(EXIT_USAGE),
        };
        // A failure in a library shows no dialog: the mode has no one to
        // answer one, and the holder waits for it.
        // SAFETY: a plain call that sets this process's error mode.
        unsafe {
            SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
        }
        ExitCode::from(match put_here(name, delay) {
            Ok(()) => EXIT_PUT,
            Err(code) => code,
        })
    }

    fn put_here(name: &str, delay: Option<u64>) -> Result<(), u8> {
        let kind = paste::picture_name(name).map(|(_, kind)| kind).ok_or(EXIT_USAGE)?;
        let full = std::env::current_dir().map_err(|_| EXIT_FILE)?.join(name);
        // The one open of the file, kept until GDI+ has read it.
        let (file, bytes) = open_picture(&full, kind)?;
        // A test's delay (a build with debug assertions only, `command`), with the file held open.
        if let Some(ms) = delay {
            std::thread::sleep(Duration::from_millis(ms));
        }
        let decoded = decode(&full);
        drop(file);
        let dib = decoded?;
        let png = if kind == Kind::Png { Some(bytes.as_slice()) } else { None };
        if write(dib, png) {
            Ok(())
        } else {
            Err(EXIT_NO_CLIPBOARD)
        }
    }

    /// The stored picture at `path`, opened once and read through that open
    /// (never again by name): the open file and its bytes. The open allows
    /// others to read the file and no more, and does not follow a link, so
    /// while the caller keeps the file the bytes cannot change and no other
    /// file can take its place. `EXIT_FILE` when it is not there, is not a
    /// plain file (a link included), is over `paste::MAX_PICTURE` or cannot be
    /// read; `EXIT_NOT_ITS_TYPE` when it does not begin as `kind` does.
    pub fn open_picture(path: &Path, kind: Kind) -> Result<(File, Vec<u8>), u8> {
        let mut file = OpenOptions::new().read(true).share_mode(SHARE_READ).custom_flags(OPEN_REPARSE_POINT).open(path).map_err(|_| EXIT_FILE)?;
        let meta = file.metadata().map_err(|_| EXIT_FILE)?;
        if !meta.is_file() || meta.len() > paste::MAX_PICTURE {
            return Err(EXIT_FILE);
        }
        let mut bytes = Vec::new();
        // One byte more than the cap is read, so a file that grew is seen.
        (&mut file).take(paste::MAX_PICTURE + 1).read_to_end(&mut bytes).map_err(|_| EXIT_FILE)?;
        if bytes.len() as u64 > paste::MAX_PICTURE {
            return Err(EXIT_FILE);
        }
        if !bytes.starts_with(kind.signature()) {
            return Err(EXIT_NOT_ITS_TYPE);
        }
        Ok((file, bytes))
    }

    /// `GdiplusStartupInput`, version 1. Its fields are read by GDI+.
    #[repr(C)]
    #[allow(dead_code)]
    struct StartupInput {
        version: u32,
        debug_event_callback: usize,
        suppress_background_thread: i32,
        suppress_external_codecs: i32,
    }

    /// GDI+'s `Rect`, read by GDI+.
    #[repr(C)]
    #[allow(dead_code)]
    struct Rect {
        x: i32,
        y: i32,
        width: i32,
        height: i32,
    }

    /// GDI+'s `BitmapData`, filled by GDI+.
    #[repr(C)]
    #[allow(dead_code)]
    struct BitmapData {
        width: u32,
        height: u32,
        stride: i32,
        pixel_format: i32,
        scan0: *mut c_void,
        reserved: usize,
    }

    /// `Ok` of GDI+'s `Status`.
    const OK: i32 = 0;
    /// `ImageLockModeRead`.
    const LOCK_READ: u32 = 1;
    /// `PixelFormat32bppARGB`: 4 bytes a pixel, blue, green, red, alpha, not
    /// premultiplied.
    const ARGB32: i32 = 0x0026_200A;

    type StartupFn = unsafe extern "system" fn(*mut usize, *const StartupInput, *mut c_void) -> i32;
    type ShutdownFn = unsafe extern "system" fn(usize);
    type FromFileFn = unsafe extern "system" fn(*const u16, *mut *mut c_void) -> i32;
    type SizeFn = unsafe extern "system" fn(*mut c_void, *mut u32) -> i32;
    type LockFn = unsafe extern "system" fn(*mut c_void, *const Rect, u32, i32, *mut BitmapData) -> i32;
    type UnlockFn = unsafe extern "system" fn(*mut c_void, *mut BitmapData) -> i32;
    type DisposeFn = unsafe extern "system" fn(*mut c_void) -> i32;
    type AnyFn = unsafe extern "system" fn() -> isize;

    /// The GDI+ calls the mode makes.
    struct Gdip {
        startup: StartupFn,
        shutdown: ShutdownFn,
        from_file: FromFileFn,
        width: SizeFn,
        height: SizeFn,
        lock: LockFn,
        unlock: UnlockFn,
        dispose: DisposeFn,
    }

    /// The export `name` (NUL-ended) of `module`, read as the function type `F`.
    fn export<F: Copy>(module: *mut c_void, name: &'static [u8]) -> Result<F, u8> {
        if std::mem::size_of::<F>() != std::mem::size_of::<AnyFn>() {
            return Err(EXIT_UNREADABLE);
        }
        // SAFETY: `module` is the handle of a library loaded below and never
        // freed, and `name` is NUL-ended.
        let any = unsafe { GetProcAddress(module as _, name.as_ptr()) }.ok_or(EXIT_UNREADABLE)?;
        // SAFETY: `F` is a function pointer type of the size of `AnyFn` (checked
        // above), and each caller names the type of the GDI+ flat function it
        // asks for, whose signature GDI+ documents.
        Ok(unsafe { std::mem::transmute_copy::<AnyFn, F>(&any) })
    }

    /// GDI+, from the system folder only (with what it loads).
    fn gdip() -> Result<Gdip, u8> {
        let library = wide("gdiplus.dll");
        // SAFETY: `library` is NUL-ended and lives through the call; the handle
        // the call returns is kept for the life of this process.
        let module = unsafe { LoadLibraryExW(library.as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32) };
        if module as usize == 0 {
            return Err(EXIT_UNREADABLE);
        }
        let module = module as *mut c_void;
        Ok(Gdip {
            startup: export(module, b"GdiplusStartup\0")?,
            shutdown: export(module, b"GdiplusShutdown\0")?,
            from_file: export(module, b"GdipCreateBitmapFromFile\0")?,
            width: export(module, b"GdipGetImageWidth\0")?,
            height: export(module, b"GdipGetImageHeight\0")?,
            lock: export(module, b"GdipBitmapLockBits\0")?,
            unlock: export(module, b"GdipBitmapUnlockBits\0")?,
            dispose: export(module, b"GdipDisposeImage\0")?,
        })
    }

    /// The picture at `path` as a CF_DIB in new global memory: GDI+ decodes it,
    /// and its pixels are written once, into that memory.
    fn decode(path: &Path) -> Result<Memory, u8> {
        let g = gdip()?;
        let input = StartupInput { version: 1, debug_event_callback: 0, suppress_background_thread: 0, suppress_external_codecs: 1 };
        let mut token: usize = 0;
        // SAFETY: `token` and `input` live through the call, which takes no
        // output and no debug callback.
        if unsafe { (g.startup)(&mut token, &input, std::ptr::null_mut()) } != OK {
            return Err(EXIT_UNREADABLE);
        }
        let name = wide(path);
        let mut image: *mut c_void = std::ptr::null_mut();
        // SAFETY: `name` is NUL-ended and lives through the call; `image` is a
        // local it may write.
        let made = unsafe { (g.from_file)(name.as_ptr(), &mut image) };
        let out = if made != OK || image.is_null() {
            Err(EXIT_UNREADABLE)
        } else {
            let out = dib_memory(&g, image);
            // SAFETY: `image` is the bitmap made above, disposed once, after its last use.
            unsafe { (g.dispose)(image) };
            out
        };
        // SAFETY: `token` is the one `startup` gave, shut down once, after the last GDI+ call.
        unsafe { (g.shutdown)(token) };
        out
    }

    /// The picture in the live bitmap `image` as a CF_DIB in new global memory,
    /// read from the bitmap's locked pixels.
    fn dib_memory(g: &Gdip, image: *mut c_void) -> Result<Memory, u8> {
        let (mut width, mut height) = (0u32, 0u32);
        // SAFETY: `image` is a live bitmap, and each out place is a local.
        let sized = unsafe { (g.width)(image, &mut width) == OK && (g.height)(image, &mut height) == OK };
        if !sized || width == 0 || height == 0 {
            return Err(EXIT_UNREADABLE);
        }
        if !within_cap(width, height) {
            return Err(EXIT_TOO_LARGE);
        }
        let len = dib_len(width, height).ok_or(EXIT_TOO_LARGE)?;
        // Within the cap, each side fits an i32.
        let rect = Rect { x: 0, y: 0, width: width as i32, height: height as i32 };
        // SAFETY: BitmapData is plain data (numbers and a pointer); all zero bytes is its empty value.
        let mut data: BitmapData = unsafe { std::mem::zeroed() };
        // SAFETY: `image` is live, `rect` lies within it, and `data` is a local GDI+ fills.
        if unsafe { (g.lock)(image, &rect, LOCK_READ, ARGB32, &mut data) } != OK {
            return Err(EXIT_UNREADABLE);
        }
        let row = width as usize * 4;
        let whole = !data.scan0.is_null() && data.width == width && data.height == height && data.pixel_format == ARGB32 && data.stride.unsigned_abs() as usize >= row;
        let out = if whole { fill(len, width, height, &data) } else { Err(EXIT_UNREADABLE) };
        // SAFETY: `data` is what the lock above filled; unlocked once, after the last read of its pixels.
        unsafe { (g.unlock)(image, &mut data) };
        out
    }

    /// New global memory of `len` bytes holding the CF_DIB of the locked
    /// pixels `data` describes (`width` by `height`, `len` from `dib_len`).
    fn fill(len: usize, width: u32, height: u32, data: &BitmapData) -> Result<Memory, u8> {
        // SAFETY: a plain call; it returns null when there is no memory.
        let memory = unsafe { GlobalAlloc(GMEM_MOVEABLE as _, len) };
        if memory as usize == 0 {
            return Err(EXIT_NO_CLIPBOARD);
        }
        // SAFETY: `memory` is the moveable block just made; the lock gives its address.
        let at = unsafe { GlobalLock(memory) } as *mut u8;
        if at.is_null() {
            free(memory);
            return Err(EXIT_NO_CLIPBOARD);
        }
        // SAFETY: the lock gave `len` writable bytes at `at`, which nothing else
        // refers to, and this slice is not used after the unlock below.
        let out = unsafe { std::slice::from_raw_parts_mut(at, len) };
        let (scan0, stride, row) = (data.scan0 as *const u8, data.stride as isize, width as usize * 4);
        let written = dib_into(out, width, height, |y| {
            // SAFETY: `dib_into` asks only for `y` below `height`; the lock gave
            // `height` rows of at least `row` readable bytes, `stride` apart from
            // `scan0` (a negative stride runs upward), valid until the unlock
            // that follows this call.
            unsafe { std::slice::from_raw_parts(scan0.offset(y as isize * stride), row) }
        });
        // SAFETY: the block locked above, unlocked once.
        unsafe { GlobalUnlock(memory) };
        if written {
            Ok(memory)
        } else {
            free(memory);
            Err(EXIT_TOO_LARGE)
        }
    }

    /// Free global memory this mode made and did not hand to the clipboard.
    fn free(memory: Memory) {
        // SAFETY: a block `GlobalAlloc` returned and the clipboard does not own.
        unsafe { GlobalFree(memory) };
    }

    /// Empty the clipboard and write the CF_DIB `dib` (which the clipboard
    /// then owns, or is freed), and `png` as the `PNG` format when given,
    /// from a message-only window of this mode's own. True when every format
    /// was written.
    fn write(dib: Memory, png: Option<&[u8]>) -> bool {
        let class = wide("STATIC");
        // SAFETY: `class` is NUL-ended and lives through the call; the parent is
        // HWND_MESSAGE, and the menu, instance and parameter are null.
        let window = unsafe {
            CreateWindowExW(
                0,
                class.as_ptr(),
                std::ptr::null(),
                0,
                0,
                0,
                0,
                0,
                MESSAGE_ONLY as _,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null(),
            )
        };
        if window as usize == 0 {
            free(dib);
            return false;
        }
        let open = open_clipboard(window);
        // SAFETY: the clipboard is open for `window` (checked first).
        let emptied = open && unsafe { EmptyClipboard() } != 0;
        // `set_memory` takes `dib` over, freeing it when it fails; when the
        // clipboard was never ready it is freed here.
        let mut ok = if emptied {
            set_memory(CF_DIB, dib)
        } else {
            free(dib);
            false
        };
        if ok {
            if let Some(bytes) = png {
                let name = wide("PNG");
                // SAFETY: `name` is NUL-ended and lives through the call.
                let format = unsafe { RegisterClipboardFormatW(name.as_ptr()) };
                ok = format != 0 && set(format, bytes);
            }
        }
        if open {
            // SAFETY: the clipboard is open, closed here once.
            unsafe { CloseClipboard() };
        }
        // SAFETY: `window` is the window made above and no clipboard use of it is left.
        unsafe { DestroyWindow(window) };
        ok
    }

    /// Open the clipboard for `window`, trying for `OPEN_WAIT`: another
    /// program may hold it for a moment.
    fn open_clipboard(window: HWND) -> bool {
        let until = Instant::now() + OPEN_WAIT;
        loop {
            // SAFETY: `window` is a live window of this thread.
            if unsafe { OpenClipboard(window) } != 0 {
                return true;
            }
            if Instant::now() >= until {
                return false;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    /// One format on the open clipboard, from `bytes`.
    fn set(format: u32, bytes: &[u8]) -> bool {
        // SAFETY: a plain call; it returns null when there is no memory.
        let memory = unsafe { GlobalAlloc(GMEM_MOVEABLE as _, bytes.len()) };
        if memory as usize == 0 {
            return false;
        }
        // SAFETY: `memory` is the moveable block just made; the lock gives its address.
        let at = unsafe { GlobalLock(memory) } as *mut u8;
        if at.is_null() {
            free(memory);
            return false;
        }
        // SAFETY: the lock gave `bytes.len()` writable bytes at `at`, a block of
        // its own that `bytes` does not overlap.
        unsafe { std::ptr::copy_nonoverlapping(bytes.as_ptr(), at, bytes.len()) };
        // SAFETY: the block locked above, unlocked once.
        unsafe { GlobalUnlock(memory) };
        set_memory(format, memory)
    }

    /// `memory` as `format` on the open clipboard. On success it is the
    /// system's; on a failure it is freed here.
    fn set_memory(format: u32, memory: Memory) -> bool {
        // SAFETY: the clipboard is open, and `memory` is an unlocked moveable
        // block this mode made.
        if unsafe { SetClipboardData(format, memory as _) } as usize != 0 {
            return true;
        }
        free(memory);
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_dib_is_a_plain_header_then_the_rows_from_the_bottom() {
        // 2 by 3: each pixel's bytes name its row and column.
        let bgra: Vec<u8> = (0..3u8).flat_map(|r| (0..2u8).flat_map(move |c| [r, c, 0xa0 + r, 0xff])).collect();
        let d = dib(2, 3, &bgra).expect("a dib");
        assert_eq!(d.len(), DIB_HEADER + 24);
        let u32_at = |i: usize| u32::from_le_bytes([d[i], d[i + 1], d[i + 2], d[i + 3]]);
        let u16_at = |i: usize| u16::from_le_bytes([d[i], d[i + 1]]);
        assert_eq!((u32_at(0), u32_at(4), u32_at(8)), (40, 2, 3), "size, width, a positive height");
        assert_eq!((u16_at(12), u16_at(14), u32_at(16), u32_at(20)), (1, 32, 0, 24), "planes, bits, BI_RGB, image size");
        assert!(d[24..40].iter().all(|&b| b == 0), "no resolution, no colour table");
        // The bottom row first, each row's pixels left to right.
        assert_eq!(&d[40..48], &[2, 0, 0xa2, 0xff, 2, 1, 0xa2, 0xff]);
        assert_eq!(&d[48..56], &[1, 0, 0xa1, 0xff, 1, 1, 0xa1, 0xff]);
        assert_eq!(&d[56..64], &[0, 0, 0xa0, 0xff, 0, 1, 0xa0, 0xff]);
    }

    #[test]
    fn a_dib_needs_exactly_its_pixels_within_the_cap() {
        assert!(dib(2, 2, &[0; 15]).is_none());
        assert!(dib(2, 2, &[0; 17]).is_none());
        assert!(dib(0, 2, &[]).is_none());
        assert!(dib(2, 0, &[]).is_none());
        assert!(within_cap(7680, 4320), "an 8K display");
        assert!(within_cap(1 << 25, 1));
        assert!(!within_cap(1 << 25, 2));
        assert!(!within_cap(u32::MAX, u32::MAX));
        assert!(!within_cap(0, 1));
    }

    #[test]
    fn a_dib_is_written_once_into_the_callers_buffer_whatever_order_the_rows_are_read_in() {
        // 3 by 2: the rows sit in a table, a stride apart with a gap between,
        // as a bitmap's locked pixels do, and are read bottom row first.
        let (width, height) = (3u32, 2u32);
        let row = width as usize * 4;
        let stride = row + 8;
        let table: Vec<u8> = (0..stride * height as usize).map(|i| (i * 7 + 3) as u8).collect();
        let at = |y: usize| &table[y * stride..y * stride + row];
        let len = dib_len(width, height).expect("a length");
        assert_eq!(len, DIB_HEADER + row * 2);
        let mut out = vec![0xee; len];
        assert!(dib_into(&mut out, width, height, at));
        let whole: Vec<u8> = [at(0), at(1)].concat();
        assert_eq!(Some(out.clone()), dib(width, height, &whole), "the same bytes as the copy that takes all the rows at once");
        assert_eq!(&out[DIB_HEADER..DIB_HEADER + row], at(1), "the bottom row first");
        assert_eq!(&out[DIB_HEADER + row..], at(0), "the top row last");
        // The header's bytes are all written: none of the 0xee is left in it.
        assert!(out[..DIB_HEADER].iter().all(|&b| b != 0xee));
    }

    #[test]
    fn a_dib_is_refused_when_the_buffer_or_a_row_is_not_the_size_it_needs() {
        let rows = [[1u8; 8], [2u8; 8]];
        let mut out = vec![0xee; DIB_HEADER + 16];
        assert!(dib_into(&mut out, 2, 2, |y| &rows[y][..]));
        // Too small, too big, the wrong picture size: false, and `out` is left as it was.
        for size in [DIB_HEADER + 15, DIB_HEADER + 17, 0] {
            let mut other = vec![0xee; size];
            assert!(!dib_into(&mut other, 2, 2, |y| &rows[y][..]), "a buffer of {size} bytes was taken");
            assert!(other.iter().all(|&b| b == 0xee), "a buffer of {size} bytes was written to");
        }
        let mut other = vec![0xee; DIB_HEADER + 16];
        assert!(!dib_into(&mut other, 0, 2, |y| &rows[y][..]));
        assert!(!dib_into(&mut other, 1 << 25, 2, |y| &rows[y][..]));
        // A row that is not `width` pixels long.
        let short: [&[u8]; 2] = [&[1; 8], &[2; 7]];
        assert!(!dib_into(&mut out, 2, 2, |y| short[y]));
        assert_eq!(dib_len(0, 5), None);
        assert_eq!(dib_len(5, 0), None);
        assert_eq!(dib_len(1 << 25, 1), Some(DIB_HEADER + (4 << 25)));
        assert_eq!(dib_len(1 << 25, 2), None);
    }

    #[test]
    fn each_failure_has_its_own_closed_text_that_names_the_clipboard() {
        let all = [
            Failed::Status(u32::from(EXIT_USAGE)),
            Failed::Status(u32::from(EXIT_FILE)),
            Failed::Status(u32::from(EXIT_NOT_ITS_TYPE)),
            Failed::Status(u32::from(EXIT_UNREADABLE)),
            Failed::Status(u32::from(EXIT_TOO_LARGE)),
            Failed::Status(u32::from(EXIT_NO_CLIPBOARD)),
            Failed::Status(9),
            Failed::NotStarted,
            Failed::Hung,
            Failed::NotWaited,
        ];
        let texts: Vec<&str> = all.iter().map(|f| f.text()).collect();
        for (i, t) in texts.iter().enumerate() {
            assert!(t.contains("clipboard"), "{t}");
            assert!(!texts[i + 1..].contains(t), "{t} twice");
        }
        assert_eq!(EXIT_PUT, 0);
    }

    #[test]
    fn bytes_that_do_not_begin_as_their_type_are_wrong_type_and_any_other_failure_is_io_with_its_text() {
        assert_eq!(Failed::Status(u32::from(EXIT_NOT_ITS_TYPE)).delivery(), Delivery::WrongType);
        for f in [Failed::Status(u32::from(EXIT_UNREADABLE)), Failed::Status(7), Failed::Status(9), Failed::NotStarted, Failed::Hung, Failed::NotWaited] {
            assert_eq!(f.delivery(), Delivery::Failed(f.text()), "{f:?}");
        }
    }

    /// A holder that is already ending (`Turn::end_writers` has been called, so
    /// every guard says `stopping`) starts no writer at all. The picture named
    /// here is not there: a writer that was started would say so (or, where the
    /// program started is not the helper, end by itself), so only a `put` that
    /// never started one answers `NotStarted`.
    #[cfg(windows)]
    #[test]
    fn a_holder_that_is_ending_starts_no_writer() {
        let dir = std::env::temp_dir().join(format!("aicc-hostclip-ending-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("a folder");
        let turn = crate::picture::Turn::new(dir.clone());
        // The end is under way: the stop stays set, and a guard taken after it says so.
        turn.end_writers(Duration::ZERO);
        let guard = turn.writer();
        assert!(guard.stopping(), "a guard taken after the end began does not say so");
        let started = std::time::Instant::now();
        let answer = put(&dir.join("paste-1.png"), &guard);
        let took = started.elapsed();
        drop(guard);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(answer, Err(Failed::NotStarted), "a writer was started by a holder that is ending");
        assert!(took < Duration::from_millis(500), "the answer took {took:?}");
        assert_eq!(turn.writers(), 0);
    }

    #[test]
    fn the_holders_waits_for_the_mode_and_its_end_stay_within_its_answer_time() {
        use crate::paste::{REMOVE_WITHIN, REPLY_WITHIN};
        assert!(WAIT + END_WAIT + REMOVE_WITHIN < REPLY_WITHIN, "the holder answers within its 10 s");
    }
}
