//! The session's sudo asks (protocol section 15, capability `sudo`, from
//! 2.1.3-beta.26; planning #488, ADR-030 parity row Containers and sudo):
//! `sudo` in a tab's post-connect command takes the password the tab's config
//! saves for it from the app, never typed into the terminal, never in a file,
//! an argument or the environment.
//!
//! The launch of such a tab carries a token the app made for it (64
//! lower-case hex, `TOKEN_ENV`), the store and the session (`STORE_ENV`,
//! `SESSION_ENV`). The app's fixed post-connect wrapper (the app's
//! `session.ts`, `SUDO_STEP`) takes them out of the environment and, for the
//! command alone, makes `sudo` run `sudo -A` with this program as
//! `SUDO_ASKPASS` and the three variables given to it. sudo then runs this
//! program with its prompt, the asker mode (`asked`, `command`): it reads
//! the session's record with the store's own strict reader, connects to the
//! holder with the client list mode uses (the endpoint's checks, then the
//! hello's nonce and session), acks `core` and `sudo` (never `local`), sends
//! one `sudo.ask` {id, token, prompt} and waits for its answer: the password
//! (`sudo.answered`), printed with a line end for sudo. A holder that has no
//! app attached that takes asks answers `not-connected`, and the asker asks
//! again every quarter second until `WAIT` has passed (sudo may ask before
//! the app has attached after its launch).
//!
//! When the app gives no password (it declined, as it does every ask after
//! its one answer, an answer that does not fit, a holder that does not offer
//! `sudo`, or `WAIT` passed), the asker asks in the terminal, as an ordinary
//! askpass on a terminal does (planning #488's review): sudo's prompt on the
//! controlling terminal, one line read there with echo off, printed for
//! sudo (`tty::ask`). So a wrong saved password, or a second sudo on a
//! machine that asks again for every one, is typed in the tab as on the
//! usual SSH path, where sudo asks again in the terminal. With no terminal
//! to ask in (none, or the asker not in its foreground process group) it
//! exits 1 with nothing printed, as before.
//!
//! The holder passes an ask to the connection attached to the terminal when
//! that connection acked `sudo` beside `local` (the app's), as `sudo.ask`
//! {ask, token, prompt} with a number of its own, and the app's `sudo.answer`
//! {id, ask, secret?} back to the asker; it reads neither the token nor the
//! answer (ADR-030 row 4: the app decides). The app answers one ask of a
//! launch, carrying that launch's token, before its CLI's first hook event
//! or status line, and declines every other (the app's `session.ts`).
//!
//! The mode writes no file and starts no process. It never writes to
//! standard error: sudo shows the terminal what an askpass prints there.
//! What the user types in the terminal goes to sudo only, as the app's
//! answer does: never echoed, logged or sent to the holder.

use crate::client::Client;
use crate::frame::{Body, Frame};
use crate::hello::{self, valid_sid};
use crate::json::Value;
use crate::request::{keys_fit, request_id, Refusal, CODE_BAD_FIELD, CODE_NOT_CONNECTED, CODE_TOO_LARGE, MAX_SAFE_INTEGER};
use crate::store;
use std::ffi::OsString;
use std::io::{self, Write};
use std::path::Path;
use std::process::ExitCode;
use std::time::{Duration, Instant};

/// The capability that allows the session's sudo asks.
pub const CAP: &str = "sudo";
/// The variable the launch's token is read from; with it set, and a first
/// argument that is none of the helper's own commands, the program runs as
/// the asker (`asked`).
pub const TOKEN_ENV: &str = "AICC_SUDO_TOKEN";
/// The variable the store is read from.
pub const STORE_ENV: &str = "AICC_SUDO_STORE";
/// The variable the session id is read from.
pub const SESSION_ENV: &str = "AICC_SUDO_SESSION";
/// The longest prompt passed on, in bytes (sudo's own are far shorter).
pub const PROMPT_MAX: usize = 256;
/// The longest password passed on, in bytes.
pub const SECRET_MAX: usize = 1024;
/// The most asks open at once in a session.
pub const OPEN_MAX: usize = 4;
/// The code an asker is answered with when the app gave no password.
pub const CODE_DECLINED: &str = "declined";
/// How long the asker asks (again, while no app that takes asks is attached)
/// and waits for the answer.
pub const WAIT: Duration = Duration::from_secs(30);
/// How long the asker waits before it asks again.
const AGAIN_AFTER: Duration = Duration::from_millis(250);
/// The id of the asker's one `sudo.ask` (app ids are even).
const ASK_ID: u64 = 2;

/// An asker's `sudo.ask`, checked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ask {
    pub id: u64,
    pub token: String,
    pub prompt: String,
}

/// The app's `sudo.answer`, checked: the password, or none (declined).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Answer {
    pub id: u64,
    pub ask: u64,
    pub secret: Option<String>,
}

fn refuse<T>(re: Option<u64>, code: &'static str, text: &str) -> Result<T, Refusal> {
    Err(Refusal { code, re, text: text.to_string() })
}

/// Whether `prompt` may be passed on: at most `PROMPT_MAX` bytes, with no
/// control character.
pub fn prompt_fits(prompt: &str) -> bool {
    prompt.len() <= PROMPT_MAX && !prompt.chars().any(char::is_control)
}

/// Whether `secret` may be passed on: 1 to `SECRET_MAX` bytes, with no zero
/// byte and no line end (sudo would cut the password at either).
pub fn secret_fits(secret: &str) -> bool {
    !secret.is_empty() && secret.len() <= SECRET_MAX && !secret.bytes().any(|b| b == 0 || b == b'\r' || b == b'\n')
}

/// Check a `sudo.ask` {t, id, token, prompt} from an asker.
pub fn parse_ask(v: &Value) -> Result<Ask, Refusal> {
    let id = match request_id(v) {
        Some(id) => id,
        None => return refuse(None, CODE_BAD_FIELD, "id must be an even whole number up to 2^53 - 1"),
    };
    let re = Some(id);
    if !keys_fit(v, &["t", "id", "token", "prompt"], &[]) {
        return refuse(re, CODE_BAD_FIELD, "a field is unknown, missing or given twice");
    }
    let token = match v.get("token").and_then(Value::as_str) {
        Some(t) if crate::askpass::valid_token(t) => t.to_string(),
        _ => return refuse(re, CODE_BAD_FIELD, "token must be 64 lower-case hex characters"),
    };
    let prompt = match v.get("prompt").and_then(Value::as_str) {
        Some(p) => p,
        None => return refuse(re, CODE_BAD_FIELD, "prompt must be a string"),
    };
    if prompt.len() > PROMPT_MAX {
        return refuse(re, CODE_TOO_LARGE, "prompt is over 256 bytes");
    }
    if !prompt_fits(prompt) {
        return refuse(re, CODE_BAD_FIELD, "prompt holds a control character");
    }
    Ok(Ask { id, token, prompt: prompt.to_string() })
}

/// Check a `sudo.answer` {t, id, ask, secret?} from the app; no `secret` is
/// a decline.
pub fn parse_answer(v: &Value) -> Result<Answer, Refusal> {
    let id = match request_id(v) {
        Some(id) => id,
        None => return refuse(None, CODE_BAD_FIELD, "id must be an even whole number up to 2^53 - 1"),
    };
    let re = Some(id);
    if !keys_fit(v, &["t", "id", "ask"], &["secret"]) {
        return refuse(re, CODE_BAD_FIELD, "a field is unknown, missing or given twice");
    }
    let ask = match v.get("ask").and_then(Value::as_u64) {
        Some(n) if (1..=MAX_SAFE_INTEGER).contains(&n) => n,
        _ => return refuse(re, CODE_BAD_FIELD, "ask must be a whole number from 1 to 2^53 - 1"),
    };
    let secret = match v.get("secret") {
        None => None,
        Some(s) => match s.as_str() {
            Some(s) if s.len() > SECRET_MAX => return refuse(re, CODE_TOO_LARGE, "secret is over 1024 bytes"),
            Some(s) if secret_fits(s) => Some(s.to_string()),
            _ => return refuse(re, CODE_BAD_FIELD, "secret must be a string of 1 to 1024 bytes with no zero byte and no line end"),
        },
    };
    Ok(Answer { id, ask, secret })
}

/// `sudo.ask` to the app: the holder's number for it, the asker's token and prompt.
pub fn ask_message(ask: u64, token: &str, prompt: &str) -> Value {
    Value::obj(vec![("t", Value::str("sudo.ask")), ("ask", Value::uint(ask)), ("token", Value::str(token)), ("prompt", Value::str(prompt))])
}

/// `sudo.passed`: the reply to the app's `sudo.answer` `re`, passed on.
pub fn passed_message(re: u64) -> Value {
    Value::obj(vec![("t", Value::str("sudo.passed")), ("re", Value::uint(re))])
}

/// `sudo.answered`: the reply to the asker's `sudo.ask` `re`, the password.
pub fn answered_message(re: u64, secret: &str) -> Value {
    Value::obj(vec![("t", Value::str("sudo.answered")), ("re", Value::uint(re)), ("secret", Value::str(secret))])
}

/// The asker's one `sudo.ask`.
pub fn request_message(token: &str, prompt: &str) -> Value {
    Value::obj(vec![("t", Value::str("sudo.ask")), ("id", Value::uint(ASK_ID)), ("token", Value::str(token)), ("prompt", Value::str(prompt))])
}

/// Whether this run is sudo asking: the token variable is set and the first
/// argument is there and is none of the helper's own commands.
pub fn asked(args: &[OsString]) -> bool {
    std::env::var_os(TOKEN_ENV).is_some() && args.first().map_or(false, |a| !crate::askpass::HELPER_COMMANDS.iter().any(|c| a.as_os_str() == *c))
}

/// sudo's prompt as it is passed on: every argument, joined by a space, with
/// no control character, cut to at most `PROMPT_MAX` bytes.
pub fn prompt_of(args: &[OsString]) -> String {
    let joined = args.iter().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>().join(" ");
    let mut out = String::new();
    for c in joined.chars().filter(|c| !c.is_control()) {
        if out.len() + c.len_utf8() > PROMPT_MAX {
            break;
        }
        out.push(c);
    }
    out
}

/// What one ask got.
enum Got {
    Secret(Vec<u8>),
    /// No app that takes asks is attached now, or the holder could not be
    /// reached: ask again.
    Again,
    No,
}

/// The asker mode: sudo's prompt sent with the launch's token; the password
/// printed with a line end. Exit 0 when the app gave one, or (planning #488's
/// review) when it gave none and a line was typed in the terminal instead.
pub fn command(args: &[OsString]) -> ExitCode {
    let prompt = prompt_of(args);
    let env = |name: &str| std::env::var(name).ok().filter(|v| !v.is_empty());
    let (Some(token), Some(store_dir), Some(sid)) = (env(TOKEN_ENV), env(STORE_ENV), env(SESSION_ENV)) else {
        return from_the_terminal(&prompt);
    };
    if !crate::askpass::valid_token(&token) || !valid_sid(&sid) {
        return from_the_terminal(&prompt);
    }
    let deadline = Instant::now() + WAIT;
    loop {
        match ask_once(Path::new(&store_dir), &sid, &token, &prompt, deadline) {
            Got::Secret(secret) => return print_for_sudo(secret),
            Got::No => return from_the_terminal(&prompt),
            Got::Again => {}
        }
        match crate::hook::left(deadline) {
            Some(left) => std::thread::sleep(left.min(AGAIN_AFTER)),
            None => return from_the_terminal(&prompt),
        }
    }
}

/// A password printed for sudo, with a line end; its bytes cleared after.
fn print_for_sudo(mut secret: Vec<u8>) -> ExitCode {
    secret.push(b'\n');
    let mut out = io::stdout().lock();
    let written = out.write_all(&secret).and_then(|()| out.flush());
    secret.fill(0);
    if written.is_ok() {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

/// planning #488's review: the app gave no password, so the asker asks in
/// the terminal, as an ordinary askpass on a terminal does (`tty::ask`); with
/// none to ask in, it exits 1 with nothing printed, so sudo is given no
/// password (the original sudo then stops asking).
fn from_the_terminal(prompt: &str) -> ExitCode {
    match ask_the_terminal(prompt) {
        Some(line) => print_for_sudo(line),
        None => ExitCode::from(1),
    }
}

#[cfg(unix)]
fn ask_the_terminal(prompt: &str) -> Option<Vec<u8>> {
    tty::ask(prompt, SECRET_MAX)
}

/// sudo runs on macOS and Linux only: elsewhere there is no terminal to ask in.
#[cfg(not(unix))]
fn ask_the_terminal(_prompt: &str) -> Option<Vec<u8>> {
    None
}

/// The asker's terminal (planning #488's review): sudo's prompt on the
/// controlling terminal (`/dev/tty`), one line read there with echo off, as
/// sudo itself and OpenSSH's readpassphrase read one. Only from the
/// terminal's foreground process group (an asker in the background asks
/// nothing). The terminal's settings are put back on every way out, and a
/// signal that came while it read (Ctrl-C, a hangup, Ctrl-Z) is raised again
/// once they are, so it does to the asker what it would have done.
///
/// Unsafe code calls the C library's terminal and signal functions, which
/// `std` has no safe form of; the library denies it elsewhere.
#[cfg(unix)]
#[allow(unsafe_code)]
mod tty {
    use std::fs::OpenOptions;
    use std::io::{self, Read, Write};
    use std::os::fd::AsRawFd;
    use std::sync::atomic::{AtomicI32, Ordering};

    /// The signals caught while it reads: each stops the read (no
    /// SA_RESTART), and is raised again once the terminal is put back.
    const SIGNALS: [libc::c_int; 7] = [libc::SIGINT, libc::SIGQUIT, libc::SIGTERM, libc::SIGHUP, libc::SIGTSTP, libc::SIGTTIN, libc::SIGTTOU];

    /// The last signal caught while it read; 0 for none.
    static CAUGHT: AtomicI32 = AtomicI32::new(0);

    /// The handler: an atomic store only, which is safe in a handler.
    extern "C" fn caught(sig: libc::c_int) {
        CAUGHT.store(sig, Ordering::SeqCst);
    }

    /// The line typed after `prompt`, at most `max` bytes of it kept, with
    /// no line end; None with no terminal, not in its foreground, at its end,
    /// on an error, or when a signal came.
    pub fn ask(prompt: &str, max: usize) -> Option<Vec<u8>> {
        let mut tty = OpenOptions::new().read(true).write(true).open("/dev/tty").ok()?;
        let fd = tty.as_raw_fd();
        // SAFETY: plain calls on a descriptor this function holds open.
        if unsafe { libc::tcgetpgrp(fd) } != unsafe { libc::getpgrp() } {
            return None;
        }
        // SAFETY: termios is plain data; tcgetattr fills it.
        let mut saved: libc::termios = unsafe { std::mem::zeroed() };
        if unsafe { libc::tcgetattr(fd, &mut saved) } != 0 {
            return None;
        }
        CAUGHT.store(0, Ordering::SeqCst);
        let mut before: Vec<(libc::c_int, libc::sigaction)> = Vec::with_capacity(SIGNALS.len());
        for &sig in SIGNALS.iter() {
            // SAFETY: sigaction is plain data; the handler only stores to an atomic.
            let mut act: libc::sigaction = unsafe { std::mem::zeroed() };
            act.sa_sigaction = caught as extern "C" fn(libc::c_int) as libc::sighandler_t;
            act.sa_flags = 0;
            let mut old: libc::sigaction = unsafe { std::mem::zeroed() };
            unsafe { libc::sigemptyset(&mut act.sa_mask) };
            if unsafe { libc::sigaction(sig, &act, &mut old) } == 0 {
                before.push((sig, old));
            }
        }
        // Echo off, a line at a time, Enter ending it; input typed before
        // the prompt is dropped (TCSAFLUSH), as sudo's own prompt drops it.
        let mut quiet = saved;
        quiet.c_lflag &= !(libc::ECHO | libc::ECHOE | libc::ECHOK | libc::ECHONL);
        quiet.c_lflag |= libc::ICANON;
        quiet.c_iflag |= libc::ICRNL;
        let mut line: Vec<u8> = Vec::new();
        let mut ended = false;
        // SAFETY: a plain call with a termios read from this terminal.
        let set = unsafe { libc::tcsetattr(fd, libc::TCSAFLUSH, &quiet) } == 0;
        if set && tty.write_all(prompt.as_bytes()).and_then(|()| tty.flush()).is_ok() {
            let mut byte = [0u8; 1];
            while CAUGHT.load(Ordering::SeqCst) == 0 {
                match tty.read(&mut byte) {
                    Ok(0) => break,
                    Ok(_) if byte[0] == b'\n' || byte[0] == b'\r' => {
                        ended = true;
                        break;
                    }
                    Ok(_) => {
                        if line.len() < max {
                            line.push(byte[0]);
                        }
                    }
                    Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                    Err(_) => break,
                }
            }
            byte[0] = 0;
        }
        // Put the terminal back (what was typed after the line is kept), and
        // the line end its echo did not show.
        // SAFETY: a plain call with the termios read from this terminal above.
        unsafe { libc::tcsetattr(fd, libc::TCSADRAIN, &saved) };
        if set {
            let _ = tty.write_all(b"\n").and_then(|()| tty.flush());
        }
        for (sig, old) in before.iter() {
            // SAFETY: each action as it was before this function set its own.
            unsafe { libc::sigaction(*sig, old, std::ptr::null_mut()) };
        }
        let sig = CAUGHT.swap(0, Ordering::SeqCst);
        if sig != 0 || !ended {
            line.fill(0);
            if sig != 0 {
                // SAFETY: the signal it caught, to itself, with its own action back.
                unsafe { libc::kill(libc::getpid(), sig) };
            }
            return None;
        }
        Some(line)
    }
}

/// One connection to the session's holder, one ask, its answer.
fn ask_once(store_dir: &Path, sid: &str, token: &str, prompt: &str, deadline: Instant) -> Got {
    let rec = match store::read(store_dir, sid) {
        Some(Ok(rec)) => rec,
        _ => return Got::No,
    };
    let Some(wait) = crate::hook::left(deadline) else {
        return Got::No;
    };
    let mut client = match Client::to_record(&rec, wait) {
        Ok(c) => c,
        Err(_) => return Got::Again,
    };
    // A holder from before sudo asks is sent nothing, not even the ack.
    if !client.hello.caps.iter().any(|c| c == CAP) {
        return Got::No;
    }
    if client.send(hello::ack_message(1, &["core", CAP])).is_err() || client.send(request_message(token, prompt)).is_err() {
        return Got::Again;
    }
    loop {
        let Some(wait) = crate::hook::left(deadline) else {
            return Got::No;
        };
        match client.recv(wait) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => {
                if v.get("re").and_then(Value::as_u64) != Some(ASK_ID) {
                    continue;
                }
                return match v.get("t").and_then(Value::as_str) {
                    Some("sudo.answered") => match v.get("secret").and_then(Value::as_str) {
                        Some(s) if secret_fits(s) => Got::Secret(s.as_bytes().to_vec()),
                        _ => Got::No,
                    },
                    Some("error") if v.get("code").and_then(Value::as_str) == Some(CODE_NOT_CONNECTED) => Got::Again,
                    _ => Got::No,
                };
            }
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => return Got::No,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    fn v(text: &str) -> Value {
        json::parse(text.as_bytes()).unwrap()
    }

    #[test]
    fn an_ask_carries_an_even_id_a_token_of_the_apps_and_a_short_plain_prompt() {
        let ask = parse_ask(&v(&format!("{{\"t\":\"sudo.ask\",\"id\":2,\"token\":\"{TOKEN}\",\"prompt\":\"[sudo] password for dev: \"}}"))).unwrap();
        assert_eq!(ask, Ask { id: 2, token: TOKEN.to_string(), prompt: "[sudo] password for dev: ".to_string() });
        assert_eq!(parse_ask(&v(&format!("{{\"t\":\"sudo.ask\",\"id\":3,\"token\":\"{TOKEN}\",\"prompt\":\"p\"}}"))).unwrap_err().code, CODE_BAD_FIELD);
        assert_eq!(parse_ask(&v(&format!("{{\"t\":\"sudo.ask\",\"id\":2,\"token\":\"{}\",\"prompt\":\"p\"}}", TOKEN.to_uppercase()))).unwrap_err().code, CODE_BAD_FIELD);
        assert_eq!(parse_ask(&v(&format!("{{\"t\":\"sudo.ask\",\"id\":2,\"token\":\"{TOKEN}\",\"prompt\":\"a\\nb\"}}"))).unwrap_err().code, CODE_BAD_FIELD);
        assert_eq!(parse_ask(&v(&format!("{{\"t\":\"sudo.ask\",\"id\":2,\"token\":\"{TOKEN}\",\"prompt\":\"{}\"}}", "x".repeat(PROMPT_MAX + 1)))).unwrap_err().code, CODE_TOO_LARGE);
        assert!(parse_ask(&v(&format!("{{\"t\":\"sudo.ask\",\"id\":2,\"token\":\"{TOKEN}\",\"prompt\":\"{}\"}}", "x".repeat(PROMPT_MAX)))).is_ok());
        assert_eq!(parse_ask(&v(&format!("{{\"t\":\"sudo.ask\",\"id\":2,\"token\":\"{TOKEN}\",\"prompt\":\"p\",\"more\":1}}"))).unwrap_err().code, CODE_BAD_FIELD);
    }

    #[test]
    fn an_answer_is_a_password_with_no_line_end_or_none_for_a_decline() {
        assert_eq!(parse_answer(&v("{\"t\":\"sudo.answer\",\"id\":4,\"ask\":1,\"secret\":\"s3 cret\"}")).unwrap(), Answer { id: 4, ask: 1, secret: Some("s3 cret".to_string()) });
        assert_eq!(parse_answer(&v("{\"t\":\"sudo.answer\",\"id\":4,\"ask\":1}")).unwrap(), Answer { id: 4, ask: 1, secret: None });
        for bad in ["\"\"", "\"a\\nb\"", "\"a\\rb\"", "\"a\\u0000b\"", "1"] {
            let text = format!("{{\"t\":\"sudo.answer\",\"id\":4,\"ask\":1,\"secret\":{bad}}}");
            assert_eq!(parse_answer(&v(&text)).unwrap_err().code, CODE_BAD_FIELD, "{bad}");
        }
        let long = format!("{{\"t\":\"sudo.answer\",\"id\":4,\"ask\":1,\"secret\":\"{}\"}}", "a".repeat(SECRET_MAX + 1));
        assert_eq!(parse_answer(&v(&long)).unwrap_err().code, CODE_TOO_LARGE);
        assert_eq!(parse_answer(&v("{\"t\":\"sudo.answer\",\"id\":4,\"ask\":0}")).unwrap_err().code, CODE_BAD_FIELD);
    }

    #[test]
    fn the_prompt_passed_on_has_no_control_character_and_fits() {
        let args: Vec<OsString> = vec!["[sudo] password".into(), "for\tdev: ".into()];
        assert_eq!(prompt_of(&args), "[sudo] password fordev: ");
        let long: Vec<OsString> = vec!["y".repeat(PROMPT_MAX + 9).into()];
        assert_eq!(prompt_of(&long).len(), PROMPT_MAX);
        assert!(prompt_fits(&prompt_of(&long)));
    }

    #[test]
    fn the_messages_carry_what_each_side_reads() {
        assert_eq!(ask_message(7, TOKEN, "p").to_json(), format!("{{\"t\":\"sudo.ask\",\"ask\":7,\"token\":\"{TOKEN}\",\"prompt\":\"p\"}}"));
        assert_eq!(passed_message(4).to_json(), "{\"t\":\"sudo.passed\",\"re\":4}");
        assert_eq!(answered_message(2, "s").to_json(), "{\"t\":\"sudo.answered\",\"re\":2,\"secret\":\"s\"}");
        assert_eq!(request_message(TOKEN, "p").to_json(), format!("{{\"t\":\"sudo.ask\",\"id\":2,\"token\":\"{TOKEN}\",\"prompt\":\"p\"}}"));
    }
}
