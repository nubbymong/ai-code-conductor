//! What an app may send a holder after `hello.ack` (protocol section 15),
//! checked strictly: an unknown type closes the connection (`unknown-type`),
//! an unknown, missing or repeated field is `bad-field`, a size rule broken is
//! `too-large`. Nothing here runs anything; `serve.rs` acts on what passes.
//!
//! A `term.launch` may also carry `line` and `conpty` (the launch fields for
//! Windows), on Windows only: on macOS and Linux either is `bad-field`. From
//! 2.1.3-beta.24 it may carry `appPid` on every system: the app's own process
//! id, a whole number from 1 to 2^32 - 1 (`serve::AppProcess`). A
//! `term.attach` may carry it too, by the same rule: the process of the app
//! that attaches (the next version after an update, or the app after a crash),
//! which the holder keeps from then on in place of the one before. From
//! 2.1.3-beta.25 a `term.launch` may carry `wayland`, `true` alone, on Linux
//! only (elsewhere `bad-field`): it asks for the holder's private Wayland
//! data-control socket (`wayland.rs`, ADR-032 R4). The holder then sets the
//! child's `WAYLAND_DISPLAY` and `DBUS_SESSION_BUS_ADDRESS` itself, so such a
//! launch whose `env` names either, in any case, is `bad-field`. From
//! 2.1.3-beta.30 (plan step L4.7, ADR-030 D10) a `term.launch` may carry
//! `envBase`, `"own"` alone, on Windows only (elsewhere `bad-field`): the
//! program's environment is then the holder's own with `env` laid over it
//! (`pty::merge_env`), since a Windows host has no login shell to build one.
//! With it, and only with it, `pathFirst`: 1 to `MAX_PATH_FIRST` absolute
//! folders, each with no `;`, `"` or NUL, put in that order in front of the
//! holder's own Path. From 2.1.3-beta.31 (plan step L13.2) a
//! `term.launch` may carry `inbox`, `true` alone, on every system: the
//! session keeps the canvas decisions the app gives it (`inbox.rs`), and a
//! put for a session whose launch did not ask is `bad-field`. From helper
//! 0.7.0 a `term.launch` may carry `conversation`, on every system: which
//! members of the session's hook events name its conversation's files
//! (`conversation.rs`).
//!
//! `hook.event` is allowed only once `hooks` is acked: one hook event of the
//! session, of a kind the session takes, its payload a JSON object of at most
//! 65,280 bytes that names none of its members twice and whose
//! `hook_event_name` is that kind. The kinds a session takes come with its
//! launch (from 2.1.3-beta.18): the plain words its `term.launch` declared in
//! `hookKinds`, or, when it declared none (and before a launch), those the app
//! injects into a Claude Code session. The holder only numbers an event
//! and passes it on.
//!
//! `status.set` is allowed only once `status` is acked (from 2.1.3-beta.18):
//! the session's status line, a JSON object of at most 65,280 bytes that names
//! none of its members twice. The holder only numbers it and passes the
//! newest on.
//!
//! `mcp.open`, `mcp` and `mcp.close` are allowed only once `mcp` is acked
//! (from 2.1.3-beta.10): a tool stream's messages, between a relay
//! (`aicc-helper mcp`) and the app. They carry no `id` and get no reply:
//! exactly their fields, `stream` a whole number from 1 to 2^53 - 1, and an
//! `mcp`'s `message` a JSON object or array of at most `MAX_MCP_TO_HELPER`
//! bytes as compact JSON. Who may send which, and the smaller limit toward
//! the app, are `serve.rs`'s rules: they depend on the connection.
//!
//! `screen.read` and `screen.tail` are allowed only once `screen` is acked
//! (from 2.1.3-beta.12): two read-only requests about the session's screen,
//! `screen.tail` with a `count` of 1 to 200 lines. Whether the connection may
//! ask (a relay may not) is `serve.rs`'s rule.

use crate::json::Value;
use crate::pty::{is_batch_file, is_renamed_by_windows, Conpty, PtySize};

pub const MAX_ARGV_ITEMS: usize = 256;
pub const MAX_ARG_CHARS: usize = 8192;
pub const MAX_CWD_CHARS: usize = 4096;
pub const MAX_ENV_ENTRIES: usize = 1024;
pub const MAX_ENV_NAME_CHARS: usize = 255;
pub const MAX_ENV_VALUE_CHARS: usize = 32767;
/// The longest exact command line (`line`), in UTF-16 units, as Windows
/// counts it: `CreateProcessW` takes at most 32767 with the NUL that ends
/// the line, so 32766 without it. A character outside the Basic Multilingual
/// Plane is two units.
pub const MAX_LINE_UNITS: usize = 32766;
/// The most folders a launch may put in front of Path (`pathFirst`, from
/// 2.1.3-beta.30); each is a folder as long as `cwd` may be.
pub const MAX_PATH_FIRST: usize = 8;
pub const MAX_TERM_CELLS: u64 = 1000;
/// The largest integer a JavaScript number holds exactly: request ids and offsets.
pub const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;
/// The hook events a holder takes when its launch declared none
/// (`hookKinds`), and before a launch: the fifteen the app injects into a
/// Claude Code session (src/main/hooks/session-hooks-writer.ts, MVP_EVENTS).
/// The last six are what Needs you is read from (helper 0.5.0); a holder from
/// before takes the first nine and refuses the others.
pub const HOOK_KINDS: [&str; 15] = ["PreToolUse", "PostToolUse", "Notification", "SessionStart", "Stop", "UserPromptSubmit", "SubagentStart", "SubagentStop", "StopFailure", "PermissionRequest", "PermissionDenied", "PostToolUseFailure", "Elicitation", "ElicitationResult", "Interrupt"];
/// The most hook kinds a launch may declare (`hookKinds`).
pub const MAX_HOOK_KINDS: usize = 16;
/// The longest hook kind, in characters (each an ASCII letter or digit).
pub const MAX_HOOK_KIND_CHARS: usize = 64;
/// The most a hook event's payload may be, as compact JSON: 64 KiB less 256
/// bytes, the room the `event` around it needs (at most 107 bytes with the
/// longest of the app's own kinds, `seq` and `lost`; 153 with a kind a launch
/// declared of 64 characters). So every `event` a holder sends fits the
/// 64 KiB a frame holds once launched, and a `hook.event` over the limit is
/// `too-large`, not a frame over it, after a launch as before.
pub const MAX_HOOK_PAYLOAD: usize = 65_280;
/// The most a status payload may be, as compact JSON: the same as a hook
/// event's, for the same reason (the `status` around it needs at most 52
/// bytes, with the longest `seq`).
pub const MAX_STATUS_PAYLOAD: usize = MAX_HOOK_PAYLOAD;
/// The most a tool message's `message` may be on its way to the app, as
/// compact JSON: 1 MiB less 256 bytes, the room the `mcp` around it needs
/// (at most 48 bytes, with the longest `stream`). So every `mcp` the holder
/// passes on fits the 1 MiB a frame to the app holds.
pub const MAX_MCP_TO_APP: usize = 1_048_320;
/// The most a tool message's `message` may be on its way from the app to a
/// relay, as compact JSON: 16 MiB less 256 bytes (a tool result can carry a
/// screenshot).
pub const MAX_MCP_TO_HELPER: usize = 16_776_960;
/// The most lines a `screen.tail` may ask for: the screen's scrollback.
pub const MAX_TAIL_LINES: u64 = crate::screen::TAIL_MAX as u64;

pub const CODE_UNKNOWN_TYPE: &str = "unknown-type";
pub const CODE_BAD_FIELD: &str = "bad-field";
pub const CODE_TOO_LARGE: &str = "too-large";
pub const CODE_BUSY: &str = "busy";
pub const CODE_NOT_FOUND: &str = "not-found";
pub const CODE_NOT_CONNECTED: &str = "not-connected";
pub const CODE_REPLACED: &str = "replaced";
pub const CODE_TIMEOUT: &str = "timeout";
/// Nobody is signed in at the machine's own desktop, so a picture has no
/// clipboard to go to (a Mac, `picture.rs`; from helper 0.5.0).
pub const CODE_SIGNED_OUT: &str = "signed-out";
/// This session could not be given pictures when it started; its `why` is
/// one of `picture::Why`'s closed words (from helper 0.5.0).
pub const CODE_NO_READER: &str = "no-reader";
/// A picture of a type this session does not take, or bytes that do not begin
/// as the picture's own type does (from helper 0.5.0).
pub const CODE_WRONG_TYPE: &str = "wrong-type";

/// Why a message was refused, as the `error` the holder answers with. `why`
/// is a closed word the app may read besides the code (only `no-reader` has
/// one, `picture::Why`); `text` is for a log and is never shown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Refusal {
    pub code: &'static str,
    pub re: Option<u64>,
    pub text: String,
    pub why: Option<&'static str>,
}

fn refuse<T>(code: &'static str, re: Option<u64>, text: &str) -> Result<T, Refusal> {
    Err(Refusal { code, re, text: text.to_string(), why: None })
}

/// The line a launch declares for the limits reading (`reading`, from helper
/// 0.6.0; `reading.rs`): run only on `reading.run`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReadingLine {
    pub argv: Vec<String>,
    /// The program's environment, as `Launch::env` is the session's.
    pub env: Vec<(String, String)>,
    /// Windows only: the exact command line `argv[0]` is given.
    pub line: Option<String>,
}

/// A launch, checked: `env` is the child's whole environment, unless
/// `own_env` lays it over the holder's own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    pub id: u64,
    pub argv: Vec<String>,
    pub cwd: String,
    pub env: Vec<(String, String)>,
    pub size: PtySize,
    /// Windows only: the exact command line `argv[0]` is given.
    pub line: Option<String>,
    /// Windows only: which ConPTY the terminal runs on.
    pub conpty: Conpty,
    /// The hook kinds the session takes (`hookKinds`); None: the app's own.
    pub hook_kinds: Option<Vec<String>>,
    /// The app's own process id (`appPid`, from 2.1.3-beta.24): a clock
    /// holder does not run out while that process runs
    /// (`serve::AppProcess`). None: not given.
    pub app_pid: Option<u32>,
    /// Linux only: the launch asked for the holder's private Wayland
    /// data-control socket (`wayland`, from 2.1.3-beta.25; `wayland.rs`).
    pub wayland: bool,
    /// Windows only (`envBase` and `pathFirst`, from 2.1.3-beta.30): Some
    /// when the program's environment is the holder's own with `env` over
    /// it, holding the folders to put in front of its Path (empty: none).
    /// None: `env` is the whole environment, as before.
    pub own_env: Option<Vec<String>>,
    /// The launch asked for the session's inbox (`inbox`, from
    /// 2.1.3-beta.31; `inbox.rs`).
    pub inbox: bool,
    /// How the session's assistant reads a picture (`pictures`, from helper
    /// 0.5.0; `picture.rs`), on every system; None: not given.
    pub pictures: Option<crate::picture::Reader>,
    /// The line of the limits reading (`reading`, from helper 0.6.0); None:
    /// not given.
    pub reading: Option<ReadingLine>,
    /// Which members of the session's hook events name its conversation's
    /// files (`conversation`, from helper 0.7.0; `conversation.rs`), on every
    /// system; None: not given, and nothing of them is kept.
    pub conversation: Option<crate::conversation::Word>,
    /// A plain terminal's end (`usualEnd`, from 2.1.3-beta.44): ended as it
    /// ends without the helper (`pty::SpawnOptions::usual_end`).
    pub usual_end: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Request {
    Ping { id: u64 },
    /// An `error` from the app: nothing to answer.
    Error,
    Launch(Launch),
    /// `app_pid`: the attaching app's own process (`appPid`, from
    /// 2.1.3-beta.24); None: not given.
    Attach { id: u64, from: u64, app_pid: Option<u32> },
    Resize { id: u64, size: PtySize },
    Detach { id: u64 },
    End { id: u64 },
    /// One hook event: its kind, and its payload, a JSON object of `bytes`
    /// as compact JSON (measured once, here).
    /// `spent` (from 2.1.3-beta.31, plan step L13.4): the milliseconds the
    /// hook mode had used when it sent the event, its tries at the door
    /// included; it sends it only to a holder that offers `inbox`.
    HookEvent { id: u64, kind: String, payload: Value, bytes: usize, spent: Option<u64> },
    /// A tool stream begins: the sender's number for it.
    McpOpen { stream: u64 },
    /// One JSON-RPC message on a tool stream, a JSON object or array of
    /// `bytes` as compact JSON (measured once, here).
    Mcp { stream: u64, message: Value, bytes: usize },
    /// A tool stream ends.
    McpClose { stream: u64 },
    /// The session's screen now.
    ScreenRead { id: u64 },
    /// The screen's last `count` lines, 1 to `MAX_TAIL_LINES`.
    ScreenTail { id: u64, count: usize },
    /// The session's status line now: a JSON object of `bytes` as compact
    /// JSON (measured once, here).
    StatusSet { id: u64, payload: Value, bytes: usize },
}

/// What a connection's `hello.ack` allowed beyond the core: `local`, the
/// terminal messages; `hooks`, hook events; `mcp`, tool streams; `screen`,
/// screen reads; `status`, the status line (from 2.1.3-beta.18).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Allowed {
    pub local: bool,
    pub hooks: bool,
    pub mcp: bool,
    pub screen: bool,
    pub status: bool,
}

/// The fields of one type: those it must have, and those it may also have.
type Fields = (&'static [&'static str], &'static [&'static str]);

/// The types an app may send once `local` is acked, and their fields.
const LOCAL_TYPES: [(&str, Fields); 5] = [
    ("term.launch", (&["t", "id", "argv", "cwd", "env", "cols", "rows"], &["line", "conpty", "hookKinds", "appPid", "wayland", "envBase", "pathFirst", "inbox", "pictures", "reading", "conversation", "usualEnd"])),
    ("term.attach", (&["t", "id", "from"], &["appPid"])),
    ("term.resize", (&["t", "id", "cols", "rows"], &[])),
    ("term.detach", (&["t", "id"], &[])),
    ("term.end", (&["t", "id"], &[])),
];

/// The types of the frozen core an app may send after the ack.
const CORE_TYPES: [(&str, Fields); 1] = [("ping", (&["t", "id"], &[]))];

/// The types a connection may send once `hooks` is acked.
const HOOK_TYPES: [(&str, Fields); 1] = [("hook.event", (&["t", "id", "kind", "payload"], &["spent"]))];

/// The types a connection may send once `screen` is acked.
const SCREEN_TYPES: [(&str, Fields); 2] = [("screen.read", (&["t", "id"], &[])), ("screen.tail", (&["t", "id", "count"], &[]))];

/// The types a connection may send once `status` is acked.
const STATUS_TYPES: [(&str, Fields); 1] = [("status.set", (&["t", "id", "payload"], &[]))];

/// The tool stream messages a connection may send once `mcp` is acked, and
/// their fields: no `id`, as none gets a reply.
const TOOL_TYPES: [(&str, &[&str]); 3] = [("mcp.open", &["t", "stream"]), ("mcp", &["t", "stream", "message"]), ("mcp.close", &["t", "stream"])];

/// A request id: an even integer (app ids are even, section 9) a JavaScript
/// number holds exactly.
pub(crate) fn request_id(v: &Value) -> Option<u64> {
    let id = v.get("id")?.as_u64()?;
    if id % 2 == 0 && id <= MAX_SAFE_INTEGER {
        Some(id)
    } else {
        None
    }
}

/// True when the object holds every key of `required`, nothing but those
/// and `optional`, and each key once.
pub(crate) fn keys_fit(v: &Value, required: &[&str], optional: &[&str]) -> bool {
    let keys = match v.keys() {
        Some(k) => k,
        None => return false,
    };
    let mut seen: Vec<&str> = Vec::new();
    for k in keys {
        if !(required.contains(&k) || optional.contains(&k)) || seen.contains(&k) {
            return false;
        }
        seen.push(k);
    }
    required.iter().all(|k| seen.contains(k))
}

/// True when the object's keys are exactly `allowed`, each once.
fn exact_keys(v: &Value, allowed: &[&str]) -> bool {
    keys_fit(v, allowed, &[])
}

fn is_absolute(path: &str) -> bool {
    std::path::Path::new(path).is_absolute()
}

fn cells(v: Option<&Value>) -> Option<u16> {
    let n = v?.as_u64()?;
    if (1..=MAX_TERM_CELLS).contains(&n) {
        Some(n as u16)
    } else {
        None
    }
}

fn size(v: &Value, re: Option<u64>) -> Result<PtySize, Refusal> {
    let cols = match cells(v.get("cols")) {
        Some(c) => c,
        None => return refuse(CODE_BAD_FIELD, re, "cols must be a whole number from 1 to 1000"),
    };
    let rows = match cells(v.get("rows")) {
        Some(r) => r,
        None => return refuse(CODE_BAD_FIELD, re, "rows must be a whole number from 1 to 1000"),
    };
    Ok(PtySize { cols, rows })
}

/// The `argv` of a launch (and of its reading): 1 to 256 strings of at most
/// 8192 characters with no NUL, the first an absolute path.
fn argv_of(v: &Value, re: Option<u64>) -> Result<Vec<String>, Refusal> {
    let items = match v.get("argv").and_then(Value::as_array) {
        Some(items) => items,
        None => return refuse(CODE_BAD_FIELD, re, "argv must be an array of strings"),
    };
    if items.is_empty() {
        return refuse(CODE_BAD_FIELD, re, "argv is empty");
    }
    if items.len() > MAX_ARGV_ITEMS {
        return refuse(CODE_TOO_LARGE, re, "argv has more than 256 items");
    }
    let mut argv = Vec::with_capacity(items.len());
    for item in items {
        let s = match item.as_str() {
            Some(s) => s,
            None => return refuse(CODE_BAD_FIELD, re, "argv must be an array of strings"),
        };
        if s.chars().count() > MAX_ARG_CHARS {
            return refuse(CODE_TOO_LARGE, re, "an argument is over 8192 characters");
        }
        if s.contains('\0') {
            return refuse(CODE_BAD_FIELD, re, "an argument holds a NUL character");
        }
        argv.push(s.to_string());
    }
    if !is_absolute(&argv[0]) {
        return refuse(CODE_BAD_FIELD, re, "argv[0] must be an absolute path");
    }
    Ok(argv)
}

/// The `env` of a launch (and of its reading), and its names in capitals.
fn env_of(v: &Value, re: Option<u64>) -> Result<(Vec<(String, String)>, Vec<String>), Refusal> {
    let members = match v.get("env") {
        Some(Value::Obj(members)) => members,
        _ => return refuse(CODE_BAD_FIELD, re, "env must be an object of strings"),
    };
    if members.len() > MAX_ENV_ENTRIES {
        return refuse(CODE_TOO_LARGE, re, "env has more than 1024 entries");
    }
    let mut env: Vec<(String, String)> = Vec::with_capacity(members.len());
    let mut folded: Vec<String> = Vec::with_capacity(members.len());
    for (name, value) in members {
        if name.is_empty() {
            return refuse(CODE_BAD_FIELD, re, "an environment name is empty");
        }
        if name.chars().count() > MAX_ENV_NAME_CHARS {
            return refuse(CODE_TOO_LARGE, re, "an environment name is over 255 characters");
        }
        if name.contains('=') || name.contains('\0') {
            return refuse(CODE_BAD_FIELD, re, "an environment name holds = or NUL");
        }
        let value = match value.as_str() {
            Some(s) => s,
            None => return refuse(CODE_BAD_FIELD, re, "an environment value is not a string"),
        };
        if value.chars().count() > MAX_ENV_VALUE_CHARS {
            return refuse(CODE_TOO_LARGE, re, "an environment value is over 32767 characters");
        }
        if value.contains('\0') {
            return refuse(CODE_BAD_FIELD, re, "an environment value holds a NUL character");
        }
        // Windows reads names without case, so two that differ only in case
        // are one variable there; macOS and Linux have both. A name given
        // twice in one spelling is refused everywhere.
        let key = name.to_uppercase();
        let twice = if cfg!(windows) { folded.contains(&key) } else { env.iter().any(|(n, _)| n == name) };
        if twice {
            return refuse(CODE_BAD_FIELD, re, "an environment name is given twice");
        }
        folded.push(key);
        env.push((name.clone(), value.to_string()));
    }
    Ok((env, folded))
}

/// `reading` (from helper 0.6.0): `argv` and `env`, and on Windows `line`,
/// each by the launch's own rules, and nothing else.
fn parse_reading(v: &Value, re: Option<u64>) -> Result<ReadingLine, Refusal> {
    if !matches!(v, Value::Obj(_)) || !keys_fit(v, &["argv", "env"], &["line"]) {
        return refuse(CODE_BAD_FIELD, re, "reading must be an object of argv and env, with line on Windows if wanted");
    }
    let argv = argv_of(v, re)?;
    let (env, _) = env_of(v, re)?;
    let line = match v.get("line") {
        Some(value) => Some(parse_line(value, &argv, re)?),
        None => None,
    };
    Ok(ReadingLine { argv, env, line })
}

/// Check a `term.launch` (its keys already checked).
pub fn parse_launch(v: &Value, id: u64) -> Result<Launch, Refusal> {
    let re = Some(id);
    let argv = argv_of(v, re)?;

    let cwd = match v.get("cwd").and_then(Value::as_str) {
        Some(s) => s,
        None => return refuse(CODE_BAD_FIELD, re, "cwd must be a string"),
    };
    if cwd.chars().count() > MAX_CWD_CHARS {
        return refuse(CODE_TOO_LARGE, re, "cwd is over 4096 characters");
    }
    if cwd.contains('\0') || !is_absolute(cwd) {
        return refuse(CODE_BAD_FIELD, re, "cwd must be an absolute path with no NUL character");
    }

    let (env, folded) = env_of(v, re)?;

    let size = size(v, re)?;
    let line = match v.get("line") {
        Some(value) => Some(parse_line(value, &argv, re)?),
        None => None,
    };
    let conpty = match v.get("conpty") {
        Some(value) => parse_conpty(value, re)?,
        None => Conpty::System,
    };
    let hook_kinds = match v.get("hookKinds") {
        Some(value) => Some(parse_hook_kinds(value, re)?),
        None => None,
    };
    let app_pid = parse_app_pid(v, re)?;
    let wayland = match v.get("wayland") {
        Some(value) => parse_wayland(value, &folded, re)?,
        None => false,
    };
    let own_env = parse_own_env(v, re)?;
    // `inbox` (from 2.1.3-beta.31): `true` alone, on every system.
    let inbox = match v.get("inbox") {
        None => false,
        Some(Value::Bool(true)) => true,
        Some(_) => return refuse(CODE_BAD_FIELD, re, "inbox must be true, or left out"),
    };
    // `pictures` (from helper 0.5.0): one of three words, on every system.
    let pictures = match v.get("pictures") {
        None => None,
        Some(value) => match value.as_str().and_then(crate::picture::Reader::from_word) {
            Some(reader) => Some(reader),
            None => return refuse(CODE_BAD_FIELD, re, "pictures must be programs, programs-path or clipboard, or left out"),
        },
    };
    // On Linux a clipboard reader is given the session's data-control socket
    // (lane MACP41, stage 5), so the two variables that name it are the
    // holder's to set, as they are for `wayland`. The program readers are
    // given neither, and another system reads the value and ignores it.
    if cfg!(target_os = "linux") && pictures == Some(crate::picture::Reader::Clipboard) && folded.iter().any(|name| WAYLAND_SETS.contains(&name.as_str())) {
        return refuse(CODE_BAD_FIELD, re, "with a clipboard reader, env names neither WAYLAND_DISPLAY nor DBUS_SESSION_BUS_ADDRESS: the holder sets them");
    }
    let reading = match v.get("reading") {
        Some(value) => Some(parse_reading(value, re)?),
        None => None,
    };
    // `conversation` (from helper 0.7.0): an object of its own rules.
    let conversation = match v.get("conversation") {
        None => None,
        Some(value) => match crate::conversation::parse_word(value) {
            Some(word) => Some(word),
            None => return refuse(CODE_BAD_FIELD, re, "conversation must name the members that name its files, or be left out"),
        },
    };
    // `usualEnd` (from 2.1.3-beta.44): `true` alone, on every system.
    let usual_end = match v.get("usualEnd") {
        None => false,
        Some(Value::Bool(true)) => true,
        Some(_) => return refuse(CODE_BAD_FIELD, re, "usualEnd must be true, or left out"),
    };
    Ok(Launch { id, argv, cwd: cwd.to_string(), env, size, line, conpty, hook_kinds, app_pid, wayland, own_env, inbox, pictures, reading, conversation, usual_end })
}

/// `envBase` and `pathFirst` (from 2.1.3-beta.30, plan step L4.7, ADR-030
/// D10): `envBase` is `"own"`, or left out; on Windows only. `pathFirst`
/// comes only with it: 1 to `MAX_PATH_FIRST` absolute folders, each at most
/// `MAX_CWD_CHARS` characters (else `too-large`) and with no `;` (Path's
/// separator: one folder must stay one), no `"` (Path's quote) and no NUL.
/// Some(folders) when the launch is on the holder's own environment, else
/// None.
fn parse_own_env(v: &Value, re: Option<u64>) -> Result<Option<Vec<String>>, Refusal> {
    let first = v.get("pathFirst");
    match v.get("envBase") {
        None if first.is_some() => refuse(CODE_BAD_FIELD, re, "pathFirst comes only with envBase own"),
        None => Ok(None),
        Some(value) => {
            if value.as_str() != Some("own") {
                return refuse(CODE_BAD_FIELD, re, "envBase must be own, or left out");
            }
            if cfg!(not(windows)) {
                return refuse(CODE_BAD_FIELD, re, "envBase is for Windows only");
            }
            match first {
                Some(list) => Ok(Some(parse_path_first(list, re)?)),
                None => Ok(Some(Vec::new())),
            }
        }
    }
}

/// `pathFirst`'s folders, by the rules `parse_own_env` gives.
fn parse_path_first(v: &Value, re: Option<u64>) -> Result<Vec<String>, Refusal> {
    let items = match v.as_array() {
        Some(items) if !items.is_empty() => items,
        _ => return refuse(CODE_BAD_FIELD, re, "pathFirst must be an array of 1 to 8 folders, or left out"),
    };
    if items.len() > MAX_PATH_FIRST {
        return refuse(CODE_TOO_LARGE, re, "pathFirst has more than 8 folders");
    }
    let mut folders = Vec::with_capacity(items.len());
    for item in items {
        let folder = match item.as_str() {
            Some(s) => s,
            None => return refuse(CODE_BAD_FIELD, re, "pathFirst must be an array of strings"),
        };
        if folder.chars().count() > MAX_CWD_CHARS {
            return refuse(CODE_TOO_LARGE, re, "a pathFirst folder is over 4096 characters");
        }
        if folder.contains(['\0', ';', '"']) || !is_absolute(folder) {
            return refuse(CODE_BAD_FIELD, re, "a pathFirst folder must be an absolute path with no ; \" or NUL character");
        }
        folders.push(folder.to_string());
    }
    Ok(folders)
}

/// The variables the holder sets itself for a launch that asks for its
/// data-control socket, as the environment check folds names.
const WAYLAND_SETS: [&str; 2] = ["WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS"];

/// `wayland` (from 2.1.3-beta.25): `true` alone, on Linux only, and then the
/// launch's environment (`folded`, its names upper-cased) names neither
/// variable the holder sets for it.
fn parse_wayland(v: &Value, folded: &[String], re: Option<u64>) -> Result<bool, Refusal> {
    if v.as_bool() != Some(true) {
        return refuse(CODE_BAD_FIELD, re, "wayland must be true, or left out");
    }
    if cfg!(not(target_os = "linux")) {
        return refuse(CODE_BAD_FIELD, re, "wayland is for Linux only");
    }
    if folded.iter().any(|name| WAYLAND_SETS.contains(&name.as_str())) {
        return refuse(CODE_BAD_FIELD, re, "with wayland, env names neither WAYLAND_DISPLAY nor DBUS_SESSION_BUS_ADDRESS: the holder sets them");
    }
    Ok(true)
}

/// A launch's or an attach's `appPid` (from 2.1.3-beta.24): a whole number
/// from 1 to 2^32 - 1, else `bad-field`; None when it is not given.
fn parse_app_pid(v: &Value, re: Option<u64>) -> Result<Option<u32>, Refusal> {
    match v.get("appPid") {
        Some(value) => match value.as_u64() {
            Some(pid) if (1..=u64::from(u32::MAX)).contains(&pid) => Ok(Some(pid as u32)),
            _ => refuse(CODE_BAD_FIELD, re, "appPid must be a whole number from 1 to 4294967295"),
        },
        None => Ok(None),
    }
}

/// A hook kind's shape: one plain word, 1 to `MAX_HOOK_KIND_CHARS` ASCII
/// letters or digits. The hook mode sends only a kind of this shape, and a
/// launch declares only such kinds; which kinds a session takes is its
/// holder's to decide (`takes_kind`).
pub fn plain_word(s: &str) -> bool {
    !s.is_empty() && s.len() <= MAX_HOOK_KIND_CHARS && s.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// True when a session takes hook events of `kind`: one of those its launch
/// declared (`declared`), or, when it declared none (None, and before a
/// launch), one of the app's own (`HOOK_KINDS`).
pub fn takes_kind(declared: Option<&[String]>, kind: &str) -> bool {
    match declared {
        Some(kinds) => kinds.iter().any(|k| k == kind),
        None => HOOK_KINDS.contains(&kind),
    }
}

/// `hookKinds`: the hook kinds the session takes, an array of at most
/// `MAX_HOOK_KINDS` plain words (`plain_word`), none given twice. An empty
/// array is a session that takes no hook event. More words, or a longer
/// word, is `too-large`; anything else that breaks the shape is `bad-field`.
fn parse_hook_kinds(v: &Value, re: Option<u64>) -> Result<Vec<String>, Refusal> {
    let items = match v.as_array() {
        Some(items) => items,
        None => return refuse(CODE_BAD_FIELD, re, "hookKinds must be an array of plain words"),
    };
    if items.len() > MAX_HOOK_KINDS {
        return refuse(CODE_TOO_LARGE, re, "hookKinds has more than 16 words");
    }
    let mut kinds: Vec<String> = Vec::with_capacity(items.len());
    for item in items {
        let kind = match item.as_str() {
            Some(k) => k,
            None => return refuse(CODE_BAD_FIELD, re, "hookKinds must be an array of plain words"),
        };
        if kind.chars().count() > MAX_HOOK_KIND_CHARS {
            return refuse(CODE_TOO_LARGE, re, "a hook kind is over 64 characters");
        }
        if !plain_word(kind) {
            return refuse(CODE_BAD_FIELD, re, "a hook kind must be 1 to 64 ASCII letters or digits");
        }
        if kinds.iter().any(|k| k == kind) {
            return refuse(CODE_BAD_FIELD, re, "a hook kind is given twice");
        }
        kinds.push(kind.to_string());
    }
    Ok(kinds)
}

/// `line`: the exact command line the program reads (`CreateProcessW`'s
/// `lpCommandLine`), for a program that reads its line in a way no argument
/// list can say (cmd.exe running a .cmd file). `CreateProcessW` starts the
/// program at `argv[0]` by that exact path, so `argv` then holds it alone.
/// A command interpreter runs what its line says, so the line gives nothing
/// `argv` could not; a batch file is refused, since Windows would start
/// cmd.exe for it and cmd.exe would read the line as commands. So that the
/// name checked is the name Windows opens, a name with a part of dots and
/// spaces alone (such as `.` or `..`) or a trailing separator is refused
/// first: Windows resolves those before it opens the file.
fn parse_line(v: &Value, argv: &[String], re: Option<u64>) -> Result<String, Refusal> {
    let line = match v.as_str() {
        Some(s) => s,
        None => return refuse(CODE_BAD_FIELD, re, "line must be a string"),
    };
    if cfg!(not(windows)) {
        return refuse(CODE_BAD_FIELD, re, "line is for Windows only");
    }
    if line.encode_utf16().count() > MAX_LINE_UNITS {
        return refuse(CODE_TOO_LARGE, re, "line is over 32766 UTF-16 units");
    }
    if line.contains('\0') {
        return refuse(CODE_BAD_FIELD, re, "line holds a NUL character");
    }
    if line.is_empty() {
        return refuse(CODE_BAD_FIELD, re, "line is empty");
    }
    if argv.len() != 1 {
        return refuse(CODE_BAD_FIELD, re, "with line, argv holds the program alone");
    }
    if is_renamed_by_windows(&argv[0]) {
        return refuse(CODE_BAD_FIELD, re, "line is never given to a program named with a part of dots alone or a trailing separator, which Windows opens by another name");
    }
    if is_batch_file(&argv[0]) {
        return refuse(CODE_BAD_FIELD, re, "line is never given to a batch file, which Windows runs through cmd.exe");
    }
    Ok(line.to_string())
}

/// `conpty`: "bundled", or absent for the system ConPTY.
fn parse_conpty(v: &Value, re: Option<u64>) -> Result<Conpty, Refusal> {
    if v.as_str() != Some("bundled") {
        return refuse(CODE_BAD_FIELD, re, "conpty must be bundled, or left out");
    }
    if cfg!(not(windows)) {
        return refuse(CODE_BAD_FIELD, re, "the bundled ConPTY is for Windows only");
    }
    Ok(Conpty::Bundled)
}

/// True when an object names one of its own members twice (members further
/// in are not looked at). json.rs keeps both and `get` finds the first;
/// JavaScript's JSON.parse keeps the last; so the helper and the app would
/// read such a value apart.
pub fn repeats_a_name(v: &Value) -> bool {
    match v {
        Value::Obj(members) => {
            let mut seen = std::collections::HashSet::with_capacity(members.len());
            members.iter().any(|(name, _)| !seen.insert(name.as_str()))
        }
        _ => false,
    }
}

/// Check a `hook.event` (its keys already checked): `kind` a kind the session
/// takes (`takes_kind`, with what its launch declared), `payload` an object
/// of at most `MAX_HOOK_PAYLOAD` bytes as compact JSON, naming none of its
/// members twice, whose `hook_event_name` is `kind`.
fn parse_hook_event(v: &Value, id: u64, declared: Option<&[String]>) -> Result<Request, Refusal> {
    let re = Some(id);
    let kind = match v.get("kind").and_then(Value::as_str) {
        Some(k) if plain_word(k) && takes_kind(declared, k) => k.to_string(),
        _ => return refuse(CODE_BAD_FIELD, re, "kind must be a hook event this session takes: one its launch declared, or one of those the app injects when it declared none"),
    };
    let payload = match v.get("payload") {
        Some(p) if matches!(p, Value::Obj(_)) => p,
        _ => return refuse(CODE_BAD_FIELD, re, "payload must be a JSON object"),
    };
    let bytes = payload.to_json().len();
    if bytes > MAX_HOOK_PAYLOAD {
        return refuse(CODE_TOO_LARGE, re, "payload is over 65280 bytes as JSON");
    }
    if repeats_a_name(payload) {
        return refuse(CODE_BAD_FIELD, re, "payload names a member twice");
    }
    if payload.get("hook_event_name").and_then(Value::as_str) != Some(kind.as_str()) {
        return refuse(CODE_BAD_FIELD, re, "payload.hook_event_name must be the event's kind");
    }
    // `spent` (from 2.1.3-beta.31): a whole number up to 2^53 - 1, or left out.
    let spent = match v.get("spent") {
        None => None,
        Some(s) => match s.as_u64() {
            Some(ms) if ms <= MAX_SAFE_INTEGER => Some(ms),
            _ => return refuse(CODE_BAD_FIELD, re, "spent must be a whole number of milliseconds up to 2^53 - 1"),
        },
    };
    Ok(Request::HookEvent { id, kind, payload: payload.clone(), bytes, spent })
}

/// Check a `status.set` (its keys already checked): `payload` an object of
/// at most `MAX_STATUS_PAYLOAD` bytes as compact JSON, naming none of its
/// members twice. Nothing else in it is the holder's to judge.
fn parse_status_set(v: &Value, id: u64) -> Result<Request, Refusal> {
    let re = Some(id);
    let payload = match v.get("payload") {
        Some(p) if matches!(p, Value::Obj(_)) => p,
        _ => return refuse(CODE_BAD_FIELD, re, "payload must be a JSON object"),
    };
    let bytes = payload.to_json().len();
    if bytes > MAX_STATUS_PAYLOAD {
        return refuse(CODE_TOO_LARGE, re, "payload is over 65280 bytes as JSON");
    }
    if repeats_a_name(payload) {
        return refuse(CODE_BAD_FIELD, re, "payload names a member twice");
    }
    Ok(Request::StatusSet { id, payload: payload.clone(), bytes })
}

/// Check a tool stream message of type `t`: exactly `fields`, `stream` a
/// whole number from 1 to 2^53 - 1, and for `mcp` a `message` that is a JSON
/// object or array of at most `MAX_MCP_TO_HELPER` bytes as compact JSON. Its
/// refusals carry no `re`: the message has no `id`.
fn parse_tool(v: &Value, t: &str, fields: &[&str]) -> Result<Request, Refusal> {
    if !exact_keys(v, fields) {
        return refuse(CODE_BAD_FIELD, None, "a field is unknown, missing or given twice");
    }
    let stream = match v.get("stream").and_then(Value::as_u64) {
        Some(s) if (1..=MAX_SAFE_INTEGER).contains(&s) => s,
        _ => return refuse(CODE_BAD_FIELD, None, "stream must be a whole number from 1 to 2^53 - 1"),
    };
    match t {
        "mcp.open" => Ok(Request::McpOpen { stream }),
        "mcp.close" => Ok(Request::McpClose { stream }),
        _ => {
            let message = match v.get("message") {
                Some(m) if matches!(m, Value::Obj(_) | Value::Arr(_)) => m,
                _ => return refuse(CODE_BAD_FIELD, None, "message must be a JSON object or array"),
            };
            let bytes = message.to_json().len();
            if bytes > MAX_MCP_TO_HELPER {
                return refuse(CODE_TOO_LARGE, None, "message is over 16776960 bytes as JSON");
            }
            Ok(Request::Mcp { stream, message: message.clone(), bytes })
        }
    }
}

/// Check one control message, allowed what the connection's ack allowed, as
/// a holder whose launch declared no hook kinds reads it (and one not yet
/// launched): a `hook.event` of one of the app's own kinds.
pub fn parse_allowed(v: &Value, allowed: Allowed) -> Result<Request, Refusal> {
    parse_in_session(v, allowed, None)
}

/// Check one control message, allowed what the connection's ack allowed, in
/// a session whose launch declared the hook kinds `declared` (None: it
/// declared none, or nothing is launched yet).
pub fn parse_in_session(v: &Value, allowed: Allowed, declared: Option<&[String]>) -> Result<Request, Refusal> {
    if v.keys().is_none() {
        return refuse(CODE_BAD_FIELD, None, "a control message must be a JSON object");
    }
    let t = match v.get("t").and_then(Value::as_str) {
        Some(t) => t,
        None => return refuse(CODE_BAD_FIELD, None, "t is missing or not a string"),
    };
    if t == "error" {
        return parse_error(v);
    }
    let mut fields: Option<Fields> = CORE_TYPES.iter().find(|(name, _)| *name == t).map(|(_, f)| *f);
    if fields.is_none() && allowed.local {
        fields = LOCAL_TYPES.iter().find(|(name, _)| *name == t).map(|(_, f)| *f);
    }
    if fields.is_none() && allowed.hooks {
        fields = HOOK_TYPES.iter().find(|(name, _)| *name == t).map(|(_, f)| *f);
    }
    if fields.is_none() && allowed.screen {
        fields = SCREEN_TYPES.iter().find(|(name, _)| *name == t).map(|(_, f)| *f);
    }
    if fields.is_none() && allowed.status {
        fields = STATUS_TYPES.iter().find(|(name, _)| *name == t).map(|(_, f)| *f);
    }
    if fields.is_none() && allowed.mcp {
        if let Some((_, tool_fields)) = TOOL_TYPES.iter().find(|(name, _)| *name == t) {
            return parse_tool(v, t, tool_fields);
        }
    }
    let (required, optional) = match fields {
        Some(f) => f,
        None => return refuse(CODE_UNKNOWN_TYPE, None, "a type this connection does not allow"),
    };
    let id = match request_id(v) {
        Some(id) => id,
        None => return refuse(CODE_BAD_FIELD, None, "id must be an even whole number up to 2^53 - 1"),
    };
    let re = Some(id);
    if !keys_fit(v, required, optional) {
        return refuse(CODE_BAD_FIELD, re, "a field is unknown, missing or given twice");
    }
    match t {
        "ping" => Ok(Request::Ping { id }),
        "term.launch" => parse_launch(v, id).map(Request::Launch),
        "term.attach" => match v.get("from").and_then(Value::as_u64) {
            Some(from) if from <= MAX_SAFE_INTEGER => Ok(Request::Attach { id, from, app_pid: parse_app_pid(v, re)? }),
            _ => refuse(CODE_BAD_FIELD, re, "from must be a whole number up to 2^53 - 1"),
        },
        "term.resize" => Ok(Request::Resize { id, size: size(v, re)? }),
        "term.detach" => Ok(Request::Detach { id }),
        "term.end" => Ok(Request::End { id }),
        "hook.event" => parse_hook_event(v, id, declared),
        "status.set" => parse_status_set(v, id),
        "screen.read" => Ok(Request::ScreenRead { id }),
        "screen.tail" => match v.get("count").and_then(Value::as_u64) {
            Some(count) if (1..=MAX_TAIL_LINES).contains(&count) => Ok(Request::ScreenTail { id, count: count as usize }),
            _ => refuse(CODE_BAD_FIELD, re, "count must be a whole number from 1 to 200"),
        },
        _ => refuse(CODE_UNKNOWN_TYPE, None, "a type this connection does not allow"),
    }
}

/// Check a request that holds its type and its id and nothing else
/// (`health.read`, `usage.read`, `hook.listen`): exactly `t` and an even `id`,
/// each once; its id. Which connections may send which is the holder's rule.
pub fn parse_id_only(v: &Value) -> Result<u64, Refusal> {
    let id = match request_id(v) {
        Some(id) => id,
        None => return refuse(CODE_BAD_FIELD, None, "id must be an even whole number up to 2^53 - 1"),
    };
    if !keys_fit(v, &["t", "id"], &[]) {
        return refuse(CODE_BAD_FIELD, Some(id), "a field is unknown, missing or given twice");
    }
    Ok(id)
}

/// An `error` from the app: `{t, re?, code, text}`, read only to be dropped.
fn parse_error(v: &Value) -> Result<Request, Refusal> {
    let with_re = v.get("re").is_some();
    let fields: &[&str] = if with_re { &["t", "re", "code", "text"] } else { &["t", "code", "text"] };
    let ok = exact_keys(v, fields)
        && v.get("code").and_then(Value::as_str).map_or(false, |c| !c.is_empty() && c.len() <= 32)
        && v.get("text").and_then(Value::as_str).map_or(false, |t| t.chars().count() <= crate::hello::MAX_ERROR_TEXT_CHARS)
        && (!with_re || v.get("re").and_then(Value::as_u64).is_some());
    if ok {
        Ok(Request::Error)
    } else {
        refuse(CODE_BAD_FIELD, None, "an error message breaks its schema")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    /// A message read on a connection that acked `local` or not, and not
    /// `hooks`.
    fn parse(v: &Value, local: bool) -> Result<Request, Refusal> {
        parse_allowed(v, Allowed { local, hooks: false, mcp: false, screen: false, status: false })
    }

    fn parsed(text: &str) -> Result<Request, Refusal> {
        parse(&json::parse(text.as_bytes()).unwrap(), true)
    }

    fn code(text: &str) -> &'static str {
        parsed(text).unwrap_err().code
    }

    #[cfg(unix)]
    const PROGRAM: &str = "/usr/bin/env";
    #[cfg(windows)]
    const PROGRAM: &str = "C:\\\\Windows\\\\System32\\\\cmd.exe";
    #[cfg(unix)]
    const FOLDER: &str = "/tmp";
    #[cfg(windows)]
    const FOLDER: &str = "C:\\\\Windows";

    fn launch(argv: &str, env: &str) -> String {
        format!("{{\"t\":\"term.launch\",\"id\":2,\"argv\":{argv},\"cwd\":\"{FOLDER}\",\"env\":{env},\"cols\":80,\"rows\":24}}")
    }

    #[test]
    fn a_good_launch_reads_with_its_whole_environment() {
        let text = launch(&format!("[\"{PROGRAM}\",\"-x\"]"), "{\"A\":\"1\",\"PATH\":\"/bin\"}");
        match parsed(&text).unwrap() {
            Request::Launch(l) => {
                assert_eq!(l.id, 2);
                assert_eq!(l.argv.len(), 2);
                assert_eq!(l.env, vec![("A".to_string(), "1".to_string()), ("PATH".to_string(), "/bin".to_string())]);
                assert_eq!(l.size, PtySize { cols: 80, rows: 24 });
                // Without the Windows fields: its argument list, on the system ConPTY.
                assert_eq!((l.line, l.conpty), (None, Conpty::System));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn launches_that_break_a_rule_are_refused_with_the_right_code() {
        let p = format!("[\"{PROGRAM}\"]");
        assert_eq!(code(&launch("[\"relative\"]", "{}")), CODE_BAD_FIELD);
        assert_eq!(code(&launch("[]", "{}")), CODE_BAD_FIELD);
        assert_eq!(code(&launch("[1]", "{}")), CODE_BAD_FIELD);
        let many = format!("[\"{PROGRAM}\"{}]", ",\"a\"".repeat(256));
        assert_eq!(code(&launch(&many, "{}")), CODE_TOO_LARGE);
        let long = format!("[\"{PROGRAM}\",\"{}\"]", "a".repeat(8193));
        assert_eq!(code(&launch(&long, "{}")), CODE_TOO_LARGE);
        assert_eq!(code(&launch(&format!("[\"{PROGRAM}\",\"a\\u0000b\"]"), "{}")), CODE_BAD_FIELD);
        assert_eq!(code(&launch(&p, "{\"A=B\":\"x\"}")), CODE_BAD_FIELD);
        assert_eq!(code(&launch(&p, "{\"\":\"x\"}")), CODE_BAD_FIELD);
        assert_eq!(code(&launch(&p, "{\"A\":1}")), CODE_BAD_FIELD);
        // Two names that differ only in case are one variable on Windows alone.
        assert_eq!(code_or_ok(&launch(&p, "{\"Path\":\"a\",\"PATH\":\"b\"}")), cfg!(windows).then_some(CODE_BAD_FIELD));
        assert_eq!(code(&launch(&p, "{\"A\":\"a\",\"A\":\"b\"}")), CODE_BAD_FIELD, "a repeated JSON key");
        assert_eq!(code(&launch(&p, "[]")), CODE_BAD_FIELD);
        let text = launch(&p, "{}").replace("\"cols\":80", "\"cols\":0");
        assert_eq!(code(&text), CODE_BAD_FIELD);
        let text = launch(&p, "{}").replace("\"rows\":24", "\"rows\":1001");
        assert_eq!(code(&text), CODE_BAD_FIELD);
        let text = launch(&p, "{}").replace(&format!("\"cwd\":\"{FOLDER}\""), "\"cwd\":\"relative\"");
        assert_eq!(code(&text), CODE_BAD_FIELD);
        let text = launch(&p, "{}").replace("\"rows\":24", "\"rows\":24,\"extra\":1");
        assert_eq!(code(&text), CODE_BAD_FIELD);
    }

    /// A launch with `more` (one or more `"key":value` members) after `rows`.
    fn launch_with(argv: &str, more: &str) -> String {
        launch(argv, "{}").replace("\"rows\":24", &format!("\"rows\":24,{more}"))
    }

    /// `appPid` (2.1.3-beta.24): the app's own process id, on every system,
    /// a whole number from 1 to 2^32 - 1; a launch without it names none.
    #[test]
    fn the_apps_process_id_reads_on_every_system_and_one_out_of_range_is_refused() {
        let p = format!("[\"{PROGRAM}\"]");
        let app = |text: &str| match parsed(text).unwrap() {
            Request::Launch(l) => l.app_pid,
            other => panic!("{other:?}"),
        };
        assert_eq!(app(&launch(&p, "{}")), None, "a launch without it");
        assert_eq!(app(&launch_with(&p, "\"appPid\":4242")), Some(4242));
        assert_eq!(app(&launch_with(&p, "\"appPid\":1")), Some(1));
        assert_eq!(app(&launch_with(&p, "\"appPid\":4294967295")), Some(u32::MAX));
        for bad in ["0", "4294967296", "-1", "1.5", "1e3", "\"4242\"", "null", "true", "[4242]"] {
            assert_eq!(code(&launch_with(&p, &format!("\"appPid\":{bad}"))), CODE_BAD_FIELD, "appPid {bad}");
        }
        assert_eq!(code(&launch_with(&p, "\"appPid\":1,\"appPid\":2")), CODE_BAD_FIELD, "given twice");
    }

    /// `appPid` on an attach (2.1.3-beta.24):
    /// the attaching app's own process, by the launch's
    /// rule; an attach without it names none, and it is the only field an
    /// attach may add.
    #[test]
    fn an_attach_may_name_the_apps_process_by_the_launchs_rule() {
        let attach = |more: &str| format!("{{\"t\":\"term.attach\",\"id\":6,\"from\":10{more}}}");
        assert_eq!(parsed(&attach("")).unwrap(), Request::Attach { id: 6, from: 10, app_pid: None });
        assert_eq!(parsed(&attach(",\"appPid\":4242")).unwrap(), Request::Attach { id: 6, from: 10, app_pid: Some(4242) });
        assert_eq!(parsed(&attach(",\"appPid\":4294967295")).unwrap(), Request::Attach { id: 6, from: 10, app_pid: Some(u32::MAX) });
        for bad in ["0", "4294967296", "-1", "1.5", "\"4242\"", "null"] {
            assert_eq!(code(&attach(&format!(",\"appPid\":{bad}"))), CODE_BAD_FIELD, "appPid {bad}");
        }
        assert_eq!(code(&attach(",\"appPid\":1,\"appPid\":2")), CODE_BAD_FIELD, "given twice");
        assert_eq!(code(&attach(",\"hookKinds\":[]")), CODE_BAD_FIELD, "a launch's other field");
        assert_eq!(code(&attach(",\"wayland\":true")), CODE_BAD_FIELD, "a launch's other field");
    }

    /// `wayland` (2.1.3-beta.25, ADR-032 R4): a launch on Linux may ask for
    /// the holder's private data-control socket, with `true` and nothing
    /// else. The holder then sets the child's WAYLAND_DISPLAY and its
    /// session bus address itself, so a launch that asks may not name either
    /// (in any case); one that does not ask may. On macOS and Windows the
    /// field is refused, as the Windows fields are on Linux.
    #[test]
    fn the_data_control_socket_is_asked_for_with_true_on_linux_only() {
        let p = format!("[\"{PROGRAM}\"]");
        let asked = |text: &str| match parsed(text).unwrap() {
            Request::Launch(l) => l.wayland,
            other => panic!("{other:?}"),
        };
        let with_env = |env: &str, more: &str| launch(&p, env).replace("\"rows\":24", &format!("\"rows\":24{more}"));
        assert!(!asked(&launch(&p, "{}")), "a launch without it asks for nothing");
        if cfg!(target_os = "linux") {
            assert!(asked(&launch_with(&p, "\"wayland\":true")));
            for taken in ["WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "wayland_display", "Dbus_Session_Bus_Address"] {
                let text = with_env(&format!("{{\"{taken}\":\"x\"}}"), ",\"wayland\":true");
                assert_eq!(code(&text), CODE_BAD_FIELD, "{taken} named beside wayland");
                // Without the field the launch's environment is its own, as before.
                assert!(!asked(&with_env(&format!("{{\"{taken}\":\"x\"}}"), "")), "{taken} without wayland");
            }
        } else {
            assert_eq!(code(&launch_with(&p, "\"wayland\":true")), CODE_BAD_FIELD, "wayland off Linux");
        }
        for bad in ["false", "1", "\"true\"", "null", "{}", "[]"] {
            assert_eq!(code(&launch_with(&p, &format!("\"wayland\":{bad}"))), CODE_BAD_FIELD, "wayland {bad}");
        }
        assert_eq!(code(&launch_with(&p, "\"wayland\":true,\"wayland\":true")), CODE_BAD_FIELD, "given twice");
    }

    /// `pictures` (lane MACP41, stage 5): on Linux a launch whose assistant
    /// reads the system's clipboard itself (`clipboard`) is given the same
    /// data-control socket as one that asks for `wayland`, and the two
    /// variables are the holder's to set, so such a launch may not name
    /// either (in any case). The two program readers never get them, so a
    /// launch with those may name them, as it may with no reader at all; and
    /// on any other system the value is read and ignored.
    #[test]
    fn a_clipboard_reader_on_linux_may_not_name_the_variables_the_holder_sets() {
        let p = format!("[\"{PROGRAM}\"]");
        let with_env = |env: &str, more: &str| launch(&p, env).replace("\"rows\":24", &format!("\"rows\":24{more}"));
        for taken in ["WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "wayland_display", "Dbus_Session_Bus_Address"] {
            let env = format!("{{\"{taken}\":\"x\"}}");
            let clipboard = code_or_ok(&with_env(&env, ",\"pictures\":\"clipboard\""));
            if cfg!(target_os = "linux") {
                assert_eq!(clipboard, Some(CODE_BAD_FIELD), "{taken} named beside a clipboard reader");
            } else {
                assert_eq!(clipboard, None, "{taken} beside a clipboard reader off Linux");
            }
            for reader in ["programs", "programs-path"] {
                assert_eq!(code_or_ok(&with_env(&env, &format!(",\"pictures\":\"{reader}\""))), None, "{taken} beside {reader}");
            }
            assert_eq!(code_or_ok(&with_env(&env, "")), None, "{taken} with no reader");
        }
        // Beside both, the same refusal, once.
        if cfg!(target_os = "linux") {
            assert_eq!(code_or_ok(&with_env("{\"WAYLAND_DISPLAY\":\"x\"}", ",\"pictures\":\"clipboard\",\"wayland\":true")), Some(CODE_BAD_FIELD));
            assert_eq!(code_or_ok(&with_env("{\"PATH\":\"/usr/bin\"}", ",\"pictures\":\"clipboard\",\"wayland\":true")), None, "an environment that names neither");
        }
    }

    /// The code a launch text is refused with, or None when it reads.
    fn code_or_ok(text: &str) -> Option<&'static str> {
        match parsed(text) {
            Ok(_) => None,
            Err(refusal) => Some(refusal.code),
        }
    }

    /// `inbox` (2.1.3-beta.31): a launch asks for the
    /// session's inbox with `true` and nothing else, on every system; an
    /// attach may not carry it.
    #[test]
    fn the_inbox_is_asked_for_with_true_on_every_system() {
        let p = format!("[\"{PROGRAM}\"]");
        let asked = |text: &str| match parsed(text).unwrap() {
            Request::Launch(l) => l.inbox,
            other => panic!("{other:?}"),
        };
        assert!(!asked(&launch(&p, "{}")), "a launch without it asks for nothing");
        assert!(asked(&launch_with(&p, "\"inbox\":true")));
        for bad in ["false", "1", "\"true\"", "null", "{}", "[]"] {
            assert_eq!(code(&launch_with(&p, &format!("\"inbox\":{bad}"))), CODE_BAD_FIELD, "inbox {bad}");
        }
        assert_eq!(code(&launch_with(&p, "\"inbox\":true,\"inbox\":true")), CODE_BAD_FIELD, "given twice");
        assert_eq!(code("{\"t\":\"term.attach\",\"id\":6,\"from\":10,\"inbox\":true}"), CODE_BAD_FIELD, "a launch's field on an attach");
    }

    #[test]
    fn an_exact_command_line_and_the_bundled_conpty_are_for_windows_only() {
        let p = format!("[\"{PROGRAM}\"]");
        let line = launch_with(&p, &format!("\"line\":\"{PROGRAM} /d /s /c echo hi\""));
        let bundled = launch_with(&p, "\"conpty\":\"bundled\"");
        let both = launch_with(&p, &format!("\"conpty\":\"bundled\",\"line\":\"{PROGRAM} /c ver\""));
        if cfg!(windows) {
            for text in [&line, &bundled, &both] {
                assert!(parsed(text).is_ok(), "refused on Windows: {text} ({:?})", parsed(text));
            }
            let fields = |text: &str| match parsed(text).unwrap() {
                Request::Launch(l) => (l.line, l.conpty, l.argv.len()),
                other => panic!("{other:?}"),
            };
            // PROGRAM is JSON text here; read, it has single backslashes.
            let program = PROGRAM.replace("\\\\", "\\");
            assert_eq!(fields(&line), (Some(format!("{program} /d /s /c echo hi")), Conpty::System, 1));
            assert_eq!(fields(&bundled), (None, Conpty::Bundled, 1));
            assert_eq!(fields(&both), (Some(format!("{program} /c ver")), Conpty::Bundled, 1));
        } else {
            for text in [&line, &bundled, &both] {
                assert_eq!(code(text), CODE_BAD_FIELD, "{text}");
            }
        }
        // Not the bundled one, or not a string: refused on every OS.
        for other in ["\"system\"", "\"BUNDLED\"", "\"\"", "true", "null", "1"] {
            assert_eq!(code(&launch_with(&p, &format!("\"conpty\":{other}"))), CODE_BAD_FIELD, "conpty {other}");
        }
        for other in ["1", "null", "true", "[\"a\"]", "{}"] {
            assert_eq!(code(&launch_with(&p, &format!("\"line\":{other}"))), CODE_BAD_FIELD, "line {other}");
        }
    }

    /// `envBase` and `pathFirst` (2.1.3-beta.30, plan step L4.7): a launch on
    /// the holder's own environment, with folders in front of its Path, on
    /// Windows only; `pathFirst` only with `envBase`.
    #[test]
    fn the_holders_own_environment_and_folders_first_on_path_are_for_windows_only() {
        let p = format!("[\"{PROGRAM}\"]");
        let own_env = |text: &str| match parsed(text).unwrap() {
            Request::Launch(l) => l.own_env,
            other => panic!("{other:?}"),
        };
        // JSON text: C:\a and \\server\share\b once read.
        let own = launch_with(&p, r#""envBase":"own""#);
        let with_folders = launch_with(&p, r#""envBase":"own","pathFirst":["C:\\a","\\\\server\\share\\b"]"#);
        let first = |list: &str| launch_with(&p, &format!("\"envBase\":\"own\",\"pathFirst\":{list}"));
        let folders = |n: usize| format!("[{}]", (0..n).map(|i| format!("\"C:\\\\f{i}\"")).collect::<Vec<_>>().join(","));
        let nine = first(&folders(9));
        if cfg!(windows) {
            assert_eq!(own_env(&launch(&p, "{}")), None, "without envBase, env is the whole environment as before");
            assert_eq!(own_env(&own), Some(Vec::new()));
            assert_eq!(own_env(&with_folders), Some(vec!["C:\\a".to_string(), "\\\\server\\share\\b".to_string()]));
            assert_eq!(own_env(&first(&folders(8))).map(|f| f.len()), Some(8));
            assert_eq!(code(&nine), CODE_TOO_LARGE, "nine folders");
            // C:\ and n letters: 4096 characters at most.
            let long = |n: usize| format!("[\"C:\\\\{}\"]", "a".repeat(n));
            assert!(parsed(&first(&long(4093))).is_ok(), "a folder of 4096 characters refused");
            assert_eq!(code(&first(&long(4094))), CODE_TOO_LARGE, "a folder of 4097 characters");
        } else {
            for text in [&own, &with_folders, &nine] {
                assert_eq!(code(text), CODE_BAD_FIELD, "{text}");
            }
        }
        // Refused on every OS: on Windows by pathFirst's own rules, elsewhere
        // for envBase. Not a list of folders; a relative folder, a drive
        // alone or one from the drive's root; a ; that would make two
        // folders; a quote; a NUL.
        for bad in ["[]", r#""C:\\a""#, "[1]", "null", "{}", r#"["relative"]"#, r#"["C:"]"#, r#"["\\a"]"#, r#"["C:\\a;C:\\b"]"#, r#"["C:\\a\"b"]"#, r#"["C:\\a\u0000"]"#] {
            assert_eq!(code(&first(bad)), CODE_BAD_FIELD, "pathFirst {bad}");
        }
        for other in ["\"Own\"", "\"\"", "\"base\"", "true", "null", "1", "[\"own\"]"] {
            assert_eq!(code(&launch_with(&p, &format!("\"envBase\":{other}"))), CODE_BAD_FIELD, "envBase {other}");
        }
        assert_eq!(code(&launch_with(&p, r#""pathFirst":["C:\\a"]"#)), CODE_BAD_FIELD, "pathFirst without envBase");
        assert_eq!(code(&launch_with(&p, r#""envBase":"own","envBase":"own""#)), CODE_BAD_FIELD, "envBase given twice");
        assert_eq!(code(&launch_with(&p, r#""envBase":"own","pathFirst":["C:\\a"],"pathFirst":["C:\\a"]"#)), CODE_BAD_FIELD, "pathFirst given twice");
    }

    #[cfg(windows)]
    #[test]
    fn an_exact_command_line_is_held_to_its_limits() {
        let p = format!("[\"{PROGRAM}\"]");
        let with_line = |line: &str| launch_with(&p, &format!("\"line\":\"{line}\""));
        // The longest CreateProcessW takes, and one past it: 32767 UTF-16
        // units with the NUL that ends the line, so 32766 without. Counted in
        // UTF-16 units, as Windows counts them, not in characters: a
        // character outside the Basic Multilingual Plane is two.
        assert!(parsed(&with_line(&"a".repeat(32766))).is_ok(), "32766 units refused");
        assert!(parsed(&with_line(&"\u{e9}".repeat(32766))).is_ok(), "32766 two-byte characters, one unit each, refused");
        assert!(parsed(&with_line(&"\u{1f600}".repeat(16383))).is_ok(), "16383 characters of two units each refused");
        assert_eq!(code(&with_line(&"a".repeat(32767))), CODE_TOO_LARGE, "32767 units, which CreateProcessW refuses");
        assert_eq!(code(&with_line(&format!("{}a", "\u{1f600}".repeat(16383)))), CODE_TOO_LARGE, "32767 units in 16384 characters");
        assert_eq!(code(&with_line(&"\u{1f600}".repeat(16384))), CODE_TOO_LARGE, "32768 units in 16384 characters");
        assert_eq!(code(&with_line("a\\u0000b")), CODE_BAD_FIELD);
        assert_eq!(code(&with_line("")), CODE_BAD_FIELD);
        // With a line, argv holds the program alone: nothing says which wins.
        let two = format!("[\"{PROGRAM}\",\"/c\"]");
        assert_eq!(code(&launch_with(&two, "\"line\":\"cmd /c ver\"")), CODE_BAD_FIELD);
        // Never a batch file: Windows starts one through cmd.exe, which would
        // read the line as commands. Any case, trailing dots and spaces dropped.
        for batch in ["C:\\\\x\\\\tool.cmd", "C:\\\\x\\\\tool.BAT", "C:\\\\x\\\\tool.cmd. ", "C:\\\\x\\\\tool.Cmd.."] {
            assert_eq!(code(&launch_with(&format!("[\"{batch}\"]"), "\"line\":\"tool resume\"")), CODE_BAD_FIELD, "{batch}");
            // With an argument list, as before.
            assert!(parsed(&launch(&format!("[\"{batch}\",\"resume\"]"), "{}")).is_ok(), "{batch} with an argument list");
        }
        // The name checked is the name Windows opens. Windows resolves a part
        // of dots alone (`.`, `..`, and with trailing spaces) and reads `/` as
        // `\` before it opens the file, so tool.cmd\. and tool.cmd\sub\.. are
        // tool.cmd: with a line, such a name is refused, and so is one that
        // ends in a separator; a part that only starts or ends with a dot is
        // a plain name. Both lists are shared vectors (helper/fixtures/
        // local.json), so every reader is held to them. With an argument
        // list, as before, the name is not read.
        for renamed in [
            "C:\\\\x\\\\tool.cmd\\\\.",
            "C:\\\\x\\\\tool.cmd\\\\sub\\\\..",
            "C:/x/tool.cmd/sub/..",
            "C:\\\\x\\\\tool.cmd\\\\. ",
            "C:\\\\x\\\\tool.cmd\\\\.. \\\\.",
            "C:\\\\x\\\\tool.cmd\\\\",
            "C:\\\\x\\\\tool.cmd/",
            "C:\\\\x\\\\sub\\\\..\\\\tool.exe",
            "\\\\\\\\.\\\\C:\\\\x\\\\tool.exe",
        ] {
            assert!(parsed(&launch(&format!("[\"{renamed}\",\"resume\"]"), "{}")).is_ok(), "{renamed} with an argument list");
        }
        // Each field once.
        assert_eq!(code(&launch_with(&p, "\"conpty\":\"bundled\",\"conpty\":\"bundled\"")), CODE_BAD_FIELD);
        assert_eq!(code(&launch_with(&p, "\"line\":\"a\",\"line\":\"a\"")), CODE_BAD_FIELD);
    }

    #[test]
    fn types_ids_and_fields_are_strict() {
        assert_eq!(parsed("{\"t\":\"ping\",\"id\":4}").unwrap(), Request::Ping { id: 4 });
        assert_eq!(code("{\"t\":\"ping\",\"id\":3}"), CODE_BAD_FIELD, "an odd id is the helper's");
        assert_eq!(code("{\"t\":\"ping\",\"id\":9007199254740994}"), CODE_BAD_FIELD);
        assert_eq!(code("{\"t\":\"ping\",\"id\":2,\"x\":1}"), CODE_BAD_FIELD);
        assert_eq!(code("{\"t\":\"ping\",\"id\":2,\"id\":2}"), CODE_BAD_FIELD);
        assert_eq!(code("{\"t\":\"session.start\",\"id\":2}"), CODE_UNKNOWN_TYPE);
        assert_eq!(code("{\"t\":\"hello.ack\",\"proto\":1,\"caps\":[]}"), CODE_UNKNOWN_TYPE, "a second ack");
        assert_eq!(code("[1]"), CODE_BAD_FIELD);
        assert_eq!(parsed("{\"t\":\"term.attach\",\"id\":6,\"from\":10}").unwrap(), Request::Attach { id: 6, from: 10, app_pid: None });
        assert_eq!(code("{\"t\":\"term.attach\",\"id\":6,\"from\":-1}"), CODE_BAD_FIELD);
        assert_eq!(parsed("{\"t\":\"term.resize\",\"id\":8,\"cols\":100,\"rows\":30}").unwrap(), Request::Resize { id: 8, size: PtySize { cols: 100, rows: 30 } });
        assert_eq!(parsed("{\"t\":\"term.end\",\"id\":10}").unwrap(), Request::End { id: 10 });
        assert_eq!(parsed("{\"t\":\"error\",\"code\":\"io\",\"text\":\"x\"}").unwrap(), Request::Error);
        assert_eq!(code("{\"t\":\"error\",\"code\":\"io\"}"), CODE_BAD_FIELD);
        // Without `local` acked, the terminal messages are not allowed at all.
        let v = json::parse(b"{\"t\":\"term.end\",\"id\":10}").unwrap();
        assert_eq!(parse(&v, false).unwrap_err().code, CODE_UNKNOWN_TYPE);
    }

    const HOOKS: Allowed = Allowed { local: true, hooks: true, mcp: false, screen: false, status: false };

    fn hook(text: &str) -> Result<Request, Refusal> {
        parse_allowed(&json::parse(text.as_bytes()).unwrap(), HOOKS)
    }

    /// A hook.event of `kind` whose payload is exactly `bytes` long as JSON.
    fn hook_of_size(kind: &str, bytes: usize) -> String {
        let head = format!("{{\"hook_event_name\":\"{kind}\",\"tool_response\":\"");
        let pad = bytes - head.len() - 2;
        let payload = format!("{head}{}\"}}", "x".repeat(pad));
        assert_eq!(payload.len(), bytes);
        format!("{{\"t\":\"hook.event\",\"id\":2,\"kind\":\"{kind}\",\"payload\":{payload}}}")
    }

    /// `spent` (2.1.3-beta.31, plan step L13.4): a whole number of
    /// milliseconds up to 2^53 - 1, or left out; anything else is `bad-field`.
    #[test]
    fn a_hook_event_may_say_what_its_hook_mode_spent() {
        let with = |spent: &str| format!("{{\"t\":\"hook.event\",\"id\":4,\"kind\":\"Stop\",\"payload\":{{\"hook_event_name\":\"Stop\"}},\"spent\":{spent}}}");
        for (text, want) in [("0", 0u64), ("1873", 1873), ("9007199254740991", MAX_SAFE_INTEGER)] {
            match hook(&with(text)).unwrap() {
                Request::HookEvent { spent, .. } => assert_eq!(spent, Some(want), "{text}"),
                other => panic!("{other:?}"),
            }
        }
        for bad in ["-1", "1.5", "\"12\"", "null", "9007199254740992", "true"] {
            assert_eq!(hook(&with(bad)).unwrap_err().code, CODE_BAD_FIELD, "spent {bad}");
        }
        let twice = "{\"t\":\"hook.event\",\"id\":4,\"kind\":\"Stop\",\"payload\":{\"hook_event_name\":\"Stop\"},\"spent\":1,\"spent\":2}";
        assert_eq!(hook(twice).unwrap_err().code, CODE_BAD_FIELD);
    }

    #[test]
    fn a_hook_event_reads_with_its_kind_and_payload_once_hooks_is_acked() {
        for kind in HOOK_KINDS {
            let text = format!("{{\"t\":\"hook.event\",\"id\":4,\"kind\":\"{kind}\",\"payload\":{{\"hook_event_name\":\"{kind}\",\"n\":1}}}}");
            match hook(&text).unwrap() {
                Request::HookEvent { id, kind: k, payload, bytes, spent } => {
                    assert_eq!((id, k.as_str(), spent), (4, kind, None));
                    let want = format!("{{\"hook_event_name\":\"{kind}\",\"n\":1}}");
                    assert_eq!(payload.to_json(), want);
                    assert_eq!(bytes, want.len());
                }
                other => panic!("{other:?}"),
            }
        }
        // Not without hooks acked, whatever else was: the connection is closed.
        let v = json::parse(b"{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{\"hook_event_name\":\"Stop\"}}").unwrap();
        assert_eq!(parse(&v, true).unwrap_err().code, CODE_UNKNOWN_TYPE);
        assert_eq!(parse_allowed(&v, Allowed { local: true, hooks: false, mcp: false, screen: false, status: false }).unwrap_err().code, CODE_UNKNOWN_TYPE);
        // Hooks alone allow it, and the terminal messages still need local.
        assert!(parse_allowed(&v, Allowed { local: false, hooks: true, mcp: false, screen: false, status: false }).is_ok());
        let end = json::parse(b"{\"t\":\"term.end\",\"id\":10}").unwrap();
        assert_eq!(parse_allowed(&end, Allowed { local: false, hooks: true, mcp: false, screen: false, status: false }).unwrap_err().code, CODE_UNKNOWN_TYPE);
    }

    #[test]
    fn a_hook_event_that_breaks_its_schema_is_refused_with_the_right_code() {
        let code = |text: &str| hook(text).unwrap_err().code;
        for bad_kind in ["\"PreCompact\"", "\"stop\"", "\"\"", "1", "null"] {
            assert_eq!(code(&format!("{{\"t\":\"hook.event\",\"id\":2,\"kind\":{bad_kind},\"payload\":{{}}}}")), CODE_BAD_FIELD, "kind {bad_kind}");
        }
        for bad_payload in ["[]", "\"x\"", "null", "1"] {
            assert_eq!(code(&format!("{{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{bad_payload}}}")), CODE_BAD_FIELD, "payload {bad_payload}");
        }
        assert_eq!(code("{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\"}"), CODE_BAD_FIELD, "no payload");
        assert_eq!(code("{\"t\":\"hook.event\",\"id\":2,\"payload\":{}}"), CODE_BAD_FIELD, "no kind");
        assert_eq!(code("{\"t\":\"hook.event\",\"kind\":\"Stop\",\"payload\":{}}"), CODE_BAD_FIELD, "no id");
        assert_eq!(code("{\"t\":\"hook.event\",\"id\":3,\"kind\":\"Stop\",\"payload\":{}}"), CODE_BAD_FIELD, "an odd id");
        assert_eq!(code("{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{},\"seq\":1}"), CODE_BAD_FIELD, "an extra field");
        assert_eq!(code("{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"kind\":\"Stop\",\"payload\":{}}"), CODE_BAD_FIELD, "a field twice");
        // 64 KiB less 256 of payload as JSON is the most: one byte more is
        // too large. The 256 leave room for the `event` that carries it.
        assert!(hook(&hook_of_size("PostToolUse", MAX_HOOK_PAYLOAD)).is_ok());
        assert_eq!(code(&hook_of_size("PostToolUse", MAX_HOOK_PAYLOAD + 1)), CODE_TOO_LARGE);
        assert_eq!(MAX_HOOK_PAYLOAD, 64 * 1024 - 256);
    }

    #[test]
    fn a_hook_event_whose_payload_repeats_a_name_or_names_another_kind_is_refused() {
        let code = |payload: &str| hook(&format!("{{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{payload}}}")).unwrap_err().code;
        for payload in [
            "{}",
            "{\"session_id\":\"abc\"}",
            "{\"hook_event_name\":\"PreToolUse\"}",
            "{\"hook_event_name\":\"stop\"}",
            "{\"hook_event_name\":1}",
            "{\"hook_event_name\":[\"Stop\"]}",
            "{\"hook_event_name\":\"Stop\",\"hook_event_name\":\"PreToolUse\"}",
            "{\"hook_event_name\":\"Stop\",\"hook_event_name\":\"Stop\"}",
            "{\"hook_event_name\":\"Stop\",\"session_id\":\"a\",\"session_id\":\"b\"}",
        ] {
            assert_eq!(code(payload), CODE_BAD_FIELD, "payload {payload}");
        }
        // A name repeated further in is not the holder's to judge.
        assert!(hook("{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{\"hook_event_name\":\"Stop\",\"tool_input\":{\"a\":1,\"a\":2}}}").is_ok());
    }

    /// What the relay acks: core, local and mcp.
    const TOOLS: Allowed = Allowed { local: true, hooks: false, mcp: true, screen: false, status: false };

    fn tool(text: &str) -> Result<Request, Refusal> {
        parse_allowed(&json::parse(text.as_bytes()).unwrap(), TOOLS)
    }

    #[test]
    fn tool_stream_messages_read_with_their_stream_once_mcp_is_acked() {
        assert_eq!(tool("{\"t\":\"mcp.open\",\"stream\":1}").unwrap(), Request::McpOpen { stream: 1 });
        assert_eq!(tool("{\"t\":\"mcp.close\",\"stream\":9007199254740991}").unwrap(), Request::McpClose { stream: MAX_SAFE_INTEGER });
        let message = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}";
        match tool(&format!("{{\"t\":\"mcp\",\"stream\":3,\"message\":{message}}}")).unwrap() {
            Request::Mcp { stream, message: m, bytes } => {
                assert_eq!((stream, m.to_json(), bytes), (3, message.to_string(), message.len()));
            }
            other => panic!("{other:?}"),
        }
        // A batch is an array.
        assert!(matches!(tool("{\"t\":\"mcp\",\"stream\":3,\"message\":[{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{}}]}"), Ok(Request::Mcp { .. })));
        // Not without mcp acked, whatever else was: the connection is closed.
        for acked in [Allowed { local: true, hooks: true, mcp: false, screen: false, status: false }, Allowed::default()] {
            let v = json::parse(b"{\"t\":\"mcp.open\",\"stream\":1}").unwrap();
            assert_eq!(parse_allowed(&v, acked).unwrap_err().code, CODE_UNKNOWN_TYPE, "{acked:?}");
        }
        // Mcp alone allows them, and the terminal messages still need local.
        let mcp_only = Allowed { local: false, hooks: false, mcp: true, screen: false, status: false };
        assert!(parse_allowed(&json::parse(b"{\"t\":\"mcp.open\",\"stream\":1}").unwrap(), mcp_only).is_ok());
        let end = json::parse(b"{\"t\":\"term.end\",\"id\":10}").unwrap();
        assert_eq!(parse_allowed(&end, mcp_only).unwrap_err().code, CODE_UNKNOWN_TYPE);
    }

    #[test]
    fn a_tool_stream_message_that_breaks_its_schema_is_bad_field_with_no_re() {
        for bad in [
            "{\"t\":\"mcp.open\",\"stream\":0}",
            "{\"t\":\"mcp.open\",\"stream\":9007199254740992}",
            "{\"t\":\"mcp.open\",\"stream\":-1}",
            "{\"t\":\"mcp.open\",\"stream\":1.5}",
            "{\"t\":\"mcp.open\",\"stream\":\"1\"}",
            "{\"t\":\"mcp.open\"}",
            "{\"t\":\"mcp.open\",\"stream\":1,\"id\":2}",
            "{\"t\":\"mcp.open\",\"stream\":1,\"stream\":1}",
            "{\"t\":\"mcp.close\",\"stream\":1,\"message\":{}}",
            "{\"t\":\"mcp\",\"stream\":1}",
            "{\"t\":\"mcp\",\"message\":{}}",
            "{\"t\":\"mcp\",\"stream\":1,\"message\":\"text\"}",
            "{\"t\":\"mcp\",\"stream\":1,\"message\":1}",
            "{\"t\":\"mcp\",\"stream\":1,\"message\":null}",
            "{\"t\":\"mcp\",\"stream\":1,\"message\":{},\"message\":{}}",
            "{\"t\":\"mcp\",\"stream\":1,\"message\":{},\"seq\":1}",
        ] {
            let refused = tool(bad).unwrap_err();
            assert_eq!((refused.code, refused.re), (CODE_BAD_FIELD, None), "{bad}");
        }
    }

    #[test]
    fn a_tool_message_over_16_mib_less_256_as_json_is_too_large() {
        // A message of exactly the most, and one byte more.
        let of_size = |bytes: usize| format!("{{\"t\":\"mcp\",\"stream\":1,\"message\":[\"{}\"]}}", "x".repeat(bytes - 4));
        assert!(matches!(tool(&of_size(MAX_MCP_TO_HELPER)), Ok(Request::Mcp { bytes: MAX_MCP_TO_HELPER, .. })));
        let refused = tool(&of_size(MAX_MCP_TO_HELPER + 1)).unwrap_err();
        assert_eq!((refused.code, refused.re), (CODE_TOO_LARGE, None));
        assert_eq!((MAX_MCP_TO_APP, MAX_MCP_TO_HELPER), (1024 * 1024 - 256, 16 * 1024 * 1024 - 256));
    }

    const SCREEN: Allowed = Allowed { local: false, hooks: false, mcp: false, screen: true, status: false };

    fn screen(text: &str, allowed: Allowed) -> Result<Request, Refusal> {
        parse_allowed(&json::parse(text.as_bytes()).unwrap(), allowed)
    }

    #[test]
    fn screen_reads_read_once_screen_is_acked() {
        assert_eq!(screen("{\"t\":\"screen.read\",\"id\":2}", SCREEN), Ok(Request::ScreenRead { id: 2 }));
        assert_eq!(screen("{\"t\":\"screen.tail\",\"id\":4,\"count\":200}", SCREEN), Ok(Request::ScreenTail { id: 4, count: 200 }));
        assert_eq!(screen("{\"t\":\"screen.tail\",\"id\":6,\"count\":1}", SCREEN), Ok(Request::ScreenTail { id: 6, count: 1 }));
        // Without `screen` acked a read is a type the connection does not
        // allow, whatever else it acked.
        let everything_else = Allowed { local: true, hooks: true, mcp: true, screen: false, status: false };
        for text in ["{\"t\":\"screen.read\",\"id\":2}", "{\"t\":\"screen.tail\",\"id\":2,\"count\":5}"] {
            for allowed in [everything_else, Allowed::default()] {
                assert_eq!(screen(text, allowed).unwrap_err().code, CODE_UNKNOWN_TYPE, "{text} with {allowed:?}");
            }
        }
        // `screen` alone allows no terminal message.
        assert_eq!(screen("{\"t\":\"term.detach\",\"id\":2}", SCREEN).unwrap_err().code, CODE_UNKNOWN_TYPE);
        assert_eq!(MAX_TAIL_LINES, 200);
    }

    #[test]
    fn a_screen_read_that_breaks_its_schema_is_bad_field() {
        for bad in [
            "{\"t\":\"screen.read\",\"id\":3}",
            "{\"t\":\"screen.read\"}",
            "{\"t\":\"screen.read\",\"id\":2,\"count\":5}",
            "{\"t\":\"screen.read\",\"id\":2,\"id\":2}",
            "{\"t\":\"screen.tail\",\"id\":2}",
            "{\"t\":\"screen.tail\",\"id\":2,\"count\":0}",
            "{\"t\":\"screen.tail\",\"id\":2,\"count\":201}",
            "{\"t\":\"screen.tail\",\"id\":2,\"count\":-1}",
            "{\"t\":\"screen.tail\",\"id\":2,\"count\":1.5}",
            "{\"t\":\"screen.tail\",\"id\":2,\"count\":\"5\"}",
            "{\"t\":\"screen.tail\",\"id\":2,\"count\":5,\"from\":0}",
        ] {
            assert_eq!(screen(bad, SCREEN).unwrap_err().code, CODE_BAD_FIELD, "{bad}");
        }
    }

    /// Six kinds a launch may declare for a CLI other than Claude Code: the
    /// six section 5 of the 2.1.3-beta.18 plan declares for a held session.
    /// The helper names no CLI.
    const DECLARED_SIX: [&str; 6] = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PermissionRequest", "Stop"];

    fn declared_kinds(text: &str) -> Result<Option<Vec<String>>, &'static str> {
        match parsed(text) {
            Ok(Request::Launch(l)) => Ok(l.hook_kinds),
            Ok(other) => panic!("{other:?}"),
            Err(r) => Err(r.code),
        }
    }

    #[test]
    fn a_launch_may_declare_the_hook_kinds_its_session_takes() {
        let p = format!("[\"{PROGRAM}\"]");
        let with = |kinds: &str| launch_with(&p, &format!("\"hookKinds\":{kinds}"));
        let words = |kinds: &[&str]| kinds.iter().map(|k| format!("\"{k}\"")).collect::<Vec<_>>().join(",");
        // None declared: the app's own. Six declared; none at all.
        assert_eq!(declared_kinds(&launch(&p, "{}")), Ok(None));
        let six: Vec<String> = DECLARED_SIX.iter().map(|k| k.to_string()).collect();
        assert_eq!(declared_kinds(&with(&format!("[{}]", words(&DECLARED_SIX)))), Ok(Some(six)));
        assert_eq!(declared_kinds(&with("[]")), Ok(Some(Vec::new())));
        // 16 words of 64 characters is the most; one more of either is too large.
        let sixteen: Vec<String> = (0..16).map(|n| format!("{}{n:02}", "K".repeat(62))).collect();
        let refs: Vec<&str> = sixteen.iter().map(String::as_str).collect();
        assert_eq!(declared_kinds(&with(&format!("[{}]", words(&refs)))), Ok(Some(sixteen.clone())));
        let mut seventeen = refs.clone();
        seventeen.push("Stop");
        assert_eq!(declared_kinds(&with(&format!("[{}]", words(&seventeen)))), Err(CODE_TOO_LARGE));
        assert_eq!(declared_kinds(&with(&format!("[\"{}\"]", "a".repeat(65)))), Err(CODE_TOO_LARGE));
        // Anything else that is not a list of plain words, each once, is bad-field.
        for bad in ["\"Stop\"", "null", "{}", "[1]", "[null]", "[\"\"]", "[\"Pre-Tool\"]", "[\"a b\"]", "[\"stop.idle\"]", "[\"caf\\u00e9\"]", "[\"Stop\",\"Stop\"]", "[[\"Stop\"]]"] {
            assert_eq!(declared_kinds(&with(bad)), Err(CODE_BAD_FIELD), "hookKinds {bad}");
        }
        assert_eq!(declared_kinds(&launch_with(&p, "\"hookKinds\":[],\"hookKinds\":[]")), Err(CODE_BAD_FIELD), "given twice");
        assert_eq!((MAX_HOOK_KINDS, MAX_HOOK_KIND_CHARS), (16, 64));
    }

    #[test]
    fn a_hook_kind_is_a_plain_word() {
        let longest = "a".repeat(64);
        let longer = "a".repeat(65);
        for good in ["Stop", "PermissionRequest", "K9", "9", longest.as_str()] {
            assert!(plain_word(good), "{good}");
        }
        for bad in ["", "a b", "Pre-Tool", "session.idle", "under_score", "caf\u{e9}", "Stop\n", longer.as_str()] {
            assert!(!plain_word(bad), "{bad:?}");
        }
    }

    #[test]
    fn a_hook_event_is_taken_only_of_a_kind_its_session_takes() {
        let event = |kind: &str| json::parse(format!("{{\"t\":\"hook.event\",\"id\":2,\"kind\":\"{kind}\",\"payload\":{{\"hook_event_name\":\"{kind}\"}}}}").as_bytes()).unwrap();
        let six: Vec<String> = DECLARED_SIX.iter().map(|k| k.to_string()).collect();
        let taken = |kind: &str, declared: Option<&[String]>| match parse_in_session(&event(kind), HOOKS, declared) {
            Ok(Request::HookEvent { kind: k, .. }) => {
                assert_eq!(k, kind);
                Ok(())
            }
            Ok(other) => panic!("{other:?}"),
            Err(r) => Err((r.code, r.re)),
        };
        // A launch that declared the six: those, and nothing else.
        for kind in DECLARED_SIX {
            assert_eq!(taken(kind, Some(six.as_slice())), Ok(()), "{kind}");
        }
        for kind in ["Notification", "SubagentStop", "stop", "permissionrequest"] {
            assert_eq!(taken(kind, Some(six.as_slice())), Err((CODE_BAD_FIELD, Some(2))), "{kind}");
        }
        // One that declared none, or no launch yet: the app's own.
        for kind in HOOK_KINDS {
            assert_eq!(taken(kind, None), Ok(()), "{kind}");
        }
        assert_eq!(taken("PreCompact", None), Err((CODE_BAD_FIELD, Some(2))));
        assert_eq!(parse_allowed(&event("PreCompact"), HOOKS).unwrap_err().code, CODE_BAD_FIELD);
        // An empty list takes nothing.
        let none: Vec<String> = Vec::new();
        assert_eq!(taken("Stop", Some(none.as_slice())), Err((CODE_BAD_FIELD, Some(2))));
        // The shape is checked whatever the list holds (a launch never
        // declares such a kind).
        let odd = vec!["a-b".to_string()];
        assert_eq!(taken("a-b", Some(odd.as_slice())), Err((CODE_BAD_FIELD, Some(2))));
        assert!(takes_kind(Some(odd.as_slice()), "a-b") && !takes_kind(None, "a-b"));
    }

    const STATUS: Allowed = Allowed { local: false, hooks: false, mcp: false, screen: false, status: true };

    fn status(text: &str, allowed: Allowed) -> Result<Request, Refusal> {
        parse_allowed(&json::parse(text.as_bytes()).unwrap(), allowed)
    }

    /// A status.set whose payload is exactly `bytes` long as JSON.
    fn status_of_size(bytes: usize) -> String {
        let head = "{\"model\":{\"id\":\"m\"},\"pad\":\"";
        let payload = format!("{head}{}\"}}", "x".repeat(bytes - head.len() - 2));
        assert_eq!(payload.len(), bytes);
        format!("{{\"t\":\"status.set\",\"id\":2,\"payload\":{payload}}}")
    }

    #[test]
    fn a_status_set_reads_with_its_payload_once_status_is_acked() {
        let text = "{\"t\":\"status.set\",\"id\":4,\"payload\":{\"model\":{\"id\":\"m\",\"display_name\":\"M\"},\"cost\":{\"total_cost_usd\":0.5}}}";
        let want = "{\"model\":{\"id\":\"m\",\"display_name\":\"M\"},\"cost\":{\"total_cost_usd\":0.5}}";
        match status(text, STATUS).unwrap() {
            Request::StatusSet { id, payload, bytes } => assert_eq!((id, payload.to_json(), bytes), (4, want.to_string(), want.len())),
            other => panic!("{other:?}"),
        }
        // Not without status acked, whatever else was: the connection is closed.
        let everything_else = Allowed { local: true, hooks: true, mcp: true, screen: true, status: false };
        for allowed in [everything_else, Allowed::default()] {
            assert_eq!(status(text, allowed).unwrap_err().code, CODE_UNKNOWN_TYPE, "{allowed:?}");
        }
        // Status alone allows no terminal message and no hook event.
        assert_eq!(status("{\"t\":\"term.end\",\"id\":2}", STATUS).unwrap_err().code, CODE_UNKNOWN_TYPE);
        assert_eq!(status("{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{\"hook_event_name\":\"Stop\"}}", STATUS).unwrap_err().code, CODE_UNKNOWN_TYPE);
        // 64 KiB less 256 of payload is the most; one byte more is too large.
        assert!(matches!(status(&status_of_size(MAX_STATUS_PAYLOAD), STATUS), Ok(Request::StatusSet { bytes: MAX_STATUS_PAYLOAD, .. })));
        let refused = status(&status_of_size(MAX_STATUS_PAYLOAD + 1), STATUS).unwrap_err();
        assert_eq!((refused.code, refused.re), (CODE_TOO_LARGE, Some(2)));
        assert_eq!(MAX_STATUS_PAYLOAD, 64 * 1024 - 256);
    }

    #[test]
    fn a_status_set_that_breaks_its_schema_is_bad_field() {
        for bad in [
            "{\"t\":\"status.set\",\"id\":3,\"payload\":{}}",
            "{\"t\":\"status.set\",\"payload\":{}}",
            "{\"t\":\"status.set\",\"id\":2}",
            "{\"t\":\"status.set\",\"id\":2,\"payload\":[]}",
            "{\"t\":\"status.set\",\"id\":2,\"payload\":\"x\"}",
            "{\"t\":\"status.set\",\"id\":2,\"payload\":null}",
            "{\"t\":\"status.set\",\"id\":2,\"payload\":{},\"seq\":1}",
            "{\"t\":\"status.set\",\"id\":2,\"payload\":{},\"payload\":{}}",
            "{\"t\":\"status.set\",\"id\":2,\"payload\":{\"cwd\":\"/a\",\"cwd\":\"/b\"}}",
        ] {
            assert_eq!(status(bad, STATUS).unwrap_err().code, CODE_BAD_FIELD, "{bad}");
        }
        // A name repeated further in is not the holder's to judge.
        assert!(status("{\"t\":\"status.set\",\"id\":2,\"payload\":{\"model\":{\"a\":1,\"a\":2}}}", STATUS).is_ok());
    }
}
