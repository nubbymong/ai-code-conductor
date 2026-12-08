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
//! not understand, an engine on another machine, UTM, which is name only),
//! and `count` and `running_count` are then left out. `running` is true
//! where the probe saw the tool run; false is "not seen running", which,
//! with `counted` false, is either a tool seen stopped or one the probe
//! could not read (the line has no third state; each probe below says
//! which). Nothing from the machine is ever copied into the line: each
//! value is a tool id from the set, a boolean or a number at most
//! `MAX_COUNT` (plan D32). A program's output, and a file a probe reads, is
//! read on this machine and reduced to those; a name in it never leaves.
//!
//! The probes (plan D33), one thread each:
//!
//! - Docker (Linux, macOS): the command-line tool, found at a fixed place
//!   first, then in a full entry of `PATH` (a relative entry, an empty one
//!   included, is skipped). Found, it is installed. Its engine's endpoint is
//!   read as the tool reads it: `DOCKER_HOST`, else the context that
//!   `DOCKER_CONTEXT` or Docker's config file (its `currentContext` only)
//!   names, else the system's own socket. The tool is run only for an
//!   endpoint of this machine (a socket by its full path, or a pipe of this
//!   machine), given to it with `--host`; one elsewhere, or one that cannot
//!   be read, is not listed and nothing connects to it (not running, not
//!   counted). On Linux, where systemd's `docker.socket` would start a
//!   stopped engine at the first connection to its own socket, the engine
//!   is listed only when its pidfile shows it runs; otherwise it is not
//!   running, and nothing starts it. Its `ps --all --format {{.State}}`
//!   lists one state word a line: each line a container, `running` one that
//!   runs. A list read: running, counted. Refused with "permission denied"
//!   (the sign-in may not use the engine): running, not counted. Any other
//!   failure, or no answer in time: not running (a stopped or starting
//!   engine can hang its tool, planning #535). On Linux a `docker` that is
//!   Podman's wrapper (the podman-docker package's script, which ends in
//!   `exec /usr/bin/podman "$@"`) is Podman's tool under Docker's name, not
//!   Docker: it is passed over (`podman_wrapper`), and where no other
//!   `docker` is found there is no Docker entry, Podman having its own.
//! - Podman (Linux): its tool found as Docker's, the same list, run as
//!   `podman --remote=false ps ...` (`PODMAN_ARGS`): it lists this machine's
//!   own containers, and a connection that `containers.conf` (`[engine]
//!   remote = true`, or a file `CONTAINERS_CONF` names) would send it
//!   through is not followed. Podman 2.0 and later take the flag; an older
//!   one (1.x, end of life) fails the list, which reads not running. Podman
//!   needs no engine, so a list that does not answer in time reads running,
//!   not counted; a failure, not running.
//! - UTM (macOS): `UTM.app` in `/Applications` or in the home folder's
//!   `Applications`. It runs when `/usr/bin/pgrep -x UTM` finds it. Name
//!   only: asking UTM for its machines raises a macOS permission question,
//!   so its counts are never read.
//! - Hyper-V (Windows): `vmms.exe` in System32, which only the Hyper-V role
//!   installs. Found, System32's `sc.exe query vmms` gives the service's
//!   state by its number (its words may be in the user's language): no such
//!   service, no entry; stopped, not running, not counted. Running, Windows
//!   PowerShell, by its System32 path with no profile, counts the machines
//!   `Get-VM` lists and those running (`HYPERV_SCRIPT`): a count out of
//!   time, or refused (not in Hyper-V Administrators), reads running, not
//!   counted. With no state from sc.exe, the read's own state is taken; with
//!   neither: not running, not counted. Where sc.exe says running, the read,
//!   taken after it, can still say `stopped` (the service stopped between
//!   the two): not running, not counted; its `absent`, or no answer, leaves
//!   sc.exe's running as it is: running, not counted. It starts, stops or
//!   changes none.
//! - WSL (Windows): the WSL package's `wsl.exe` in Program Files, else
//!   System32's where the optional feature is on (`lxss\LxssManager.dll`);
//!   never System32's alone, which only offers to install WSL. Its
//!   `--list --quiet` and `--list --running --quiet` give one name a line,
//!   and end with 0 with no distribution too; counted here and never sent,
//!   Docker Desktop's own two distributions left out. A list that ends
//!   otherwise, or holds a line that is not a name, is not counted.
//! - Docker Desktop (Windows): `Docker Desktop.exe` in Program Files'
//!   `Docker\Docker`; its own `resources\bin\docker.exe` lists the states as
//!   Docker's does above, at the endpoint read as above (Docker's config in
//!   the profile folder, `USERPROFILE`; the system's own pipe).
//!
//! Windows' folders are read from `SystemRoot`, `ProgramFiles` and
//! `USERPROFILE`, each only when it is a full path from a drive, with no
//! quote and no control character. Every program is started only by a full
//! path, from a fixed place or a full `PATH` entry, with no shell between,
//! none of `CLEARED_VARS` (no environment points it at another machine or
//! gives ssh a program to ask with), its standard input closed and a time
//! bound (`run_bounded`). Each probe has `PROBE_LIMIT`, the Hyper-V probe
//! `HYPERV_LIMIT` (sc.exe and the count share it, as WSL's two lists share
//! theirs), and the mode `MODE_LIMIT` in all. A program still running at its
//! limit is ended, waited for at most `DRAIN_AT_LEAST`, and reads as not
//! counted; one that ends has `DRAIN_AT_LEAST` at least for its output to
//! arrive. A program is looked at every `POLL`, so its limit is noticed up
//! to one `POLL` late, and waiting for it to end is in `POLL`s too, up to one
//! more. So a probe ends within its time, `DRAIN_AT_LEAST` and two `POLL`s,
//! and the mode within `MODE_LIMIT`, `DRAIN_AT_LEAST` and two `POLL`s: 8.27
//! seconds, about 8.3. That is the bound of the programs the mode starts. Its
//! file checks (the stat of each `PATH` entry and of the home folder, the
//! reads of Docker's config and its context records) have no time limit of
//! their own: a hard-mounted network home that stops answering can hold the
//! mode past it, so a reader of the mode sets its own timeout with margin.
//! No probe elevates, asks for access, or starts, stops or changes a machine
//! or a container. The helper itself writes no file and opens no connection;
//! the programs it starts keep their own state (Podman its runtime folders,
//! Windows PowerShell its module cache, and wsl.exe may start the WSL
//! service, not a distribution).
#![deny(unsafe_code)]

use crate::json::Value;
use std::io::Read;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// The tools line's version.
pub const LINE_VERSION: u64 = 1;
/// The line's fields, and each entry's, in the order they are written (the
/// app reads these names and no others: src/shared/machine-tools.ts,
/// `HELPER_TOOLS_LINE_FIELDS` and `HELPER_TOOL_ENTRY_FIELDS`).
pub const LINE_FIELDS: [&str; 2] = ["v", "tools"];
pub const ENTRY_FIELDS: [&str; 6] = ["tool", "installed", "running", "counted", "count", "running_count"];
/// How long one probe may run (plan D33) ...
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
/// How long the output of a program that has ended may still take to arrive,
/// at least, when its time is up as it ends; and how long a program ended at
/// its limit is waited for, at most.
pub const DRAIN_AT_LEAST: Duration = Duration::from_millis(250);
/// The environment a probe's programs are started without: what would send
/// Docker's or Podman's tool to an engine on another machine (Docker's
/// endpoint is given with `--host` instead), and a program ssh would start
/// to ask for a password.
pub const CLEARED_VARS: [&str; 6] = ["DOCKER_HOST", "DOCKER_CONTEXT", "CONTAINER_HOST", "CONTAINER_CONNECTION", "SSH_ASKPASS", "SSH_ASKPASS_REQUIRE"];
/// How often a running program is looked at.
const POLL: Duration = Duration::from_millis(10);
/// The arguments that list each container's state, one word a line; Docker
/// and Podman take the same.
const LIST_STATES: [&str; 4] = ["ps", "--all", "--format", "{{.State}}"];
/// Podman's arguments: the same list, with `--remote=false` before the
/// command. Without it, a `containers.conf` that sets `remote = true` under
/// `[engine]` (or a file `CONTAINERS_CONF` names) sends the list through its
/// default connection, and another machine's containers are counted as this
/// one's. Podman 2.0 and later take the flag; an older one fails the list,
/// which reads not running (pub for the live tests).
pub const PODMAN_ARGS: [&str; 5] = ["--remote=false", LIST_STATES[0], LIST_STATES[1], LIST_STATES[2], LIST_STATES[3]];
/// The most of a `docker` file read to tell Podman's wrapper from Docker's own
/// tool: the wrapper is a script of a few lines, Docker's tool a program of
/// megabytes, which `Machine::read_file` gives none for, as it holds more
/// than this.
const MAX_WRAPPER_BYTES: usize = 4096;
/// What a script that hands `docker` to Podman names.
const PODMAN_NAME: &[u8] = b"podman";
/// The longest state word taken.
const MAX_STATE_WORD: usize = 32;
/// Docker's own endpoint where none is named: its socket on macOS and
/// Linux, its pipe on Windows.
const DEFAULT_SOCKET: &str = "unix:///var/run/docker.sock";
const DEFAULT_PIPE: &str = "npipe:////./pipe/docker_engine";
/// An endpoint of this machine: a socket by its full path, or a pipe of this
/// machine (`\\.\pipe\...`), as Docker writes them.
const LOCAL_ENDPOINTS: [&str; 2] = ["unix:///", "npipe:////./pipe/"];
/// The longest endpoint taken.
const MAX_ENDPOINT: usize = 1024;
/// Rootful Docker's own socket on Linux, on which systemd's `docker.socket`
/// listens to start the engine at the first connection.
const ACTIVATED_SOCKETS: [&str; 2] = ["unix:///var/run/docker.sock", "unix:///run/docker.sock"];
/// Where a distribution installs `docker.socket`.
const SOCKET_UNITS: [&str; 3] = ["/usr/lib/systemd/system/docker.socket", "/lib/systemd/system/docker.socket", "/etc/systemd/system/docker.socket"];
/// The engine's pidfile (dockerd's own default), there while it runs.
const ENGINE_PIDFILES: [&str; 2] = ["/run/docker.pid", "/var/run/docker.pid"];
/// The most of Docker's config file read, of one context's record, and the
/// most contexts looked through.
const MAX_CONFIG_BYTES: usize = 1024 * 1024;
const MAX_CONTEXT_BYTES: usize = 64 * 1024;
const MAX_CONTEXTS: usize = 64;
/// How long the Hyper-V probe may run (plan D33): sc.exe's query, Windows
/// PowerShell's start and its Hyper-V module's load are in it.
pub const HYPERV_LIMIT: Duration = Duration::from_secs(5);
/// sc.exe's query of the Hyper-V service.
const SC_QUERY: [&str; 2] = ["query", "vmms"];
/// sc.exe's exit code for a service that does not exist
/// (ERROR_SERVICE_DOES_NOT_EXIST).
const NO_SUCH_SERVICE: i32 = 1060;
/// A service's states by their numbers, 1 to 7, as sc.exe names each after
/// its number; and the number of a running one.
const SERVICE_STATES: [&str; 7] = ["STOPPED", "START_PENDING", "STOP_PENDING", "RUNNING", "CONTINUE_PENDING", "PAUSE_PENDING", "PAUSED"];
const SERVICE_RUNNING: usize = 4;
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

    /// The separator of its paths.
    fn separator(self) -> char {
        if self == System::Windows {
            '\\'
        } else {
            '/'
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

/// One tool that was found: whether it was seen running, and its counts
/// where they could be read.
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
    /// It gave no answer: it still ran at its time limit and was ended, or
    /// its output could not be read in time.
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
    /// A file's bytes: None when it is not a file, cannot be read, or holds
    /// more than `max`.
    fn read_file(&self, path: &str, max: usize) -> Option<Vec<u8>>;
    /// The names of the folders in a folder: None when it cannot be read or
    /// holds more than `max` entries.
    fn folders_in(&self, path: &str, max: usize) -> Option<Vec<String>>;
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

    fn read_file(&self, path: &str, max: usize) -> Option<Vec<u8>> {
        // A file only: a pipe or a device could keep the read waiting.
        if !self.is_file(path) {
            return None;
        }
        let mut kept = Vec::new();
        std::fs::File::open(path).ok()?.take(max as u64 + 1).read_to_end(&mut kept).ok()?;
        (kept.len() <= max).then_some(kept)
    }

    fn folders_in(&self, path: &str, max: usize) -> Option<Vec<String>> {
        let mut names = Vec::new();
        for (n, entry) in std::fs::read_dir(path).ok()?.enumerate() {
            if n >= max {
                return None;
            }
            let entry = entry.ok()?;
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                if let Ok(name) = entry.file_name().into_string() {
                    names.push(name);
                }
            }
        }
        Some(names)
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

/// The command that starts `program` with `args` and nothing between: by
/// its full path only (None for a name that is not one), with no shell,
/// without `CLEARED_VARS`, its standard input closed and its output on
/// pipes of its own.
fn probe_command(program: &Path, args: &[&str]) -> Option<Command> {
    if !program.is_absolute() {
        return None;
    }
    let mut command = Command::new(program);
    command.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    for name in CLEARED_VARS {
        command.env_remove(name);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    Some(command)
}

/// `program` started by `probe_command` and its output read on threads of
/// its own; ended if it still runs at `limit`. Its output past
/// `MAX_OUTPUT_BYTES` is read and dropped, and its standard error past
/// `MAX_ERROR_BYTES`. It returns within `limit`, `DRAIN_AT_LEAST` and two
/// `POLL`s (its limit is noticed up to one `POLL` late, and waiting for it to
/// end is in `POLL`s too).
pub fn run_bounded(program: &Path, args: &[&str], limit: Duration) -> Ran {
    let Some(mut command) = probe_command(program, args) else { return Ran::NotStarted };
    let deadline = Instant::now() + limit;
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(_) => return Ran::NotStarted,
    };
    let (Some(out), Some(err)) = (child.stdout.take(), child.stderr.take()) else {
        // Not reached: both pipes were asked for. With no output to read,
        // the run has no answer.
        end_child(&mut child);
        return Ran::TimedOut;
    };
    let out = keep(out, MAX_OUTPUT_BYTES);
    let err = keep(err, MAX_ERROR_BYTES);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(POLL),
            _ => {
                end_child(&mut child);
                return Ran::TimedOut;
            }
        }
    };
    // Its output to its end, both pipes by one time: what is left of its
    // own, or `DRAIN_AT_LEAST` when it ended at its limit. A process it left
    // running may hold a pipe open, so this waits no longer.
    let drained_by = deadline.max(Instant::now() + DRAIN_AT_LEAST);
    let left = || drained_by.saturating_duration_since(Instant::now());
    let Ok((out, cut)) = out.recv_timeout(left()) else { return Ran::TimedOut };
    let Ok((err, _)) = err.recv_timeout(left()) else { return Ran::TimedOut };
    Ran::Ended { code: status.code(), out, err, cut }
}

/// A program still running ended, then waited for no longer than
/// `DRAIN_AT_LEAST` and one `POLL`, so it is not left behind unwaited for (on
/// macOS and Linux, a zombie). One the system cannot end at once (a read
/// stuck in the kernel) is not waited for, so the time bound holds.
fn end_child(child: &mut Child) {
    let _ = child.kill();
    let until = Instant::now() + DRAIN_AT_LEAST;
    while let Ok(None) = child.try_wait() {
        if Instant::now() >= until {
            break;
        }
        std::thread::sleep(POLL);
    }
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

/// A run of `program` within `bound` and what is left before `until` (the
/// probe's time, itself within the mode's): not started when none is left.
fn run_within(machine: &dyn Machine, program: &str, args: &[&str], bound: Duration, until: Instant) -> Ran {
    let limit = bound.min(until.saturating_duration_since(Instant::now()));
    if limit.is_zero() {
        return Ran::NotStarted;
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

/// One tool probed on `system`, its programs run before `deadline` (the
/// mode's) and within the probe's own time: its entry, or None when it was
/// not found or is not of that system's set.
pub fn probe(machine: &dyn Machine, system: System, tool: Tool, deadline: Instant) -> Option<Entry> {
    if !system.tools().contains(&tool) {
        return None;
    }
    match tool {
        Tool::Docker => docker(machine, system, tool, &unix_program(machine, system, "docker")?, deadline),
        Tool::Podman => podman(machine, &unix_program(machine, system, "podman")?, deadline),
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

/// A full path by `system`'s own rule (from a drive on Windows), with no
/// quote and no control character.
fn full_path_of(system: System, path: &str) -> bool {
    let full = match system {
        System::Windows => crate::start::drive_absolute(path),
        _ => unix_full(path),
    };
    full && !path.contains('"') && !path.chars().any(char::is_control)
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

/// True when the file at `path` is Podman's wrapper under Docker's name (the
/// podman-docker package's `docker`, a script that ends in `exec
/// /usr/bin/podman "$@"`): what it holds, up to `MAX_WRAPPER_BYTES`, starts
/// with `#!` and names podman. Docker's own tool is a program, far larger
/// than that, so it is never one (pub for the live tests).
pub fn podman_wrapper(machine: &dyn Machine, path: &str) -> bool {
    machine.read_file(path, MAX_WRAPPER_BYTES).is_some_and(|text| text.starts_with(b"#!") && text.windows(PODMAN_NAME.len()).any(|part| part == PODMAN_NAME))
}

/// A command-line tool on macOS or Linux, by its full path: the first of its
/// fixed places that is a program, else the first full `PATH` entry that
/// holds it. On Linux a `docker` that is Podman's wrapper is not Docker's
/// tool and is passed over, the next one taken. None when it is not found.
fn unix_program(machine: &dyn Machine, system: System, name: &str) -> Option<String> {
    let home = unix_home(machine);
    let fixed = fixed_places(system, name, home.as_deref());
    let path = machine.var("PATH").unwrap_or_default();
    let on_path = path.split(':').filter(|d| unix_full(d)).map(|d| format!("{}/{name}", d.trim_end_matches('/')));
    let docker_on_linux = system == System::Linux && name == "docker";
    fixed.into_iter().chain(on_path).find(|p| machine.is_program(p) && !(docker_on_linux && podman_wrapper(machine, p)))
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
    /// No answer in its time.
    Slow,
    /// Not started.
    NotStarted,
}

/// The listing in what `ps --all --format {{.State}}` gave.
fn read_listing(ran: &Ran) -> Listing {
    match ran {
        Ran::Ended { code: Some(0), out, cut: false, .. } => state_counts(out).map_or(Listing::Unread, Listing::Listed),
        Ran::Ended { code: Some(0), .. } => Listing::Unread,
        Ran::Ended { err, .. } if says_not_allowed(err) => Listing::NotAllowed,
        Ran::Ended { .. } => Listing::Down,
        Ran::TimedOut => Listing::Slow,
        Ran::NotStarted => Listing::NotStarted,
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

/// An engine's entry from its listing. A list with no answer in time reads
/// running for Podman, which has no engine to be stopped, and not running
/// for Docker, whose tool can hang on a stopped or starting engine (#535).
fn engine_entry(tool: Tool, listing: Listing) -> Entry {
    let running = match listing {
        Listing::Listed(_) | Listing::Unread | Listing::NotAllowed => true,
        Listing::Slow => tool == Tool::Podman,
        Listing::Down | Listing::NotStarted => false,
    };
    let counts = match listing {
        Listing::Listed(counts) => Some(counts),
        _ => None,
    };
    Entry { tool, running, counts }
}

/// Where Docker's command-line tool would connect.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Endpoint {
    /// A socket or a pipe of this machine.
    Local(String),
    /// Another machine's, or one that cannot be read: never connected to.
    Elsewhere,
}

/// `host` as an endpoint: Local for a socket by its full path or a pipe of
/// this machine; Elsewhere for a TCP or ssh endpoint, another machine's
/// pipe, or anything else.
fn endpoint_of(host: &str) -> Endpoint {
    let local = host.len() <= MAX_ENDPOINT
        && !host.chars().any(char::is_control)
        && LOCAL_ENDPOINTS.iter().any(|start| host.len() > start.len() && host.starts_with(start));
    if local {
        Endpoint::Local(host.to_string())
    } else {
        Endpoint::Elsewhere
    }
}

/// Docker's config folder: `DOCKER_CONFIG`, else `.docker` in the home
/// folder (`USERPROFILE` on Windows); None when it is not a full path.
fn docker_config_dir(machine: &dyn Machine, system: System) -> Option<String> {
    let dir = match machine.var("DOCKER_CONFIG").filter(|d| !d.is_empty()) {
        Some(dir) => dir,
        None => {
            let home = machine.var(if system == System::Windows { "USERPROFILE" } else { "HOME" })?;
            format!("{}{}.docker", home.trim_end_matches(['\\', '/']), system.separator())
        }
    };
    full_path_of(system, &dir).then(|| dir.trim_end_matches(['\\', '/']).to_string())
}

/// The context Docker's config file in `dir` names as current: Some(None)
/// for the default one (no file, or none named), None when the file cannot
/// be read. Nothing else is taken from it.
fn configured_context(machine: &dyn Machine, system: System, dir: &str) -> Option<Option<String>> {
    let path = format!("{dir}{}config.json", system.separator());
    if !machine.is_file(&path) {
        return Some(None);
    }
    let config = crate::json::parse(&machine.read_file(&path, MAX_CONFIG_BYTES)?).ok()?;
    match config.get("currentContext") {
        None => Some(None),
        Some(name) => name.as_str().map(|n| (!n.is_empty()).then(|| n.to_string())),
    }
}

/// The endpoint of the context `name`, from its record in `dir`'s
/// `contexts/meta` (a folder for each context, its `meta.json` naming it);
/// None when it is not found.
fn context_host(machine: &dyn Machine, system: System, dir: &str, name: &str) -> Option<String> {
    let sep = system.separator();
    let meta = format!("{dir}{sep}contexts{sep}meta");
    for folder in machine.folders_in(&meta, MAX_CONTEXTS)? {
        let Some(bytes) = machine.read_file(&format!("{meta}{sep}{folder}{sep}meta.json"), MAX_CONTEXT_BYTES) else { continue };
        let Ok(record) = crate::json::parse(&bytes) else { continue };
        if record.get("Name").and_then(Value::as_str) == Some(name) {
            return record.get("Endpoints")?.get("docker")?.get("Host")?.as_str().map(str::to_string);
        }
    }
    None
}

/// Where Docker's command-line tool would connect, read as it reads it:
/// `DOCKER_HOST`; else the context `DOCKER_CONTEXT` names, or the config
/// file's current one, by its record; else the system's own endpoint.
fn docker_endpoint(machine: &dyn Machine, system: System) -> Endpoint {
    if let Some(host) = machine.var("DOCKER_HOST").filter(|h| !h.is_empty()) {
        return endpoint_of(&host);
    }
    let Some(dir) = docker_config_dir(machine, system) else { return Endpoint::Elsewhere };
    let name = match machine.var("DOCKER_CONTEXT").filter(|c| !c.is_empty()) {
        Some(name) => Some(name),
        None => match configured_context(machine, system, &dir) {
            Some(name) => name,
            None => return Endpoint::Elsewhere,
        },
    };
    match name.as_deref() {
        None | Some("default") => endpoint_of(if system == System::Windows { DEFAULT_PIPE } else { DEFAULT_SOCKET }),
        Some(name) => context_host(machine, system, &dir, name).map_or(Endpoint::Elsewhere, |host| endpoint_of(&host)),
    }
}

/// True on Linux where a connection to rootful Docker's own socket would
/// start a stopped engine (systemd's `docker.socket` is installed) and the
/// engine's pidfile is not there: the engine does not run, and listing
/// would start it.
fn would_start_engine(machine: &dyn Machine, system: System, endpoint: &str) -> bool {
    system == System::Linux
        && ACTIVATED_SOCKETS.contains(&endpoint)
        && SOCKET_UNITS.iter().any(|unit| machine.is_file(unit))
        && !ENGINE_PIDFILES.iter().any(|pidfile| machine.is_file(pidfile))
}

/// Docker's arguments: the endpoint, then the list.
fn docker_args(endpoint: &str) -> [&str; 6] {
    ["--host", endpoint, LIST_STATES[0], LIST_STATES[1], LIST_STATES[2], LIST_STATES[3]]
}

/// Docker, or Docker Desktop's engine, by its command-line tool at `cli`:
/// listed only at an endpoint of this machine, given with `--host`, and
/// never where listing would start a stopped engine.
fn docker(machine: &dyn Machine, system: System, tool: Tool, cli: &str, deadline: Instant) -> Option<Entry> {
    let not_listed = Some(Entry { tool, running: false, counts: None });
    let Endpoint::Local(endpoint) = docker_endpoint(machine, system) else { return not_listed };
    if would_start_engine(machine, system, &endpoint) {
        return not_listed;
    }
    let ran = run_within(machine, cli, &docker_args(&endpoint), PROBE_LIMIT, deadline);
    Some(engine_entry(tool, read_listing(&ran)))
}

/// Podman, its command-line tool found at `cli`: its own list, never through
/// a remote connection (`PODMAN_ARGS`).
fn podman(machine: &dyn Machine, cli: &str, deadline: Instant) -> Option<Entry> {
    let ran = run_within(machine, cli, &PODMAN_ARGS, PROBE_LIMIT, deadline);
    Some(engine_entry(Tool::Podman, read_listing(&ran)))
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
    if !full_path_of(System::Windows, &value) {
        return None;
    }
    Some(value.trim_end_matches(['\\', '/']).to_string())
}

/// The Hyper-V service's state, as System32's `sc.exe query vmms` gives it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Service {
    Running,
    /// Stopped, or starting, stopping or paused: not running.
    Stopped,
    /// No such service.
    Absent,
    /// No state read: no answer in time, a refusal, or an answer not understood.
    Unread,
}

/// The `vmms` service's state from System32's `sc.exe`, run within
/// `PROBE_LIMIT` and before `until` (pub for the live tests).
pub fn hyper_v_service(machine: &dyn Machine, until: Instant) -> Service {
    let Some(root) = windows_folder(machine, "SystemRoot") else { return Service::Unread };
    service_state(&run_within(machine, &format!("{root}\\System32\\sc.exe"), &SC_QUERY, PROBE_LIMIT, until))
}

/// A service's state in what `sc.exe query` gave: exit code 1060 is no such
/// service; else its `STATE` line, read by its number.
fn service_state(ran: &Ran) -> Service {
    match ran {
        Ran::Ended { code: Some(NO_SUCH_SERVICE), .. } => Service::Absent,
        Ran::Ended { code: Some(0), out, cut: false, .. } => match state_number(&String::from_utf8_lossy(out)) {
            Some(SERVICE_RUNNING) => Service::Running,
            Some(_) => Service::Stopped,
            None => Service::Unread,
        },
        _ => Service::Unread,
    }
}

/// The state number, 1 to 7, of the first line `<label> : <n>  <name>` whose
/// label is `STATE` or whose name is the number's own (`4  RUNNING`): sc.exe's
/// labels may be in the user's language.
fn state_number(text: &str) -> Option<usize> {
    text.lines().find_map(|line| {
        let (label, rest) = line.split_once(':')?;
        let mut words = rest.split_whitespace();
        let n: usize = words.next()?.parse().ok()?;
        let name = SERVICE_STATES.get(n.checked_sub(1)?)?;
        (label.trim() == "STATE" || words.next() == Some(*name)).then_some(n)
    })
}

/// What the Hyper-V read printed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HyperVRead {
    Absent,
    Stopped,
    /// The service runs; its machines not counted (`Get-VM` refused, or a
    /// count out of its bounds).
    NotCounted,
    Counted(Counts),
    /// No answer in time, or one not of the read's form.
    NoAnswer,
}

/// Hyper-V on Windows: found by its service's program; its state read by
/// sc.exe, its counts by Windows PowerShell, both within `HYPERV_LIMIT`.
fn hyper_v(machine: &dyn Machine, deadline: Instant) -> Option<Entry> {
    let root = windows_folder(machine, "SystemRoot")?;
    if !machine.is_file(&format!("{root}\\System32\\vmms.exe")) {
        return None;
    }
    let until = deadline.min(Instant::now() + HYPERV_LIMIT);
    let service = hyper_v_service(machine, until);
    if matches!(service, Service::Absent | Service::Stopped) {
        return hyper_v_entry(service, HyperVRead::NoAnswer);
    }
    let shell = format!("{root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
    let read = if machine.is_program(&shell) {
        hyper_v_read(&run_within(machine, &shell, &HYPERV_ARGS, HYPERV_LIMIT, until))
    } else {
        HyperVRead::NoAnswer
    };
    hyper_v_entry(service, read)
}

/// The read's answer: its last line that is not blank, one of the script's
/// four.
fn hyper_v_read(ran: &Ran) -> HyperVRead {
    let Ran::Ended { code: Some(0), out, cut: false, .. } = ran else { return HyperVRead::NoAnswer };
    let Ok(text) = std::str::from_utf8(out) else { return HyperVRead::NoAnswer };
    let last = text.lines().map(str::trim).rev().find(|l| !l.is_empty()).unwrap_or("");
    match last.split(' ').collect::<Vec<&str>>().as_slice() {
        ["absent"] => HyperVRead::Absent,
        ["stopped"] => HyperVRead::Stopped,
        ["running"] => HyperVRead::NotCounted,
        ["running", all, up] => number(all).zip(number(up)).and_then(|(all, up)| Counts::new(all, up)).map_or(HyperVRead::NotCounted, HyperVRead::Counted),
        _ => HyperVRead::NoAnswer,
    }
}

/// Hyper-V's entry from the service's state and the read's answer. sc.exe's
/// state is taken where it has one: no such service, no entry; stopped, not
/// running; running, running, and counted where the read counted. The one
/// exception is a read that says `stopped`: it was taken after sc.exe's
/// answer, so it wins over sc.exe's running (the service stopped between the
/// two), not running, not counted. A read of `absent`, or none, leaves
/// sc.exe's running as it is: running, not counted. With no state from
/// sc.exe, the read's own state is taken; with neither, not running, not
/// counted.
fn hyper_v_entry(service: Service, read: HyperVRead) -> Option<Entry> {
    let entry = |running: bool, counts: Option<Counts>| Some(Entry { tool: Tool::HyperV, running, counts });
    match (service, read) {
        (Service::Absent, _) => None,
        (Service::Stopped, _) | (Service::Running | Service::Unread, HyperVRead::Stopped) => entry(false, None),
        (_, HyperVRead::Counted(counts)) => entry(true, Some(counts)),
        (Service::Running, _) | (Service::Unread, HyperVRead::NotCounted) => entry(true, None),
        (Service::Unread, HyperVRead::Absent | HyperVRead::NoAnswer) => entry(false, None),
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
/// offers to install it (pub for the live tests).
pub fn wsl_program(machine: &dyn Machine) -> Option<String> {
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

/// WSL on Windows: its distributions, and how many of them run, its two
/// lists within one `PROBE_LIMIT`. A running name not in the full list is
/// not counted, so running is never more.
fn wsl(machine: &dyn Machine, deadline: Instant) -> Option<Entry> {
    let program = wsl_program(machine)?;
    let until = deadline.min(Instant::now() + PROBE_LIMIT);
    let not_read = Some(Entry { tool: Tool::Wsl, running: false, counts: None });
    let Some(all) = wsl_names(&run_within(machine, &program, &WSL_LIST, PROBE_LIMIT, until)) else { return not_read };
    let Some(up) = wsl_names(&run_within(machine, &program, &WSL_RUNNING, PROBE_LIMIT, until)) else { return not_read };
    let running = up.iter().filter(|name| all.contains(name)).count() as u64;
    Some(Entry { tool: Tool::Wsl, running: running > 0, counts: Counts::new(all.len() as u64, running) })
}

/// The distributions' names in what a `wsl.exe --list --quiet` gave, read
/// here and never sent, Docker Desktop's own left out. With `--quiet`
/// wsl.exe prints one name a line and nothing else, and ends with 0 with no
/// distribution too: its "none" messages are printed only without `--quiet`
/// (WSL's own source, `ListDistributionsHelper` in
/// src/windows/common/WslClient.cpp). So a list is read only when it ended
/// with 0 and each line is a name. None for any other end (a failure or a
/// refusal, its message in the user's language), no answer in time, too
/// long, or not text.
fn wsl_names(ran: &Ran) -> Option<Vec<String>> {
    let Ran::Ended { code: Some(0), out, cut: false, .. } = ran else { return None };
    let text = wsl_text(out)?;
    let mut names: Vec<String> = Vec::new();
    for line in text.lines() {
        let line = line.trim_matches(|c: char| c.is_whitespace() || c == '\0');
        if line.is_empty() || WSL_OF_DOCKER_DESKTOP.contains(&line) {
            continue;
        }
        if !is_wsl_name(line) || names.len() as u64 >= MAX_COUNT {
            return None;
        }
        names.push(line.to_string());
    }
    names.sort();
    names.dedup();
    Some(names)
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
    docker(machine, System::Windows, Tool::DockerDesktop, &cli, deadline)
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

    /// A machine with recorded answers: its programs, files and folders, its
    /// environment, and what each program gave for each argument list (a
    /// run with no answer recorded did not start), each after `delay`.
    /// Every run asked for is kept, so a test can check each was by a full
    /// path, within its time.
    struct Recorded {
        system: System,
        programs: Vec<String>,
        files: Vec<(String, Vec<u8>)>,
        folders: Vec<String>,
        vars: Vec<(String, String)>,
        answers: Vec<(String, Vec<String>, Ran)>,
        delay: Duration,
        asked: Mutex<Vec<Asked>>,
    }

    impl Recorded {
        fn on(system: System) -> Recorded {
            Recorded {
                system,
                programs: Vec::new(),
                files: Vec::new(),
                folders: Vec::new(),
                vars: Vec::new(),
                answers: Vec::new(),
                delay: Duration::ZERO,
                asked: Mutex::new(Vec::new()),
            }
        }

        fn with_program(mut self, path: &str) -> Recorded {
            self.programs.push(path.to_string());
            self
        }

        fn with_file(mut self, path: &str, bytes: &[u8]) -> Recorded {
            self.files.push((path.to_string(), bytes.to_vec()));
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

        /// Each program answers only after `delay`.
        fn with_delay(mut self, delay: Duration) -> Recorded {
            self.delay = delay;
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
            self.is_program(path) || self.files.iter().any(|(p, _)| p == path)
        }

        fn is_folder(&self, path: &str) -> bool {
            self.folders.iter().any(|p| p == path)
        }

        fn read_file(&self, path: &str, max: usize) -> Option<Vec<u8>> {
            self.files.iter().find(|(p, _)| p == path).map(|(_, bytes)| bytes.clone()).filter(|bytes| bytes.len() <= max)
        }

        fn folders_in(&self, path: &str, max: usize) -> Option<Vec<String>> {
            let sep = self.system.separator();
            let start = format!("{path}{sep}");
            let names: Vec<String> = self.folders.iter().filter_map(|f| f.strip_prefix(start.as_str())).filter(|rest| !rest.contains(sep)).map(str::to_string).collect();
            (names.len() <= max).then_some(names)
        }

        fn var(&self, name: &str) -> Option<String> {
            self.vars.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone())
        }

        fn run(&self, program: &str, args: &[&str], limit: Duration) -> Ran {
            self.asked.lock().expect("the record").push(Asked { program: program.to_string(), args: args.iter().map(|a| a.to_string()).collect(), limit });
            std::thread::sleep(self.delay);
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
    /// The podman-docker package's `docker`, upstream Podman's script as the
    /// package installs it: a script that hands every call to Podman.
    const PODMAN_DOCKER_WRAPPER: &str = concat!(
        "#!/bin/sh\n",
        "[ -e /etc/containers/nodocker ] || \\\n",
        "echo \"Emulate Docker CLI using podman. Create /etc/containers/nodocker to quiet msg.\" >&2\n",
        "exec /usr/bin/podman \"$@\"\n"
    );
    /// Docker's tool's arguments at the system's own socket, and at its own pipe.
    const DOCKER_ARGS: [&str; 6] = ["--host", DEFAULT_SOCKET, "ps", "--all", "--format", "{{.State}}"];
    const DESKTOP_ARGS: [&str; 6] = ["--host", DEFAULT_PIPE, "ps", "--all", "--format", "{{.State}}"];

    // A Windows machine's places, as its SystemRoot, ProgramFiles and USERPROFILE give them.
    const ROOT: &str = "C:\\Windows";
    const FILES: &str = "C:\\Program Files";
    const PROFILE: &str = "C:\\Users\\someone";
    const VMMS: &str = "C:\\Windows\\System32\\vmms.exe";
    const SC: &str = "C:\\Windows\\System32\\sc.exe";
    const POWERSHELL: &str = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
    const WSL_PACKAGE: &str = "C:\\Program Files\\WSL\\wsl.exe";
    const WSL_INBOX: &str = "C:\\Windows\\System32\\wsl.exe";
    const LXSS: &str = "C:\\Windows\\System32\\lxss\\LxssManager.dll";
    const DESKTOP: &str = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
    const DESKTOP_CLI: &str = "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe";

    // Recorded outputs: sc.exe's, the Hyper-V read's, wsl.exe's and Docker Desktop's.
    const SC_RUNNING: &str = "\r\nSERVICE_NAME: vmms \r\n        TYPE               : 10  WIN32_OWN_PROCESS  \r\n        STATE              : 4  RUNNING \r\n                                (STOPPABLE, NOT_PAUSABLE, ACCEPTS_SHUTDOWN)\r\n        WIN32_EXIT_CODE    : 0  (0x0)\r\n        SERVICE_EXIT_CODE  : 0  (0x0)\r\n        CHECKPOINT         : 0x0\r\n        WAIT_HINT          : 0x0\r\n";
    const SC_STOPPED: &str = "\r\nSERVICE_NAME: vmms \r\n        TYPE               : 10  WIN32_OWN_PROCESS  \r\n        STATE              : 1  STOPPED \r\n        WIN32_EXIT_CODE    : 1077  (0x435)\r\n        SERVICE_EXIT_CODE  : 0  (0x0)\r\n        CHECKPOINT         : 0x0\r\n        WAIT_HINT          : 0x0\r\n";
    const SC_NO_SERVICE: &str = "[SC] EnumQueryServicesStatus:OpenService FAILED 1060:\r\n\r\nThe specified service does not exist as an installed service.\r\n\r\n";
    const SC_REFUSED: &str = "[SC] OpenService FAILED 5:\r\n\r\nAccess is denied.\r\n\r\n";
    /// Made up: sc.exe's answer with its labels in another language, its
    /// numbers and state names as they are.
    const SC_TRANSLATED: &str = "\r\nDIENSTNAME: vmms\r\n        TYP                : 10  WIN32_OWN_PROCESS\r\n        ZUSTAND            : 4  RUNNING\r\n                                (STOPPABLE, NOT_PAUSABLE, ACCEPTS_SHUTDOWN)\r\n        WIN32_EXITCODE     : 0  (0x0)\r\n";
    const HYPERV_COUNTED: &str = "running 6 2\r\n";
    const WSL_ALL: &str = "Ubuntu-24.04\r\ndocker-desktop\r\nDebian\r\ndocker-desktop-data\r\n";
    const WSL_UP: &str = "Ubuntu-24.04\r\ndocker-desktop\r\n";
    /// A quiet list with no distribution in it, or none running: nothing,
    /// and exit code 0 (WSL's own source, `ListDistributionsHelper` in
    /// src/windows/common/WslClient.cpp: its messages are printed only
    /// without `--quiet`).
    const WSL_QUIET_NONE: &str = "";
    /// The messages of the lists without `--quiet`, each with exit code -1.
    const WSL_NONE: &str = "Windows Subsystem for Linux has no installed distributions.\r\nYou can resolve this by installing a distribution with the instructions below:\r\n\r\nUse 'wsl.exe --list --online' to list available distributions\r\nand 'wsl.exe --install <Distro>' to install.\r\n";
    const WSL_NONE_UP: &str = "There are no running distributions.\r\n";
    const WSL_REFUSED: &str = "Access is denied.\r\nError code: Wsl/Service/E_ACCESSDENIED\r\n";
    /// A failure as wsl.exe prints one: its message, then its code.
    const WSL_FAILED: &str = "Catastrophic failure\r\nError code: Wsl/Service/E_UNEXPECTED\r\n";
    const DESKTOP_DOWN: &str = "error during connect: Get \"http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/containers/json?all=1\": open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.\n";
    const DESKTOP_REFUSED: &str = "error during connect: Get \"http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/containers/json?all=1\": open //./pipe/dockerDesktopLinuxEngine: Access is denied.\n";

    /// A Windows machine with its three folders set.
    fn windows() -> Recorded {
        Recorded::on(System::Windows).with_var("SystemRoot", ROOT).with_var("ProgramFiles", FILES).with_var("USERPROFILE", PROFILE)
    }

    /// A machine of `system` with its home folder set, as a sign-in has it.
    fn on(system: System) -> Recorded {
        match system {
            System::Linux => Recorded::on(system).with_var("HOME", "/home/someone"),
            System::Macos => Recorded::on(system).with_var("HOME", "/Users/someone"),
            System::Windows => windows(),
            System::Other => Recorded::on(system),
        }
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
    /// not allowed to list, absent, and no answer in its time. Podman's out
    /// of time reads apart from its stopped; Docker's reads not running, as
    /// its tool can hang on a stopped or starting engine (#535).
    #[test]
    fn each_engine_reads_running_stopped_refused_absent_and_out_of_time() {
        let cases = [
            (System::Linux, Tool::Docker, "/usr/bin/docker", DOCKER_ARGS.to_vec(), DOCKER_LIST, DOCKER_DOWN, DOCKER_REFUSED),
            (System::Linux, Tool::Podman, "/usr/bin/podman", PODMAN_ARGS.to_vec(), PODMAN_LIST, PODMAN_DOWN, PODMAN_REFUSED),
            (System::Macos, Tool::Docker, "/usr/local/bin/docker", DOCKER_ARGS.to_vec(), DOCKER_LIST, DOCKER_DOWN, DOCKER_REFUSED),
        ];
        for (system, tool, cli, args, list, down, refused) in cases {
            let at = |ran: Ran| on(system).with_program(cli).with_answer(cli, &args, ran);
            let want_counts = if tool == Tool::Podman { (2, 1) } else { (5, 2) };

            let running = at(ended(0, list, ""));
            assert_eq!(running.probe(tool), Some(entry(tool, true, Some(want_counts))), "{system:?} {tool:?} running");
            every_run_full_and_bounded(&running, PROBE_LIMIT);
            assert_eq!(running.asked().len(), 1, "{system:?} {tool:?}: one run");

            let stopped = at(ended(1, "", down)).probe(tool);
            assert_eq!(stopped, Some(entry(tool, false, None)), "{system:?} {tool:?} stopped");
            assert_eq!(at(ended(125, "", refused)).probe(tool), Some(entry(tool, true, None)), "{system:?} {tool:?} not allowed");
            let out_of_time = at(Ran::TimedOut).probe(tool);
            if tool == Tool::Podman {
                assert_eq!(out_of_time, Some(entry(tool, true, None)), "{system:?} {tool:?} out of time: running, not counted");
                assert_ne!(out_of_time, stopped, "{system:?} {tool:?}: out of time never reads as stopped");
            } else {
                assert_eq!(out_of_time, Some(entry(tool, false, None)), "{system:?} {tool:?} out of time");
            }
            assert_eq!(at(Ran::NotStarted).probe(tool), Some(entry(tool, false, None)), "{system:?} {tool:?} not started");

            let absent = on(system).with_answer(cli, &args, ended(0, list, ""));
            assert_eq!(absent.probe(tool), None, "{system:?} {tool:?} absent");
            assert!(absent.asked().is_empty(), "{system:?} {tool:?}: nothing runs for a tool that is not there");
        }
    }

    #[test]
    fn an_engine_with_no_containers_counts_none_and_runs() {
        let m = on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &DOCKER_ARGS, ended(0, "", ""));
        assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((0, 0)))));
        assert_eq!(docker_args(DEFAULT_SOCKET), DOCKER_ARGS);
    }

    /// An answer that is not one state word a line, or is cut, runs but is
    /// not counted, and nothing of it reaches the line.
    #[test]
    fn a_list_that_is_not_state_words_or_is_cut_is_not_counted_and_never_copied() {
        for out in ["running\nWARNING: my-private-container is old\n", "running my-private-container\n", "Running\n", "run-ning\n"] {
            let m = on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &DOCKER_ARGS, ended(0, out, ""));
            let got = m.probe(Tool::Docker);
            assert_eq!(got, Some(entry(Tool::Docker, true, None)), "{out:?}");
            assert!(!line(&[got.expect("an entry")]).contains("private"), "{out:?}");
        }
        let cut = Ran::Ended { code: Some(0), out: DOCKER_LIST.as_bytes().to_vec(), err: Vec::new(), cut: true };
        let m = on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &DOCKER_ARGS, cut);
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
        for cli in ["/opt/homebrew/bin/docker", "/Applications/Docker.app/Contents/Resources/bin/docker", "/Users/someone/.docker/bin/docker"] {
            let m = on(System::Macos).with_program(cli).with_answer(cli, &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
            assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))), "{cli}");
        }
        // A home folder with a separator at its end is the same folder.
        let trailing = Recorded::on(System::Macos)
            .with_var("HOME", "/Users/someone/")
            .with_program("/Users/someone/.docker/bin/docker")
            .with_answer("/Users/someone/.docker/bin/docker", &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
        assert_eq!(trailing.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))));
        // A home that is not a full path is no place to look.
        let relative_home = Recorded::on(System::Macos).with_var("HOME", "someone").with_program("someone/.docker/bin/docker");
        assert_eq!(relative_home.probe(Tool::Docker), None);
    }

    /// Docker is listed at an endpoint of this machine only, given to its
    /// tool with `--host`: one on another machine, or one that is not of a
    /// form taken, is not listed, and nothing runs, so nothing connects.
    #[test]
    fn docker_is_listed_at_an_endpoint_of_this_machine_only() {
        const CLI: &str = "/usr/bin/docker";
        let with_host = |host: &str| on(System::Linux).with_program(CLI).with_var("DOCKER_HOST", host).with_answer(CLI, &docker_args(host), ended(0, DOCKER_LIST, ""));
        for host in ["unix:///run/user/1000/docker.sock", "unix:///home/some one/.docker/run/docker.sock"] {
            let m = with_host(host);
            assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))), "{host}");
            assert_eq!(m.asked()[0].args, docker_args(host).map(str::to_string), "{host}: given with --host");
        }
        for host in ["tcp://docker.invalid:2375", "ssh://someone@docker.invalid", "npipe:////elsewhere/pipe/docker_engine", "unix://", "unix:///", "unix://docker.sock", "fd://", "docker.invalid:2375", "unix:///run/docker.sock\n"] {
            let m = with_host(host);
            assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, false, None)), "{host:?}");
            assert!(m.asked().is_empty(), "{host:?}: nothing runs, so nothing connects");
        }
        assert_eq!(endpoint_of("npipe:////./pipe/docker_engine"), Endpoint::Local("npipe:////./pipe/docker_engine".to_string()));
        assert_eq!(endpoint_of(&format!("unix:///{}", "a".repeat(MAX_ENDPOINT))), Endpoint::Elsewhere);
    }

    /// Docker's context, from `DOCKER_CONTEXT` or its config file's
    /// `currentContext`, by the record that names it: listed where its
    /// endpoint is of this machine; never where it is another machine's, is
    /// not found, or the config cannot be read.
    #[test]
    fn docker_reads_its_context_and_lists_a_local_one_only() {
        const CLI: &str = "/usr/bin/docker";
        const DIR: &str = "/home/someone/.docker";
        const DESKTOP_SOCKET: &str = "unix:///home/someone/.docker/desktop/docker.sock";
        let config = |name: &str| format!(r#"{{"auths":{{}},"currentContext":"{name}"}}"#);
        let record = |name: &str, host: &str| format!(r#"{{"Name":"{name}","Metadata":{{}},"Endpoints":{{"docker":{{"Host":"{host}","SkipTLSVerify":false}}}}}}"#);
        let contexts = || {
            on(System::Linux)
                .with_program(CLI)
                .with_folder(&format!("{DIR}/contexts/meta/0a"))
                .with_file(&format!("{DIR}/contexts/meta/0a/meta.json"), record("desktop-linux", DESKTOP_SOCKET).as_bytes())
                .with_folder(&format!("{DIR}/contexts/meta/0b"))
                .with_file(&format!("{DIR}/contexts/meta/0b/meta.json"), record("remote", "ssh://someone@docker.invalid").as_bytes())
                .with_answer(CLI, &docker_args(DESKTOP_SOCKET), ended(0, DOCKER_LIST, ""))
                .with_answer(CLI, &DOCKER_ARGS, ended(0, "running\n", ""))
        };
        let with_config = |text: &str| contexts().with_file(&format!("{DIR}/config.json"), text.as_bytes());
        let listed = Some(entry(Tool::Docker, true, Some((5, 2))));
        let at_own_socket = Some(entry(Tool::Docker, true, Some((1, 1))));
        let not_listed = Some(entry(Tool::Docker, false, None));

        // The config's context, its endpoint a socket of this machine.
        let desktop = with_config(&config("desktop-linux"));
        assert_eq!(desktop.probe(Tool::Docker), listed);
        assert_eq!(desktop.asked()[0].args, docker_args(DESKTOP_SOCKET).map(str::to_string));
        // DOCKER_CONTEXT over the config, and DOCKER_HOST over both.
        assert_eq!(with_config(&config("remote")).with_var("DOCKER_CONTEXT", "desktop-linux").probe(Tool::Docker), listed);
        assert_eq!(with_config(&config("desktop-linux")).with_var("DOCKER_HOST", "tcp://docker.invalid:2375").probe(Tool::Docker), not_listed);
        // The default context, none named, or no config file: the system's own socket.
        for text in [config("default"), config(""), r#"{"auths":{}}"#.to_string()] {
            assert_eq!(with_config(&text).probe(Tool::Docker), at_own_socket, "{text}");
        }
        assert_eq!(contexts().probe(Tool::Docker), at_own_socket, "no config file");
        // Another machine's context, one not found, a config not read, or a config folder that is not a full path.
        for (m, why) in [
            (with_config(&config("remote")), "another machine's"),
            (contexts().with_var("DOCKER_CONTEXT", "remote"), "another machine's, named by DOCKER_CONTEXT"),
            (with_config(&config("missing")), "not found"),
            (with_config("{not json"), "not JSON"),
            (with_config(r#"{"currentContext":7}"#), "not a name"),
            (contexts().with_var("DOCKER_CONFIG", "relative/.docker"), "a config folder that is not a full path"),
        ] {
            assert_eq!(m.probe(Tool::Docker), not_listed, "{why}");
            assert!(m.asked().is_empty(), "{why}: nothing runs");
        }
        // DOCKER_CONFIG moves the config folder.
        let moved = on(System::Linux)
            .with_program(CLI)
            .with_var("DOCKER_CONFIG", "/srv/docker-config/")
            .with_file("/srv/docker-config/config.json", config("desktop-linux").as_bytes())
            .with_folder("/srv/docker-config/contexts/meta/0a")
            .with_file("/srv/docker-config/contexts/meta/0a/meta.json", record("desktop-linux", DESKTOP_SOCKET).as_bytes())
            .with_answer(CLI, &docker_args(DESKTOP_SOCKET), ended(0, DOCKER_LIST, ""));
        assert_eq!(moved.probe(Tool::Docker), listed);
    }

    /// On Linux, where systemd's `docker.socket` would start a stopped
    /// engine at the first connection to its socket, the engine is listed
    /// only when its pidfile shows it runs: otherwise it is not running, and
    /// nothing runs that would start it.
    #[test]
    fn docker_is_never_listed_where_listing_would_start_a_stopped_engine() {
        const CLI: &str = "/usr/bin/docker";
        let with_unit = |unit: &str| on(System::Linux).with_program(CLI).with_file(unit, b"").with_answer(CLI, &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
        for unit in SOCKET_UNITS {
            let stopped = with_unit(unit);
            assert_eq!(stopped.probe(Tool::Docker), Some(entry(Tool::Docker, false, None)), "{unit}");
            assert!(stopped.asked().is_empty(), "{unit}: nothing connects to the socket");
            for pidfile in ENGINE_PIDFILES {
                let running = with_unit(unit).with_file(pidfile, b"4242\n");
                assert_eq!(running.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))), "{unit} {pidfile}");
            }
        }
        // The other spelling of the rootful socket is the same socket.
        const RUN_SOCKET: &str = "unix:///run/docker.sock";
        let other = with_unit(SOCKET_UNITS[1]).with_var("DOCKER_HOST", RUN_SOCKET).with_answer(CLI, &docker_args(RUN_SOCKET), ended(0, DOCKER_LIST, ""));
        assert_eq!(other.probe(Tool::Docker), Some(entry(Tool::Docker, false, None)));
        assert!(other.asked().is_empty());
        // A socket of its own (rootless Docker's) is not the rootful one's.
        const ROOTLESS: &str = "unix:///run/user/1000/docker.sock";
        let rootless = with_unit(SOCKET_UNITS[0]).with_var("DOCKER_HOST", ROOTLESS).with_answer(CLI, &docker_args(ROOTLESS), ended(0, DOCKER_LIST, ""));
        assert_eq!(rootless.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))));
        // macOS has no systemd: the same file means nothing there.
        const MAC_CLI: &str = "/usr/local/bin/docker";
        let mac = on(System::Macos).with_program(MAC_CLI).with_file(SOCKET_UNITS[0], b"").with_answer(MAC_CLI, &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
        assert_eq!(mac.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))));
    }

    /// Podman is listed by its own tool and never through a remote
    /// connection: `--remote=false` comes first, before the command, so a
    /// `containers.conf` that sets `remote = true` cannot send the list to
    /// another machine and have its containers counted as this one's. The
    /// plain list, which that file would redirect, is not what is asked.
    #[test]
    fn podman_is_listed_with_remote_off_so_no_connection_is_followed() {
        const CLI: &str = "/usr/bin/podman";
        const WANTED: [&str; 5] = ["--remote=false", "ps", "--all", "--format", "{{.State}}"];
        assert_eq!(PODMAN_ARGS, WANTED);
        let m = on(System::Linux).with_program(CLI).with_answer(CLI, &WANTED, ended(0, PODMAN_LIST, ""));
        assert_eq!(m.probe(Tool::Podman), Some(entry(Tool::Podman, true, Some((2, 1)))));
        assert_eq!(m.asked().len(), 1, "one run");
        assert_eq!(m.asked()[0].args, WANTED.map(str::to_string), "the flag first, then the list");
        // A machine that answers only the plain list is never asked it.
        let plain = on(System::Linux).with_program(CLI).with_answer(CLI, &LIST_STATES, ended(0, PODMAN_LIST, ""));
        assert_eq!(plain.probe(Tool::Podman), Some(entry(Tool::Podman, false, None)));
        assert_eq!(plain.asked()[0].args, WANTED.map(str::to_string));
    }

    /// On Linux a `docker` that is Podman's wrapper (the podman-docker
    /// package's script) is Podman's tool, not Docker's: listing it with
    /// `--host` would switch Podman to a remote connection. It is passed
    /// over; with no other `docker` there is no Docker entry, and Podman,
    /// which has its own, is not counted twice. A script of another kind, a
    /// file that is no script, and one past the read's bound stay Docker's.
    #[test]
    fn a_docker_that_is_podmans_wrapper_is_not_docker() {
        const CLI: &str = "/usr/bin/docker";
        const REAL: &str = "/usr/local/bin/docker";
        const PODMAN_CLI: &str = "/usr/bin/podman";
        let wrapped = || on(System::Linux).with_program(CLI).with_file(CLI, PODMAN_DOCKER_WRAPPER.as_bytes()).with_answer(CLI, &DOCKER_ARGS, ended(0, PODMAN_LIST, ""));

        let alone = wrapped();
        assert_eq!(alone.probe(Tool::Docker), None, "the wrapper is no Docker");
        assert!(alone.asked().is_empty(), "nothing runs through the wrapper");

        let with_podman = wrapped().with_program(PODMAN_CLI).with_answer(PODMAN_CLI, &PODMAN_ARGS, ended(0, PODMAN_LIST, ""));
        assert_eq!(read(&with_podman, System::Linux), vec![entry(Tool::Podman, true, Some((2, 1)))], "Podman by its own entry only");

        let both = wrapped().with_program(REAL).with_answer(REAL, &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
        assert_eq!(both.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))), "a real Docker after the wrapper is found");
        let asked = both.asked();
        assert_eq!(asked.iter().map(|a| a.program.as_str()).collect::<Vec<_>>(), [REAL]);

        let on_path = on(System::Linux).with_var("PATH", "/opt/pd/bin").with_program("/opt/pd/bin/docker").with_file("/opt/pd/bin/docker", PODMAN_DOCKER_WRAPPER.as_bytes());
        assert_eq!(on_path.probe(Tool::Docker), None, "the wrapper on PATH");

        let long = format!("#!/bin/sh\n# podman\n{}", "#".repeat(MAX_WRAPPER_BYTES));
        let stays = [("a script of its own", "#!/bin/sh\nexec /opt/docker/bin/docker \"$@\"\n"), ("text that names podman and is no script", "podman\n"), ("a script past the bound", long.as_str())];
        for (what, text) in stays {
            let m = on(System::Linux).with_program(CLI).with_file(CLI, text.as_bytes()).with_answer(CLI, &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
            assert_eq!(m.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))), "{what} stays Docker's");
        }
        // The check is Linux's: macOS's set has no Podman, and its `docker` is the one found.
        const MAC_CLI: &str = "/usr/local/bin/docker";
        let mac = on(System::Macos).with_program(MAC_CLI).with_file(MAC_CLI, PODMAN_DOCKER_WRAPPER.as_bytes()).with_answer(MAC_CLI, &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
        assert_eq!(mac.probe(Tool::Docker), Some(entry(Tool::Docker, true, Some((5, 2)))));
    }

    /// Every program a probe starts is started without `CLEARED_VARS`: no
    /// environment sends Docker's or Podman's tool to another machine, or
    /// gives ssh a program to ask with.
    #[test]
    fn a_probes_program_starts_without_the_cleared_environment() {
        let program = if cfg!(windows) { "C:\\Windows\\System32\\sc.exe" } else { "/usr/bin/docker" };
        let command = probe_command(Path::new(program), &["ps"]).expect("a full path");
        let cleared: Vec<String> = command.get_envs().filter(|(_, value)| value.is_none()).map(|(name, _)| name.to_string_lossy().into_owned()).collect();
        for name in ["DOCKER_HOST", "DOCKER_CONTEXT", "CONTAINER_HOST", "CONTAINER_CONNECTION", "SSH_ASKPASS", "SSH_ASKPASS_REQUIRE"] {
            assert!(CLEARED_VARS.contains(&name), "{name} is on the list");
            assert!(cleared.iter().any(|c| c == name), "{name} is cleared: {cleared:?}");
        }
        assert!(probe_command(Path::new("docker"), &["ps"]).is_none());
        // The check can fail: a command of its own clears nothing.
        assert_eq!(Command::new(program).get_envs().count(), 0);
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
        let podman_on_macos = on(System::Macos).with_program("/usr/local/bin/podman").with_answer("/usr/local/bin/podman", &PODMAN_ARGS, ended(0, PODMAN_LIST, ""));
        assert_eq!(podman_on_macos.probe(Tool::Podman), None);
        let utm_on_linux = on(System::Linux).with_folder("/Applications/UTM.app");
        assert_eq!(utm_on_linux.probe(Tool::Utm), None);
        assert!(podman_on_macos.asked().is_empty() && utm_on_linux.asked().is_empty());
        // Windows' tools on Linux, and Docker's own engine on Windows: not looked for.
        let hyper_v_on_linux = on(System::Linux)
            .with_var("SystemRoot", ROOT)
            .with_program(VMMS)
            .with_program(POWERSHELL)
            .with_answer(SC, &SC_QUERY, ended(0, SC_RUNNING, ""))
            .with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, HYPERV_COUNTED, ""));
        assert_eq!(hyper_v_on_linux.probe(Tool::HyperV), None);
        let docker_on_windows = windows().with_var("PATH", "C:\\Program Files\\Docker").with_program("C:\\Program Files\\Docker/docker");
        assert_eq!(docker_on_windows.probe(Tool::Docker), None);
        assert!(hyper_v_on_linux.asked().is_empty() && docker_on_windows.asked().is_empty());
        let ids: Vec<&str> = Tool::ALL.iter().map(|t| t.id()).collect();
        assert_eq!(ids, ["hyper-v", "wsl", "docker-desktop", "docker", "podman", "utm"]);
    }

    /// A probe started once the mode's time is spent runs nothing, and so
    /// reads nothing as running (Podman's slow list aside); one started
    /// near its end runs for what is left, never past it.
    #[test]
    fn no_run_goes_past_the_modes_time() {
        let m = on(System::Linux).with_program("/usr/bin/docker").with_answer("/usr/bin/docker", &DOCKER_ARGS, ended(0, DOCKER_LIST, ""));
        assert_eq!(probe(&m, System::Linux, Tool::Docker, Instant::now()), Some(entry(Tool::Docker, false, None)));
        assert!(m.asked().is_empty(), "nothing starts once the time is spent");
        let podman = on(System::Linux).with_program("/usr/bin/podman").with_answer("/usr/bin/podman", &PODMAN_ARGS, ended(0, PODMAN_LIST, ""));
        assert_eq!(probe(&podman, System::Linux, Tool::Podman, Instant::now()), Some(entry(Tool::Podman, false, None)), "nothing ran, so not seen running");
        assert!(podman.asked().is_empty());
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
        let linux = on(System::Linux)
            .with_program("/usr/bin/docker")
            .with_program("/usr/bin/podman")
            .with_answer("/usr/bin/docker", &DOCKER_ARGS, ended(0, DOCKER_LIST, ""))
            .with_answer("/usr/bin/podman", &PODMAN_ARGS, ended(0, PODMAN_LIST, ""));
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
            .with_answer(SC, &SC_QUERY, ended(0, SC_RUNNING, ""))
            .with_program(POWERSHELL)
            .with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, HYPERV_COUNTED, ""))
            .with_program(WSL_PACKAGE)
            .with_answer(WSL_PACKAGE, &WSL_LIST, ended_bytes(0, utf16(WSL_ALL)))
            .with_answer(WSL_PACKAGE, &WSL_RUNNING, ended_bytes(0, utf16(WSL_UP)))
            .with_program(DESKTOP)
            .with_program(DESKTOP_CLI)
            .with_answer(DESKTOP_CLI, &DESKTOP_ARGS, ended(1, "", DESKTOP_DOWN));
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

    /// Hyper-V in the five cases of plan section 5: its state from sc.exe,
    /// its counts from the read, run by Windows PowerShell's full path with
    /// no profile, both within the probe's own time. A count that runs out
    /// of time on a running service reads running, not counted: never as a
    /// stopped one.
    #[test]
    fn hyper_v_reads_running_stopped_refused_absent_and_out_of_time() {
        let at = |sc: Ran, read: Ran| windows().with_program(VMMS).with_program(POWERSHELL).with_answer(SC, &SC_QUERY, sc).with_answer(POWERSHELL, &HYPERV_ARGS, read);
        let up = || ended(0, SC_RUNNING, "");
        let off = Some(entry(Tool::HyperV, false, None));
        let not_counted = Some(entry(Tool::HyperV, true, None));

        let counted = at(up(), ended(0, HYPERV_COUNTED, ""));
        assert_eq!(counted.probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((6, 2)))));
        let asked = counted.asked();
        assert_eq!(asked.iter().map(|a| a.program.as_str()).collect::<Vec<_>>(), [SC, POWERSHELL]);
        assert_eq!(asked[0].args, ["query", "vmms"]);
        assert!(asked[0].limit <= PROBE_LIMIT, "{:?}", asked[0].limit);
        assert_eq!(asked[1].args[..4], ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]);
        assert!(asked[1].limit <= HYPERV_LIMIT && asked[1].limit > HYPERV_LIMIT - Duration::from_secs(1), "{:?}", asked[1].limit);
        every_run_full_and_bounded(&counted, HYPERV_LIMIT);

        assert_eq!(at(up(), ended(0, "running 0 0\r\n", "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((0, 0)))), "no machines");
        assert_eq!(at(up(), ended(0, "WARNING: a module note\r\nrunning 6 2\r\n\r\n", "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((6, 2)))), "the last line read");
        assert_eq!(at(up(), ended(0, "running\r\n", "")).probe(Tool::HyperV), not_counted, "not allowed to list");

        let stopped = at(ended(0, SC_STOPPED, ""), ended(0, HYPERV_COUNTED, ""));
        assert_eq!(stopped.probe(Tool::HyperV), off, "stopped");
        assert_eq!(stopped.asked().len(), 1, "stopped: no PowerShell started");

        let out_of_time = at(up(), Ran::TimedOut).probe(Tool::HyperV);
        assert_eq!(out_of_time, not_counted, "out of time");
        assert_ne!(out_of_time, off, "out of time never reads as stopped");
        assert_eq!(at(up(), Ran::NotStarted).probe(Tool::HyperV), not_counted, "PowerShell not started");
        assert_eq!(at(up(), ended(1, "running 6 2\r\n", "")).probe(Tool::HyperV), not_counted, "a failed count");

        let no_service = at(ended(1060, SC_NO_SERVICE, ""), ended(0, HYPERV_COUNTED, ""));
        assert_eq!(no_service.probe(Tool::HyperV), None, "no such service");
        assert_eq!(no_service.asked().len(), 1, "no such service: no PowerShell started");

        let absent = windows().with_program(POWERSHELL).with_answer(SC, &SC_QUERY, up()).with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, HYPERV_COUNTED, ""));
        assert_eq!(absent.probe(Tool::HyperV), None, "absent");
        assert!(absent.asked().is_empty(), "nothing runs where Hyper-V is not");
        let no_shell = windows().with_program(VMMS).with_answer(SC, &SC_QUERY, up());
        assert_eq!(no_shell.probe(Tool::HyperV), not_counted, "running, no Windows PowerShell");
        assert_eq!(no_shell.asked().len(), 1);
    }

    /// With no state from sc.exe (refused, out of time, not started, an
    /// answer not understood) the read's own state is taken, and with
    /// neither, not running, not counted. A service whose program is there
    /// is never left out for it. Where sc.exe says running, the read, taken
    /// after it, can still say stopped (the service stopped between the two):
    /// not running; its `absent`, or no answer, leaves sc.exe's running, not
    /// counted.
    #[test]
    fn hyper_v_takes_the_reads_state_where_sc_exe_gives_none_and_a_stopped_read_over_its_running() {
        let at = |sc: Ran, read: Ran| windows().with_program(VMMS).with_program(POWERSHELL).with_answer(SC, &SC_QUERY, sc).with_answer(POWERSHELL, &HYPERV_ARGS, read);
        let off = Some(entry(Tool::HyperV, false, None));
        for sc in [ended(5, SC_REFUSED, ""), Ran::TimedOut, Ran::NotStarted, ended(0, "SERVICE_NAME: vmms\r\n", "")] {
            assert_eq!(at(sc.clone(), ended(0, HYPERV_COUNTED, "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((6, 2)))), "{sc:?}: counted");
            assert_eq!(at(sc.clone(), ended(0, "running\r\n", "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, None)), "{sc:?}: the list refused");
            assert_eq!(at(sc.clone(), ended(0, "stopped\r\n", "")).probe(Tool::HyperV), off, "{sc:?}: stopped");
            assert_eq!(at(sc.clone(), ended(0, "absent\r\n", "")).probe(Tool::HyperV), off, "{sc:?}: its program is there, so it stays");
            assert_eq!(at(sc.clone(), Ran::TimedOut).probe(Tool::HyperV), off, "{sc:?}: neither read");
        }
        // sc.exe says running: the read, taken after it, still says stopped
        // (the service stopped between the two): not running, not counted.
        // Its `absent` leaves sc.exe's running, which saw the service.
        let up = || ended(0, SC_RUNNING, "");
        assert_eq!(at(up(), ended(0, "stopped\r\n", "")).probe(Tool::HyperV), off, "running by sc.exe, stopped by the read");
        assert_eq!(at(up(), ended(0, "absent\r\n", "")).probe(Tool::HyperV), Some(entry(Tool::HyperV, true, None)), "running by sc.exe, absent by the read");
    }

    /// sc.exe's answer read by its state's number: the `STATE` line, or,
    /// where its labels are in another language, the line whose number and
    /// name agree. No other line is a state.
    #[test]
    fn the_service_state_is_read_by_its_number() {
        assert_eq!(service_state(&ended(0, SC_RUNNING, "")), Service::Running);
        assert_eq!(service_state(&ended(0, SC_STOPPED, "")), Service::Stopped);
        assert_eq!(service_state(&ended(0, SC_TRANSLATED, "")), Service::Running);
        assert_eq!(service_state(&ended(0, &SC_RUNNING.replace("4  RUNNING", "2  START_PENDING"), "")), Service::Stopped);
        assert_eq!(service_state(&ended(1060, SC_NO_SERVICE, "")), Service::Absent);
        assert_eq!(service_state(&ended(5, SC_REFUSED, "")), Service::Unread);
        assert_eq!(service_state(&Ran::TimedOut), Service::Unread);
        let cut = Ran::Ended { code: Some(0), out: SC_RUNNING.as_bytes().to_vec(), err: Vec::new(), cut: true };
        assert_eq!(service_state(&cut), Service::Unread);
        for text in ["        TYPE               : 10  WIN32_OWN_PROCESS", "        WIN32_EXIT_CODE    : 4  (0x4)", "        ZUSTAND            : 4", "        STATE              : 9  RUNNING", "        STATE              : 0", "SERVICE_NAME: vmms"] {
            assert_eq!(state_number(text), None, "{text}");
        }
        assert_eq!(state_number("        STATE              : 4"), Some(4));
        assert_eq!(state_number("        ETAT               : 1  STOPPED"), Some(1));
    }

    /// A Hyper-V answer out of its form or its bounds is not counted, and no
    /// word of it reaches the line.
    #[test]
    fn a_hyper_v_answer_out_of_form_or_bounds_is_not_counted_and_never_copied() {
        let at = |out: &str| windows().with_program(VMMS).with_program(POWERSHELL).with_answer(SC, &SC_QUERY, ended(0, SC_RUNNING, "")).with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, out, ""));
        for out in ["running 200000 1", "running 2 3", "running -1 0", "running +6 2", "running 6", "running 6 2 my-vm", "running  6 2", "my-vm Running", "Running 6 2", ""] {
            let got = at(out).probe(Tool::HyperV).expect("installed");
            assert_eq!(got.counts, None, "{out:?}");
            assert!(got.running, "{out:?}: sc.exe saw it run");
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
        assert_eq!(SC_QUERY, ["query", "vmms"], "sc.exe only queries");
        // The check can fail.
        assert!("stop-vm".contains("stop-") && "x\"y".contains('"'));
    }

    /// A probe's programs share its time: WSL's two lists one `PROBE_LIMIT`,
    /// and Hyper-V's sc.exe and count one `HYPERV_LIMIT`.
    #[test]
    fn a_probes_programs_share_its_time() {
        let slow = Duration::from_millis(300);
        let wsl = windows()
            .with_delay(slow)
            .with_program(WSL_PACKAGE)
            .with_answer(WSL_PACKAGE, &WSL_LIST, ended_bytes(0, utf16(WSL_ALL)))
            .with_answer(WSL_PACKAGE, &WSL_RUNNING, ended_bytes(0, utf16(WSL_UP)));
        assert_eq!(wsl.probe(Tool::Wsl), Some(entry(Tool::Wsl, true, Some((2, 1)))));
        let asked = wsl.asked();
        assert_eq!(asked.len(), 2);
        assert!(asked[0].limit <= PROBE_LIMIT, "{:?}", asked[0].limit);
        assert!(asked[1].limit <= PROBE_LIMIT - slow, "the running list has what is left: {:?}", asked[1].limit);

        let hyper_v = windows()
            .with_delay(slow)
            .with_program(VMMS)
            .with_program(POWERSHELL)
            .with_answer(SC, &SC_QUERY, ended(0, SC_RUNNING, ""))
            .with_answer(POWERSHELL, &HYPERV_ARGS, ended(0, HYPERV_COUNTED, ""));
        assert_eq!(hyper_v.probe(Tool::HyperV), Some(entry(Tool::HyperV, true, Some((6, 2)))));
        let asked = hyper_v.asked();
        assert_eq!(asked.len(), 2);
        assert!(asked[0].limit <= PROBE_LIMIT, "{:?}", asked[0].limit);
        assert!(asked[1].limit <= HYPERV_LIMIT - slow, "the count has what is left: {:?}", asked[1].limit);
    }

    /// WSL in the five cases of plan section 5, from wsl.exe's output: its
    /// quiet lists give names only and end with 0, with no distribution too;
    /// Docker Desktop's left out, and no name in the line. A list that ends
    /// otherwise is never a count of none.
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

        let stopped = at(listed(WSL_ALL), listed(WSL_QUIET_NONE)).probe(Tool::Wsl);
        assert_eq!(stopped, Some(entry(Tool::Wsl, false, Some((2, 0)))), "stopped");
        assert_eq!(at(listed(WSL_QUIET_NONE), listed(WSL_QUIET_NONE)).probe(Tool::Wsl), Some(entry(Tool::Wsl, false, Some((0, 0)))), "no distribution");
        assert_eq!(at(listed("docker-desktop\r\ndocker-desktop-data\r\n"), listed("docker-desktop\r\n")).probe(Tool::Wsl), Some(entry(Tool::Wsl, false, Some((0, 0)))), "Docker Desktop's own only");

        // A list that ends otherwise is not counted, whatever it says.
        assert_eq!(at(ended_bytes(-1, utf16(WSL_NONE)), listed(WSL_QUIET_NONE)).probe(Tool::Wsl), off, "a message, ending with -1");
        assert_eq!(at(listed(WSL_ALL), ended_bytes(-1, utf16(WSL_NONE_UP))).probe(Tool::Wsl), off, "the running list's message, ending with -1");
        assert_eq!(at(ended_bytes(-1, utf16(WSL_FAILED)), listed(WSL_QUIET_NONE)).probe(Tool::Wsl), off, "a failure");
        assert_eq!(at(ended_bytes(-1, utf16(WSL_REFUSED)), listed(WSL_UP)).probe(Tool::Wsl), off, "not allowed to list");
        let out_of_time = at(Ran::TimedOut, listed(WSL_UP)).probe(Tool::Wsl);
        assert_eq!(out_of_time, off, "out of time");
        assert_ne!(out_of_time, stopped, "out of time never reads as stopped");
        assert_eq!(at(listed(WSL_ALL), Ran::TimedOut).probe(Tool::Wsl), off, "out of time, the running list");
        // A line that is not a name, even ending with 0: not counted.
        assert_eq!(at(listed("Ubuntu\r\nWindows Subsystem for Linux has no installed distributions.\r\n"), listed(WSL_QUIET_NONE)).probe(Tool::Wsl), off, "a message, ending with 0");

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
    /// list, as Docker's, at the endpoint its context names.
    #[test]
    fn docker_desktop_reads_running_stopped_refused_absent_and_out_of_time() {
        let at = |ran: Ran| windows().with_program(DESKTOP).with_program(DESKTOP_CLI).with_answer(DESKTOP_CLI, &DESKTOP_ARGS, ran);
        let off = Some(entry(Tool::DockerDesktop, false, None));

        let running = at(ended(0, DOCKER_LIST, ""));
        assert_eq!(running.probe(Tool::DockerDesktop), Some(entry(Tool::DockerDesktop, true, Some((5, 2)))));
        assert_eq!(running.asked().len(), 1);
        every_run_full_and_bounded(&running, PROBE_LIMIT);
        assert_eq!(at(ended(1, "", DESKTOP_DOWN)).probe(Tool::DockerDesktop), off, "stopped");
        assert_eq!(at(ended(1, "", DESKTOP_REFUSED)).probe(Tool::DockerDesktop), Some(entry(Tool::DockerDesktop, true, None)), "not allowed to list");
        // Docker's tool can hang on a stopped or starting engine (#535).
        assert_eq!(at(Ran::TimedOut).probe(Tool::DockerDesktop), off, "out of time");

        let no_cli = windows().with_program(DESKTOP);
        assert_eq!(no_cli.probe(Tool::DockerDesktop), off, "installed, its tool missing");
        assert!(no_cli.asked().is_empty());
        // Docker's tool alone, as Docker's own engine leaves it, is not Docker Desktop.
        let absent = windows().with_program(DESKTOP_CLI).with_answer(DESKTOP_CLI, &DESKTOP_ARGS, ended(0, DOCKER_LIST, ""));
        assert_eq!(absent.probe(Tool::DockerDesktop), None, "absent");
        assert!(absent.asked().is_empty());

        // Its own context, in the config in the profile folder: Docker Desktop's pipe.
        const ENGINE: &str = "npipe:////./pipe/dockerDesktopLinuxEngine";
        let meta = "C:\\Users\\someone\\.docker\\contexts\\meta\\fe9c";
        let desktop = windows()
            .with_program(DESKTOP)
            .with_program(DESKTOP_CLI)
            .with_file("C:\\Users\\someone\\.docker\\config.json", br#"{"auths":{},"currentContext":"desktop-linux"}"#)
            .with_folder(meta)
            .with_file(&format!("{meta}\\meta.json"), format!(r#"{{"Name":"desktop-linux","Metadata":{{}},"Endpoints":{{"docker":{{"Host":"{ENGINE}","SkipTLSVerify":false}}}}}}"#).as_bytes())
            .with_answer(DESKTOP_CLI, &docker_args(ENGINE), ended(0, DOCKER_LIST, ""));
        assert_eq!(desktop.probe(Tool::DockerDesktop), Some(entry(Tool::DockerDesktop, true, Some((5, 2)))));
        // Another machine's pipe, or a profile folder that is not a full path: not listed, nothing runs.
        let elsewhere = at(ended(0, DOCKER_LIST, "")).with_var("DOCKER_HOST", "npipe:////elsewhere/pipe/docker_engine");
        assert_eq!(elsewhere.probe(Tool::DockerDesktop), off);
        assert!(elsewhere.asked().is_empty());
        let relative_profile = Recorded::on(System::Windows)
            .with_var("ProgramFiles", FILES)
            .with_var("USERPROFILE", "Users\\someone")
            .with_program(DESKTOP)
            .with_program(DESKTOP_CLI)
            .with_answer(DESKTOP_CLI, &DESKTOP_ARGS, ended(0, DOCKER_LIST, ""));
        assert_eq!(relative_profile.probe(Tool::DockerDesktop), off);
        assert!(relative_profile.asked().is_empty());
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

    /// The one place a program starts is `run_bounded`, by `probe_command`,
    /// after its full-path check and without the cleared environment: the
    /// module's own code (its tests aside) has one process start.
    #[test]
    fn programs_start_in_one_place_after_the_full_path_check() {
        let text = include_str!("tools.rs");
        let code = &text[..text.find("#[cfg(test)]\nmod tests").or_else(|| text.find("#[cfg(test)]\r\nmod tests")).expect("the tests' start")];
        let start = concat!("Command", "::new(");
        assert_eq!(code.matches(start).count(), 1, "one process start");
        let check = code.find("if !program.is_absolute() {").expect("the full-path check");
        assert!(check < code.find(start).expect("the start"));
        assert!(!code.contains(concat!("Command", "::new(\"")), "no program by a bare name");
        assert!(code.contains("command.env_remove(name);"), "the cleared environment");
        assert_eq!(code.matches(".spawn()").count(), 1, "one spawn");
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
