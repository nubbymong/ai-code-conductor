//! A stand-in for a provider CLI, for the helper's tests and probes only.
//!
//! It prints a banner, then answers each line it is given:
//!
//! ```text
//! FAKE-CLI READY
//! <line>              ->  echo: <line>
//! pwd                 ->  cwd: <its working folder>
//! env NAME            ->  env NAME=<value>, or env NAME unset
//! spawn-grandchild    ->  starts a copy of itself that sleeps, then
//!                         grandchild: <its process id>
//! spawn-own-group     ->  (Unix) the same, in a process group of its own
//!                         and deaf to hangups, as a shell job can be
//! flood <n>           ->  line 000001 .. line <n>, in one write, then
//!                         flood done
//! title <text>        ->  the window title set to <text> (OSC 0), then
//!                         title set
//! argv                ->  argv <n>: <hex>,<hex>,... its own argument list as
//!                         it was started, the program as named first, each
//!                         argument's bytes in hex, so a test reads where one
//!                         argument ends on any OS (a joined command line
//!                         cannot show it)
//! draw-codex <model>  ->  the screen cleared and drawn as Codex's ready,
//!                         empty composer (its prompt glyph on the top row,
//!                         its footer naming <model> two rows under it), the
//!                         cursor left just after the glyph and its space, so
//!                         what is typed next shows in that composer (the
//!                         terminal's own echo), and no newline
//! quit                ->  FAKE-CLI BYE, exit 0
//! exit <n>            ->  exit with code n
//! ```
//!
//! Run as `aicc-fake-cli --sleep <seconds>` it prints nothing and sleeps: the
//! grandchild, so a test can show that ending a session ends it too. Run as
//! `aicc-fake-cli --while <file>` it prints nothing and runs for as long as
//! that file is there, looking every 100 ms, with no time limit of its own: a
//! test that holds the file keeps it running however long any step of the
//! test takes. With `--child` after the seconds or the file it first starts a
//! copy of itself in the same mode, so a test can show that `aicc-helper end`
//! ends the processes under a program.
//!
//! It is plain `std`, so the same binary builds on every OS. It never talks to
//! a network or a real provider.
#![deny(unsafe_code)]

use std::io::{self, BufRead, Write};
use std::process::{Command, Stdio};
use std::time::Duration;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("--sleep") {
        let secs = args.get(1).and_then(|s| s.parse::<u64>().ok()).unwrap_or(600);
        if args.get(2).map(String::as_str) == Some("--child") {
            // Not waited for: it is meant to run under this one.
            let _ = quiet_copy(&["--sleep", secs.to_string().as_str()]);
        }
        std::thread::sleep(Duration::from_secs(secs));
        return;
    }
    if args.first().map(String::as_str) == Some("--while") {
        let Some(file) = args.get(1) else { return };
        if args.get(2).map(String::as_str) == Some("--child") {
            // Not waited for: it is meant to run under this one.
            let _ = quiet_copy(&["--while", file.as_str()]);
        }
        // Only a look that finds no file ends it: one that fails says
        // nothing about the file.
        while !matches!(std::path::Path::new(file).try_exists(), Ok(false)) {
            std::thread::sleep(Duration::from_millis(100));
        }
        return;
    }
    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = stdout.lock();
    let _ = writeln!(out, "FAKE-CLI READY");
    let _ = out.flush();
    let mut line = String::new();
    loop {
        line.clear();
        match stdin.lock().read_line(&mut line) {
            Ok(0) | Err(_) => return,
            Ok(_) => {}
        }
        let text = line.trim_end_matches(|c| c == '\r' || c == '\n');
        if text == "quit" {
            let _ = writeln!(out, "FAKE-CLI BYE");
            let _ = out.flush();
            return;
        }
        if let Some(code) = text.strip_prefix("exit ") {
            let _ = out.flush();
            std::process::exit(code.trim().parse::<i32>().unwrap_or(1));
        }
        if text == "argv" {
            // 2.1.3-beta.29 (plan section 5.8): what this process was handed at
            // its start, read by the remote helper device check on every host
            // system in place of a read of the process's command line there.
            let all: Vec<String> = std::env::args_os().map(|a| hex(&os_bytes(&a))).collect();
            let _ = writeln!(out, "argv {}: {}", all.len(), all.join(","));
        } else if text == "pwd" {
            match std::env::current_dir() {
                Ok(dir) => {
                    let _ = writeln!(out, "cwd: {}", dir.display());
                }
                Err(e) => {
                    let _ = writeln!(out, "cwd error: {e}");
                }
            }
        } else if let Some(name) = text.strip_prefix("env ") {
            match std::env::var(name.trim()) {
                Ok(value) => {
                    let _ = writeln!(out, "env {}={value}", name.trim());
                }
                Err(_) => {
                    let _ = writeln!(out, "env {} unset", name.trim());
                }
            }
        } else if let Some(title) = text.strip_prefix("title ") {
            // The window title, set as a CLI sets it: OSC 0, ended by BEL.
            let _ = write!(out, "\x1b]0;{title}\x07");
            let _ = writeln!(out, "title set");
        } else if let Some(model) = text.strip_prefix("draw-codex ") {
            // 2.1.3-beta.25 plan phase 3: a screen Codex's composer rule reads
            // as ready (the app's remote-helper-e2e case types into it).
            let model: String = model.trim().chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':')).take(64).collect();
            let _ = write!(out, "\x1b[0m\x1b[2J\x1b[3;1H  {model} medium \u{b7} ~/work\x1b[1;1H\u{203a} ");
            let _ = out.flush();
            continue;
        } else if let Some(n) = text.strip_prefix("flood ") {
            let n: u32 = n.trim().parse().unwrap_or(0);
            let mut all = String::with_capacity(n as usize * 13 + 16);
            for i in 1..=n {
                all.push_str(&format!("line {i:06}\n"));
            }
            all.push_str("flood done");
            let _ = writeln!(out, "{all}");
        } else if text == "spawn-own-group" {
            match spawn_own_group() {
                Ok(pid) => {
                    let _ = writeln!(out, "grandchild: {pid}");
                }
                Err(e) => {
                    let _ = writeln!(out, "grandchild error: {e}");
                }
            }
        } else if text == "spawn-grandchild" {
            let started = std::env::current_exe().and_then(|exe| {
                Command::new(exe).args(["--sleep", "600"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()
            });
            match started {
                // Not waited for: it is meant to outlive this line.
                Ok(child) => {
                    let _ = writeln!(out, "grandchild: {}", child.id());
                }
                Err(e) => {
                    let _ = writeln!(out, "grandchild error: {e}");
                }
            }
        } else {
            let _ = writeln!(out, "echo: {text}");
        }
        let _ = out.flush();
    }
}

/// `bytes` as lower-case hex, two digits a byte.
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// An argument's bytes as the OS gave them: exactly on Unix; on Windows, its
/// UTF-16 text as UTF-8 (lossy only for text that is not valid Unicode).
#[cfg(unix)]
fn os_bytes(arg: &std::ffi::OsStr) -> Vec<u8> {
    use std::os::unix::ffi::OsStrExt;
    arg.as_bytes().to_vec()
}

#[cfg(not(unix))]
fn os_bytes(arg: &std::ffi::OsStr) -> Vec<u8> {
    arg.to_string_lossy().into_owned().into_bytes()
}

/// A copy of this program run with `args` and no standard handles, with no
/// console of its own on Windows (a program started with none would otherwise
/// be given a new one).
fn quiet_copy(args: &[&str]) -> io::Result<std::process::Child> {
    let mut copy = Command::new(std::env::current_exe()?);
    copy.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS.
        copy.creation_flags(0x0000_0008);
    }
    copy.spawn()
}

/// A sleeping copy of this program in a process group of its own that ignores
/// hangups: `sh` sets the hangup to ignored, and an ignored signal stays
/// ignored across the `exec`. Its process id.
#[cfg(unix)]
fn spawn_own_group() -> io::Result<u32> {
    use std::os::unix::process::CommandExt;
    let exe = std::env::current_exe()?;
    let child = Command::new("/bin/sh")
        .arg("-c")
        .arg("trap '' HUP; exec \"$0\" --sleep 600")
        .arg(exe)
        .process_group(0)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    // Not waited for: it is meant to outlive this line.
    Ok(child.id())
}

#[cfg(not(unix))]
fn spawn_own_group() -> io::Result<u32> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "process groups are a Unix idea; the job object holds every process on Windows"))
}
