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
//! (`sudo.answered`), printed with a line end for sudo, or anything else,
//! and it exits 1 with nothing printed. A holder that has no app attached
//! that takes asks answers `not-connected`, and the asker asks again every
//! quarter second until `WAIT` has passed (sudo may ask before the app has
//! attached after its launch).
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
/// printed with a line end. Exit 0 only when the app gave one.
pub fn command(args: &[OsString]) -> ExitCode {
    let prompt = prompt_of(args);
    let env = |name: &str| std::env::var(name).ok().filter(|v| !v.is_empty());
    let (Some(token), Some(store_dir), Some(sid)) = (env(TOKEN_ENV), env(STORE_ENV), env(SESSION_ENV)) else {
        return ExitCode::from(1);
    };
    if !crate::askpass::valid_token(&token) || !valid_sid(&sid) {
        return ExitCode::from(1);
    }
    let deadline = Instant::now() + WAIT;
    loop {
        match ask_once(Path::new(&store_dir), &sid, &token, &prompt, deadline) {
            Got::Secret(mut secret) => {
                secret.push(b'\n');
                let mut out = io::stdout().lock();
                let written = out.write_all(&secret).and_then(|()| out.flush());
                secret.fill(0);
                return if written.is_ok() { ExitCode::SUCCESS } else { ExitCode::from(1) };
            }
            Got::No => return ExitCode::from(1),
            Got::Again => {}
        }
        match crate::hook::left(deadline) {
            Some(left) => std::thread::sleep(left.min(AGAIN_AFTER)),
            None => return ExitCode::from(1),
        }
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
