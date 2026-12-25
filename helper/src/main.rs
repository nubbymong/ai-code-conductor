//! `aicc-helper`: the session helper's command line. The app runs it
//! (`src/main/session-helper/`, and on Windows its `start`, `end`,
//! `console-hosts` and `end-console-host` modes), a held session's CLI runs
//! `hook`, `status` and `mcp`, and the tests run every command. On Windows
//! the app also runs `capture` for Snap (`src/main/snap/`), and `tray` for
//! the tray icon (from 2.1.3-beta.37).
//!
//! ```text
//! aicc-helper version
//! aicc-helper hello --nonce <32 hex> --session <sid> [--state <state>] [--sha256 <64 hex>]
//! aicc-helper selftest [--nonce <32 hex>]
//! aicc-helper hold --store <folder> --session <sid> [--label <text>] [--away <seconds> | --until-ended] [--ring-bytes N] [--detach] [--hook-port] [--announce]
//! aicc-helper list --store <folder>
//! aicc-helper field --file <path under home> (--key <dotted key> | --keys <dotted key>[,...])     (every system; Windows from 2.1.3-beta.30)
//! aicc-helper hook [--store <folder>] [--session <sid>]      (each left out: AICC_HELPER_STORE, AICC_HELPER_SESSION)
//! aicc-helper status [--store <folder>] [--session <sid>]    (the same)
//! aicc-helper mcp --store <folder> --session <sid>
//! aicc-helper bridge --store <folder> --session <sid>
//! aicc-helper run --nonce <32 hex> --timeout <seconds>
//! aicc-helper start [--hide] --cwd <folder> -- <program> [args...]   (Windows only)
//! aicc-helper end --pid <n> --created <t>                            (Windows only)
//! aicc-helper console-hosts [--pid <n> --created <t>]                (Windows only)
//! aicc-helper end-console-host --made-from <t> --made-to <t>         (Windows only)
//! aicc-helper capture --out <folder>                                 (Windows only)
//! aicc-helper clip --store <folder> --session <sid> --as xclip|wl-paste [--real <path>] -- [args...]   (macOS and Linux)
//! aicc-helper wait                                                  (from 2.1.3-beta.30)
//! aicc-helper tools                                                 (from 2.1.3-beta.32)
//! aicc-helper memory                                                (from 2.1.3-beta.34)
//! aicc-helper tray --store <folder> (--app-pid <n> [--open <app .exe>] [--agents] | --end)   (Windows only; from 2.1.3-beta.37)
//! ```
//!
//! `hold` runs one holder (protocol section 15). With `--detach` it starts the
//! holder as a process of its own, in the store folder, waits until it has
//! written its record, prints that record as one JSON line and exits. After 15
//! seconds without it, it kills the holder and fails with one line that says
//! which state the last read found (no record file, one that did not read,
//! another process's, or its own seen only by that read), how long the wait
//! lasted, the longest gap between two checks and how long before the end of
//! the wait the last check began. `hold`
//! exits 3 when a holder for the session is already running, with or without
//! `--detach`. With `--hook-port` (from 0.6.0, ADR-061; the app's own
//! computer only) the holder may open, when the app asks, a loopback port for
//! the session's tool events (`hook_http.rs`). With `--until-ended` (from 2.1.3-beta.19; not with `--away`)
//! the holder has no away clock: it ends with its program, at `term.end`, or
//! with the machine, and its record says so (`"away":null`,
//! `"lifetime":"until-ended"`, `store.rs`). `list` prints every session in
//! the store as one JSON line, removing the records of holders that are
//! gone. `field` prints one string from a JSON file in the user's home
//! folder (`--key`), or one JSON object of several of its keys (`--keys`,
//! from 2.1.3-beta.20), or nothing, and exits 0; only the keys on its list
//! are read (`field.rs`). `hook` passes one hook
//! event, read from standard input, to the session's holder; it always exits
//! 0 and prints nothing (`hook.rs`). `status` passes one status line update,
//! read from standard input, to the session's holder, the same way: it
//! always exits 0, within 2 s, and prints nothing (`status.rs`). Either
//! takes the store and the session from `AICC_HELPER_STORE` and
//! `AICC_HELPER_SESSION` when its options leave them out. `mcp` relays a session's tool server
//! through its holder: standard output carries only the messages, and it
//! exits 0 only when its standard input ended (`relay.rs`). `bridge` carries
//! one connection to a session's holder over its standard input and output,
//! byte for byte, as the app reaches a holder on another machine through
//! `ssh -T`: it exits 0 when the holder closes the connection, 3 with no
//! holder for the session, 2 on a usage error, and 1 otherwise
//! (`bridge.rs`). `clip` (from 2.1.3-beta.21) is the clipboard stand-in a
//! remote session's CLI runs as `xclip` or `wl-paste`: the session's current
//! picture for a list or a read of its type, the real tool for anything else
//! (`clip.rs`).
//! `run` (from 2.1.3-beta.21, on Windows from 2.1.3-beta.30; the one-shot run
//! mode, protocol section 4) starts the one program its request on standard
//! input names, with no shell, copies its output, ends its session (on
//! Windows its job), prints the result line last and exits 0; it exits 1
//! when it starts nothing and 2 on a usage error (`run.rs`). `wait` (from
//! 2.1.3-beta.30, plan step L4.9) reads its standard input to the end, keeps
//! none of it, prints nothing and exits 0; 1 when standard input cannot be
//! read, 2 given any argument (`wait.rs`). It is for a script that holds its
//! exec open for a tab's life, such as the Windows anchor (protocol section 4).
//! `tools` (from 2.1.3-beta.32) prints one line of JSON, the
//! virtual machine and container tools this machine holds, as counts only,
//! and exits 0; 1 when standard output cannot be written, 2 given any
//! argument (`tools.rs`, protocol section 4).
//! `memory` (from 2.1.3-beta.34, lane MB) prints one line of JSON, Claude
//! Code's memory and rules on this machine as counts and sizes (no note's
//! name, no file's text), and exits 0; 1 when standard output cannot be
//! written, 2 given any argument (`memory.rs`, protocol section 4).
//! `tray` (from 2.1.3-beta.37, lane TRAY37) starts the tray icon for the
//! store, or hands the running one the app's process, or asks it to end;
//! the tray itself is the hidden mode `__tray`, which it starts (`tray.rs`,
//! where its output and exit statuses are). macOS and Linux have no tray:
//! both exit 4 there.
#![deny(unsafe_code)]

use aicc_helper::hello::{self, Hello, CAPS};
use aicc_helper::ring::DEFAULT_RING_BYTES;
use aicc_helper::serve::{self, Options};
use aicc_helper::store::{self, Lifetime, DEFAULT_AWAY_SECS, MAX_AWAY_SECS};
use aicc_helper::{client, detach, field, hook, relay, selftest, status, VERSION};
use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::mpsc;
use std::time::{Duration, Instant};

const USAGE: &str = "usage: aicc-helper <version | hello | selftest | hold | list | field | hook | status | mcp | bridge | run | start | end | console-hosts | end-console-host | capture | clip | wait | tools | memory | tray> [options]";
/// The ring is 1 KiB to 64 MiB; the protocol's default is 2 MiB.
const MIN_RING_BYTES: usize = 1024;
const MAX_RING_BYTES: usize = 64 * 1024 * 1024;
/// How long `hold --detach` waits for the holder's record.
const DETACH_WAIT: Duration = Duration::from_secs(15);
/// How often `hold --detach` looks for the holder's record: every terminal's
/// start waits for it, so often at first; a slow start is looked at less.
const DETACH_POLL: Duration = Duration::from_millis(2);
const DETACH_POLL_SLOW: Duration = Duration::from_millis(25);
const DETACH_POLL_SLOW_AFTER: Duration = Duration::from_secs(1);

const _: () = assert!(DETACH_POLL.as_millis() < 10);
/// `hold`'s exit status when a holder for the session is already running.
const EXIT_ALREADY_RUNNING: u8 = 3;
/// The most of a failed holder's message `hold --detach` passes on.
const MAX_HOLDER_MESSAGE: u64 = 4096;
/// `__close-check`'s exit status when this system does not have the way named.
#[cfg(unix)]
const EXIT_NO_SUCH_WAY: u8 = 4;

/// Options as given: each known option once, nothing unknown.
struct Args {
    values: Vec<(String, String)>,
    flags: Vec<String>,
}

impl Args {
    fn parse(args: &[String], with_value: &[&str], flags: &[&str]) -> Result<Args, String> {
        let mut out = Args { values: Vec::new(), flags: Vec::new() };
        let mut i = 0;
        while i < args.len() {
            let a = args[i].as_str();
            if with_value.contains(&a) {
                let v = args.get(i + 1).ok_or(format!("{a} needs a value"))?;
                if out.get(a).is_some() {
                    return Err(format!("{a} is given twice"));
                }
                out.values.push((a.to_string(), v.clone()));
                i += 2;
            } else if flags.contains(&a) {
                if out.flag(a) {
                    return Err(format!("{a} is given twice"));
                }
                out.flags.push(a.to_string());
                i += 1;
            } else {
                return Err(format!("unknown option {a}"));
            }
        }
        Ok(out)
    }

    fn get(&self, name: &str) -> Option<&str> {
        self.values.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }

    fn flag(&self, name: &str) -> bool {
        self.flags.iter().any(|f| f == name)
    }

    fn number<T: std::str::FromStr>(&self, name: &str, default: T) -> Result<T, String> {
        match self.get(name) {
            None => Ok(default),
            Some(text) => text.parse::<T>().map_err(|_| format!("{name} needs a whole number")),
        }
    }
}

// `fail` and `usage` write with writeln!, not eprintln!: eprintln! panics
// when standard error is closed (a bridge whose ssh link dropped, for one),
// and the exit status would be 101, not the command's own.
fn fail(msg: &str) -> ExitCode {
    let _ = writeln!(std::io::stderr(), "aicc-helper: {msg}");
    ExitCode::from(1)
}

fn usage(msg: &str) -> ExitCode {
    let _ = writeln!(std::io::stderr(), "aicc-helper: {msg}\n{USAGE}");
    ExitCode::from(2)
}

fn main() -> ExitCode {
    // The hook mode first, from the raw arguments: `args()` panics on one
    // that is not Unicode, and the hook mode must never print or fail.
    let raw: Vec<OsString> = std::env::args_os().skip(1).collect();
    // The askpass mode first (2.1.3-beta.26; askpass.rs): ssh
    // on the app's computer runs this program with its prompt when the app
    // gave that ssh AICC_ASKPASS_TOKEN. A first argument that is one of the
    // helper's own commands is that command, token or not.
    if aicc_helper::askpass::asked(&raw) {
        return aicc_helper::askpass::command(&raw);
    }
    // 2.1.3-beta.26: sudo in a tab's post-connect command
    // runs this program as its askpass (`sudo -A`) when the app's wrapper
    // gave it the launch's AICC_SUDO_TOKEN; the same rule for a first
    // argument that is one of the helper's own commands.
    if aicc_helper::sudo::asked(&raw) {
        return aicc_helper::sudo::command(&raw);
    }
    if raw.first().map_or(false, |c| c.as_os_str() == "hook") {
        return cmd_hook(&raw[1..]);
    }
    // The status mode the same way: it never prints or fails either.
    if raw.first().map_or(false, |c| c.as_os_str() == "status") {
        return cmd_status(&raw[1..]);
    }
    // The relay too: its standard output is the CLI's, for messages only.
    if raw.first().map_or(false, |c| c.as_os_str() == "mcp") {
        return cmd_mcp(&raw[1..]);
    }
    // The bridge too: an argument that is not Unicode is a usage error (2),
    // never a panic.
    if raw.first().map_or(false, |c| c.as_os_str() == "bridge") {
        return cmd_bridge(&raw[1..]);
    }
    // The field mode too (one string from a JSON file in the user's home
    // folder, field.rs): an argument that is not Unicode is a usage error
    // (2), never a panic.
    if raw.first().map_or(false, |c| c.as_os_str() == "field") {
        return cmd_field(&raw[1..]);
    }
    // The clip mode too (clip.rs): the tool's own arguments go to the real
    // tool as given, so they are read raw, never as Unicode.
    if raw.first().map_or(false, |c| c.as_os_str() == "clip") {
        return aicc_helper::clip::command(&raw[1..]);
    }
    // The run mode too (one program, started with no shell, run.rs): an
    // argument that is not Unicode is a usage error (2), never a panic.
    if raw.first().map_or(false, |c| c.as_os_str() == "run") {
        return cmd_run(&raw[1..]);
    }
    // The wait mode too (wait.rs): it takes no argument, and one that is not
    // Unicode is a usage error (2) like any other, never a panic.
    if raw.first().map_or(false, |c| c.as_os_str() == "wait") {
        return cmd_wait(&raw[1..]);
    }
    // The tools mode too (tools.rs): it takes no argument, and one that is
    // not Unicode is a usage error (2) like any other, never a panic.
    if raw.first().map_or(false, |c| c.as_os_str() == "tools") {
        return cmd_tools(&raw[1..]);
    }
    // The memory mode too (memory.rs): it takes no argument, and one that is
    // not Unicode is a usage error (2) like any other, never a panic.
    if raw.first().map_or(false, |c| c.as_os_str() == "memory") {
        return cmd_memory(&raw[1..]);
    }
    // The tray (tray.rs, from 2.1.3-beta.37) and its hidden mode: a store
    // path that is not Unicode is a usage error (2), never a panic.
    if raw.first().map_or(false, |c| c.as_os_str() == aicc_helper::tray::COMMAND) {
        return aicc_helper::tray::command(&raw[1..]);
    }
    if raw.first().map_or(false, |c| c.as_os_str() == aicc_helper::tray::HIDDEN) {
        return aicc_helper::tray::hidden(&raw[1..]);
    }
    let args: Vec<String> = std::env::args().skip(1).collect();
    let command = match args.first() {
        Some(c) => c.as_str(),
        // Not 2: a CLI that starts this program as a hook and drops its
        // arguments lands here, and 2 is the status that refuses a tool call.
        // Its events are lost, and its tools run.
        None => {
            let _ = usage("no command");
            return ExitCode::from(1);
        }
    };
    let rest = &args[1..];
    match command {
        "version" => {
            println!("aicc-helper {VERSION}");
            ExitCode::SUCCESS
        }
        "hello" => cmd_hello(rest),
        "selftest" => cmd_selftest(rest),
        "hold" => cmd_hold(rest),
        "list" => cmd_list(rest),
        // Start one program that keeps none of this process's handles (Windows).
        "start" => aicc_helper::start::command(rest),
        // End what `start` started, only while its pid has its creation time (Windows).
        "end" => aicc_helper::start::end_command(rest),
        // At the app's start, end the console hosts the run before left when
        // it was ended from outside (Windows, consoles.rs).
        "console-hosts" => aicc_helper::consoles::command(rest),
        // While the app runs, end the console host of each of its terminals
        // whose program has ended, among those started in the time it is given
        // (Windows, consoles.rs).
        "end-console-host" => aicc_helper::consoles::end_command(rest),
        // One picture of each display, for Snap (Windows; capture.rs). The
        // app runs it for the new Snap, the Windows default (src/main/snap/).
        "capture" => aicc_helper::capture::command(rest),
        // A run with one terminal, as the app has for a tab, for the tests of
        // console-hosts (Windows); not a public command.
        "__console-parent" => aicc_helper::consoles::console_parent(),
        // The child the self-test holds on a terminal; not a public command.
        "__echo" => match selftest::echo_child() {
            Ok(()) => ExitCode::SUCCESS,
            Err(e) => fail(&e.to_string()),
        },
        // `hold`'s first step on macOS and Linux, one named way, for the
        // tests (`detach.rs`); not a public command.
        #[cfg(unix)]
        "__close-check" => cmd_close_check(rest),
        // On a Windows host, a picture the holder stored put on the
        // clipboard of its window station, for its CLI's own paste
        // (hostclip.rs, from 2.1.3-beta.30); the holder starts it, in the
        // picture's folder. Not a public command.
        #[cfg(windows)]
        "__clipboard" => aicc_helper::hostclip::command(rest),
        // On a Mac, one picture the holder took, from its standard input onto
        // the pasteboard, for its CLI's own paste there (picture.rs, from
        // helper 0.5.0); the holder starts it. Not a public command.
        #[cfg(target_os = "macos")]
        "__clipboard" => aicc_helper::picture::command(rest),
        _ => usage(&format!("unknown command {command}")),
    }
}

fn cmd_hello(args: &[String]) -> ExitCode {
    let a = match Args::parse(args, &["--nonce", "--session", "--state", "--sha256"], &[]) {
        Ok(a) => a,
        Err(e) => return usage(&e),
    };
    let nonce = match a.get("--nonce") {
        Some(n) => n,
        None => return usage("hello needs --nonce"),
    };
    let sid = match a.get("--session") {
        Some(s) => s,
        None => return usage("hello needs --session"),
    };
    let h = Hello {
        nonce,
        helper_version: VERSION,
        sha256: a.get("--sha256"),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        caps: &CAPS,
        sid,
        state: a.get("--state").unwrap_or("new"),
    };
    match hello::hello_line(&h) {
        Ok(line) => {
            println!("{line}");
            ExitCode::SUCCESS
        }
        Err(e) => fail(&format!("{}: {}", e.code, e.why)),
    }
}

fn cmd_selftest(args: &[String]) -> ExitCode {
    let a = match Args::parse(args, &["--nonce"], &[]) {
        Ok(a) => a,
        Err(e) => return usage(&e),
    };
    let nonce = a.get("--nonce").map(str::to_string).unwrap_or_else(|| "0".repeat(32));
    let exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(e) => return fail(&format!("cannot find this program: {e}")),
    };
    // The job reading first (plan step L4.4): the self-test's own job, made
    // next, lets no process leave it, and the reading is of the job the
    // self-test was started in, as `hold --detach`'s is. Nothing else runs
    // yet, as `spawn_detached` needs, and the copy it starts has ended
    // before this goes on. Without a reading the result has no `job`.
    #[cfg(windows)]
    let job = selftest::job_reading(&exe).map_err(|e| eprintln!("aicc-helper: note: the self-test has no job reading: {e}")).ok();
    #[cfg(not(windows))]
    let job = None;
    // Before the self-test starts anything else: see
    // `end_children_with_this_process`.
    #[cfg(windows)]
    end_children_with_selftest();
    let checks = selftest::run(&exe);
    let body = selftest::report(&checks, job);
    match hello::result_line(&nonce, &body) {
        Ok(line) => println!("{line}"),
        Err(e) => return fail(&format!("{}: {}", e.code, e.why)),
    }
    if checks.iter().all(|c| c.ok) {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

/// The self-test's terminal host (`conhost.exe`) is its child, and outlived
/// it when it ended, or was ended, before it closed its terminal.
/// In a job that ends with the self-test, everything it
/// starts ends with it. The self-test still runs when the job cannot be made;
/// the note goes to standard error, which the app keeps in its log and never
/// reads as the result.
#[cfg(windows)]
fn end_children_with_selftest() {
    if let Err(e) = aicc_helper::pty::end_children_with_this_process() {
        eprintln!("aicc-helper: note: what the self-test starts may outlive it: {e}");
    }
}

fn cmd_hold(args: &[String]) -> ExitCode {
    let a = match Args::parse(args, &["--store", "--session", "--label", "--away", "--ring-bytes"], &["--detach", "--until-ended", "--hook-port", "--announce"]) {
        Ok(a) => a,
        Err(e) => return usage(&e),
    };
    let store_dir = match a.get("--store") {
        Some(s) if !s.is_empty() => PathBuf::from(s),
        _ => return usage("hold needs --store"),
    };
    let sid = match a.get("--session") {
        Some(s) if hello::valid_sid(s) => s.to_string(),
        Some(_) => return usage("--session breaks the session id pattern"),
        None => return usage("hold needs --session"),
    };
    let label = a.get("--label").unwrap_or("").to_string();
    if !store::valid_label(&label) {
        return usage("--label is over 128 characters or holds a control character");
    }
    let lifetime = if a.flag("--until-ended") {
        if a.get("--away").is_some() {
            return usage("--until-ended and --away cannot be given together");
        }
        Lifetime::UntilEnded
    } else {
        match a.number::<u64>("--away", DEFAULT_AWAY_SECS) {
            Ok(v) if (1..=MAX_AWAY_SECS).contains(&v) => Lifetime::Away(v),
            Ok(_) => return usage("--away must be 1 to 86400 seconds"),
            Err(e) => return usage(&e),
        }
    };
    let ring_bytes = match a.number::<usize>("--ring-bytes", DEFAULT_RING_BYTES) {
        Ok(v) if (MIN_RING_BYTES..=MAX_RING_BYTES).contains(&v) => v,
        Ok(_) => return usage("--ring-bytes must be 1 KiB to 64 MiB"),
        Err(e) => return usage(&e),
    };

    let hook_port = a.flag("--hook-port");
    if a.flag("--detach") {
        return detached(&store_dir, &sid, &label, lifetime, ring_bytes, hook_port);
    }
    // The holder runs for as long as its session, so it keeps nothing open
    // that was handed down to it. On Windows its starter hands it nothing
    // but its standard error (`detach.rs`).
    #[cfg(unix)]
    detach::close_inherited_descriptors();
    let opts = Options { store: store_dir, sid, label, lifetime, ring_bytes, hook_port, announce: a.flag("--announce") };
    match serve::run(opts) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) if serve::already_running(&e) => {
            eprintln!("aicc-helper: hold failed: {e}");
            ExitCode::from(EXIT_ALREADY_RUNNING)
        }
        Err(e) => fail(&format!("hold failed: {e}")),
    }
}

/// Start the same holder as a process of its own and report it once its
/// record is written.
fn detached(store_dir: &Path, sid: &str, label: &str, lifetime: Lifetime, ring_bytes: usize, hook_port: bool) -> ExitCode {
    let exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(e) => return fail(&format!("cannot find this program: {e}")),
    };
    // The holder runs in the store folder, so it keeps no folder of the
    // caller's open; it is named by its full path, which reads the same from
    // there.
    let store_dir = match std::path::absolute(store_dir) {
        Ok(p) => p,
        Err(e) => return fail(&format!("cannot find the store {}: {e}", store_dir.display())),
    };
    if let Err(e) = store::prepare(&store_dir) {
        return fail(&format!("the store {} cannot be used: {e}", store_dir.display()));
    }
    let mut again: Vec<String> = vec![
        "hold".to_string(),
        "--store".to_string(),
        store_dir.to_string_lossy().into_owned(),
        "--session".to_string(),
        sid.to_string(),
        "--label".to_string(),
        label.to_string(),
    ];
    match lifetime {
        Lifetime::Away(secs) => {
            again.push("--away".to_string());
            again.push(secs.to_string());
        }
        Lifetime::UntilEnded => again.push("--until-ended".to_string()),
    }
    again.push("--ring-bytes".to_string());
    again.push(ring_bytes.to_string());
    if hook_port {
        again.push("--hook-port".to_string());
    }
    again.push("--announce".to_string());
    // No other thread of this process starts a child while this runs, as
    // `spawn_detached` needs on Windows: the reader below starts after it.
    let started = match detach::spawn_detached(&exe, &again, &store_dir) {
        Ok(d) => d,
        Err(e) => return fail(&format!("could not start the holder: {e}")),
    };
    if started.in_starters_job {
        eprintln!("aicc-helper: note: this process's job does not let a process leave it, so the holder runs inside the job and ends when the job does");
    }
    #[cfg(windows)]
    let job_line = detach::job_line(started.in_starters_job);
    let mut child = started.child;
    // What the holder says before it is ready: why it failed, if it does.
    let (said_tx, said) = mpsc::channel();
    // Sent when the holder says its record is written: the wait below ends
    // then, without waiting for its next look.
    let (ready_tx, ready) = mpsc::channel();
    if let Some(stderr) = child.stderr.take() {
        let read = std::thread::Builder::new().spawn(move || {
            let mut text = Vec::new();
            let mut stderr = stderr.take(MAX_HOLDER_MESSAGE);
            let mut some = [0u8; 512];
            let mut told = false;
            loop {
                match stderr.read(&mut some) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => text.extend_from_slice(&some[..n]),
                }
                if !told && text.windows(serve::READY_LINE.len()).any(|w| w == serve::READY_LINE) {
                    told = true;
                    let _ = ready_tx.send(());
                }
            }
            let _ = said_tx.send(text);
        });
        // Without a reader the failure is still reported, only without the
        // holder's own words.
        drop(read);
    }
    let pid = child.id();
    let wait_began = Instant::now();
    let deadline = wait_began + DETACH_WAIT;
    // The facts the failure below names (it cannot tell its states apart
    // without them): when each check began, and the last error a check of
    // the holder's process gave.
    let mut last_check: Option<Instant> = None;
    let mut longest_gap = Duration::ZERO;
    let mut wait_error: Option<String> = None;
    while Instant::now() < deadline {
        let check = Instant::now();
        if let Some(before) = last_check {
            longest_gap = longest_gap.max(check.duration_since(before));
        }
        last_check = Some(check);
        if let Some(Ok(rec)) = store::read(&store_dir, sid) {
            if rec.pid == pid {
                println!("{}", rec.to_json());
                // The job reading (Windows, plan step L4.4), only once the
                // holder is ready: a start that fails gives no reading, so
                // nothing new stands in front of the holder's reason. The
                // second-holder test in `tests/probe_transport.rs` pins it.
                #[cfg(windows)]
                eprintln!("{job_line}");
                return ExitCode::SUCCESS;
            }
        }
        match child.try_wait() {
            Ok(None) => {}
            Err(e) => wait_error = Some(e.to_string()),
            Ok(Some(status)) => {
                let text = said.recv_timeout(Duration::from_secs(2)).unwrap_or_default();
                let text = String::from_utf8_lossy(&text);
                let why = text.trim();
                let why = if why.is_empty() { String::new() } else { format!(": {why}") };
                eprintln!("aicc-helper: the holder (process {pid}) exited before it was ready ({status}){why}");
                return if status.code() == Some(i32::from(EXIT_ALREADY_RUNNING)) { ExitCode::from(EXIT_ALREADY_RUNNING) } else { ExitCode::from(1) };
            }
        }
        let look = if wait_began.elapsed() < DETACH_POLL_SLOW_AFTER { DETACH_POLL } else { DETACH_POLL_SLOW };
        // With nothing left to tell (no reader, or the holder's pipe has
        // ended) the wait is a plain one.
        if let Err(mpsc::RecvTimeoutError::Disconnected) = ready.recv_timeout(look) {
            std::thread::sleep(look);
        }
    }
    // The wait is over, and what the line below says is read now: the last
    // gap (from the start of the last check to here) counts like the others
    // and is named on its own (a record only the read below sees was written
    // inside it), and the record is read once more, before the holder is
    // ended, so a record written after the last check is told from none.
    // Nothing waits longer for it, and the start still fails as it did.
    let waited = wait_began.elapsed();
    let last_gap = last_check.map(|before| Instant::now().duration_since(before));
    if let Some(gap) = last_gap {
        longest_gap = longest_gap.max(gap);
    }
    let record = match store::read(&store_dir, sid) {
        None => RecordSeen::NoFile,
        Some(Err(why)) => RecordSeen::Unreadable(why),
        Some(Ok(rec)) if rec.pid == pid => RecordSeen::Holders,
        Some(Ok(rec)) => RecordSeen::OtherProcess(rec.pid),
    };
    let _ = child.kill();
    fail(&holder_wait_failure(&WaitFacts { pid, waited_ms: waited.as_millis(), longest_gap_ms: longest_gap.as_millis(), last_check_ms: last_gap.map(|gap| gap.as_millis()), record, wait_error }))
}

/// What the last read of the holder's record gave, once `hold --detach` had
/// stopped waiting for it.
enum RecordSeen {
    /// There was no record file.
    NoFile,
    /// A record file was there and did not read; why.
    Unreadable(String),
    /// A record that reads, of another process: one the holder had not replaced.
    OtherProcess(u32),
    /// A record that reads, with the holder's own process id.
    Holders,
}

/// What `hold --detach` knows when its wait for the holder's record ends
/// without the record having been seen.
struct WaitFacts {
    pid: u32,
    /// From the start of the wait to its end, in milliseconds.
    waited_ms: u128,
    /// The longest time between the starts of two checks of the wait, the
    /// last one counted up to the end of the wait, in milliseconds.
    longest_gap_ms: u128,
    /// From the start of the last check to the end of the wait, in
    /// milliseconds: the last gap. A record the checks did not see, and the
    /// last read did, was written inside it. None when no check ran.
    last_check_ms: Option<u128>,
    record: RecordSeen,
    /// The last error a check of the holder's process gave.
    wait_error: Option<String>,
}

/// The one line `hold --detach` fails with when the wait ends: the facts it
/// has, so a next sighting says which of the states it was (no record file; a
/// record file that did not read; a record of another process; the holder's
/// own record, seen only by the last read), how long the wait lasted, the
/// longest gap between two checks and how long before the end of the wait the
/// last check began. A gap far above the sleep between checks (2 ms, 25 ms
/// after the first second) says this process, or the machine, was held, or
/// that a check itself blocked (a record read, a check of the holder's
/// process): the line does not tell those apart. Where the holder did not
/// write its record in time the line begins as it always did.
fn holder_wait_failure(f: &WaitFacts) -> String {
    let pid = f.pid;
    let secs = DETACH_WAIT.as_secs();
    let what = match &f.record {
        RecordSeen::NoFile => format!("the holder (process {pid}) did not write its record in {secs} seconds: no record file was there when the wait ended"),
        RecordSeen::Unreadable(why) => format!("the holder (process {pid}) did not write its record in {secs} seconds: a record file was there when the wait ended but did not read ({})", one_line(why)),
        RecordSeen::OtherProcess(other) => format!("the holder (process {pid}) did not write its record in {secs} seconds: the record there when the wait ended was another process's (process {other}), not its own"),
        RecordSeen::Holders => format!("the holder (process {pid}) wrote its record, but the checks of the {secs} second wait did not see it: it read back only when read once more after the wait ended"),
    };
    let mut line = format!("{what}; the wait lasted {} ms, the longest gap between two checks was {} ms", f.waited_ms, f.longest_gap_ms);
    match f.last_check_ms {
        Some(ms) => line.push_str(&format!(", the last check began {ms} ms before the wait ended")),
        None => line.push_str(", no check ran"),
    }
    if let Some(e) = &f.wait_error {
        line.push_str(&format!("; a check of the holder's process failed: {}", one_line(e)));
    }
    line
}

/// `text` as one line: its lines trimmed, the empty ones left out, joined by
/// one space (an error's words may run over several lines).
fn one_line(text: &str) -> String {
    text.split(['\r', '\n']).map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ")
}

/// Close every descriptor from 3 up the way named (`best` is the holder's
/// own order), say `closed` on stdout, then wait for standard input to end,
/// so a test can see what this process still holds while it runs. Exits
/// `EXIT_NO_SUCH_WAY` when this system does not have that way.
#[cfg(unix)]
fn cmd_close_check(args: &[String]) -> ExitCode {
    let name = match args {
        [name] => name.as_str(),
        _ => return usage("__close-check needs one way"),
    };
    if name == "best" {
        detach::close_inherited_descriptors();
    } else {
        let way = match detach::CloseWay::named(name) {
            Some(way) => way,
            None => return usage(&format!("unknown way {name}")),
        };
        if !detach::close_descriptors(way) {
            eprintln!("aicc-helper: this system cannot close descriptors the {name} way");
            return ExitCode::from(EXIT_NO_SUCH_WAY);
        }
    }
    println!("closed");
    let _ = std::io::Write::flush(&mut std::io::stdout());
    let _ = std::io::stdin().read_to_end(&mut Vec::new());
    ExitCode::SUCCESS
}

/// Claude Code's command hook: whatever happens, exit 0 and print nothing,
/// a panic included (Claude Code reads a hook's output and exit code). An
/// argument that is not Unicode loses the event, as any other bad argument.
fn cmd_hook(raw: &[OsString]) -> ExitCode {
    std::panic::set_hook(Box::new(|_| {}));
    let args: Option<Vec<String>> = raw.iter().map(|a| a.to_str().map(str::to_string)).collect();
    if let Some(args) = args {
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| hook::run(&args)));
    }
    ExitCode::SUCCESS
}

/// A CLI's status line command: whatever happens, exit 0 and print nothing,
/// a panic included (what a status line command prints is the CLI's status
/// line). An argument that is not Unicode loses the update.
fn cmd_status(raw: &[OsString]) -> ExitCode {
    std::panic::set_hook(Box::new(|_| {}));
    let args: Option<Vec<String>> = raw.iter().map(|a| a.to_str().map(str::to_string)).collect();
    if let Some(args) = args {
        let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| status::run(&args)));
    }
    ExitCode::SUCCESS
}

/// A session's tool relay, as a CLI starts its tool server: it prints only
/// the messages it carries, never a word of its own (a panic included), and
/// exits 0 only when its standard input ended. An argument that is not
/// Unicode is a command line it does not take: exit 1.
fn cmd_mcp(raw: &[OsString]) -> ExitCode {
    std::panic::set_hook(Box::new(|_| {}));
    let args: Option<Vec<String>> = raw.iter().map(|a| a.to_str().map(str::to_string)).collect();
    let code = match args {
        Some(args) => std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| relay::run(&args))).unwrap_or(relay::EXIT_FAILED),
        None => relay::EXIT_FAILED,
    };
    ExitCode::from(code)
}

/// The bridge (`bridge.rs`; on Windows too from 2.1.3-beta.30, plan step
/// L4.3.2): exit 2 on a command line it does not take, an argument that is
/// not Unicode included.
fn cmd_bridge(raw: &[OsString]) -> ExitCode {
    let args: Vec<String> = match raw.iter().map(|a| a.to_str().map(str::to_string)).collect::<Option<Vec<String>>>() {
        Some(args) => args,
        None => return usage("bridge takes Unicode arguments only"),
    };
    let a = match Args::parse(&args, &["--store", "--session"], &[]) {
        Ok(a) => a,
        Err(e) => return usage(&e),
    };
    let store_dir = match a.get("--store") {
        Some(s) if !s.is_empty() => PathBuf::from(s),
        _ => return usage("bridge needs --store"),
    };
    let sid = match a.get("--session") {
        Some(s) if hello::valid_sid(s) => s,
        Some(_) => return usage("--session breaks the session id pattern"),
        None => return usage("bridge needs --session"),
    };
    ExitCode::from(aicc_helper::bridge::run(&store_dir, sid))
}

/// The run mode (`run.rs`; on Windows from 2.1.3-beta.30): `--nonce` and
/// `--timeout`, each once, and nothing else; exit 2 on a command line it does
/// not take, an argument that is not Unicode included.
fn cmd_run(raw: &[OsString]) -> ExitCode {
    let args: Vec<String> = match raw.iter().map(|a| a.to_str().map(str::to_string)).collect::<Option<Vec<String>>>() {
        Some(args) => args,
        None => return usage("run takes Unicode arguments only"),
    };
    let a = match Args::parse(&args, &["--nonce", "--timeout"], &[]) {
        Ok(a) => a,
        Err(e) => return usage(&e),
    };
    let nonce = match a.get("--nonce").and_then(aicc_helper::run::parse_nonce) {
        Some(n) => n,
        None => return usage("run needs --nonce, 32 lower-case hex characters"),
    };
    match a.get("--timeout").and_then(aicc_helper::run::parse_timeout) {
        Some(secs) => ExitCode::from(aicc_helper::run::run(nonce, Duration::from_secs(secs))),
        None => usage("run needs --timeout, 30 to 900 whole seconds"),
    }
}

/// The wait mode (`wait.rs`, from 2.1.3-beta.30): standard input read to its
/// end and dropped, nothing printed, exit 0; exit 1 when it cannot be read,
/// and 2 given any argument.
fn cmd_wait(raw: &[OsString]) -> ExitCode {
    if !raw.is_empty() {
        return usage("wait takes no argument");
    }
    match aicc_helper::wait::drain(std::io::stdin().lock()) {
        Ok(_) => ExitCode::SUCCESS,
        Err(e) => fail(&format!("wait: standard input cannot be read: {e}")),
    }
}

/// The tools mode (`tools.rs`, from 2.1.3-beta.32): the tools line and one
/// line end on standard output, and exit 0; exit 1 when standard output
/// cannot be written, and 2 given any argument (nothing is probed then).
fn cmd_tools(raw: &[OsString]) -> ExitCode {
    use aicc_helper::tools::{self, System, ThisMachine};
    if !raw.is_empty() {
        return usage("tools takes no argument");
    }
    let line = tools::line(&tools::read(&ThisMachine, System::this()));
    let mut out = std::io::stdout().lock();
    match writeln!(out, "{line}").and_then(|()| out.flush()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => fail(&format!("tools: standard output cannot be written: {e}")),
    }
}

/// The memory mode (`memory.rs`, from 2.1.3-beta.34): the memory line and
/// one line end on standard output, and exit 0; exit 1 when standard output
/// cannot be written, and 2 given any argument (nothing is read then).
fn cmd_memory(raw: &[OsString]) -> ExitCode {
    use aicc_helper::memory;
    if !raw.is_empty() {
        return usage("memory takes no argument");
    }
    let start = Instant::now();
    let place = memory::Place::this();
    let line = memory::line(&memory::read(place.as_ref(), start));
    let mut out = std::io::stdout().lock();
    match writeln!(out, "{line}").and_then(|()| out.flush()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => fail(&format!("memory: standard output cannot be written: {e}")),
    }
}

/// The field mode (`field.rs`): the value (`--key`) or one JSON object
/// (`--keys`, from 2.1.3-beta.20) and one line end on standard output, or
/// nothing, and exit 0; exit 2 on a command line it does not take, an
/// argument that is not Unicode or a key off the field mode's list included
/// (nothing is read then). It writes with writeln!, so a closed standard
/// output is no panic.
fn cmd_field(raw: &[OsString]) -> ExitCode {
    let args: Vec<String> = match raw.iter().map(|a| a.to_str().map(str::to_string)).collect::<Option<Vec<String>>>() {
        Some(args) => args,
        None => return usage("field takes Unicode arguments only"),
    };
    let a = match Args::parse(&args, &["--file", "--key", "--keys"], &[]) {
        Ok(a) => a,
        Err(e) => return usage(&e),
    };
    let printed = match (a.get("--file"), a.get("--key"), a.get("--keys")) {
        (Some(file), Some(key), None) => {
            // `usageLimits` is not a member of a file: the closed object of the
            // limits read (`limits.rs`, from helper 0.5.0), for `--key` alone.
            if !field::key_allowed(key) && key != aicc_helper::limits::FIELD_KEY {
                return usage("field reads only the keys on its list");
            }
            field::run(file, key)
        }
        (Some(file), None, Some(keys)) => {
            let keys: Vec<&str> = keys.split(',').collect();
            if let Some(why) = field::keys_problem(&keys) {
                return usage(why);
            }
            field::run_keys(file, &keys)
        }
        _ => return usage("field needs --file, and --key or --keys"),
    };
    if let Some(value) = printed {
        let mut out = std::io::stdout().lock();
        let _ = writeln!(out, "{value}");
        let _ = out.flush();
    }
    ExitCode::SUCCESS
}

fn cmd_list(args: &[String]) -> ExitCode {
    let a = match Args::parse(args, &["--store"], &[]) {
        Ok(a) => a,
        Err(e) => return usage(&e),
    };
    let store_dir = match a.get("--store") {
        Some(s) if !s.is_empty() => PathBuf::from(s),
        _ => return usage("list needs --store"),
    };
    match store::list(&store_dir, client::probe) {
        Ok(listing) => {
            println!("{}", listing.to_json());
            ExitCode::SUCCESS
        }
        Err(e) => fail(&format!("list failed: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::{holder_wait_failure, RecordSeen, WaitFacts};

    /// Shaped like the wait of run 49079356442 (the holder's process 1528).
    /// The times are made up: that run recorded none.
    fn facts(record: RecordSeen) -> WaitFacts {
        WaitFacts { pid: 1528, waited_ms: 15003, longest_gap_ms: 27, last_check_ms: Some(25), record, wait_error: None }
    }

    #[test]
    fn a_wait_that_saw_no_record_file_says_so() {
        let line = holder_wait_failure(&facts(RecordSeen::NoFile));
        assert!(line.starts_with("the holder (process 1528) did not write its record in 15 seconds"), "{line}");
        assert!(line.contains("no record file was there when the wait ended"), "{line}");
    }

    #[test]
    fn a_wait_that_found_a_record_that_would_not_read_names_why() {
        let line = holder_wait_failure(&facts(RecordSeen::Unreadable("not JSON".to_string())));
        assert!(line.starts_with("the holder (process 1528) did not write its record in 15 seconds"), "{line}");
        assert!(line.contains("a record file was there when the wait ended but did not read (not JSON)"), "{line}");
    }

    #[test]
    fn a_wait_that_found_another_processs_record_names_that_process() {
        let line = holder_wait_failure(&facts(RecordSeen::OtherProcess(99)));
        assert!(line.starts_with("the holder (process 1528) did not write its record in 15 seconds"), "{line}");
        assert!(line.contains("another process's (process 99)"), "{line}");
    }

    #[test]
    fn a_record_that_read_back_only_after_the_wait_is_not_called_unwritten() {
        let line = holder_wait_failure(&facts(RecordSeen::Holders));
        assert!(line.starts_with("the holder (process 1528) wrote its record"), "{line}");
        assert!(line.contains("read back only when read once more after the wait ended"), "{line}");
        assert!(!line.contains("did not write"), "{line}");
    }

    #[test]
    fn the_four_states_read_differently_with_the_same_numbers() {
        let lines = [
            holder_wait_failure(&facts(RecordSeen::NoFile)),
            holder_wait_failure(&facts(RecordSeen::Unreadable("not JSON".to_string()))),
            holder_wait_failure(&facts(RecordSeen::OtherProcess(99))),
            holder_wait_failure(&facts(RecordSeen::Holders)),
        ];
        for i in 0..lines.len() {
            for j in (i + 1)..lines.len() {
                assert_ne!(lines[i], lines[j], "states {i} and {j} read the same");
            }
        }
    }

    #[test]
    fn the_length_of_the_wait_and_its_longest_gap_are_in_the_line_in_milliseconds() {
        let held = WaitFacts { pid: 1528, waited_ms: 29000, longest_gap_ms: 14000, last_check_ms: Some(14000), record: RecordSeen::NoFile, wait_error: None };
        let line = holder_wait_failure(&held);
        assert!(line.contains("the wait lasted 29000 ms"), "{line}");
        assert!(line.contains("the longest gap between two checks was 14000 ms"), "{line}");
        let line = holder_wait_failure(&facts(RecordSeen::NoFile));
        assert!(line.contains("the wait lasted 15003 ms"), "{line}");
        assert!(line.contains("the longest gap between two checks was 27 ms"), "{line}");
    }

    /// A record the checks did not see and the last read did was written
    /// inside the last gap, so the last gap decides whose failure that was:
    /// the same wait length and the same longest gap read differently with
    /// a quick last check (the holder was about 15 s late) and a held one
    /// (the waiting process was held at the end, and whether the holder was
    /// late too is not told).
    #[test]
    fn the_last_check_is_in_the_line_apart_from_the_longest_gap() {
        let held_in_the_middle = WaitFacts { waited_ms: 15025, longest_gap_ms: 10000, last_check_ms: Some(25), ..facts(RecordSeen::Holders) };
        let held_at_the_end = WaitFacts { waited_ms: 15025, longest_gap_ms: 10000, last_check_ms: Some(10000), ..facts(RecordSeen::Holders) };
        let early = holder_wait_failure(&held_in_the_middle);
        let late = holder_wait_failure(&held_at_the_end);
        assert!(early.contains("the longest gap between two checks was 10000 ms"), "{early}");
        assert!(early.contains("the last check began 25 ms before the wait ended"), "{early}");
        assert!(late.contains("the longest gap between two checks was 10000 ms"), "{late}");
        assert!(late.contains("the last check began 10000 ms before the wait ended"), "{late}");
        assert_ne!(early, late);
    }

    #[test]
    fn a_wait_in_which_no_check_ran_says_so_and_names_no_last_check() {
        let none = WaitFacts { last_check_ms: None, ..facts(RecordSeen::NoFile) };
        let line = holder_wait_failure(&none);
        assert!(line.contains("no check ran"), "{line}");
        assert!(!line.contains("the last check began"), "{line}");
        let line = holder_wait_failure(&facts(RecordSeen::NoFile));
        assert!(!line.contains("no check ran"), "{line}");
    }

    #[test]
    fn a_failed_check_of_the_holders_process_is_named_and_none_is_not_mentioned() {
        let line = holder_wait_failure(&facts(RecordSeen::NoFile));
        assert!(!line.contains("failed"), "{line}");
        let with_error = WaitFacts { wait_error: Some("access denied".to_string()), ..facts(RecordSeen::NoFile) };
        let line = holder_wait_failure(&with_error);
        assert!(line.contains("a check of the holder's process failed: access denied"), "{line}");
    }

    #[test]
    fn the_line_is_one_line_whatever_the_reasons_hold() {
        let record = RecordSeen::Unreadable("first\r\nsecond".to_string());
        let with_error = WaitFacts { wait_error: Some("one\ntwo".to_string()), ..facts(record) };
        let line = holder_wait_failure(&with_error);
        assert!(!line.contains('\n') && !line.contains('\r'), "{line:?}");
        assert!(line.contains("did not read (first second)"), "{line}");
        assert!(line.contains("a check of the holder's process failed: one two"), "{line}");
    }

    /// Every command of the usage line keeps its own meaning when ssh's
    /// askpass token is set (askpass.rs HELPER_COMMANDS), and so does each
    /// command main takes that the usage line leaves out.
    #[test]
    fn each_command_is_one_the_askpass_mode_leaves_alone() {
        let listed = super::USAGE.split(['<', '>']).nth(1).expect("the usage line lists the commands");
        let mut commands: Vec<&str> = listed.split('|').map(str::trim).collect();
        commands.extend(["__console-parent", "__echo", "__close-check", "__clipboard", "__tray"]);
        assert!(commands.len() > 15, "{commands:?}");
        for c in commands {
            assert!(aicc_helper::askpass::HELPER_COMMANDS.contains(&c), "{c} is not on askpass.rs HELPER_COMMANDS");
        }
    }
}
