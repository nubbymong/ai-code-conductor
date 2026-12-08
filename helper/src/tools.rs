//! `aicc-helper tools` (2.1.3-beta.32, plan v3.3 lane L4, planning #535;
//! docs/remote/helper-protocol.md section 4, "The tools mode"): which virtual
//! machine and container tools this machine holds, as counts, so the app can
//! stamp the machine on its Machines page. A remote machine's Check runs it,
//! and This computer runs it from the app's own bundled helper file (plan
//! D55); both read the answer by one rule (lane L5).
//!
//! It takes no argument (any is a usage error, 2) and prints one line of
//! JSON, version 1, then exits 0:
//!
//! ```text
//! {"v":1,"tools":[{"tool":"docker","installed":true,"running":true,"counted":true,"count":3,"running_count":1}]}
//! ```
//!
//! One entry for each tool of this system's set (plan D31) that was found,
//! in the set's order; a tool not found has none. The fields are fixed
//! (`LINE_FIELDS`, `ENTRY_FIELDS`; src/shared/machine-tools.ts holds the
//! same names): `counted` is false where the counts could not be read (a
//! probe out of time, a list the sign-in may not read, an answer it does
//! not understand, UTM, which is name only), and `count` and
//! `running_count` are then left out. Nothing from the machine is ever
//! copied into the line: each value is a tool id from the set, a boolean or
//! a number at most `MAX_COUNT` (plan D32). A program's output is read on
//! this machine and reduced to those; a name in it never leaves.
//!
//! The probes (plan D33), one thread each, all within `MODE_LIMIT`:
//!
//! - Docker (Linux, macOS) and Podman (Linux): the command-line tool, found
//!   at a fixed place first, then in a full entry of `PATH` (a relative
//!   entry, an empty one included, is skipped). Found, it is installed, and
//!   its `ps --all --format {{.State}}` lists one state word a line: each
//!   line a container, `running` one that runs. A list read: the engine runs.
//!   Refused with "permission denied" (the sign-in may not use the engine):
//!   it runs, the counts not read. Any other failure: it does not run.
//! - UTM (macOS): `UTM.app` in `/Applications` or in the home folder's
//!   `Applications`. It runs when `/usr/bin/pgrep -x UTM` finds it. Name
//!   only: asking UTM for its machines raises a macOS permission question,
//!   so its counts are never read.
//! - Hyper-V (Windows): `vmms.exe` in System32, which only the Hyper-V role
//!   installs. Found, Windows PowerShell, by its System32 path with no
//!   profile, reads the `vmms` service's state and counts the machines
//!   `Get-VM` lists and those running (`HYPERV_SCRIPT`, within
//!   `HYPERV_LIMIT`). It starts, stops or changes none. A sign-in `Get-VM`
//!   refuses (not in Hyper-V Administrators): running, not counted.
//! - WSL (Windows): the WSL package's `wsl.exe` in Program Files, else
//!   System32's where the optional feature is on (`lxss\LxssManager.dll`);
//!   never System32's alone, which only offers to install WSL. Its
//!   `--list --quiet` and `--list --running --quiet` give one name a line,
//!   counted here and never sent; Docker Desktop's own two distributions are
//!   left out. A line that is not a name is wsl.exe's own message, in the
//!   user's language, so a list with no name in it is none.
//! - Docker Desktop (Windows): `Docker Desktop.exe` in Program Files'
//!   `Docker\Docker`; its own `resources\bin\docker.exe` lists the states as
//!   Docker's does above.
//!
//! Windows' folders are read from `SystemRoot` and `ProgramFiles`, each only
//! when it is a full path from a drive, with no quote and no control
//! character. Every program is started only by a full path, from a fixed
//! place or a full `PATH` entry, with no shell between, its standard input
//! closed and a time bound (`run_bounded`): `PROBE_LIMIT` each (the Hyper-V
//! read `HYPERV_LIMIT`), the mode `MODE_LIMIT` in all. One that runs out of time is ended and reads as not counted. No
//! probe elevates, asks for access, or starts, stops or changes a machine
//! or a container. The mode writes no file and opens no connection.
#![deny(unsafe_code)]

use crate::json::Value;
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// The tools line's version.
pub const LINE_VERSION: u64 = 1;
/// The line's fields, and each entry's, in the order they are written (the
/// app reads these names and no others: src/shared/machine-tools.ts,
/// `HELPER_TOOLS_LINE_FIELDS` and `HELPER_TOOL_ENTRY_FIELDS`).
pub const LINE_FIELDS: [&str; 2] = ["v", "tools"];
pub const ENTRY_FIELDS: [&str; 6] = ["tool", "installed", "running", "counted", "count", "running_count"];
/// How long one probe's program may run (plan D33) ...
pub const PROBE_LIMIT: Duration = Duration::from_secs(2);
/// ... and the whole mode, every probe together.
pub const MODE_LIMIT: Duration = Duration::from_secs(8);
/// The largest count the line carries; a larger one is not read (the app's
/// `MACHINE_TOOL_COUNT_MAX`).
pub const MAX_COUNT: u64 = 100_000;
/// The longest line, its line end included (the app's `MACHINE_TOOLS_LINE_MAX`).
pub const MAX_LINE_BYTES: usize = 4096;
/// The most of a program's standard output kept: one byte more and its
/// counts are not read (`Ran::Ended`'s `cut`).
pub const MAX_OUTPUT_BYTES: usize = 1024 * 1024;
/// The most of a program's standard error kept; the rest is read and dropped.
pub const MAX_ERROR_BYTES: usize = 16 * 1024;
/// How often a running program is looked at.
const POLL: Duration = Duration::from_millis(10);
/// How long the output of a program that has ended may still take to arrive,
/// at least, when its time is up as it ends.
const DRAIN_AT_LEAST: Duration = Duration::from_millis(250);
/// The arguments that list each container's state, one word a line; Docker
/// and Podman take the same.
const LIST_STATES: [&str; 4] = ["ps", "--all", "--format", "{{.State}}"];
/// The longest state word taken.
const MAX_STATE_WORD: usize = 32;
/// How long the Hyper-V read may run (plan D33): Windows PowerShell's start
/// and its Hyper-V module's load are in it.
pub const HYPERV_LIMIT: Duration = Duration::from_secs(5);
/// The Hyper-V read, for Windows PowerShell: the `vmms` service's state, then
/// how many machines `Get-VM` lists and how many of them run, as one line:
/// `absent`, `stopped`, `running` (the list refused) or `running <all>
/// <running>`. It only reads: no verb that starts, stops or changes a
/// machine. It has no double quote, so it reaches PowerShell as one argument
/// unchanged.
const HYPERV_SCRIPT: &str = concat!(
    "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';$WarningPreference='SilentlyContinue';",
    "try{$s=Get-Service -Name vmms}catch{'absent';exit 0};",
    "if($s.Status -ne 'Running'){'stopped';exit 0};",
    "try{$v=@(Get-VM)}catch{'running';exit 0};",
    "$r=@($v|Where-Object{[string]$_.State -like 'Running*'}).Count;",
    "'running '+$v.Count+' '+$r"
);
/// Windows PowerShell's arguments for the read: no banner, no profile, no
/// prompt.
const HYPERV_ARGS: [&str; 5] = ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", HYPERV_SCRIPT];
/// wsl.exe's lists: every distribution, then those running; one name a line.
const WSL_LIST: [&str; 2] = ["--list", "--quiet"];
const WSL_RUNNING: [&str; 3] = ["--list", "--running", "--quiet"];
/// Docker Desktop's own distributions: its engine's, not the user's.
const WSL_OF_DOCKER_DESKTOP: [&str; 2] = ["docker-desktop", "docker-desktop-data"];
/// The longest distribution name taken.
const MAX_NAME: usize = 64;
/// A byte order mark, dropped from the start of wsl.exe's output.
const BOM: char = '\u{feff}';

/// A tool of plan D31's first set.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tool {
    HyperV,
    Wsl,
    DockerDesktop,
    Docker,
    Podman,
    Utm,
}

impl Tool {
    /// Every tool, in the order of the app's `MACHINE_TOOL_IDS`.
    pub const ALL: [Tool; 6] = [Tool::HyperV, Tool::Wsl, Tool::DockerDesktop, Tool::Docker, Tool::Podman, Tool::Utm];

    /// Its id in the line.
    pub fn id(self) -> &'static str {
        match self {
            Tool::HyperV => "hyper-v",
            Tool::Wsl => "wsl",
            Tool::DockerDesktop => "docker-desktop",
            Tool::Docker => "docker",
            Tool::Podman => "podman",
            Tool::Utm => "utm",
        }
    }
}

/// The system a machine runs, for its set of tools and its path rules.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum System {
    Windows,
    Linux,
    Macos,
    /// Any other: no tool is looked for.
    Other,
}

impl System {
    /// The system this helper was built for.
    pub fn this() -> System {
        if cfg!(windows) {
            System::Windows
        } else if cfg!(target_os = "linux") {
            System::Linux
        } else if cfg!(target_os = "macos") {
            System::Macos
        } else {
            System::Other
        }
    }

    /// The tools its probes look for, in the line's order (plan D31; the
    /// app's `MACHINE_TOOLS_BY_SYSTEM`).
    pub fn tools(self) -> &'static [Tool] {
        match self {
            System::Windows => &[Tool::HyperV, Tool::Wsl, Tool::DockerDesktop],
            System::Linux => &[Tool::Docker, Tool::Podman],
            System::Macos => &[Tool::Utm, Tool::Docker],
            System::Other => &[],
        }
    }
}

/// How many VMs, distributions or containers a tool has, and how many of
/// them run: never more than `MAX_COUNT`, and never more running than there
/// are.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Counts {
    pub all: u64,
    pub running: u64,
}

impl Counts {
    /// The counts, or None when they break those bounds.
    pub fn new(all: u64, running: u64) -> Option<Counts> {
        (all <= MAX_COUNT && running <= all).then_some(Counts { all, running })
    }
}

/// One tool that was found: whether it runs, and its counts where they
/// could be read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Entry {
    pub tool: Tool,
    pub running: bool,
    pub counts: Option<Counts>,
}

/// One probe's result, with how long it took (for the live tests' readings).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Probed {
    pub tool: Tool,
    pub entry: Option<Entry>,
    pub took: Duration,
}

/// What one program run gave.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Ran {
    /// It ended within its time: its exit code (None when a signal ended
    /// it), its standard output (at most `MAX_OUTPUT_BYTES`, `cut` when it
    /// printed more) and the start of its standard error.
    Ended { code: Option<i32>, out: Vec<u8>, err: Vec<u8>, cut: bool },
    /// It still ran at its time limit, and was ended.
    TimedOut,
    /// Nothing was started: the name is not a full path, or it could not start.
    NotStarted,
}

/// What the probes read of a machine: its files, its environment and the
/// programs they run. `ThisMachine` is this one; the tests give recorded
/// answers. Paths are text in the probed system's own form.
pub trait Machine: Sync {
    /// A file that can be started (on macOS and Linux, one with an execute bit).
    fn is_program(&self, path: &str) -> bool;
    /// A file.
    fn is_file(&self, path: &str) -> bool;
    /// A folder.
    fn is_folder(&self, path: &str) -> bool;
    /// An environment variable, None when it is not set or is not Unicode.
    fn var(&self, name: &str) -> Option<String>;
    /// `program`, a full path, run with `args` and ended at `limit`.
    fn run(&self, program: &str, args: &[&str], limit: Duration) -> Ran;
}

/// This machine, as the mode reads it.
pub struct ThisMachine;

impl Machine for ThisMachine {
    fn is_program(&self, path: &str) -> bool {
        match std::fs::metadata(path) {
            Ok(m) if m.is_file() => executable(&m),
            _ => false,
        }
    }

    fn is_file(&self, path: &str) -> bool {
        std::fs::metadata(path).is_ok_and(|m| m.is_file())
    }

    fn is_folder(&self, path: &str) -> bool {
        std::fs::metadata(path).is_ok_and(|m| m.is_dir())
    }

    fn var(&self, name: &str) -> Option<String> {
        std::env::var(name).ok()
    }

    fn run(&self, program: &str, args: &[&str], limit: Duration) -> Ran {
        run_bounded(Path::new(program), args, limit)
    }
}

#[cfg(unix)]
fn executable(m: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    m.permissions().mode() & 0o111 != 0
}

#[cfg(not(unix))]
fn executable(_: &std::fs::Metadata) -> bool {
    true
}

/// `CREATE_NO_WINDOW`: a console of its own with no window, so nothing shows
/// on the desktop of a machine whose helper has none.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// `program` started with `args` and nothing between: by its full path only
/// (a name that is not one starts nothing), with no shell, its standard
/// input closed and its output read on threads of its own; ended if it
/// still runs at `limit`. Its output past `MAX_OUTPUT_BYTES` is read and
/// dropped, and its standard error past `MAX_ERROR_BYTES`.
pub fn run_bounded(program: &Path, args: &[&str], limit: Duration) -> Ran {
    if !program.is_absolute() {
        return Ran::NotStarted;
    }
    let deadline = Instant::now() + limit;
    let mut command = Command::new(program);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(_) => return Ran::NotStarted,
    };
    let out = child.stdout.take().map(|o| keep(o, MAX_OUTPUT_BYTES));
    let err = child.stderr.take().map(|e| keep(e, MAX_ERROR_BYTES));
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(POLL),
            _ => {
                let _ = child.kill();
                let _ = child.try_wait();
                return Ran::TimedOut;
            }
        }
    };
    // Its output to its end. A process it left running may hold a pipe
    // open, so this waits no longer than its time (or `DRAIN_AT_LEAST`).
    let (Some(out), Some(err)) = (out, err) else { return Ran::NotStarted };
    let left = || deadline.saturating_duration_since(Instant::now()).max(DRAIN_AT_LEAST);
    let Ok((out, cut)) = out.recv_timeout(left()) else { return Ran::TimedOut };
    let Ok((err, _)) = err.recv_timeout(left()) else { return Ran::TimedOut };
    Ran::Ended { code: status.code(), out, err, cut }
}

/// A thread that reads `from` to its end, then sends what it kept: at most
/// `max` bytes, and whether there was more. The rest is read and dropped, so
/// the program never waits on a full pipe. With no thread nothing is sent,
/// and the run reads as timed out.
fn keep<R: Read + Send + 'static>(mut from: R, max: usize) -> mpsc::Receiver<(Vec<u8>, bool)> {
    let (tx, rx) = mpsc::channel();
    let reader = std::thread::Builder::new().spawn(move || {
        let mut kept = Vec::new();
        let mut cut = false;
        let mut buf = [0u8; 8192];
        loop {
            match from.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let room = max - kept.len();
                    if n > room {
                        cut = true;
                    }
                    kept.extend_from_slice(&buf[..n.min(room)]);
                }
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Err(_) => break,
            }
        }
        let _ = tx.send((kept, cut));
    });
    drop(reader);
    rx
}

/// A run of `program` within `bound` and what is left of the mode's time:
/// timed out at once, with nothing started, when none is left.
fn run_within(machine: &dyn Machine, program: &str, args: &[&str], bound: Duration, deadline: Instant) -> Ran {
    let limit = bound.min(deadline.saturating_duration_since(Instant::now()));
    if limit.is_zero() {
        return Ran::TimedOut;
    }
    machine.run(program, args, limit)
}

/// Each tool of `system`'s probed at once, on a thread of its own, within
/// `MODE_LIMIT` from now, in the set's order; with how long each took. A
/// probe whose thread cannot start runs on this one; one that panics has no
/// entry.
pub fn probe_timed(machine: &dyn Machine, system: System) -> Vec<Probed> {
    let deadline = Instant::now() + MODE_LIMIT;
    let tools = system.tools();
    std::thread::scope(|s| {
        let started: Vec<_> = tools
            .iter()
            .map(|&tool| (tool, std::thread::Builder::new().spawn_scoped(s, move || probe_one(machine, system, tool, deadline)).ok()))
            .collect();
        started
            .into_iter()
            .map(|(tool, handle)| match handle {
                Some(handle) => handle.join().unwrap_or(Probed { tool, entry: None, took: MODE_LIMIT }),
                None => probe_one(machine, system, tool, deadline),
            })
            .collect::<Vec<Probed>>()
    })
}

fn probe_one(machine: &dyn Machine, system: System, tool: Tool, deadline: Instant) -> Probed {
    let started = Instant::now();
    let entry = probe(machine, system, tool, deadline);
    Probed { tool, entry, took: started.elapsed() }
}

/// The entries of every tool of `system`'s that was found (the mode's read).
pub fn read(machine: &dyn Machine, system: System) -> Vec<Entry> {
    probe_timed(machine, system).into_iter().filter_map(|p| p.entry).collect()
}

/// One tool probed on `system`, its programs run before `deadline`: its
/// entry, or None when it was not found or is not of that system's set.
pub fn probe(machine: &dyn Machine, system: System, tool: Tool, deadline: Instant) -> Option<Entry> {
    if !system.tools().contains(&tool) {
        return None;
    }
    match tool {
        Tool::Docker => engine(machine, tool, &unix_program(machine, system, "docker")?, deadline),
        Tool::Podman => engine(machine, tool, &unix_program(machine, system, "podman")?, deadline),
        Tool::Utm => utm(machine, deadline),
        Tool::HyperV => hyper_v(machine, deadline),
        Tool::Wsl => wsl(machine, deadline),
        Tool::DockerDesktop => docker_desktop(machine, deadline),
    }
}

/// True for a full path on macOS and Linux.
fn unix_full(path: &str) -> bool {
    path.starts_with('/')
}

/// The home folder on macOS and Linux, when it is a full path.
fn unix_home(machine: &dyn Machine) -> Option<String> {
    machine.var("HOME").filter(|h| unix_full(h)).map(|h| h.trim_end_matches('/').to_string())
}

/// Where a command-line tool is looked for first on macOS and Linux, in order.
fn fixed_places(system: System, name: &str, home: Option<&str>) -> Vec<String> {
    match system {
        System::Linux => vec![format!("/usr/bin/{name}"), format!("/usr/local/bin/{name}"), format!("/snap/bin/{name}")],
        System::Macos => {
            let mut places = vec![format!("/usr/local/bin/{name}"), format!("/opt/homebrew/bin/{name}")];
            if name == "docker" {
                places.push("/Applications/Docker.app/Contents/Resources/bin/docker".to_string());
                if let Some(home) = home {
                    places.push(format!("{home}/.docker/bin/docker"));
                }
            }
            places
        }
        System::Windows | System::Other => Vec::new(),
    }
}

/// A command-line tool on macOS or Linux, by its full path: the first of its
/// fixed places that is a program, else the first full `PATH` entry that
/// holds it. None when it is not found.
fn unix_program(machine: &dyn Machine, system: System, name: &str) -> Option<String> {
    let home = unix_home(machine);
    let fixed = fixed_places(system, name, home.as_deref());
    let path = machine.var("PATH").unwrap_or_default();
    let on_path = path.split(':').filter(|d| unix_full(d)).map(|d| format!("{}/{name}", d.trim_end_matches('/')));
    fixed.into_iter().chain(on_path).find(|p| machine.is_program(p))
}

/// What an engine's list of its containers said.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Listing {
    /// The list, read.
    Listed(Counts),
    /// It answered, but its list was too long or not one state word a line.
    Unread,
    /// The sign-in may not use the engine.
    NotAllowed,
    /// It answered with a failure: the engine does not run.
    Down,
    /// No answer: out of time, or not started.
    NoAnswer,
}

/// The listing in what `ps --all --format {{.State}}` gave.
fn read_listing(ran: &Ran) -> Listing {
    match ran {
        Ran::Ended { code: Some(0), out, cut: false, .. } => state_counts(out).map_or(Listing::Unread, Listing::Listed),
        Ran::Ended { code: Some(0), .. } => Listing::Unread,
        Ran::Ended { err, .. } if says_not_allowed(err) => Listing::NotAllowed,
        Ran::Ended { .. } => Listing::Down,
        Ran::TimedOut | Ran::NotStarted => Listing::NoAnswer,
    }
}

/// The counts in a list of container states, one word a line: each line
/// that is not blank is one container, `running` one that runs. None when a
/// line is not one lower-case word, or there are more than `MAX_COUNT`.
fn state_counts(out: &[u8]) -> Option<Counts> {
    let text = std::str::from_utf8(out).ok()?;
    let (mut all, mut running) = (0u64, 0u64);
    for line in text.lines() {
        let word = line.trim();
        if word.is_empty() {
            continue;
        }
        if word.len() > MAX_STATE_WORD || !word.bytes().all(|b| b.is_ascii_lowercase()) {
            return None;
        }
        all += 1;
        if word == "running" {
            running += 1;
        }
        if all > MAX_COUNT {
            return None;
        }
    }
    Counts::new(all, running)
}

/// True when a failure says the sign-in may not reach the engine.
fn says_not_allowed(err: &[u8]) -> bool {
    let text = String::from_utf8_lossy(err).to_ascii_lowercase();
    text.contains("permission denied") || text.contains("access is denied")
}

/// An engine's entry from its listing.
fn engine_entry(tool: Tool, listing: Listing) -> Entry {
    match listing {
        Listing::Listed(counts) => Entry { tool, running: true, counts: Some(counts) },
        Listing::Unread | Listing::NotAllowed => Entry { tool, running: true, counts: None },
        Listing::Down | Listing::NoAnswer => Entry { tool, running: false, counts: None },
    }
}

/// Docker or Podman, its command-line tool found at `cli`.
fn engine(machine: &dyn Machine, tool: Tool, cli: &str, deadline: Instant) -> Option<Entry> {
    let ran = run_within(machine, cli, &LIST_STATES, PROBE_LIMIT, deadline);
    Some(engine_entry(tool, read_listing(&ran)))
}

/// UTM on macOS: found as an app, running when pgrep finds it; name only.
fn utm(machine: &dyn Machine, deadline: Instant) -> Option<Entry> {
    let in_home = unix_home(machine).is_some_and(|home| machine.is_folder(&format!("{home}/Applications/UTM.app")));
    if !machine.is_folder("/Applications/UTM.app") && !in_home {
        return None;
    }
    let ran = run_within(machine, "/usr/bin/pgrep", &["-x", "UTM"], PROBE_LIMIT, deadline);
    let running = matches!(ran, Ran::Ended { code: Some(0), .. });
    Some(Entry { tool: Tool::Utm, running, counts: None })
}

/// A Windows folder from the environment variable `name` (`SystemRoot`,
/// `ProgramFiles`): a full path from a drive, with no quote and no control
/// character, its trailing separators trimmed. None otherwise, and then
/// nothing under it is looked for.
fn windows_folder(machine: &dyn Machine, name: &str) -> Option<String> {
    let value = machine.var(name)?;
    if !crate::start::drive_absolute(&value) || value.contains('"') || value.chars().any(char::is_control) {
        return None;
    }
    Some(value.trim_end_matches(['\\', '/']).to_string())
}

/// Hyper-V on Windows: found by its service's program; its state and its
/// counts read by Windows PowerShell within `HYPERV_LIMIT`.
fn hyper_v(machine: &dyn Machine, deadline: Instant) -> Option<Entry> {
    let root = windows_folder(machine, "SystemRoot")?;
    if !machine.is_file(&format!("{root}\\System32\\vmms.exe")) {
        return None;
    }
    let shell = format!("{root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    if !machine.is_program(&shell) {
        return Some(Entry { tool: Tool::HyperV, running: false, counts: None });
    }
    hyper_v_entry(&run_within(machine, &shell, &HYPERV_ARGS, HYPERV_LIMIT, deadline))
}

/// Hyper-V's entry from what the read printed: its last line that is not
/// blank, one of the script's four answers. `absent`: no entry. Anything
/// else, or no answer in time: installed, not running, not counted.
fn hyper_v_entry(ran: &Ran) -> Option<Entry> {
    let not_read = Some(Entry { tool: Tool::HyperV, running: false, counts: None });
    let Ran::Ended { code: Some(0), out, cut: false, .. } = ran else { return not_read };
    let Ok(text) = std::str::from_utf8(out) else { return not_read };
    let last = text.lines().map(str::trim).rev().find(|l| !l.is_empty()).unwrap_or("");
    match last.split(' ').collect::<Vec<&str>>().as_slice() {
        ["absent"] => None,
        ["stopped"] => not_read,
        ["running"] => Some(Entry { tool: Tool::HyperV, running: true, counts: None }),
        ["running", all, up] => {
            let counts = number(all).zip(number(up)).and_then(|(all, up)| Counts::new(all, up));
            Some(Entry { tool: Tool::HyperV, running: true, counts })
        }
        _ => not_read,
    }
}

/// A count as the Hyper-V read prints it: digits only, at most `MAX_COUNT`.
fn number(text: &str) -> Option<u64> {
    if text.is_empty() || text.len() > 6 || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    text.parse::<u64>().ok().filter(|n| *n <= MAX_COUNT)
}

/// WSL's own program on Windows: the WSL package's, else System32's where
/// the optional feature is on. Never System32's alone: without WSL it only
/// offers to install it.
fn wsl_program(machine: &dyn Machine) -> Option<String> {
    if let Some(files) = windows_folder(machine, "ProgramFiles") {
        let package = format!("{files}\\WSL\\wsl.exe");
        if machine.is_program(&package) {
            return Some(package);
        }
    }
    let root = windows_folder(machine, "SystemRoot")?;
    let inbox = format!("{root}\\System32\\wsl.exe");
    (machine.is_file(&format!("{root}\\System32\\lxss\\LxssManager.dll")) && machine.is_program(&inbox)).then_some(inbox)
}

/// WSL on Windows: its distributions, and how many of them run. A running
/// name not in the full list is not counted, so running is never more.
fn wsl(machine: &dyn Machine, deadline: Instant) -> Option<Entry> {
    let program = wsl_program(machine)?;
    let not_read = Some(Entry { tool: Tool::Wsl, running: false, counts: None });
    let Some(all) = wsl_names(&run_within(machine, &program, &WSL_LIST, PROBE_LIMIT, deadline)) else { return not_read };
    let Some(up) = wsl_names(&run_within(machine, &program, &WSL_RUNNING, PROBE_LIMIT, deadline)) else { return not_read };
    let running = up.iter().filter(|name| all.contains(name)).count() as u64;
    Some(Entry { tool: Tool::Wsl, running: running > 0, counts: Counts::new(all.len() as u64, running) })
}

/// The distributions' names in what a `wsl.exe --list` gave, read here and
/// never sent: each line that is a name, Docker Desktop's own left out. A
/// line that is not a name is wsl.exe's message, in the user's language
/// (it ends with a failure where there is no distribution, or none
/// running), so a list with no name in it is none. None when the list could
/// not be read: no answer in time, too long, not text, or a refusal.
fn wsl_names(ran: &Ran) -> Option<Vec<String>> {
    let Ran::Ended { out, err, cut: false, .. } = ran else { return None };
    let text = wsl_text(out)?;
    if says_not_allowed(text.as_bytes()) || says_not_allowed(err) {
        return None;
    }
    let mut names: Vec<String> = text
        .lines()
        .map(|line| line.trim_matches(|c: char| c.is_whitespace() || c == '\0'))
        .filter(|line| is_wsl_name(line) && !WSL_OF_DOCKER_DESKTOP.contains(line))
        .map(str::to_string)
        .collect();
    names.sort();
    names.dedup();
    ((names.len() as u64) <= MAX_COUNT).then_some(names)
}

/// A WSL distribution's name: letters, digits, dot, underscore and hyphen.
fn is_wsl_name(line: &str) -> bool {
    !line.is_empty() && line.len() <= MAX_NAME && line.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// wsl.exe's output as text: UTF-16LE, as it writes by default (a NUL byte
/// shows it; UTF-8 has none), else UTF-8; a byte order mark dropped. None
/// when it is neither.
fn wsl_text(out: &[u8]) -> Option<String> {
    let text = if out.contains(&0) {
        if out.len() % 2 != 0 {
            return None;
        }
        let units: Vec<u16> = out.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
        String::from_utf16(&units).ok()?
    } else {
        String::from_utf8(out.to_vec()).ok()?
    };
    Some(text.trim_start_matches(BOM).to_string())
}

/// Docker Desktop on Windows: its program in Program Files, and its own
/// command-line tool listing the states as Docker's does. Installed without
/// that tool: not running, not counted.
fn docker_desktop(machine: &dyn Machine, deadline: Instant) -> Option<Entry> {
    let folder = format!("{}\\Docker\\Docker", windows_folder(machine, "ProgramFiles")?);
    if !machine.is_file(&format!("{folder}\\Docker Desktop.exe")) {
        return None;
    }
    let cli = format!("{folder}\\resources\\bin\\docker.exe");
    if !machine.is_program(&cli) {
        return Some(Entry { tool: Tool::DockerDesktop, running: false, counts: None });
    }
    engine(machine, Tool::DockerDesktop, &cli, deadline)
}

/// The tools line, version 1, without its line end: the fixed fields only,
/// in their order, the counts only where they were read.
pub fn line(entries: &[Entry]) -> String {
    let tools: Vec<Value> = entries
        .iter()
        .map(|e| {
            let mut members = vec![
                ("tool", Value::str(e.tool.id())),
                ("installed", Value::Bool(true)),
                ("running", Value::Bool(e.running)),
                ("counted", Value::Bool(e.counts.is_some())),
            ];
            if let Some(c) = e.counts {
                members.push(("count", Value::uint(c.all)));
                members.push(("running_count", Value::uint(c.running)));
            }
            Value::obj(members)
        })
        .collect();
    Value::obj(vec![("v", Value::uint(LINE_VERSION)), ("tools", Value::Arr(tools))]).to_json()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;
    use std::sync::Mutex;

    /// One run a probe asked for.
    #[derive(Clone, Debug)]
    struct Asked {
        program: String,
        args: Vec<String>,
        limit: Duration,
    }

    /// A machine with recorded answers: its programs and folders, its
    /// environment, and what each program gave for each argument list
    /// (a run with no answer recorded did not start). Every run asked for is
    /// kept, so a test can check each was by a full path, within its time.
    struct Recorded {
        system: System,
        programs: Vec<String>,
        folders: Vec<String>,
        vars: Vec<(String, String)>,
        answers: Vec<(String, Vec<String>, Ran)>,
        asked: Mutex<Vec<Asked>>,
    }

    impl Recorded {
        fn on(system: System) -> Recorded {
            Recorded { system, programs: Vec::new(), folders: Vec::new(), vars: Vec::new(), answers: Vec::new(), asked: Mutex::new(Vec::new()) }
        }

        fn with_program(mut self, path: &str) -> Recorded {
            self.programs.push(path.to_string());
            self
        }

        fn with_folder(mut self, path: &str) -> Recorded {
            self.folders.push(path.to_string());
            self
        }

        fn with_var(mut self, name: &str, value: &str) -> Recorded {
            self.vars.push((name.to_string(), value.to_string()));
            self
        }

        fn with_answer(mut self, program: &str, args: &[&str], ran: Ran) -> Recorded {
            self.answers.push((program.to_string(), args.iter().map(|a| a.to_string()).collect(), ran));
            self
        }

        fn asked(&self) -> Vec<Asked> {
            self.asked.lock().expect("the record").clone()
        }

        fn probe(&self, tool: Tool) -> Option<Entry> {
            probe(self, self.system, tool, Instant::now() + MODE_LIMIT)
        }
    }

    impl Machine for Recorded {
        fn is_program(&self, path: &str) -> bool {
            self.programs.iter().any(|p| p == path)
        }

        fn is_file(&self, path: &str) -> bool {
            self.is_program(path)
        }

        fn is_folder(&self, path: &str) -> bool {
            self.folders.iter().any(|p| p == path)
        }

        fn var(&self, name: &str) -> Option<String> {
            self.vars.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone())
        }

        fn run(&self, program: &str, args: &[&str], limit: Duration) -> Ran {
            self.asked.lock().expect("the record").push(Asked { program: program.to_string(), args: args.iter().map(|a| a.to_string()).collect(), limit });
            self.answers
                .iter()
                .find(|(p, a, _)| p == program && a.len() == args.len() && a.iter().zip(args).all(|(x, y)| x.as_str() == *y))
                .map(|(_, _, ran)| ran.clone())
                .unwrap_or(Ran::NotStarted)
        }
    }

    fn ended(code: i32, out: &str, err: &str) -> Ran {
        Ran::Ended { code: Some(code), out: out.as_bytes().to_vec(), err: err.as_bytes().to_vec(), cut: false }
    }

    fn entry(tool: Tool, running: bool, counts: Option<(u64, u64)>) -> Entry {
        Entry { tool, running, counts: counts.map(|(all, running)| Counts::new(all, running).expect("counts in bounds")) }
    }

    /// A full path by `system`'s own rule: `/...` on macOS and Linux, `C:\...` on Windows.
    fn full_path(system: System, path: &str) -> bool {
        match system {
            System::Windows => crate::start::drive_absolute(path),
            _ => path.starts_with('/'),
        }
    }

    /// Every run asked of `m` was by a full path by its system's rule, and
    /// within `max`.
    fn every_run_full_and_bounded(m: &Recorded, max: Duration) {
        for a in m.asked() {
            assert!(full_path(m.system, &a.program), "{} was started by a name that is not a full path", a.program);
            assert!(a.limit <= max, "{} ran with {:?}, over {max:?}", a.program, a.limit);
        }
    }

    // Recorded outputs: Docker's and Podman's own words for each case.
    const DOCKER_LIST: &str = "running\nexited\nrunning\ncreated\npaused\n";
    const DOCKER_DOWN: &str = "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n";
    const DOCKER_REFUSED: &str = "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock: Get \"http://%2Fvar%2Frun%2Fdocker.sock/v1.47/containers/json?all=1\": dial unix /var/run/docker.sock: connect: permission denied\n";
    const PODMAN_LIST: &str = "running\r\nexited\r\n";
    const PODMAN_DOWN: &str = "Cannot connect to Podman. Please verify your connection to the Linux system using `podman system connection list`, or try `podman machine init` and `podman machine start` to manage a new Linux VM\nError: unable to connect to Podman socket: failed to connect: dial tcp 127.0.0.1:52013: connect: connection refused\n";
    const PODMAN_REFUSED: &str = "Error: creating runtime static files: mkdir /run/user/1000/libpod: permission denied\n";

    // A Windows machine's places, as its SystemRoot and ProgramFiles give them.
    const ROOT: &str = "C:\\Windows";
    const FILES: &str = "C:\\Program Files";
    const VMMS: &str = "C:\\Windows\\System32\\vmms.exe";
    const POWERSHELL: &str = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
    const WSL_PACKAGE: &str = "C:\\Program Files\\WSL\\wsl.exe";
    const WSL_INBOX: &str = "C:\\Windows\\System32\\wsl.exe";
    const LXSS: &str = "C:\\Windows\\System32\\lxss\\LxssManager.dll";
    const DESKTOP: &str = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
    const DESKTOP_CLI: &str = "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe";

    // Recorded outputs: the Hyper-V read's, wsl.exe's and Docker Desktop's.
    const HYPERV_COUNTED: &str = "running 6 2\r\n";
    const WSL_ALL: &str = "Ubuntu-24.04\r\ndocker-desktop\r\nDebian\r\ndocker-desktop-data\r\n";
    const WSL_UP: &str = "Ubuntu-24.04\r\ndocker-desktop\r\n";
    const WSL_NONE: &str = "Windows Subsystem for Linux has no installed distributions.\r\nYou can resolve this by installing a distribution with the instructions below:\r\n\r\nUse 'wsl.exe --list --online' to list available distributions\r\nand 'wsl.exe --install <Distro>' to install.\r\n";
    const WSL_NONE_UP: &str = "There are no running distributions.\r\n";
    const WSL_REFUSED: &str = "Access is denied.\r\nError code: Wsl/Service/E_ACCESSDENIED\r\n";
    const DESKTOP_DOWN: &str = "error during connect: Get \"http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/containers/json?all=1\": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.\n";
    const DESKTOP_REFUSED: &str = "error during connect: Get \"http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/containers/json?all=1\": open //./pipe/dockerDesktopLinuxEngine: Access is denied.\n";

    /// A Windows machine with its two folders set.
    fn windows() -> Recorded {
        Recorded::on(System::Windows).with_var("SystemRoot", ROOT).with_var("ProgramFiles", FILES)
    }

    /// Text as wsl.exe writes it by default: UTF-16LE.
    fn utf16(text: &str) -> Vec<u8> {
        text.encode_utf16().flat_map(u16::to_le_bytes).collect()
    }

    fn ended_bytes(code: i32, out: Vec<u8>) -> Ran {
        Ran::Ended { code: Some(code), out, err: Vec::new(), cut: false }
    }

    /// Docker and Podman on Linux and Docker on macOS, each in the five
    /// cases of plan section 5: present and running, present and stopped,
    /// not allowed to list, absent, and no answer in its time.
    #[test]
    fn each_engine_reads_running_stopped_refused_absent_and_out_of_time() {
        let cases: [(System, Tool, &str, &str, &str, &str); 3] = [
            (System::Linux, Tool::Docker, "/usr/bin/docker", DOCKER_LIST, DOCKER_DOWN, DOCKER_REFUSED),
            (System::Linux, Tool::Podman, "/usr/bin/podman", PODMAN_LIST, PODMAN_DOWN, PODMAN_REFUSED),
            (System::Macos, Tool::Docker, "/usr/local/bin/docker", DOCKER_LIST, DOCKER_DOWN, DOCKER_REFUSED),
        ];
        for (system, tool, cli, list, down, refused) in cases {
            let at = |ran: Ran| Recorded::on(system).with_program(cli).with_answer(cli, &LIST_STATES, ran);
            let want_counts = if tool == Tool::Podman { (2, 1) } else { (5, 2) };

            let running = at(ended(0, list, ""));
            assert_eq!(running.probe(tool), Some(entry(tool, true, Some(want_counts))), "{system:?} {tool:?} running");
            every_run_full_and_bounded(&running, PROBE_LIMIT);
            assert_eq!(running.asked().len(), 1, "{system:?} {tool:?}: one run");

            assert_eq!(at(ended(1, "", down)).probe(tool), Some(entry(tool, false, None)), "{system:?} {tool:?} stopped");
            assert_eq!(at(ended(125, "", refused)).probe(tool), Some(entry(tool, true, None)), "{system:?} {tool:?} not allowed");
            assert_eq!(at(Ran::TimedOut).probe(tool), Some(entry(tool, false, None)), "{system:?} {tool:?} out of time");
            assert_eq!(at(Ran::NotStarted).probe(tool), Some(entry(tool, false, None)), "{system:?} {tool:?} not started");

            let absent = Recorded::on(system).with_answer(cli, &LIST_STATES, ended(0, list, ""));
            assert_eq!(absent.probe(tool), None, "{system:?} {tool:?} absent");
            assert!(absent.asked().is_empty(), "{system:?} {tool:?}: nothing runs for a tool that is not there");
        }
    }

    #[test]
    fn an_engine_with_no_containers_counts_none_and_runs() {
        let m = Recorded::on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &LIST_STATES, ended(0, "", ""));
        assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((0, 0)))));
    }

    /// An answer that is not one state word a line, or is cut, runs but is
    /// not counted, and nothing of it reaches the line.
    #[test]
    fn a_list_that_is_not_state_words_or_is_cut_is_not_counted_and_never_copied() {
        for out in ["running\nWARNING: my-private-container is old\n", "running my-private-container\n", "Running\n", "run-ning\n"] {
            let m = Recorded::on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &LIST_STATES, ended(0, out, ""));
            let got = m.probe(Tool::Docker);
            assert_eq!(got, Some(entry(Tool::Docker, true, None)), "{out:?}");
            assert!(!line(&[got.expect("an entry")]).contains("private"), "{out:?}");
        }
        let cut = Ran::Ended { code: Some(0), out: DOCKER_LIST.as_bytes().to_vec(), err: Vec::new(), cut: true };
        let m = Recorded::on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &LIST_STATES, cut);
        assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, true, None)));
    }

    #[test]
    fn counts_are_bounded() {
        assert_eq!(Counts::new(MAX_COUNT, MAX_COUNT), Some(Counts { all: MAX_COUNT, running: MAX_COUNT }));
        assert_eq!(Counts::new(MAX_COUNT + 1, 0), None);
        assert_eq!(Counts::new(2, 3), None);
        let at_most = "exited\n".repeat(MAX_COUNT as usize);
        assert_eq!(state_counts(at_most.as_bytes()), Counts::new(MAX_COUNT, 0));
        let over = "exited\n".repeat(MAX_COUNT as usize + 1);
        assert_eq!(state_counts(over.as_bytes()), None);
        assert_eq!(state_counts(&[0xff, 0xfe]), None);
    }

    /// The fixed places first, then full PATH entries in order; a relative
    /// entry, an empty one and one that is a dot are skipped, even where the
    /// tool sits under them.
    #[test]
    fn a_tool_is_found_at_a_fixed_place_or_in_a_full_path_entry_only() {
        let path = "relative/bin::./bin:.:/opt/tools/bin/:/second/bin";
        let mut m = Recorded::on(System::Linux).with_var("PATH", path);
        for p in ["relative/bin/podman", "./bin/podman", "/second/bin/podman", "/opt/tools/bin/podman", "podman"] {
            m = m.with_program(p);
        }
        assert_eq!(unix_program(&m, System::Linux, "podman").as_deref(), Some("/opt/tools/bin/podman"));
        let fixed = m.with_program("/usr/local/bin/podman");
        assert_eq!(unix_program(&fixed, System::Linux, "podman").as_deref(), Some("/usr/local/bin/podman"));

        let only_relative = Recorded::on(System::Linux).with_var("PATH", "bin:.:").with_program("bin/docker").with_program("./docker").with_program("docker");
        assert_eq!(unix_program(&only_relative, System::Linux, "docker"), None);
        assert_eq!(only_relative.probe(Tool::Docker), None);
        assert!(only_relative.asked().is_empty());
    }

    #[test]
    fn docker_on_macos_is_found_where_docker_desktop_and_homebrew_put_it() {
        for (cli, home) in [
            ("/opt/homebrew/bin/docker", None),
            ("/Applications/Docker.app/Contents/Resources/bin/docker", None),
            ("/Users/someone/.docker/bin/docker", Some("/Users/someone/")),
        ] {
            let mut m = Recorded::on(System::Macos).with_program(cli).with_answer(cli, &LIST_STATES, ended(0, DOCKER_LIST, ""));
            if let Some(home) = home {
                m = m.with_var("HOME", home);
            }
            assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))), "{cli}");
        }
        // A home that is not a full path is no place to look.
        let relative_home = Recorded::on(System::Macos).with_var("HOME", "someone").with_program("someone/.docker/bin/docker");
        assert_eq!(relative_home.probe(Tool::Docker), None);
    }

    /// UTM: name only, never counted; running when pgrep finds it.
    #[test]
    fn utm_is_found_as_an_app_runs_when_pgrep_finds_it_and_is_never_counted() {
        const PGREP: &str = "/usr/bin/pgrep";
        let app = |ran: Ran| Recorded::on(System::Macos).with_folder("/Applications/UTM.app").with_answer(PGREP, &["-x", "UTM"], ran);

        let running = app(ended(0, "4242\n", ""));
        assert_eq!(running.probe(Tool::Utm), Some(entry(Tool::Utm, true, None)));
        let asked = running.asked();
        assert_eq!(asked.len(), 1);
        assert_eq!((asked[0].program.as_str(), asked[0].args.clone()), (PGREP, vec!["-x".to_string(), "UTM".to_string()]));
        every_run_full_and_bounded(&running, PROBE_LIMIT);

        assert_eq!(app(ended(1, "", "")).probe(Tool::Utm), Some(entry(Tool::Utm, false, None)), "stopped");
        assert_eq!(app(Ran::TimedOut).probe(Tool::Utm), Some(entry(Tool::Utm, false, None)), "out of time");
        assert_eq!(app(ended(2, "", "pgrep: Cannot get process list\n")).probe(Tool::Utm), Some(entry(Tool::Utm, false, None)), "not allowed to list");

        let in_home = Recorded::on(System::Macos).with_var("HOME", "/Users/someone").with_folder("/Users/someone/Applications/UTM.app").with_answer(PGREP, &["-x", "UTM"], ended(1, "", ""));
        assert_eq!(in_home.probe(Tool::Utm), Some(entry(Tool::Utm, false, None)));

        let absent = Recorded::on(System::Macos).with_answer(PGREP, &["-x", "UTM"], ended(0, "4242\n", ""));
        assert_eq!(absent.probe(Tool::Utm), None);
        assert!(absent.asked().is_empty());
    }

    /// A tool is probed only on a system whose set has it (plan D31).
    #[test]
    fn each_system_probes_its_own_set_only() {
        assert_eq!(System::Windows.tools(), &[Tool::HyperV, Tool::Wsl, Tool::DockerDesktop]);
        assert_eq!(System::Linux.tools(), &[Tool::Docker, Tool::Podman]);
        assert_eq!(System::Macos.tools(), &[Tool::Utm, Tool::Docker]);
        assert_eq!(System::Other.tools(), &[] as &[Tool]);
        let podman_on_macos = Recorded::on(System::Macos).with_program("/usr/local/bin/podman").with_answer("/usr/local/bin/podman", &LIST_STATES, ended(0, PODMAN_LIST, ""));
        assert_eq!(podman_on_macos.probe(Tool::Podman), None);
        let utm_on_linux = Recorded::on(System::Linux).with_folder("/Applications/UTM.app");
        assert_eq!(utm_on_linux.probe(Tool::Utm), None);
        assert!(podman_on_macos.asked().is_empty() && utm_on_linux.asked().is_empty());
        // Windows' tools on Linux, and Docker's own engine on Windows: not looked for.
        let hyper_v_on_linux = Recorded::on(System::Linux)
            .with_var("SystemRoot", ROOT)
            .with_program(VMMS)
            .with_program(POWERSHELL)
            .with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, HYPERV_COUNTED, ""));
        assert_eq!(hyper_v_on_linux.probe(Tool::HyperV), None);
        let docker_on_windows = windows().with_var("PATH", "C:\\Program Files\\Docker").with_program("C:\\Program Files\\Docker/docker");
        assert_eq!(docker_on_windows.probe(Tool::Docker), None);
        assert!(hyper_v_on_linux.asked().is_empty() && docker_on_windows.asked().is_empty());
        let ids: Vec<&str> = Tool::ALL.iter().map(|t| t.id()).collect();
        assert_eq!(ids, ["hyper-v", "wsl", "docker-desktop", "docker", "podman", "utm"]);
    }

    /// A probe started once the mode's time is spent runs nothing; one
    /// started near its end runs for what is left, never past it.
    #[test]
    fn no_run_goes_past_the_modes_time() {
        let m = Recorded::on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &LIST_STATES, ended(0, DOCKER_LIST, ""));
        assert_eq!(probe(&m, System::Linux, Tool::Docker, Instant::now()), Some(entry(Tool::Docker, false, None)));
        assert!(m.asked().is_empty(), "nothing starts once the time is spent");
        let near = Instant::now() + Duration::from_millis(500);
        assert_eq!(probe(&m, System::Linux, Tool::Docker, near), Some(entry(Tool::Docker, true, Some((5, 2)))));
        let asked = m.asked();
        assert_eq!(asked.len(), 1);
        assert!(asked[0].limit <= Duration::from_millis(500), "{:?}", asked[0].limit);
    }

    /// The whole read: the set's order, absent tools left out, every run by
    /// a full path within its time.
    #[test]
    fn a_read_keeps_the_sets_order_and_leaves_absent_tools_out() {
        let linux = Recorded::on(System::Linux)
            .with_program("/usr/bin/docker")
            .with_program("/usr/bin/podman")
            .with_answer("/usr/bin/docker", &LIST_STATES, ended(0, DOCKER_LIST, ""))
            .with_answer("/usr/bin/podman", &LIST_STATES, ended(0, PODMAN_LIST, ""));
        assert_eq!(read(&linux, System::Linux), vec![entry(Tool::Docker, true, Some((5, 2))), entry(Tool::Podman, true, Some((2, 1)))]);
        every_run_full_and_bounded(&linux, PROBE_LIMIT);

        let macos = Recorded::on(System::Macos).with_folder("/Applications/UTM.app").with_answer("/usr/bin/pgrep", &["-x", "UTM"], ended(0, "7\n", ""));
        assert_eq!(read(&macos, System::Macos), vec![entry(Tool::Utm, true, None)]);
        assert_eq!(read(&Recorded::on(System::Linux), System::Linux), Vec::<Entry>::new());
        let timed = probe_timed(&linux, System::Linux);
        assert_eq!(timed.iter().map(|p| p.tool).collect::<Vec<_>>(), [Tool::Docker, Tool::Podman]);
        assert!(timed.iter().all(|p| p.took <= MODE_LIMIT));

        let win = windows()
            .with_program(VMMS)
            .with_program(POWERSHELL)
            .with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, HYPERV_COUNTED, ""))
            .with_program(WSL_PACKAGE)
            .with_answer(WSL_PACKAGE, &WSL_LIST, ended_bytes(0, utf16(WSL_ALL)))
            .with_answer(WSL_PACKAGE, &WSL_RUNNING, ended_bytes(0, utf16(WSL_UP)))
            .with_program(DESKTOP)
            .with_program(DESKTOP_CLI)
            .with_answer(DESKTOP_CLI, &LIST_STATES, ended(1, "", DESKTOP_DOWN));
        let read_on_windows = read(&win, System::Windows);
        assert_eq!(read_on_windows, vec![entry(Tool::HyperV, true, Some((6, 2))), entry(Tool::Wsl, true, Some((2, 1))), entry(Tool::DockerDesktop, false, None)]);
        every_run_full_and_bounded(&win, HYPERV_LIMIT);
        for a in win.asked() {
            assert!(a.program == POWERSHELL || a.limit <= PROBE_LIMIT, "{} ran with {:?}", a.program, a.limit);
        }
        let l = line(&read_on_windows);
        assert!(only_fixed_fields(&l), "{l}");
        assert!(!l.contains("Ubuntu") && !l.contains("Debian"), "{l}");
        assert_eq!(read(&windows(), System::Windows), Vec::<Entry>::new());
    }

    /// Hyper-V in the five cases of plan section 5, from the read's recorded
    /// answers; the read run by Windows PowerShell's full path, with no
    /// profile, within its own time.
    #[test]
    fn hyper_v_reads_running_stopped_refused_absent_and_out_of_time() {
        let at = |ran: Ran| windows().with_program(VMMS).with_program(POWERSHELL).with_answer(POWERSHELL, &HYPERV_ARGS, ran);
        let off = Some(entry(Tool::HyperV, false, None));

        let counted = at(ended(0, HYPERV_COUNTED, ""));
        assert_eq!(counted.probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((6, 2)))));
        let asked = counted.asked();
        assert_eq!(asked.len(), 1);
        assert_eq!(asked[0].program, POWERSHELL);
        assert_eq!(asked[0].args[..4], ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]);
        assert_eq!(asked[0].limit, HYPERV_LIMIT);
        every_run_full_and_bounded(&counted, HYPERV_LIMIT);

        assert_eq!(at(ended(0, "running 0 0\r\n", "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((0, 0)))), "no machines");
        assert_eq!(at(ended(0, "WARNING: a module note\r\nrunning 6 2\r\n\r\n", "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((6, 2)))), "the last line read");
        assert_eq!(at(ended(0, "running\r\n", "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, None)), "not allowed to list");
        assert_eq!(at(ended(0, "stopped\r\n", "")).probe(Tool::HyperV), off, "stopped");
        assert_eq!(at(ended(0, "absent\r\n", "")).probe(Tool::HyperV), None, "no service");
        assert_eq!(at(Ran::TimedOut).probe(Tool::HyperV), off, "out of time");
        assert_eq!(at(Ran::NotStarted).probe(Tool::HyperV), off, "not started");
        assert_eq!(at(ended(1, "running 6 2\r\n", "")).probe(Tool::HyperV), off, "a failure");

        let absent = windows().with_program(POWERSHELL).with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, HYPERV_COUNTED, ""));
        assert_eq!(absent.probe(Tool::HyperV), None, "absent");
        assert!(absent.asked().is_empty(), "nothing runs where Hyper-V is not");
        let no_shell = windows().with_program(VMMS);
        assert_eq!(no_shell.probe(Tool::HyperV), off, "installed, no Windows PowerShell");
        assert!(no_shell.asked().is_empty());
    }

    /// A Hyper-V answer out of its form or its bounds is not counted, and no
    /// word of it reaches the line.
    #[test]
    fn a_hyper_v_answer_out_of_form_or_bounds_is_not_counted_and_never_copied() {
        let at = |out: &str| windows().with_program(VMMS).with_program(POWERSHELL).with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, out, ""));
        for out in ["running 200000 1", "running 2 3", "running -1 0", "running +6 2", "running 6", "running 6 2 my-vm", "running  6 2", "my-vm Running", "Running 6 2", ""] {
            let got = at(out).probe(Tool::HyperV).expect("installed");
            assert_eq!(got.counts, None, "{out:?}");
            assert!(!line(&[got]).contains("my-vm"), "{out:?}");
        }
        assert_eq!(number("100000"), Some(MAX_COUNT));
        assert_eq!(number("100001"), None);
        assert_eq!(number("0"), Some(0));
    }

    /// The read only reads: no verb that changes a machine, and no double
    /// quote, so Windows' command line gives it to PowerShell whole.
    #[test]
    fn the_hyper_v_read_changes_nothing_and_reaches_powershell_whole() {
        let script = HYPERV_SCRIPT.to_ascii_lowercase();
        for verb in ["start-", "stop-", "set-", "remove-", "save-", "suspend-", "resume-", "restart-", "checkpoint-", "new-", "import-", "invoke-", "enable-", "disable-", "add-", "move-", "export-", "rename-", "connect-", "repair-", "update-"] {
            assert!(!script.contains(verb), "{verb}");
        }
        assert!(!HYPERV_SCRIPT.contains('"'));
        assert!(HYPERV_SCRIPT.contains("Get-Service -Name vmms") && HYPERV_SCRIPT.contains("@(Get-VM)"));
        assert_eq!(HYPERV_ARGS[4], HYPERV_SCRIPT);
        // The check can fail.
        assert!("stop-vm".contains("stop-") && "x\"y".contains('"'));
    }

    /// WSL in the five cases of plan section 5, from wsl.exe's recorded
    /// output: its distributions counted, Docker Desktop's left out, its
    /// message read as none, and no name in the line.
    #[test]
    fn wsl_reads_running_stopped_refused_absent_and_out_of_time() {
        let at = |all: Ran, up: Ran| windows().with_program(WSL_PACKAGE).with_answer(WSL_PACKAGE, &WSL_LIST, all).with_answer(WSL_PACKAGE, &WSL_RUNNING, up);
        let listed = |text: &str| ended_bytes(0, utf16(text));
        let off = Some(entry(Tool::Wsl, false, None));

        let running = at(listed(WSL_ALL), listed(WSL_UP));
        let got = running.probe(Tool::Wsl);
        assert_eq!(got, Some(entry(Tool::Wsl, true, Some((2, 1)))));
        assert_eq!(running.asked().iter().map(|a| a.args.join(" ")).collect::<Vec<_>>(), ["--list --quiet", "--list --running --quiet"]);
        every_run_full_and_bounded(&running, PROBE_LIMIT);
        let l = line(&[got.expect("an entry")]);
        assert!(!l.contains("Ubuntu") && !l.contains("Debian") && !l.contains("docker-desktop"), "{l}");

        assert_eq!(at(listed(WSL_ALL), ended_bytes(-1, utf16(WSL_NONE_UP))).probe(Tool::Wsl), Some(entry(Tool::Wsl, false, Some((2, 0)))), "stopped");
        assert_eq!(at(listed(WSL_ALL), listed(WSL_NONE_UP)).probe(Tool::Wsl), Some(entry(Tool::Wsl, false, Some((2, 0)))), "stopped, its message ending in success");
        assert_eq!(at(ended_bytes(-1, utf16(WSL_NONE)), ended_bytes(-1, utf16(WSL_NONE_UP))).probe(Tool::Wsl), Some(entry(Tool::Wsl, false, Some((0, 0)))), "no distribution");
        assert_eq!(at(ended_bytes(-1, utf16(WSL_REFUSED)), listed(WSL_UP)).probe(Tool::Wsl), off, "not allowed to list");
        assert_eq!(at(Ran::TimedOut, listed(WSL_UP)).probe(Tool::Wsl), off, "out of time");
        assert_eq!(at(listed(WSL_ALL), Ran::TimedOut).probe(Tool::Wsl), off, "out of time, the running list");

        // UTF-8 (WSL_UTF8 set) and a byte order mark read the same.
        assert_eq!(at(ended(0, WSL_ALL, ""), ended(0, WSL_UP, "")).probe(Tool::Wsl), Some(entry(Tool::Wsl, true, Some((2, 1)))));
        let marked = [vec![0xff, 0xfe], utf16(WSL_ALL)].concat();
        assert_eq!(at(ended_bytes(0, marked), listed(WSL_UP)).probe(Tool::Wsl), Some(entry(Tool::Wsl, true, Some((2, 1)))));
        // A running name not in the list, or twice, is not counted.
        assert_eq!(at(listed("Debian\r\n"), listed("Debian\r\nDebian\r\nUbuntu\r\n")).probe(Tool::Wsl), Some(entry(Tool::Wsl, true, Some((1, 1)))));
        // Output that is not text, or is cut: not counted.
        assert_eq!(at(ended_bytes(0, vec![b'U', 0, 0x00, 0xd8]), listed(WSL_UP)).probe(Tool::Wsl), off, "a lone surrogate");
        assert_eq!(at(ended_bytes(0, vec![b'U', 0, b'b']), listed(WSL_UP)).probe(Tool::Wsl), off, "an odd length");
        let cut = Ran::Ended { code: Some(0), out: utf16(WSL_ALL), err: Vec::new(), cut: true };
        assert_eq!(at(cut, listed(WSL_UP)).probe(Tool::Wsl), off, "cut");

        let absent = windows().with_answer(WSL_PACKAGE, &WSL_LIST, listed(WSL_ALL));
        assert_eq!(absent.probe(Tool::Wsl), None, "absent");
        assert!(absent.asked().is_empty());
    }

    /// The WSL package's program first, then the optional feature's; never
    /// System32's alone, which only offers to install WSL.
    #[test]
    fn wsl_is_its_packages_program_or_the_features_never_the_stub_alone() {
        let both = windows().with_program(WSL_PACKAGE).with_program(WSL_INBOX).with_program(LXSS);
        assert_eq!(wsl_program(&both).as_deref(), Some(WSL_PACKAGE));
        let feature = windows().with_program(WSL_INBOX).with_program(LXSS);
        assert_eq!(wsl_program(&feature).as_deref(), Some(WSL_INBOX));
        let stub = windows().with_program(WSL_INBOX).with_answer(WSL_INBOX, &WSL_LIST, ended(0, WSL_ALL, ""));
        assert_eq!(stub.probe(Tool::Wsl), None);
        assert!(stub.asked().is_empty(), "the stub never runs");
    }

    #[test]
    fn wsl_names_are_names_only() {
        for name in ["Ubuntu", "Ubuntu-24.04", "my_distro.2"] {
            assert!(is_wsl_name(name), "{name}");
        }
        let long = "a".repeat(MAX_NAME + 1);
        for line in ["", "Ubuntu (Default)", "Windows Subsystem for Linux has no installed distributions.", "below:", "<Distro>", long.as_str()] {
            assert!(!is_wsl_name(line), "{line}");
        }
    }

    /// Docker Desktop in the five cases of plan section 5: its own tool's
    /// list, as Docker's.
    #[test]
    fn docker_desktop_reads_running_stopped_refused_absent_and_out_of_time() {
        let at = |ran: Ran| windows().with_program(DESKTOP).with_program(DESKTOP_CLI).with_answer(DESKTOP_CLI, &LIST_STATES, ran);
        let off = Some(entry(Tool::DockerDesktop, false, None));

        let running = at(ended(0, DOCKER_LIST, ""));
        assert_eq!(running.probe(Tool::DockerDesktop), Some(entry(Tool::DockerDesktop, true, Some((5, 2)))));
        assert_eq!(running.asked().len(), 1);
        every_run_full_and_bounded(&running, PROBE_LIMIT);
        assert_eq!(at(ended(1, "", DESKTOP_DOWN)).probe(Tool::DockerDesktop), off, "stopped");
        assert_eq!(at(ended(1, "", DESKTOP_REFUSED)).probe(Tool::DockerDesktop), Some(entry(Tool::DockerDesktop, true, None)), "not allowed to list");
        assert_eq!(at(Ran::TimedOut).probe(Tool::DockerDesktop), off, "out of time");

        let no_cli = windows().with_program(DESKTOP);
        assert_eq!(no_cli.probe(Tool::DockerDesktop), off, "installed, its tool missing");
        assert!(no_cli.asked().is_empty());
        // Docker's tool alone, as Docker's own engine leaves it, is not Docker Desktop.
        let absent = windows().with_program(DESKTOP_CLI).with_answer(DESKTOP_CLI, &LIST_STATES, ended(0, DOCKER_LIST, ""));
        assert_eq!(absent.probe(Tool::DockerDesktop), None, "absent");
        assert!(absent.asked().is_empty());
    }

    /// Windows' folders: a full path from a drive only, with no quote and no
    /// control character; with none, nothing under it is looked for.
    #[test]
    fn windows_folders_are_full_paths_from_a_drive_only() {
        let with = |value: &str| Recorded::on(System::Windows).with_var("SystemRoot", value);
        assert_eq!(windows_folder(&with("C:\\Windows\\"), "SystemRoot").as_deref(), Some("C:\\Windows"));
        assert_eq!(windows_folder(&with("D:/Windows"), "SystemRoot").as_deref(), Some("D:/Windows"));
        for bad in ["Windows", "\\Windows", "\\\\server\\share\\Windows", "C:Windows", "C:\\Win\"dows", "C:\\Win\ndows", ""] {
            assert_eq!(windows_folder(&with(bad), "SystemRoot"), None, "{bad:?}");
        }
        assert_eq!(windows_folder(&Recorded::on(System::Windows), "SystemRoot"), None);

        let relative = Recorded::on(System::Windows)
            .with_var("SystemRoot", "Windows")
            .with_var("ProgramFiles", "Program Files")
            .with_program("Windows\\System32\\vmms.exe")
            .with_program("Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe")
            .with_program("Program Files\\WSL\\wsl.exe")
            .with_program("Program Files\\Docker\\Docker\\Docker Desktop.exe");
        assert_eq!(read(&relative, System::Windows), Vec::<Entry>::new());
        assert!(relative.asked().is_empty());
    }

    /// The fields of a parsed line, and of each of its entries.
    fn fields(line: &str) -> (Vec<String>, Vec<Vec<String>>) {
        let v = json::parse(line.as_bytes()).expect("the line is JSON");
        let top: Vec<String> = v.keys().expect("an object").into_iter().map(str::to_string).collect();
        let entries: Vec<Vec<String>> = v
            .get("tools")
            .and_then(Value::as_array)
            .expect("a tools array")
            .iter()
            .map(|e| e.keys().expect("an object").into_iter().map(str::to_string).collect::<Vec<String>>())
            .collect();
        (top, entries)
    }

    /// True when every entry's fields are the fixed ones, in their order:
    /// all six, or the first four where the counts were not read.
    fn only_fixed_fields(line: &str) -> bool {
        let (top, entries) = fields(line);
        top == LINE_FIELDS && entries.iter().all(|e| e.as_slice() == ENTRY_FIELDS || e.as_slice() == &ENTRY_FIELDS[..4])
    }

    #[test]
    fn the_line_has_the_fixed_fields_in_their_order_and_counts_only_where_read() {
        let l = line(&[entry(Tool::Docker, true, Some((5, 2))), entry(Tool::Podman, false, None)]);
        assert_eq!(
            l,
            r#"{"v":1,"tools":[{"tool":"docker","installed":true,"running":true,"counted":true,"count":5,"running_count":2},{"tool":"podman","installed":true,"running":false,"counted":false}]}"#
        );
        assert!(only_fixed_fields(&l));
        assert_eq!(line(&[]), r#"{"v":1,"tools":[]}"#);
        // The check can fail: a field more, or one out of its order.
        assert!(!only_fixed_fields(r#"{"v":1,"tools":[{"tool":"docker","installed":true,"running":true,"counted":false,"name":"x"}]}"#));
        assert!(!only_fixed_fields(r#"{"v":1,"tools":[{"installed":true,"tool":"docker","running":true,"counted":false}]}"#));
        assert!(!only_fixed_fields(r#"{"v":1,"tools":[],"names":[]}"#));
    }

    #[test]
    fn the_longest_line_fits_the_apps_bound() {
        let all: Vec<Entry> = Tool::ALL.iter().map(|&t| entry(t, true, Some((MAX_COUNT, MAX_COUNT)))).collect();
        let l = line(&all);
        assert!(l.len() + 1 <= MAX_LINE_BYTES, "{} bytes", l.len() + 1);
        assert!(only_fixed_fields(&l));
    }

    /// The one place a program starts is `run_bounded`, after its full-path
    /// check: the module's own code (its tests aside) has one process start.
    #[test]
    fn programs_start_in_one_place_after_the_full_path_check() {
        let text = include_str!("tools.rs");
        let code = &text[..text.find("#[cfg(test)]\nmod tests").or_else(|| text.find("#[cfg(test)]\r\nmod tests")).expect("the tests' start")];
        let start = concat!("Command", "::new(");
        assert_eq!(code.matches(start).count(), 1, "one process start");
        let check = code.find("if !program.is_absolute() {").expect("the full-path check");
        assert!(check < code.find(start).expect("the start"));
        assert!(!code.contains(concat!("Command", "::new(\"")), "no program by a bare name");
    }

    #[test]
    fn a_name_that_is_not_a_full_path_starts_nothing() {
        for name in ["docker", "bin/docker", "./docker", "", "C:docker.exe"] {
            assert_eq!(run_bounded(Path::new(name), &["ps"], Duration::from_secs(1)), Ran::NotStarted, "{name:?}");
        }
        // The tests' own rule can fail.
        assert!(!full_path(System::Linux, "docker") && !full_path(System::Linux, "bin/docker"));
        assert!(!full_path(System::Windows, "wsl.exe") && !full_path(System::Windows, "C:wsl.exe") && !full_path(System::Windows, "\\Windows\\wsl.exe"));
        assert!(full_path(System::Windows, "C:\\Windows\\System32\\wsl.exe") && full_path(System::Linux, "/usr/bin/docker"));
    }

    #[test]
    fn output_past_its_bound_is_cut_and_the_rest_drained() {
        let (kept, cut) = keep(std::io::Cursor::new(vec![b'a'; MAX_OUTPUT_BYTES + 10]), MAX_OUTPUT_BYTES).recv().expect("the reader's answer");
        assert_eq!((kept.len(), cut), (MAX_OUTPUT_BYTES, true));
        let (kept, cut) = keep(std::io::Cursor::new(b"running\n".to_vec()), MAX_OUTPUT_BYTES).recv().expect("the reader's answer");
        assert_eq!((kept.as_slice(), cut), (&b"running\n"[..], false));
    }

    #[test]
    fn says_not_allowed_reads_the_refusals_only() {
        assert!(says_not_allowed(DOCKER_REFUSED.as_bytes()) && says_not_allowed(PODMAN_REFUSED.as_bytes()));
        assert!(says_not_allowed(b"error during connect: open //./pipe/docker_engine: Access is denied."));
        assert!(!says_not_allowed(DOCKER_DOWN.as_bytes()) && !says_not_allowed(PODMAN_DOWN.as_bytes()));
    }
}
