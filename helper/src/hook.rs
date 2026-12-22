//! `aicc-helper hook --store <folder> --session <sid>`: one hook event of a
//! session, passed to the session's holder (protocol section 15, capability
//! `hooks`). From 2.1.3-beta.18 either option may be left out and is then
//! read from the environment: the store from `AICC_HELPER_STORE`, the
//! session from `AICC_HELPER_SESSION` (`parse_args_or_env`).
//!
//! A CLI runs it as a command hook and writes the event as JSON on its
//! standard input. The hook mode reads that to the end, keeping at most 4 MiB,
//! takes `hook_event_name` (one plain word, `request::plain_word`: which
//! kinds a session takes is its holder's to decide, from what the session's
//! launch declared, or those the app injects into a Claude Code session
//! when it declared none; a payload that names a member twice is not an
//! event, and an escaped lone surrogate reads as U+FFFD), cuts the payload to
//! fit (`cut`), reads the session's record with the store's own
//! strict reader, connects to the holder with the client list mode uses (the
//! endpoint's checks, then the hello's nonce and session), acks `core`,
//! `local` and `hooks` (and `inbox` beside them, from 2.1.3-beta.31, when the
//! hello offers it), sends one `hook.event` and waits for its reply (a
//! kind the holder does not take is answered `bad-field`). All of it within
//! 2 s. From 2.1.3-beta.31 a holder that turns it away at its door (`busy`:
//! it serves all the connections it can) is tried again about every 50 ms
//! (`RETRY_EVERY`) inside those 2 s, so a burst of hook modes costs it time,
//! not its event; and the holder answers at once, however slowly the app
//! reads (its hook pump writes to the app).
//!
//! It always exits 0 and never writes to standard error, and it writes to
//! standard output only to hand over the session's canvas decisions:
//! Claude Code adds what a SessionStart or UserPromptSubmit hook prints to the
//! conversation, and an exit other than 0 changes what the CLI does. Whatever
//! fails loses that one event, silently. A holder from before hook events
//! (no `hooks` in its hello) is sent nothing, not even the ack. The hook mode
//! writes no file and starts no process.
//!
//! The one thing it prints (2.1.3-beta.31, plan step L13.3):
//! when the holder's reply to the main agent's `Stop` or `UserPromptSubmit`
//! carries an offer (`inbox.rs`), and only with at least `PRINT_MARGIN`
//! (250 ms) of its 2 s left, one JSON object and a line end
//! (`inbox::hook_output`): for a Stop, a block of the stop with the waiting
//! lines as its reason; for a prompt, the lines as added context. Once that
//! is written whole it tells the holder which keys it printed
//! (`inbox.printed`); a print that fails, or would come with less time
//! left, says nothing, and the holder holds the items again. Any other
//! event, any other reply, and an offer of any other shape print nothing,
//! as before.
//!
//! From 2.1.3-beta.25 (plan phase 3), for a Codex session whose launch set
//! `AICC_HELPER_STATUS_FROM`, it also reads Codex's one session file the
//! event names (the whole of it at a turn's edges, its end at every other
//! event) and posts the session's status from it, as the status mode posts
//! one, on a connection of its own (`codex_status.rs`).

use crate::client::Client;
use crate::frame::Body;
use crate::hello::{self, valid_sid};
use crate::json::{self, Value};
use crate::request::{plain_word, repeats_a_name, CODE_BUSY};
use crate::serve::{inbox, HOOKS_CAP, INBOX_CAP};
use crate::store;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

/// Everything, to the holder's reply, within this: the hook mode counts it
/// from the start of its process (`budget`), the status mode from its own run.
pub const DEADLINE: Duration = Duration::from_secs(2);
/// The least the hook mode still has once it runs, however late its process
/// started: time to reach a holder and, past `PRINT_MARGIN`, to print an
/// offer. A hook run ends by `DEADLINE` after its process was born, or by this
/// after it ran, whichever is later.
const LEAST_BUDGET: Duration = Duration::from_millis(500);
/// A birth longer ago than this is a clock that moved, not a slow start.
const BIRTH_TOO_OLD: Duration = Duration::from_secs(60);
/// The most of standard input kept: an event that is larger is lost.
pub const MAX_STDIN: usize = 4 * 1024 * 1024;
/// A payload over this, as compact JSON, is cut.
pub const CUT_OVER: usize = 48 * 1024;
/// When a payload is cut, a string is at most this long as JSON, its quotes
/// and escapes counted.
pub const MAX_STRING: usize = 4 * 1024;
/// What is left of a payload that nothing less will fit. `agent_id` (from
/// 2.1.3-beta.31) keeps a subagent's event its own: the holder offers the
/// session's canvas decisions only to an event that names none.
pub const KEPT_FIELDS: [&str; 6] = ["hook_event_name", "session_id", "transcript_path", "cwd", "tool_name", "agent_id"];
/// The payload sits one level inside the message that carries it.
pub(crate) const MAX_PAYLOAD_DEPTH: usize = json::MAX_DEPTH - 1;
/// The variable the store is read from when `--store` is left out (the hook
/// and status modes, from 2.1.3-beta.18).
pub const STORE_ENV: &str = "AICC_HELPER_STORE";
/// The variable the session id is read from when `--session` is left out.
pub const SESSION_ENV: &str = "AICC_HELPER_SESSION";
/// The id of the one `hook.event` (app ids are even).
const EVENT_ID: u64 = 2;
/// How long the hook mode waits before it tries a holder that turned it
/// away at its door (`busy`) again (2.1.3-beta.31, plan D17).
pub const RETRY_EVERY: Duration = Duration::from_millis(50);
/// The least of its 2 s the hook mode must still have to print an offer
/// (2.1.3-beta.31): time to write the object and then say it printed it
/// (`inbox.printed`) before the process ends at its deadline, whatever the
/// work is doing. With less it prints nothing, and the holder holds the
/// items again once the connection ends and offers them at a later Stop or
/// prompt, rather than hand over a print it may never hear of (a second
/// delivery) or one cut off mid-object (which Claude Code would add to a
/// prompt as plain text).
pub const PRINT_MARGIN: Duration = Duration::from_millis(250);
/// What the hook mode acks: the frozen core, `local` and `hooks`, and never
/// more, whatever else a holder offers (`serve::HOLDER_CAPS`), so every
/// holder from 2.1.3-beta.8 on takes it.
pub const ACK_CAPS: [&str; 3] = ["core", "local", HOOKS_CAP];
/// What the hook mode acks of a holder that offers `inbox` (from
/// 2.1.3-beta.31): `ACK_CAPS` and `inbox`, so that holder may offer the
/// session's waiting canvas decisions in its reply to the main agent's Stop
/// or prompt.
pub const INBOX_ACK_CAPS: [&str; 4] = ["core", "local", HOOKS_CAP, INBOX_CAP];
/// The longest any one wait of the hook and status modes lasts: the main
/// thread's wait for the work (`wait_for_work`) and, on macOS and Linux,
/// each wait for standard input (`StdinBy`). Each then looks at the
/// deadline, and the input, afresh: a wakeup that is lost costs at most
/// this, and no wait is one long timer. Why: `read_stdin_by`.
pub(crate) const RECHECK: Duration = Duration::from_millis(100);

/// Run the hook mode on `args` (what follows `hook`). It returns by the
/// deadline whatever the work is still waiting on (standard input that never
/// ends, a holder that never answers), in short waits (`wait_for_work`); the
/// process then exits with it. The work's own waits end by the deadline too:
/// for the holder's connection, hello and reply on every system, and for
/// standard input on macOS and Linux (`read_stdin_by`), except an input poll
/// cannot watch (POLLNVAL; the poll(2) manual of macOS says so of devices, a
/// terminal among them), which is read as before.
pub fn run(args: &[String]) {
    let deadline = deadline_from(born, store::now_ms, Instant::now);
    let args = args.to_vec();
    let (done_tx, done) = mpsc::channel::<()>();
    let worker = thread::Builder::new().spawn(move || {
        let _ = deliver(&args, deadline);
        let _ = done_tx.send(());
    });
    if worker.is_ok() {
        wait_for_work(&done, deadline);
    }
}

/// The instant the hook mode may run until (`budget` from `born` and
/// `now_ms`, counted from `instant`). The budget is worked out before the
/// instant is read, so a pause between the two is not taken twice. The clocks
/// are passed in so a test can say what each reads, and in which order they
/// are asked.
fn deadline_from(born: impl FnOnce() -> Option<u64>, now_ms: impl FnOnce() -> u64, instant: impl FnOnce() -> Instant) -> Instant {
    let left = budget(born(), now_ms());
    instant() + left
}

/// How long from now the hook mode may run: `DEADLINE` less the time since its
/// process was born (`born_ms` and `now_ms`, milliseconds since 1970), so the
/// time the process took to start comes out of the wait Claude Code sees
/// (2.1.3-beta.42). Never less than `LEAST_BUDGET`. With no birth known, one
/// after now, or one over `BIRTH_TOO_OLD` ago (the clock moved), all of
/// `DEADLINE`. A wall clock moved between the birth and this read can so cut
/// the time to `LEAST_BUDGET` or give all of `DEADLINE`: both are bounded,
/// and that is accepted.
fn budget(born_ms: Option<u64>, now_ms: u64) -> Duration {
    match born_ms.and_then(|born| now_ms.checked_sub(born)).map(Duration::from_millis) {
        Some(age) if age <= BIRTH_TOO_OLD => DEADLINE.saturating_sub(age).max(LEAST_BUDGET),
        _ => DEADLINE,
    }
}

/// When this process was born, where the system says (`pids::started_ms`:
/// Windows and macOS; not Linux or another Unix). Windows stamps a process
/// with its coarse clock, which may be up to 15.6 ms behind the precise one
/// it is compared with, so a tick is added: a run never ends before
/// `DEADLINE` after its start.
fn born() -> Option<u64> {
    let tick = if cfg!(windows) { 16 } else { 0 };
    crate::pids::started_ms(std::process::id()).map(|ms| ms.saturating_add(tick))
}

/// The hook and status modes' main thread: wait for the work (`done`) until
/// `deadline`, in waits of at most `RECHECK`. It returns once the work is
/// done, failed or panicked (its sender is dropped), or the deadline has
/// passed, whatever the work is still waiting on.
pub(crate) fn wait_for_work(done: &mpsc::Receiver<()>, deadline: Instant) {
    while let Some(rest) = left(deadline) {
        match done.recv_timeout(rest.min(RECHECK)) {
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Ok(()) | Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// The work; None wherever it stops, and the event is lost. From
/// 2.1.3-beta.25 (plan phase 3): for a session whose launch asked for it, the
/// session's status from Codex's session file too, read after the event
/// goes and posted as the status mode posts one (`codex_status`,
/// `status::post`); losing one loses nothing of the other. The time of the
/// conversation is counted from the holder's start (its record).
fn deliver(args: &[String], deadline: Instant) -> Option<()> {
    let (store_dir, sid) = parse_args_or_env(args, from_env)?;
    let input = read_stdin_by(deadline)?;
    let (kind, payload) = event_from(&input)?;
    let named = crate::codex_status::named_file(&payload, from_env);
    let rec = store::read(&store_dir, &sid)?.ok()?;
    let sent = send_event(&rec, &kind, payload, deadline);
    let look = crate::codex_status::look_for(&kind);
    if let Some(status) = named.and_then(|named| crate::codex_status::status_of(&named, Some(rec.started), look)) {
        crate::status::post(&rec, status, deadline);
    }
    sent
}

/// One `hook.event` to the session's holder, and its reply. A holder that
/// turns the connection away at its door (`busy`) read nothing of it, so the
/// event is sent again on a new connection, every `RETRY_EVERY`, until the
/// deadline (2.1.3-beta.31, plan D17).
fn send_event(rec: &store::Record, kind: &str, payload: Value, deadline: Instant) -> Option<()> {
    loop {
        match try_event(rec, kind, payload.clone(), deadline) {
            Tried::Answered => return Some(()),
            Tried::Lost => return None,
            Tried::TurnedAway => thread::sleep(left(deadline)?.min(RETRY_EVERY)),
        }
    }
}

/// What one try at the holder came to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tried {
    /// The holder answered the event: `hook.taken`, or an `error` about it.
    Answered,
    /// The holder turned the connection away at its door (`busy`).
    TurnedAway,
    /// Anything else: the event is lost.
    Lost,
}

/// One connection to the holder, its hello, the ack, the event and the
/// answer, by `deadline`.
fn try_event(rec: &store::Record, kind: &str, payload: Value, deadline: Instant) -> Tried {
    let Some(limit) = left(deadline) else { return Tried::Lost };
    let Ok(mut client) = Client::to_record(rec, limit) else { return Tried::Lost };
    if !client.hello.caps.iter().any(|c| c.as_str() == HOOKS_CAP) {
        return Tried::Lost;
    }
    let offers_inbox = client.hello.caps.iter().any(|c| c.as_str() == INBOX_CAP);
    let caps: &[&str] = if offers_inbox { &INBOX_ACK_CAPS } else { &ACK_CAPS };
    // A send that fails still leaves what the holder wrote to read: a door
    // that turned the connection away wrote `busy` after its hello, and may
    // have closed the connection before the ack reached it.
    // To a holder that offers `inbox` (2.1.3-beta.31, plan step L13.4), the
    // event says what this hook mode had spent when it went, its tries at the
    // door included; a holder from before refuses the member.
    let message = if offers_inbox { hook_event_spent(kind, payload, Some(spent_by(deadline))) } else { hook_event(kind, payload) };
    let _ = client.send(hello::ack_message(1, caps)).and_then(|()| client.send(message));
    loop {
        let Some(limit) = left(deadline) else { return Tried::Lost };
        match client.recv(limit) {
            Ok(Some(f)) => {
                if let (0, Body::Json(v)) = (f.channel, &f.body) {
                    // `hook.taken`, or an `error` about this event: done either way.
                    if v.get("re").and_then(Value::as_u64) == Some(EVENT_ID) {
                        if offers_inbox && v.get("t").and_then(Value::as_str) == Some("hook.taken") {
                            if let Some(offer) = inbox::read_offer(v) {
                                hand_over(&mut client, kind, &offer, deadline);
                            }
                        }
                        return Tried::Answered;
                    }
                    if turned_away(v) {
                        return Tried::TurnedAway;
                    }
                }
            }
            Ok(None) | Err(_) => return Tried::Lost,
        }
    }
}

/// Print what the holder offered for Claude Code (`inbox::hook_output`),
/// then tell the holder the keys printed (`inbox.printed`): only for the
/// main agent's Stop or prompt, only with at least `PRINT_MARGIN` left
/// until `deadline` (`time_to_print`), and only once the whole object is
/// written and flushed. A print that fails, or would come too late, says
/// nothing: the holder holds the items again once this connection ends,
/// and offers them at a later Stop or prompt.
fn hand_over(client: &mut Client, kind: &str, offer: &[(String, String)], deadline: Instant) {
    let Some(text) = inbox::hook_output(kind, offer) else { return };
    if !time_to_print(deadline) {
        return;
    }
    let mut out = std::io::stdout().lock();
    if out.write_all(text.as_bytes()).and_then(|()| out.flush()).is_err() {
        return;
    }
    drop(out);
    let keys: Vec<String> = offer.iter().map(|(key, _)| key.clone()).collect();
    let _ = client.send(inbox::printed_message(&keys));
}

/// The door's word to a connection the holder does not serve: `error`,
/// code `busy`, with no `re` (it answers no request). A connection that was
/// let in and acked `hooks` is never sent that.
fn turned_away(v: &Value) -> bool {
    v.get("t").and_then(Value::as_str) == Some("error") && v.get("re").is_none() && v.get("code").and_then(Value::as_str) == Some(CODE_BUSY)
}

/// True while at least `PRINT_MARGIN` is left until `deadline`: the hook
/// mode may still print an offer and say it printed it.
fn time_to_print(deadline: Instant) -> bool {
    left(deadline).is_some_and(|rest| rest >= PRINT_MARGIN)
}

/// The time left until `deadline`; None once it has passed.
pub(crate) fn left(deadline: Instant) -> Option<Duration> {
    deadline.checked_duration_since(Instant::now()).filter(|d| !d.is_zero())
}

/// `--store <folder> --session <sid>`, each once, nothing else; the store
/// not empty and the session id of its pattern. The relay (`relay.rs`) takes
/// the same command line.
pub(crate) fn parse_args(args: &[String]) -> Option<(PathBuf, String)> {
    let (store_dir, sid) = given(args)?;
    finish(store_dir, sid)
}

/// The hook and status modes' command line: as `parse_args`, except that
/// either option may be left out, and is then read from `env` (the
/// process's environment: `STORE_ENV`, `SESSION_ENV`). An option given wins
/// over its variable; a variable that is empty, or not Unicode, is as good
/// as none.
pub(crate) fn parse_args_or_env(args: &[String], env: impl Fn(&str) -> Option<String>) -> Option<(PathBuf, String)> {
    let (store_dir, sid) = given(args)?;
    let store_env = if store_dir.is_none() { env(STORE_ENV) } else { None };
    let sid_env = if sid.is_none() { env(SESSION_ENV) } else { None };
    finish(store_dir.or(store_env.as_deref()), sid.or(sid_env.as_deref()))
}

/// The process's environment variable `name`, when it is set and Unicode.
pub(crate) fn from_env(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

/// The options given: `--store` and `--session`, each at most once, and
/// nothing else. None for any other command line.
fn given(args: &[String]) -> Option<(Option<&str>, Option<&str>)> {
    let mut store_dir: Option<&str> = None;
    let mut sid: Option<&str> = None;
    let mut i = 0;
    while i < args.len() {
        let value = args.get(i + 1)?.as_str();
        let slot = match args[i].as_str() {
            "--store" => &mut store_dir,
            "--session" => &mut sid,
            _ => return None,
        };
        if slot.replace(value).is_some() {
            return None;
        }
        i += 2;
    }
    Some((store_dir, sid))
}

/// Both present, the store not empty and the session id of its pattern.
fn finish(store_dir: Option<&str>, sid: Option<&str>) -> Option<(PathBuf, String)> {
    let store_dir = store_dir.filter(|s| !s.is_empty())?;
    let sid = sid.filter(|s| valid_sid(s))?;
    Some((PathBuf::from(store_dir), sid.to_string()))
}

/// Standard input to its end, at most `MAX_STDIN` bytes of it kept
/// (`read_capped`): the hook and status modes' input. On macOS and Linux it
/// is not waited for past `deadline` (`read_fd_by`): input that has not
/// ended by then loses the event or the update, and the work stops there by
/// itself, as it does waiting on a holder that never answers.
///
/// What this rests on, measured in CI while the read was a plain blocking
/// one and only the main thread's single 2 s wait ended such a run. On
/// macOS a run whose input never ended measured 2.1 to 2.4 s in the status
/// mode (once 3.0 s) and 2.12 to 2.23 s in the hook mode; Linux and Windows
/// measured at most 2.05 s. On macOS, runs whose work stopped waiting at
/// the deadline by itself (a holder that never answers, no hello) measured
/// 2.01 to 2.04 s each. The late runs were timed by the tests' polling of the
/// process (`try_wait` every 20 ms), the on-time ones by a blocking wait for
/// it, so these numbers alone do not tell lateness in the helper from
/// lateness in that polling on macOS.
#[cfg(unix)]
pub(crate) fn read_stdin_by(deadline: Instant) -> Option<Vec<u8>> {
    read_fd_by(libc::STDIN_FILENO, deadline)
}

/// On Windows standard input has no deadline of its own: a read still
/// waiting at the deadline ends with the process.
#[cfg(not(unix))]
pub(crate) fn read_stdin_by(_deadline: Instant) -> Option<Vec<u8>> {
    read_capped(std::io::stdin().lock(), MAX_STDIN)
}

/// `fd` read as standard input is (`read_stdin_by`): to its end, at most
/// `MAX_STDIN` bytes of it kept, and not waited for past `deadline`
/// (`StdinBy`).
#[cfg(unix)]
fn read_fd_by(fd: std::os::fd::RawFd, deadline: Instant) -> Option<Vec<u8>> {
    read_capped(StdinBy { fd, deadline }, MAX_STDIN)
}

/// A descriptor read straight, as the hook and status modes read standard
/// input on macOS and Linux (nothing else in the process reads it). Each
/// read first waits in poll (`transport::poll_readable`), at most `RECHECK`
/// at a time, and once `deadline` has passed fails as timed out instead, so
/// `read_capped` gives None. A descriptor poll cannot watch (POLLNVAL; the
/// poll(2) manual of macOS says so of devices, a terminal among them) is
/// read at once, and so waited for as before, with no deadline of its own.
/// A read that finds nothing on a descriptor set not to wait (EAGAIN: bytes
/// poll saw were taken by another process sharing it) waits in poll again;
/// on a descriptor poll cannot watch it fails, as such a read did before.
#[cfg(unix)]
struct StdinBy {
    fd: std::os::fd::RawFd,
    deadline: Instant,
}

#[cfg(unix)]
#[allow(unsafe_code)]
impl Read for StdinBy {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        loop {
            let Some(seen) = crate::transport::poll_readable(self.fd, Some(self.deadline), RECHECK)? else {
                return Err(std::io::Error::from(std::io::ErrorKind::TimedOut));
            };
            let n = unsafe { libc::read(self.fd, buf.as_mut_ptr().cast(), buf.len()) };
            if n >= 0 {
                return Ok(n as usize);
            }
            let e = std::io::Error::last_os_error();
            if e.kind() != std::io::ErrorKind::WouldBlock || (seen & libc::POLLNVAL) != 0 {
                return Err(e);
            }
        }
    }
}

/// `r` to its end. None when it could not be read, or held more than `max`
/// bytes: the rest is still read, so the writer is not cut off, and nothing
/// of it is kept.
pub(crate) fn read_capped<R: Read>(mut r: R, max: usize) -> Option<Vec<u8>> {
    let mut kept: Vec<u8> = Vec::new();
    let mut over = false;
    let mut chunk = vec![0u8; 64 * 1024];
    loop {
        match r.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                if over {
                    continue;
                }
                if kept.len() + n > max {
                    over = true;
                    kept = Vec::new();
                } else {
                    kept.extend_from_slice(&chunk[..n]);
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return None,
        }
    }
    if over {
        None
    } else {
        Some(kept)
    }
}

/// The code unit of a `\u` escape of four hex digits at `at`, if one is there.
fn escaped_unit(input: &[u8], at: usize) -> Option<u32> {
    let esc = input.get(at..at + 6)?;
    if esc[0] != b'\\' || esc[1] != b'u' {
        return None;
    }
    let mut unit = 0;
    for &digit in &esc[2..] {
        unit = unit * 16 + char::from(digit).to_digit(16)?;
    }
    Some(unit)
}

/// `input` with every escaped lone surrogate (a `\u` escape of a code unit
/// from D800 to DFFF that is not half of a pair) written as U+FFFD, the
/// replacement character, in UTF-8. Node writes one when a string was cut
/// inside a pair, as a tool's output cut in the middle of an emoji: the
/// app's JSON.parse reads it, json.rs does not, and the event would be lost.
/// Only escapes inside strings change; json.rs judges everything else.
pub(crate) fn mend_surrogates(input: &[u8]) -> Vec<u8> {
    const HIGH: std::ops::RangeInclusive<u32> = 0xD800..=0xDBFF;
    const LOW: std::ops::RangeInclusive<u32> = 0xDC00..=0xDFFF;
    let replacement = "\u{fffd}".as_bytes();
    let mut out = Vec::with_capacity(input.len());
    let mut in_string = false;
    let mut i = 0;
    while i < input.len() {
        let b = input[i];
        if !in_string || b != b'\\' {
            // UTF-8 puts no quote or backslash inside a character, so a
            // byte is enough to see where a string starts and ends.
            if b == b'"' {
                in_string = !in_string;
            }
            out.push(b);
            i += 1;
            continue;
        }
        match escaped_unit(input, i) {
            Some(unit) if HIGH.contains(&unit) => {
                if escaped_unit(input, i + 6).map_or(false, |next| LOW.contains(&next)) {
                    out.extend_from_slice(&input[i..i + 12]);
                    i += 12;
                } else {
                    out.extend_from_slice(replacement);
                    i += 6;
                }
            }
            Some(unit) if LOW.contains(&unit) => {
                out.extend_from_slice(replacement);
                i += 6;
            }
            Some(_) => {
                out.extend_from_slice(&input[i..i + 6]);
                i += 6;
            }
            None => {
                // Another escape: the backslash and what it escapes, so an
                // escaped quote does not end the string.
                let end = (i + 2).min(input.len());
                out.extend_from_slice(&input[i..end]);
                i = end;
            }
        }
    }
    out
}

/// The event's kind and its payload, cut to fit. None when the input is not
/// a JSON object (of at most 32 levels) whose `hook_event_name` is a plain
/// word (`request::plain_word`), or when it names one of its members twice:
/// json.rs finds the first and the app's JSON.parse the last, so the two
/// would read it apart. Whether the session takes that kind is the holder's
/// to decide: it knows what the session's launch declared. An escaped lone
/// surrogate reads as U+FFFD (`mend_surrogates`).
pub fn event_from(input: &[u8]) -> Option<(String, Value)> {
    let payload = json::parse(&mend_surrogates(input)).ok()?;
    if repeats_a_name(&payload) {
        return None;
    }
    let kind = match payload.get("hook_event_name").and_then(Value::as_str) {
        Some(k) if plain_word(k) => k.to_string(),
        _ => return None,
    };
    Some((kind, cut(payload)))
}

/// The `hook.event` message for one event.
pub fn hook_event(kind: &str, payload: Value) -> Value {
    hook_event_spent(kind, payload, None)
}

/// `hook_event`, with `spent` after the payload when given (2.1.3-beta.31,
/// plan step L13.4): the milliseconds the hook mode had used when it sent
/// the event, its tries at the holder's door included.
pub fn hook_event_spent(kind: &str, payload: Value, spent: Option<u64>) -> Value {
    let mut members = vec![("t", Value::str("hook.event")), ("id", Value::uint(EVENT_ID)), ("kind", Value::str(kind)), ("payload", payload)];
    if let Some(ms) = spent {
        members.push(("spent", Value::uint(ms)));
    }
    Value::obj(members)
}

/// The whole milliseconds the hook mode has used of its `DEADLINE`, which
/// ends at `deadline`: at most the deadline's 2000.
fn spent_by(deadline: Instant) -> u64 {
    let used = DEADLINE.saturating_sub(left(deadline).unwrap_or_default());
    u64::try_from(used.as_millis()).unwrap_or(u64::MAX)
}

/// True when the payload goes as it is: at most `CUT_OVER` bytes as compact
/// JSON, and at most 31 levels deep, so the message carrying it is at most
/// 32.
fn fits(v: &Value) -> bool {
    v.fits_depth(MAX_PAYLOAD_DEPTH) && v.to_json().len() <= CUT_OVER
}

/// The payload rule. A payload that fits (`fits`) is kept as it is.
/// Otherwise `tool_input` and `tool_response` become `{"cut": <bytes>}`, the
/// size of what they held as JSON, every other string longer than
/// `MAX_STRING` as JSON is cut to its longest beginning that is not, and the
/// payload gains `"cut": true` (in place of a `cut` member of its own), so a
/// string cut here does not pass for whole. If that still does not fit,
/// only `KEPT_FIELDS` stay, those that are strings, with `"cut": true`: six
/// strings of at most 4 KiB as JSON, about 25 KiB in all.
pub fn cut(payload: Value) -> Value {
    if fits(&payload) {
        return payload;
    }
    let members = match payload {
        Value::Obj(members) => members,
        _ => return Value::obj(vec![("cut", Value::Bool(true))]),
    };
    let mut members: Vec<(String, Value)> = members
        .into_iter()
        .filter(|(name, _)| name != "cut")
        .map(|(name, mut value)| {
            if name == "tool_input" || name == "tool_response" {
                let bytes = value.to_json().len() as u64;
                (name, Value::obj(vec![("cut", Value::uint(bytes))]))
            } else {
                cut_strings(&mut value);
                (name, value)
            }
        })
        .collect();
    members.push(("cut".to_string(), Value::Bool(true)));
    let smaller = Value::Obj(members);
    if fits(&smaller) {
        return smaller;
    }
    let mut kept: Vec<(String, Value)> = Vec::new();
    for name in KEPT_FIELDS {
        if let Some(Value::Str(s)) = smaller.get(name) {
            kept.push((name.to_string(), Value::Str(s.clone())));
        }
    }
    kept.push(("cut".to_string(), Value::Bool(true)));
    Value::Obj(kept)
}

/// Cut every string in `v` longer than `MAX_STRING` as JSON (values only:
/// a member's name is left as it is).
fn cut_strings(v: &mut Value) {
    match v {
        Value::Str(s) => cut_string(s),
        Value::Arr(items) => items.iter_mut().for_each(cut_strings),
        Value::Obj(members) => members.iter_mut().for_each(|(_, value)| cut_strings(value)),
        _ => {}
    }
}

/// How long `c` is in a JSON string, as `json.rs` writes it.
fn json_len(c: char) -> usize {
    match c {
        '"' | '\\' | '\n' | '\r' | '\t' | '\u{08}' | '\u{0c}' => 2,
        c if (c as u32) < 0x20 => 6,
        c => c.len_utf8(),
    }
}

/// Cut `s` to its longest beginning whose JSON, quotes included, is at most
/// `MAX_STRING` bytes.
fn cut_string(s: &mut String) {
    let mut len = 2;
    let mut end = None;
    for (at, c) in s.char_indices() {
        len += json_len(c);
        if len > MAX_STRING {
            end = Some(at);
            break;
        }
    }
    if let Some(at) = end {
        s.truncate(at);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::{self, Direction, Frame};
    use crate::request::{self, Allowed, Request, HOOK_KINDS, MAX_HOOK_PAYLOAD};
    use crate::serve::MAX_JSON_AFTER_LAUNCH;

    fn strings(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn only_the_doors_busy_is_tried_again() {
        // What the holder's door writes after its hello (serve.rs `serve_conn`).
        let door = hello::error_message(None, request::CODE_BUSY, "this holder serves 16 connections at most");
        assert!(turned_away(&door));
        // A busy that answers a request, another code, another type: not the door.
        assert!(!turned_away(&hello::error_message(Some(EVENT_ID), request::CODE_BUSY, "busy")));
        assert!(!turned_away(&hello::error_message(None, request::CODE_BAD_FIELD, "bad")));
        assert!(!turned_away(&Value::obj(vec![("t", Value::str("hook.taken")), ("re", Value::uint(EVENT_ID)), ("seq", Value::uint(1))])));
        // Tried again inside the 2 s, often enough for a slot that frees.
        assert!(RETRY_EVERY >= Duration::from_millis(10) && RETRY_EVERY * 10 <= DEADLINE);
    }

    #[test]
    fn the_command_line_is_a_store_and_a_session_each_once() {
        let want = Some((PathBuf::from("/s"), "sess-0001".to_string()));
        assert_eq!(parse_args(&strings(&["--store", "/s", "--session", "sess-0001"])), want);
        assert_eq!(parse_args(&strings(&["--session", "sess-0001", "--store", "/s"])), want);
        for bad in [
            &[][..],
            &["--store", "/s"][..],
            &["--session", "sess-0001"][..],
            &["--store", "/s", "--session", "bad"][..],
            &["--store", "/s", "--session", "sess 0001"][..],
            &["--store", "", "--session", "sess-0001"][..],
            &["--store", "/s", "--session", "sess-0001", "--x", "1"][..],
            &["--store", "/s", "--store", "/t", "--session", "sess-0001"][..],
            &["--store", "/s", "--session"][..],
            &["hook", "--store", "/s", "--session", "sess-0001"][..],
        ] {
            assert_eq!(parse_args(&strings(bad)), None, "{bad:?}");
        }
    }

    #[test]
    fn the_hook_and_status_modes_read_a_store_and_a_session_left_out_from_the_environment() {
        let both = |name: &str| match name {
            STORE_ENV => Some("/env-store".to_string()),
            SESSION_ENV => Some("sess-env-01".to_string()),
            _ => None,
        };
        let none = |_: &str| -> Option<String> { None };
        fn read(args: &[&str], env: &dyn Fn(&str) -> Option<String>) -> Option<(PathBuf, String)> {
            parse_args_or_env(&strings(args), env)
        }
        let at = |store: &str, sid: &str| Some((PathBuf::from(store), sid.to_string()));
        // Each left out: from its variable. Each given: the option wins.
        assert_eq!(read(&[], &both), at("/env-store", "sess-env-01"));
        assert_eq!(read(&["--store", "/s"], &both), at("/s", "sess-env-01"));
        assert_eq!(read(&["--session", "sess-0001"], &both), at("/env-store", "sess-0001"));
        assert_eq!(read(&["--store", "/s", "--session", "sess-0001"], &both), at("/s", "sess-0001"));
        // With no variables, the command line as before.
        assert_eq!(read(&["--store", "/s", "--session", "sess-0001"], &none), at("/s", "sess-0001"));
        for args in [&[][..], &["--store", "/s"][..], &["--session", "sess-0001"][..]] {
            assert_eq!(read(args, &none), None, "{args:?}");
        }
        // A variable is held to the option's rules: an empty store, a session
        // id that breaks its pattern.
        let bad = |name: &str| match name {
            STORE_ENV => Some(String::new()),
            SESSION_ENV => Some("bad id".to_string()),
            _ => None,
        };
        assert_eq!(read(&["--session", "sess-0001"], &bad), None);
        assert_eq!(read(&["--store", "/s"], &bad), None);
        // A command line it does not take is not saved by the variables.
        for args in [&["--x", "1"][..], &["--store"][..], &["--store", "/s", "--store", "/t"][..], &["hook"][..]] {
            assert_eq!(read(args, &both), None, "{args:?}");
        }
        // The relay's command line reads no variable.
        assert_eq!(parse_args(&[]), None);
        assert_eq!((STORE_ENV, SESSION_ENV), ("AICC_HELPER_STORE", "AICC_HELPER_SESSION"));
    }

    #[test]
    fn standard_input_is_read_to_its_end_and_kept_only_up_to_the_cap() {
        // How much was kept, once the reader was read to its end.
        let read = |len: usize, max: usize| {
            let bytes: Vec<u8> = (0..len).map(|i| (i % 251) as u8).collect();
            let mut input = std::io::Cursor::new(bytes.clone());
            let kept = read_capped(&mut input, max);
            assert_eq!(input.position(), len as u64, "{len} bytes, cap {max}: not read to its end");
            if let Some(k) = &kept {
                assert_eq!(k, &bytes, "{len} bytes, cap {max}: kept other bytes");
            }
            kept.map(|k| k.len())
        };
        assert_eq!(read(0, 10), Some(0));
        assert_eq!(read(10, 10), Some(10));
        assert_eq!(read(11, 10), None);
        // Several reads of 64 KiB: kept whole up to the cap, and past it read
        // on to the end and kept not at all.
        assert_eq!(read(200_000, 200_000), Some(200_000));
        assert_eq!(read(200_001, 200_000), None);
        assert_eq!(read(200_000, 70_000), None);
        assert_eq!(read(MAX_STDIN, MAX_STDIN), Some(MAX_STDIN));
        assert_eq!(read(MAX_STDIN + 1, MAX_STDIN), None);
        // A read that fails loses the event; one interrupted goes on.
        struct Broken;
        impl Read for Broken {
            fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
                Err(std::io::Error::new(std::io::ErrorKind::Other, "broken"))
            }
        }
        assert_eq!(read_capped(Broken, 10), None);
        struct Interrupted(bool);
        impl Read for Interrupted {
            fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
                if self.0 {
                    return Ok(0);
                }
                self.0 = true;
                buf[0] = b'x';
                Err(std::io::Error::new(std::io::ErrorKind::Interrupted, "again"))
            }
        }
        assert_eq!(read_capped(Interrupted(false), 10), Some(Vec::new()));
    }

    #[test]
    fn the_main_thread_waits_for_the_work_until_its_deadline_and_no_longer() {
        // Nothing comes: it waits, in short waits, until the deadline.
        let (_held, rx) = mpsc::channel::<()>();
        let started = Instant::now();
        let deadline = started + Duration::from_millis(350);
        wait_for_work(&rx, deadline);
        let took = started.elapsed();
        assert!(Instant::now() >= deadline, "returned before the deadline, after {took:?}");
        assert!(took < Duration::from_secs(2), "waited on past the deadline: {took:?}");
        // The work done: at once.
        let (tx, rx) = mpsc::channel::<()>();
        tx.send(()).expect("sent");
        let started = Instant::now();
        wait_for_work(&rx, started + Duration::from_secs(10));
        assert!(started.elapsed() < Duration::from_secs(5), "waited on after the work was done: {:?}", started.elapsed());
        // The work failed or panicked (its sender is dropped): at once.
        let (tx, rx) = mpsc::channel::<()>();
        drop(tx);
        let started = Instant::now();
        wait_for_work(&rx, started + Duration::from_secs(10));
        assert!(started.elapsed() < Duration::from_secs(5), "waited on after the work had gone: {:?}", started.elapsed());
    }

    #[test]
    fn only_a_json_object_naming_a_plain_word_kind_is_an_event() {
        // The app's own, and any other plain word: which kinds a session takes is
        // its holder's to decide (from 2.1.3-beta.18), so another CLI's
        // PermissionRequest is sent on to a holder whose launch declared it.
        let longest = "K".repeat(64);
        let mut kinds: Vec<&str> = HOOK_KINDS.to_vec();
        kinds.extend(["PermissionRequest", "stop", longest.as_str()]);
        for kind in kinds {
            let input = format!("{{\"session_id\":\"abc\",\"hook_event_name\":\"{kind}\"}}");
            let (k, payload) = event_from(input.as_bytes()).expect(kind);
            assert_eq!(k, kind);
            assert_eq!(payload.to_json(), input, "a small payload is kept as it is");
        }
        let deep = format!("{{\"hook_event_name\":\"Stop\",\"x\":{}{}}}", "[".repeat(32), "]".repeat(32));
        let too_long = format!("{{\"hook_event_name\":\"{}\"}}", "K".repeat(65));
        for bad in [
            "",
            "not json",
            "[\"Stop\"]",
            "\"Stop\"",
            "{}",
            "{\"hook_event_name\":\"\"}",
            "{\"hook_event_name\":\"Pre-Tool\"}",
            "{\"hook_event_name\":\"session.idle\"}",
            "{\"hook_event_name\":\"Stop \"}",
            too_long.as_str(),
            "{\"hook_event_name\":1}",
            "{\"hook_event_name\":\"Stop\"} trailing",
            deep.as_str(),
        ] {
            assert!(event_from(bad.as_bytes()).is_none(), "{bad:?}");
        }
        // Pretty-printed JSON is an event too; the payload is measured, and
        // sent, compact.
        let (_, payload) = event_from(b"{\n  \"hook_event_name\": \"Stop\",\n  \"n\": 1\n}\n").expect("pretty JSON");
        assert_eq!(payload.to_json(), "{\"hook_event_name\":\"Stop\",\"n\":1}");
    }

    #[test]
    fn an_escaped_lone_surrogate_reads_as_the_replacement_character() {
        // Node writes a lone surrogate when a string was cut inside a pair,
        // a tool's output cut in the middle of an emoji: still an event.
        let input = br#"{"hook_event_name":"PostToolUse","tool_response":"cut mid-emoji \ud83d"}"#;
        let (kind, payload) = event_from(input).expect("an event");
        assert_eq!(kind, "PostToolUse");
        assert_eq!(payload.get("tool_response").and_then(Value::as_str), Some("cut mid-emoji \u{fffd}"));
        // In this table `%` stands for a backslash.
        let bs = |s: &str| s.replace('%', "\\");
        for (escaped, read) in [
            ("%ud83d", "\u{fffd}"),
            ("%ude00", "\u{fffd}"),
            ("%uD83D", "\u{fffd}"),
            ("%ud83d%u0041", "\u{fffd}A"),
            ("%ud83d%ud83d%ude00", "\u{fffd}\u{1f600}"),
            ("%ude00%ud83d", "\u{fffd}\u{fffd}"),
            ("%ud83d%ude00", "\u{1f600}"),
            ("%%ud83d", "%ud83d"),
            ("%%%ud83d", "%\u{fffd}"),
            ("a%\"%ud83d", "a\"\u{fffd}"),
        ] {
            let input = format!(r#"{{"hook_event_name":"Stop","s":"{}"}}"#, bs(escaped));
            let (_, payload) = event_from(input.as_bytes()).unwrap_or_else(|| panic!("{escaped}"));
            assert_eq!(payload.get("s").and_then(Value::as_str), Some(bs(read).as_str()), "{escaped}");
        }
        // In a member's name too.
        let (_, payload) = event_from(br#"{"hook_event_name":"Stop","\udc00":1}"#).expect("an event");
        assert_eq!(payload.keys(), Some(vec!["hook_event_name", "\u{fffd}"]));
        // What is not JSON stays not JSON.
        for bad in [r#"{"hook_event_name":"Stop","s":"\ud83"}"#, r#"{"hook_event_name":"Stop",\ud83d:1}"#] {
            assert!(event_from(bad.as_bytes()).is_none(), "{bad}");
        }
    }

    #[test]
    fn a_payload_that_names_a_member_twice_is_not_an_event() {
        // json.rs keeps both and finds the first; the app's JSON.parse keeps
        // the last: the kind, the session or the transcript would be read
        // one way here and another way there.
        for input in [
            r#"{"hook_event_name":"Stop","hook_event_name":"PreToolUse"}"#,
            r#"{"hook_event_name":"Stop","session_id":"a","session_id":"b"}"#,
            r#"{"transcript_path":"/a","hook_event_name":"Stop","transcript_path":"/b"}"#,
            r#"{"hook_event_name":"Stop","cut":1,"cut":2}"#,
        ] {
            assert!(event_from(input.as_bytes()).is_none(), "{input}");
        }
        // The names compared are the names read: an escaped `c` is a `c`.
        let escaped = r#"{"hook_event_name":"Stop","%u0063ut":1,"cut":2}"#.replace('%', "\\");
        assert!(event_from(escaped.as_bytes()).is_none(), "{escaped}");
        // A name repeated further in is the tool's own: kept as it came.
        let nested = r#"{"hook_event_name":"Stop","tool_input":{"a":1,"a":2}}"#;
        let (_, payload) = event_from(nested.as_bytes()).expect("an event");
        assert_eq!(payload.to_json(), nested);
    }

    fn json_string_len(s: &str) -> usize {
        Value::str(s).to_json().len()
    }

    #[test]
    fn a_string_is_cut_at_a_character_boundary_to_4_kib_as_json() {
        let cases: [(&str, usize, usize); 5] = [
            // (one character, how many fit, how many are given)
            ("a", 4094, 5000),
            ("\"", 2047, 3000),
            ("\u{1}", 682, 1000),
            ("\u{e9}", 2047, 3000),
            ("\u{1f600}", 1023, 2000),
        ];
        for (unit, fit, given) in cases {
            let mut s = unit.repeat(given);
            cut_string(&mut s);
            assert_eq!(s, unit.repeat(fit), "{unit:?}");
            assert!(json_string_len(&s) <= MAX_STRING);
            assert!(json_string_len(&unit.repeat(fit + 1)) > MAX_STRING, "{unit:?}: one more would fit");
            // What fits already is left alone.
            let mut whole = unit.repeat(fit);
            cut_string(&mut whole);
            assert_eq!(whole, unit.repeat(fit));
        }
    }

    fn obj(members: Vec<(&str, Value)>) -> Value {
        Value::obj(members)
    }

    #[test]
    fn a_large_tool_input_and_tool_response_become_their_size() {
        let input = obj(vec![("command", Value::str("cat big.txt"))]);
        let response = Value::str(&"x".repeat(100 * 1024));
        let payload = obj(vec![
            ("session_id", Value::str("abc")),
            ("hook_event_name", Value::str("PostToolUse")),
            ("tool_name", Value::str("Bash")),
            ("tool_input", input.clone()),
            ("tool_response", response.clone()),
        ]);
        let got = cut(payload);
        let want = obj(vec![
            ("session_id", Value::str("abc")),
            ("hook_event_name", Value::str("PostToolUse")),
            ("tool_name", Value::str("Bash")),
            ("tool_input", obj(vec![("cut", Value::uint(input.to_json().len() as u64))])),
            ("tool_response", obj(vec![("cut", Value::uint(100 * 1024 + 2))])),
            ("cut", Value::Bool(true)),
        ]);
        assert_eq!(got, want);
    }

    #[test]
    fn long_strings_elsewhere_are_cut_and_what_still_does_not_fit_keeps_the_named_fields() {
        // A long prompt: cut to 4 KiB as JSON, the rest kept, and the
        // payload says it was cut.
        let payload = obj(vec![("hook_event_name", Value::str("UserPromptSubmit")), ("cwd", Value::str("/w")), ("prompt", Value::str(&"p".repeat(60 * 1024)))]);
        let cut1 = cut(payload);
        assert_eq!(cut1.get("cwd"), Some(&Value::str("/w")));
        assert_eq!(cut1.get("prompt"), Some(&Value::str(&"p".repeat(MAX_STRING - 2))));
        assert_eq!(cut1.get("cut"), Some(&Value::Bool(true)));
        // A `cut` member of the payload's own is replaced, not repeated.
        let payload = obj(vec![("hook_event_name", Value::str("UserPromptSubmit")), ("cut", Value::str("mine")), ("prompt", Value::str(&"p".repeat(60 * 1024)))]);
        let cut1 = cut(payload);
        assert_eq!(cut1.keys(), Some(vec!["hook_event_name", "prompt", "cut"]));
        assert_eq!(cut1.get("cut"), Some(&Value::Bool(true)));

        // Many fields, none long: only the six stay, those that are strings.
        let mut members = vec![
            ("hook_event_name", Value::str("Notification")),
            ("session_id", Value::str("abc")),
            ("transcript_path", Value::str("/t.jsonl")),
            ("cwd", Value::Arr(vec![Value::str("not a string")])),
        ];
        let names: Vec<String> = (0..2000).map(|n| format!("field{n}")).collect();
        for name in &names {
            members.push((name.as_str(), Value::str("a value of some length")));
        }
        let cut2 = cut(obj(members.clone()));
        assert_eq!(cut2.to_json(), "{\"hook_event_name\":\"Notification\",\"session_id\":\"abc\",\"transcript_path\":\"/t.jsonl\",\"cut\":true}");

        // A subagent's Stop cut that far still names its agent (from
        // 2.1.3-beta.31): the holder offers canvas decisions to none.
        members[0] = ("hook_event_name", Value::str("Stop"));
        members.push(("agent_id", Value::str("a1b2")));
        let cut3 = cut(obj(members));
        assert_eq!(cut3.to_json(), "{\"hook_event_name\":\"Stop\",\"session_id\":\"abc\",\"transcript_path\":\"/t.jsonl\",\"agent_id\":\"a1b2\",\"cut\":true}");
        assert!(!inbox::is_main_turn_end("Stop", &cut3));
    }

    /// A value nested `levels` deep.
    fn nest(levels: usize) -> Value {
        (0..levels).fold(Value::Null, |inner, _| Value::Arr(vec![inner]))
    }

    /// Payloads made to break the bound: long and escaped strings in every
    /// kept field, many fields, long names, deep values.
    fn hostile() -> Vec<Value> {
        let control = "\u{1}".repeat(100_000);
        let emoji = "\u{1f600}".repeat(30_000);
        let long_name = "k".repeat(100_000);
        let mut out = vec![
            obj(vec![("hook_event_name", Value::str("PostToolUse")), ("tool_response", Value::str(&"x".repeat(102_400)))]),
            obj(vec![
                ("hook_event_name", Value::str("Stop")),
                ("session_id", Value::str(&control)),
                ("transcript_path", Value::str(&control)),
                ("cwd", Value::str(&emoji)),
                ("tool_name", Value::str(&control)),
            ]),
            obj(vec![("hook_event_name", Value::str("Stop")), (long_name.as_str(), Value::Null)]),
            obj(vec![("hook_event_name", Value::str("Stop")), ("tool_input", nest(31)), ("other", nest(31))]),
            obj(vec![("hook_event_name", Value::str("Stop")), ("x", nest(31))]),
            obj(vec![("hook_event_name", Value::str("Stop")), ("x", Value::Arr((0..20_000).map(|_| Value::str("ab")).collect()))]),
        ];
        let names: Vec<String> = (0..200).map(|n| format!("prompt{n}")).collect();
        let mut many = vec![("hook_event_name", Value::str("SessionStart"))];
        let long = "\"".repeat(3000);
        for name in &names {
            many.push((name.as_str(), Value::str(&long)));
        }
        out.push(obj(many));
        // Its own `cut` member, and a long prompt: the second step's result.
        out.push(obj(vec![("hook_event_name", Value::str("UserPromptSubmit")), ("cut", Value::Num("1".to_string())), ("prompt", Value::str(&control))]));
        out
    }

    #[test]
    fn whatever_comes_the_message_fits_the_holder_once_launched() {
        for (n, payload) in hostile().into_iter().enumerate() {
            let kind = payload.get("hook_event_name").and_then(Value::as_str).expect("a kind").to_string();
            let got = cut(payload);
            assert!(got.fits_depth(MAX_PAYLOAD_DEPTH), "payload {n} nests too deep");
            assert!(got.to_json().len() <= CUT_OVER, "payload {n} is {} bytes", got.to_json().len());
            // With the most `spent` the hook mode sends (2.1.3-beta.31).
            let message = hook_event_spent(&kind, got, Some(2000));
            let bytes = frame::encode(&Frame::json(0, message.clone()), Direction::AppToHelper).expect("the message encodes");
            assert!(bytes.len() - 9 <= MAX_JSON_AFTER_LAUNCH, "message {n} is {} bytes", bytes.len() - 9);
            let parsed = request::parse_allowed(&message, Allowed { local: true, hooks: true, mcp: false, screen: false, status: false });
            match parsed {
                Ok(Request::HookEvent { payload, bytes, .. }) => {
                    assert_eq!(bytes, payload.to_json().len(), "payload {n}");
                    assert!(bytes <= MAX_HOOK_PAYLOAD, "payload {n}");
                }
                other => panic!("payload {n}: {other:?}"),
            }
        }
    }

    /// 2.1.3-beta.31 (plan step L13.4): `spent` follows the payload only when
    /// given, and is at most the deadline's 2000 milliseconds.
    #[test]
    fn the_event_says_what_the_hook_mode_spent_only_when_given() {
        let payload = || obj(vec![("hook_event_name", Value::str("Stop"))]);
        assert_eq!(hook_event("Stop", payload()).to_json(), "{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{\"hook_event_name\":\"Stop\"}}");
        assert_eq!(hook_event_spent("Stop", payload(), Some(1873)).to_json(), "{\"t\":\"hook.event\",\"id\":2,\"kind\":\"Stop\",\"payload\":{\"hook_event_name\":\"Stop\"},\"spent\":1873}");
        let now = Instant::now();
        let fresh = spent_by(now + DEADLINE);
        assert!(fresh < 500, "a fresh deadline has spent {fresh}");
        assert_eq!(spent_by(now), 2000);
        let half = spent_by(now + DEADLINE / 2);
        assert!((1000..1500).contains(&half), "{half}");
        match request::parse_allowed(&hook_event_spent("Stop", payload(), Some(2000)), Allowed { local: false, hooks: true, mcp: false, screen: false, status: false }) {
            Ok(Request::HookEvent { spent, .. }) => assert_eq!(spent, Some(2000)),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn the_limits_are_the_documented_ones() {
        assert_eq!(DEADLINE, Duration::from_secs(2));
        assert_eq!((MAX_STDIN, CUT_OVER, MAX_STRING), (4 * 1024 * 1024, 48 * 1024, 4 * 1024));
        assert_eq!(MAX_PAYLOAD_DEPTH, 31);
        // Six strings of at most 4 KiB, their names and "cut": well under 48 KiB.
        assert!(KEPT_FIELDS.len() * (MAX_STRING + 20) + 11 < CUT_OVER);
        assert_eq!(KEPT_FIELDS.len(), 6);
        // One wait of the hook and status modes: a twentieth of the deadline,
        // so a wakeup that is lost costs little of it, and no wait is one
        // long timer. No test can lose a wakeup on demand, so this holds it.
        assert_eq!(RECHECK, Duration::from_millis(100));
        // Time to print an offer and say so (2.1.3-beta.31): several tries
        // at the door, and a small part of the 2 s.
        assert_eq!(PRINT_MARGIN, Duration::from_millis(250));
        assert!(PRINT_MARGIN >= RETRY_EVERY * 5 && PRINT_MARGIN * 8 <= DEADLINE);
    }

    #[test]
    fn the_deadline_counts_from_the_process_s_birth() {
        let now = 1_700_000_000_000;
        // A process that took 600 ms to start has 1.4 s of its 2 s left.
        assert_eq!(budget(Some(now - 600), now), Duration::from_millis(1400));
        assert_eq!(budget(Some(now), now), DEADLINE);
        // A start later than 1.5 s leaves the least a run is given, never none.
        assert_eq!(LEAST_BUDGET, Duration::from_millis(500));
        assert_eq!(budget(Some(now - 1500), now), LEAST_BUDGET);
        assert_eq!(budget(Some(now - 1900), now), LEAST_BUDGET);
        assert_eq!(budget(Some(now - 45_000), now), LEAST_BUDGET);
        assert!(LEAST_BUDGET >= PRINT_MARGIN * 2);
        // No birth read, a birth after now, and one long ago: all of it.
        assert_eq!(budget(None, now), DEADLINE);
        assert_eq!(budget(Some(now + 1), now), DEADLINE);
        assert_eq!(budget(Some(now + 3_600_000), now), DEADLINE);
        assert_eq!(budget(Some(now - 60_001), now), DEADLINE);
        assert_eq!(budget(Some(now - 3 * 3_600_000), now), DEADLINE);
        assert_eq!(budget(Some(0), now), DEADLINE);
    }

    /// The budget is worked out before the instant it counts from is read: a
    /// pause between them (the birth's read, the wall clock's) would be taken
    /// twice, and could leave less than `LEAST_BUDGET`.
    #[test]
    fn the_instant_is_read_after_the_birth_and_the_wall_clock() {
        let asked = std::cell::RefCell::new(Vec::new());
        let at = Instant::now();
        let now = 1_700_000_000_000;
        let until = deadline_from(
            || {
                asked.borrow_mut().push("born");
                Some(now - 600)
            },
            || {
                asked.borrow_mut().push("now");
                now
            },
            || {
                asked.borrow_mut().push("instant");
                at
            },
        );
        assert_eq!(until, at + Duration::from_millis(1400));
        assert_eq!(*asked.borrow(), ["born", "now", "instant"]);
    }

    #[test]
    fn this_process_s_birth_is_read_where_the_system_says_and_is_not_after_now() {
        let now = store::now_ms();
        if cfg!(any(windows, target_vendor = "apple")) {
            let born = born().expect("this process's birth");
            assert!(born <= now + 16, "born {born}, now {now}");
        } else {
            assert_eq!(born(), None);
        }
    }

    #[test]
    fn an_offer_is_printed_only_with_the_margin_left() {
        let now = Instant::now();
        assert!(time_to_print(now + DEADLINE));
        assert!(time_to_print(now + PRINT_MARGIN * 3));
        assert!(!time_to_print(now + PRINT_MARGIN / 2));
        assert!(!time_to_print(now + Duration::from_millis(1)));
        assert!(!time_to_print(now));
    }
}

/// The hook and status modes' standard input on macOS and Linux
/// (`read_fd_by`, `StdinBy`), read from a pipe of the test's own in place
/// of descriptor 0, which a test cannot hand the reader.
#[cfg(all(test, unix))]
mod stdin_by_tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};

    /// A new pipe: its read end, and its write end as a file. Both are set
    /// to close on exec, so a process another test starts does not keep the
    /// write end open (set just after, as the transport sets it on macOS,
    /// which has no pipe2).
    #[allow(unsafe_code)]
    fn pipe() -> (OwnedFd, File) {
        let mut fds = [0 as libc::c_int; 2];
        assert_eq!(unsafe { libc::pipe(fds.as_mut_ptr()) }, 0, "a pipe");
        let (r, w) = unsafe { (OwnedFd::from_raw_fd(fds[0]), OwnedFd::from_raw_fd(fds[1])) };
        for fd in [r.as_raw_fd(), w.as_raw_fd()] {
            assert_ne!(unsafe { libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC) }, -1, "close on exec");
        }
        (r, File::from(w))
    }

    /// Input that ends in time is read whole, as soon as it ends: from a
    /// pipe, empty or not, and from /dev/null, a device, which the poll(2)
    /// manual of macOS says poll does not support (POLLNVAL): it is then
    /// read at once, and its end is still the end.
    #[test]
    fn input_that_ends_before_the_deadline_is_read_whole_when_it_ends() {
        for input in [&b"{\"model\":{\"id\":\"m\"}}"[..], &b""[..]] {
            let (r, mut w) = pipe();
            w.write_all(input).expect("write");
            drop(w);
            let started = Instant::now();
            let got = read_fd_by(r.as_raw_fd(), started + Duration::from_secs(10));
            assert_eq!(got.as_deref(), Some(input));
            assert!(started.elapsed() < Duration::from_secs(5), "waited on an input that had ended: {:?}", started.elapsed());
        }
        let null = File::open("/dev/null").expect("/dev/null");
        let started = Instant::now();
        assert_eq!(read_fd_by(null.as_raw_fd(), started + Duration::from_secs(10)), Some(Vec::new()), "/dev/null");
        assert!(started.elapsed() < Duration::from_secs(5), "waited on /dev/null: {:?}", started.elapsed());
    }

    /// Input still open at the deadline is given up at the deadline, not
    /// waited for until it ends: part of a status, then a writer that hangs
    /// and ends its input only 3 s later (or once the reader has returned).
    #[test]
    fn input_still_open_at_the_deadline_is_given_up_at_the_deadline() {
        let (r, mut w) = pipe();
        w.write_all(b"{\"model\":").expect("write");
        let ends_after = Duration::from_secs(3);
        let (stop, stopped) = mpsc::channel::<()>();
        let started = Instant::now();
        let writer = std::thread::spawn(move || {
            let _ = stopped.recv_timeout(ends_after);
            drop(w);
        });
        let deadline = started + Duration::from_millis(300);
        let got = read_fd_by(r.as_raw_fd(), deadline);
        let returned = Instant::now();
        let _ = stop.send(());
        writer.join().expect("the writer");
        assert_eq!(got, None, "kept an input that had not ended by the deadline");
        assert!(returned >= deadline, "gave up {:?} before the deadline", deadline - returned);
        assert!(returned - started < ends_after, "waited {:?}, until the input ended", returned - started);
    }

    /// Input over `MAX_STDIN` is read to its end, so its writer is not cut
    /// off, and kept not at all. The writer sends a further `MAX_STDIN` past
    /// the cap, more than a pipe holds even with 64 KiB pages (1 MiB): a
    /// reader that stopped at the cap, or failed part way, would leave it
    /// blocked in the write.
    #[test]
    fn input_over_the_cap_is_read_to_its_end_and_kept_not_at_all() {
        let (r, mut w) = pipe();
        let writer = std::thread::spawn(move || w.write_all(&vec![b' '; MAX_STDIN * 2]));
        let got = read_fd_by(r.as_raw_fd(), Instant::now() + Duration::from_secs(20));
        // The read end is closed before the writer is waited for. After a
        // read to the end the writer is done already: its write_all returned
        // Ok and its end closed, which is what ended the read. After a read
        // that stopped sooner it is still blocked in the write, and closing
        // the read end makes that write fail (the Rust runtime ignores
        // SIGPIPE, so it is an error, BrokenPipe, not a signal), rather than
        // leave the writer waiting.
        drop(r);
        let wrote = writer.join().expect("the writer");
        assert_eq!(got.map(|kept| kept.len()), None, "kept an input over the cap");
        assert!(wrote.is_ok(), "the input was not read to its end: {wrote:?}");
    }
}
