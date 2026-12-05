//! A stored picture on a Windows host's clipboard (2.1.3-beta.30, plan step
//! L4.6; ADR-032 R1 and probe PR4; protocol section 15). On a Windows host
//! each CLI reads a pasted picture from that machine's own clipboard, never
//! from a typed path: Claude Code reads CF_DIB (WinForms
//! `Clipboard.GetImage()`), and a reader such as arboard the registered `PNG`
//! format, then CF_DIBV5, which Windows makes from CF_DIB. So once a holder
//! there has stored a picture (`paste::Upload::finish`), it puts it on the
//! clipboard of its own window station, where its CLI runs as its
//! descendant. Each SSH connection is its own logon with its own window
//! station, so this is never the console user's clipboard (PR4).
//!
//! The holder never reads the picture (ADR-030 row 4). It starts this
//! program once more, as the hidden mode `__clipboard <name>`, in the
//! picture's folder, holding none of the holder's handles, with no console,
//! and waits `WAIT` for it; one still running then is ended, and the answer
//! names that. The holder starts it only when the bytes it took begin as
//! the name's type does (`Kind::signature`).
//!
//! The mode checks the name (`paste::picture_name`, so it is a plain name in
//! the folder it was started in), reads the file (not a link; at most
//! `paste::MAX_PICTURE`) and checks it begins as its type does. It decodes
//! it with GDI+, Windows' own `gdiplus.dll` loaded from the system folder
//! only, with no codec but Windows' own, and takes at most `MAX_PIXELS`.
//! Then, from a message-only window of its own, it empties the clipboard and
//! writes CF_DIB (32 bits a pixel, rows from the bottom, `dib`) and, for a
//! PNG, the `PNG` format holding the file's own bytes. The clipboard's
//! earlier content is not saved or restored (ADR-032 decision 5). The mode
//! then ends; what it wrote stays on the clipboard.
//!
//! Exit status (`why`): 0 put; 2 usage; 3 the file is not there, not a
//! plain file, over 20 MiB or not readable; 4 it does not begin as its type
//! does; 5 Windows could not read the picture; 6 it is over `MAX_PIXELS`;
//! 7 the clipboard could not be opened or written.
//!
//! What is here for every system: the CF_DIB layout, the pixel cap and the
//! texts, so their unit tests run on each OS the Helper job runs.
#![allow(unsafe_code)]

use std::time::Duration;

/// The hidden mode's name (`main.rs`; askpass.rs HELPER_COMMANDS).
pub const COMMAND: &str = "__clipboard";
/// The most pixels a picture put on the clipboard may have: 2^25, an 8K
/// display's 7680 by 4320 and a little more (128 MiB as CF_DIB).
pub const MAX_PIXELS: u64 = 1 << 25;
/// How long the holder waits for the mode: within the 10 s in which it
/// answers `file.stored` (`paste::REPLY_WITHIN`).
pub const WAIT: Duration = Duration::from_secs(8);

pub const EXIT_PUT: u8 = 0;
pub const EXIT_USAGE: u8 = 2;
pub const EXIT_FILE: u8 = 3;
pub const EXIT_NOT_ITS_TYPE: u8 = 4;
pub const EXIT_UNREADABLE: u8 = 5;
pub const EXIT_TOO_LARGE: u8 = 6;
pub const EXIT_NO_CLIPBOARD: u8 = 7;

/// Why the mode did not put the picture, from its exit status.
pub fn why(code: u32) -> String {
    match code {
        2 => "the clipboard mode was not given one picture's name".to_string(),
        3 => "the stored picture could not be read".to_string(),
        4 => "the stored file does not begin as a picture of its type".to_string(),
        5 => "Windows could not read the picture".to_string(),
        6 => format!("the picture is over {MAX_PIXELS} pixels"),
        7 => "the clipboard could not be opened or written".to_string(),
        c => format!("the clipboard mode ended with status {c}"),
    }
}

/// Whether a picture `width` by `height` pixels may be put on the clipboard:
/// neither is 0, and it has at most `MAX_PIXELS`.
pub fn within_cap(width: u32, height: u32) -> bool {
    width > 0 && height > 0 && u64::from(width) * u64::from(height) <= MAX_PIXELS
}

/// The size of a BITMAPINFOHEADER, the whole header of the CF_DIB written.
pub const DIB_HEADER: usize = 40;

/// CF_DIB of a picture `width` by `height` pixels, `bgra` its pixels row by
/// row from the top, 4 bytes each (blue, green, red, alpha): a
/// BITMAPINFOHEADER (one plane, 32 bits a pixel, BI_RGB, a positive height
/// for rows from the bottom), then the rows, the bottom one first. None
/// when `bgra` is not exactly that many pixels or the picture is past the
/// cap.
pub fn dib(width: u32, height: u32, bgra: &[u8]) -> Option<Vec<u8>> {
    if !within_cap(width, height) {
        return None;
    }
    let row = width as usize * 4;
    let size = row * height as usize;
    if bgra.len() != size {
        return None;
    }
    let mut out = Vec::with_capacity(DIB_HEADER + size);
    out.extend_from_slice(&(DIB_HEADER as u32).to_le_bytes());
    out.extend_from_slice(&(width as i32).to_le_bytes());
    out.extend_from_slice(&(height as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&32u16.to_le_bytes());
    // BI_RGB, the image's size, no resolution, no colour table.
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&(size as u32).to_le_bytes());
    out.extend_from_slice(&[0u8; 16]);
    for r in bgra.chunks_exact(row).rev() {
        out.extend_from_slice(r);
    }
    Some(out)
}

#[cfg(windows)]
pub use sys::{command, put};

#[cfg(windows)]
mod sys {
    use super::{dib, why, within_cap, COMMAND, EXIT_FILE, EXIT_NOT_ITS_TYPE, EXIT_NO_CLIPBOARD, EXIT_PUT, EXIT_TOO_LARGE, EXIT_UNREADABLE, EXIT_USAGE, WAIT};
    use crate::paste::{self, Kind};
    use crate::winproc::{self, close, wide};
    use std::ffi::c_void;
    use std::fs;
    use std::path::Path;
    use std::process::ExitCode;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::HANDLE;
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
    /// How long the mode tries to open the clipboard, which another program
    /// may hold for a moment.
    const OPEN_WAIT: Duration = Duration::from_secs(3);

    /// The holder's side: put the picture stored at `picture` on the
    /// clipboard of this process's window station, through the mode. An
    /// error says why, for the holder's answer.
    pub fn put(picture: &Path) -> Result<(), String> {
        let name = picture.file_name().and_then(|n| n.to_str()).filter(|n| paste::picture_name(n).is_some());
        let (dir, name) = match (picture.parent(), name) {
            (Some(dir), Some(name)) => (dir, name),
            _ => return Err("the picture's name is not one the clipboard mode takes".to_string()),
        };
        let exe = std::env::current_exe().map_err(|e| format!("this program's own path is not known: {e}"))?;
        let app = wide(&exe);
        let cwd = wide(dir);
        // The name is ASCII (`picture_name`), so the line needs no quoting.
        let line = format!("aicc-helper {COMMAND} {name}");
        unsafe {
            let mut startup: STARTUPINFOEXW = std::mem::zeroed();
            startup.StartupInfo.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
            let info = winproc::create_process(&app, &line, &cwd, &startup, DETACHED_PROCESS, false).map_err(|e| format!("the clipboard mode could not be started: {e}"))?;
            close(info.hThread as usize);
            let process = info.hProcess as usize;
            let out = match winproc::exit_code_within(process, WAIT.as_millis() as u32) {
                Ok(Some(0)) => Ok(()),
                Ok(Some(code)) => Err(why(code)),
                Ok(None) => {
                    TerminateProcess(process as HANDLE, 1);
                    Err(format!("the clipboard mode did not end within {} s", WAIT.as_secs()))
                }
                Err(e) => {
                    TerminateProcess(process as HANDLE, 1);
                    Err(format!("the clipboard mode could not be waited for: {e}"))
                }
            };
            close(process);
            out
        }
    }

    /// The mode: `__clipboard <name>`, in the picture's folder.
    pub fn command(args: &[String]) -> ExitCode {
        let name = match args {
            [name] if paste::picture_name(name).is_some() => name.as_str(),
            _ => return ExitCode::from(EXIT_USAGE),
        };
        // A failure in a library shows no dialog: the mode has no one to
        // answer one, and the holder waits for it.
        unsafe {
            SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
        }
        ExitCode::from(match put_here(name) {
            Ok(()) => EXIT_PUT,
            Err(code) => code,
        })
    }

    fn put_here(name: &str) -> Result<(), u8> {
        let kind = paste::picture_name(name).map(|(_, kind)| kind).ok_or(EXIT_USAGE)?;
        let meta = fs::symlink_metadata(name).map_err(|_| EXIT_FILE)?;
        if !meta.is_file() || meta.len() > paste::MAX_PICTURE {
            return Err(EXIT_FILE);
        }
        let bytes = fs::read(name).map_err(|_| EXIT_FILE)?;
        if bytes.len() as u64 > paste::MAX_PICTURE {
            return Err(EXIT_FILE);
        }
        if !bytes.starts_with(kind.signature()) {
            return Err(EXIT_NOT_ITS_TYPE);
        }
        let full = std::env::current_dir().map_err(|_| EXIT_FILE)?.join(name);
        let (width, height, bgra) = decode(&full)?;
        let dib = dib(width, height, &bgra).ok_or(EXIT_TOO_LARGE)?;
        drop(bgra);
        let png = if kind == Kind::Png { Some(bytes.as_slice()) } else { None };
        if write(&dib, png) {
            Ok(())
        } else {
            Err(EXIT_NO_CLIPBOARD)
        }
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

    unsafe fn export(module: *mut c_void, name: &'static [u8]) -> Result<AnyFn, u8> {
        GetProcAddress(module as _, name.as_ptr()).ok_or(EXIT_UNREADABLE)
    }

    /// GDI+, from the system folder only (with what it loads).
    unsafe fn gdip() -> Result<Gdip, u8> {
        let module = LoadLibraryExW(wide("gdiplus.dll").as_ptr(), std::ptr::null_mut(), LOAD_LIBRARY_SEARCH_SYSTEM32);
        if module as usize == 0 {
            return Err(EXIT_UNREADABLE);
        }
        let module = module as *mut c_void;
        Ok(Gdip {
            startup: std::mem::transmute::<AnyFn, StartupFn>(export(module, b"GdiplusStartup\0")?),
            shutdown: std::mem::transmute::<AnyFn, ShutdownFn>(export(module, b"GdiplusShutdown\0")?),
            from_file: std::mem::transmute::<AnyFn, FromFileFn>(export(module, b"GdipCreateBitmapFromFile\0")?),
            width: std::mem::transmute::<AnyFn, SizeFn>(export(module, b"GdipGetImageWidth\0")?),
            height: std::mem::transmute::<AnyFn, SizeFn>(export(module, b"GdipGetImageHeight\0")?),
            lock: std::mem::transmute::<AnyFn, LockFn>(export(module, b"GdipBitmapLockBits\0")?),
            unlock: std::mem::transmute::<AnyFn, UnlockFn>(export(module, b"GdipBitmapUnlockBits\0")?),
            dispose: std::mem::transmute::<AnyFn, DisposeFn>(export(module, b"GdipDisposeImage\0")?),
        })
    }

    /// The picture at `path`: its width, its height and its pixels as BGRA
    /// rows from the top.
    fn decode(path: &Path) -> Result<(u32, u32, Vec<u8>), u8> {
        unsafe {
            let g = gdip()?;
            let input = StartupInput { version: 1, debug_event_callback: 0, suppress_background_thread: 0, suppress_external_codecs: 1 };
            let mut token: usize = 0;
            if (g.startup)(&mut token, &input, std::ptr::null_mut()) != OK {
                return Err(EXIT_UNREADABLE);
            }
            let name = wide(path);
            let mut image: *mut c_void = std::ptr::null_mut();
            let out = if (g.from_file)(name.as_ptr(), &mut image) != OK || image.is_null() {
                Err(EXIT_UNREADABLE)
            } else {
                let out = pixels(&g, image);
                (g.dispose)(image);
                out
            };
            (g.shutdown)(token);
            out
        }
    }

    unsafe fn pixels(g: &Gdip, image: *mut c_void) -> Result<(u32, u32, Vec<u8>), u8> {
        let (mut width, mut height) = (0u32, 0u32);
        if (g.width)(image, &mut width) != OK || (g.height)(image, &mut height) != OK || width == 0 || height == 0 {
            return Err(EXIT_UNREADABLE);
        }
        if !within_cap(width, height) {
            return Err(EXIT_TOO_LARGE);
        }
        // Within the cap, each side fits an i32.
        let rect = Rect { x: 0, y: 0, width: width as i32, height: height as i32 };
        let mut data: BitmapData = std::mem::zeroed();
        if (g.lock)(image, &rect, LOCK_READ, ARGB32, &mut data) != OK {
            return Err(EXIT_UNREADABLE);
        }
        let row = width as usize * 4;
        let whole = !data.scan0.is_null() && data.width == width && data.height == height && data.pixel_format == ARGB32 && data.stride.unsigned_abs() as usize >= row;
        let mut out = Vec::new();
        if whole {
            out.reserve_exact(row * height as usize);
            for y in 0..height as isize {
                let at = (data.scan0 as *const u8).offset(y * data.stride as isize);
                out.extend_from_slice(std::slice::from_raw_parts(at, row));
            }
        }
        (g.unlock)(image, &mut data);
        if whole {
            Ok((width, height, out))
        } else {
            Err(EXIT_UNREADABLE)
        }
    }

    /// Empty the clipboard and write CF_DIB, and `png` as the `PNG` format
    /// when given, from a message-only window of this mode's own. True when
    /// every format was written.
    fn write(dib: &[u8], png: Option<&[u8]>) -> bool {
        unsafe {
            let class = wide("STATIC");
            let window = CreateWindowExW(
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
            );
            if window as usize == 0 {
                return false;
            }
            let until = Instant::now() + OPEN_WAIT;
            let mut open = OpenClipboard(window) != 0;
            while !open && Instant::now() < until {
                std::thread::sleep(Duration::from_millis(20));
                open = OpenClipboard(window) != 0;
            }
            let mut ok = open && EmptyClipboard() != 0 && set(CF_DIB, dib);
            if ok {
                if let Some(bytes) = png {
                    let format = RegisterClipboardFormatW(wide("PNG").as_ptr());
                    ok = format != 0 && set(format, bytes);
                }
            }
            if open {
                CloseClipboard();
            }
            DestroyWindow(window);
            ok
        }
    }

    /// One format on the open clipboard. On success the memory is the
    /// system's; on a failure it stays this mode's, which ends at once.
    unsafe fn set(format: u32, bytes: &[u8]) -> bool {
        let memory = GlobalAlloc(GMEM_MOVEABLE as _, bytes.len());
        if memory as usize == 0 {
            return false;
        }
        let at = GlobalLock(memory) as *mut u8;
        if at.is_null() {
            return false;
        }
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), at, bytes.len());
        GlobalUnlock(memory);
        SetClipboardData(format, memory as _) as usize != 0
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
    fn each_status_has_its_own_reason() {
        let codes = [EXIT_USAGE, EXIT_FILE, EXIT_NOT_ITS_TYPE, EXIT_UNREADABLE, EXIT_TOO_LARGE, EXIT_NO_CLIPBOARD, 9];
        let reasons: Vec<String> = codes.iter().map(|&c| why(u32::from(c))).collect();
        for (i, r) in reasons.iter().enumerate() {
            assert!(!r.is_empty());
            assert!(!reasons[i + 1..].contains(r), "{r} twice");
        }
        assert!(why(9).contains('9'));
        assert_eq!(EXIT_PUT, 0);
        assert!(WAIT < crate::paste::REPLY_WITHIN, "the holder answers within its 10 s");
    }
}
