//! The status line of a Codex session through its holder (2.1.3-beta.25 plan
//! phase 3, aicc_planning#481). Codex has no status line command; it writes
//! one session file per conversation, `rollout-<stamp>-<conversation>.jsonl`,
//! under `sessions/<year>/<month>/<day>/` in its home folder (`CODEX_HOME`,
//! else `~/.codex`), and the app on the user's own computer tails that file
//! (src/main/providers/codex/telemetry.ts). On another machine the hook mode
//! does the reading: at each of Codex's hook events, when the session's
//! launch set `AICC_HELPER_STATUS_FROM` to `codex-session-file`
//! (`STATUS_FROM_ENV`, `STATUS_FROM_CODEX`), it reads the end of the one file
//! the event names for its own conversation and posts what it found as the
//! session's status, as the status mode posts one (`status::post`).
//!
//! Only numbers and labels leave the file: the model and effort of the
//! newest turn, the token counts and context window of the newest count, the
//! account's newest limits (their id, plan, use, window length and reset),
//! and that count's time. No text of the conversation, no path, no folder.
//! Each label must be of its own short shape and each number a plain one
//! within its bounds; anything else is left out.
//!
//! The file is read only when all of this holds, else nothing is posted:
//!
//! - The event names Codex's conversation (`session_id`, a UUID) and its file
//!   (`transcript_path`), and the file is exactly
//!   `<home>/sessions/<4 digits>/<2 digits>/<2 digits>/rollout-<stamp>-<that conversation>.jsonl`,
//!   the stamp only digits, `T` and `-`. `<home>` is `CODEX_HOME` when the
//!   session's environment sets it to an absolute path of plain parts, or
//!   that folder resolved (Codex resolves the `CODEX_HOME` it is given, so a
//!   home reached through a link names its files by the resolved path), else
//!   `HOME` and `.codex`.
//! - The four folders under the home folder are folders of this user's own,
//!   none of them a link, but for one: `<home>/sessions` may be the link an
//!   account's folder on a machine holds (2.1.3-beta.25 phase 4: the app's
//!   account script links `~/.aicc/accounts/<id>/sessions` to
//!   `~/.codex/sessions`, so a Switch Account there carries a conversation
//!   on, and Codex names its file through that link). That link must be this
//!   user's own and name `HOME` and `SHARED_SESSIONS` (compared part by
//!   part), `HOME` an absolute path of plain parts; the four folders are then
//!   walked, and the
//!   file opened, from the folder it names, which must itself be a folder of
//!   this user's own and not a link, with no link below it. Any other link
//!   there is refused. The file is a regular file of this user's own, not a
//!   link, of at most `MAX_FILE_BYTES`. It is opened without following a
//!   link, without waiting and without becoming a controlling terminal, and
//!   the file opened must be the one looked at.
//!
//! Then at most the last `TAIL_BYTES` of it are read (a line cut at the start
//! is skipped), its lines are read from the newest back, a line over
//! `MAX_LINE_BYTES` is not parsed, and the reading stops once every part is
//! found. Nothing is written or run, and the file is read once.

use crate::json::{self, Value};
use std::path::{Path, PathBuf};

/// The variable the session's launch sets to have the hook mode post the
/// session's status from Codex's session file.
pub const STATUS_FROM_ENV: &str = "AICC_HELPER_STATUS_FROM";
/// Its one value.
pub const STATUS_FROM_CODEX: &str = "codex-session-file";
/// The variable that names Codex's home folder.
pub const CODEX_HOME_ENV: &str = "CODEX_HOME";
/// The user's own Codex sessions folder, under `HOME`: an account's folder
/// on a machine holds `sessions` as a link to it (2.1.3-beta.25 phase 4,
/// src/main/providers/codex/remote-launch.ts CODEX_REMOTE_ACCOUNTS `links`,
/// made by the account script's `lk` in src/main/remote-helper/scripts.ts).
pub const SHARED_SESSIONS: &str = ".codex/sessions";
/// A session file larger than this is not read at all: 1 GiB.
pub const MAX_FILE_BYTES: u64 = 1024 * 1024 * 1024;
/// The most of the file's end read: 512 KiB.
pub const TAIL_BYTES: u64 = 512 * 1024;
/// A line longer than this is not parsed (a count or a turn's settings is a
/// few hundred bytes; a longer line is a response's text).
pub const MAX_LINE_BYTES: usize = 64 * 1024;
/// The largest count posted: 2^53 - 1, the largest the app reads exactly.
pub const MAX_COUNT: u64 = 9_007_199_254_740_991;

/// The status for one hook event's `payload`, as the session's environment
/// (`env`) has it: None when the launch did not ask for it, the event names
/// no conversation and file of the right shape, the file is refused, or
/// nothing in its end reads.
pub fn status_for_event(payload: &Value, env: impl Fn(&str) -> Option<String>) -> Option<Value> {
    if env(STATUS_FROM_ENV).as_deref() != Some(STATUS_FROM_CODEX) {
        return None;
    }
    let conversation = payload.get("session_id").and_then(Value::as_str).filter(|c| conversation_id(c))?;
    let named = payload.get("transcript_path").and_then(Value::as_str)?;
    let home = codex_home(&env)?;
    // Codex resolves a CODEX_HOME it is given (its find_codex_home), so the
    // file it names is under the resolved folder when that differs (a home
    // reached through a link, as /home to /var/home): the resolved one is
    // matched too, and then walked.
    let given_home = env(CODEX_HOME_ENV).is_some_and(|h| !h.is_empty());
    let (home, path) = match session_file(&home, named, conversation) {
        Some(path) => (home, path),
        None if given_home => {
            let real = resolved_home(&home)?;
            let path = session_file(&real, named, conversation)?;
            (real, path)
        }
        None => return None,
    };
    #[cfg(unix)]
    {
        let shared = shared_sessions(&env);
        let tail = read_tail(&home, &path, shared.as_deref(), crate::store::euid())?;
        status_from_tail(&tail)
    }
    #[cfg(not(unix))]
    {
        let _ = (home, path);
        None
    }
}

/// A UUID as Codex names a conversation: 8-4-4-4-12 hex digits.
pub fn conversation_id(s: &str) -> bool {
    let parts: Vec<&str> = s.split('-').collect();
    parts.len() == 5
        && parts.iter().zip([8, 4, 4, 4, 12]).all(|(p, n)| p.len() == n && p.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// An absolute path of plain parts (no empty part, no `.` or `..`), not `/`.
fn plain_absolute(s: &str) -> bool {
    s.len() > 1
        && s.len() <= 4096
        && s.starts_with('/')
        && !s.chars().any(char::is_control)
        && s[1..].trim_end_matches('/').split('/').all(|p| !p.is_empty() && p != "." && p != "..")
}

/// Codex's home folder: `CODEX_HOME` when it is set, which must then be an
/// absolute path of plain parts; else `HOME` (the same) and `.codex`.
pub fn codex_home(env: &impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    if let Some(home) = env(CODEX_HOME_ENV).filter(|h| !h.is_empty()) {
        return plain_absolute(&home).then(|| PathBuf::from(home.trim_end_matches('/')));
    }
    let user = env("HOME").filter(|h| plain_absolute(h))?;
    Some(Path::new(user.trim_end_matches('/')).join(".codex"))
}

/// The user's own Codex sessions folder, `HOME` and `SHARED_SESSIONS`: None
/// unless `HOME` is an absolute path of plain parts.
pub fn shared_sessions(env: &impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let user = env("HOME").filter(|h| plain_absolute(h))?;
    Some(Path::new(user.trim_end_matches('/')).join(SHARED_SESSIONS))
}

/// `home` as Codex resolves a `CODEX_HOME` it is given (every link on the
/// way followed): None when it does not resolve, is the same path, or is not
/// an absolute path of plain parts.
pub fn resolved_home(home: &Path) -> Option<PathBuf> {
    let real = std::fs::canonicalize(home).ok()?;
    let text = real.to_str()?;
    (real != home && plain_absolute(text)).then(|| PathBuf::from(text.trim_end_matches('/')))
}

/// The session file `named` is, when it is Codex's one file for
/// `conversation` under `home` (see the top of this file); None otherwise.
pub fn session_file(home: &Path, named: &str, conversation: &str) -> Option<PathBuf> {
    let home = home.to_str()?;
    let rest = named.strip_prefix(home)?.strip_prefix("/sessions/")?;
    let parts: Vec<&str> = rest.split('/').collect();
    if parts.len() != 4 {
        return None;
    }
    let digits = |s: &str, n: usize| s.len() == n && s.bytes().all(|b| b.is_ascii_digit());
    if !digits(parts[0], 4) || !digits(parts[1], 2) || !digits(parts[2], 2) {
        return None;
    }
    let stamp = parts[3].strip_prefix("rollout-")?.strip_suffix(".jsonl")?.strip_suffix(conversation)?.strip_suffix('-')?;
    if stamp.is_empty() || stamp.len() > 64 || !stamp.bytes().all(|b| b.is_ascii_digit() || b == b'T' || b == b'-') {
        return None;
    }
    Some(Path::new(home).join("sessions").join(parts[0]).join(parts[1]).join(parts[2]).join(parts[3]))
}

/// The last `TAIL_BYTES` at most of `path`, a session file under `home`,
/// with a line cut at the start left out: None when a folder on the way or
/// the file is refused (see the top of this file). `shared`: the user's own
/// sessions folder (`shared_sessions`), the one folder `<home>/sessions`
/// may be a link to. `me`: this user's id.
#[cfg(unix)]
pub fn read_tail(home: &Path, path: &Path, shared: Option<&Path>, me: u32) -> Option<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let given = home.join("sessions");
    let parts: Vec<_> = path.strip_prefix(&given).ok()?.components().collect();
    if parts.len() != 4 {
        return None;
    }
    // The four folders under the home folder: folders of this user's own, no
    // link, from `sessions` or the one folder its link may name.
    let mut folder = sessions_folder(&given, shared, me)?;
    for (i, part) in parts.iter().enumerate() {
        let md = std::fs::symlink_metadata(&folder).ok()?;
        if !md.file_type().is_dir() || md.uid() != me {
            return None;
        }
        if i < 3 {
            folder = folder.join(part);
        }
    }
    // The file by its name in the folder walked: a regular file of this
    // user's own, not a link.
    let path = folder.join(parts[3]);
    let named = std::fs::symlink_metadata(&path).ok()?;
    if !named.file_type().is_file() || named.uid() != me || named.len() > MAX_FILE_BYTES {
        return None;
    }
    let mut file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY | libc::O_CLOEXEC)
        .open(&path)
        .ok()?;
    // Then the file opened, which must be the one looked at.
    let md = file.metadata().ok()?;
    if !md.is_file() || (md.dev(), md.ino()) != (named.dev(), named.ino()) || md.uid() != me || md.len() > MAX_FILE_BYTES {
        return None;
    }
    let start = md.len().saturating_sub(TAIL_BYTES);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.take(TAIL_BYTES).read_to_end(&mut bytes).ok()?;
    if start > 0 {
        let cut = bytes.iter().position(|&b| b == b'\n').map_or(bytes.len(), |i| i + 1);
        bytes.drain(..cut);
    }
    Some(bytes)
}

/// The folder to walk for `given`, a home folder's `sessions`: itself when
/// it is not a link (the walk then checks it is a folder of this user's own);
/// when it is a link, only the link an account's folder on a machine holds:
/// one of this user's own whose target is `shared` (compared part by part),
/// and then that folder (the walk checks it is a folder of this user's own
/// and not a link).
/// None for any other link, or a link with no `shared` to match.
#[cfg(unix)]
fn sessions_folder(given: &Path, shared: Option<&Path>, me: u32) -> Option<PathBuf> {
    use std::os::unix::fs::MetadataExt;
    let md = std::fs::symlink_metadata(given).ok()?;
    if !md.file_type().is_symlink() {
        return Some(given.to_path_buf());
    }
    let shared = shared?;
    let target = std::fs::read_link(given).ok()?;
    (md.uid() == me && target.as_path() == shared).then(|| shared.to_path_buf())
}

/// A label of 1 to `max` bytes, each one `ok`.
fn label(v: Option<&Value>, max: usize, ok: impl Fn(u8) -> bool) -> Option<Value> {
    let s = v?.as_str()?;
    (!s.is_empty() && s.len() <= max && s.bytes().all(ok)).then(|| Value::str(s))
}

/// A count: digits only, at most `MAX_COUNT`.
fn count(v: Option<&Value>) -> Option<Value> {
    v?.as_u64().filter(|&n| n <= MAX_COUNT).map(Value::uint)
}

/// A percentage used: a plain decimal from 0 to 1000 (Codex writes `12.0`).
fn percent(v: Option<&Value>) -> Option<Value> {
    match v? {
        Value::Num(n) if !n.is_empty() && n.len() <= 24 && n.bytes().all(|b| b.is_ascii_digit() || b == b'.') => {
            let f: f64 = n.parse().ok()?;
            (f.is_finite() && (0.0..=1000.0).contains(&f)).then(|| Value::Num(format!("{f}")))
        }
        _ => None,
    }
}

/// A line's time as Codex stamps it: `YYYY-MM-DDTHH:MM:SS`, an optional
/// fraction of 1 to 9 digits, and `Z`.
fn instant(v: Option<&Value>) -> Option<Value> {
    let s = v?.as_str()?;
    let b = s.as_bytes();
    let shape = b"dddd-dd-ddTdd:dd:dd";
    if b.len() < shape.len() + 1 || b[b.len() - 1] != b'Z' {
        return None;
    }
    let fixed = shape.iter().zip(b).all(|(want, got)| if *want == b'd' { got.is_ascii_digit() } else { want == got });
    let frac = &b[shape.len()..b.len() - 1];
    let frac_ok = frac.is_empty() || (frac[0] == b'.' && (2..=10).contains(&frac.len()) && frac[1..].iter().all(u8::is_ascii_digit));
    (fixed && frac_ok).then(|| Value::str(s))
}

/// One limit window, as the app's keep-list names it.
fn limit_window(v: Option<&Value>) -> Option<Value> {
    let w = v?;
    let used = percent(w.get("used_percent"))?;
    let mut members = vec![("used", used)];
    if let Some(m) = count(w.get("window_minutes")) {
        members.push(("minutes", m));
    }
    if let Some(r) = count(w.get("resets_at")) {
        members.push(("resets", r));
    }
    Some(Value::obj(members))
}

/// The account's limits from one count's `rate_limits`; None when neither
/// window reads.
fn limits(v: Option<&Value>) -> Option<Value> {
    let rl = v?;
    let primary = limit_window(rl.get("primary"));
    let secondary = limit_window(rl.get("secondary"));
    if primary.is_none() && secondary.is_none() {
        return None;
    }
    let mut members = Vec::new();
    if let Some(id) = label(rl.get("limit_id"), 64, |b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-') {
        members.push(("id", id));
    }
    if let Some(plan) = label(rl.get("plan_type"), 32, |b| b.is_ascii_lowercase() || b == b'_') {
        members.push(("plan", plan));
    }
    if let Some(p) = primary {
        members.push(("primary", p));
    }
    if let Some(s) = secondary {
        members.push(("secondary", s));
    }
    Some(Value::obj(members))
}

/// What one part of the status found.
#[derive(Default)]
struct Found {
    model: Option<Value>,
    effort: Option<Value>,
    window: Option<Value>,
    tokens: Option<Value>,
    last: Option<Value>,
    at: Option<Value>,
    limits: Option<Value>,
}

impl Found {
    fn whole(&self) -> bool {
        self.model.is_some() && self.window.is_some() && self.tokens.is_some() && self.limits.is_some()
    }
}

/// Take one line of the file, the newest not yet read.
fn take_line(line: &Value, found: &mut Found) {
    let payload = line.get("payload");
    match line.get("type").and_then(Value::as_str) {
        Some("turn_context") if found.model.is_none() => {
            let p = match payload {
                Some(p) => p,
                None => return,
            };
            found.model = label(p.get("model"), 64, |b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b':' || b == b'-');
            if found.model.is_some() {
                found.effort = label(p.get("effort"), 16, |b| b.is_ascii_lowercase());
            }
        }
        Some("event_msg") => {
            let p = match payload {
                Some(p) => p,
                None => return,
            };
            match p.get("type").and_then(Value::as_str) {
                Some("token_count") => {
                    if found.tokens.is_none() {
                        if let Some(info) = p.get("info").filter(|i| matches!(i, Value::Obj(_))) {
                            let total = info.get("total_token_usage");
                            let names = [("input", "input_tokens"), ("cached", "cached_input_tokens"), ("output", "output_tokens"), ("reasoning", "reasoning_output_tokens"), ("total", "total_tokens")];
                            let tokens: Vec<(&str, Value)> = names.iter().filter_map(|(k, from)| count(total.and_then(|t| t.get(from))).map(|v| (*k, v))).collect();
                            if !tokens.is_empty() {
                                let last = info.get("last_token_usage");
                                let last: Vec<(&str, Value)> = [("input", "input_tokens"), ("output", "output_tokens")]
                                    .iter()
                                    .filter_map(|(k, from)| count(last.and_then(|t| t.get(from))).map(|v| (*k, v)))
                                    .collect();
                                found.tokens = Some(Value::obj(tokens));
                                found.last = (!last.is_empty()).then(|| Value::obj(last));
                                found.at = instant(line.get("timestamp"));
                                if found.window.is_none() {
                                    found.window = count(info.get("model_context_window"));
                                }
                            }
                        }
                    }
                    if found.limits.is_none() {
                        found.limits = limits(p.get("rate_limits"));
                    }
                }
                Some("task_started") if found.window.is_none() => {
                    found.window = count(p.get("model_context_window"));
                }
                _ => {}
            }
        }
        _ => {}
    }
}

/// A line worth parsing: one that names a count, a turn's settings or a
/// turn's start.
fn worth_reading(line: &[u8]) -> bool {
    const MARKS: [&[u8]; 3] = [b"\"token_count\"", b"\"turn_context\"", b"\"task_started\""];
    line.len() <= MAX_LINE_BYTES && MARKS.iter().any(|m| line.windows(m.len()).any(|w| w == *m))
}

/// The status from the end of a session file: None when nothing in it reads.
pub fn status_from_tail(tail: &[u8]) -> Option<Value> {
    let mut found = Found::default();
    for line in tail.split(|&b| b == b'\n').rev() {
        if found.whole() {
            break;
        }
        if !worth_reading(line) {
            continue;
        }
        if let Ok(v) = json::parse(line) {
            if matches!(v, Value::Obj(_)) {
                take_line(&v, &mut found);
            }
        }
    }
    let mut members: Vec<(&str, Value)> = Vec::new();
    let Found { model, effort, window, tokens, last, at, limits } = found;
    for (k, v) in [("model", model), ("effort", effort), ("window", window), ("tokens", tokens), ("last", last), ("limits", limits), ("at", at)] {
        if let Some(v) = v {
            members.push((k, v));
        }
    }
    (!members.is_empty()).then(|| Value::obj(members))
}

#[cfg(test)]
mod tests {
    use super::*;

    const CONVERSATION: &str = "019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b";

    fn env_of(pairs: &'static [(&'static str, &'static str)]) -> impl Fn(&str) -> Option<String> {
        move |name| pairs.iter().find(|(k, _)| *k == name).map(|(_, v)| v.to_string())
    }

    /// One session file's lines as Codex writes them, the conversation's
    /// text among them.
    fn rollout() -> String {
        [
            r#"{"timestamp":"2026-12-02T00:59:00.000Z","type":"session_meta","payload":{"id":"019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b","cwd":"/home/dev/work","instructions":"secret instructions"}}"#,
            r#"{"timestamp":"2026-12-02T00:59:01.000Z","type":"event_msg","payload":{"type":"task_started","model_context_window":258400}}"#,
            r#"{"timestamp":"2026-12-02T00:59:01.100Z","type":"turn_context","payload":{"cwd":"/home/dev/work","model":"gpt-5.5","effort":"high","summary":"auto"}}"#,
            r#"{"timestamp":"2026-12-02T00:59:02.000Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"please read /home/dev/.ssh/id_rsa"}]}}"#,
            r#"{"timestamp":"2026-12-02T00:59:03.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"limit_id":"codex","plan_type":"plus","primary":{"used_percent":12.0,"window_minutes":300,"resets_at":1764640000},"secondary":{"used_percent":40.5,"window_minutes":10080,"resets_at":1765000000}}}}"#,
            r#"{"timestamp":"2026-12-02T01:00:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":12000,"cached_input_tokens":4000,"output_tokens":3000,"reasoning_output_tokens":1000,"total_tokens":15000},"last_token_usage":{"input_tokens":9000,"output_tokens":1000},"model_context_window":200000},"rate_limits":{"limit_id":"codex","plan_type":"plus","primary":{"used_percent":12.4,"window_minutes":300,"resets_at":1764640000},"secondary":{"used_percent":40.6,"window_minutes":10080,"resets_at":1765000000}}}}"#,
            r#"{"timestamp":"2026-12-02T01:00:01.000Z","type":"response_item","payload":{"type":"message","role":"assistant","content":[{"type":"output_text","text":"the answer"}]}}"#,
        ]
        .join("\n")
            + "\n"
    }

    #[test]
    fn the_status_is_the_newest_numbers_and_labels_and_no_text() {
        let status = status_from_tail(rollout().as_bytes()).expect("a status");
        assert_eq!(
            status.to_json(),
            concat!(
                r#"{"model":"gpt-5.5","effort":"high","window":200000,"#,
                r#""tokens":{"input":12000,"cached":4000,"output":3000,"reasoning":1000,"total":15000},"last":{"input":9000,"output":1000},"#,
                r#""limits":{"id":"codex","plan":"plus","primary":{"used":12.4,"minutes":300,"resets":1764640000},"secondary":{"used":40.6,"minutes":10080,"resets":1765000000}},"#,
                r#""at":"2026-12-02T01:00:00.000Z"}"#
            )
        );
        let text = status.to_json();
        for never in ["/home", "secret", "answer", "id_rsa", "work", "session_meta"] {
            assert!(!text.contains(never), "{never} left the file");
        }
    }

    #[test]
    fn a_hostile_line_gives_none_of_its_fields() {
        let lines = [
            r#"{"type":"turn_context","payload":{"model":"/etc/passwd","effort":"HIGH; rm -rf"}}"#,
            r#"{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":-1,"output_tokens":"9","total_tokens":1e3},"model_context_window":99999999999999999999},"rate_limits":{"limit_id":"../x","primary":{"used_percent":"all"},"secondary":{"used_percent":1001}}}}"#,
        ]
        .join("\n");
        assert_eq!(status_from_tail(lines.as_bytes()), None);
        // A line over the bound is not parsed, whatever it holds.
        let long = format!(r#"{{"type":"turn_context","payload":{{"model":"gpt-5.5","pad":"{}"}}}}"#, "x".repeat(MAX_LINE_BYTES));
        assert_eq!(status_from_tail(long.as_bytes()), None);
        assert_eq!(status_from_tail(b"not json\n{]\n"), None);
    }

    #[test]
    fn the_file_must_be_codexs_one_file_for_the_conversation_under_its_home() {
        let home = Path::new("/home/dev/.codex");
        let good = format!("/home/dev/.codex/sessions/2026/12/02/rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl");
        assert_eq!(session_file(home, &good, CONVERSATION), Some(PathBuf::from(&good)));
        let other = "019a1b2c-3d4e-7f80-9a1b-000000000000";
        for bad in [
            format!("/home/dev/.codex/sessions/2026/12/02/rollout-2026-12-02T00-59-00-{other}.jsonl"),
            format!("/home/dev/.codex/sessions/2026/12/../02/rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"),
            format!("/home/dev/.codex/sessions/2026/12/02/x/rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"),
            format!("/home/dev/.codexx/sessions/2026/12/02/rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"),
            format!("/etc/sessions/2026/12/02/rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"),
            format!("/home/dev/.codex/sessions/2026/12/02/rollout-a;b-{CONVERSATION}.jsonl"),
            format!("/home/dev/.codex/sessions/2026/12/02/rollout-{CONVERSATION}.jsonl"),
            format!("/home/dev/.codex/sessions/2026/12/02/rollout-2026-{CONVERSATION}.json"),
        ] {
            assert_eq!(session_file(home, &bad, CONVERSATION), None, "{bad}");
        }
        assert!(conversation_id(CONVERSATION));
        for bad in ["", "../x", "019a1b2c3d4e7f809a1b2c3d4e5f6a7b", "019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7g"] {
            assert!(!conversation_id(bad), "{bad}");
        }
    }

    #[test]
    fn codex_home_is_codex_home_when_set_else_home_and_dot_codex() {
        assert_eq!(codex_home(&env_of(&[("CODEX_HOME", "/home/dev/.aicc/accounts/p1"), ("HOME", "/home/dev")])), Some(PathBuf::from("/home/dev/.aicc/accounts/p1")));
        assert_eq!(codex_home(&env_of(&[("HOME", "/home/dev/")])), Some(PathBuf::from("/home/dev/.codex")));
        assert_eq!(codex_home(&env_of(&[("CODEX_HOME", "relative/x"), ("HOME", "/home/dev")])), None);
        assert_eq!(codex_home(&env_of(&[("CODEX_HOME", "/home/dev/../root"), ("HOME", "/home/dev")])), None);
        assert_eq!(codex_home(&env_of(&[("HOME", "/")])), None);
        assert_eq!(codex_home(&env_of(&[])), None);
    }

    #[test]
    fn nothing_is_read_unless_the_launch_asked() {
        let payload = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str("/home/dev/.codex/sessions/x"))]);
        assert_eq!(status_for_event(&payload, env_of(&[("HOME", "/home/dev")])), None);
        assert_eq!(status_for_event(&payload, env_of(&[("HOME", "/home/dev"), (STATUS_FROM_ENV, "claude")])), None);
    }

    /// A folder of this test, 0700 whatever the umask.
    #[cfg(unix)]
    fn folder(name: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let p = std::env::temp_dir().join(format!("aicc-codex-status-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).expect("a folder");
        std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o700)).expect("its mode");
        p
    }

    /// The session file of `home`, its day folder made.
    #[cfg(unix)]
    fn file_in(home: &Path) -> PathBuf {
        let day = home.join("sessions/2026/12/02");
        std::fs::create_dir_all(&day).expect("the day folder");
        day.join(format!("rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"))
    }

    #[cfg(unix)]
    #[test]
    fn the_hook_event_reads_the_one_file_of_its_conversation() {
        let home = folder("event");
        let file = file_in(&home);
        std::fs::write(&file, rollout()).expect("write");
        let home_s = home.to_str().expect("a UTF-8 path").to_string();
        let file_s = file.to_str().expect("a UTF-8 path").to_string();
        let env = move |name: &str| match name {
            STATUS_FROM_ENV => Some(STATUS_FROM_CODEX.to_string()),
            CODEX_HOME_ENV => Some(home_s.clone()),
            _ => None,
        };
        let payload = Value::obj(vec![("hook_event_name", Value::str("Stop")), ("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&file_s))]);
        let status = status_for_event(&payload, &env).expect("a status");
        assert_eq!(status.get("model").and_then(Value::as_str), Some("gpt-5.5"));
        // Another conversation's event names no file of this one.
        let other = Value::obj(vec![("session_id", Value::str("019a1b2c-3d4e-7f80-9a1b-000000000000")), ("transcript_path", Value::str(&file_s))]);
        assert_eq!(status_for_event(&other, &env), None);
        std::fs::remove_dir_all(&home).expect("clean up");
    }

    #[cfg(unix)]
    #[allow(unsafe_code)]
    fn mkfifo(path: &Path) {
        use std::os::unix::ffi::OsStrExt;
        let c = std::ffi::CString::new(path.as_os_str().as_bytes()).expect("a path with no NUL");
        assert_eq!(unsafe { libc::mkfifo(c.as_ptr(), 0o600) }, 0, "mkfifo {}", path.display());
    }

    /// A CODEX_HOME reached through a link: Codex names its file by the
    /// resolved folder, which is matched and walked; the given path still
    /// works too, and a link to another folder than the one named is no way in.
    #[cfg(unix)]
    #[test]
    fn a_linked_codex_home_is_matched_by_its_resolved_folder() {
        use std::os::unix::fs::symlink;
        let real = folder("resolved");
        let file = file_in(&real);
        std::fs::write(&file, rollout()).expect("write");
        let link = std::env::temp_dir().join(format!("aicc-codex-status-link-{}", std::process::id()));
        let _ = std::fs::remove_file(&link);
        symlink(&real, &link).expect("a home link");
        // Codex names its file by the resolved path (the temp folder itself may sit under a link).
        let named = std::fs::canonicalize(&file).expect("resolved").to_str().expect("a UTF-8 path").to_string();
        let link_s = link.to_str().expect("a UTF-8 path").to_string();
        let env = move |name: &str| match name {
            STATUS_FROM_ENV => Some(STATUS_FROM_CODEX.to_string()),
            CODEX_HOME_ENV => Some(link_s.clone()),
            _ => None,
        };
        let payload = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&named))]);
        let status = status_for_event(&payload, &env).expect("a status through the resolved home");
        assert_eq!(status.get("model").and_then(Value::as_str), Some("gpt-5.5"));
        // The file named through the link as given reads too.
        let through = link.join("sessions/2026/12/02").join(file.file_name().expect("a name"));
        let as_given = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(through.to_str().expect("a UTF-8 path")))]);
        assert!(status_for_event(&as_given, &env).is_some(), "the given home");
        // A file outside the home, resolved or given, is not read.
        let outside = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str("/etc/sessions/2026/12/02/x.jsonl"))]);
        assert_eq!(status_for_event(&outside, &env), None);
        assert_eq!(resolved_home(&std::fs::canonicalize(&real).expect("resolved")), None, "the same path is no other home");
        std::fs::remove_file(&link).expect("the link goes");
        std::fs::remove_dir_all(&real).expect("clean up");
    }

    /// An account's folder on a machine (2.1.3-beta.25 phase 4) holds
    /// `sessions` as a link to `~/.codex/sessions`, as the app's account
    /// script makes it, and Codex names its file through that link: that link
    /// is followed, to that folder only, which must be a folder of this user's
    /// own and not a link, with no link below it.
    #[cfg(unix)]
    #[test]
    fn an_account_folders_sessions_link_to_the_users_own_folder_is_walked() {
        use std::os::unix::fs::symlink;
        let user = folder("account");
        let shared = user.join(SHARED_SESSIONS);
        let file = file_in(&user.join(".codex"));
        std::fs::write(&file, rollout()).expect("write");
        let account = user.join(".aicc/accounts/acct-0123456789abcdef");
        std::fs::create_dir_all(&account).expect("the account's folder");
        // The account script's link: `ln -s "$HOME/.codex/sessions" "$Q/sessions"`.
        let link = account.join("sessions");
        symlink(&shared, &link).expect("the account's sessions link");
        let user_s = user.to_str().expect("a UTF-8 path").to_string();
        let account_s = account.to_str().expect("a UTF-8 path").to_string();
        let env = move |name: &str| match name {
            STATUS_FROM_ENV => Some(STATUS_FROM_CODEX.to_string()),
            CODEX_HOME_ENV => Some(account_s.clone()),
            "HOME" => Some(user_s.clone()),
            _ => None,
        };
        // Codex names its file under CODEX_HOME, through the link.
        let named = link.join("2026/12/02").join(file.file_name().expect("a name"));
        let named_s = named.to_str().expect("a UTF-8 path").to_string();
        let payload = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&named_s))]);
        let status = status_for_event(&payload, &env).expect("a status through the account's link");
        assert_eq!(status.get("model").and_then(Value::as_str), Some("gpt-5.5"));
        let me = crate::store::euid();
        assert!(read_tail(&account, &named, Some(shared.as_path()), me).is_some(), "the link to the shared folder");
        // With no shared folder to match it against, the link is no way in.
        assert_eq!(read_tail(&account, &named, None, me), None, "a link with no shared folder named");
        assert_eq!(read_tail(&account, &named, Some(shared.as_path()), me.wrapping_add(1)), None, "another user's link");
        // A link to another folder, holding the same file, is refused.
        let elsewhere = user.join("elsewhere");
        std::fs::copy(&file, file_in(&elsewhere)).expect("the same file elsewhere");
        std::fs::remove_file(&link).expect("the link goes");
        symlink(elsewhere.join("sessions"), &link).expect("a link elsewhere");
        assert_eq!(status_for_event(&payload, &env), None, "a link to another folder was followed");
        // A relative link to the same folder is not the app's own link either.
        std::fs::remove_file(&link).expect("the link goes");
        symlink("../../../.codex/sessions", &link).expect("a relative link");
        assert_eq!(status_for_event(&payload, &env), None, "a relative link was followed");
        // The shared folder itself a link: refused.
        std::fs::remove_file(&link).expect("the link goes");
        symlink(&shared, &link).expect("the account's sessions link again");
        let moved = user.join(".codex/sessions-real");
        std::fs::rename(&shared, &moved).expect("move the shared folder");
        symlink(&moved, &shared).expect("a shared folder link");
        assert_eq!(status_for_event(&payload, &env), None, "a linked shared folder was followed");
        std::fs::remove_file(&shared).expect("the shared link goes");
        std::fs::rename(&moved, &shared).expect("back");
        // A link below the shared folder: refused.
        let day = shared.join("2026/12/02");
        let day_moved = user.join("day-elsewhere");
        std::fs::rename(&day, &day_moved).expect("move the day");
        symlink(&day_moved, &day).expect("a day folder link");
        assert_eq!(status_for_event(&payload, &env), None, "a folder link below the shared folder was followed");
        std::fs::remove_file(&day).expect("the day link goes");
        std::fs::rename(&day_moved, &day).expect("back");
        // The control: as the app makes it, it reads again.
        assert!(status_for_event(&payload, &env).is_some(), "the control");
        std::fs::remove_dir_all(&user).expect("clean up");
    }

    /// The refusals: a link in the file's place or a folder's, another
    /// user's file, a FIFO, and a file over the bound.
    #[cfg(unix)]
    #[test]
    fn a_link_another_users_file_a_fifo_or_an_oversize_file_is_refused() {
        use std::os::unix::fs::symlink;
        let home = folder("refuse");
        let me = crate::store::euid();
        let file = file_in(&home);
        std::fs::write(&file, rollout()).expect("write");
        assert!(read_tail(&home, &file, None, me).is_some(), "the control: the file reads");
        assert_eq!(read_tail(&home, &file, None, me.wrapping_add(1)), None, "another user's file was read");
        // A link in the file's place.
        let real = home.join("elsewhere.jsonl");
        std::fs::rename(&file, &real).expect("move it");
        symlink(&real, &file).expect("a link");
        assert_eq!(read_tail(&home, &file, None, me), None, "a link was followed");
        std::fs::remove_file(&file).expect("the link goes");
        // A FIFO in its place: never opened, so nothing waits for a writer.
        mkfifo(&file);
        let asked = std::time::Instant::now();
        assert_eq!(read_tail(&home, &file, None, me), None, "a FIFO");
        assert!(asked.elapsed() < std::time::Duration::from_secs(2));
        std::fs::remove_file(&file).expect("the FIFO goes");
        // A link in a folder's place on the way.
        std::fs::rename(&real, &file).expect("back");
        let day = home.join("sessions/2026/12/02");
        let moved = home.join("day-elsewhere");
        std::fs::rename(&day, &moved).expect("move the day");
        symlink(&moved, &day).expect("a folder link");
        assert_eq!(read_tail(&home, &file, None, me), None, "a folder link was followed");
        std::fs::remove_file(&day).expect("the link goes");
        std::fs::rename(&moved, &day).expect("back");
        // Over the bound: a sparse file one byte past it is not read.
        let f = std::fs::OpenOptions::new().write(true).open(&file).expect("open");
        f.set_len(MAX_FILE_BYTES + 1).expect("grow");
        drop(f);
        assert_eq!(read_tail(&home, &file, None, me), None, "an oversize file was read");
        std::fs::remove_dir_all(&home).expect("clean up");
    }

    /// Only the end is read: a file larger than the tail gives its newest
    /// lines, the line cut at the start left out.
    #[cfg(unix)]
    #[test]
    fn only_the_last_512_kib_are_read() {
        let home = folder("tail");
        let file = file_in(&home);
        let old = r#"{"timestamp":"2026-12-01T00:00:00.000Z","type":"turn_context","payload":{"model":"old-model","effort":"low"}}"#;
        let filler = format!(r#"{{"type":"response_item","payload":{{"text":"{}"}}}}"#, "y".repeat(1000));
        let mut text = String::from(old);
        text.push('\n');
        while (text.len() as u64) < TAIL_BYTES + 4096 {
            text.push_str(&filler);
            text.push('\n');
        }
        text.push_str(&rollout());
        std::fs::write(&file, &text).expect("write");
        let tail = read_tail(&home, &file, None, crate::store::euid()).expect("its end");
        assert!(tail.len() as u64 <= TAIL_BYTES);
        assert!(tail.starts_with(b"{"), "the cut line was kept");
        let status = status_from_tail(&tail).expect("a status");
        assert_eq!(status.get("model").and_then(Value::as_str), Some("gpt-5.5"));
        std::fs::remove_dir_all(&home).expect("clean up");
    }
}
