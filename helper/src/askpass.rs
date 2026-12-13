//! The askpass mode (2.1.3-beta.26, planning #487; protocol section 3 as built
//! in this preview): how ssh on this computer asks for a machine's saved
//! password, or for what the user types in the app (a key's passphrase, a
//! password for a machine none of whose configs keeps one the app can use).
//!
//! The app starts that ssh with `SSH_ASKPASS` naming this program,
//! `SSH_ASKPASS_REQUIRE=force`, and two variables of that one ssh:
//! `AICC_ASKPASS_ENDPOINT`, the app's askpass server for its run (a named
//! pipe, `\\.\pipe\aicc-askpass-<32 hex>`, on Windows; a socket named
//! `askpass.sock` in a private folder on macOS and Linux), and
//! `AICC_ASKPASS_TOKEN`, 64 lower-case hex, that ssh's own. ssh runs this
//! program with its prompt as the argument. This mode sends one line,
//! `AICC-ASKPASS 1 <token> <prompt as hex>`, and reads one line back:
//! `ok <answer as hex>` prints the answer and a line end and exits 0;
//! anything else (`no`, nothing, a line it does not take, no server) prints
//! nothing and exits 1, which ssh takes as no answer. The answer is never
//! in an argument, a variable or a file, and this mode writes nothing to
//! standard error.
//!
//! What is answered is the app's decision alone (src/main/remote-helper/
//! askpass.ts): the saved password, once per ssh, at ssh's own password
//! prompt for that machine; a key's passphrase or a password the user typed
//! in the app's dialog (or kept for the run); never a host key question or a
//! code.
//!
//! The mode is chosen when `AICC_ASKPASS_TOKEN` is set and the first
//! argument is none of the helper's own commands (`main.rs`), so a command
//! the helper runs on a machine whose sshd took that variable from the app's
//! ssh (a config's `SendEnv`) still runs as itself.

use std::ffi::OsString;
use std::io::{self, Read, Write};
use std::process::ExitCode;
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
use std::time::Duration;

/// The variable that carries this ssh's token, and chooses the mode.
pub const TOKEN_ENV: &str = "AICC_ASKPASS_TOKEN";
/// The variable that names the app's askpass server.
pub const ENDPOINT_ENV: &str = "AICC_ASKPASS_ENDPOINT";
/// The longest prompt sent, in bytes (ssh's own are far shorter).
pub const PROMPT_MAX: usize = 1024;
/// The longest answer taken, in bytes (the app sends at most this).
pub const ANSWER_MAX: usize = 1024;
/// The longest line read back: `ok `, the answer as hex, the line end.
const LINE_MAX: usize = 3 + 2 * ANSWER_MAX + 1;
/// How long the server has to answer: longer than the app's dialog waits on
/// the user (90 s, shared/remote-sign-in.ts REMOTE_SIGN_IN_WAIT_MS).
#[cfg(any(windows, target_os = "linux", target_os = "macos"))]
const WAIT: Duration = Duration::from_secs(120);
/// The name of a Windows endpoint, before its 32 hex.
pub const PIPE_PREFIX: &str = r"\\.\pipe\aicc-askpass-";
/// The name of a macOS or Linux endpoint, in its private folder.
pub const SOCKET_NAME: &str = "askpass.sock";

/// The helper's own commands: with one of them first, the program runs as
/// that command even with `AICC_ASKPASS_TOKEN` set. Every command `main.rs`
/// takes is here (its test checks the usage line against it).
pub const HELPER_COMMANDS: &[&str] = &[
    "version",
    "hello",
    "selftest",
    "hold",
    "list",
    "field",
    "hook",
    "status",
    "mcp",
    "bridge",
    "run",
    "start",
    "end",
    "console-hosts",
    "end-console-host",
    "capture",
    "clip",
    "wait",
    "tools",
    "memory",
    "tray",
    "__console-parent",
    "__echo",
    "__close-check",
    "__clipboard",
    "__tray",
];

/// Whether this run is ssh asking: the token variable is set and the first
/// argument is there and is none of the helper's own commands.
pub fn asked(args: &[OsString]) -> bool {
    std::env::var_os(TOKEN_ENV).is_some() && args.first().map_or(false, |a| !HELPER_COMMANDS.iter().any(|c| a.as_os_str() == *c))
}

/// A token as the app makes one: 64 lower-case hex.
pub fn valid_token(token: &str) -> bool {
    token.len() == 64 && token.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Lower-case hex of `bytes`.
fn hex(bytes: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(char::from(DIGITS[usize::from(b >> 4)]));
        out.push(char::from(DIGITS[usize::from(b & 0x0f)]));
    }
    out
}

fn nibble(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        _ => None,
    }
}

/// The line sent for `prompt`, or None when the token is not one the app
/// makes or the prompt is longer than PROMPT_MAX bytes.
pub fn request_line(token: &str, prompt: &str) -> Option<String> {
    if !valid_token(token) || prompt.len() > PROMPT_MAX {
        return None;
    }
    Some(format!("AICC-ASKPASS 1 {token} {}\n", hex(prompt.as_bytes())))
}

/// The answer in a line read back (its line end taken off), or None for any
/// line but `ok <hex>` of at most ANSWER_MAX bytes holding no line end and
/// no zero byte (ssh would cut the answer at either).
pub fn read_answer(line: &[u8]) -> Option<Vec<u8>> {
    let rest = line.strip_prefix(b"ok ")?;
    if rest.len() % 2 != 0 || rest.len() > 2 * ANSWER_MAX {
        return None;
    }
    let mut out = Vec::with_capacity(rest.len() / 2);
    for pair in rest.chunks(2) {
        let b = (nibble(pair[0])? << 4) | nibble(pair[1])?;
        if b == 0 || b == b'\r' || b == b'\n' {
            return None;
        }
        out.push(b);
    }
    Some(out)
}

/// Whether `endpoint` is one the app makes on this system.
pub fn valid_endpoint(endpoint: &str) -> bool {
    #[cfg(windows)]
    {
        endpoint.strip_prefix(PIPE_PREFIX).map_or(false, |r| r.len() == 32 && r.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
    }
    #[cfg(not(windows))]
    {
        let p = std::path::Path::new(endpoint);
        p.is_absolute() && p.file_name().map_or(false, |n| n == SOCKET_NAME) && endpoint.len() < 100
    }
}

/// ssh's question: the prompt (every argument, joined by a space, so a
/// prompt split into words still reads as it was written), sent with this
/// ssh's token; the answer printed with a line end. Exit 0 only when the
/// app answered.
pub fn command(args: &[OsString]) -> ExitCode {
    let prompt = args.iter().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>().join(" ");
    let (Ok(token), Ok(endpoint)) = (std::env::var(TOKEN_ENV), std::env::var(ENDPOINT_ENV)) else {
        return ExitCode::from(1);
    };
    let Some(line) = request_line(&token, &prompt) else {
        return ExitCode::from(1);
    };
    if !valid_endpoint(&endpoint) {
        return ExitCode::from(1);
    }
    match ask(&endpoint, &line) {
        Ok(Some(mut answer)) => {
            answer.push(b'\n');
            let mut out = io::stdout().lock();
            let written = out.write_all(&answer).and_then(|()| out.flush());
            answer.fill(0);
            if written.is_ok() {
                ExitCode::SUCCESS
            } else {
                ExitCode::from(1)
            }
        }
        _ => ExitCode::from(1),
    }
}

/// Send `line` to the server at `endpoint` and read its one line back.
fn ask(endpoint: &str, line: &str) -> io::Result<Option<Vec<u8>>> {
    let mut s = connect(endpoint)?;
    s.write_all(line.as_bytes())?;
    s.flush()?;
    let mut got: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 512];
    loop {
        let n = s.read(&mut chunk)?;
        if n == 0 {
            got.fill(0);
            return Ok(None);
        }
        got.extend_from_slice(&chunk[..n]);
        chunk.fill(0);
        if let Some(at) = got.iter().position(|&b| b == b'\n') {
            let answer = read_answer(&got[..at]);
            got.fill(0);
            return Ok(answer);
        }
        if got.len() > LINE_MAX {
            got.fill(0);
            return Ok(None);
        }
    }
}

/// The app's pipe, as a client that lets the server identify it and never
/// act as it (`transport::connect`).
#[cfg(windows)]
fn connect(endpoint: &str) -> io::Result<crate::transport::Stream> {
    let mut s = crate::transport::connect(endpoint, WAIT)?;
    s.set_read_timeout(Some(WAIT))?;
    Ok(s)
}

/// The app's socket, only in a real folder of this user's that no one else
/// may open, and only to a server that runs as the folder's owner. macOS has
/// the same body from 2.1.3-beta.30 (step L4.1): its peer's user id comes from
/// `getpeereid` where Linux reads `SO_PEERCRED` (`transport/unix.rs` `peer_uid`).
#[cfg(any(target_os = "linux", target_os = "macos"))]
fn connect(endpoint: &str) -> io::Result<std::os::unix::net::UnixStream> {
    use std::os::unix::fs::MetadataExt;
    use std::os::unix::io::AsRawFd;
    let path = std::path::Path::new(endpoint);
    let dir = path.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "an endpoint needs a folder"))?;
    crate::transport::check_dir(dir)?;
    let owner = std::fs::symlink_metadata(dir)?.uid();
    let s = std::os::unix::net::UnixStream::connect(path)?;
    if crate::transport::peer_uid(s.as_raw_fd())? != owner {
        return Err(io::Error::new(io::ErrorKind::PermissionDenied, "the askpass server runs as another user"));
    }
    s.set_read_timeout(Some(WAIT))?;
    s.set_write_timeout(Some(WAIT))?;
    Ok(s)
}

/// Any other Unix: the helper is not built for one, and its transport cannot
/// say who a peer is there, so the mode answers nothing.
#[cfg(all(unix, not(any(target_os = "linux", target_os = "macos"))))]
fn connect(_endpoint: &str) -> io::Result<std::os::unix::net::UnixStream> {
    Err(io::Error::new(io::ErrorKind::Unsupported, "the askpass mode runs on Windows, macOS and Linux only"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn a_request_carries_the_token_and_the_prompt_as_hex_on_one_line() {
        let line = request_line(TOKEN, "dev@rocky's password: ").unwrap();
        assert_eq!(line, format!("AICC-ASKPASS 1 {TOKEN} 64657640726f636b7927732070617373776f72643a20\n"));
        assert!(!line[..line.len() - 1].contains('\n'));
    }

    #[test]
    fn a_token_that_is_not_64_lower_case_hex_or_a_prompt_past_its_cap_sends_nothing() {
        assert!(request_line(&TOKEN.to_uppercase(), "p").is_none());
        assert!(request_line(&TOKEN[..63], "p").is_none());
        assert!(request_line(&format!("{TOKEN}0"), "p").is_none());
        assert!(request_line(&TOKEN.replace('0', "g"), "p").is_none());
        assert!(request_line(TOKEN, &"x".repeat(PROMPT_MAX)).is_some());
        assert!(request_line(TOKEN, &"x".repeat(PROMPT_MAX + 1)).is_none());
    }

    #[test]
    fn only_ok_and_lower_case_hex_is_an_answer() {
        assert_eq!(read_answer(b"ok 736563726574").unwrap(), b"secret");
        assert_eq!(read_answer(b"ok ").unwrap(), b"");
        assert!(read_answer(b"no").is_none());
        assert!(read_answer(b"OK 736563726574").is_none());
        assert_eq!(read_answer(b"ok 7365637265").unwrap(), b"secre");
        assert!(read_answer(b"ok 736").is_none(), "an odd length");
        assert!(read_answer(b"ok 73656372657G").is_none(), "not hex");
        assert!(read_answer(b"ok 7365637265 74").is_none(), "a space inside");
        assert!(read_answer(b"ok 5A").is_none(), "upper case");
    }

    #[test]
    fn an_answer_holding_a_line_end_or_a_zero_byte_or_past_its_cap_is_none() {
        assert!(read_answer(b"ok 610a62").is_none());
        assert!(read_answer(b"ok 610d62").is_none());
        assert!(read_answer(b"ok 610062").is_none());
        let at_cap = format!("ok {}", "61".repeat(ANSWER_MAX));
        assert_eq!(read_answer(at_cap.as_bytes()).unwrap().len(), ANSWER_MAX);
        let past = format!("ok {}", "61".repeat(ANSWER_MAX + 1));
        assert!(read_answer(past.as_bytes()).is_none());
    }

    #[test]
    fn an_endpoint_is_one_the_app_makes_on_this_system() {
        #[cfg(windows)]
        {
            assert!(valid_endpoint(&format!("{PIPE_PREFIX}{}", "a".repeat(32))));
            assert!(!valid_endpoint(&format!("{PIPE_PREFIX}{}", "a".repeat(31))));
            assert!(!valid_endpoint(&format!(r"\\server\pipe\aicc-askpass-{}", "a".repeat(32))));
            assert!(!valid_endpoint(r"\\.\pipe\aicc-helper-x"));
        }
        #[cfg(not(windows))]
        {
            assert!(valid_endpoint("/tmp/aicc-askpass-x/askpass.sock"));
            assert!(!valid_endpoint("tmp/aicc-askpass-x/askpass.sock"));
            assert!(!valid_endpoint("/tmp/aicc-askpass-x/other.sock"));
        }
    }
}
