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
//!                         grandchild: <its process id> (on Windows once that
//!                         one is on this console)
//! spawn-own-group     ->  (Unix) the same, in a process group of its own
//!                         and deaf to hangups, as a shell job can be
//! spawn-own-console   ->  (Windows) the same, with no console of this
//!                         terminal's, as a program with its own window has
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
//! Run as `aicc-fake-cli --record <file>` it is a CLI run with no terminal
//! (the limits reading, 2.1.3-beta.43): see `record` below.
//!
//! With `AICC_FAKE_CLI_AS=claude` in its environment (and none of `--sleep`,
//! `--while` and `--record`) it is a stand-in for Claude Code's screen and hooks
//! instead (2.1.3-beta.31, lane L7r; `claude` below): it
//! draws Claude Code's prompt box and footer as the app reads them
//! (src/shared/claude-screen.ts), takes keys in raw mode, and runs the
//! SessionStart, UserPromptSubmit and Stop hooks its `--settings` name
//! through the hook command the app installs, as Claude Code starts one. No
//! model answers: a turn is a timed busy screen. Without that variable it is
//! the line program above, unchanged.
//!
//! The modes above are plain `std`, so the same binary builds on every OS.
//! The Claude Code mode also takes the helper library's JSON reader and
//! random id, and reads and sets its terminal with the system's own calls.
//! It never talks to a network or a real provider.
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
    if args.first().map(String::as_str) == Some("--record") {
        std::process::exit(record(&args));
    }
    if std::env::var(claude::AS_VAR).ok().as_deref() == Some(claude::AS_CLAUDE) {
        std::process::exit(claude::run(&args));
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
        } else if text == "spawn-own-console" {
            match spawn_own_console() {
                Ok(pid) => {
                    let _ = writeln!(out, "grandchild: {pid}");
                }
                Err(e) => {
                    let _ = writeln!(out, "grandchild error: {e}");
                }
            }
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
            // Not waited for: it is meant to outlive this line.
            match started.and_then(|child| once_on_the_console(child.id())) {
                Ok(pid) => {
                    let _ = writeln!(out, "grandchild: {pid}");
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

/// `--record <file> [--while <gate>] [--child <seconds>] [--exit <code>]`, then
/// anything: it prints `READING-MARKER` on both outputs, writes what it was
/// started with to `<file>` (its process id, its arguments in hex, its folder,
/// its whole environment, how much its standard input gave, on Unix which of
/// its three standard streams are the null device, and a child's process id),
/// then runs for as long as `<gate>` is there and exits `<code>` (else 0).
/// `--child` starts a sleeping copy first, which nothing here waits for.
fn record(args: &[String]) -> i32 {
    let Some(file) = args.get(1) else { return 2 };
    let after = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1));
    println!("READING-MARKER out");
    eprintln!("READING-MARKER err");
    let mut text = format!("pid {}\n", std::process::id());
    let all: Vec<String> = std::env::args_os().skip(1).map(|a| hex(&os_bytes(&a))).collect();
    text.push_str(&format!("argv {}\n", all.join(",")));
    if let Ok(dir) = std::env::current_dir() {
        text.push_str(&format!("cwd {}\n", dir.display()));
    }
    for (name, value) in std::env::vars_os() {
        text.push_str(&format!("env {}={}\n", name.to_string_lossy(), value.to_string_lossy()));
    }
    let mut taken = Vec::new();
    let read = io::Read::read_to_end(&mut io::stdin().lock(), &mut taken).map(|n| n.to_string()).unwrap_or_else(|_| "error".to_string());
    text.push_str(&format!("stdin {read}\n"));
    text.push_str(&format!("null {}\n", null_streams()));
    if let Some(secs) = after("--child") {
        // Not waited for: it is meant to run under this one.
        if let Ok(child) = quiet_copy(&["--sleep", secs.as_str()]) {
            text.push_str(&format!("child {}\n", child.id()));
        }
    }
    // Put in place whole, so a reader that sees the file sees all of it.
    let part = format!("{file}.part");
    if std::fs::write(&part, text).and_then(|_| std::fs::rename(&part, file)).is_err() {
        return 2;
    }
    if let Some(gate) = after("--while") {
        // Only a look that finds no file ends it, as `--while` above.
        while !matches!(std::path::Path::new(gate).try_exists(), Ok(false)) {
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    after("--exit").and_then(|c| c.parse::<i32>().ok()).unwrap_or(0)
}

/// Which of standard input, output and error are the null device, as `0,1,2`.
#[cfg(unix)]
fn null_streams() -> String {
    use std::os::unix::fs::MetadataExt;
    let Ok(null) = std::fs::metadata("/dev/null").map(|m| m.rdev()) else { return "unread".to_string() };
    let is_null = |fd: &u8| std::fs::metadata(format!("/dev/fd/{fd}")).map(|m| m.rdev() == null).unwrap_or(false);
    [0u8, 1, 2].iter().filter(|fd| is_null(fd)).map(u8::to_string).collect::<Vec<String>>().join(",")
}

/// Not asked on Windows: the marker the holder must not pass on is checked there.
#[cfg(not(unix))]
fn null_streams() -> String {
    "unread".to_string()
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

/// A sleeping copy with no console of this terminal's (`DETACHED_PROCESS`):
/// closing the terminal's pseudoconsole does not reach it. Its process id.
#[cfg(windows)]
fn spawn_own_console() -> io::Result<u32> {
    use std::os::windows::process::CommandExt;
    const DETACHED_PROCESS: u32 = 0x0000_0008;
    let child = Command::new(std::env::current_exe()?)
        .args(["--sleep", "600"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(DETACHED_PROCESS)
        .spawn()?;
    // Not waited for: it is meant to outlive this line.
    Ok(child.id())
}

#[cfg(not(windows))]
fn spawn_own_console() -> io::Result<u32> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "consoles are a Windows idea; a process group leaves a terminal elsewhere"))
}

/// `pid`, once that program is on this one's console. It joins the console as it starts, which can be after the call that
/// started it has returned, and closing a terminal reaches only what has joined. A test that ends the terminal as soon as
/// it reads the id would else, on a slow machine, end a terminal the program was not on yet, and find it still running.
/// Where this program has no console there is none to wait for.
#[cfg(windows)]
#[allow(unsafe_code)]
fn once_on_the_console(pid: u32) -> io::Result<u32> {
    use windows_sys::Win32::System::Console::GetConsoleProcessList;
    let began = std::time::Instant::now();
    loop {
        let mut list = [0u32; 64];
        // SAFETY: the call writes at most as many ids as `list` holds, into `list`, and keeps nothing.
        let on = unsafe { GetConsoleProcessList(list.as_mut_ptr(), list.len() as u32) } as usize;
        if on == 0 || list.iter().take(on).any(|&listed| listed == pid) {
            return Ok(pid);
        }
        if began.elapsed() > Duration::from_secs(10) {
            return Err(io::Error::new(io::ErrorKind::TimedOut, "the program never joined this console"));
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

#[cfg(not(windows))]
fn once_on_the_console(pid: u32) -> io::Result<u32> {
    Ok(pid)
}

/// The Claude Code stand-in (the module comment above; 2.1.3-beta.31, lane
/// L7r): its screen, its keys and its hooks. Its screen is drawn whole on
/// every change: a first row naming the stand-in and the run (the first eight
/// characters of its session id, so a screen tells this run's from the last
/// one's), the conversation (each
/// prompt, `● Done.` at each turn's end, what a hook added), then a status
/// row while a turn runs (its hint, "esc to interrupt", is what the app reads
/// as busy) or a blank one, a blank row, the prompt box (a rule, the pointer
/// and a no-break space with what is typed after it, a rule, each rule one
/// cell short of the terminal's width) and the footer two columns in. The
/// app reads that box as Claude Code's ready, empty prompt
/// (src/shared/claude-screen.ts readClaudeScreenWhy).
///
/// Keys: a character is typed; Enter sends what is typed as a prompt;
/// Backspace, Ctrl+U (clears), Ctrl+C (ends a turn, else clears, else ends
/// the program), Ctrl+D (ends it at an empty prompt), Esc (ends a turn); a
/// bracketed paste is typed as one piece. Ctrl+V and Alt+V (`ESC v`), the keys
/// the app sends for Claude Code's image paste, put the next `[Image #N]`
/// placeholder at the prompt, as Claude Code does once it has read a picture:
/// this program reads no clipboard, so a placeholder here says the key
/// arrived, not that a picture was there. A read of the terminal may end
/// inside an escape sequence (`ESC`, then `v` in the next read; a paste's
/// markers): the start of it waits for the rest, and an `ESC` that nothing
/// follows for ESC_WAIT is an Esc.
///
/// A prompt runs the UserPromptSubmit hooks while its turn already shows as
/// running, then the turn runs for 1.5 s (`busy <seconds>`: that many, up to
/// 120); at its end the Stop hooks run, still inside the turn. A Stop hook
/// that prints `{"decision":"block","reason":...}` starts another turn with
/// `stop_hook_active` true, as Claude Code carries on with the reason, three
/// more turns at most (the fourth block in a row is recorded and ends the
/// turn). What a SessionStart or UserPromptSubmit hook
/// prints (plain text, or `hookSpecificOutput.additionalContext`) is added to
/// the conversation. A prompt typed while a turn runs waits for it. Each hook
/// a `--settings` file or JSON names for the event (`hooks.<event>[].hooks[]`)
/// runs as Claude Code runs a command hook: `/bin/sh -c <command>`, or on
/// Windows Git for Windows' `bin\bash.exe -c <command>` (found by
/// CLAUDE_CODE_GIT_BASH_PATH or by the folder of `git.exe` on PATH) and
/// PowerShell without it; the event's JSON on its standard input, its
/// timeout in seconds (60 when none); one that times out is ended with what
/// it started (its process group on Unix, a job object on Windows), and
/// its output is read for no longer than READ_GRACE past its time (the
/// record's `pipesClosed` says whether it was read to its end). An `http`
/// hook is not run (it would be a network call): the record says it was
/// skipped.
///
/// `--version` prints VERSION_LINE; `-p`/`--print` and Claude Code's own
/// subcommands say they are not part of the stand-in and end 1. When its
/// standard input ends, it ends once no turn is left to run.
mod claude {
    use aicc_helper::json::{self, Value};
    use std::io::{self, Read, Write};
    use std::path::PathBuf;
    use std::process::{Command, Stdio};
    use std::sync::mpsc::{self, RecvTimeoutError};
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

    /// The variable that turns the mode on, and the value that does.
    pub const AS_VAR: &str = "AICC_FAKE_CLI_AS";
    pub const AS_CLAUDE: &str = "claude";
    /// A file the mode appends what it did to, one JSON object a line (`t`
    /// names what): `start`, `prompt`, `queued`, `hook` (each hook run, what
    /// it printed and how it ended), `hook-skipped`, `context`, `stop-block`,
    /// `turn-end`, `interrupted`, `paste-key`, `resize` (the terminal's size
    /// changed: the size it has now, as `start` names the one it began with) and
    /// `exit`. Unset: no file.
    pub const LOG_VAR: &str = "AICC_FAKE_CLI_LOG";
    /// What `--version` prints: the version ci.yml pins for the real CLI.
    pub const VERSION_LINE: &str = "2.1.332 (Claude Code)";
    /// Claude Code's subcommands: none starts a session here.
    const SUBCOMMANDS: [&str; 8] = ["mcp", "doctor", "auth", "config", "update", "install", "setup-token", "plugin"];
    /// The prompt row's pointer, the borders' rule and the no-break space
    /// Claude Code draws after the pointer (claude-screen.ts POINTER, RULE).
    const POINTER: char = '\u{276f}';
    const RULE: char = '\u{2500}';
    const NO_BREAK_SPACE: char = '\u{a0}';
    /// The status row of a turn that runs.
    const BUSY_ROW: &str = "\u{273b} Working\u{2026} (esc to interrupt)";
    /// The footer, two columns in.
    const FOOTER: &str = "  ? for shortcuts";
    /// The first row after `aicc-fake-cli <the first eight characters of the
    /// session id>`.
    const BANNER_TAIL: &str = ": a stand-in for Claude Code's screen and hooks; no model answers";
    /// The end of a bracketed paste.
    const PASTE_END: [char; 6] = ['\x1b', '[', '2', '0', '1', '~'];
    /// A turn's length, unless its prompt is `busy <seconds>`.
    const TURN: Duration = Duration::from_millis(1500);
    const LONGEST_TURN_SECS: u64 = 120;
    /// How many Stops in a row the hooks block: a turn is started again after
    /// each of the first three, and the fourth ends it (a block is recorded
    /// either way).
    const STOP_BLOCKS_MAX: u32 = 4;
    /// How often the mode looks at the clock and at the terminal's size.
    const TICK: Duration = Duration::from_millis(100);
    /// How long an `ESC` that ended a read waits for a byte to follow before
    /// it is an Esc: far more than the pause between the two halves of a key
    /// sequence a terminal cut in two. What follows it joins it only when it
    /// makes a sequence (`v`, `[`, `O`, a printable character for Alt and that
    /// key); a control character or DEL after it settles it as an Esc first.
    const ESC_WAIT: Duration = Duration::from_millis(300);
    /// How long the start of a longer escape sequence (a control sequence, a
    /// paste's marker) a read ended inside waits for the rest before it is
    /// dropped, or typed into a paste.
    const HELD_SEQUENCE: Duration = Duration::from_secs(1);
    /// How long past its own time a hook's output is read: a hook ended at its
    /// time has closed its pipes by then, unless something it started still
    /// holds them.
    const READ_GRACE: Duration = Duration::from_secs(2);
    /// The most of a hook's output kept, and of a settings file read.
    const HOOK_OUT_MAX: u64 = 64 * 1024;
    const SETTINGS_MAX: u64 = 4 * 1024 * 1024;
    /// Conversation rows kept.
    const KEPT_LINES: usize = 200;
    /// The events whose hooks it runs.
    const EVENTS: [&str; 3] = ["SessionStart", "UserPromptSubmit", "Stop"];

    /// The mode, with the program's arguments; its exit code.
    pub fn run(args: &[String]) -> i32 {
        if args.iter().any(|a| a == "--version" || a == "-v") {
            println!("{VERSION_LINE}");
            return 0;
        }
        if args.iter().any(|a| a == "-p" || a == "--print") {
            eprintln!("aicc-fake-cli: no model answers here, so there is nothing to print");
            return 1;
        }
        if let Some(word) = args.first().filter(|a| SUBCOMMANDS.contains(&a.as_str())) {
            eprintln!("aicc-fake-cli: `{word}` is not part of this stand-in");
            return 1;
        }
        let mut cli = Cli::new(args);
        let saved = term::enter();
        cli.size = term::size().unwrap_or((80, 24));
        let hooks: Vec<(&str, Value)> = EVENTS.iter().map(|e| (*e, Value::uint(cli.hooks_for(e).len() as u64))).collect();
        // Of those, the command hooks: the only ones it runs.
        let commands: Vec<(&str, Value)> = EVENTS.iter().map(|e| (*e, Value::uint(cli.hooks_for(e).iter().filter(|h| h.kind == "command").count() as u64))).collect();
        cli.note(
            "start",
            vec![
                ("args", Value::Arr(args.iter().map(|a| Value::str(a)).collect())),
                ("cwd", Value::str(&cli.cwd)),
                ("raw", Value::Bool(saved.is_some())),
                ("cols", Value::uint(u64::from(cli.size.0))),
                ("rows", Value::uint(u64::from(cli.size.1))),
                ("settings", Value::uint(cli.settings.len() as u64)),
                ("settingsErrors", Value::Arr(cli.settings_errors.iter().map(|e| Value::str(e)).collect())),
                ("hooks", Value::obj(hooks)),
                ("commandHooks", Value::obj(commands)),
            ],
        );
        cli.draw();
        cli.hook("SessionStart", vec![("source", Value::str("startup"))]);
        cli.draw();
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        let reader = std::thread::Builder::new().spawn(move || {
            let mut stdin = io::stdin();
            let mut buf = [0u8; 4096];
            loop {
                match stdin.read(&mut buf) {
                    Ok(0) => return,
                    Ok(n) => {
                        if tx.send(buf[..n].to_vec()).is_err() {
                            return;
                        }
                    }
                    Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                    Err(_) => return,
                }
            }
        });
        let mut input_open = reader.is_ok();
        let code = loop {
            if let Some(code) = cli.quit {
                break code;
            }
            if input_open {
                match rx.recv_timeout(TICK) {
                    Ok(bytes) => cli.keys(&bytes),
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => {
                        input_open = false;
                        // No byte will follow an escape it held back.
                        cli.release_held(true);
                    }
                }
            } else if cli.turn.is_none() && cli.queued.is_empty() {
                // Its input ended: once no turn is left to run, it ends too.
                break 0;
            } else {
                std::thread::sleep(TICK);
            }
            cli.release_held(false);
            if cli.turn.as_ref().is_some_and(|t| Instant::now() >= t.until) {
                cli.end_turn();
            }
            if let Some(size) = term::size() {
                if size != cli.size {
                    cli.size = size;
                    cli.note("resize", vec![("cols", Value::uint(u64::from(size.0))), ("rows", Value::uint(u64::from(size.1)))]);
                    cli.draw();
                }
            }
        };
        cli.note("exit", vec![("code", Value::Num(code.to_string()))]);
        term::leave(saved);
        code
    }

    /// A turn that runs.
    struct Turn {
        until: Instant,
        prompt: String,
        stop_active: bool,
        blocks: u32,
    }

    struct Cli {
        session: String,
        cwd: String,
        transcript: String,
        settings: Vec<Value>,
        settings_errors: Vec<String>,
        log: Option<PathBuf>,
        input: String,
        images: u32,
        lines: Vec<String>,
        turn: Option<Turn>,
        queued: Vec<String>,
        /// Columns and rows.
        size: (u16, u16),
        /// The start of a character a read cut off.
        pending: Vec<u8>,
        /// The start of an escape sequence a read ended inside (an `ESC` alone,
        /// a control sequence with no final character yet, the first characters
        /// of a paste's end marker) and when it was held: the next read gives
        /// the rest (`keys`), or `release_held` decides it did not come.
        held: String,
        held_at: Option<Instant>,
        /// A bracketed paste that has not ended yet.
        paste: Option<String>,
        quit: Option<i32>,
    }

    impl Cli {
        fn new(args: &[String]) -> Cli {
            let cwd = std::env::current_dir().map(|d| d.display().to_string()).unwrap_or_default();
            let session = session_id();
            let home = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).unwrap_or_default();
            // Where Claude Code would keep the conversation; this program writes none.
            let folder: String = cwd.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
            let transcript = if home.is_empty() {
                String::new()
            } else {
                PathBuf::from(&home).join(".claude").join("projects").join(folder).join(format!("{session}.jsonl")).display().to_string()
            };
            let mut settings = Vec::new();
            let mut settings_errors = Vec::new();
            for given in settings_args(args) {
                match read_settings(&given) {
                    Ok(v) => settings.push(v),
                    Err(e) => settings_errors.push(e),
                }
            }
            // The first row names the run, so a screen of this run is told from the last run's.
            let first_row = format!("aicc-fake-cli {}{BANNER_TAIL}", session.get(..8).unwrap_or(session.as_str()));
            Cli {
                session,
                cwd,
                transcript,
                settings,
                settings_errors,
                log: std::env::var_os(LOG_VAR).filter(|v| !v.is_empty()).map(PathBuf::from),
                input: String::new(),
                images: 0,
                lines: vec![first_row],
                turn: None,
                queued: Vec::new(),
                size: (80, 24),
                pending: Vec::new(),
                held: String::new(),
                held_at: None,
                paste: None,
                quit: None,
            }
        }

        /// One record in the log file.
        fn note(&self, what: &str, members: Vec<(&str, Value)>) {
            let Some(path) = &self.log else { return };
            let mut all = vec![
                ("t", Value::str(what)),
                ("at", Value::uint(now_ms())),
                ("pid", Value::uint(u64::from(std::process::id()))),
                ("session", Value::str(&self.session)),
            ];
            all.extend(members);
            let mut line = Value::obj(all).to_json();
            line.push('\n');
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
                let _ = f.write_all(line.as_bytes());
            }
        }

        /// Rows added to the conversation.
        fn add(&mut self, text: &str) {
            for l in text.split('\n') {
                self.lines.push(l.trim_end_matches('\r').to_string());
            }
            if self.lines.len() > KEPT_LINES {
                let cut = self.lines.len() - KEPT_LINES;
                self.lines.drain(..cut);
            }
        }

        /// What one read of the terminal gave, after what an earlier read left
        /// inside an escape sequence.
        fn keys(&mut self, bytes: &[u8]) {
            self.pending.extend_from_slice(bytes);
            let decoded = match std::str::from_utf8(&self.pending) {
                Ok(s) => {
                    let s = s.to_string();
                    self.pending.clear();
                    s
                }
                // A character the read cut off: its start waits for the next read.
                Err(e) if e.error_len().is_none() => {
                    let good = e.valid_up_to();
                    let s = String::from_utf8_lossy(&self.pending[..good]).into_owned();
                    self.pending.drain(..good);
                    s
                }
                Err(_) => {
                    let s = String::from_utf8_lossy(&self.pending).into_owned();
                    self.pending.clear();
                    s
                }
            };
            let mut text = std::mem::take(&mut self.held);
            self.held_at = None;
            text.push_str(&decoded);
            self.feed(&text, false);
            self.draw();
        }

        /// The start of an escape sequence the read ended inside, kept for the
        /// next read.
        fn hold(&mut self, start: &[char]) {
            self.held = start.iter().collect();
            self.held_at = Some(Instant::now());
        }

        /// An escape the last read ended inside whose rest has not come: an
        /// `ESC` alone is an Esc once ESC_WAIT has passed, a longer one is
        /// settled after HELD_SEQUENCE (or at once when `force`d, the input
        /// having ended: nothing will follow). Drawn after.
        fn release_held(&mut self, force: bool) {
            let Some(since) = self.held_at else { return };
            let patience = if self.held == "\x1b" && self.paste.is_none() { ESC_WAIT } else { HELD_SEQUENCE };
            if !force && since.elapsed() < patience {
                return;
            }
            let text = std::mem::take(&mut self.held);
            self.held_at = None;
            self.feed(&text, true);
            self.draw();
        }

        /// The keys in `text`. `last` says nothing will follow it: an escape
        /// sequence it ends inside is then settled (an `ESC` alone is an Esc, a
        /// longer unfinished one is dropped, the start of a paste's end marker
        /// is pasted text); otherwise that start is held for the next read.
        fn feed(&mut self, text: &str, last: bool) {
            let chars: Vec<char> = text.chars().collect();
            let mut i = 0;
            while i < chars.len() && self.quit.is_none() {
                let c = chars[i];
                if self.paste.is_some() {
                    let rest = &chars[i..];
                    if rest.starts_with(&PASTE_END) {
                        let pasted = self.paste.take().unwrap_or_default();
                        self.input.push_str(&pasted);
                        i += PASTE_END.len();
                    } else if !last && rest.len() < PASTE_END.len() && PASTE_END.starts_with(rest) {
                        // The end marker, cut by the read: its start waits for the rest.
                        self.hold(rest);
                        break;
                    } else {
                        if let Some(p) = self.paste.as_mut() {
                            p.push(if c == '\r' || c == '\n' { ' ' } else { c });
                        }
                        i += 1;
                    }
                    continue;
                }
                i += 1;
                match c {
                    '\x1b' => match chars.get(i) {
                        // Nothing after it in this read: an Esc, if nothing follows.
                        None if !last => {
                            self.hold(&chars[i - 1..]);
                            break;
                        }
                        None => self.escape(),
                        Some('v') => {
                            i += 1;
                            self.paste_key("alt+v");
                        }
                        Some('[') => {
                            // A control sequence: its parameters, then one final character.
                            let start = i + 1;
                            let mut end = start;
                            while end < chars.len() && !('\u{40}'..='\u{7e}').contains(&chars[end]) {
                                end += 1;
                            }
                            if end >= chars.len() {
                                // No final character yet: the read ended inside it.
                                if !last {
                                    self.hold(&chars[i - 1..]);
                                    break;
                                }
                                i = chars.len();
                            } else {
                                let params: String = chars[start..end].iter().collect();
                                if chars[end] == '~' && params == "200" {
                                    self.paste = Some(String::new());
                                }
                                i = end + 1;
                            }
                        }
                        Some('O') => {
                            // One character follows it; a read may have ended before it.
                            if i + 1 >= chars.len() {
                                if !last {
                                    self.hold(&chars[i - 1..]);
                                    break;
                                }
                                i = chars.len();
                            } else {
                                i += 2;
                            }
                        }
                        // A control character (below 0x20: ESC, CR, Ctrl+C, Backspace,
                        // ...) or DEL after an `ESC` is no key sequence's second half:
                        // the Esc stands alone and ends what it ends, and the character
                        // is read as its own key next (`i` still points at it). The
                        // app's quit keys for a running turn are an Esc and, 100 ms
                        // later, a Ctrl+C: joined, they would be one Alt+Ctrl+C, the
                        // turn would run on and the Ctrl+C be lost.
                        Some(next) if next.is_ascii_control() => self.escape(),
                        // Any other character: Alt and that key, taken together.
                        Some(_) => i += 1,
                    },
                    '\x16' => self.paste_key("ctrl+v"),
                    '\r' | '\n' => self.submit(),
                    '\x7f' | '\x08' => {
                        self.input.pop();
                    }
                    '\x15' => self.input.clear(),
                    '\x03' => {
                        if self.turn.is_some() {
                            self.escape();
                        } else if !self.input.is_empty() {
                            self.input.clear();
                        } else {
                            self.quit = Some(0);
                        }
                    }
                    '\x04' => {
                        if self.input.is_empty() {
                            self.quit = Some(0);
                        }
                    }
                    c if (c as u32) < 0x20 => {}
                    c => self.input.push(c),
                }
            }
        }

        /// Claude Code's image paste key: the next placeholder at the prompt.
        fn paste_key(&mut self, key: &str) {
            self.images += 1;
            if !self.input.is_empty() && !self.input.ends_with(' ') {
                self.input.push(' ');
            }
            self.input.push_str(&format!("[Image #{}] ", self.images));
            self.note("paste-key", vec![("key", Value::str(key)), ("image", Value::uint(u64::from(self.images)))]);
        }

        /// Esc: a turn that runs ends, with no Stop hook; what waited for it
        /// goes back to the prompt.
        fn escape(&mut self) {
            if self.turn.take().is_none() {
                return;
            }
            self.add("  \u{23bf} Interrupted by user");
            self.note("interrupted", vec![]);
            if !self.queued.is_empty() {
                let mut back = self.queued.drain(..).collect::<Vec<_>>().join(" ");
                if !self.input.is_empty() {
                    back.push(' ');
                    back.push_str(&self.input);
                }
                self.input = back;
            }
        }

        /// Enter.
        fn submit(&mut self) {
            let text = self.input.trim().to_string();
            self.input.clear();
            if text.is_empty() {
                return;
            }
            if self.turn.is_some() {
                self.note("queued", vec![("text", Value::str(&text))]);
                self.queued.push(text);
                return;
            }
            self.prompt(text);
        }

        /// A prompt sent: its hooks inside its turn, then the turn.
        fn prompt(&mut self, text: String) {
            if text == "/exit" || text == "/quit" {
                self.quit = Some(0);
                return;
            }
            self.add(&format!("> {text}"));
            self.note("prompt", vec![("text", Value::str(&text)), ("images", Value::uint(text.matches("[Image #").count() as u64))]);
            let length = busy_secs(&text).map(Duration::from_secs).unwrap_or(TURN);
            self.turn = Some(Turn { until: Instant::now() + Duration::from_secs(3600), prompt: text.clone(), stop_active: false, blocks: 0 });
            self.draw();
            let outs = self.hook("UserPromptSubmit", vec![("prompt", Value::str(&text))]);
            if outs.iter().any(|o| block_reason(o).is_some()) {
                self.turn = None;
                self.add("  \u{23bf} a UserPromptSubmit hook blocked this prompt");
                self.note("prompt-blocked", vec![]);
                return;
            }
            if let Some(t) = self.turn.as_mut() {
                t.until = Instant::now() + length;
            }
        }

        /// A turn's end: its Stop hooks, still inside it.
        fn end_turn(&mut self) {
            let Some((prompt, stop_active, blocks)) = self.turn.as_ref().map(|t| (t.prompt.clone(), t.stop_active, t.blocks)) else { return };
            self.add("\u{25cf} Done.");
            self.draw();
            let outs = self.hook("Stop", vec![("stop_hook_active", Value::Bool(stop_active))]);
            self.turn = None;
            let reason = outs.iter().find_map(block_reason);
            self.note("turn-end", vec![("stopActive", Value::Bool(stop_active)), ("blocked", Value::Bool(reason.is_some()))]);
            if let Some(reason) = reason {
                self.note("stop-block", vec![("reason", Value::str(&reason)), ("blocks", Value::uint(u64::from(blocks + 1)))]);
                self.add(&format!("  \u{23bf} Stop hook feedback: {reason}"));
                if blocks + 1 < STOP_BLOCKS_MAX {
                    self.turn = Some(Turn { until: Instant::now() + TURN, prompt, stop_active: true, blocks: blocks + 1 });
                    self.draw();
                    return;
                }
            }
            // What waited for the turn runs next. A prompt a UserPromptSubmit
            // hook blocks starts no turn, so the one after it is taken up too:
            // left queued, it would never run, and the program, its input
            // ended, would wait on it for ever.
            while self.turn.is_none() && self.quit.is_none() && !self.queued.is_empty() {
                let next = self.queued.remove(0);
                self.prompt(next);
            }
            self.draw();
        }

        /// Each hook the settings name for `event`.
        fn hooks_for(&self, event: &str) -> Vec<HookEntry> {
            let mut found = Vec::new();
            for s in &self.settings {
                let Some(Value::Arr(groups)) = s.get("hooks").and_then(|h| h.get(event)) else { continue };
                for g in groups {
                    let Some(Value::Arr(hooks)) = g.get("hooks") else { continue };
                    for h in hooks {
                        let kind = h.get("type").and_then(Value::as_str).unwrap_or("").to_string();
                        let command = h.get("command").and_then(Value::as_str).map(str::to_string);
                        // 2.1.3-beta.40: a hook with `args` (a list of text) is a program and its arguments, as Claude Code
                        // 2.1.139 and later starts one; any other `args` is no list of arguments, and the entry is a command.
                        let args = match h.get("args") {
                            Some(Value::Arr(items)) => {
                                let words: Vec<String> = items.iter().filter_map(|a| a.as_str().map(str::to_string)).collect();
                                (words.len() == items.len()).then_some(words)
                            }
                            _ => None,
                        };
                        let timeout = h.get("timeout").and_then(Value::as_u64).unwrap_or(60);
                        found.push(HookEntry { kind, command, args, timeout });
                    }
                }
            }
            found
        }

        /// Run `event`'s hooks with its JSON; what each printed, as JSON when
        /// it is JSON (Null for a hook that did not end 0).
        fn hook(&mut self, event: &str, extra: Vec<(&str, Value)>) -> Vec<Value> {
            let mut payload = vec![
                ("session_id", Value::str(&self.session)),
                ("transcript_path", Value::str(&self.transcript)),
                ("cwd", Value::str(&self.cwd)),
                ("permission_mode", Value::str("default")),
                ("hook_event_name", Value::str(event)),
            ];
            payload.extend(extra);
            let input = Value::obj(payload).to_json();
            let mut outs = Vec::new();
            for HookEntry { kind, command, args, timeout } in self.hooks_for(event) {
                let Some(command) = command.filter(|_| kind == "command") else {
                    self.note("hook-skipped", vec![("event", Value::str(event)), ("type", Value::str(&kind))]);
                    continue;
                };
                let start = match &args {
                    Some(args) => Start::Program(&command, args),
                    None => Start::Shell(&command),
                };
                let ran = run_command(start, &input, timeout);
                let out = String::from_utf8_lossy(&ran.out).into_owned();
                self.note(
                    "hook",
                    vec![
                        ("event", Value::str(event)),
                        ("launcher", Value::str(ran.launcher)),
                        ("code", ran.code.map(|c| Value::Num(c.to_string())).unwrap_or(Value::Null)),
                        ("ms", Value::uint(ran.ms)),
                        ("timedOut", Value::Bool(ran.timed_out)),
                        ("pipesClosed", Value::Bool(ran.pipes_closed)),
                        ("out", Value::str(&out)),
                        ("errBytes", Value::uint(ran.err_bytes)),
                        ("error", ran.error.as_deref().map(Value::str).unwrap_or(Value::Null)),
                    ],
                );
                let value = if ran.code == Some(0) { json::parse(out.trim().as_bytes()).unwrap_or_else(|_| Value::str(out.trim())) } else { Value::Null };
                if let Some(context) = added_context(event, &value) {
                    self.note("context", vec![("event", Value::str(event)), ("text", Value::str(&context))]);
                    self.add(&format!("  \u{23bf} {event} hook added: {context}"));
                }
                outs.push(value);
            }
            outs
        }

        /// The whole screen, drawn again.
        fn draw(&self) {
            let cols = usize::from(self.size.0.max(20));
            let rows = usize::from(self.size.1.max(8));
            let width = cols - 1;
            let rule: String = std::iter::repeat(RULE).take(width).collect();
            let typed: Vec<char> = self.input.chars().collect();
            let mut prompt_rows: Vec<String> = typed
                .chunks(width - 2)
                .enumerate()
                .map(|(k, part)| {
                    let part: String = part.iter().collect();
                    if k == 0 {
                        format!("{POINTER}{NO_BREAK_SPACE}{part}")
                    } else {
                        format!("  {part}")
                    }
                })
                .collect();
            if prompt_rows.is_empty() {
                prompt_rows.push(format!("{POINTER}{NO_BREAK_SPACE}"));
            }
            prompt_rows.truncate(20);
            // Under the conversation: the status row (or a blank one), a blank
            // row, the two rules around the prompt rows, and the footer.
            let room = rows.saturating_sub(prompt_rows.len() + 5);
            let skip = self.lines.len().saturating_sub(room);
            let mut screen: Vec<String> = self.lines[skip..].iter().map(|l| l.chars().take(width).collect::<String>()).collect();
            screen.push(if self.turn.is_some() { BUSY_ROW.to_string() } else { String::new() });
            screen.push(String::new());
            screen.push(rule.clone());
            let prompt_at = screen.len();
            screen.extend(prompt_rows.iter().cloned());
            screen.push(rule);
            screen.push(FOOTER.to_string());
            let mut frame = String::from("\x1b[0m\x1b[?25l\x1b[H\x1b[2J");
            for (r, row) in screen.iter().enumerate() {
                frame.push_str(&format!("\x1b[{};1H{row}", r + 1));
            }
            let last = prompt_rows.len() - 1;
            let col = (prompt_rows[last].chars().count() + 1).min(cols);
            frame.push_str(&format!("\x1b[{};{col}H\x1b[?25h", prompt_at + last + 1));
            let mut out = io::stdout().lock();
            let _ = out.write_all(frame.as_bytes());
            let _ = out.flush();
        }
    }

    /// What a SessionStart or UserPromptSubmit hook adds: its plain text, or
    /// its JSON's `hookSpecificOutput.additionalContext`.
    fn added_context(event: &str, out: &Value) -> Option<String> {
        if event != "SessionStart" && event != "UserPromptSubmit" {
            return None;
        }
        match out {
            Value::Str(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
            Value::Obj(_) => out
                .get("hookSpecificOutput")
                .and_then(|h| h.get("additionalContext"))
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_string),
            _ => None,
        }
    }

    /// A hook's block (`"decision": "block"`), with its reason.
    fn block_reason(out: &Value) -> Option<String> {
        (out.get("decision").and_then(Value::as_str) == Some("block")).then(|| out.get("reason").and_then(Value::as_str).unwrap_or("").to_string())
    }

    /// `busy <seconds>`: a turn of that many seconds.
    fn busy_secs(text: &str) -> Option<u64> {
        let secs: u64 = text.strip_prefix("busy ")?.trim().parse().ok()?;
        Some(secs.clamp(1, LONGEST_TURN_SECS))
    }

    /// Each `--settings` value, a file or JSON, in order.
    fn settings_args(args: &[String]) -> Vec<String> {
        let mut given = Vec::new();
        let mut i = 0;
        while i < args.len() {
            if args[i] == "--settings" {
                if let Some(v) = args.get(i + 1) {
                    given.push(v.clone());
                }
                i += 2;
                continue;
            }
            if let Some(v) = args[i].strip_prefix("--settings=") {
                given.push(v.to_string());
            }
            i += 1;
        }
        given
    }

    fn read_settings(given: &str) -> Result<Value, String> {
        let bytes = if given.trim_start().starts_with('{') {
            given.as_bytes().to_vec()
        } else {
            let len = std::fs::metadata(given).map_err(|e| format!("{given}: {e}"))?.len();
            if len > SETTINGS_MAX {
                return Err(format!("{given}: larger than {SETTINGS_MAX} bytes"));
            }
            std::fs::read(given).map_err(|e| format!("{given}: {e}"))?
        };
        json::parse(&bytes).map_err(|e| format!("{given}: not JSON ({e:?})"))
    }

    /// One hook of the settings: its type, its command, its arguments when it has them (2.1.3-beta.40:
    /// the program form, a `command` that is the program and `args` its arguments) and its timeout.
    struct HookEntry {
        kind: String,
        command: Option<String>,
        args: Option<Vec<String>>,
        timeout: u64,
    }

    /// How a hook is started, as Claude Code starts it: the command string through the shell, or (2.1.139 and
    /// later, a hook with `args`) the program and its arguments themselves, with no shell between.
    enum Start<'a> {
        Shell(&'a str),
        Program(&'a str, &'a [String]),
    }

    /// One hook command's run.
    struct Ran {
        launcher: &'static str,
        code: Option<i32>,
        ms: u64,
        timed_out: bool,
        /// Each of its output pipes was read to its end within the time given
        /// for it: false while something it started still holds one.
        pipes_closed: bool,
        out: Vec<u8>,
        err_bytes: u64,
        error: Option<String>,
    }

    fn run_command(start: Start<'_>, input: &str, timeout_secs: u64) -> Ran {
        let started = Instant::now();
        let (mut cmd, launcher) = match start {
            Start::Shell(command) => launcher(command),
            Start::Program(program, args) => {
                let mut cmd = Command::new(program);
                cmd.args(args);
                (cmd, "program")
            }
        };
        cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            // A process group of its own: a hook that times out is ended with
            // whatever it started (Tree::end).
            cmd.process_group(0);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // CREATE_NO_WINDOW: the hook takes nothing of the session's console.
            cmd.creation_flags(0x0800_0000);
        }
        let mut ran = Ran { launcher, code: None, ms: 0, timed_out: false, pipes_closed: false, out: Vec::new(), err_bytes: 0, error: None };
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                ran.error = Some(e.to_string());
                ran.ms = elapsed_ms(started);
                return ran;
            }
        };
        // Right after the spawn. On Unix the hook already leads a group of its own
        // (made as it started). On Windows the job is made and the hook put in it
        // now, so what the hook starts after that is in it too; std::process cannot
        // start a process suspended, so a program the hook starts in the first
        // instant, before this call returns, would be outside the job and outlive a
        // timeout's kill. The shell's own start-up takes far longer than the call,
        // which makes that practically impossible: a window, not a guarantee.
        let tree = tree_of(&child);
        if let Some(mut stdin) = child.stdin.take() {
            // Dropped at the end of this block: the hook reads to its end.
            let _ = stdin.write_all(input.as_bytes());
        }
        let out = reader_of(child.stdout.take());
        let err = reader_of(child.stderr.take());
        let deadline = started + Duration::from_secs(timeout_secs.clamp(1, 600));
        loop {
            match child.try_wait() {
                Ok(Some(status)) => {
                    ran.code = status.code();
                    break;
                }
                Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(10)),
                Ok(None) => {
                    ran.timed_out = true;
                    tree.end(&mut child);
                    break;
                }
                Err(e) => {
                    ran.error = Some(e.to_string());
                    break;
                }
            }
        }
        // Read to the end of each pipe, but for no longer than READ_GRACE past
        // the hook's own time: a program the hook started and that outlives
        // it may still hold the pipes, and the stand-in must not wait on it.
        let give_up = deadline + READ_GRACE;
        let out_read = out.recv_timeout(give_up.saturating_duration_since(Instant::now()));
        let err_read = err.recv_timeout(give_up.saturating_duration_since(Instant::now()));
        ran.pipes_closed = out_read.is_ok() && err_read.is_ok();
        ran.out = out_read.unwrap_or_default();
        ran.err_bytes = err_read.map(|b| b.len() as u64).unwrap_or(0);
        ran.ms = elapsed_ms(started);
        ran
    }

    /// A thread that reads `from` as `keep` does, and the channel its result
    /// comes on (a closed channel when there is nothing to read).
    fn reader_of(from: Option<impl Read + Send + 'static>) -> mpsc::Receiver<Vec<u8>> {
        let (tx, rx) = mpsc::channel();
        if let Some(from) = from {
            std::thread::spawn(move || {
                let _ = tx.send(keep(from));
            });
        }
        rx
    }

    /// At most HOOK_OUT_MAX of what `from` gives; the rest read and dropped,
    /// so a hook never waits on a full pipe.
    fn keep(mut from: impl Read) -> Vec<u8> {
        let mut kept = Vec::new();
        let _ = (&mut from).take(HOOK_OUT_MAX).read_to_end(&mut kept);
        let _ = io::copy(&mut from, &mut io::sink());
        kept
    }

    /// What a hook started, kept so that a hook that runs out of time is ended
    /// with it: its process group on Unix (its own, made when it started, so
    /// only its id is needed), a job object on Windows (every process the hook
    /// starts after the job holds it is in it, whatever its parentage; see
    /// `job::Job::around` for the instant before; none when the job could not be
    /// made, and `taskkill /T` is tried instead).
    #[cfg(unix)]
    struct Tree;
    #[cfg(windows)]
    struct Tree(Option<job::Job>);

    #[cfg(unix)]
    fn tree_of(_child: &std::process::Child) -> Tree {
        Tree
    }

    #[cfg(windows)]
    fn tree_of(child: &std::process::Child) -> Tree {
        Tree(job::Job::around(child))
    }

    impl Tree {
        /// The hook ended with everything it started, then the hook's own
        /// process, in case that missed it.
        fn end(&self, child: &mut std::process::Child) {
            #[cfg(unix)]
            {
                kill_group(child.id());
            }
            #[cfg(windows)]
            {
                if !self.0.as_ref().is_some_and(|j| j.end()) {
                    use std::os::windows::process::CommandExt;
                    let taskkill = std::env::var_os("SystemRoot").map(|root| PathBuf::from(root).join("System32").join("taskkill.exe")).unwrap_or_else(|| PathBuf::from("taskkill.exe"));
                    let pid = child.id().to_string();
                    let _ = Command::new(taskkill)
                        .args(["/PID", pid.as_str(), "/T", "/F"])
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .creation_flags(0x0800_0000)
                        .status();
                }
            }
            let _ = child.kill();
            let _ = child.wait();
        }
    }

    /// SIGKILL to the process group whose leader is process `pid`.
    #[cfg(unix)]
    #[allow(unsafe_code)]
    fn kill_group(pid: u32) {
        let Ok(leader) = libc::pid_t::try_from(pid) else { return };
        // SAFETY: kill takes a process id (negative: the group of that id) and a
        // signal number, both by value, and touches no memory of this program; a
        // group that no longer exists is an error the call returns and this
        // ignores.
        let _ = unsafe { libc::kill(-leader, libc::SIGKILL) };
    }

    /// A job object on Windows with a hook's process in it. A process the hook
    /// starts after that is in the job too, however its parentage runs (a
    /// shell's background job, an `exec`), unless the job were to let it break
    /// away, which it does not; ending the job ends them all. The hook is
    /// already running when it is put in: std::process cannot spawn suspended,
    /// so a process it starts in that first instant is outside the job and
    /// survives the kill. A shell's own start-up takes far longer than the
    /// call, so that is practically impossible, but it is not excluded.
    #[cfg(windows)]
    mod job {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
        use windows_sys::Win32::System::JobObjects::{AssignProcessToJobObject, CreateJobObjectW, TerminateJobObject};

        pub struct Job(HANDLE);

        impl Job {
            /// A new job holding `child`'s process; None when the job could not
            /// be made or the process not put in it.
            /// The process is already running when it is put in the job, so a
            /// program it started before this call is outside it (see the module doc).
            #[allow(unsafe_code)]
            pub fn around(child: &std::process::Child) -> Option<Job> {
                // SAFETY: CreateJobObjectW is given two null pointers (no security
                // attributes, no name) and answers a handle or null; the handle and
                // the process handle `child` keeps open while it is borrowed here
                // go to AssignProcessToJobObject by value; a handle that cannot be
                // used is closed.
                unsafe {
                    let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                    if job.is_null() {
                        return None;
                    }
                    if AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) == 0 {
                        CloseHandle(job);
                        return None;
                    }
                    Some(Job(job))
                }
            }

            /// Every process in the job ended; whether the call said it was.
            #[allow(unsafe_code)]
            pub fn end(&self) -> bool {
                // SAFETY: TerminateJobObject takes the handle CreateJobObjectW
                // answered, which this value holds until it is dropped, and an exit
                // code, both by value.
                unsafe { TerminateJobObject(self.0, 1) != 0 }
            }
        }

        impl Drop for Job {
            #[allow(unsafe_code)]
            fn drop(&mut self) {
                // SAFETY: the handle CreateJobObjectW answered, closed once, here.
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    #[cfg(unix)]
    fn launcher(command: &str) -> (Command, &'static str) {
        let mut cmd = Command::new("/bin/sh");
        cmd.arg("-c").arg(command);
        (cmd, "sh")
    }

    #[cfg(windows)]
    fn launcher(command: &str) -> (Command, &'static str) {
        if let Some(bash) = git_bash() {
            let mut cmd = Command::new(bash);
            cmd.arg("-c").arg(command);
            return (cmd, "git-bash");
        }
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", command]);
        (cmd, "powershell")
    }

    /// Git for Windows' bash: CLAUDE_CODE_GIT_BASH_PATH, or `bin\bash.exe`
    /// one or two folders above a `git.exe` on PATH (`cmd`, `bin` or
    /// `mingw64\bin`). Never a `bash.exe` found on PATH by its own name,
    /// which may be WSL's.
    #[cfg(windows)]
    fn git_bash() -> Option<PathBuf> {
        if let Some(p) = std::env::var_os("CLAUDE_CODE_GIT_BASH_PATH").map(PathBuf::from) {
            if p.is_file() {
                return Some(p);
            }
        }
        let path = std::env::var_os("PATH")?;
        std::env::split_paths(&path)
            .filter(|dir| dir.join("git.exe").is_file())
            .find_map(|dir| dir.ancestors().skip(1).take(2).map(|up| up.join("bin").join("bash.exe")).find(|b| b.is_file()))
    }

    /// A version 4 UUID's shape, from the system's random bytes.
    fn session_id() -> String {
        match aicc_helper::random::hex(16) {
            Ok(h) if h.len() == 32 => format!("{}-{}-4{}-8{}-{}", &h[..8], &h[8..12], &h[13..16], &h[17..20], &h[20..]),
            _ => format!("{:08x}-0000-4000-8000-{:012x}", std::process::id(), now_ms() & 0xffff_ffff_ffff),
        }
    }

    fn now_ms() -> u64 {
        SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
    }

    fn elapsed_ms(from: Instant) -> u64 {
        from.elapsed().as_millis() as u64
    }

    /// The terminal on Unix: raw mode by `stty` (its settings kept and put
    /// back), and its size from the terminal driver.
    #[cfg(unix)]
    mod term {
        use std::process::{Command, Stdio};

        pub struct Saved(String);

        /// Raw mode with no echo and no extended input processing (a BSD or
        /// macOS terminal driver otherwise takes Ctrl+V as its literal-next
        /// key); None when standard input is no terminal.
        pub fn enter() -> Option<Saved> {
            let got = Command::new("stty").arg("-g").stdin(Stdio::inherit()).stderr(Stdio::null()).output().ok()?;
            if !got.status.success() {
                return None;
            }
            let raw = Command::new("stty").args(["raw", "-echo", "-iexten"]).stdin(Stdio::inherit()).stdout(Stdio::null()).stderr(Stdio::null()).status().ok()?;
            raw.success().then(|| Saved(String::from_utf8_lossy(&got.stdout).trim().to_string()))
        }

        pub fn leave(saved: Option<Saved>) {
            if let Some(Saved(settings)) = saved {
                let _ = Command::new("stty").arg(settings).stdin(Stdio::inherit()).stdout(Stdio::null()).stderr(Stdio::null()).status();
            }
        }

        /// Columns and rows of the terminal on standard output.
        #[allow(unsafe_code)]
        pub fn size() -> Option<(u16, u16)> {
            let mut ws = libc::winsize { ws_row: 0, ws_col: 0, ws_xpixel: 0, ws_ypixel: 0 };
            // SAFETY: TIOCGWINSZ writes one `winsize` through the pointer, to
            // `ws`, which lives across the call; on a descriptor that is not a
            // terminal the call fails and writes nothing.
            let r = unsafe { libc::ioctl(libc::STDOUT_FILENO, libc::TIOCGWINSZ, &mut ws as *mut libc::winsize) };
            (r == 0 && ws.ws_col > 0 && ws.ws_row > 0).then_some((ws.ws_col, ws.ws_row))
        }
    }

    /// The console on Windows: its input mode raw (no line input, no echo,
    /// Ctrl+C as a key) with keys as terminal sequences, the output mode
    /// reading terminal sequences, both put back at the end; and its size
    /// from its window.
    #[cfg(windows)]
    mod term {
        use windows_sys::Win32::Foundation::HANDLE;
        use windows_sys::Win32::System::Console::{
            GetConsoleMode, GetConsoleScreenBufferInfo, GetStdHandle, SetConsoleMode, CONSOLE_MODE, CONSOLE_SCREEN_BUFFER_INFO, COORD, ENABLE_ECHO_INPUT,
            ENABLE_LINE_INPUT, ENABLE_PROCESSED_INPUT, ENABLE_PROCESSED_OUTPUT, ENABLE_VIRTUAL_TERMINAL_INPUT, ENABLE_VIRTUAL_TERMINAL_PROCESSING, SMALL_RECT,
            STD_INPUT_HANDLE, STD_OUTPUT_HANDLE,
        };

        pub struct Saved {
            input: HANDLE,
            in_mode: CONSOLE_MODE,
            output: HANDLE,
            out_mode: Option<CONSOLE_MODE>,
        }

        /// None when standard input is no console.
        #[allow(unsafe_code)]
        pub fn enter() -> Option<Saved> {
            // SAFETY: GetStdHandle takes a standard handle's number and
            // returns a handle (or an invalid one, which the calls after it
            // refuse); GetConsoleMode writes one CONSOLE_MODE to the local its
            // pointer names, which lives across the call, and fails for a
            // handle that is not a console's; SetConsoleMode takes its
            // arguments by value.
            unsafe {
                let input = GetStdHandle(STD_INPUT_HANDLE);
                let output = GetStdHandle(STD_OUTPUT_HANDLE);
                let mut in_mode: CONSOLE_MODE = 0;
                if GetConsoleMode(input, &mut in_mode) == 0 {
                    return None;
                }
                let raw = (in_mode & !(ENABLE_LINE_INPUT | ENABLE_ECHO_INPUT | ENABLE_PROCESSED_INPUT)) | ENABLE_VIRTUAL_TERMINAL_INPUT;
                if SetConsoleMode(input, raw) == 0 {
                    return None;
                }
                let mut was: CONSOLE_MODE = 0;
                let out_mode = if GetConsoleMode(output, &mut was) != 0 {
                    let _ = SetConsoleMode(output, was | ENABLE_PROCESSED_OUTPUT | ENABLE_VIRTUAL_TERMINAL_PROCESSING);
                    Some(was)
                } else {
                    None
                };
                Some(Saved { input, in_mode, output, out_mode })
            }
        }

        #[allow(unsafe_code)]
        pub fn leave(saved: Option<Saved>) {
            let Some(s) = saved else { return };
            // SAFETY: SetConsoleMode takes the handles enter() read and the
            // modes it read from them, by value.
            unsafe {
                let _ = SetConsoleMode(s.input, s.in_mode);
                if let Some(m) = s.out_mode {
                    let _ = SetConsoleMode(s.output, m);
                }
            }
        }

        /// Columns and rows of the console's window.
        #[allow(unsafe_code)]
        pub fn size() -> Option<(u16, u16)> {
            let zero = COORD { X: 0, Y: 0 };
            let mut info = CONSOLE_SCREEN_BUFFER_INFO {
                dwSize: zero,
                dwCursorPosition: zero,
                wAttributes: 0,
                srWindow: SMALL_RECT { Left: 0, Top: 0, Right: 0, Bottom: 0 },
                dwMaximumWindowSize: zero,
            };
            // SAFETY: GetConsoleScreenBufferInfo writes one
            // CONSOLE_SCREEN_BUFFER_INFO to `info`, which lives across the
            // call, and fails (writing nothing) for a handle that is not a
            // console's screen buffer.
            let ok = unsafe { GetConsoleScreenBufferInfo(GetStdHandle(STD_OUTPUT_HANDLE), &mut info) };
            if ok == 0 {
                return None;
            }
            let cols = i32::from(info.srWindow.Right) - i32::from(info.srWindow.Left) + 1;
            let rows = i32::from(info.srWindow.Bottom) - i32::from(info.srWindow.Top) + 1;
            Some((u16::try_from(cols).ok().filter(|c| *c > 0)?, u16::try_from(rows).ok().filter(|r| *r > 0)?))
        }
    }
}
