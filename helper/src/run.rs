//! `aicc-helper run --nonce <n> --timeout <seconds>` (macOS and Linux from
//! 2.1.3-beta.21, Windows from 2.1.3-beta.30, plan step L4.5): the one-shot
//! run mode (ADR-030 protocol change 6, docs/remote/helper-protocol.md
//! section 4). The app starts one program on a machine through it, in one
//! `ssh -T` exec, and reads what the program prints: a review on the machine
//! a remote session runs on is its first use.
//!
//! What it reads, on standard input: one line holding a JSON object with
//! exactly `argv`, `cwd` and `env`, at most `MAX_REQUEST_BYTES` with its line
//! end, then the rest of standard input, at most `MAX_INPUT_BYTES`, which is
//! the program's own standard input (a review's prompt). It reads the whole
//! input before it starts anything; a request that is not one line, is over
//! its bound or is not exactly that object, and an input over its bound, are
//! refused, never cut. The request comes on standard input, never on the
//! command line: the program's path and the folder are values the machine
//! reported (protocol section 4).
//!
//! `argv`, `cwd` and `env` follow `term.launch`'s rules (protocol section 15,
//! Launch; `request.rs`'s bounds): `argv[0]` is an absolute path, started by
//! that exact path with no search of `PATH` and no shell between; `cwd` is
//! an absolute folder. On macOS and Linux `env` is the program's whole
//! environment, with nothing of this process's own added. On Windows both
//! paths are drive-absolute (`C:\...` or `C:/...`), and `argv[0]` is never a
//! batch file, which Windows would run through cmd.exe, nor a name Windows
//! opens as another (a part of dots alone, a trailing separator, dot or
//! space): the rule `start` keeps (`start.rs`). The command line is built
//! from `argv` as the holder builds one (`cmdline.rs`), and `env` is laid
//! over this process's own environment (`pty::merge_env`), as a launch on the
//! holder's own is (plan step L4.7): a Windows host has no login shell to
//! build a program's environment.
//!
//! On Windows the request may also hold `line` (from 2.1.3-beta.30, plan
//! step L4.10), the exact command line the program reads, passed to
//! `CreateProcessW` whole in place of one built from `argv`. It is taken
//! only with `argv` holding cmd.exe from the system folder alone
//! (`<SystemRoot>\System32\cmd.exe`, by that full path, SystemRoot read
//! from this process's own environment, its ASCII letters in any case), so
//! that a command file such as an npm-installed CLI, which Windows starts only
//! through cmd.exe and the rule above refuses as `argv[0]`, can run on the
//! line the app built for it (the launch's shim rule). cmd.exe runs what its
//! line says, so the line gives nothing `argv` could not. Anywhere else, and
//! with any other program, it is refused.
//!
//! On macOS and Linux the program leads a new session (and so a new process
//! group). On Windows it is created suspended, put in a job object of this
//! mode's that ends every process in it when its last handle closes, and
//! only then run, so everything it starts is in the job too; it runs with a
//! console of its own and no window. Its standard input is closed once the
//! input is written. Its standard output is copied to this mode's, byte for
//! byte, at most `MAX_OUTPUT_BYTES`: the first byte past that ends the run
//! (`cut`). Its standard error is copied at most `MAX_ERROR_BYTES`; the rest
//! is read and dropped, which ends nothing.
//!
//! The program's whole session (on Windows its whole job) is ended when the
//! program exits, when `--timeout` seconds have passed since it started
//! (`timeout`), when its output passes its cap (`cut`), and when this mode's
//! own standard output closes before the program has exited (the app ended
//! the exec). On macOS and Linux a session is ended as a holder ends a tree
//! (`pty::signal_session`): a hangup, then a kill after `GRACE`. On Windows
//! the job is ended at once, as a holder ends a terminal's job: a tree with
//! no console of this mode's has no hangup to be sent first. The end of
//! standard input is not an end: it comes once the input is read.
//!
//! On Windows the closing of standard output is learnt from a write to it
//! that fails: the writing end of a Windows pipe cannot be asked whether its
//! reader has gone without the right to read its attributes, which the end a
//! child is handed does not carry. A program that prints nothing more after
//! the exec closed is ended by its timeout, or with this mode by the job
//! OpenSSH for Windows holds a connection's processes in, which it ends at
//! the disconnect (ADR-032, PR4).
//!
//! Then, unless its standard output has closed, it writes a line end if the
//! copied output did not end with one, and last of all one line:
//!
//! ```text
//! AICC-RESULT <nonce> {"code":<n>|null,"signal":<n>|null,"timeout":<bool>,"cut":<bool>}
//! ```
//!
//! and exits `EXIT_DONE` (0), whatever the program's own exit was. `code` is
//! the program's exit code, null when this mode ended it; on Windows it is
//! the 32-bit code Windows keeps, read unsigned (a program ended by an access
//! violation reads 3221225477), and `signal` is always null there. It exits
//! `EXIT_NOT_RUN` (1), with one line on standard error and nothing started,
//! when the request is refused or the program cannot start, and also when its
//! standard output closed first (nothing can be written then); `EXIT_USAGE`
//! (2) on a command line it does not take (`main.rs`). It writes no file,
//! opens no connection and starts nothing but `argv`.
//!
//! On macOS and Linux the program is reaped in one place (`reaped`,
//! `Child::try_wait`), and its session is signalled only while its id cannot
//! name anyone else: before it is reaped, or while anything is still in its
//! session (the rule of `pty/unix.rs`). An exit watch thread learns of the
//! exit with `waitid` and `WNOWAIT`, which leaves the program unreaped. On
//! Windows the job and the program are held by handle until this mode exits,
//! so no id is reused under it; the exit watch waits on a handle of its own
//! that can only wait.
//!
//! Unsafe code: `setsid` in the child before exec, `poll` on standard output,
//! `waitid` with `WNOWAIT` and `signal` on macOS and Linux; the pipes, the
//! job and the process start on Windows. `std` has no safe form of these.
#![allow(unsafe_code)]

use crate::hello::{valid_nonce, RESULT_PREFIX};
use crate::json::{self, Value};
use crate::pty::is_batch_file;
use crate::request::{MAX_ARGV_ITEMS, MAX_ARG_CHARS, MAX_CWD_CHARS, MAX_ENV_ENTRIES, MAX_ENV_NAME_CHARS, MAX_ENV_VALUE_CHARS, MAX_LINE_UNITS};
use crate::start::{drive_absolute, renamed};
use std::io::{self, BufRead, Read, Write};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// The result line was written (the program ran, however it ended).
pub const EXIT_DONE: u8 = 0;
/// The request was refused, the program could not start, or this mode's
/// standard output closed before the result line: one line on standard error.
pub const EXIT_NOT_RUN: u8 = 1;
/// A command line this mode does not take (`main.rs`).
pub const EXIT_USAGE: u8 = 2;

/// `--timeout`'s bounds: a review's own timeout, 30 to 900 seconds.
pub const MIN_TIMEOUT_SECS: u64 = 30;
pub const MAX_TIMEOUT_SECS: u64 = 900;
/// The request line, at most, its line end included.
pub const MAX_REQUEST_BYTES: usize = 64 * 1024;
/// The program's standard input (a review's prompt), at most.
pub const MAX_INPUT_BYTES: usize = 2 * 1024 * 1024;
/// The program's standard output copied, at most; one byte more is a cut.
pub const MAX_OUTPUT_BYTES: usize = 4 * 1024 * 1024;
/// The program's standard error copied, at most; the rest is dropped.
pub const MAX_ERROR_BYTES: usize = 64 * 1024;
/// How long the program's session has after the hangup, before the kill
/// (macOS and Linux; a Windows job is ended at once).
pub const GRACE: Duration = Duration::from_secs(2);
/// How long the copy of the program's output may still run once its session
/// has been ended (a process that left the session on purpose may hold it).
pub const DRAIN_WAIT: Duration = Duration::from_secs(2);
/// How long a killed program has to be reaped (on Windows, to be gone).
const KILL_WAIT: Duration = Duration::from_secs(5);
/// How often the run looks at whether the exec has closed.
const WATCH_EVERY: Duration = Duration::from_millis(200);
/// The most read at once from the program.
const CHUNK: usize = 64 * 1024;
/// What the run mode ends with its program, in its messages.
#[cfg(unix)]
const ENDED: &str = "session";
#[cfg(windows)]
const ENDED: &str = "job";

/// What the program is started with.
#[derive(Debug, Clone, PartialEq)]
pub struct Request {
    pub argv: Vec<String>,
    pub cwd: String,
    pub env: Vec<(String, String)>,
    /// Windows only (plan step L4.10): the exact command line cmd.exe from
    /// the system folder is given, in place of one built from `argv`.
    pub line: Option<String>,
}

/// How the program's run ended, as the result line says it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Outcome {
    /// Its exit code; None when a signal ended it, it was not reaped, or (on
    /// Windows) this mode ended it. On Windows the 32-bit code read unsigned.
    pub code: Option<i64>,
    /// The signal that ended it; None when it exited by itself, and always
    /// on Windows.
    pub signal: Option<i32>,
    /// `--timeout` seconds passed and its session was ended.
    pub timeout: bool,
    /// Its output passed `MAX_OUTPUT_BYTES` and its session was ended.
    pub cut: bool,
}

/// `--timeout`'s value: whole seconds from `MIN_TIMEOUT_SECS` to
/// `MAX_TIMEOUT_SECS`, digits only, no leading zero.
pub fn parse_timeout(text: &str) -> Option<u64> {
    let b = text.as_bytes();
    if b.is_empty() || b.len() > 3 || b[0] == b'0' || !b.iter().all(u8::is_ascii_digit) {
        return None;
    }
    match text.parse::<u64>() {
        Ok(n) if (MIN_TIMEOUT_SECS..=MAX_TIMEOUT_SECS).contains(&n) => Some(n),
        _ => None,
    }
}

/// `--nonce`'s value: 32 lower-case hex characters (protocol section 1).
pub fn parse_nonce(text: &str) -> Option<&str> {
    if valid_nonce(text) {
        Some(text)
    } else {
        None
    }
}

/// Why `argv[0]` is refused as the program, if it is. On macOS and Linux it
/// is an absolute path. On Windows (`windows`) it is a drive-absolute one
/// that is not a batch file nor a name Windows opens as another, the rule
/// `start` keeps (`start.rs`). Pure, so both rules are tested on every system.
fn program_refused(program: &str, windows: bool) -> Option<&'static str> {
    if !windows {
        return (!program.starts_with('/')).then_some("argv[0] must be an absolute path");
    }
    if !drive_absolute(program) {
        return Some("argv[0] must be a drive-absolute path, such as C:\\folder\\program.exe; nothing is searched for");
    }
    if renamed(program) {
        return Some("argv[0] has a part of dots alone, a trailing separator, or a trailing dot or space, which Windows opens by another name");
    }
    if is_batch_file(program) {
        return Some("argv[0] is a batch file, which Windows runs through cmd.exe");
    }
    None
}

/// True when `cwd` is not the absolute folder this system takes: on Windows
/// (`windows`) a drive-absolute one.
fn folder_refused(cwd: &str, windows: bool) -> bool {
    if windows {
        !drive_absolute(cwd)
    } else {
        !cwd.starts_with('/')
    }
}

/// The request line (without its line end), read strictly: exactly the three
/// fields, each once, each by `term.launch`'s rules, the paths by this
/// system's rule.
pub fn parse_request(line: &[u8]) -> Result<Request, String> {
    parse_request_on(line, cfg!(windows), system_cmd_exe().as_deref())
}

/// cmd.exe in the system folder, by its full path, from this process's own
/// SystemRoot: the one program a request's `line` may be given to (plan
/// step L4.10). None off Windows, and when SystemRoot is not set, is not a
/// drive-absolute folder, or makes a name Windows would open as another.
fn system_cmd_exe() -> Option<String> {
    if cfg!(not(windows)) {
        return None;
    }
    let root = std::env::var("SystemRoot").ok()?;
    let root = root.trim_end_matches(['\\', '/']);
    let cmd = format!("{root}\\System32\\cmd.exe");
    (drive_absolute(&cmd) && !renamed(&cmd) && !cmd.contains('"')).then_some(cmd)
}

/// The fields a request holds: each of these exactly once ...
const FIELDS: [&str; 3] = ["argv", "cwd", "env"];
/// ... and this one at most once (Windows only, plan step L4.10).
const LINE_FIELD: &str = "line";

/// `parse_request` by the path rules of Windows (`windows`) or of macOS and
/// Linux, on any system; `cmd_exe` is the one program a `line` may be
/// given to (`system_cmd_exe`), None for none.
fn parse_request_on(line: &[u8], windows: bool, cmd_exe: Option<&str>) -> Result<Request, String> {
    let v = json::parse(line).map_err(|_| "the request is not one JSON value".to_string())?;
    let keys = match v.keys() {
        Some(k) => k,
        None => return Err("the request is not a JSON object".to_string()),
    };
    let count = |name: &str| keys.iter().filter(|k| **k == name).count();
    if keys.iter().any(|k| !FIELDS.contains(k) && *k != LINE_FIELD) || FIELDS.into_iter().any(|name| count(name) != 1) || count(LINE_FIELD) > 1 {
        return Err("the request must hold exactly argv, cwd and env, each once, and besides them at most one line".to_string());
    }
    let items = match v.get("argv").and_then(Value::as_array) {
        Some(items) => items,
        None => return Err("argv must be an array of strings".to_string()),
    };
    if items.is_empty() || items.len() > MAX_ARGV_ITEMS {
        return Err(format!("argv must hold 1 to {MAX_ARGV_ITEMS} strings"));
    }
    let mut argv = Vec::with_capacity(items.len());
    for item in items {
        let s = match item.as_str() {
            Some(s) => s,
            None => return Err("argv must be an array of strings".to_string()),
        };
        if s.chars().count() > MAX_ARG_CHARS || s.contains('\0') {
            return Err(format!("an argument is over {MAX_ARG_CHARS} characters or holds a NUL character"));
        }
        argv.push(s.to_string());
    }
    if let Some(why) = program_refused(&argv[0], windows) {
        return Err(why.to_string());
    }
    let exact = match v.get(LINE_FIELD) {
        Some(value) => Some(parse_line(value, &argv, windows, cmd_exe)?),
        None => None,
    };
    let cwd = match v.get("cwd").and_then(Value::as_str) {
        Some(s) => s,
        None => return Err("cwd must be a string".to_string()),
    };
    if cwd.chars().count() > MAX_CWD_CHARS || cwd.contains('\0') || folder_refused(cwd, windows) {
        let kind = if windows { "a drive-absolute" } else { "an absolute" };
        return Err(format!("cwd must be {kind} path of at most {MAX_CWD_CHARS} characters with no NUL character"));
    }
    let members = match v.get("env") {
        Some(Value::Obj(members)) => members,
        _ => return Err("env must be an object of strings".to_string()),
    };
    if members.len() > MAX_ENV_ENTRIES {
        return Err(format!("env has more than {MAX_ENV_ENTRIES} entries"));
    }
    let mut env: Vec<(String, String)> = Vec::with_capacity(members.len());
    let mut folded: Vec<String> = Vec::with_capacity(members.len());
    for (name, value) in members {
        if name.is_empty() || name.chars().count() > MAX_ENV_NAME_CHARS || name.contains('=') || name.contains('\0') {
            return Err(format!("an environment name must be 1 to {MAX_ENV_NAME_CHARS} characters with no = or NUL character"));
        }
        let value = match value.as_str() {
            Some(s) => s,
            None => return Err("an environment value is not a string".to_string()),
        };
        if value.chars().count() > MAX_ENV_VALUE_CHARS || value.contains('\0') {
            return Err(format!("an environment value is over {MAX_ENV_VALUE_CHARS} characters or holds a NUL character"));
        }
        // Names that differ only in case are refused here on every OS: the
        // app builds a run's environment from a list of its own. (term.launch,
        // which carries a person's own, refuses them on Windows alone.)
        let key = name.to_uppercase();
        if folded.contains(&key) {
            return Err("an environment name is given twice (case ignored)".to_string());
        }
        folded.push(key);
        env.push((name.clone(), value.to_string()));
    }
    Ok(Request { argv, cwd: cwd.to_string(), env, line: exact })
}

/// `line` (plan step L4.10), as the launch's is read (`request.rs`
/// `parse_line`), and given only to `cmd_exe` alone: a non-empty string of
/// at most `MAX_LINE_UNITS` UTF-16 units with no NUL, on Windows, with
/// `argv` holding that program by that full path and nothing else. The
/// path's ASCII letters are compared in any case, as Windows opens it; a
/// path written otherwise (with `/`, another folder's cmd.exe) is refused.
fn parse_line(v: &Value, argv: &[String], windows: bool, cmd_exe: Option<&str>) -> Result<String, String> {
    let line = match v.as_str() {
        Some(s) => s,
        None => return Err("line must be a string".to_string()),
    };
    if !windows {
        return Err("line is for Windows only".to_string());
    }
    if line.encode_utf16().count() > MAX_LINE_UNITS {
        return Err(format!("line is over {MAX_LINE_UNITS} UTF-16 units"));
    }
    if line.contains('\0') {
        return Err("line holds a NUL character".to_string());
    }
    if line.is_empty() {
        return Err("line is empty".to_string());
    }
    if argv.len() != 1 {
        return Err("with line, argv holds the program alone".to_string());
    }
    match cmd_exe {
        Some(cmd) if argv[0].eq_ignore_ascii_case(cmd) => Ok(line.to_string()),
        Some(cmd) => Err(format!("line is given only to cmd.exe in the system folder, named {cmd}")),
        None => Err("line is given only to cmd.exe in the system folder, and SystemRoot does not name a drive-absolute folder here".to_string()),
    }
}

/// The request line and the program's input, from `from`, each within its
/// bound. Nothing past `MAX_INPUT_BYTES` and one byte is read.
pub fn read_request(from: &mut impl BufRead) -> Result<(Request, Vec<u8>), String> {
    let mut line = Vec::new();
    if let Err(e) = from.by_ref().take(MAX_REQUEST_BYTES as u64).read_until(b'\n', &mut line) {
        return Err(format!("standard input cannot be read: {e}"));
    }
    if line.last() != Some(&b'\n') {
        return Err(format!("standard input does not start with a request line of at most {} KiB", MAX_REQUEST_BYTES / 1024));
    }
    line.pop();
    let request = parse_request(&line)?;
    let mut input = Vec::new();
    if let Err(e) = from.by_ref().take(MAX_INPUT_BYTES as u64 + 1).read_to_end(&mut input) {
        return Err(format!("standard input cannot be read: {e}"));
    }
    if input.len() > MAX_INPUT_BYTES {
        return Err(format!("the program's input is over {} MiB, so nothing was started", MAX_INPUT_BYTES / (1024 * 1024)));
    }
    Ok((request, input))
}

/// The result line, without its line end.
pub fn result_line(nonce: &str, o: &Outcome) -> String {
    let num = |n: Option<i64>| n.map_or(Value::Null, |n| Value::Num(n.to_string()));
    let body = Value::obj(vec![("code", num(o.code)), ("signal", num(o.signal.map(i64::from))), ("timeout", Value::Bool(o.timeout)), ("cut", Value::Bool(o.cut))]);
    format!("{RESULT_PREFIX} {nonce} {}", body.to_json())
}

/// One line on standard error, then the exit status. Not eprintln!: it panics
/// when standard error is closed, as it is once the ssh link has dropped.
fn said(code: u8, msg: &str) -> u8 {
    let _ = writeln!(io::stderr(), "aicc-helper: run: {msg}");
    code
}

/// What the threads tell the one that waits.
enum Event {
    /// The program exited (on macOS and Linux it is not reaped yet).
    Exited,
    /// Its standard output ended, and everything it printed was copied.
    OutputDone,
    /// It printed more than `MAX_OUTPUT_BYTES`.
    Cut,
    /// This mode's standard output cannot be written: the exec closed.
    Closed,
}

/// The copy of the program's output, shared with the thread that copies it:
/// once `sealed`, nothing more is copied, so the result line is the last line.
#[derive(Default)]
struct Copied {
    sealed: bool,
    total: usize,
    /// The last byte copied was not a line end.
    open_line: bool,
    cut: bool,
}

/// Copy the program's standard output to this mode's, up to the cap.
fn copy_output(mut from: impl Read, copied: &Mutex<Copied>, events: &Sender<Event>) {
    let mut buf = vec![0u8; CHUNK];
    loop {
        let n = match from.read(&mut buf) {
            Ok(0) => {
                let _ = events.send(Event::OutputDone);
                return;
            }
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => {
                let _ = events.send(Event::OutputDone);
                return;
            }
        };
        let mut c = match copied.lock() {
            Ok(c) => c,
            Err(_) => return,
        };
        if c.sealed {
            return;
        }
        let room = MAX_OUTPUT_BYTES - c.total;
        let take = n.min(room);
        if take > 0 {
            let stdout = io::stdout();
            let mut out = stdout.lock();
            if out.write_all(&buf[..take]).and_then(|_| out.flush()).is_err() {
                drop(c);
                let _ = events.send(Event::Closed);
                return;
            }
            c.total += take;
            c.open_line = buf[take - 1] != b'\n';
        }
        if n > room {
            c.cut = true;
            drop(c);
            let _ = events.send(Event::Cut);
            return;
        }
    }
}

/// Copy the program's standard error to this mode's, up to its cap; the rest
/// is read and dropped, so the program is never held by a full pipe.
fn copy_errors(mut from: impl Read) {
    let mut buf = vec![0u8; CHUNK];
    let mut total = 0usize;
    loop {
        let n = match from.read(&mut buf) {
            Ok(0) => return,
            Ok(n) => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(_) => return,
        };
        let take = n.min(MAX_ERROR_BYTES - total);
        if take > 0 {
            let _ = io::stderr().write_all(&buf[..take]);
            total += take;
        }
    }
}

/// Wait for `OutputDone` until `deadline`; true when it came. A `Closed`
/// that comes first is remembered in `closed`.
fn output_done_by(events: &Receiver<Event>, deadline: Instant, closed: &mut bool) -> bool {
    loop {
        match events.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            Ok(Event::OutputDone) => return true,
            Ok(Event::Closed) => *closed = true,
            Ok(_) => {}
            Err(_) => return false,
        }
    }
}

/// The process bounds of this mode, for the limits reading too (`reading.rs`):
/// the program in a session of its own on macOS and Linux, in a job of its own
/// on Windows, and ended with everything it started.
pub(crate) use sys::{start_quiet, ExitWait, Program};

/// The program on macOS and Linux: a child leading its own session.
#[cfg(unix)]
mod sys {
    use super::{Request, GRACE, KILL_WAIT};
    use crate::pty::{session_left, signal_session};
    use std::io;
    use std::os::unix::process::{CommandExt, ExitStatusExt};
    use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, ExitStatus, Stdio};
    use std::thread;
    use std::time::{Duration, Instant};

    /// The started program, and how it ended once it is reaped.
    pub(crate) struct Program {
        child: Child,
        status: Option<ExitStatus>,
    }

    /// This mode's ends of the program's three pipes.
    pub(super) struct Pipes {
        pub(super) input: Option<ChildStdin>,
        pub(super) output: Option<ChildStdout>,
        pub(super) errors: Option<ChildStderr>,
    }

    /// What the exit watch thread waits on: the program's id.
    pub(crate) struct ExitWait(libc::pid_t);

    impl ExitWait {
        /// Block until the program has exited, leaving it unreaped (as
        /// `pty::unix::ExitWatch::wait`), so its id still names its session.
        pub(crate) fn wait(self) {
            loop {
                // SAFETY: siginfo_t is plain data; all zero bytes is a value it can hold.
                let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
                // SAFETY: `info` is a siginfo_t this call may write; the id is this mode's own
                // child, and WNOWAIT leaves it unreaped.
                let rc = unsafe { libc::waitid(libc::P_PID, self.0 as libc::id_t, &mut info, libc::WEXITED | libc::WNOWAIT) };
                if rc == 0 {
                    return;
                }
                match io::Error::last_os_error().raw_os_error() {
                    Some(libc::EINTR) => continue,
                    _ => return,
                }
            }
        }
    }

    /// The program with only the request's environment, in its folder.
    fn command(request: &Request) -> Command {
        // The program alone is waited for, through `waitid` and `try_wait`, so
        // SIGCHLD must not be ignored (a starter may leave it so).
        // SAFETY: a plain call that sets one signal's action to the default; no
        // handler is installed.
        unsafe {
            libc::signal(libc::SIGCHLD, libc::SIG_DFL);
        }
        let mut cmd = Command::new(&request.argv[0]);
        cmd.args(&request.argv[1..])
            .env_clear()
            .envs(request.env.iter().map(|(k, v)| (k.as_str(), v.as_str())))
            .current_dir(&request.cwd);
        // A new session, and with it a new process group whose id is the
        // program's: the whole of what it starts can be ended at once.
        // SAFETY: the closure runs between fork and exec and calls only `setsid`,
        // which is async-signal-safe; it touches no lock and allocates nothing
        // but the error it returns.
        unsafe {
            cmd.pre_exec(|| if libc::setsid() == -1 { Err(io::Error::last_os_error()) } else { Ok(()) });
        }
        cmd
    }

    /// The started program and its exit watch.
    fn spawn(mut cmd: Command) -> Result<(Child, ExitWait), String> {
        // Never while a bind on another thread of a holder has the umask
        // changed: the program would keep that mask for its whole life
        // (`umask.rs`).
        let _steady = crate::umask::steady();
        let child = cmd.spawn().map_err(|e| format!("the program could not be started: {e}"))?;
        let wait = ExitWait(child.id() as libc::pid_t);
        Ok((child, wait))
    }

    /// Start the program with only the request's environment, in a session
    /// of its own; on a failure, the line to say.
    pub(super) fn start(request: &Request) -> Result<(Program, Pipes, ExitWait), String> {
        let mut cmd = command(request);
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let (mut child, wait) = spawn(cmd)?;
        let pipes = Pipes { input: child.stdin.take(), output: child.stdout.take(), errors: child.stderr.take() };
        Ok((Program { child, status: None }, pipes, wait))
    }

    /// As `start`, with its standard input, output and error the null device:
    /// nothing is written to it and nothing of it is read.
    pub(crate) fn start_quiet(request: &Request) -> Result<(Program, ExitWait), String> {
        let mut cmd = command(request);
        cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        let (child, wait) = spawn(cmd)?;
        Ok((Program { child, status: None }, wait))
    }

    impl Program {
        /// End the program's whole session (`end_session`); its exit code and
        /// the signal that ended it, as far as it was reaped.
        pub(crate) fn end(&mut self) -> (Option<i64>, Option<i32>) {
            end_session(&mut self.child, &mut self.status);
            (self.status.and_then(|s| s.code()).map(i64::from), self.status.and_then(|s| s.signal()))
        }
    }

    /// True when this mode's standard output has gone away (the exec closed):
    /// `poll` reports an error or a hangup on it.
    pub(super) fn stdout_closed() -> bool {
        let mut fd = libc::pollfd { fd: 1, events: 0, revents: 0 };
        // SAFETY: `fd` is one valid pollfd, and the count says one.
        let rc = unsafe { libc::poll(&mut fd, 1, 0) };
        rc > 0 && (fd.revents & (libc::POLLERR | libc::POLLHUP | libc::POLLNVAL)) != 0
    }

    /// True once the program has been reaped (`status` keeps how it ended).
    fn reaped(child: &mut Child, status: &mut Option<ExitStatus>) -> bool {
        if status.is_some() {
            return true;
        }
        if let Ok(Some(s)) = child.try_wait() {
            *status = Some(s);
            return true;
        }
        false
    }

    /// True when the program has been reaped and nothing is left in its session.
    fn over(child: &mut Child, status: &mut Option<ExitStatus>, sid: libc::pid_t) -> bool {
        reaped(child, status) && !session_left(sid)
    }

    /// End the program's whole session, as a holder ends a tree
    /// (`pty::unix::Pty::end_tree`): nothing when it has exited and left nothing,
    /// else a hangup, `GRACE` to go, then a kill, and the program reaped.
    fn end_session(child: &mut Child, status: &mut Option<ExitStatus>) {
        let sid = child.id() as libc::pid_t;
        if sid <= 1 {
            // Never group 0 (this one's) or 1; such an id is not a child's.
            return;
        }
        if over(child, status, sid) {
            return;
        }
        signal_session(sid, libc::SIGHUP);
        signal_session(sid, libc::SIGCONT);
        let deadline = Instant::now() + GRACE;
        while Instant::now() < deadline {
            thread::sleep(Duration::from_millis(20));
            if over(child, status, sid) {
                return;
            }
        }
        signal_session(sid, libc::SIGKILL);
        let deadline = Instant::now() + KILL_WAIT;
        while !reaped(child, status) && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
    }
}

/// The program on Windows: a child held in a job of this mode's, with three
/// pipes and nothing else inherited.
#[cfg(windows)]
mod sys {
    use super::{Request, KILL_WAIT};
    use crate::cmdline::build_command_line;
    use crate::pty::{check_env, env_block, merge_env, new_job, own_vars};
    use crate::winproc::{self, close, create_process_env, os_error, wide, AttrList, EXTENDED_STARTUPINFO_PRESENT, STARTF_USESTDHANDLES};
    use std::fs::File;
    use std::io;
    use std::os::windows::io::{FromRawHandle, IntoRawHandle, RawHandle};
    use windows_sys::Win32::Foundation::{DuplicateHandle, SetHandleInformation, HANDLE, HANDLE_FLAG_INHERIT};
    use windows_sys::Win32::System::JobObjects::{AssignProcessToJobObject, TerminateJobObject};
    use windows_sys::Win32::System::Pipes::CreatePipe;
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, ResumeThread, TerminateProcess, WaitForSingleObject, INFINITE, PROCESS_SYNCHRONIZE, STARTUPINFOEXW,
    };

    /// `CREATE_SUSPENDED`: the program runs only once it is in the job.
    const CREATE_SUSPENDED: u32 = 0x0000_0004;
    /// `CREATE_UNICODE_ENVIRONMENT`: the environment block is UTF-16.
    const CREATE_UNICODE_ENVIRONMENT: u32 = 0x0000_0400;
    /// `CREATE_NO_WINDOW`: a console of its own with no window, which what
    /// it starts shares, so nothing it starts opens a window.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    /// The code Windows leaves a process this mode ends with.
    const ENDED_CODE: u32 = 1;

    /// A handle, closed when dropped unless it was taken.
    struct Owned(usize);

    impl Owned {
        fn take(mut self) -> usize {
            std::mem::replace(&mut self.0, 0)
        }
    }

    impl Drop for Owned {
        fn drop(&mut self) {
            if self.0 != 0 {
                // SAFETY: a non-zero value is an open handle this value owns;
                // `take` leaves 0, so it is closed here once and no other way.
                unsafe { close(self.0) };
            }
        }
    }

    /// The started program and its job. Dropped, the job's last handle
    /// closes, which ends whatever is still in it.
    pub(crate) struct Program {
        process: Owned,
        job: Owned,
    }

    /// This mode's ends of the program's three pipes.
    pub(super) struct Pipes {
        pub(super) input: Option<File>,
        pub(super) output: Option<File>,
        pub(super) errors: Option<File>,
    }

    /// What the exit watch thread waits on: a handle to the program that
    /// can only wait (`SYNCHRONIZE`), its own, closed when it is dropped.
    pub(crate) struct ExitWait(Owned);

    impl ExitWait {
        /// Block until the program has exited.
        pub(crate) fn wait(self) {
            // SAFETY: the handle is the SYNCHRONIZE-only copy this value owns; it
            // stays open until `self` drops, after the wait.
            unsafe { WaitForSingleObject(self.0 .0 as HANDLE, INFINITE) };
        }
    }

    /// One anonymous pipe: its reading end, then its writing end.
    fn pipe(what: &str) -> io::Result<(Owned, Owned)> {
        let mut read: HANDLE = std::ptr::null_mut();
        let mut write: HANDLE = std::ptr::null_mut();
        // SAFETY: both out places are locals this call may write; no security
        // attributes (null), so neither end is inheritable until it is made so.
        if unsafe { CreatePipe(&mut read, &mut write, std::ptr::null(), 0) } == 0 {
            return Err(os_error(what));
        }
        Ok((Owned(read as usize), Owned(write as usize)))
    }

    /// What a start that failed says.
    fn failed(e: io::Error) -> String {
        format!("the program could not be started: {e}")
    }

    /// Start the program with the request's environment over this mode's
    /// own, held in a new job before it runs; on a failure, the line to say,
    /// and nothing runs.
    pub(super) fn start(request: &Request) -> Result<(Program, Pipes, ExitWait), String> {
        // The request's variables laid over this mode's own, as a launch on
        // the holder's own environment is (plan step L4.7), with no folder put
        // in front of Path.
        let env = merge_env(&own_vars(), &request.env, &[]);
        let (child_in, input) = pipe("CreatePipe (standard input)").map_err(failed)?;
        let (output, child_out) = pipe("CreatePipe (standard output)").map_err(failed)?;
        let (errors, child_err) = pipe("CreatePipe (standard error)").map_err(failed)?;
        let (program, watch) = in_a_job(request, &env, [child_in, child_out, child_err])?;
        // SAFETY: each is an open pipe end this mode owns; `take` gives up the
        // Owned's close, so the File closes it, once.
        let file = |end: Owned| Some(unsafe { File::from_raw_handle(end.take() as RawHandle) });
        Ok((program, Pipes { input: file(input), output: file(output), errors: file(errors) }, watch))
    }

    /// As `start`, with `request.env` the whole environment and the program's
    /// standard input, output and error the null device: nothing is written to
    /// it and nothing of it is read.
    pub(crate) fn start_quiet(request: &Request) -> Result<(Program, ExitWait), String> {
        let nul = || std::fs::OpenOptions::new().read(true).write(true).open("NUL").map_err(failed);
        // Three handles of their own: a handle list may not name one twice.
        let ends = [nul()?, nul()?, nul()?].map(|file| Owned(file.into_raw_handle() as usize));
        in_a_job(request, &request.env, ends)
    }

    /// Start the program with `env` as its environment and `ends` as its
    /// standard input, output and error, which are closed here once it holds
    /// them, held in a new job before it runs.
    fn in_a_job(request: &Request, env: &[(String, String)], ends: [Owned; 3]) -> Result<(Program, ExitWait), String> {
        // Checked before a block is made of them.
        check_env(env).map_err(failed)?;
        let block = env_block(env);
        let app = wide(&request.argv[0]);
        // The request's exact line (cmd.exe from the system folder alone,
        // plan step L4.10), else one built from argv as the holder builds one.
        let cmdline = request.line.clone().unwrap_or_else(|| build_command_line(&request.argv));
        let cwd = wide(&request.cwd);
        // SAFETY: `new_job` has no precondition; the handle it returns is owned
        // by the `Owned` made here.
        let job = Owned(unsafe { new_job() }.map_err(failed)?);
        let handles = [ends[0].0, ends[1].0, ends[2].0];
        // A handle in the list must be inheritable; only the program's ends
        // are, and only until they are closed below. The run mode starts
        // nothing else meanwhile; a holder, which may, hands the reading three
        // handles of the null device alone.
        for end in handles {
            // SAFETY: `end` is the open handle of a value held in `ends`, which
            // is alive until after this loop.
            if unsafe { SetHandleInformation(end as HANDLE, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) } == 0 {
                return Err(failed(os_error("SetHandleInformation")));
            }
        }
        // SAFETY: `app`, `cwd` and `block` are NUL-ended UTF-16 and `cmdline` is a
        // string, all alive through the call; `handles` are three open,
        // inheritable handles, held by `ends`.
        let started = unsafe { create(&app, &cmdline, &cwd, &block, handles) };
        // The program holds its own ends now, or nothing started: ours close
        // either way, so each pipe ends when the program's end does.
        drop(ends);
        let (process, thread) = started.map_err(failed)?;
        // In the job before it runs, so everything it starts is in it too. A
        // program that is in no job is ended before it ran.
        // SAFETY: both are open handles, owned by `job` and `process` below this point.
        if unsafe { AssignProcessToJobObject(job.0 as HANDLE, process.0 as HANDLE) } == 0 {
            let e = os_error("AssignProcessToJobObject");
            // SAFETY: the process handle is open and owned; the program is still
            // suspended, so this ends it before it ran.
            unsafe { TerminateProcess(process.0 as HANDLE, ENDED_CODE) };
            return Err(failed(e));
        }
        // The exit watch's handle, made before it runs, so a watch that
        // cannot be made leaves nothing run.
        let mut own: HANDLE = std::ptr::null_mut();
        // SAFETY: the pseudo-handle names this process, the source is the open
        // process handle, and `own` is a local this call may write.
        if unsafe { DuplicateHandle(GetCurrentProcess(), process.0 as HANDLE, GetCurrentProcess(), &mut own, PROCESS_SYNCHRONIZE, 0, 0) } == 0 {
            let e = os_error("DuplicateHandle");
            // SAFETY: the job handle is open and owned; this ends the suspended program.
            unsafe { TerminateJobObject(job.0 as HANDLE, ENDED_CODE) };
            return Err(failed(e));
        }
        let watch = ExitWait(Owned(own as usize));
        // SAFETY: `thread` is the open handle of the suspended program's one
        // thread, owned here until it is dropped below.
        if unsafe { ResumeThread(thread.0 as HANDLE) } == u32::MAX {
            let e = os_error("ResumeThread");
            // SAFETY: the job handle is open and owned; this ends the suspended program.
            unsafe { TerminateJobObject(job.0 as HANDLE, ENDED_CODE) };
            return Err(failed(e));
        }
        drop(thread);
        Ok((Program { process, job }, watch))
    }

    /// Create the program suspended, with `ends` as its standard input,
    /// output and error and no other handle inherited; its process and
    /// thread.
    ///
    /// # Safety
    ///
    /// `app`, `cwd` and `block` must be NUL-ended UTF-16 that lives through the
    /// call, and `ends` three open handles that may be inherited.
    unsafe fn create(app: &[u16], cmdline: &str, cwd: &[u16], block: &[u16], ends: [usize; 3]) -> io::Result<(Owned, Owned)> {
        let mut attrs = AttrList::handle_list(&ends)?;
        // SAFETY: STARTUPINFOEXW is plain data; all zero bytes is its empty value.
        let mut startup: STARTUPINFOEXW = std::mem::zeroed();
        startup.StartupInfo.cb = std::mem::size_of::<STARTUPINFOEXW>() as u32;
        startup.StartupInfo.dwFlags |= STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = ends[0] as HANDLE;
        startup.StartupInfo.hStdOutput = ends[1] as HANDLE;
        startup.StartupInfo.hStdError = ends[2] as HANDLE;
        startup.lpAttributeList = attrs.as_ptr() as _;
        let flags = EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW;
        // Inheritance is asked for, and limited to the list.
        // SAFETY: the buffers are the caller's (see Safety above); `startup`
        // points at `attrs`, which lives until after the call.
        let info = create_process_env(app, cmdline, cwd, &startup, flags, true, Some(block))?;
        drop(attrs);
        Ok((Owned(info.hProcess as usize), Owned(info.hThread as usize)))
    }

    impl Program {
        /// End the program's whole job at once, as a holder ends a terminal's
        /// (`pty::Pty::end_tree`): with no console of this mode's, there is no
        /// hangup to send first. Its exit code when it had exited by itself
        /// before the end, else none; never a signal.
        pub(crate) fn end(&mut self) -> (Option<i64>, Option<i32>) {
            let code = winproc::exit_code(self.process.0).ok().flatten().map(i64::from);
            // SAFETY: the job handle is open and owned by `self`.
            unsafe { TerminateJobObject(self.job.0 as HANDLE, ENDED_CODE) };
            if code.is_none() {
                let _ = winproc::exit_code_within(self.process.0, KILL_WAIT.as_millis() as u32);
            }
            (code, None)
        }
    }

    /// Always false: the writing end of a pipe this mode is handed cannot be
    /// asked whether its reader has gone, so the close is learnt from the
    /// next write that fails (`copy_output`), and otherwise as the module's
    /// header says.
    pub(super) fn stdout_closed() -> bool {
        false
    }
}

/// Run the mode: read the request, start the program, copy its output, end
/// its session (on Windows its job), write the result line, and return the
/// exit status. The command line is `main.rs`'s.
pub fn run(nonce: &str, timeout: Duration) -> u8 {
    let (request, input) = match read_request(&mut io::stdin().lock()) {
        Ok(r) => r,
        Err(why) => return said(EXIT_NOT_RUN, &why),
    };
    match std::fs::metadata(&request.argv[0]) {
        Ok(m) if m.is_file() => {}
        _ => return said(EXIT_NOT_RUN, &format!("the program {} is not a file there, so nothing was started", request.argv[0])),
    }
    match std::fs::metadata(&request.cwd) {
        Ok(m) if m.is_dir() => {}
        _ => return said(EXIT_NOT_RUN, &format!("the folder {} is not there, so nothing was started", request.cwd)),
    }
    let (mut program, pipes, exit_wait) = match sys::start(&request) {
        Ok(started) => started,
        Err(why) => return said(EXIT_NOT_RUN, &why),
    };
    let started = Instant::now();
    let copied = Arc::new(Mutex::new(Copied::default()));
    let (events_tx, events) = mpsc::channel::<Event>();
    if let Some(mut stdin) = pipes.input {
        let _ = thread::Builder::new().spawn(move || {
            // Then its standard input closes (dropped). A program that does
            // not read it gets a closed pipe: not this mode's failure.
            let _ = stdin.write_all(&input);
        });
    }
    if let Some(out) = pipes.output {
        let tx = events_tx.clone();
        let c = Arc::clone(&copied);
        let _ = thread::Builder::new().spawn(move || copy_output(out, &c, &tx));
    }
    // The copy of its errors says when it is done, so none it read is lost
    // when this mode exits.
    let (errors_tx, errors_done) = mpsc::channel::<()>();
    match pipes.errors {
        Some(err) => {
            let _ = thread::Builder::new().spawn(move || {
                copy_errors(err);
                let _ = errors_tx.send(());
            });
        }
        None => drop(errors_tx),
    }
    {
        let tx = events_tx.clone();
        let _ = thread::Builder::new().spawn(move || {
            exit_wait.wait();
            let _ = tx.send(Event::Exited);
        });
    }
    drop(events_tx);

    let deadline = started + timeout;
    let mut timed_out = false;
    let mut closed = false;
    let mut cut = false;
    let mut output_done = false;
    loop {
        let now = Instant::now();
        if now >= deadline {
            timed_out = true;
            break;
        }
        if sys::stdout_closed() {
            closed = true;
            break;
        }
        match events.recv_timeout(WATCH_EVERY.min(deadline.saturating_duration_since(now))) {
            Ok(Event::Exited) => break,
            Ok(Event::OutputDone) => output_done = true,
            Ok(Event::Cut) => {
                cut = true;
                break;
            }
            Ok(Event::Closed) => {
                closed = true;
                break;
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }

    let (code, signal) = program.end();
    // What the program printed before its end is still in the pipe: copy it,
    // unless the copy has stopped already.
    if !output_done && !cut && !closed {
        output_done_by(&events, Instant::now() + DRAIN_WAIT, &mut closed);
    }
    if closed {
        return said(EXIT_NOT_RUN, &format!("the exec closed before the program ended, so its {ENDED} was ended"));
    }
    // And what it wrote on standard error, within the same bound.
    let _ = errors_done.recv_timeout(DRAIN_WAIT);
    // Sealed first, so nothing the copy still holds comes after the result line.
    let mut c = match copied.lock() {
        Ok(c) => c,
        Err(p) => p.into_inner(),
    };
    c.sealed = true;
    let outcome = Outcome { code, signal, timeout: timed_out, cut: cut || c.cut };
    let lead = if c.open_line { "\n" } else { "" };
    let stdout = io::stdout();
    let mut out = stdout.lock();
    if writeln!(out, "{lead}{}", result_line(nonce, &outcome)).and_then(|_| out.flush()).is_err() {
        return said(EXIT_NOT_RUN, "the result line could not be written: the exec closed");
    }
    EXIT_DONE
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A program path on this system, for the tests that read a request
    /// through `read_request`.
    const PROGRAM: &str = if cfg!(windows) { "C:\\\\bin\\\\cat.exe" } else { "/bin/cat" };
    const FOLDER: &str = if cfg!(windows) { "C:\\\\" } else { "/" };
    /// cmd.exe in a system folder, as `system_cmd_exe` makes it there.
    const CMD: &str = "C:\\Windows\\System32\\cmd.exe";

    /// Plan step L4.10: a Windows request with `line` and cmd.exe from the
    /// system folder alone reads, the path's ASCII letters in any case; the
    /// line is kept as it is. Off Windows, with no such cmd.exe, with any
    /// other program, with arguments beside it, and for a line that is not a
    /// non-empty string within its bound with no NUL, it is refused, each
    /// with its own words; a request with no line has none.
    #[test]
    fn a_line_is_taken_only_with_cmd_exe_from_the_system_folder_alone() {
        let with = |argv: &[&str], line: Value| {
            let argv = Value::Arr(argv.iter().map(|a| Value::str(a)).collect());
            Value::obj(vec![("argv", argv), ("cwd", Value::str("C:\\")), ("env", Value::Obj(Vec::new())), ("line", line)]).to_json()
        };
        let shim = "\"C:\\Windows\\System32\\cmd.exe\" /d /v:off /s /c \"\"C:\\npm\\tool.cmd\" \"a b\" \"c&d\"\"";
        for program in [CMD, "c:\\windows\\system32\\CMD.EXE"] {
            let r = parse_request_on(with(&[program], Value::str(shim)).as_bytes(), true, Some(CMD)).unwrap_or_else(|e| panic!("{program}: {e}"));
            assert_eq!(r.line.as_deref(), Some(shim));
            assert_eq!(r.argv, vec![program.to_string()]);
        }
        let none = parse_request_on(br#"{"argv":["C:\\x\\tool.exe"],"cwd":"C:\\","env":{}}"#, true, Some(CMD)).unwrap();
        assert_eq!(none.line, None);
        let refused = |argv: &[&str], line: Value, windows: bool, cmd: Option<&str>| parse_request_on(with(argv, line).as_bytes(), windows, cmd).expect_err("refused");
        assert!(refused(&["/bin/sh"], Value::str("/bin/sh -c x"), false, None).contains("line is for Windows only"));
        assert!(refused(&[CMD], Value::str(shim), true, None).contains("SystemRoot does not name a drive-absolute folder"));
        for other in ["C:\\Windows\\SysWOW64\\cmd.exe", "C:/Windows/System32/cmd.exe", "D:\\Windows\\System32\\cmd.exe", "C:\\x\\tool.exe", "C:\\Windows\\System32\\cmd.com"] {
            let why = refused(&[other], Value::str(shim), true, Some(CMD));
            assert!(why.contains("line is given only to cmd.exe in the system folder, named C:\\Windows\\System32\\cmd.exe"), "{other}: {why}");
        }
        assert!(refused(&[CMD, "/d"], Value::str(shim), true, Some(CMD)).contains("argv holds the program alone"));
        assert!(refused(&[CMD], Value::str(""), true, Some(CMD)).contains("line is empty"));
        assert!(refused(&[CMD], Value::str("a\u{0}b"), true, Some(CMD)).contains("NUL"));
        assert!(refused(&[CMD], Value::Num("1".into()), true, Some(CMD)).contains("line must be a string"));
        assert!(refused(&[CMD], Value::str(&"x".repeat(MAX_LINE_UNITS + 1)), true, Some(CMD)).contains("over 32766 UTF-16 units"));
        // At its bound, in UTF-16 units: a letter outside the BMP is two.
        assert!(parse_request_on(with(&[CMD], Value::str(&"x".repeat(MAX_LINE_UNITS))).as_bytes(), true, Some(CMD)).is_ok());
        assert!(refused(&[CMD], Value::str(&format!("{}\u{1F600}", "x".repeat(MAX_LINE_UNITS - 1))), true, Some(CMD)).contains("UTF-16 units"));
        // Given twice, or beside a field the request does not take.
        let twice = format!(r#"{{"argv":["{0}"],"cwd":"C:\\","env":{{}},"line":"a","line":"b"}}"#, CMD.replace('\\', "\\\\"));
        assert!(parse_request_on(twice.as_bytes(), true, Some(CMD)).unwrap_err().contains("exactly argv, cwd and env"));
        let extra = format!(r#"{{"argv":["{0}"],"cwd":"C:\\","env":{{}},"line":"a","shell":"x"}}"#, CMD.replace('\\', "\\\\"));
        assert!(parse_request_on(extra.as_bytes(), true, Some(CMD)).unwrap_err().contains("exactly argv, cwd and env"));
    }

    /// Plan step L4.10: cmd.exe in the system folder is made from this
    /// process's SystemRoot on Windows, and there is none elsewhere.
    #[test]
    fn the_system_cmd_exe_is_windows_own() {
        let got = system_cmd_exe();
        if cfg!(windows) {
            let root = std::env::var("SystemRoot").expect("SystemRoot is set");
            assert_eq!(got, Some(format!("{}\\System32\\cmd.exe", root.trim_end_matches(['\\', '/']))));
        } else {
            assert_eq!(got, None);
        }
    }

    #[test]
    fn the_exit_statuses_and_limits_are_the_protocols() {
        assert_eq!((EXIT_DONE, EXIT_NOT_RUN, EXIT_USAGE), (0, 1, 2));
        assert_eq!((MIN_TIMEOUT_SECS, MAX_TIMEOUT_SECS), (30, 900));
        assert_eq!((MAX_REQUEST_BYTES, MAX_INPUT_BYTES, MAX_OUTPUT_BYTES, MAX_ERROR_BYTES), (64 * 1024, 2 * 1024 * 1024, 4 * 1024 * 1024, 64 * 1024));
        assert_eq!((GRACE, DRAIN_WAIT), (Duration::from_secs(2), Duration::from_secs(2)));
    }

    #[test]
    fn the_timeout_is_whole_seconds_from_30_to_900() {
        assert_eq!(parse_timeout("30"), Some(30));
        assert_eq!(parse_timeout("330"), Some(330));
        assert_eq!(parse_timeout("900"), Some(900));
        for bad in ["", "0", "1", "29", "901", "1000", "-1", "+50", "50s", " 50", "50.0", "030", "0900"] {
            assert_eq!(parse_timeout(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn the_nonce_is_32_lower_case_hex_characters() {
        assert_eq!(parse_nonce("0123456789abcdef0123456789abcdef"), Some("0123456789abcdef0123456789abcdef"));
        for bad in ["", "0123456789ABCDEF0123456789ABCDEF", "0123456789abcdef0123456789abcde", "0123456789abcdef0123456789abcdef0", "0123456789abcdef 123456789abcdef"] {
            assert_eq!(parse_nonce(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn a_request_of_the_three_fields_reads() {
        let r = parse_request_on(br#"{"argv":["/bin/echo","a b","$(x)"],"cwd":"/tmp","env":{"HOME":"/h","A_1":""}}"#, false, None).unwrap();
        assert_eq!(r.argv, vec!["/bin/echo", "a b", "$(x)"]);
        assert_eq!(r.cwd, "/tmp");
        assert_eq!(r.env, vec![("HOME".to_string(), "/h".to_string()), ("A_1".to_string(), String::new())]);
        // The bounds term.launch has, at the bound.
        let at = format!(r#"{{"argv":["/{}"],"cwd":"/{}","env":{{"{}":"{}"}}}}"#, "a".repeat(MAX_ARG_CHARS - 1), "c".repeat(MAX_CWD_CHARS - 1), "N".repeat(MAX_ENV_NAME_CHARS), "v".repeat(MAX_ENV_VALUE_CHARS));
        assert!(parse_request_on(at.as_bytes(), false, None).is_ok());
    }

    #[test]
    fn any_other_request_is_refused() {
        for bad in [
            &b"not json"[..],
            br#"[]"#,
            br#"{"argv":["/bin/echo"],"cwd":"/"}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":{},"shell":true}"#,
            br#"{"argv":["/bin/echo"],"argv":["/bin/sh"],"cwd":"/","env":{}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","cwd":"/tmp","env":{}}"#,
            br#"{"argv":[],"cwd":"/","env":{}}"#,
            br#"{"argv":["echo"],"cwd":"/","env":{}}"#,
            br#"{"argv":["./echo"],"cwd":"/","env":{}}"#,
            br#"{"argv":["/bin/echo",1],"cwd":"/","env":{}}"#,
            br#"{"argv":"/bin/echo","cwd":"/","env":{}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"tmp","env":{}}"#,
            br#"{"argv":["/bin/echo"],"cwd":1,"env":{}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":{"A=B":"x"}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":{"":"x"}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":{"A":"x","A":"y"}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":{"Path":"x","PATH":"y"}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":{"A":1}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":[]}"#,
            br#"{"argv":["/bin/ec\u0000ho"],"cwd":"/","env":{}}"#,
            br#"{"argv":["/bin/echo"],"cwd":"/","env":{"A":"x\u0000"}}"#,
        ] {
            assert!(parse_request_on(bad, false, None).is_err(), "{}", String::from_utf8_lossy(bad));
        }
        let over = |argv: String, cwd: String, env: String| format!(r#"{{"argv":[{argv}],"cwd":"{cwd}","env":{{{env}}}}}"#);
        let many: Vec<String> = (0..=MAX_ARGV_ITEMS).map(|i| format!("\"/a{i}\"")).collect();
        for line in [
            over(many.join(","), "/".into(), String::new()),
            over(format!("\"/{}\"", "a".repeat(MAX_ARG_CHARS)), "/".into(), String::new()),
            over("\"/x\"".into(), format!("/{}", "c".repeat(MAX_CWD_CHARS)), String::new()),
            over("\"/x\"".into(), "/".into(), format!("\"{}\":\"v\"", "N".repeat(MAX_ENV_NAME_CHARS + 1))),
            over("\"/x\"".into(), "/".into(), format!("\"N\":\"{}\"", "v".repeat(MAX_ENV_VALUE_CHARS + 1))),
            over("\"/x\"".into(), "/".into(), (0..=MAX_ENV_ENTRIES).map(|i| format!("\"N{i}\":\"\"")).collect::<Vec<_>>().join(",")),
        ] {
            assert!(parse_request_on(line.as_bytes(), false, None).is_err(), "{} bytes", line.len());
        }
    }

    /// On Windows the program and the folder are drive-absolute, and the
    /// program is neither a batch file nor a name Windows opens as another
    /// (the rule `start` keeps); the rest of the request reads as elsewhere.
    #[test]
    fn a_windows_request_names_drive_absolute_paths_and_no_batch_file() {
        let r = parse_request_on(br#"{"argv":["C:\\Program Files\\x\\tool.exe","a b"],"cwd":"D:/work","env":{"Path":"C:\\bin"}}"#, true, Some(CMD)).unwrap();
        assert_eq!(r.argv, vec!["C:\\Program Files\\x\\tool.exe", "a b"]);
        assert_eq!(r.cwd, "D:/work");
        assert_eq!(r.env, vec![("Path".to_string(), "C:\\bin".to_string())]);
        let refused = |program: &str, cwd: &str| {
            let line = format!(r#"{{"argv":[{}],"cwd":{},"env":{{}}}}"#, Value::str(program).to_json(), Value::str(cwd).to_json());
            parse_request_on(line.as_bytes(), true, Some(CMD)).err()
        };
        for program in ["tool.exe", "C:tool.exe", "\\x\\tool.exe", "/bin/echo", "\\\\server\\share\\tool.exe", "\\\\?\\C:\\x\\tool.exe", "\\\\.\\C:\\x\\tool.exe"] {
            let why = refused(program, "C:\\").unwrap_or_else(|| panic!("{program:?} was taken"));
            assert!(why.contains("drive-absolute"), "{program:?}: {why}");
        }
        for program in ["C:\\x\\tool.exe.", "C:\\x\\tool.exe ", "C:\\x\\tool.cmd\\.", "C:\\x\\sub\\..\\tool.exe", "C:\\x\\tool.exe\\", "C:/x/tool.exe/"] {
            let why = refused(program, "C:\\").unwrap_or_else(|| panic!("{program:?} was taken"));
            assert!(why.contains("Windows opens by another name"), "{program:?}: {why}");
        }
        for program in ["C:\\x\\tool.cmd", "C:\\x\\tool.BAT", "C:/x/tool.Cmd"] {
            let why = refused(program, "C:\\").unwrap_or_else(|| panic!("{program:?} was taken"));
            assert!(why.contains("batch file"), "{program:?}: {why}");
        }
        for cwd in ["tmp", "C:tmp", "\\tmp", "/tmp", "\\\\server\\share"] {
            let why = refused("C:\\x\\tool.exe", cwd).unwrap_or_else(|| panic!("{cwd:?} was taken"));
            assert!(why.contains("cwd must be a drive-absolute path"), "{cwd:?}: {why}");
        }
        // And a Windows path is no path on macOS and Linux.
        assert!(parse_request_on(br#"{"argv":["C:\\x\\tool.exe"],"cwd":"/","env":{}}"#, false, None).is_err());
        assert!(parse_request_on(br#"{"argv":["/bin/echo"],"cwd":"C:\\","env":{}}"#, false, None).is_err());
    }

    #[test]
    fn the_request_line_and_the_input_are_read_within_their_bounds() {
        let line = format!(r#"{{"argv":["{PROGRAM}"],"cwd":"{FOLDER}","env":{{}}}}"#).into_bytes();
        let mut ok = line.clone();
        ok.push(b'\n');
        ok.extend_from_slice(b"the prompt\n{\"not\":\"a request\"}");
        let (r, input) = read_request(&mut &ok[..]).unwrap();
        assert_eq!(r.argv, vec![PROGRAM.replace("\\\\", "\\")]);
        assert_eq!(input, b"the prompt\n{\"not\":\"a request\"}");
        // No line end: never one line.
        assert!(read_request(&mut &line[..]).is_err());
        // A line past its bound, line end included.
        let mut long = format!(r#"{{"argv":["{PROGRAM}","{}"],"cwd":"{FOLDER}","env":{{}}}}"#, "a".repeat(MAX_REQUEST_BYTES)).into_bytes();
        long.push(b'\n');
        assert!(read_request(&mut &long[..]).is_err());
        // The input at its bound, and one byte past it.
        let mut at = ok[..line.len() + 1].to_vec();
        at.extend(std::iter::repeat(b'x').take(MAX_INPUT_BYTES));
        assert_eq!(read_request(&mut &at[..]).unwrap().1.len(), MAX_INPUT_BYTES);
        at.push(b'x');
        assert!(read_request(&mut &at[..]).unwrap_err().contains("over 2 MiB"));
    }

    /// The limits reading starts its program on a connection's thread of a holder whose clock may bind its endpoint again with the
    /// umask changed (`umask.rs`): the start waits while the umask is not the process's own, as the start of a terminal's child
    /// does. A program started then would keep that mask, and every folder it made would have no search bit.
    #[cfg(unix)]
    #[test]
    fn a_quiet_start_waits_while_the_umask_is_not_the_processs_own() {
        let held = crate::umask::steady();
        let (tx, rx) = mpsc::channel();
        let start = thread::spawn(move || {
            let request = Request { argv: vec!["/bin/sh".to_string(), "-c".to_string(), "exit 0".to_string()], cwd: "/".to_string(), env: Vec::new(), line: None };
            let started = start_quiet(&request);
            let _ = tx.send(());
            started.map(|(mut program, exit)| {
                exit.wait();
                program.end()
            })
        });
        let early = rx.recv_timeout(Duration::from_millis(300)).is_ok();
        drop(held);
        let ended = start.join().expect("the start").expect("the program");
        assert!(!early, "the program was started while the umask could be another's");
        assert_eq!(ended.0, Some(0));
    }

    #[test]
    fn the_result_line_is_the_documented_shape() {
        let n = "0123456789abcdef0123456789abcdef";
        assert_eq!(result_line(n, &Outcome { code: Some(0), signal: None, timeout: false, cut: false }), format!("AICC-RESULT {n} {{\"code\":0,\"signal\":null,\"timeout\":false,\"cut\":false}}"));
        assert_eq!(result_line(n, &Outcome { code: None, signal: Some(9), timeout: true, cut: false }), format!("AICC-RESULT {n} {{\"code\":null,\"signal\":9,\"timeout\":true,\"cut\":false}}"));
        assert_eq!(result_line(n, &Outcome { code: Some(141), signal: None, timeout: false, cut: true }), format!("AICC-RESULT {n} {{\"code\":141,\"signal\":null,\"timeout\":false,\"cut\":true}}"));
        // A Windows code past 31 bits, read unsigned, and none at all.
        assert_eq!(result_line(n, &Outcome { code: Some(3_221_225_477), signal: None, timeout: false, cut: false }), format!("AICC-RESULT {n} {{\"code\":3221225477,\"signal\":null,\"timeout\":false,\"cut\":false}}"));
        assert_eq!(result_line(n, &Outcome { code: None, signal: None, timeout: true, cut: false }), format!("AICC-RESULT {n} {{\"code\":null,\"signal\":null,\"timeout\":true,\"cut\":false}}"));
    }
}
