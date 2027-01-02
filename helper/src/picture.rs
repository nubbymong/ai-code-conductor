//! The session's picture, one request for every system (protocol section 15,
//! capability `picture`, from helper 0.5.0; lane MACP41, issue #813; ADR-032).
//! `file.put` and `file.stored` keep their form; on a holder that offers
//! `picture`, `file.stored` means "the picture is where this session's
//! assistant reads it". This file is the one place that knows what that means
//! on each system, in four steps:
//!
//! | step      | Mac                                | Windows (stage 4)                | Linux (stages 5 and 6)         |
//! |-----------|------------------------------------|----------------------------------|--------------------------------|
//! | `prepare` | nothing                            | nothing                          | programs: the two scripts; clipboard: the socket |
//! | `ready`   | the pasteboard look-up             | yes                              | yes                            |
//! | `turn`    | the lock on the run folder         | none needed                      | none needed                    |
//! | `deliver` | the writer, from an unnamed file   | `hostclip` puts the stored file, then it is removed | nothing: read from the store   |
//!
//! A Mac, from stage 4 of lane MACP41 Windows, and from stage 6 Linux offer
//! `picture` (`OFFERED`). Linux had its `prepare` from stage 5; from stage 6
//! the holder offers `picture` there, in the place it offered `wayland`, the
//! app writes no script of its own and sends `pictures` with each launch, and
//! the picture `file.put` brings stays in the session's `paste/` for the
//! scripts and the socket to read (`KEEPS`): a picture that does not begin as
//! its type is `wrong-type` and nothing is kept, and a session whose assistant
//! reads the clipboard itself (the socket serves a PNG only) refuses a JPEG
//! before a byte, `wrong-type`; `ready` answers `no-reader` with its why when
//! `prepare` could not give the session its pictures.
//!
//! The Linux part (stages 5 and 6). A launch whose assistant runs programs
//! (`programs`, `programs-path`) is given, in `bin` of the session's own
//! folder, the two scripts that stand in for `xclip` and `wl-paste`
//! (`standin_script`): byte for byte what the app's `files` script wrote
//! through 2.1.3-beta.41 (the app writes none now), pinned by
//! `fixtures/standin.json` on both sides. The folder and each
//! script are the owner's alone (0700); a folder that is not that, or a link
//! in its place, is `not-private`; a script's place that holds a folder, a
//! socket or another thing that is neither a plain file nor a link is left as
//! it is and is `in-the-way`; a plain file there that is not the script (other
//! bytes, another mode, an earlier release's helper path) or a link is
//! replaced by the new script, as the app's own script moved over either,
//! and nothing is written through a link; scripts already there with the
//! same bytes are found and left. A folder name the scripts cannot hold (a
//! quote, a backslash, a colon, a control character) makes nothing and is
//! `io`. `programs-path` puts `bin` first on the program's PATH whenever the
//! scripts are there, made or found, as the app's own launch does (a
//! session's id is its tab's, so a later holder meets the folder an earlier
//! one left). A launch whose assistant reads the clipboard itself is given
//! the session's data-control socket (`wayland.rs`), as one that asks for
//! `wayland` is.
//!
//! The Windows part. The picture is stored under its name in the session's
//! folder (`Upload::begin`), and when the hash and the first bytes are right
//! the holder starts itself as `__clipboard <name>` (`hostclip.rs`): the
//! writer, which reads the file and puts it on the clipboard of the holder's
//! own window station. The holder waits for it (`hostclip::WAIT`; a writer
//! still running then, or when the holder is ending, is ended and waited for),
//! and then removes the file whatever the writer answered
//! (`Upload::finish_removed`): a Windows session's folder is empty after
//! every picture. A holder killed while the writer reads leaves the file until
//! the session's folder is cleared (the next picture or the session's end).
//! Nothing here reads the picture; the holder starts the writer and counts it
//! (`WriterGuard`) so that its own end stops it.
//!
//! The Mac part. Nobody signed in at the Mac's desktop has no clipboard, and
//! the holder does not load the pasteboard service to make one (ADR-032, the
//! 2.1.3-beta.42 amendment): a look-up of the service in the holder's own bootstrap, before
//! any byte is asked for, says so (`signed-out`). The picture never has a
//! name: the upload's partial file is made in the session's own folder and
//! its name removed before the first byte, and the holder starts itself once
//! more as `__clipboard png|jpg <holder pid>` with that open file as its
//! input, a cleared environment and no terminal. Only that process loads
//! AppKit (and the Objective-C runtime), by their full system paths, at run
//! time; no crate and no link-time framework. It checks the size and the
//! first bytes itself, checks just before it writes that its parent is still
//! the holder that started it, then writes the bytes as `public.png` or
//! `public.jpeg`, for this computer only. What was copied there before is
//! replaced, as ruled.
//!
//! The turn. A Mac's clipboard is shared by every session of the account, so
//! the helper, not the app, keeps one picture at a time per account: an
//! exclusive, non-waiting lock on the helper's own run folder
//! (`/tmp/aicc-<uid>`, one per account, already checked private), opened by
//! its path at each turn and close-on-exec, so the writer never inherits it;
//! after the lock the path must still name the folder locked (a folder that
//! could not be opened, or that is not the one locked, is tried once more and
//! then answered `io`: never taken through the file). Only if macOS refuses a
//! lock on a folder, a file `picture.lock` in that folder, 0600, made once and
//! never removed, with the same checks, and the folder checked again after
//! its lock (`Lock`). The system
//! frees the lock when its holder ends, and the turn gives it back by name
//! (`LOCK_UN`) when it is let go, before the descriptor is closed, so a copy
//! of the descriptor in a child forked and not yet exec'd does not keep it.
//! It is taken at `file.put`, before any
//! byte (`busy` when not free); the session that holds it may take it again.
//! It ends (`Turn`): at once, when an upload is refused, fails or its link
//! closes before `file.stored`, `file.stored` that could not be written
//! included (the turn is settled after the answer is written, so a link cut
//! while the writer ran frees it when the writer has gone); when the app
//! sends `file.done` for the picture, from the connection that sent it; else
//! `TURN_AFTER_STORED` after `file.stored`; and when the holder ends. It is never freed while a writer
//! this holder started is alive: the writer is ended and waited for first
//! (`WriterGuard`), and a second put of the same session that fails gives
//! back the earlier end time, one that is stored starts a new one.
//!
//! Unsafe code: on a Mac only, the calls the writer cannot make otherwise:
//! the service look-up, loading the two libraries, and sending the
//! Objective-C messages. Each block holds one call or one short run of them
//! and says why it is sound (`// SAFETY:`); `tests/unsafe_notes.rs` keeps that so. Nothing here
//! unwraps anything that came from the wire.
#![allow(unsafe_code)]

use crate::frame::CODE_IO;
use crate::json::Value;
use crate::paste::Kind;
use crate::request::{Refusal, CODE_BAD_FIELD, CODE_BUSY, CODE_NO_READER, CODE_SIGNED_OUT, CODE_WRONG_TYPE, MAX_SAFE_INTEGER};
use std::path::Path;
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// The capability a holder offers when its system's picture part is complete.
pub const CAP: &str = "picture";
/// True on a system whose holder offers `picture` in this build: a Mac, from
/// stage 4 Windows and from stage 6 Linux.
pub const OFFERED: bool = cfg!(any(target_os = "linux", target_os = "macos", windows));
/// True where the stored picture stays for the session's reader to read it
/// where it is (Linux: the scripts and the socket read `paste/`): nothing is
/// delivered and nothing is removed after `file.stored`, until the next
/// picture or the session's end.
pub const KEEPS: bool = cfg!(target_os = "linux");
/// True where the picture never has a name on the disk and the holder keeps
/// the turn on a shared clipboard: a Mac. On Windows the picture is stored
/// under its name for the writer and removed once the writer has ended.
pub const UNNAMED: bool = cfg!(target_os = "macos");
/// The hidden mode's name (`main.rs`; askpass.rs HELPER_COMMANDS).
pub const COMMAND: &str = "__clipboard";
/// `file.done`, from the app: the picture's turn may end.
pub const DONE: &str = "file.done";
/// After `file.stored` the turn lasts this long unless `file.done` ends it.
pub const TURN_RELEASE: Duration = Duration::from_secs(30);
/// The same in a build with debug assertions, the one `cargo test` runs.
pub const TURN_TEST: Duration = Duration::from_secs(6);
/// The turn's length after `file.stored` in this build.
pub const TURN_AFTER_STORED: Duration = if cfg!(debug_assertions) { TURN_TEST } else { TURN_RELEASE };
/// How long the holder waits for the writer in the build the installers
/// carry: within the 10 s in which it answers `file.stored`
/// (`paste::REPLY_WITHIN`).
pub const WRITER_WAIT_RELEASE: Duration = Duration::from_secs(8);
/// The same in a build with debug assertions, so a test can wait one out.
pub const WRITER_WAIT_TEST: Duration = Duration::from_secs(3);
/// How long the holder waits for the writer in this build.
pub const WRITER_WAIT: Duration = if cfg!(debug_assertions) { WRITER_WAIT_TEST } else { WRITER_WAIT_RELEASE };
/// The file in the run folder the turn falls back to, when a lock on the
/// folder is refused.
pub const LOCK_FILE: &str = "picture.lock";

pub const EXIT_PUT: u8 = 0;
pub const EXIT_USAGE: u8 = 2;
pub const EXIT_FILE: u8 = 3;
pub const EXIT_NOT_ITS_TYPE: u8 = 4;
pub const EXIT_NO_APPKIT: u8 = 5;
pub const EXIT_NO_PASTEBOARD: u8 = 7;
pub const EXIT_HOLDER_GONE: u8 = 8;
pub const EXIT_REFUSED: u8 = 9;

/// How the session's assistant reads a picture (the launch's `pictures`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reader {
    /// It runs clipboard programs (Claude Code).
    Programs,
    /// The same, and this launch runs no shell text, so the holder itself
    /// puts `bin` first on the program's PATH.
    ProgramsPath,
    /// It reads the system's clipboard itself (Codex).
    Clipboard,
}

impl Reader {
    /// The word a launch carries.
    pub fn word(self) -> &'static str {
        match self {
            Reader::Programs => "programs",
            Reader::ProgramsPath => "programs-path",
            Reader::Clipboard => "clipboard",
        }
    }

    /// The reader a launch's word names.
    pub fn from_word(word: &str) -> Option<Reader> {
        match word {
            "programs" => Some(Reader::Programs),
            "programs-path" => Some(Reader::ProgramsPath),
            "clipboard" => Some(Reader::Clipboard),
            _ => None,
        }
    }
}

/// Why a session could not be given pictures when it started: the closed
/// words `no-reader` carries (`why`), those of `wayland::Unavailable`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Why {
    PathTooLong,
    NotPrivate,
    InTheWay,
    Io,
}

impl Why {
    pub const ALL: [Why; 4] = [Why::PathTooLong, Why::NotPrivate, Why::InTheWay, Why::Io];

    pub fn word(self) -> &'static str {
        match self {
            Why::PathTooLong => "path-too-long",
            Why::NotPrivate => "not-private",
            Why::InTheWay => "in-the-way",
            Why::Io => "io",
        }
    }

    /// The reason a word names (`ok` and any other word name none).
    pub fn from_word(word: &str) -> Option<Why> {
        Why::ALL.into_iter().find(|why| why.word() == word)
    }
}

#[cfg(target_os = "linux")]
impl From<crate::wayland::Unavailable> for Why {
    fn from(u: crate::wayland::Unavailable) -> Why {
        use crate::wayland::Unavailable;
        match u {
            Unavailable::PathTooLong => Why::PathTooLong,
            Unavailable::NotPrivate => Why::NotPrivate,
            Unavailable::InTheWay => Why::InTheWay,
            Unavailable::Io => Why::Io,
        }
    }
}

fn refusal(code: &'static str, re: Option<u64>, text: &str, why: Option<&'static str>) -> Refusal {
    Refusal { code, re, text: text.to_string(), why }
}

// ── The four steps ──────────────────────────────────────────────────────────

/// At launch: what this system makes for the session's reader, and why it
/// could not (the closed words `no-reader` carries). A Mac and Windows make
/// nothing here (a Windows holder serves the clipboard when it delivers). On
/// Linux (lane MACP41, stages 5 and 6; the holder writes the scripts, the app
/// none) a launch whose assistant runs programs (`programs`,
/// `programs-path`) is given the two stand-in scripts in `bin` of the
/// session's own folder (`prepare_with`), byte for byte what the app's
/// `files` script wrote through 2.1.3-beta.41; a launch with no reader is given nothing, and one
/// whose assistant reads the clipboard itself (`clipboard`) is given its
/// socket by the launch (serve.rs), not here. `store` is the holder's own
/// store, `sid` its session, and `env` the launch's environment, which
/// `programs-path` may change (`PATH`).
pub fn prepare(reader: Option<Reader>, store: Option<&Path>, sid: &str, env: &mut Vec<(String, String)>) -> Option<Why> {
    #[cfg(target_os = "linux")]
    {
        if !matches!(reader, Some(Reader::Programs | Reader::ProgramsPath)) {
            return None;
        }
        let Some(store) = store else {
            return Some(Why::Io);
        };
        let helper = match std::env::current_exe().map_err(|_| Why::Io).and_then(|exe| helper_spelling(store, &exe)) {
            Ok(helper) => helper,
            Err(why) => return Some(why),
        };
        let search = std::env::var_os("PATH");
        prepare_with(reader, &Place { store, sid, helper: &helper, search: search.as_deref() }, env)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (reader, store, sid, env);
        None
    }
}

// ── The Linux part: the stand-in's scripts (lane MACP41, stage 5) ───────────

/// The two programs Claude Code runs to read a picture, by the names it runs
/// them as.
pub const STAND_IN_TOOLS: [&str; 2] = ["xclip", "wl-paste"];
/// The folder of the session's own folder that holds the two scripts.
pub const STAND_IN_FOLDER: &str = "bin";

/// The text of the script that stands in for `tool`: two lines that run the
/// helper's own `clip` mode with the session's store and the real tool's path
/// when there is one. The bytes the app's `files` script wrote until
/// 2.1.3-beta.41 (a session kept from before has scripts of them), pinned by
/// `fixtures/standin.json`. Every text is single-quoted, so
/// `standin_text_refused` keeps out what a quote cannot hold.
pub fn standin_script(helper: &str, store: &str, sid: &str, tool: &str, real: Option<&str>) -> String {
    let real = real.map(|path| format!(" --real '{path}'")).unwrap_or_default();
    format!("#!/bin/sh\nexec '{helper}' clip --store '{store}' --session '{sid}' --as {tool}{real} -- \"$@\"\n")
}

/// True for a text the scripts cannot hold, or that cannot go on a program's
/// PATH: a single quote, a backslash, a colon (PATH's separator), or an ASCII
/// control character (a newline included). The app sends the session's `bin`
/// to its launch only for a folder with none of them (`session.ts`,
/// `pictureBinFolder`); a space, a leading dash, a double
/// quote, `$`, a backtick and a glob character are held by the quotes.
pub fn standin_text_refused(text: &str) -> bool {
    text.chars().any(|c| matches!(c, '\'' | '\\' | ':') || c.is_ascii_control())
}

/// Where the holder makes a session's stand-in, and what it names.
#[derive(Debug, Clone, Copy)]
pub struct Place<'a> {
    /// The holder's store (`<device folder>/store`): the session's own folder
    /// is `sessions/<sid>` beside it.
    pub store: &'a Path,
    /// The session's id.
    pub sid: &'a str,
    /// The helper file the scripts run, as its folder spells it.
    pub helper: &'a Path,
    /// The search path the real tools are looked for on (the holder's own).
    pub search: Option<&'a std::ffi::OsStr>,
}

/// The testable core of `prepare` on Linux: the scripts for `reader` made
/// at `at`, or the reason they could not be. `programs-path` also puts `bin`
/// first on `env`'s `PATH` once the scripts are there, made or found: the
/// folder is checked as private and the user's own, and a session's id is its
/// tab's, so a later holder meets the folder an earlier one left. When the
/// scripts could not be made the `PATH` is left as the launch gave it. Names
/// the scripts cannot hold are refused before anything is made. Nothing on
/// another system, and nothing for `clipboard` or no reader.
pub fn prepare_with(reader: Option<Reader>, at: &Place<'_>, env: &mut Vec<(String, String)>) -> Option<Why> {
    #[cfg(target_os = "linux")]
    {
        let first = match reader {
            Some(Reader::Programs) => false,
            Some(Reader::ProgramsPath) => true,
            Some(Reader::Clipboard) | None => return None,
        };
        match stand_in::make(at) {
            Ok(bin) => {
                if first {
                    stand_in::path_first(env, &bin);
                }
                None
            }
            Err(why) => Some(why),
        }
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (reader, at, env);
        None
    }
}

/// How the scripts name the helper: the path the app spells for it
/// (`<device folder>/helper/<release>/aicc-helper`, from its own home, which
/// may reach the file through a link) when that names the same file as `exe`,
/// else `exe`'s real path. A file that cannot be resolved (one deleted while
/// it runs) is `io`: its scripts could not run it.
#[cfg(target_os = "linux")]
pub fn helper_spelling(store: &Path, exe: &Path) -> Result<std::path::PathBuf, Why> {
    let real = std::fs::canonicalize(exe).map_err(|_| Why::Io)?;
    if let (Some(device), Some(release), Some(name)) = (store.parent(), real.parent().and_then(Path::file_name), real.file_name()) {
        let candidate = device.join("helper").join(release).join(name);
        if std::fs::canonicalize(&candidate).ok().as_deref() == Some(real.as_path()) {
            return Ok(candidate);
        }
    }
    Ok(real)
}

#[cfg(target_os = "linux")]
mod stand_in {
    use super::{standin_script, standin_text_refused, Place, Why, STAND_IN_FOLDER, STAND_IN_TOOLS};
    use std::ffi::OsStr;
    use std::fs::{self, DirBuilder, OpenOptions};
    use std::io::{self, Read, Write};
    use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt};
    use std::path::Path;

    /// The mode of `bin` and of each script: the owner's alone.
    const MODE: u32 = 0o700;

    /// What is at a script's place.
    enum Seen {
        /// Nothing.
        Missing,
        /// A plain file that is the script: the same bytes, this user's, the owner's mode.
        Same,
        /// A plain file that is not, or a link: the new script's rename replaces it, as the app's own script did through 2.1.3-beta.41.
        Replace,
        /// A folder, a socket, a pipe or a device: left as it is.
        Blocked,
    }

    /// The session's `bin` and its two scripts; the folder's path, as it goes
    /// on a PATH, when both are there. Names the scripts cannot hold are
    /// refused first (`io`: the closed set has no word of its own, and the app
    /// is not changed by this stage). The session's own folder and its
    /// `sessions` folder are made private as any picture's are
    /// (`paste::prepare_session`); `bin` is made 0700, or found as a real
    /// folder of this user's at exactly that mode, else `not-private`. Both
    /// places are looked at before either is written or replaced: a folder, a
    /// socket or another thing that is neither a plain file nor a link is left
    /// as it is and the answer is `in-the-way`, with nothing written; the same
    /// bytes are left alone; a plain file with other bytes, another mode or
    /// owner, or a link, is replaced by the staged rename (never written
    /// through), and a missing script is written beside the ones found.
    pub fn make(at: &Place<'_>) -> Result<String, Why> {
        let helper = at.helper.to_str().ok_or(Why::Io)?;
        let store = at.store.to_str().ok_or(Why::Io)?;
        let session = crate::clip::session_folder(at.store, at.sid).ok_or(Why::Io)?;
        let bin = session.join(STAND_IN_FOLDER);
        let bin_text = bin.to_str().ok_or(Why::Io)?;
        if [helper, store, bin_text, at.sid].into_iter().any(standin_text_refused) {
            return Err(Why::Io);
        }
        let scripts: Vec<(&str, String)> = STAND_IN_TOOLS.iter().map(|tool| (*tool, standin_script(helper, store, at.sid, tool, real_tool(tool, at.search, &bin).as_deref()))).collect();
        // A folder made under another thread's umask would be 0600, and a
        // file in it as well: nothing is made while one is in force.
        let _steady = crate::umask::steady();
        crate::paste::prepare_session(&session).map_err(|e| if e.kind() == io::ErrorKind::PermissionDenied { Why::NotPrivate } else { Why::Io })?;
        make_bin(&bin)?;
        let mut to_write = Vec::new();
        for (tool, text) in &scripts {
            match look(&bin.join(tool), text)? {
                Seen::Same => {}
                Seen::Missing | Seen::Replace => to_write.push((*tool, text.as_str())),
                Seen::Blocked => return Err(Why::InTheWay),
            }
        }
        for (tool, text) in to_write {
            write_new(&bin, tool, text)?;
        }
        Ok(bin_text.to_string())
    }

    /// `bin` first on the launch's `PATH`: an empty or missing one gets the
    /// folder alone, never a trailing colon (that would put the working
    /// folder on the path), as the app's wrapper does.
    pub fn path_first(env: &mut Vec<(String, String)>, bin: &str) {
        match env.iter_mut().find(|(name, _)| name == "PATH") {
            Some((_, value)) if !value.is_empty() => *value = format!("{bin}:{value}"),
            Some((_, value)) => *value = bin.to_string(),
            None => env.push(("PATH".to_string(), bin.to_string())),
        }
    }

    /// The real `tool`: what the app's `files` script found (through 2.1.3-beta.41) with
    /// `command -v`, here on the holder's own search path: the first plain
    /// file with an execute bit in an absolute entry. None when there is
    /// none, when it is one of the scripts, or when its path cannot be
    /// quoted (not UTF-8, a single quote, a backslash, a control character):
    /// the script then names no real tool.
    fn real_tool(tool: &str, search: Option<&OsStr>, bin: &Path) -> Option<String> {
        let found = std::env::split_paths(search?).filter(|dir| dir.is_absolute()).map(|dir| dir.join(tool)).find(|path| fs::metadata(path).is_ok_and(|md| md.is_file() && md.mode() & 0o111 != 0))?;
        if found.starts_with(bin) {
            return None;
        }
        let text = found.to_str()?;
        if text.chars().any(|c| matches!(c, '\'' | '\\') || c.is_ascii_control()) {
            return None;
        }
        Some(text.to_string())
    }

    /// True for a real folder of this user's with exactly the owner's mode.
    fn private_folder(md: &fs::Metadata) -> bool {
        md.file_type().is_dir() && md.uid() == crate::store::euid() && md.mode() & 0o7777 == MODE
    }

    /// `bin`, made 0700 when it is not there, or found private; else
    /// `not-private`: a link, a file, another user's, any other mode. A link
    /// is never followed.
    fn make_bin(bin: &Path) -> Result<(), Why> {
        let looked = || match fs::symlink_metadata(bin) {
            Ok(md) if private_folder(&md) => Ok(()),
            Ok(_) => Err(Why::NotPrivate),
            Err(_) => Err(Why::Io),
        };
        match fs::symlink_metadata(bin) {
            Ok(_) => looked(),
            Err(e) if e.kind() == io::ErrorKind::NotFound => match DirBuilder::new().mode(MODE).create(bin) {
                Ok(()) => {
                    fs::set_permissions(bin, fs::Permissions::from_mode(MODE)).map_err(|_| Why::Io)?;
                    looked()
                }
                // Made meanwhile: found, and checked as any other.
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => looked(),
                Err(_) => Err(Why::Io),
            },
            Err(_) => Err(Why::Io),
        }
    }

    /// What is at `path`: nothing; a plain file that is the script (same
    /// bytes, owner and mode); a plain file that is not, or a link, which the
    /// script's rename replaces; or anything else (a folder, a socket, a pipe,
    /// a device), which is left. The place is looked at without following a
    /// link; a file is then opened without following one and without waiting
    /// on a pipe, and read no further than the script's length.
    fn look(path: &Path, want: &str) -> Result<Seen, Why> {
        let md = match fs::symlink_metadata(path) {
            Ok(md) => md,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Seen::Missing),
            // Not looked at: not replaced either.
            Err(_) => return Ok(Seen::Blocked),
        };
        if md.file_type().is_symlink() {
            return Ok(Seen::Replace);
        }
        if !md.file_type().is_file() {
            return Ok(Seen::Blocked);
        }
        let file = match OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK).open(path) {
            Ok(file) => file,
            // A file this user cannot read, or one swapped for a link since the look above: replaced.
            Err(_) => return Ok(Seen::Replace),
        };
        let md = file.metadata().map_err(|_| Why::Io)?;
        if !md.file_type().is_file() {
            // Swapped for a pipe or a folder since the look above.
            return Ok(Seen::Blocked);
        }
        if md.uid() != crate::store::euid() || md.mode() & 0o7777 != MODE || md.len() != want.len() as u64 {
            return Ok(Seen::Replace);
        }
        let mut have = Vec::with_capacity(want.len());
        file.take(want.len() as u64 + 1).read_to_end(&mut have).map_err(|_| Why::Io)?;
        Ok(if have == want.as_bytes() { Seen::Same } else { Seen::Replace })
    }

    /// A script made where there is none, or over a file or a link that is
    /// not the script: written to a name of its own in `bin` (made new, 0700,
    /// never through a link), closed, then put in its place by a rename (which
    /// replaces a link itself, never what it points to), so a program that runs
    /// it never finds half of it and no file open for writing is run.
    fn write_new(bin: &Path, tool: &str, text: &str) -> Result<(), Why> {
        let staging = bin.join(format!(".t.{tool}"));
        match fs::remove_file(&staging) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return Err(Why::Io),
        }
        let written = (|| -> io::Result<()> {
            let mut file = OpenOptions::new().write(true).create_new(true).mode(MODE).custom_flags(libc::O_NOFOLLOW).open(&staging)?;
            file.write_all(text.as_bytes())?;
            file.set_permissions(fs::Permissions::from_mode(MODE))
        })();
        if written.and_then(|()| fs::rename(&staging, bin.join(tool))).is_err() {
            let _ = fs::remove_file(&staging);
            return Err(Why::Io);
        }
        Ok(())
    }
}

/// Before a byte is asked for: the answer to `file.put` `re` when it cannot
/// go ahead. `prepared` is what `prepare` said at launch.
pub fn ready(re: Option<u64>, prepared: Option<Why>) -> Result<(), Refusal> {
    if let Some(why) = prepared {
        return Err(refusal(CODE_NO_READER, re, "this session could not be given pictures when it started", Some(why.word())));
    }
    if !desktop() {
        return Err(refusal(CODE_SIGNED_OUT, re, "nobody is signed in at this machine's desktop, so there is no clipboard to put a picture on", None));
    }
    Ok(())
}

/// True when this machine has a clipboard for the account: on a Mac, the
/// pasteboard service answers in the holder's own bootstrap; elsewhere the
/// system's part decides for itself.
pub fn desktop() -> bool {
    #[cfg(target_os = "macos")]
    {
        mac::pasteboard_answers()
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

/// What the writer's end says, for the answer to the picture.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Delivery {
    SignedOut,
    WrongType,
    Failed(&'static str),
}

impl Delivery {
    /// The answer to `file.put` `re`: a closed code, and fixed text for a log.
    pub fn refusal(&self, re: Option<u64>) -> Refusal {
        match self {
            Delivery::SignedOut => refusal(CODE_SIGNED_OUT, re, "nobody is signed in at this machine's desktop, so there is no clipboard to put a picture on", None),
            Delivery::WrongType => refusal(CODE_WRONG_TYPE, re, "the bytes do not begin as a picture of the type named", None),
            Delivery::Failed(text) => refusal(CODE_IO, re, text, None),
        }
    }
}

/// The answer for a writer that did not put the picture: `io` with the fixed
/// `text`, unless nobody is signed in at the desktop any more (`desktop_now`
/// looks the pasteboard service up again, once), which is `signed-out`: a
/// sign-out between the look-up and the write, or a writer that hung because
/// the service went away, is the same state as none at the start, and the tab
/// should say so, not "try again".
fn failed(text: &'static str, desktop_now: impl FnOnce() -> bool) -> Delivery {
    if desktop_now() {
        Delivery::Failed(text)
    } else {
        Delivery::SignedOut
    }
}

/// The answer for the end of the writer, from its exit code (`None` when a
/// signal ended it): a success, a picture that is not its type, or no
/// pasteboard for the account, as the writer says; any other end is read
/// again (`failed`): `io` with the fixed text of its code, or `signed-out`.
pub fn delivery_for(code: Option<i32>, desktop_now: impl FnOnce() -> bool) -> Result<(), Delivery> {
    let text = match code {
        Some(c) if c == i32::from(EXIT_PUT) => return Ok(()),
        Some(c) if c == i32::from(EXIT_NOT_ITS_TYPE) => return Err(Delivery::WrongType),
        Some(c) if c == i32::from(EXIT_NO_PASTEBOARD) => return Err(Delivery::SignedOut),
        Some(c) if c == i32::from(EXIT_HOLDER_GONE) => "the clipboard mode found its holder gone",
        Some(c) if c == i32::from(EXIT_NO_APPKIT) => "the clipboard mode could not load the system's pasteboard code",
        Some(c) if c == i32::from(EXIT_REFUSED) => "the pasteboard refused the picture",
        _ => "the clipboard mode did not put the picture",
    };
    Err(failed(text, desktop_now))
}

/// What Windows does with a stored file whose hash and first bytes are right
/// (`Upload::finish_removed`): the writer (`hostclip`) reads it by its name
/// and puts it on the clipboard of the holder's window station, and is over
/// when this returns, ended and waited for if it was not. `guard` says that a
/// writer is alive, so the holder's own end stops it. Not on any other
/// system: a Mac's file is unnamed (`deliver`), and Linux's assistant reads
/// the file from the store.
pub fn deliver_stored(path: &std::path::Path, guard: &WriterGuard) -> Result<(), Delivery> {
    #[cfg(windows)]
    {
        crate::hostclip::put(path, guard).map_err(crate::hostclip::Failed::delivery)
    }
    #[cfg(not(windows))]
    {
        let _ = (path, guard);
        Err(Delivery::Failed("this system has no writer for a stored picture"))
    }
}

/// Hand the open file `file` (read from its start) to the system's writer: a
/// Mac only, in this stage. `guard` says that a writer is alive, so the turn
/// is not freed meanwhile, and is how the holder's end stops it.
pub fn deliver(file: &std::fs::File, kind: Kind, guard: &WriterGuard) -> Result<(), Delivery> {
    #[cfg(target_os = "macos")]
    {
        mac::start_and_wait(file, kind, guard)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (file, kind, guard);
        Err(Delivery::Failed("this system has no writer for an unnamed picture"))
    }
}

/// The hidden mode `__clipboard png|jpg <holder pid> [<delay ms>]`: the
/// picture on its standard input, onto the pasteboard. Only on a Mac; on any
/// other system the mode is a usage error (`main.rs` does not dispatch it
/// there). The delay is read only by a build with debug assertions.
pub fn command(args: &[String]) -> ExitCode {
    #[cfg(target_os = "macos")]
    {
        mac::command(args)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = args;
        ExitCode::from(EXIT_USAGE)
    }
}

/// The debug-build delay (milliseconds) the holder passes the writer (a
/// Mac's, and Windows's: `hostclip.rs`), from its own environment, so a test
/// can hold a writer alive. None in a release build, whatever the
/// environment says.
pub fn debug_delay_ms() -> Option<u64> {
    if !cfg!(debug_assertions) {
        return None;
    }
    std::env::var("AICC_PICTURE_WRITER_DELAY_MS").ok().and_then(|v| v.parse::<u64>().ok()).filter(|&ms| ms <= 60_000)
}

// ── file.done ───────────────────────────────────────────────────────────────

/// Check a `file.done` `{t, put}`: exactly those fields, `put` the id of the
/// `file.put` it ends the turn of (an even whole number up to 2^53 - 1).
/// There is no answer to it.
pub fn parse_done(v: &Value) -> Result<u64, Refusal> {
    if !crate::request::keys_fit(v, &["t", "put"], &[]) {
        return Err(refusal(CODE_BAD_FIELD, None, "a field is unknown, missing or given twice", None));
    }
    match v.get("put").and_then(Value::as_u64) {
        Some(put) if put % 2 == 0 && put <= MAX_SAFE_INTEGER => Ok(put),
        _ => Err(refusal(CODE_BAD_FIELD, None, "put must be the id of a file.put: an even whole number up to 2^53 - 1", None)),
    }
}

// ── The lock ────────────────────────────────────────────────────────────────

/// Which of the two places a lock was taken in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LockKind {
    /// On the run folder itself.
    Folder,
    /// On `picture.lock` in it (macOS refused a lock on the folder).
    File,
}

/// Why a lock was not taken. (Only a system with a lock to take makes either.)
#[derive(Debug)]
#[cfg_attr(not(unix), allow(dead_code))]
enum Grab {
    Busy,
    Io,
}

#[cfg(unix)]
mod flock {
    use super::{Grab, LockKind, LOCK_FILE};
    use std::fs::{self, File, OpenOptions, TryLockError};
    use std::io;
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    use std::path::Path;

    /// A held lock; the system frees it when this is dropped or the process ends.
    pub struct Lock {
        _file: File,
        pub kind: LockKind,
    }

    impl Drop for Lock {
        /// The lock is given back by name, before the descriptor is closed.
        /// The system ties it to the open file description, not to this
        /// descriptor: a child forked by another thread of the holder (a
        /// session start) carries a copy of the descriptor until its exec, and
        /// closing this one alone would leave the turn locked until then, after
        /// `held()` had already said false. `LOCK_UN` on any descriptor of the
        /// description frees it for every copy at once, so the turn is free
        /// when the lock is gone from the state, and the next `take` has it.
        fn drop(&mut self) {
            let _ = self._file.unlock();
        }
    }

    #[cfg(test)]
    impl Lock {
        /// A second descriptor on the open file description that holds the
        /// lock: what a child forked by another thread of this process
        /// carries between its fork and its exec (the descriptor is
        /// close-on-exec, so only until the exec).
        pub(super) fn copy_as_a_forked_child_holds_it(&self) -> io::Result<File> {
            self._file.try_clone()
        }
    }

    /// How many times the folder is tried when it could not be opened or is
    /// not the one that was locked.
    const FOLDER_TRIES: usize = 2;

    /// Why a lock on the folder was not taken.
    enum Miss {
        /// Another holds it.
        Busy,
        /// The system refuses a lock on a folder (an error of the lock call
        /// itself): the one case in which the file `picture.lock` takes its place.
        Refused,
        /// The folder could not be opened, or the path no longer names the
        /// folder that was locked (another was put in its place): no refusal
        /// of the system's, so never a reason to take the file.
        Changed,
    }

    /// True when `file` is the folder `dir` names now (never a link, and not
    /// another folder put at the path since it was opened).
    fn names_same(dir: &Path, file: &File) -> io::Result<bool> {
        let by_path = fs::symlink_metadata(dir)?;
        let by_file = file.metadata()?;
        Ok(by_path.file_type().is_dir() && by_path.dev() == by_file.dev() && by_path.ino() == by_file.ino())
    }

    /// The folder `dir` opened by its path, never through a link, close-on-exec
    /// (std's own default).
    fn open_folder(dir: &Path) -> io::Result<File> {
        OpenOptions::new().read(true).custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW).open(dir)
    }

    /// A lock on the folder `dir`: exclusive and non-waiting.
    fn on_folder(dir: &Path, between: &dyn Fn(&File)) -> Result<Lock, Miss> {
        let file = open_folder(dir).map_err(|_| Miss::Changed)?;
        match file.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => return Err(Miss::Busy),
            Err(TryLockError::Error(_)) => return Err(Miss::Refused),
        }
        // A `Lock` from here on: a refusal below gives it back by name too.
        let lock = Lock { _file: file, kind: LockKind::Folder };
        between(&lock._file);
        match names_same(dir, &lock._file) {
            Ok(true) => Ok(lock),
            Ok(false) | Err(_) => Err(Miss::Changed),
        }
    }

    /// A lock on `picture.lock` in `dir`: made once with mode 0600, never
    /// removed, never opened through a link, a plain file of this user's own
    /// open to nobody else, checked again by its open handle after the lock.
    /// The folder is held open from before the file is made, a real folder of
    /// this user's own open to nobody else, and after the lock the path must
    /// still name it: a folder (or a link) put in its place meanwhile is refused.
    fn on_file(dir: &Path, between: &dyn Fn(&File)) -> Result<Lock, Grab> {
        let folder = open_folder(dir).map_err(|_| Grab::Io)?;
        let folder_md = folder.metadata().map_err(|_| Grab::Io)?;
        if folder_md.uid() != crate::store::euid() || folder_md.mode() & 0o077 != 0 {
            return Err(Grab::Io);
        }
        let path = dir.join(LOCK_FILE);
        let file = OpenOptions::new().read(true).write(true).create(true).mode(0o600).custom_flags(libc::O_NOFOLLOW).open(&path).map_err(|_| Grab::Io)?;
        let md = file.metadata().map_err(|_| Grab::Io)?;
        if !md.is_file() || md.uid() != crate::store::euid() || md.mode() & 0o077 != 0 {
            return Err(Grab::Io);
        }
        match file.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => return Err(Grab::Busy),
            Err(TryLockError::Error(_)) => return Err(Grab::Io),
        }
        // A `Lock` from here on: a refusal below gives it back by name too.
        let lock = Lock { _file: file, kind: LockKind::File };
        between(&lock._file);
        // The path must still name the folder opened above, and in it the file locked.
        if !matches!(names_same(dir, &folder), Ok(true)) {
            return Err(Grab::Io);
        }
        let by_path = fs::symlink_metadata(&path).map_err(|_| Grab::Io)?;
        if !by_path.file_type().is_file() || by_path.dev() != md.dev() || by_path.ino() != md.ino() {
            return Err(Grab::Io);
        }
        Ok(lock)
    }

    /// How a turn takes its lock.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum How {
        /// The folder, and the file when the system refuses a lock on a folder.
        Auto,
        /// The file only, so a test can run the fallback where the folder works.
        FileOnly,
    }

    /// The lock in `dir`, a run folder. `Busy` when another holds it.
    pub(super) fn take(dir: &Path, how: How) -> Result<Lock, Grab> {
        take_with(dir, how, &|_| {})
    }

    /// `take`, with `between` run each time right after a lock is taken and
    /// before the check that the path still names what was locked, handed
    /// what was locked: a test puts another folder, or a link, in the
    /// folder's place there.
    pub(super) fn take_with(dir: &Path, how: How, between: &dyn Fn(&File)) -> Result<Lock, Grab> {
        if how == How::Auto {
            // Only the system's own refusal of a lock on a folder sends the
            // turn to the file: a lock on the file does not exclude one on the
            // folder, so a holder that fell back for any other reason could
            // hold the turn beside one that holds the folder. A folder that
            // could not be opened, or changed under its lock, is tried once
            // more, and then answered `io`.
            for _ in 0..FOLDER_TRIES {
                crate::transport::check_dir(dir).map_err(|_| Grab::Io)?;
                match on_folder(dir, between) {
                    Ok(lock) => return Ok(lock),
                    Err(Miss::Busy) => return Err(Grab::Busy),
                    Err(Miss::Refused) => return on_file(dir, between),
                    Err(Miss::Changed) => {}
                }
            }
            return Err(Grab::Io);
        }
        crate::transport::check_dir(dir).map_err(|_| Grab::Io)?;
        on_file(dir, between)
    }
}

#[cfg(not(unix))]
mod flock {
    use super::{Grab, LockKind};
    use std::path::Path;

    /// No lock on a system that offers no unnamed picture (Windows keeps its
    /// own clipboard per logon).
    pub struct Lock {
        pub kind: LockKind,
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum How {
        Auto,
        FileOnly,
    }

    pub(super) fn take(_dir: &Path, _how: How) -> Result<Lock, Grab> {
        Ok(Lock { kind: LockKind::Folder })
    }
}

pub use flock::How;
use flock::Lock;

// ── The turn ────────────────────────────────────────────────────────────────

/// The picture a turn was last stored for: its connection and `file.put` id.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Owner {
    conn: u64,
    put: u64,
}

struct State {
    lock: Option<Lock>,
    /// While an upload of this session holds the turn open, no end is set.
    open: bool,
    /// When the turn lapses by itself: after `file.stored`.
    end: Option<Instant>,
    owner: Option<Owner>,
    /// Writers this holder started and that have not ended yet.
    writers: u32,
}

/// The one picture at a time of the account's clipboard (see the module
/// notes). Every time-dependent step takes `now`, so a test passes a clock.
pub struct Turn {
    dir: std::path::PathBuf,
    how: How,
    state: Mutex<State>,
    /// Set once the holder ends: every writer is told to stop.
    stop: AtomicBool,
}

fn locked<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Turn {
    /// A turn kept by a lock in `dir`, the account's run folder.
    pub fn new(dir: std::path::PathBuf) -> Arc<Turn> {
        Turn::with(dir, How::Auto)
    }

    /// As `new`, with the way the lock is taken named.
    pub fn with(dir: std::path::PathBuf, how: How) -> Arc<Turn> {
        Arc::new(Turn { dir, how, state: Mutex::new(State { lock: None, open: false, end: None, owner: None, writers: 0 }), stop: AtomicBool::new(false) })
    }

    /// Take the turn for the picture `put` that `conn` is sending, at `file.put`
    /// and before a byte. `busy` when another holder (or another turn
    /// of this account) holds it; the same session may take it again. The
    /// ticket ends the turn when it is dropped before `Ticket::stored`.
    pub fn take(self: &Arc<Turn>, conn: u64, put: u64) -> Result<Ticket, Refusal> {
        let re = Some(put);
        let mut st = locked(&self.state);
        if st.open {
            return Err(refusal(CODE_BUSY, re, "a picture is being sent in this session already: one at a time", None));
        }
        let earlier = st.end;
        if st.lock.is_none() {
            match flock::take(&self.dir, self.how) {
                Ok(lock) => st.lock = Some(lock),
                Err(Grab::Busy) => return Err(refusal(CODE_BUSY, re, "another picture is being taken on this machine's clipboard", None)),
                Err(Grab::Io) => return Err(refusal(CODE_IO, re, "the picture turn could not be taken", None)),
            }
        }
        st.open = true;
        st.end = None;
        drop(st);
        Ok(Ticket { turn: Arc::clone(self), conn, put, earlier, settled: false })
    }

    /// The upload `conn` sent is stored: the turn lasts `TURN_AFTER_STORED`
    /// from `now` unless `done` ends it.
    fn stored(&self, conn: u64, put: u64, now: Instant) {
        let mut st = locked(&self.state);
        st.open = false;
        st.owner = Some(Owner { conn, put });
        st.end = Some(now + TURN_AFTER_STORED);
    }

    /// The upload ended any other way: the earlier end time comes back (the
    /// turn was held already), or, with none, the turn is freed. Not
    /// freed while a writer is alive (a later `tick` does it).
    fn failed(&self, earlier: Option<Instant>, now: Instant) {
        let mut st = locked(&self.state);
        st.open = false;
        st.end = earlier;
        if st.end.is_none() {
            st.owner = None;
        }
        Self::free_if_due(&mut st, now);
    }

    /// Free the lock when no upload holds it open, no writer is alive, and
    /// either nothing set an end or the end has come.
    fn free_if_due(st: &mut State, now: Instant) {
        if st.open || st.writers > 0 || st.lock.is_none() {
            return;
        }
        let due = match st.end {
            None => true,
            Some(end) => now >= end,
        };
        if due {
            st.lock = None;
            st.end = None;
            st.owner = None;
        }
    }

    /// `file.done` for the picture `put`, from connection `conn`: only from
    /// the connection that sent it, only for the picture the turn was last
    /// stored for, and only once it is stored. True when it ended the turn.
    pub fn done(&self, conn: u64, put: u64, now: Instant) -> bool {
        let mut st = locked(&self.state);
        if st.open || st.owner != Some(Owner { conn, put }) {
            return false;
        }
        // At once: the end is now.
        st.end = Some(now);
        Self::free_if_due(&mut st, now);
        st.lock.is_none()
    }

    /// The clock's step: free a turn whose end has come.
    pub fn tick(&self, now: Instant) {
        let mut st = locked(&self.state);
        Self::free_if_due(&mut st, now);
    }

    /// True while the turn is held.
    pub fn held(&self) -> bool {
        locked(&self.state).lock.is_some()
    }

    /// Which place the lock is in, while held.
    pub fn lock_kind(&self) -> Option<LockKind> {
        locked(&self.state).lock.as_ref().map(|l| l.kind)
    }

    /// The lock's descriptor as a forked child holds it, while held (a test).
    #[cfg(all(test, unix))]
    fn lock_as_a_forked_child_holds_it(&self) -> Option<std::fs::File> {
        locked(&self.state).lock.as_ref().and_then(|l| l.copy_as_a_forked_child_holds_it().ok())
    }

    /// A writer this holder starts is alive while the guard is: the turn is
    /// not freed meanwhile.
    pub fn writer(self: &Arc<Turn>) -> WriterGuard {
        locked(&self.state).writers += 1;
        WriterGuard { turn: Arc::clone(self) }
    }

    /// The holder ends: every writer is told to stop, and this returns when
    /// none is alive, or after `wait`. Then, and only then, the process may exit.
    pub fn end_writers(&self, wait: Duration) {
        self.stop.store(true, Ordering::SeqCst);
        let until = Instant::now() + wait;
        while locked(&self.state).writers > 0 && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// Writers alive now (for a test).
    pub fn writers(&self) -> u32 {
        locked(&self.state).writers
    }
}

/// A turn taken for one upload. Dropped without `stored`, it ends the turn
/// (the earlier end time comes back if there was one).
pub struct Ticket {
    turn: Arc<Turn>,
    conn: u64,
    put: u64,
    earlier: Option<Instant>,
    settled: bool,
}

impl Ticket {
    /// The picture is stored and `file.stored` has been written to the app:
    /// the turn lasts `TURN_AFTER_STORED` from `now`.
    pub fn stored(mut self, now: Instant) {
        self.turn.stored(self.conn, self.put, now);
        self.settled = true;
    }

    /// The upload failed, or `file.stored` could not be written to the app:
    /// as a drop, with the clock named.
    pub fn failed(mut self, now: Instant) {
        self.turn.failed(self.earlier, now);
        self.settled = true;
    }

    /// The turn this ticket belongs to.
    pub fn turn(&self) -> &Arc<Turn> {
        &self.turn
    }
}

impl Drop for Ticket {
    fn drop(&mut self) {
        if !self.settled {
            self.turn.failed(self.earlier, Instant::now());
        }
    }
}

/// A writer is alive while this is held (`Turn::writer`).
pub struct WriterGuard {
    turn: Arc<Turn>,
}

impl WriterGuard {
    /// True once the holder is ending: the writer must be ended and waited for.
    pub fn stopping(&self) -> bool {
        self.turn.stop.load(Ordering::SeqCst)
    }
}

impl Drop for WriterGuard {
    /// The writer is gone: a turn that was waiting only for it is freed now.
    fn drop(&mut self) {
        let mut st = locked(&self.turn.state);
        st.writers = st.writers.saturating_sub(1);
        Turn::free_if_due(&mut st, Instant::now());
    }
}

// ── The Mac part ────────────────────────────────────────────────────────────

#[cfg(target_os = "macos")]
mod mac {
    use super::{Delivery, WriterGuard, EXIT_FILE, EXIT_HOLDER_GONE, EXIT_NOT_ITS_TYPE, EXIT_NO_APPKIT, EXIT_NO_PASTEBOARD, EXIT_PUT, EXIT_REFUSED, EXIT_USAGE, WRITER_WAIT};
    use crate::paste::{Kind, MAX_PICTURE};
    use std::ffi::{c_char, c_int, c_void, CString};
    use std::io::Read;
    use std::os::unix::process::parent_id;
    use std::process::{Command, ExitCode, Stdio};
    use std::time::{Duration, Instant};

    type Id = *mut c_void;
    type Sel = *mut c_void;

    extern "C" {
        static bootstrap_port: u32;
        fn bootstrap_look_up(bp: u32, name: *const c_char, port: *mut u32) -> c_int;
        static mach_task_self_: u32;
        fn mach_port_deallocate(task: u32, name: u32) -> c_int;
    }

    const APPKIT: &str = "/System/Library/Frameworks/AppKit.framework/AppKit";
    const OBJC: &str = "/usr/lib/libobjc.A.dylib";
    /// The pasteboard service every Mac desktop session has.
    const SERVICE: &str = "com.apple.pasteboard.1";

    /// The service to look up: the pasteboard's. A build with debug assertions
    /// reads another name from `AICC_PICTURE_LOOKUP`, so a test can stand in
    /// for an account with no desktop; a release build never does.
    fn service() -> String {
        if cfg!(debug_assertions) {
            if let Ok(name) = std::env::var("AICC_PICTURE_LOOKUP") {
                if !name.is_empty() && name.len() <= 128 {
                    return name;
                }
            }
        }
        SERVICE.to_string()
    }

    /// True when the pasteboard service answers in this process's own
    /// bootstrap: nobody has to be asked, and nothing is started. 0 is the
    /// system's answer for a desktop session; another status (1102 without
    /// one) is none. The port right the look-up returned is given back.
    pub fn pasteboard_answers() -> bool {
        let name = match CString::new(service()) {
            Ok(n) => n,
            Err(_) => return false,
        };
        let mut port: u32 = 0;
        // SAFETY: `bootstrap_port` is the process's bootstrap port, set by the
        // system at start and never written after; `name` is NUL-ended and
        // lives through the call, and `port` is a local the call may write.
        let status = unsafe { bootstrap_look_up(bootstrap_port, name.as_ptr(), &mut port) };
        if status == 0 && port != 0 {
            // SAFETY: `port` is the send right the look-up above returned,
            // given back once; `mach_task_self_` is this task's own port.
            unsafe { mach_port_deallocate(mach_task_self_, port) };
            return true;
        }
        false
    }

    /// The holder's side: the writer started with `file` as its input, waited
    /// for at most `WRITER_WAIT`, and ended and waited for if it is not done
    /// by then or the holder is ending. Nothing returns before the writer is gone.
    pub fn start_and_wait(file: &std::fs::File, kind: Kind, guard: &WriterGuard) -> Result<(), Delivery> {
        let exe = std::env::current_exe().map_err(|_| Delivery::Failed("this program's own path is not known"))?;
        let input = file.try_clone().map_err(|_| Delivery::Failed("the picture could not be handed to the clipboard mode"))?;
        let word = match kind {
            Kind::Png => "png",
            Kind::Jpeg => "jpg",
        };
        let mut cmd = Command::new(exe);
        cmd.arg(super::COMMAND).arg(word).arg(std::process::id().to_string());
        if let Some(ms) = super::debug_delay_ms() {
            cmd.arg(ms.to_string());
        }
        cmd.env_clear().stdin(Stdio::from(input)).stdout(Stdio::null()).stderr(Stdio::null());
        let mut child = cmd.spawn().map_err(|_| Delivery::Failed("the clipboard mode could not be started"))?;
        let started = Instant::now();
        let code = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status.code(),
                Ok(None) => {}
                Err(_) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(super::failed("the clipboard mode could not be waited for", pasteboard_answers));
                }
            }
            if guard.stopping() || started.elapsed() >= WRITER_WAIT {
                let _ = child.kill();
                let _ = child.wait();
                return Err(super::failed("the clipboard mode did not end in time", pasteboard_answers));
            }
            std::thread::sleep(Duration::from_millis(5));
        };
        super::delivery_for(code, pasteboard_answers)
    }

    /// The Objective-C runtime and AppKit, loaded by their full system paths,
    /// and the three calls the writer makes of them.
    struct Objc {
        get_class: unsafe extern "C" fn(*const c_char) -> Id,
        sel: unsafe extern "C" fn(*const c_char) -> Sel,
        send: *mut c_void,
    }

    fn c(s: &str) -> CString {
        // Only fixed names without a NUL are given here.
        CString::new(s).unwrap_or_default()
    }

    impl Objc {
        fn load() -> Option<Objc> {
            let objc = c(OBJC);
            let appkit = c(APPKIT);
            // SAFETY: `objc` is a NUL-ended path alive through the call.
            let lib = unsafe { libc::dlopen(objc.as_ptr(), libc::RTLD_NOW) };
            if lib.is_null() {
                return None;
            }
            // SAFETY: `appkit` is a NUL-ended path alive through the call.
            let kit = unsafe { libc::dlopen(appkit.as_ptr(), libc::RTLD_NOW) };
            if kit.is_null() {
                return None;
            }
            let (n_class, n_sel, n_send, n_push) = (c("objc_getClass"), c("sel_registerName"), c("objc_msgSend"), c("objc_autoreleasePoolPush"));
            // SAFETY: `lib` is the live handle above and each name is NUL-ended.
            let get_class = unsafe { libc::dlsym(lib, n_class.as_ptr()) };
            // SAFETY: as above.
            let sel = unsafe { libc::dlsym(lib, n_sel.as_ptr()) };
            // SAFETY: as above.
            let send = unsafe { libc::dlsym(lib, n_send.as_ptr()) };
            // SAFETY: as above.
            let push = unsafe { libc::dlsym(lib, n_push.as_ptr()) };
            if get_class.is_null() || sel.is_null() || send.is_null() || push.is_null() {
                return None;
            }
            // SAFETY: `push` is `objc_autoreleasePoolPush`, which takes nothing and
            // returns a pointer; the pool lives until this short-lived process ends.
            unsafe {
                let push: unsafe extern "C" fn() -> *mut c_void = std::mem::transmute(push);
                push();
            }
            // SAFETY: `get_class` and `sel` are `objc_getClass` and `sel_registerName`,
            // each taking one C string and returning a pointer, as the types say.
            let (get_class, sel) = unsafe { (std::mem::transmute::<*mut c_void, unsafe extern "C" fn(*const c_char) -> Id>(get_class), std::mem::transmute::<*mut c_void, unsafe extern "C" fn(*const c_char) -> Sel>(sel)) };
            Some(Objc { get_class, sel, send })
        }

        fn class(&self, name: &str) -> Id {
            let n = c(name);
            // SAFETY: `objc_getClass` is given a NUL-ended name alive through the call.
            unsafe { (self.get_class)(n.as_ptr()) }
        }

        fn selector(&self, name: &str) -> Sel {
            let n = c(name);
            // SAFETY: `sel_registerName` is given a NUL-ended name alive through the call.
            unsafe { (self.sel)(n.as_ptr()) }
        }

        /// `[o method]`, returning an object.
        fn id0(&self, o: Id, method: &str) -> Id {
            let s = self.selector(method);
            // SAFETY: `objc_msgSend` called as a function of one object and one
            // selector returning an object, which is how a method with no
            // argument and an object result is called; `o` is a live object or class.
            unsafe {
                let f: unsafe extern "C" fn(Id, Sel) -> Id = std::mem::transmute(self.send);
                f(o, s)
            }
        }

        /// `[o method: n]`, with an unsigned number, returning a number.
        fn int1(&self, o: Id, method: &str, n: usize) -> isize {
            let s = self.selector(method);
            // SAFETY: `objc_msgSend` called as a function of an object, a selector
            // and one unsigned number returning a number, as that method is declared.
            unsafe {
                let f: unsafe extern "C" fn(Id, Sel, usize) -> isize = std::mem::transmute(self.send);
                f(o, s, n)
            }
        }

        /// `[NSString stringWithUTF8String: s]`.
        fn string(&self, s: &str) -> Id {
            let text = c(s);
            let class = self.class("NSString");
            let sel = self.selector("stringWithUTF8String:");
            // SAFETY: `objc_msgSend` called as a function of a class, a selector and
            // a C string returning an object; `text` is NUL-ended and alive through the call.
            unsafe {
                let f: unsafe extern "C" fn(Id, Sel, *const c_char) -> Id = std::mem::transmute(self.send);
                f(class, sel, text.as_ptr())
            }
        }

        /// `[NSData dataWithBytes: bytes length: n]`: a copy of `bytes`.
        fn data(&self, bytes: &[u8]) -> Id {
            let class = self.class("NSData");
            let sel = self.selector("dataWithBytes:length:");
            // SAFETY: `objc_msgSend` called as a function of a class, a selector, a
            // pointer and a length returning an object; the pointer and length are
            // those of `bytes`, which is alive through the call, and the call copies.
            unsafe {
                let f: unsafe extern "C" fn(Id, Sel, *const u8, usize) -> Id = std::mem::transmute(self.send);
                f(class, sel, bytes.as_ptr(), bytes.len())
            }
        }

        /// `[pb setData: data forType: uti]`, true when the pasteboard took it.
        fn set_data(&self, pb: Id, data: Id, uti: Id) -> bool {
            let sel = self.selector("setData:forType:");
            // SAFETY: `objc_msgSend` called as a function of an object, a selector and
            // two objects returning a BOOL (one byte); `pb`, `data` and `uti` are live.
            unsafe {
                let f: unsafe extern "C" fn(Id, Sel, Id, Id) -> i8 = std::mem::transmute(self.send);
                f(pb, sel, data, uti) != 0
            }
        }

        /// The general pasteboard; null when the account has none.
        fn pasteboard(&self) -> Id {
            self.id0(self.class("NSPasteboard"), "generalPasteboard")
        }
    }

    /// The mode: `__clipboard png|jpg <holder pid> [<delay ms>]`.
    pub fn command(args: &[String]) -> ExitCode {
        let (kind, holder, delay) = match args {
            [kind, holder] => (kind, holder, None),
            [kind, holder, delay] => (kind, holder, delay.parse::<u64>().ok()),
            _ => return ExitCode::from(EXIT_USAGE),
        };
        let kind = match kind.as_str() {
            "png" => Kind::Png,
            "jpg" => Kind::Jpeg,
            _ => return ExitCode::from(EXIT_USAGE),
        };
        let holder: u32 = match holder.parse() {
            Ok(p) => p,
            Err(_) => return ExitCode::from(EXIT_USAGE),
        };
        ExitCode::from(match put(kind, holder, delay) {
            Ok(()) => EXIT_PUT,
            Err(code) => code,
        })
    }

    fn put(kind: Kind, holder: u32, delay: Option<u64>) -> Result<(), u8> {
        // The picture is the whole of the standard input: at most one byte
        // more than the cap is read, so a longer one is seen.
        let mut bytes = Vec::new();
        std::io::stdin().lock().take(MAX_PICTURE + 1).read_to_end(&mut bytes).map_err(|_| EXIT_FILE)?;
        if bytes.is_empty() || bytes.len() as u64 > MAX_PICTURE {
            return Err(EXIT_FILE);
        }
        if !bytes.starts_with(kind.signature()) {
            return Err(EXIT_NOT_ITS_TYPE);
        }
        // Only a build with debug assertions waits: a test holds a writer alive.
        if cfg!(debug_assertions) {
            if let Some(ms) = delay {
                std::thread::sleep(Duration::from_millis(ms.min(60_000)));
            }
        }
        let o = Objc::load().ok_or(EXIT_NO_APPKIT)?;
        let pb = o.pasteboard();
        if pb.is_null() {
            return Err(EXIT_NO_PASTEBOARD);
        }
        // Just before the write: still the holder's own child. A holder that
        // ended (killed, or its link and turn gone with it) leaves this
        // process with another parent, and nothing is written.
        if parent_id() != holder {
            return Err(EXIT_HOLDER_GONE);
        }
        // This computer only (NSPasteboardContentsCurrentHostOnly), then the bytes.
        o.int1(pb, "prepareForNewContentsWithOptions:", 1);
        let uti = match kind {
            Kind::Png => "public.png",
            Kind::Jpeg => "public.jpeg",
        };
        if o.set_data(pb, o.data(&bytes), o.string(uti)) {
            Ok(())
        } else {
            Err(EXIT_REFUSED)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    #[cfg(unix)]
    fn at(secs: u64) -> Instant {
        // One base for every clock of a test: `Instant` has no zero of its own.
        static BASE: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
        *BASE.get_or_init(Instant::now) + Duration::from_secs(secs)
    }

    #[test]
    fn a_reader_is_one_of_three_words() {
        for r in [Reader::Programs, Reader::ProgramsPath, Reader::Clipboard] {
            assert_eq!(Reader::from_word(r.word()), Some(r));
        }
        assert_eq!(Reader::from_word("Programs"), None);
        assert_eq!(Reader::from_word(""), None);
        assert_eq!(Reader::from_word("both"), None);
    }

    #[test]
    fn why_has_four_closed_words_that_are_those_of_todays_refusals() {
        let words: Vec<&str> = Why::ALL.iter().map(|w| w.word()).collect();
        assert_eq!(words, vec!["path-too-long", "not-private", "in-the-way", "io"]);
    }

    #[test]
    fn a_reason_is_named_by_its_word_and_by_no_other() {
        for why in Why::ALL {
            assert_eq!(Why::from_word(why.word()), Some(why), "{}", why.word());
        }
        // `ok` is what a launch's reply says when nothing went wrong, and names no reason.
        for word in ["ok", "", "IO", "in the way", "no-reader", "path_too_long"] {
            assert_eq!(Why::from_word(word), None, "{word:?}");
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn why_is_the_word_a_wayland_launch_carries() {
        use crate::wayland::Unavailable;
        for u in [Unavailable::PathTooLong, Unavailable::NotPrivate, Unavailable::InTheWay, Unavailable::Io] {
            assert_eq!(Why::from(u).word(), u.word());
        }
    }

    #[test]
    fn no_reader_carries_its_closed_word_and_nothing_private() {
        for why in Why::ALL {
            let r = ready(Some(6), Some(why)).unwrap_err();
            assert_eq!((r.code, r.re, r.why), (CODE_NO_READER, Some(6), Some(why.word())));
            assert!(!r.text.contains('/') && !r.text.contains('\\'), "{}", r.text);
        }
        // Nothing prepared, a desktop: ready (a Mac's look-up is its own test).
        if !cfg!(target_os = "macos") {
            assert!(ready(Some(6), None).is_ok());
        }
    }

    #[test]
    fn a_delivery_has_a_closed_code_and_a_fixed_text() {
        let r = Delivery::SignedOut.refusal(Some(4));
        assert_eq!((r.code, r.re, r.why), (CODE_SIGNED_OUT, Some(4), None));
        assert_eq!(Delivery::WrongType.refusal(None).code, CODE_WRONG_TYPE);
        let r = Delivery::Failed("a fixed text").refusal(Some(8));
        assert_eq!((r.code, r.text.as_str()), (CODE_IO, "a fixed text"));
    }

    #[test]
    fn a_success_a_wrong_type_and_no_pasteboard_are_what_the_writer_says_and_ask_nothing() {
        let asked = std::cell::Cell::new(0u32);
        let look = || {
            asked.set(asked.get() + 1);
            false
        };
        assert_eq!(delivery_for(Some(i32::from(EXIT_PUT)), &look), Ok(()));
        assert_eq!(delivery_for(Some(i32::from(EXIT_NOT_ITS_TYPE)), &look), Err(Delivery::WrongType));
        assert_eq!(delivery_for(Some(i32::from(EXIT_NO_PASTEBOARD)), &look), Err(Delivery::SignedOut));
        assert_eq!(asked.get(), 0, "the service was looked up again for an end that says what it is");
    }

    #[test]
    fn any_other_end_is_read_again_signed_out_when_nobody_is_signed_in_any_more_else_io_with_its_fixed_text() {
        let texts = [
            (Some(i32::from(EXIT_FILE)), "the clipboard mode did not put the picture"),
            (Some(i32::from(EXIT_NO_APPKIT)), "the clipboard mode could not load the system's pasteboard code"),
            (Some(i32::from(EXIT_HOLDER_GONE)), "the clipboard mode found its holder gone"),
            (Some(i32::from(EXIT_REFUSED)), "the pasteboard refused the picture"),
            (Some(1), "the clipboard mode did not put the picture"),
            (None, "the clipboard mode did not put the picture"),
        ];
        for (code, text) in texts {
            let asked = std::cell::Cell::new(0u32);
            let gone = || {
                asked.set(asked.get() + 1);
                false
            };
            assert_eq!(delivery_for(code, &gone), Err(Delivery::SignedOut), "{code:?}: the service was gone");
            assert_eq!(asked.get(), 1, "{code:?}: the look-up was made {} times", asked.get());
            let asked = std::cell::Cell::new(0u32);
            let there = || {
                asked.set(asked.get() + 1);
                true
            };
            assert_eq!(delivery_for(code, &there), Err(Delivery::Failed(text)), "{code:?}");
            assert_eq!(asked.get(), 1, "{code:?}: the look-up was made {} times", asked.get());
        }
    }

    #[test]
    fn a_file_done_reads_strictly() {
        let ok = |s: &str| parse_done(&json::parse(s.as_bytes()).unwrap());
        assert_eq!(ok("{\"t\":\"file.done\",\"put\":8}").unwrap(), 8);
        assert_eq!(ok("{\"t\":\"file.done\",\"put\":9007199254740990}").unwrap(), 9_007_199_254_740_990);
        for bad in [
            "{\"t\":\"file.done\"}",
            "{\"t\":\"file.done\",\"put\":7}",
            "{\"t\":\"file.done\",\"put\":-2}",
            "{\"t\":\"file.done\",\"put\":2.5}",
            "{\"t\":\"file.done\",\"put\":\"2\"}",
            "{\"t\":\"file.done\",\"put\":9007199254740992}",
            "{\"t\":\"file.done\",\"put\":2,\"id\":4}",
            "{\"t\":\"file.done\",\"put\":2,\"put\":2}",
        ] {
            assert_eq!(ok(bad).unwrap_err().code, CODE_BAD_FIELD, "{bad}");
        }
    }

    #[cfg(unix)]
    mod turns {
        use super::*;
        use std::fs;
        use std::path::PathBuf;

        /// A run folder of this test's own, 0700, removed when dropped.
        struct Run(PathBuf);

        impl Run {
            fn new(name: &str) -> Run {
                Run(crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-picture-unit-{name}-{}", std::process::id()))))
            }
        }

        impl Drop for Run {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }

        fn busy(r: Result<Ticket, Refusal>) -> bool {
            matches!(r, Err(ref e) if e.code == CODE_BUSY)
        }

        /// A run folder inside a folder of its own, so that a test can put
        /// another folder, or a link, in its place and keep the first aside.
        struct Nest {
            root: PathBuf,
            run: PathBuf,
        }

        impl Nest {
            fn new(name: &str) -> Nest {
                let root = crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-picture-nest-{name}-{}", std::process::id())));
                let run = crate::test_folder::made(&root.join("run"));
                Nest { root, run }
            }

            /// The run folder goes aside under `aside`, and a new, empty one takes its place.
            fn put_a_folder_in_its_place(&self, aside: &str) {
                fs::rename(&self.run, self.root.join(aside)).expect("the run folder goes aside");
                crate::test_folder::made(&self.run);
            }

            /// The run folder goes aside under `aside`, and a link to it takes its place.
            fn put_a_link_in_its_place(&self, aside: &str) {
                fs::rename(&self.run, self.root.join(aside)).expect("the run folder goes aside");
                std::os::unix::fs::symlink(self.root.join(aside), &self.run).expect("a link in its place");
            }
        }

        impl Drop for Nest {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.root);
            }
        }

        #[test]
        fn a_lock_on_the_run_folder_is_taken_by_one_holder_and_freed_by_its_end() {
            let run = Run::new("lock");
            let a = Turn::new(run.0.clone());
            let b = Turn::new(run.0.clone());
            let ticket = a.take(2, 8).expect("the first turn");
            // Which place the runner's system allowed: recorded for the report.
            let kind = a.lock_kind().expect("held");
            {
                // Written to the real standard output (the test harness captures
                // only the print macros), as a run annotation, so the log shows it.
                use std::io::Write;
                let _ = writeln!(std::io::stdout(), "\n::notice title=picture turn::the lock was taken on the {kind:?} ({} {})", std::env::consts::OS, std::env::consts::ARCH);
                if let Ok(path) = std::env::var("GITHUB_STEP_SUMMARY") {
                    if let Ok(mut f) = fs::OpenOptions::new().append(true).open(path) {
                        let _ = writeln!(f, "picture turn: the lock was taken on the {kind:?} ({})", std::env::consts::OS);
                    }
                }
            }
            assert!(busy(b.take(2, 8)), "a second holder on the account took the turn");
            drop(ticket);
            assert!(!a.held(), "a refused or closed upload frees the turn at once");
            assert!(b.take(2, 8).is_ok(), "the turn is free again");
        }

        #[test]
        fn the_file_fallback_excludes_too_is_never_removed_and_is_private() {
            use std::os::unix::fs::PermissionsExt;
            let run = Run::new("fallback");
            let a = Turn::with(run.0.clone(), How::FileOnly);
            let b = Turn::with(run.0.clone(), How::FileOnly);
            let t = a.take(2, 8).expect("the first turn");
            assert_eq!(a.lock_kind(), Some(LockKind::File));
            let lock = run.0.join(LOCK_FILE);
            assert_eq!(fs::metadata(&lock).unwrap().permissions().mode() & 0o777, 0o600);
            assert!(busy(b.take(2, 8)));
            drop(t);
            let held = b.take(2, 8).expect("the turn is free again");
            // Never removed: it stays while it is held and after the turn ends.
            assert!(lock.exists());
            drop(held);
            assert!(lock.exists());
            assert!(Turn::with(run.0.clone(), How::FileOnly).take(2, 8).is_ok(), "the file is taken again");
        }

        #[test]
        fn a_lock_file_that_is_a_link_or_open_to_others_is_refused() {
            use std::os::unix::fs::PermissionsExt;
            let run = Run::new("hostile");
            let elsewhere = run.0.join("elsewhere");
            fs::write(&elsewhere, b"x").unwrap();
            std::os::unix::fs::symlink(&elsewhere, run.0.join(LOCK_FILE)).unwrap();
            let t = Turn::with(run.0.clone(), How::FileOnly);
            assert_eq!(t.take(2, 8).err().map(|e| e.code), Some(CODE_IO), "a link was followed");
            fs::remove_file(run.0.join(LOCK_FILE)).unwrap();
            fs::write(run.0.join(LOCK_FILE), b"").unwrap();
            fs::set_permissions(run.0.join(LOCK_FILE), fs::Permissions::from_mode(0o666)).unwrap();
            assert_eq!(t.take(2, 8).err().map(|e| e.code), Some(CODE_IO), "a file open to others was used");
            // A run folder open to others is refused as a whole.
            fs::set_permissions(&run.0, fs::Permissions::from_mode(0o755)).unwrap();
            assert_eq!(Turn::new(run.0.clone()).take(2, 8).err().map(|e| e.code), Some(CODE_IO));
        }

        #[test]
        fn the_turn_ends_30_seconds_after_the_picture_is_stored_and_the_clock_frees_it() {
            let run = Run::new("thirty");
            let a = Turn::new(run.0.clone());
            let b = Turn::new(run.0.clone());
            a.take(2, 8).unwrap().stored(at(10));
            // A link closed after file.stored changes nothing: there is nothing to close here.
            a.tick(at(10) + TURN_AFTER_STORED - Duration::from_millis(1));
            assert!(a.held() && busy(b.take(2, 8)));
            a.tick(at(10) + TURN_AFTER_STORED);
            assert!(!a.held());
            assert!(b.take(2, 8).is_ok());
            assert_eq!(TURN_RELEASE, Duration::from_secs(30));
            assert!(TURN_TEST < Duration::from_secs(30));
        }

        #[test]
        fn file_done_ends_the_turn_only_from_the_connection_that_sent_the_picture_and_for_that_picture() {
            let run = Run::new("done");
            let a = Turn::new(run.0.clone());
            let b = Turn::new(run.0.clone());
            // Connection 6 sends picture 8.
            let t = a.take(6, 8).unwrap();
            assert!(!a.done(6, 8, at(1)), "ended while the upload is open");
            t.stored(at(2));
            assert!(!a.done(4, 8, at(3)), "another connection ended it");
            assert!(!a.done(6, 10, at(3)), "another picture's done ended it");
            assert!(busy(b.take(2, 8)));
            assert!(a.done(6, 8, at(3)));
            assert!(!a.held());
            assert!(b.take(2, 8).is_ok());
        }

        #[test]
        fn the_same_session_may_take_the_turn_again_and_a_refused_retry_gives_back_the_earlier_end() {
            let run = Run::new("retry");
            let a = Turn::new(run.0.clone());
            let b = Turn::new(run.0.clone());
            // A first picture, stored at 0: its turn lasts until TURN_AFTER_STORED.
            a.take(6, 8).unwrap().stored(at(0));
            let first_end = at(0) + TURN_AFTER_STORED;
            // Its key showed no placeholder, and a retry in the same session is
            // refused or fails 1 s later: the earlier end comes back, not an
            // end at once, so the first picture is still protected.
            let retry = a.take(6, 10).expect("the same session takes the turn again");
            retry.failed(at(1));
            assert!(a.held(), "a refused retry freed the turn the first picture still needed");
            assert!(busy(b.take(2, 8)));
            a.tick(first_end);
            assert!(!a.held());
            // A retry that is stored starts a new end, from its own time.
            let b2 = Turn::new(run.0.clone());
            b2.take(6, 8).unwrap().stored(at(0));
            b2.take(6, 10).unwrap().stored(at(2));
            b2.tick(first_end);
            assert!(b2.held(), "a stored retry did not start a new end");
            b2.tick(at(2) + TURN_AFTER_STORED);
            assert!(!b2.held());
        }

        #[test]
        fn a_failed_retry_after_the_earlier_end_has_passed_frees_the_turn() {
            let run = Run::new("late");
            let a = Turn::new(run.0.clone());
            a.take(6, 8).unwrap().stored(at(0));
            let retry = a.take(6, 10).unwrap();
            // The earlier end passes while the retry's upload is open: nothing frees it then.
            a.tick(at(0) + TURN_AFTER_STORED + Duration::from_secs(5));
            assert!(a.held(), "the turn was freed under an open upload");
            retry.failed(at(0) + TURN_AFTER_STORED + Duration::from_secs(6));
            assert!(!a.held());
        }

        #[test]
        fn one_upload_at_a_time_is_the_turns_too() {
            let run = Run::new("open");
            let a = Turn::new(run.0.clone());
            let t = a.take(6, 8).unwrap();
            assert!(busy(a.take(6, 10)), "a second upload while one is open");
            drop(t);
            assert!(a.take(6, 10).is_ok());
        }

        /// The lock is taken on the folder; the file is only for a system that
        /// refuses a lock on a folder. A folder that is not the one that was
        /// locked (another put in its place) is no refusal: it is tried again.
        #[test]
        fn a_folder_replaced_by_another_while_it_is_locked_is_tried_again_and_the_file_is_not_used() {
            use crate::picture::flock::take_with;
            let nest = Nest::new("swap-folder");
            let swapped = std::cell::Cell::new(false);
            let hook = |_: &fs::File| {
                if !swapped.replace(true) {
                    nest.put_a_folder_in_its_place("aside");
                }
            };
            let lock = take_with(&nest.run, How::Auto, &hook).ok().expect("the second try locks the folder that is there now");
            assert!(swapped.get(), "the hook never ran");
            assert_eq!(lock.kind, LockKind::Folder, "a folder that changed was locked through the file");
            assert!(!nest.run.join(LOCK_FILE).exists(), "a lock file was made");
        }

        #[test]
        fn a_folder_replaced_by_a_link_while_it_is_locked_is_refused_and_nothing_is_made_through_the_link() {
            use crate::picture::flock::take_with;
            let nest = Nest::new("swap-link");
            let swapped = std::cell::Cell::new(false);
            let hook = |_: &fs::File| {
                if !swapped.replace(true) {
                    nest.put_a_link_in_its_place("aside");
                }
            };
            let taken = take_with(&nest.run, How::Auto, &hook);
            assert!(matches!(taken, Err(crate::picture::Grab::Io)), "a link in the folder's place was used");
            assert!(!nest.root.join("aside").join(LOCK_FILE).exists(), "a lock file was made through the link");
        }

        #[test]
        fn a_folder_that_changes_on_every_try_is_io_and_no_lock_file_is_made() {
            use crate::picture::flock::take_with;
            let nest = Nest::new("swap-always");
            let calls = std::cell::Cell::new(0u32);
            let hook = |_: &fs::File| {
                let n = calls.get();
                calls.set(n + 1);
                nest.put_a_folder_in_its_place(&format!("aside-{n}"));
            };
            let taken = take_with(&nest.run, How::Auto, &hook);
            assert!(matches!(taken, Err(crate::picture::Grab::Io)), "a folder that kept changing was locked");
            assert!(calls.get() >= 1, "the hook never ran");
            for n in 0..calls.get() {
                assert!(!nest.root.join(format!("aside-{n}")).join(LOCK_FILE).exists(), "a lock file was made in a folder that was put aside");
            }
            assert!(!nest.run.join(LOCK_FILE).exists(), "a lock file was made in the folder that is there now");
        }

        #[test]
        fn the_file_lock_checks_the_folder_again_after_its_lock() {
            use crate::picture::flock::take_with;
            let nest = Nest::new("swap-file");
            let swapped = std::cell::Cell::new(false);
            let hook = |_: &fs::File| {
                if !swapped.replace(true) {
                    nest.put_a_link_in_its_place("aside");
                }
            };
            let taken = take_with(&nest.run, How::FileOnly, &hook);
            assert!(swapped.get(), "the hook never ran");
            assert!(matches!(taken, Err(crate::picture::Grab::Io)), "the lock file was kept although the folder had been put aside");
        }

        /// `held()` is false once the turn is let go, and from then on a next
        /// `take` must have it. A child forked by another thread of the holder
        /// (a session start, `pty/unix.rs`) holds a copy of every descriptor of
        /// the process until its exec: the lock is tied to the open file
        /// description, so closing the holder's own descriptor frees nothing
        /// while that copy lives. The copy here stands for that child, kept open
        /// across the release, so the order is the same every time and not a
        /// race with whatever the other tests of the process spawn.
        #[test]
        fn a_turn_let_go_is_free_for_the_next_take_while_a_forked_child_still_holds_the_descriptor() {
            for (how, name) in [(How::Auto, "fork-folder"), (How::FileOnly, "fork-file")] {
                let run = Run::new(name);
                let a = Turn::with(run.0.clone(), how);
                let t = a.take(6, 8).unwrap();
                let child = a.lock_as_a_forked_child_holds_it().expect("the lock is held");
                drop(t);
                assert!(!a.held(), "{how:?}: the turn was not let go");
                let c = Turn::with(run.0.clone(), how);
                assert!(c.take(6, 8).is_ok(), "{how:?}: a new holder was told busy after the turn was let go, while a forked child still held the descriptor");
                drop(child);
            }
        }

        /// A lock refused after it was taken (the folder, or the folder that
        /// holds the lock file, was changed under it) must not stay taken
        /// either: a child forked by another thread holds a copy of that
        /// descriptor too. The copy is made at the seam, where the lock is
        /// already held and not yet checked.
        #[test]
        fn a_lock_refused_after_it_was_taken_is_given_back_while_a_forked_child_still_holds_the_descriptor() {
            use crate::picture::flock::take_with;
            for (how, name) in [(How::Auto, "refused-folder"), (How::FileOnly, "refused-file")] {
                let nest = Nest::new(name);
                let child = std::cell::RefCell::new(None::<fs::File>);
                let hook = |held: &fs::File| {
                    if child.borrow().is_none() {
                        *child.borrow_mut() = Some(held.try_clone().expect("the child's copy"));
                        nest.put_a_folder_in_its_place("aside");
                    }
                };
                // The folder is tried again and the new one locked; the file fallback answers `io`.
                let taken = take_with(&nest.run, how, &hook);
                assert_eq!(taken.is_ok(), how == How::Auto, "{how:?}: the take after the folder was changed");
                drop(taken);
                assert!(child.borrow().is_some(), "{how:?}: the hook never ran");
                // What was locked first, under the name it has now.
                let aside = nest.root.join("aside");
                let first = if how == How::Auto { aside } else { aside.join(LOCK_FILE) };
                let again = fs::File::open(&first).expect("what was locked first");
                assert!(again.try_lock().is_ok(), "{how:?}: a refused lock stayed taken while a forked child held the descriptor");
            }
        }

        #[test]
        fn the_turn_is_never_freed_while_a_writer_this_holder_started_is_alive() {
            let run = Run::new("writer");
            let a = Turn::new(run.0.clone());
            let b = Turn::new(run.0.clone());
            // The link is cut during a slow writer: the upload is dropped.
            let t = a.take(6, 8).unwrap();
            let guard = a.writer();
            drop(t);
            assert!(a.held(), "freed while a writer was alive");
            assert!(busy(b.take(2, 8)));
            // The end is time too: a stored turn whose end passes under a writer.
            // The writer ends, and the turn nobody waits for goes with it.
            drop(guard);
            assert!(!a.held(), "the turn stayed after its writer ended and nothing waited for it");
            let c = Turn::new(run.0.clone());
            c.take(6, 8).unwrap().stored(at(0));
            let guard = c.writer();
            c.tick(at(0) + TURN_AFTER_STORED + Duration::from_secs(1));
            assert!(c.held(), "the clock freed the turn under a writer");
            assert!(!c.done(6, 8, at(200)), "file.done freed the turn under a writer");
            assert!(c.held());
            drop(guard);
            c.tick(at(300));
            assert!(!c.held());
            // The holder ends: writers are told to stop, and the end waits for them.
            let d = Turn::new(run.0.clone());
            let g = d.writer();
            assert!(!g.stopping());
            let d2 = Arc::clone(&d);
            let waiter = std::thread::spawn(move || d2.end_writers(Duration::from_secs(5)));
            let until = Instant::now() + Duration::from_secs(5);
            while !g.stopping() && Instant::now() < until {
                std::thread::sleep(Duration::from_millis(5));
            }
            assert!(g.stopping(), "the writer was not told to stop");
            drop(g);
            waiter.join().unwrap();
            assert_eq!(d.writers(), 0);
        }
    }
}
