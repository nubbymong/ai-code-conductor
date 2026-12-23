//! The status line of a Codex session through its holder (2.1.3-beta.25 plan
//! phase 3). Codex has no status line command; it writes
//! one session file per conversation, `rollout-<stamp>-<conversation>.jsonl`,
//! under `sessions/<year>/<month>/<day>/` in its home folder (`CODEX_HOME`,
//! else `~/.codex`), and the app on the user's own computer tails that file
//! (src/main/providers/codex/telemetry.ts). On another machine the hook mode
//! does the reading: at each of Codex's hook events, when the session's
//! launch set `AICC_HELPER_STATUS_FROM` to `codex-session-file`
//! (`STATUS_FROM_ENV`, `STATUS_FROM_CODEX`), it reads the one file the event
//! names for its own conversation (the whole of it at a session's start, a
//! prompt and a `Stop`, its last `TAIL_BYTES` at every other event) and posts
//! what it found as the session's status, as the status mode posts one
//! (`status::post`).
//!
//! Only numbers and labels leave the file: the model and effort of the
//! newest turn, the token counts and context window of the newest count, the
//! account's newest limits (their id, plan, use, window length and reset),
//! and that count's time; from 0.5.0 also the time of the line that gave
//! those limits (`limits.at`), the helper's own clock (`now`),
//! the newest report of each limit by
//! its id (at most 8, with the account's credits), the lines its completed
//! edits added and removed, and the conversation's time, the last two only
//! for a file of at most `MAX_COUNT_FILE_BYTES`. No text of the conversation,
//! no path, no folder.
//! Each label must be of its own short shape and each number a plain one
//! within its bounds; anything else is left out. From 0.5.0 also what the
//! conversation's settings say the session may do (`rights`: the running
//! turn's and the conversation's, each label from a closed list), which the
//! app shows on the session's mode pill (`status_at` leaves it out at a
//! start and a prompt, and the running turn's at a Stop).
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
//! A hook event at a turn's edges (a session's start, a prompt, a `Stop`) and
//! the holder's look read the whole file, to `MAX_COUNT_FILE_BYTES`, a larger
//! one only its end of that size (for the reports of its limits alone); every
//! other event, a tool's before and after among them, reads its last
//! `TAIL_BYTES` alone (`look_for`), and of a longer file posts the status's
//! first parts only. A line cut at the start is skipped. The end's lines are
//! read from the newest back for those first parts, a line over
//! `MAX_LINE_BYTES` is not parsed there, and that reading stops once every
//! part is found. Nothing is written or run.
//!
//! On Windows (from 0.5.0) the same read takes Windows paths: `CODEX_HOME`, or
//! `.codex` under `USERPROFILE`, a drive path of plain names; no link or
//! junction is followed below `sessions`, which itself may be one to the
//! user's own `.codex\sessions`. The owner of a file is not read there, as
//! the field mode's file is not.
//!
//! While a turn runs, and once after it, the holder reads the same file
//! itself (`Watch`).

use crate::json::{self, Value};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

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
/// The most of the file's end read at a tool's event, and searched for the
/// status's first parts in any read: 512 KiB.
pub const TAIL_BYTES: u64 = 512 * 1024;
/// A line longer than this is not parsed (a count or a turn's settings is a
/// few hundred bytes; a longer line is a response's text).
pub const MAX_LINE_BYTES: usize = 64 * 1024;
/// The largest count posted: 2^53 - 1, the largest the app reads exactly.
pub const MAX_COUNT: u64 = 9_007_199_254_740_991;
/// The most limits `reports` holds, the account's own among them.
pub const MAX_REPORTS: usize = 8;
/// A file larger than this is not read whole, so its lines and time are not
/// counted: 32 MiB.
pub const MAX_COUNT_FILE_BYTES: u64 = 32 * 1024 * 1024;
/// An edit's line longer than this leaves the lines and the time out: 8 MiB.
pub const MAX_EDIT_LINE_BYTES: usize = 8 * 1024 * 1024;
/// How often the holder looks at the session file while a turn runs.
pub const LOOK_EVERY: Duration = Duration::from_secs(15);
/// The account's own limit, as Codex names it; a report with no id is its.
const ACCOUNT_LIMIT: &str = "codex";

/// The status for one hook event's `payload`, as the session's environment
/// (`env`) has it: None when the launch did not ask for it, the event names
/// no conversation and file of the right shape, the file is refused, or
/// nothing in its end reads.
pub fn status_for_event(payload: &Value, env: impl Fn(&str) -> Option<String>) -> Option<Value> {
    status_of(&named_file(payload, env)?, None, Look::Whole)
}

/// How much of the session file one read takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Look {
    /// Its last `TAIL_BYTES`: what a tool's event costs. Of a longer file,
    /// the status's first parts alone, no reports, lines or time.
    End,
    /// The whole of it, to `MAX_COUNT_FILE_BYTES`: a turn's edges and the
    /// holder's look.
    Whole,
}

/// The read for one hook event: the whole file at a turn's edges, its end at
/// every other event, which comes before and after every tool call.
pub fn look_for(kind: &str) -> Look {
    match kind {
        "SessionStart" | "UserPromptSubmit" | "Stop" => Look::Whole,
        _ => Look::End,
    }
}

/// The status one hook event's read posts. At a session's start and at a
/// prompt the record's newest rights may be the last run's (this run has
/// written none yet), so none are sent then. At a Stop the turn is over,
/// whether or not the record says so yet: its rights are left out, the
/// conversation's stand.
pub fn status_at(named: &Named, started: Option<u64>, kind: &str) -> Option<Value> {
    let status = status_of(named, started, look_for(kind))?;
    if !matches!(kind, "SessionStart" | "UserPromptSubmit" | "Stop") {
        return Some(status);
    }
    let Value::Obj(mut members) = status else { return None };
    if kind == "Stop" {
        for (key, value) in members.iter_mut() {
            if let (true, Value::Obj(rights)) = (key == "rights", value) {
                rights.retain(|(k, _)| k != "turn");
            }
        }
        members.retain(|(k, v)| k != "rights" || !matches!(v, Value::Obj(r) if r.is_empty()));
    } else {
        members.retain(|(k, _)| k != "rights");
    }
    members.iter().any(|(k, _)| k != "now").then(|| Value::Obj(members))
}

/// The session file one event named, with the home it is under and, when
/// there is one, the user's own sessions folder. Nothing of it is opened yet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Named {
    home: PathBuf,
    path: PathBuf,
    shared: Option<PathBuf>,
}

/// The file `payload` names, when the launch asked (`env`) and the event
/// names a conversation and its one file of Codex's shape; None otherwise.
pub fn named_file(payload: &Value, env: impl Fn(&str) -> Option<String>) -> Option<Named> {
    if env(STATUS_FROM_ENV).as_deref() != Some(STATUS_FROM_CODEX) {
        return None;
    }
    let conversation = payload.get("session_id").and_then(Value::as_str).filter(|c| conversation_id(c))?;
    let named = payload.get("transcript_path").and_then(Value::as_str)?;
    named_here(&env, named, conversation)
}

#[cfg(unix)]
fn named_here(env: &impl Fn(&str) -> Option<String>, named: &str, conversation: &str) -> Option<Named> {
    let home = codex_home(env)?;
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
    Some(Named { home, path, shared: shared_sessions(env) })
}

#[cfg(not(unix))]
fn named_here(env: &impl Fn(&str) -> Option<String>, named: &str, conversation: &str) -> Option<Named> {
    let home = codex_home_windows(env)?;
    // As on the other systems: a CODEX_HOME given is resolved by Codex.
    let given_home = env(CODEX_HOME_ENV).is_some_and(|h| !h.is_empty());
    let (home, path) = match windows_session_file(&home, named, conversation) {
        Some(path) => (home, path),
        None if given_home => {
            let real = std::fs::canonicalize(&home).ok()?;
            let real = windows_home(real.to_str()?)?;
            let path = windows_session_file(&real, named, conversation)?;
            (real, path)
        }
        None => return None,
    };
    let shared = env("USERPROFILE").and_then(|u| windows_home(&u)).map(|u| PathBuf::from(format!("{u}\\.codex\\sessions")));
    Some(Named { home: PathBuf::from(home), path, shared })
}

/// The file opened, by the walk at the top of this file, and its length.
#[cfg(unix)]
fn open_named(named: &Named) -> Option<(std::fs::File, u64)> {
    open_session(&named.home, &named.path, named.shared.as_deref(), crate::store::euid())
}

#[cfg(not(unix))]
fn open_named(named: &Named) -> Option<(std::fs::File, u64)> {
    open_session_windows(named)
}

/// The length of the named file, when it is one the walk takes.
pub fn file_len(named: &Named) -> Option<u64> {
    open_named(named).map(|(_, len)| len)
}

/// The status the named file gives now, read as `look` says. `started`: when
/// the holder started, in milliseconds since 1970, for the conversation's time
/// (None: no time).
pub fn status_of(named: &Named, started: Option<u64>, look: Look) -> Option<Value> {
    use std::io::{Read, Seek, SeekFrom};
    let (mut file, len) = open_named(named)?;
    let most = match look {
        Look::End => TAIL_BYTES,
        Look::Whole => MAX_COUNT_FILE_BYTES,
    };
    // A longer file: its end of that size.
    let start = len.saturating_sub(most);
    let whole = start == 0;
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.take(len - start).read_to_end(&mut bytes).ok()?;
    if start > 0 {
        let cut = bytes.iter().position(|&b| b == b'\n').map_or(bytes.len(), |i| i + 1);
        bytes.drain(..cut);
    }
    let now = crate::store::now_ms();
    // The end of a longer file: its newest parts alone. Reports from a part of
    // it would replace what the whole file said of the other limits.
    if !whole && look == Look::End {
        let mut members = members_of(found_in(&bytes));
        if let Some(rights) = rights_in(&bytes, false) {
            members.push(("rights", rights));
        }
        if members.is_empty() {
            return None;
        }
        members.push(("now", Value::uint(now.min(MAX_COUNT))));
        return Some(Value::obj(members));
    }
    status_from_file(&bytes, whole, started, now)
}

/// The status from what was read of a file: `status_from_tail` of its end,
/// with the newest report of each limit, and, when `bytes` are the `whole`
/// file, the lines and the time.
pub fn status_from_file(bytes: &[u8], whole: bool, started: Option<u64>, now: u64) -> Option<Value> {
    let mut start = bytes.len().saturating_sub(TAIL_BYTES as usize);
    if start > 0 {
        start += bytes[start..].iter().position(|&b| b == b'\n').map_or(bytes.len() - start, |i| i + 1);
    }
    let mut members = members_of(found_in(&bytes[start..]));
    if let Some(rights) = rights_in(bytes, whole) {
        members.push(("rights", rights));
    }
    let reports = reports_of(bytes);
    if !reports.is_empty() {
        members.push(("reports", Value::Arr(reports)));
    }
    if members.is_empty() {
        return None;
    }
    // The helper's own clock when this was read: the app dates each report by it, whatever its own clock says.
    members.push(("now", Value::uint(now.min(MAX_COUNT))));
    if whole {
        if let Some(counted) = counted_in(bytes, started) {
            members.push(("lines", Value::obj(vec![("added", Value::uint(counted.added.min(MAX_COUNT))), ("removed", Value::uint(counted.removed.min(MAX_COUNT)))])));
            if let Some(from) = counted.from {
                let ms = now.saturating_sub(from).saturating_add(counted.done_ms);
                members.push(("ms", Value::uint(ms.min(MAX_COUNT))));
            }
        }
    }
    Some(Value::obj(members))
}

/// A line that holds `mark`.
fn holds(line: &[u8], mark: &[u8]) -> bool {
    line.windows(mark.len()).any(|w| w == mark)
}

/// One limit's newest report, as it is collected.
struct Report {
    id: String,
    name: Option<Value>,
    plan: Option<Value>,
    at: Option<Value>,
    primary: Option<Value>,
    secondary: Option<Value>,
    /// The account's own limit only: its credits, `null` for none now.
    credits: Option<Value>,
}

impl Report {
    fn to_value(self) -> Value {
        let mut members = vec![("id", Value::str(&self.id))];
        for (k, v) in [("name", self.name), ("plan", self.plan), ("at", self.at), ("primary", self.primary), ("secondary", self.secondary), ("credits", self.credits)] {
            if let Some(v) = v {
                members.push((k, v));
            }
        }
        Value::obj(members)
    }
}

/// What a report says of the account's credits: None for no statement,
/// `{"none":true}` for none now, else the two flags and the balance.
fn credits_of(rl: &Value) -> Option<Value> {
    let c = rl.get("credits")?;
    let (has, unlimited) = match (c.get("has_credits").and_then(Value::as_bool), c.get("unlimited").and_then(Value::as_bool)) {
        (Some(has), Some(unlimited)) => (has, unlimited),
        _ => return Some(Value::obj(vec![("none", Value::Bool(true))])),
    };
    let mut members = vec![("has", Value::Bool(has)), ("unlimited", Value::Bool(unlimited))];
    if let Some(balance) = label(c.get("balance"), 26, |b| b.is_ascii_digit() || b == b'.') {
        members.push(("balance", balance));
    }
    Some(Value::obj(members))
}

/// A limit's name: 1 to 40 characters, none a control character.
fn limit_name(v: Option<&Value>) -> Option<Value> {
    let s = v?.as_str()?.trim();
    (!s.is_empty() && s.chars().count() <= 40 && !s.chars().any(char::is_control)).then(|| Value::str(s))
}

/// The newest report of each limit by its id, newest first: at most
/// `MAX_REPORTS`, a place always kept for the account's own.
fn reports_of(bytes: &[u8]) -> Vec<Value> {
    let mut found: Vec<Report> = Vec::new();
    for line in bytes.split(|&b| b == b'\n').rev() {
        if line.len() > MAX_LINE_BYTES || !holds(line, b"\"rate_limits\"") {
            continue;
        }
        let v = match json::parse(line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let p = match v.get("payload") {
            Some(p) if v.get("type").and_then(Value::as_str) == Some("event_msg") && p.get("type").and_then(Value::as_str) == Some("token_count") => p,
            _ => continue,
        };
        let rl = match p.get("rate_limits") {
            Some(rl @ Value::Obj(_)) => rl,
            _ => continue,
        };
        let id = match rl.get("limit_id") {
            None | Some(Value::Null) => ACCOUNT_LIMIT.to_string(),
            some => match label(some, 64, |b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-').and_then(|v| v.as_str().map(str::to_string)) {
                Some(id) => id,
                None => continue,
            },
        };
        let primary = limit_window(rl.get("primary"));
        let secondary = limit_window(rl.get("secondary"));
        let credits = if id == ACCOUNT_LIMIT { credits_of(rl) } else { None };
        let windows = primary.is_some() || secondary.is_some();
        if !windows && credits.is_none() {
            continue;
        }
        if let Some(held) = found.iter_mut().find(|r| r.id == id) {
            // An older report gives only what the newer ones left unsaid:
            // the windows of an account's limit whose newest report was its
            // credits alone, and the credits of one that said none of them.
            if windows && held.primary.is_none() && held.secondary.is_none() {
                held.primary = primary;
                held.secondary = secondary;
                held.name = limit_name(rl.get("limit_name"));
                held.plan = label(rl.get("plan_type"), 32, |b| b.is_ascii_lowercase() || b == b'_');
                held.at = instant(v.get("timestamp"));
            }
            if held.credits.is_none() {
                held.credits = credits;
            }
            continue;
        }
        let others = found.iter().filter(|r| r.id != ACCOUNT_LIMIT).count();
        if id != ACCOUNT_LIMIT && others >= MAX_REPORTS - 1 {
            continue;
        }
        found.push(Report {
            id,
            name: limit_name(rl.get("limit_name")),
            plan: label(rl.get("plan_type"), 32, |b| b.is_ascii_lowercase() || b == b'_'),
            at: instant(v.get("timestamp")),
            primary,
            secondary,
            credits,
        });
    }
    found.into_iter().map(Report::to_value).collect()
}

/// How many lines `text` holds (a last line with no line end counts).
fn text_lines(text: &str) -> u64 {
    if text.is_empty() {
        return 0;
    }
    let breaks = text.matches('\n').count() as u64;
    if text.ends_with('\n') {
        breaks
    } else {
        breaks + 1
    }
}

/// `<start>` or `<start>,<count>` of a hunk's header: the count (1 when left
/// out) and what follows.
fn hunk_range(s: &str) -> Option<(u64, &str)> {
    let n = s.bytes().take_while(u8::is_ascii_digit).count();
    if n == 0 {
        return None;
    }
    let rest = &s[n..];
    match rest.strip_prefix(',') {
        Some(c) => {
            let m = c.bytes().take_while(u8::is_ascii_digit).count();
            Some((c[..m].parse().ok()?, &c[m..]))
        }
        None => Some((1, rest)),
    }
}

/// The old and new line counts of `@@ -a,b +c,d @@`.
fn hunk_header(line: &str) -> Option<(u64, u64)> {
    let (old, rest) = hunk_range(line.strip_prefix("@@ -")?)?;
    let (new, rest) = hunk_range(rest.strip_prefix(" +")?)?;
    rest.starts_with(" @@").then_some((old, new))
}

/// The lines one unified diff adds and removes: only lines inside a hunk, each
/// hunk read for the lines its header counts (as the app counts a local file,
/// src/main/providers/codex/telemetry.ts).
fn diff_lines(diff: &str) -> (u64, u64) {
    let (mut added, mut removed, mut old_left, mut new_left) = (0u64, 0u64, 0u64, 0u64);
    for line in diff.split('\n') {
        if old_left > 0 || new_left > 0 {
            match line.bytes().next() {
                Some(b'+') => {
                    added += 1;
                    new_left = new_left.saturating_sub(1);
                    continue;
                }
                Some(b'-') => {
                    removed += 1;
                    old_left = old_left.saturating_sub(1);
                    continue;
                }
                Some(b' ') | None => {
                    old_left = old_left.saturating_sub(1);
                    new_left = new_left.saturating_sub(1);
                    continue;
                }
                Some(b'\\') => continue,
                _ => {
                    old_left = 0;
                    new_left = 0;
                }
            }
        }
        if let Some((old, new)) = hunk_header(line) {
            old_left = old;
            new_left = new;
        }
    }
    (added, removed)
}

/// Milliseconds since 1970 (UTC) of an instant as Codex stamps a line.
fn epoch_ms(v: Option<&Value>) -> Option<u64> {
    let stamp = instant(v)?;
    let s = stamp.as_str()?;
    let n = |a: usize, b: usize| s.get(a..b).and_then(|x| x.parse::<u64>().ok());
    let (y, m, d) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    let (h, min, sec) = (n(11, 13)?, n(14, 16)?, n(17, 19)?);
    if y < 1970 || !(1..=12).contains(&m) || !(1..=31).contains(&d) || h > 23 || min > 59 || sec > 60 {
        return None;
    }
    // Days from 1970-01-01, by the years counted from March.
    let from_march = if m <= 2 { y - 1 } else { y };
    let era = from_march / 400;
    let year = from_march - era * 400;
    let day_of_year = (153 * ((m + 9) % 12) + 2) / 5 + d - 1;
    let days = era * 146_097 + year * 365 + year / 4 - year / 100 + day_of_year - 719_468;
    let fraction = s.get(20..s.len() - 1).unwrap_or("");
    let ms = fraction.bytes().take(3).fold((0u64, 100u64), |(sum, scale), b| (sum + u64::from(b - b'0') * scale, scale / 10)).0;
    Some((days * 86_400 + h * 3600 + min * 60 + sec) * 1000 + ms)
}

/// What the whole file counts.
struct Counted {
    added: u64,
    removed: u64,
    /// The time of the turns recorded as done before `from`.
    done_ms: u64,
    /// Where this session's own time begins: when the holder started, or when
    /// the conversation did if that was later. None: no start was given.
    from: Option<u64>,
}

/// The lines the completed edits added and removed, and the time. None when an
/// edit's line is over `MAX_EDIT_LINE_BYTES`: a part is never given.
fn counted_in(bytes: &[u8], started: Option<u64>) -> Option<Counted> {
    let mut out = Counted { added: 0, removed: 0, done_ms: 0, from: started };
    for line in bytes.split(|&b| b == b'\n') {
        let edit = holds(line, b"\"FileChange\"");
        if edit && line.len() > MAX_EDIT_LINE_BYTES {
            return None;
        }
        let turn = !edit && line.len() <= MAX_LINE_BYTES && (holds(line, b"\"task_complete\"") || holds(line, b"\"session_meta\""));
        if !edit && !turn {
            continue;
        }
        let v = match json::parse(line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        let kind = v.get("type").and_then(Value::as_str);
        if kind == Some("session_meta") {
            out.from = match (out.from, epoch_ms(v.get("timestamp"))) {
                (Some(started), Some(began)) => Some(started.max(began)),
                (from, _) => from,
            };
            continue;
        }
        let p = match v.get("payload") {
            Some(p) if kind == Some("event_msg") => p,
            _ => continue,
        };
        match p.get("type").and_then(Value::as_str) {
            Some("task_complete") => {
                let before = matches!((epoch_ms(v.get("timestamp")), out.from), (Some(at), Some(from)) if at < from);
                if before {
                    out.done_ms = out.done_ms.saturating_add(p.get("duration_ms").and_then(Value::as_u64).unwrap_or(0));
                }
            }
            Some("item_completed") => {
                let changes = p
                    .get("item")
                    .filter(|i| i.get("type").and_then(Value::as_str) == Some("FileChange") && i.get("status").and_then(Value::as_str) == Some("completed"))
                    .and_then(|i| i.get("changes"));
                if let Some(Value::Obj(files)) = changes {
                    for (_, change) in files {
                        if let Some(diff) = change.get("unified_diff").and_then(Value::as_str) {
                            let (added, removed) = diff_lines(diff);
                            out.added = out.added.saturating_add(added);
                            out.removed = out.removed.saturating_add(removed);
                            continue;
                        }
                        let content = change.get("content").and_then(Value::as_str);
                        match (change.get("type").and_then(Value::as_str), content) {
                            (Some("add"), Some(text)) => out.added = out.added.saturating_add(text_lines(text)),
                            (Some("delete"), Some(text)) => out.removed = out.removed.saturating_add(text_lines(text)),
                            _ => {}
                        }
                    }
                }
            }
            _ => {}
        }
    }
    Some(out)
}

/// What the holder reads of a Codex session while a turn runs: from a prompt
/// or tool event of the main agent until its `Stop`, the last session file an
/// event named, looked at every `LOOK_EVERY` and read only when its size
/// changed since it was last looked at. One more look, of whatever size,
/// follows the `Stop` `LOOK_EVERY` later, for figures Codex wrote after its
/// hook had read the file; a new turn drops it. A conversation that starts
/// outside a turn drops it too and forgets the file.
#[derive(Debug)]
pub struct Watch {
    /// The session's environment as its launch gave it.
    env: Vec<(String, String)>,
    /// The holder's own environment is under it (`envBase`, Windows).
    own_env: bool,
    named: Option<Named>,
    working: bool,
    /// The one look still owed after a turn's `Stop`.
    owed: bool,
    looked: Option<Instant>,
    size: Option<u64>,
    busy: bool,
    /// Counts each `Stop` and each turn begun after one: what a look read may
    /// be posted only while it stands.
    turn: u64,
}

impl Watch {
    /// A watch for a launch that asked for its status from Codex's file.
    pub fn new(env: &[(String, String)], own_env: bool) -> Option<Watch> {
        let watch = Watch { env: env.to_vec(), own_env, named: None, working: false, owed: false, looked: None, size: None, busy: false, turn: 0 };
        (watch.var(STATUS_FROM_ENV).as_deref() == Some(STATUS_FROM_CODEX)).then_some(watch)
    }

    /// One variable of the session's environment (names without regard to
    /// case on Windows).
    fn var(&self, name: &str) -> Option<String> {
        let given = self.env.iter().rev().find(|(k, _)| if cfg!(windows) { k.eq_ignore_ascii_case(name) } else { k == name });
        match given {
            Some((_, v)) => Some(v.clone()),
            None if self.own_env => std::env::var(name).ok(),
            None => None,
        }
    }

    /// One hook event at `now`. A subagent's event (it names `agent_id`) is
    /// not the main agent's turn. The hook mode reads the whole file at a
    /// prompt, so the first look is `LOOK_EVERY` after it; at a tool's event
    /// it reads the end alone, so the look keeps its own time however often
    /// those come.
    pub fn hook(&mut self, kind: &str, payload: &Value, now: Instant) {
        if payload.get("agent_id").is_some() {
            return;
        }
        match kind {
            "UserPromptSubmit" | "PreToolUse" | "PostToolUse" => {
                if !self.working {
                    self.drop_owed();
                }
                let found = named_file(payload, |name| self.var(name));
                if let Some(named) = found {
                    if self.named.as_ref() != Some(&named) {
                        self.size = None;
                    }
                    self.named = Some(named);
                    self.working = true;
                    if kind == "UserPromptSubmit" || self.looked.is_none() {
                        self.looked = Some(now);
                    }
                }
            }
            "Stop" => {
                let found = named_file(payload, |name| self.var(name));
                if let Some(named) = found {
                    self.named = Some(named);
                }
                self.working = false;
                self.turn += 1;
                self.owed = self.named.is_some();
                self.looked = Some(now);
            }
            // Another conversation: the last one's figures are not sent after
            // its start, and its file is forgotten, so a `Stop` that names none
            // owes no look at it.
            "SessionStart" if !self.working => {
                self.drop_owed();
                self.named = None;
                self.size = None;
            }
            _ => {}
        }
    }

    /// The look owed to a turn that ended is dropped, and one still out posts
    /// nothing.
    fn drop_owed(&mut self) {
        self.owed = false;
        self.turn += 1;
    }

    /// The file to look at now, and the turn the look is of, when a turn runs
    /// or its last look is owed, and `LOOK_EVERY` has passed; nothing more is
    /// due until `looked_at` is told.
    pub fn due(&mut self, now: Instant) -> Option<(Named, u64)> {
        if !(self.working || self.owed) || self.busy || self.looked.is_some_and(|t| now.saturating_duration_since(t) < LOOK_EVERY) {
            return None;
        }
        let named = self.named.clone()?;
        if self.owed {
            // Read whatever its size: a look still out at the `Stop` noted one
            // and posted nothing.
            self.owed = false;
            self.size = None;
        }
        self.looked = Some(now);
        self.busy = true;
        Some((named, self.turn))
    }

    /// Whether what a look read may still be posted: no `Stop` and no new
    /// turn since it was taken. After either, the hook mode's own status is
    /// the newer one.
    pub fn still(&self, turn: u64) -> bool {
        self.turn == turn
    }

    /// The length found at a look: true when the file is to be read.
    pub fn looked_at(&mut self, size: Option<u64>) -> bool {
        self.busy = false;
        if size.is_none() || size == self.size {
            return false;
        }
        self.size = size;
        true
    }
}

/// A `\\?\` prefix dropped (Codex resolves a home it is given).
fn verbatim_off(path: &str) -> &str {
    path.strip_prefix("\\\\?\\").unwrap_or(path)
}

/// On Windows: a home folder as a drive path of plain names (`C:\Users\u`),
/// `/` read as `\` and no separator at its end; None for anything else.
pub fn windows_home(home: &str) -> Option<String> {
    let home = verbatim_off(home).replace('/', "\\");
    let home = home.trim_end_matches('\\');
    let b = home.as_bytes();
    let drive = b.len() >= 4 && b.len() <= 4096 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    (drive && home[3..].split('\\').all(crate::field::plain_windows_name)).then(|| home.to_string())
}

/// On Windows: Codex's home folder, `CODEX_HOME` when it is set, else
/// `.codex` under `USERPROFILE`.
pub fn codex_home_windows(env: &impl Fn(&str) -> Option<String>) -> Option<String> {
    if let Some(home) = env(CODEX_HOME_ENV).filter(|h| !h.is_empty()) {
        return windows_home(&home);
    }
    Some(format!("{}\\.codex", windows_home(&env("USERPROFILE")?)?))
}

/// On Windows: the session file `named` is, when it is Codex's one file for
/// `conversation` under `home` (a drive path, as `windows_home` gives it). The
/// drive letter is compared without case. Pure, so its tests run everywhere.
pub fn windows_session_file(home: &str, named: &str, conversation: &str) -> Option<PathBuf> {
    let named = verbatim_off(named).replace('/', "\\");
    let head = named.as_bytes().get(..home.len())?;
    let (drive, rest) = (home.as_bytes().first()?, home.as_bytes().get(1..)?);
    if !head.first()?.eq_ignore_ascii_case(drive) || head.get(1..)? != rest {
        return None;
    }
    let below = named.get(home.len()..)?.strip_prefix("\\sessions\\")?;
    let parts: Vec<&str> = below.split('\\').collect();
    rollout_names(&parts, conversation).then(|| PathBuf::from(format!("{home}\\sessions\\{}", parts.join("\\"))))
}

/// The Windows walk (see the top of this file).
#[cfg(not(unix))]
fn open_session_windows(named: &Named) -> Option<(std::fs::File, u64)> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    /// The attribute of a link, a junction and every other reparse point.
    const REPARSE_POINT: u32 = 0x400;
    /// Open the reparse point itself, never what it leads to.
    const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    let linked = |md: &std::fs::Metadata| md.file_attributes() & REPARSE_POINT != 0;
    let given = named.home.join("sessions");
    let parts: Vec<_> = named.path.strip_prefix(&given).ok()?.components().collect();
    if parts.len() != 4 {
        return None;
    }
    let mut folder = given;
    if linked(&std::fs::symlink_metadata(&folder).ok()?) {
        // The app's account folder's link, to the user's own sessions folder.
        let shared = named.shared.as_ref()?;
        if std::fs::canonicalize(&folder).ok()? != std::fs::canonicalize(shared).ok()? {
            return None;
        }
        folder = shared.clone();
    }
    for (i, part) in parts.iter().enumerate() {
        let md = std::fs::symlink_metadata(&folder).ok()?;
        if !md.is_dir() || linked(&md) {
            return None;
        }
        if i < 3 {
            folder = folder.join(part);
        }
    }
    let path = folder.join(parts[3]);
    let seen = std::fs::symlink_metadata(&path).ok()?;
    if !seen.is_file() || linked(&seen) || seen.len() > MAX_FILE_BYTES {
        return None;
    }
    let file = std::fs::OpenOptions::new().read(true).custom_flags(OPEN_REPARSE_POINT).open(&path).ok()?;
    let md = file.metadata().ok()?;
    (md.is_file() && !linked(&md) && md.len() <= MAX_FILE_BYTES).then(|| (file, md.len()))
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
    if !rollout_names(&parts, conversation) {
        return None;
    }
    Some(Path::new(home).join("sessions").join(parts[0]).join(parts[1]).join(parts[2]).join(parts[3]))
}

/// The four names below `sessions` of Codex's file for `conversation`.
fn rollout_names(parts: &[&str], conversation: &str) -> bool {
    if parts.len() != 4 {
        return false;
    }
    let digits = |s: &str, n: usize| s.len() == n && s.bytes().all(|b| b.is_ascii_digit());
    if !digits(parts[0], 4) || !digits(parts[1], 2) || !digits(parts[2], 2) {
        return false;
    }
    let stamp = parts[3].strip_prefix("rollout-").and_then(|s| s.strip_suffix(".jsonl")).and_then(|s| s.strip_suffix(conversation)).and_then(|s| s.strip_suffix('-'));
    matches!(stamp, Some(s) if !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_digit() || b == b'T' || b == b'-'))
}

/// The file at `path`, a session file under `home`, opened by the walk at the
/// top of this file, and its length: None when a folder on the way or the file
/// is refused. `shared`: the user's own sessions folder (`shared_sessions`),
/// the one folder `<home>/sessions` may be a link to. `me`: this user's id.
#[cfg(unix)]
fn open_session(home: &Path, path: &Path, shared: Option<&Path>, me: u32) -> Option<(std::fs::File, u64)> {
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
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY | libc::O_CLOEXEC)
        .open(&path)
        .ok()?;
    // Then the file opened, which must be the one looked at.
    let md = file.metadata().ok()?;
    if !md.is_file() || (md.dev(), md.ino()) != (named.dev(), named.ino()) || md.uid() != me || md.len() > MAX_FILE_BYTES {
        return None;
    }
    Some((file, md.len()))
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

/// The account's limits from one count's `rate_limits`, with `at`, the time
/// of the line that gave them, when it reads; None when neither window reads.
fn limits(v: Option<&Value>, at: Option<Value>) -> Option<Value> {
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
    if let Some(at) = at {
        members.push(("at", at));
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
                        found.limits = limits(p.get("rate_limits"), instant(line.get("timestamp")));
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
    let members = members_of(found_in(tail));
    (!members.is_empty()).then(|| Value::obj(members))
}

/// The newest of each part in `tail`.
fn found_in(tail: &[u8]) -> Found {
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
    found
}

/// The members of the parts found, in their order.
fn members_of(found: Found) -> Vec<(&'static str, Value)> {
    let mut members: Vec<(&'static str, Value)> = Vec::new();
    let Found { model, effort, window, tokens, last, at, limits } = found;
    for (k, v) in [("model", model), ("effort", effort), ("window", window), ("tokens", tokens), ("last", last), ("limits", limits), ("at", at)] {
        if let Some(v) = v {
            members.push((k, v));
        }
    }
    members
}

// -- what the session may do (2.1.3-beta.42, #847) ----------------------------
//
// The app reads the same lines on the user's own computer
// (src/main/providers/codex/rights.ts, which says why each rule is as it is); both are
// held to one table of lines (tests/fixtures/codex/rights-lines.json). Only
// labels from closed lists leave the file.

/// The rights one record's settings name. Anything not known is `other`,
/// never a named mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Rights {
    sandbox: &'static str,
    asks: &'static str,
    reviewer: &'static str,
    wider: bool,
    plan: bool,
}

impl Rights {
    fn to_value(self) -> Value {
        let mut members = vec![("sandbox", Value::str(self.sandbox)), ("asks", Value::str(self.asks)), ("reviewer", Value::str(self.reviewer))];
        if self.wider {
            members.push(("wider", Value::Bool(true)));
        }
        if self.plan {
            members.push(("plan", Value::Bool(true)));
        }
        Value::obj(members)
    }
}

fn object(v: Option<&Value>) -> Option<&Value> {
    v.filter(|v| matches!(v, Value::Obj(_)))
}

fn text<'a>(v: Option<&'a Value>, key: &str) -> Option<&'a str> {
    v.and_then(|v| v.get(key)).and_then(Value::as_str)
}

/// A path as compared: one separator, no end one, and no case on a Windows
/// drive path.
fn plain_path(p: &str) -> String {
    let s = p.replace('\\', "/");
    let s = s.trim_end_matches('/');
    let drive = s.len() >= 2 && s.as_bytes()[0].is_ascii_alphabetic() && s.as_bytes()[1] == b':';
    if drive {
        s.to_lowercase()
    } else {
        s.to_string()
    }
}

fn under(p: Option<&Value>, cwd: Option<&Value>) -> bool {
    let (Some(p), Some(cwd)) = (p.and_then(Value::as_str), cwd.and_then(Value::as_str)) else { return false };
    if cwd.is_empty() {
        return false;
    }
    let (a, b) = (plain_path(p), plain_path(cwd));
    !a.split('/').any(|part| part == "..") && (a == b || a.starts_with(&format!("{b}/")))
}

/// Whether a write entry of a permission profile is inside the project folder
/// or a temporary folder.
fn inside(entry: &Value, cwd: Option<&Value>) -> bool {
    let path = entry.get("path");
    match text(path, "type") {
        Some("special") => matches!(text(path.and_then(|p| p.get("value")), "kind"), Some("project_roots" | "current_working_directory" | "tmpdir" | "slash_tmp")),
        Some("path") => under(path.and_then(|p| p.get("path")), cwd),
        _ => false,
    }
}

/// The sandbox a permission profile gives, and whether it reaches further than
/// the project; None when it says nothing of the file system.
fn from_profile(profile: Option<&Value>, cwd: Option<&Value>) -> Option<(&'static str, bool)> {
    let p = object(profile)?;
    let network = text(Some(p), "network") == Some("enabled");
    match text(Some(p), "type") {
        Some("disabled") => return Some(("none", false)),
        Some("managed") => {}
        _ => return Some(("other", network)),
    }
    // A word of network or access this reading does not know may give more than any it does.
    let strange_network = p.get("network").is_some() && !network && text(Some(p), "network") != Some("restricted");
    let Some(fs) = object(p.get("file_system")) else { return strange_network.then_some(("other", false)) };
    match text(Some(fs), "type") {
        Some("unrestricted") => return Some(("none", false)),
        Some("restricted") => {}
        _ => return Some(("other", network)),
    }
    let Some(entries) = fs.get("entries").and_then(Value::as_array) else { return Some(("other", network)) };
    let writes: Vec<&Value> = entries.iter().filter(|e| text(Some(e), "access") == Some("write")).collect();
    let root = |e: &&Value| text(e.get("path"), "type") == Some("special") && text(e.get("path").and_then(|p| p.get("value")), "kind") == Some("root");
    if writes.iter().any(root) {
        return Some(("none", false));
    }
    let known = |e: &Value| matches!(text(Some(e), "access"), Some("read" | "write" | "deny" | "none"));
    if strange_network || entries.iter().any(|e| object(Some(e)).is_some() && !known(e)) {
        return Some(("other", network));
    }
    let sandbox = if writes.is_empty() { "read-only" } else { "workspace" };
    Some((sandbox, network || writes.iter().any(|e| !inside(e, cwd))))
}

/// The older form, `sandbox_policy`.
fn from_policy(policy: Option<&Value>, cwd: Option<&Value>) -> Option<(&'static str, bool)> {
    let p = object(policy)?;
    let sandbox = match text(Some(p), "type") {
        Some("read-only") => "read-only",
        Some("workspace-write") => "workspace",
        Some("danger-full-access") => "none",
        _ => "other",
    };
    let network = p.get("network_access").and_then(Value::as_bool) == Some(true);
    let outside = p.get("writable_roots").and_then(Value::as_array).is_some_and(|roots| roots.iter().any(|r| !under(Some(r), cwd)));
    Some((sandbox, sandbox != "none" && (network || outside)))
}

fn width(sandbox: &str) -> u8 {
    match sandbox {
        "read-only" => 0,
        "workspace" => 1,
        "none" => 2,
        _ => 3,
    }
}

/// The rights one record's settings name (a `turn_context`'s payload, or a
/// settings line's `thread_settings`); None when they name none at all.
fn rights_of(settings: Option<&Value>) -> Option<Rights> {
    let s = object(settings)?;
    if s.get("approval_policy").is_none() && s.get("permission_profile").is_none() && s.get("sandbox_policy").is_none() {
        return None;
    }
    let cwd = s.get("cwd");
    let read: Vec<(&'static str, bool)> = [from_profile(s.get("permission_profile"), cwd), from_policy(s.get("sandbox_policy"), cwd)].into_iter().flatten().collect();
    // The wider of the two forms, where a line has both.
    let mut widest: Option<&'static str> = None;
    for &(sandbox, _) in &read {
        if widest.map_or(true, |w| width(sandbox) > width(w)) {
            widest = Some(sandbox);
        }
    }
    let sandbox = widest.unwrap_or("other");
    Some(Rights {
        sandbox,
        asks: match s.get("approval_policy").and_then(Value::as_str) {
            Some("on-request") => "on-request",
            Some("never") => "never",
            _ => "other",
        },
        reviewer: match s.get("approvals_reviewer") {
            None | Some(Value::Null) => "user",
            Some(v) => match v.as_str() {
                Some("user") => "user",
                Some("auto_review" | "guardian_subagent") => "assistant",
                _ => "other",
            },
        },
        wider: sandbox != "none" && read.iter().any(|&(_, wider)| wider),
        plan: text(object(s.get("collaboration_mode")), "mode") == Some("plan"),
    })
}

/// A line of the record that bears on the rights.
enum RightsEvent {
    Start,
    End,
    Turn(Rights),
    Set(Rights),
}

fn rights_event(line: &Value) -> Option<RightsEvent> {
    let p = object(line.get("payload"))?;
    match line.get("type").and_then(Value::as_str)? {
        "turn_context" => rights_of(Some(p)).map(RightsEvent::Turn),
        "event_msg" => match text(Some(p), "type")? {
            "task_started" => Some(RightsEvent::Start),
            "task_complete" | "turn_aborted" => Some(RightsEvent::End),
            "thread_settings_applied" => rights_of(p.get("thread_settings")).map(RightsEvent::Set),
            _ => None,
        },
        _ => None,
    }
}

/// A turn's last line carries its whole answer, so these are read to the
/// longer bound.
fn bears_on_rights(line: &[u8]) -> bool {
    const MARKS: [&[u8]; 5] = [b"\"turn_context\"", b"\"task_started\"", b"\"task_complete\"", b"\"turn_aborted\"", b"\"thread_settings_applied\""];
    line.len() <= MAX_EDIT_LINE_BYTES && MARKS.iter().any(|m| holds(line, m))
}

/// `{"turn":..,"conv":..}` from what was read of a file, the newest line
/// first: the running turn's rights (none when no turn runs) and the
/// conversation's. A change of the settings is the conversation's at once; a
/// turn's own settings are the conversation's where no change came between the
/// turn's start and them. `whole`: the bytes are the whole file. None when
/// nothing reads, or a part of a file does not decide both (the app then keeps
/// what it had).
fn rights_in(bytes: &[u8], whole: bool) -> Option<Value> {
    // None until decided.
    let mut turn: Option<Option<Rights>> = None;
    let mut conv: Option<Rights> = None;
    // The newest turn's settings, waiting for its start.
    let mut pending: Option<Rights> = None;
    for line in bytes.split(|&b| b == b'\n').rev() {
        if turn.is_some() && conv.is_some() {
            break;
        }
        if !bears_on_rights(line) {
            continue;
        }
        let Some(event) = json::parse(line).ok().and_then(|v| rights_event(&v)) else { continue };
        match event {
            RightsEvent::End => {
                turn.get_or_insert(None);
            }
            RightsEvent::Start => {
                turn.get_or_insert(None);
                if conv.is_none() {
                    conv = pending.take();
                }
            }
            RightsEvent::Turn(rights) => {
                turn.get_or_insert(Some(rights));
                pending.get_or_insert(rights);
            }
            RightsEvent::Set(rights) => {
                conv.get_or_insert(rights);
            }
        }
    }
    if whole {
        conv = conv.or(pending);
    } else if turn.is_none() || conv.is_none() {
        return None;
    }
    let mut members = Vec::new();
    if let Some(Some(rights)) = turn {
        members.push(("turn", rights.to_value()));
    }
    if let Some(rights) = conv {
        members.push(("conv", rights.to_value()));
    }
    (!members.is_empty()).then(|| Value::obj(members))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The one table of lines the app's reading is held to as well
    /// (tests/unit/providers/codex/rights.test.ts).
    #[test]
    fn the_rights_read_as_the_apps_reading_does() {
        let table = json::parse(include_bytes!("../../tests/fixtures/codex/rights-lines.json")).expect("the table");
        let cases = table.get("cases").and_then(Value::as_array).expect("cases");
        assert!(cases.len() >= 20, "{} cases", cases.len());
        for case in cases {
            let name = case.get("name").and_then(Value::as_str).expect("a name");
            let lines: Vec<String> = case.get("lines").and_then(Value::as_array).expect("lines").iter().map(Value::to_json).collect();
            let got = rights_in(&file_of(&lines), true);
            for part in ["turn", "conv"] {
                let want = case.get(part).filter(|v| matches!(v, Value::Obj(_))).map(Value::to_json);
                assert_eq!(got.as_ref().and_then(|g| g.get(part)).map(Value::to_json), want, "{name}: {part}");
            }
        }
    }

    /// A part of a long file says nothing unless it decides both.
    #[test]
    fn a_part_of_a_file_that_decides_only_the_turn_says_nothing() {
        let turn = r#"{"type":"turn_context","payload":{"cwd":"/w","approval_policy":"never","sandbox_policy":{"type":"danger-full-access"}}}"#.to_string();
        let begun = r#"{"type":"event_msg","payload":{"type":"task_started"}}"#.to_string();
        assert_eq!(rights_in(&file_of(&[turn.clone()]), false), None);
        let full = r#"{"sandbox":"none","asks":"never","reviewer":"user"}"#;
        assert_eq!(rights_in(&file_of(&[begun, turn]), false).map(|v| v.to_json()), Some(format!(r#"{{"turn":{full},"conv":{full}}}"#)));
    }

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
                r#""limits":{"id":"codex","plan":"plus","primary":{"used":12.4,"minutes":300,"resets":1764640000},"secondary":{"used":40.6,"minutes":10080,"resets":1765000000},"at":"2026-12-02T01:00:00.000Z"},"#,
                r#""at":"2026-12-02T01:00:00.000Z"}"#
            )
        );
        let text = status.to_json();
        for never in ["/home", "secret", "answer", "id_rsa", "work", "session_meta"] {
            assert!(!text.contains(never), "{never} left the file");
        }
    }

    /// At a session's start and at a prompt the record's newest rights may be
    /// the last run's, so none are posted then; a tool's event and a turn's
    /// end post them.
    #[test]
    fn the_rights_are_posted_by_a_tool_s_event_and_a_stop_and_never_at_a_start_or_a_prompt() {
        let user = crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-codex-status-kinds-{}", std::process::id())));
        let day = crate::test_folder::made(&user.join(".codex").join("sessions").join("2026").join("12").join("02"));
        let file = day.join(format!("rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"));
        let settings = r#"{"timestamp":"2026-12-02T01:00:02.000Z","type":"event_msg","payload":{"type":"thread_settings_applied","thread_settings":{"cwd":"/home/dev/work","approval_policy":"on-request","approvals_reviewer":"user","sandbox_policy":{"type":"read-only"}}}}"#;
        std::fs::write(&file, format!("{}{settings}\n", rollout())).expect("write");
        let home = user.to_str().expect("a UTF-8 path").to_string();
        let env = |name: &str| match name {
            STATUS_FROM_ENV => Some(STATUS_FROM_CODEX.to_string()),
            "HOME" | "USERPROFILE" => Some(home.clone()),
            _ => None,
        };
        let payload = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(file.to_str().expect("a UTF-8 path")))]);
        let named = named_file(&payload, env).expect("the file named");
        for kind in ["SessionStart", "UserPromptSubmit"] {
            let status = status_at(&named, None, kind).expect("a status");
            assert!(status.get("rights").is_none(), "{kind}");
            assert!(status.get("model").is_some(), "{kind}: the rest is posted");
        }
        for kind in ["PreToolUse", "Stop"] {
            let status = status_at(&named, None, kind).expect("a status");
            assert!(status.get("rights").and_then(|r| r.get("conv")).is_some(), "{kind}");
        }
        std::fs::remove_dir_all(&user).expect("clean up");
    }

    /// The Stop hook can run before the turn's end is written: the ended turn's
    /// rights are not posted beside the conversation's, which may have been
    /// widened while it ran.
    #[test]
    fn a_stop_posts_the_conversation_s_rights_and_not_the_ending_turn_s() {
        let user = crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-codex-status-stop-{}", std::process::id())));
        let day = crate::test_folder::made(&user.join(".codex").join("sessions").join("2026").join("12").join("02"));
        let file = day.join(format!("rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"));
        let begun = r#"{"timestamp":"2026-12-02T01:00:02.000Z","type":"event_msg","payload":{"type":"task_started"}}"#;
        let turn = r#"{"timestamp":"2026-12-02T01:00:03.000Z","type":"turn_context","payload":{"cwd":"/home/dev/work","approval_policy":"on-request","approvals_reviewer":"user","sandbox_policy":{"type":"read-only"}}}"#;
        let widened = r#"{"timestamp":"2026-12-02T01:00:04.000Z","type":"event_msg","payload":{"type":"thread_settings_applied","thread_settings":{"cwd":"/home/dev/work","approval_policy":"never","approvals_reviewer":"user","sandbox_policy":{"type":"danger-full-access"}}}}"#;
        std::fs::write(&file, format!("{}{begun}\n{turn}\n{widened}\n", rollout())).expect("write");
        let home = user.to_str().expect("a UTF-8 path").to_string();
        let env = |name: &str| match name {
            STATUS_FROM_ENV => Some(STATUS_FROM_CODEX.to_string()),
            "HOME" | "USERPROFILE" => Some(home.clone()),
            _ => None,
        };
        let payload = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(file.to_str().expect("a UTF-8 path")))]);
        let named = named_file(&payload, env).expect("the file named");
        let during = status_at(&named, None, "PreToolUse").expect("a status");
        let rights = during.get("rights").expect("the rights");
        assert!(rights.get("turn").is_some() && rights.get("conv").is_some(), "{}", during.to_json());
        let ended = status_at(&named, None, "Stop").expect("a status");
        let rights = ended.get("rights").expect("the rights");
        assert!(rights.get("turn").is_none(), "{}", ended.to_json());
        assert_eq!(rights.get("conv").and_then(|c| c.get("sandbox")).and_then(Value::as_str), Some("none"), "{}", ended.to_json());
        std::fs::remove_dir_all(&user).expect("clean up");
    }

    /// The limits are read from the newest line with them, which need not be
    /// the line the counts and `at` come from: they carry that line's time,
    /// in either order.
    #[test]
    fn the_limits_carry_the_time_of_their_own_line() {
        let count = |at: &str, counts: bool, used: Option<u32>| {
            let info = if counts { r#"{"total_token_usage":{"input_tokens":1,"total_tokens":2}}"# } else { "null" };
            let rl = used.map_or("null".to_string(), |u| format!(r#"{{"limit_id":"codex","primary":{{"used_percent":{u}}}}}"#));
            format!(r#"{{"timestamp":"{at}","type":"event_msg","payload":{{"type":"token_count","info":{info},"rate_limits":{rl}}}}}"#)
        };
        let older = "2026-12-02T00:00:00.000Z";
        let newer = "2026-12-02T03:00:00.000Z";
        for (lines, limits_at, count_at) in [
            // The limits line older than the count line, then newer than it.
            (vec![count(older, true, Some(12)), count(newer, true, None)], older, newer),
            (vec![count(older, true, None), count(newer, false, Some(34))], newer, older),
        ] {
            let status = status_from_tail(&file_of(&lines)).expect("a status");
            assert_eq!(status.get("limits").and_then(|l| l.get("at")).and_then(Value::as_str), Some(limits_at), "{}", status.to_json());
            assert_eq!(status.get("at").and_then(Value::as_str), Some(count_at), "{}", status.to_json());
        }
    }

    /// A limits line with no time that reads sends no `limits.at`; the
    /// count's `at` is its own line's. The app reads this same text
    /// (tests/unit/providers/codex/remote-status-limits.test.ts).
    #[test]
    fn limits_from_a_line_with_no_time_that_reads_carry_none() {
        let lines = [
            r#"{"timestamp":"2026-12-21T20:00:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":1,"total_tokens":2}},"rate_limits":null}}"#.to_string(),
            r#"{"timestamp":"just now","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"limit_id":"codex","primary":{"used_percent":12,"window_minutes":300,"resets_at":1797904800}}}}"#.to_string(),
        ];
        let status = status_from_tail(&file_of(&lines)).expect("a status");
        assert_eq!(status.to_json(), r#"{"tokens":{"input":1,"total":2},"limits":{"id":"codex","primary":{"used":12,"minutes":300,"resets":1797904800}},"at":"2026-12-21T20:00:00.000Z"}"#);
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

    /// A new, empty folder of this test, 0700 whatever the umask
    /// (`test_folder`).
    #[cfg(unix)]
    fn folder(name: &str) -> PathBuf {
        crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-codex-status-{name}-{}", std::process::id())))
    }

    /// The session file of `home`, its day folder made, each level 0700
    /// whatever the umask (`test_folder`).
    #[cfg(unix)]
    fn file_in(home: &Path) -> PathBuf {
        let day = crate::test_folder::made(&home.join("sessions/2026/12/02"));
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
        let account = crate::test_folder::made(&user.join(".aicc/accounts/acct-0123456789abcdef"));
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
        assert!(open_session(&account, &named, Some(shared.as_path()), me).is_some(), "the link to the shared folder");
        // With no shared folder to match it against, the link is no way in.
        assert!(open_session(&account, &named, None, me).is_none(), "a link with no shared folder named");
        assert!(open_session(&account, &named, Some(shared.as_path()), me.wrapping_add(1)).is_none(), "another user's link");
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
        assert!(open_session(&home, &file, None, me).is_some(), "the control: the file reads");
        assert!(open_session(&home, &file, None, me.wrapping_add(1)).is_none(), "another user's file was read");
        // A link in the file's place.
        let real = home.join("elsewhere.jsonl");
        std::fs::rename(&file, &real).expect("move it");
        symlink(&real, &file).expect("a link");
        assert!(open_session(&home, &file, None, me).is_none(), "a link was followed");
        std::fs::remove_file(&file).expect("the link goes");
        // A FIFO in its place: never opened, so nothing waits for a writer.
        mkfifo(&file);
        let asked = std::time::Instant::now();
        assert!(open_session(&home, &file, None, me).is_none(), "a FIFO");
        assert!(asked.elapsed() < std::time::Duration::from_secs(2));
        std::fs::remove_file(&file).expect("the FIFO goes");
        // A link in a folder's place on the way.
        std::fs::rename(&real, &file).expect("back");
        let day = home.join("sessions/2026/12/02");
        let moved = home.join("day-elsewhere");
        std::fs::rename(&day, &moved).expect("move the day");
        symlink(&moved, &day).expect("a folder link");
        assert!(open_session(&home, &file, None, me).is_none(), "a folder link was followed");
        std::fs::remove_file(&day).expect("the link goes");
        std::fs::rename(&moved, &day).expect("back");
        // Over the bound: a sparse file one byte past it is not read.
        let f = std::fs::OpenOptions::new().write(true).open(&file).expect("open");
        f.set_len(MAX_FILE_BYTES + 1).expect("grow");
        drop(f);
        assert!(open_session(&home, &file, None, me).is_none(), "an oversize file was read");
        std::fs::remove_dir_all(&home).expect("clean up");
    }

    /// A tool event comes before and after every tool call, so it reads the
    /// file's end alone: of a longer file the newest parts, no reports, lines
    /// or time (a part would replace what the whole file said). A turn's edges
    /// and the holder's look read it whole.
    #[cfg(unix)]
    #[test]
    fn a_tool_event_reads_the_last_512_kib_alone_and_a_turns_edges_the_whole_file() {
        let home = folder("tail");
        let file = file_in(&home);
        let named = Named { home: home.clone(), path: file.clone(), shared: None };
        let filler = format!(r#"{{"type":"response_item","payload":{{"text":"{}"}}}}"#, "y".repeat(1000));
        let mut short = file_of(&measured());
        std::fs::write(&file, &short).expect("write");
        let all = status_of(&named, Some(BEGAN), Look::End).expect("a status");
        assert!(all.get("reports").is_some() && all.get("lines").is_some(), "the end of a short file is the whole of it");
        while (short.len() as u64) < TAIL_BYTES + 4096 {
            short.extend_from_slice(filler.as_bytes());
            short.push(b'\n');
        }
        short.extend_from_slice(rollout().as_bytes());
        std::fs::write(&file, &short).expect("write");
        let end = status_of(&named, Some(BEGAN), Look::End).expect("its end");
        assert_eq!(end.get("model").and_then(Value::as_str), Some("gpt-5.5"));
        assert!(end.get("limits").is_some() && end.get("at").is_some() && end.get("now").is_some());
        assert!(end.get("reports").is_none() && end.get("lines").is_none() && end.get("ms").is_none(), "{}", end.to_json());
        let whole = status_of(&named, Some(BEGAN), Look::Whole).expect("the whole of it");
        assert!(whole.get("reports").is_some() && whole.get("lines").is_some() && whole.get("ms").is_some(), "{}", whole.to_json());
        std::fs::remove_dir_all(&home).expect("clean up");
    }

    #[test]
    fn only_a_turns_edges_read_the_whole_file() {
        for kind in ["SessionStart", "UserPromptSubmit", "Stop"] {
            assert_eq!(look_for(kind), Look::Whole, "{kind}");
        }
        for kind in ["PreToolUse", "PostToolUse", "PermissionRequest", ""] {
            assert_eq!(look_for(kind), Look::End, "{kind}");
        }
    }

    /// A tool event reads the end alone, so it must not put off the holder's
    /// look, which reads the whole file, however often the tools come.
    #[test]
    fn tool_events_do_not_put_off_the_holders_look() {
        let (env, file) = watched();
        let mut watch = Watch::new(&env, false).expect("a watch");
        let event = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&file))]);
        let t = Instant::now();
        let s = Duration::from_secs;
        watch.hook("UserPromptSubmit", &event, t);
        for i in 1..=4 {
            watch.hook("PreToolUse", &event, t + s(i * 5));
            watch.hook("PostToolUse", &event, t + s(i * 5 + 1));
        }
        assert!(watch.due(t + s(22)).is_some());
    }

    /// A conversation with two limits, a turn done before the session began
    /// and one after, and a turn's edits.
    fn measured() -> Vec<String> {
        [
            r#"{"timestamp":"2026-12-02T00:00:00.000Z","type":"session_meta","payload":{"id":"019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b"}}"#,
            r#"{"timestamp":"2026-12-02T00:00:10.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"limit_id":"codex_other","limit_name":"A model","primary":{"used_percent":90,"window_minutes":300}}}}"#,
            r#"{"timestamp":"2026-12-02T00:00:20.000Z","type":"event_msg","payload":{"type":"task_complete","duration_ms":4000}}"#,
            r#"{"timestamp":"2026-12-02T00:00:30.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"FileChange","status":"completed","changes":{"a.txt":{"type":"add","content":"one\ntwo\n"},"b.rs":{"type":"update","unified_diff":"--- a\n+++ b\n@@ -1,2 +1,3 @@\n x\n-y\n+z\n+w\n"},"c":{"type":"delete","content":"gone"}}}}}"#,
            r#"{"timestamp":"2026-12-02T00:00:31.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"FileChange","status":"failed","changes":{"d":{"type":"add","content":"no\n"}}}}}"#,
            r#"{"timestamp":"2026-12-02T00:00:40.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":10,"total_tokens":12}},"rate_limits":{"limit_id":"codex","plan_type":"plus","primary":{"used_percent":12.5,"window_minutes":300,"resets_at":1764640000},"credits":{"has_credits":true,"unlimited":false,"balance":"12.50"}}}}"#,
            r#"{"timestamp":"2026-12-02T00:02:00.000Z","type":"event_msg","payload":{"type":"task_complete","duration_ms":7000}}"#,
        ]
        .iter()
        .map(|l| l.to_string())
        .collect()
    }

    /// 2026-12-02T00:01:00Z.
    const BEGAN: u64 = 1_796_169_660_000;

    fn file_of(lines: &[String]) -> Vec<u8> {
        (lines.join("\n") + "\n").into_bytes()
    }

    #[test]
    fn the_newest_report_of_each_limit_the_lines_and_the_time_are_sent() {
        let status = status_from_file(&file_of(&measured()), true, Some(BEGAN), BEGAN + 90_000).expect("a status");
        assert_eq!(
            status.get("reports").expect("reports").to_json(),
            concat!(
                r#"[{"id":"codex","plan":"plus","at":"2026-12-02T00:00:40.000Z","primary":{"used":12.5,"minutes":300,"resets":1764640000},"credits":{"has":true,"unlimited":false,"balance":"12.50"}},"#,
                r#"{"id":"codex_other","name":"A model","at":"2026-12-02T00:00:10.000Z","primary":{"used":90,"minutes":300}}]"#
            )
        );
        assert_eq!(status.get("lines").expect("lines").to_json(), r#"{"added":4,"removed":2}"#);
        // The turn done before the session began, and the time since it did.
        assert_eq!(status.get("ms").and_then(Value::as_u64), Some(94_000));
        // Part of a file says nothing of the lines or the time; no start, no time.
        let part = status_from_file(&file_of(&measured()), false, Some(BEGAN), BEGAN).expect("a status");
        assert!(part.get("lines").is_none() && part.get("ms").is_none() && part.get("reports").is_some());
        let untimed = status_from_file(&file_of(&measured()), true, None, BEGAN).expect("a status");
        assert!(untimed.get("lines").is_some() && untimed.get("ms").is_none());
    }

    #[test]
    fn the_status_carries_the_holders_clock_so_the_app_can_date_each_report() {
        let status = status_from_file(&file_of(&measured()), true, Some(BEGAN), BEGAN + 90_000).expect("a status");
        assert_eq!(status.get("now").and_then(Value::as_u64), Some(BEGAN + 90_000));
    }

    #[test]
    fn a_report_of_no_credits_clears_them_and_keeps_the_windows_said_before() {
        let mut lines = measured();
        lines.push(r#"{"timestamp":"2026-12-02T00:03:00.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"limit_id":"codex","credits":null}}}"#.to_string());
        let status = status_from_file(&file_of(&lines), true, None, BEGAN).expect("a status");
        let first = &status.get("reports").and_then(Value::as_array).expect("reports")[0];
        assert_eq!(first.get("credits").map(Value::to_json), Some(r#"{"none":true}"#.to_string()));
        assert_eq!(first.get("primary").and_then(|p| p.get("used")).map(Value::to_json), Some("12.5".to_string()));
        assert_eq!(first.get("at").and_then(Value::as_str), Some("2026-12-02T00:00:40.000Z"));
    }

    #[test]
    fn at_most_eight_limits_are_sent_and_the_accounts_own_is_one_of_them() {
        let mut lines = vec![r#"{"type":"event_msg","payload":{"type":"token_count","rate_limits":{"limit_id":"codex","primary":{"used_percent":1}}}}"#.to_string()];
        for n in 0..12 {
            lines.push(format!(r#"{{"type":"event_msg","payload":{{"type":"token_count","rate_limits":{{"limit_id":"m{n}","primary":{{"used_percent":2}}}}}}}}"#));
        }
        let status = status_from_file(&file_of(&lines), true, None, 0).expect("a status");
        let reports = status.get("reports").and_then(Value::as_array).expect("reports");
        assert_eq!(reports.len(), MAX_REPORTS);
        assert!(reports.iter().any(|r| r.get("id").and_then(Value::as_str) == Some("codex")));
    }

    #[test]
    fn an_edit_line_over_the_bound_leaves_the_lines_and_the_time_out() {
        let mut lines = measured();
        lines.push(format!(
            r#"{{"type":"event_msg","payload":{{"type":"item_completed","item":{{"type":"FileChange","status":"completed","changes":{{"x":{{"type":"add","content":"{}"}}}}}}}}}}"#,
            "a".repeat(MAX_EDIT_LINE_BYTES)
        ));
        let status = status_from_file(&file_of(&lines), true, Some(BEGAN), BEGAN).expect("a status");
        assert!(status.get("lines").is_none() && status.get("ms").is_none() && status.get("reports").is_some());
    }

    /// The environment and the file a watch test names, in this system's paths.
    fn watched() -> (Vec<(String, String)>, String) {
        let (name, home, sep) = if cfg!(windows) { ("USERPROFILE", "C:\\Users\\dev", "\\") } else { ("HOME", "/home/dev", "/") };
        let leaf = format!("rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl");
        let file = [home, ".codex", "sessions", "2026", "12", "02", leaf.as_str()].join(sep);
        (vec![(STATUS_FROM_ENV.to_string(), STATUS_FROM_CODEX.to_string()), (name.to_string(), home.to_string())], file)
    }

    #[test]
    fn the_holder_looks_every_15_seconds_while_a_turn_runs_and_reads_only_a_new_size() {
        let (env, file) = watched();
        assert!(Watch::new(&env[1..], false).is_none(), "a launch that did not ask is not watched");
        let mut watch = Watch::new(&env, false).expect("a watch");
        let event = |agent: bool| {
            let mut members = vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&file))];
            if agent {
                members.push(("agent_id", Value::str("a1")));
            }
            Value::obj(members)
        };
        let t = Instant::now();
        let s = Duration::from_secs;
        assert!(watch.due(t).is_none(), "no turn yet");
        watch.hook("SessionStart", &event(false), t);
        watch.hook("PreToolUse", &event(true), t);
        assert!(watch.due(t + s(60)).is_none(), "neither a start nor a subagent's tool is the main agent's turn");
        watch.hook("UserPromptSubmit", &event(false), t);
        assert!(watch.due(t + s(14)).is_none());
        let named = watch.due(t + s(15)).expect("due");
        assert!(watch.due(t + s(40)).is_none(), "one look at a time");
        assert!(watch.looked_at(Some(10)), "a size not seen is read");
        assert!(watch.due(t + s(29)).is_none());
        assert_eq!(watch.due(t + s(30)), Some(named));
        assert!(!watch.looked_at(Some(10)), "the same size is not read");
        assert!(watch.due(t + s(45)).is_some());
        assert!(watch.looked_at(Some(20)));
        watch.hook("Stop", &event(true), t + s(46));
        assert!(watch.due(t + s(61)).is_some(), "a subagent's stop ends nothing");
        assert!(!watch.looked_at(None));
        watch.hook("Stop", &event(false), t + s(62));
        assert!(watch.due(t + s(76)).is_none(), "not before its time");
        assert!(watch.due(t + s(77)).is_some(), "one last look, 15 seconds after the Stop");
        assert!(watch.looked_at(Some(20)), "the last look reads whatever the size");
        assert!(watch.due(t + s(200)).is_none(), "and none after that");
    }

    /// Codex may write a turn's last figures after its Stop hook has read the
    /// file, so one more look follows the Stop, and its status may be posted
    /// until a new turn begins.
    #[test]
    fn one_last_look_follows_a_stop_and_a_new_turn_drops_it() {
        let (env, file) = watched();
        let mut watch = Watch::new(&env, false).expect("a watch");
        let event = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&file))]);
        let nameless = Value::obj(vec![("session_id", Value::str(CONVERSATION))]);
        let t = Instant::now();
        let s = Duration::from_secs;
        // A look still out at the Stop notes a size and posts nothing: the last look reads that size again.
        watch.hook("UserPromptSubmit", &event, t);
        let (_, before) = watch.due(t + s(15)).expect("due");
        watch.hook("Stop", &event, t + s(16));
        assert!(watch.looked_at(Some(50)));
        assert!(!watch.still(before), "the look of the turn posts nothing after its Stop");
        let (_, last) = watch.due(t + s(31)).expect("the last look");
        assert!(watch.still(last), "its figures are the newest");
        assert!(watch.looked_at(Some(50)), "read though the size is the same");
        watch.hook("UserPromptSubmit", &event, t + s(40));
        assert!(!watch.still(last), "a new turn has begun: what it read is older than that turn's status");
        // A new turn drops a look still owed, whether or not its event names the file, and so does another conversation's start.
        for (at, kind, payload) in [(100, "UserPromptSubmit", &nameless), (200, "PreToolUse", &nameless), (300, "SessionStart", &event)] {
            watch.hook("UserPromptSubmit", &event, t + s(at));
            watch.hook("Stop", &event, t + s(at + 1));
            watch.hook(kind, payload, t + s(at + 2));
            assert!(watch.due(t + s(at + 90)).is_none(), "{kind} drops it");
        }
        // A subagent's event begins no turn and drops nothing.
        let agent = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&file)), ("agent_id", Value::str("a1"))]);
        watch.hook("UserPromptSubmit", &event, t + s(400));
        watch.hook("Stop", &event, t + s(401));
        watch.hook("PostToolUse", &agent, t + s(402));
        assert!(watch.due(t + s(420)).is_some(), "the look owed stands");
        // The Stop's own event names the file where no earlier one did.
        let mut quiet = Watch::new(&env, false).expect("a watch");
        quiet.hook("Stop", &event, t);
        assert!(quiet.due(t + LOOK_EVERY).is_some(), "the last look");
    }

    /// A conversation that starts while no turn runs forgets the one before:
    /// a `Stop` that names no file then owes no look at it.
    #[test]
    fn a_start_outside_a_turn_forgets_the_last_conversation_s_file() {
        let (env, file) = watched();
        let mut watch = Watch::new(&env, false).expect("a watch");
        let event = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&file))]);
        let nameless = Value::obj(vec![("session_id", Value::str(CONVERSATION))]);
        let t = Instant::now();
        let s = Duration::from_secs;
        watch.hook("UserPromptSubmit", &event, t);
        watch.hook("Stop", &event, t + s(1));
        watch.hook("SessionStart", &nameless, t + s(2));
        watch.hook("Stop", &nameless, t + s(3));
        assert!(watch.due(t + s(60)).is_none(), "a look at the conversation before");
        // The next turn names its own file, and it is looked at and read.
        watch.hook("UserPromptSubmit", &event, t + s(100));
        assert!(watch.due(t + s(115)).is_some(), "the turn's look");
        assert!(watch.looked_at(Some(10)), "read: no size is kept from before");
    }

    /// How long the holder's read of a whole session file takes, printed for
    /// the runner it ran on. No limit on the time: a slow runner fails nothing.
    /// Written to standard error itself, which the test runner does not capture.
    #[test]
    fn a_whole_read_of_a_32_mib_session_file_prints_its_time() {
        use std::io::Write;
        let user = crate::test_folder::fresh(&std::env::temp_dir().join(format!("aicc-codex-status-timed-{}", std::process::id())));
        let day = crate::test_folder::made(&user.join(".codex").join("sessions").join("2026").join("12").join("02"));
        let file = day.join(format!("rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl"));
        let head = measured();
        let message = format!(r#"{{"timestamp":"2026-12-02T00:00:50.000Z","type":"response_item","payload":{{"type":"message","role":"assistant","content":[{{"type":"output_text","text":"{}"}}]}}}}"#, "word ".repeat(800));
        let mut text = head.join("\n") + "\n";
        let mut lines = head.len();
        // Messages of about 4 KiB, a token count after every tenth, up to just under the most a whole read takes.
        while (text.len() as u64) < MAX_COUNT_FILE_BYTES - 64 * 1024 {
            for _ in 0..10 {
                text.push_str(&message);
                text.push('\n');
            }
            text.push_str(&head[5]);
            text.push('\n');
            lines += 11;
        }
        assert!((text.len() as u64) <= MAX_COUNT_FILE_BYTES, "the whole of it is read");
        std::fs::write(&file, &text).expect("write");
        let home = user.to_str().expect("a UTF-8 path").to_string();
        let env = |name: &str| match name {
            STATUS_FROM_ENV => Some(STATUS_FROM_CODEX.to_string()),
            "HOME" | "USERPROFILE" => Some(home.clone()),
            _ => None,
        };
        let payload = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(file.to_str().expect("a UTF-8 path")))]);
        let named = named_file(&payload, env).expect("the file named");
        let began = Instant::now();
        let status = status_of(&named, Some(BEGAN), Look::Whole).expect("a status");
        let took = began.elapsed();
        let build = if cfg!(debug_assertions) { "debug" } else { "release" };
        let _ = writeln!(
            std::io::stderr(),
            "codex session file whole read: {} bytes, {lines} lines, {} ms ({} {}, {build} build)",
            text.len(),
            took.as_millis(),
            std::env::consts::OS,
            std::env::consts::ARCH
        );
        assert!(status.get("lines").is_some() && status.get("reports").is_some(), "read as a whole file");
        std::fs::remove_dir_all(&user).expect("clean up");
    }

    /// A look that began before a turn's Stop reads an older file than the
    /// Stop's own status does, so it must not be posted after it.
    #[test]
    fn a_look_begun_before_a_stop_is_of_a_turn_that_ended() {
        let (env, file) = watched();
        let mut watch = Watch::new(&env, false).expect("a watch");
        let event = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&file))]);
        let t = Instant::now();
        watch.hook("UserPromptSubmit", &event, t);
        let (_, turn) = watch.due(t + LOOK_EVERY).expect("due");
        assert!(watch.still(turn), "the turn runs");
        watch.hook("Stop", &event, t + LOOK_EVERY);
        assert!(!watch.still(turn), "the turn ended");
        watch.hook("UserPromptSubmit", &event, t + LOOK_EVERY);
        assert!(!watch.still(turn), "another turn runs");
    }

    #[test]
    fn on_windows_the_file_must_be_codexs_one_file_under_its_home() {
        let home = windows_home("C:/Users/dev/.codex/").expect("a home");
        assert_eq!(home, "C:\\Users\\dev\\.codex");
        let tail = format!("sessions\\2026\\12\\02\\rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl");
        let file = format!("c:\\Users\\dev\\.codex\\{tail}");
        let expected = PathBuf::from(format!("{home}\\{tail}"));
        for named in [file.clone(), format!("\\\\?\\{file}"), file.replace('\\', "/")] {
            assert_eq!(windows_session_file(&home, &named, CONVERSATION), Some(expected.clone()), "{named}");
        }
        for bad in [file.replace("c:", "d:"), file.replace("\\02\\", "\\..\\"), file.replace(".codex", ".codexx"), "c:".to_string(), String::new()] {
            assert_eq!(windows_session_file(&home, &bad, CONVERSATION), None, "{bad}");
        }
        for bad in ["C:\\", "\\\\server\\share\\x", "relative\\x", "C:\\a\\..\\b", "C:\\Users\\NUL"] {
            assert_eq!(windows_home(bad), None, "{bad}");
        }
        let env = env_of(&[("USERPROFILE", "C:\\Users\\dev")]);
        assert_eq!(codex_home_windows(&env), Some("C:\\Users\\dev\\.codex".to_string()));
    }

    /// A Windows machine's account folder holds `sessions` as a junction to the
    /// user's own `.codex\sessions`: that one is followed, and no other.
    #[cfg(windows)]
    #[test]
    fn on_windows_no_link_is_followed_but_the_one_to_the_users_own_sessions() {
        let user = std::env::temp_dir().join(format!("aicc-codex-status-win-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&user);
        let shared = user.join(".codex\\sessions");
        let day = shared.join("2026\\12\\02");
        std::fs::create_dir_all(&day).expect("the day folder");
        let leaf = format!("rollout-2026-12-02T00-59-00-{CONVERSATION}.jsonl");
        std::fs::write(day.join(&leaf), rollout()).expect("write");
        let account = user.join(".aicc\\accounts\\acct");
        std::fs::create_dir_all(&account).expect("the account folder");
        let junction = |link: &Path, to: &Path| {
            let made = std::process::Command::new("cmd.exe").args(["/d", "/c", "mklink", "/J"]).arg(link).arg(to).output().expect("run mklink");
            assert!(made.status.success(), "mklink /J: {}", String::from_utf8_lossy(&made.stderr));
        };
        let link = account.join("sessions");
        junction(&link, &shared);
        let user_s = user.to_str().expect("a UTF-8 path").to_string();
        let account_s = account.to_str().expect("a UTF-8 path").to_string();
        let env = |name: &str| match name {
            STATUS_FROM_ENV => Some(STATUS_FROM_CODEX.to_string()),
            CODEX_HOME_ENV => Some(account_s.clone()),
            "USERPROFILE" => Some(user_s.clone()),
            _ => None,
        };
        let named = format!("{account_s}\\sessions\\2026\\12\\02\\{leaf}");
        let payload = Value::obj(vec![("session_id", Value::str(CONVERSATION)), ("transcript_path", Value::str(&named))]);
        let status = status_for_event(&payload, &env).expect("a status through the account's link");
        assert_eq!(status.get("model").and_then(Value::as_str), Some("gpt-5.5"));
        // A link to another folder holding the same file is refused.
        let elsewhere = user.join("elsewhere");
        std::fs::create_dir_all(elsewhere.join("2026\\12\\02")).expect("elsewhere");
        std::fs::write(elsewhere.join("2026\\12\\02").join(&leaf), rollout()).expect("write");
        std::fs::remove_dir(&link).expect("the link goes");
        junction(&link, &elsewhere);
        assert_eq!(status_for_event(&payload, &env), None, "a link to another folder was followed");
        std::fs::remove_dir(&link).expect("the link goes");
        // A link below the sessions folder is refused too.
        junction(&link, &shared);
        std::fs::remove_dir_all(shared.join("2026")).expect("the year goes");
        junction(&shared.join("2026"), &elsewhere.join("2026"));
        assert_eq!(status_for_event(&payload, &env), None, "a link below the sessions folder was followed");
        std::fs::remove_dir(shared.join("2026")).expect("the link goes");
        std::fs::remove_dir(&link).expect("the link goes");
        std::fs::remove_dir_all(&user).expect("clean up");
    }
}
