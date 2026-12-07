//! The askpass mode (2.1.3-beta.26, planning #487; `askpass.rs`) as a
//! program, the way ssh on the app's computer runs it: with its prompt as the
//! argument, `AICC_ASKPASS_TOKEN` and `AICC_ASKPASS_ENDPOINT` set. It sends
//! one line to the app's server at that endpoint and prints the answer with
//! a line end (exit 0), or prints nothing (exit 1) when the server says no,
//! is not there, or (macOS and Linux) sits in a folder other users may open.
//! With the token set, a helper command is still that command.
//!
//! The server here stands in for the app's (src/main/remote-helper/
//! askpass.ts): a Unix socket in a private folder on macOS and Linux
//! (2.1.3-beta.30 step L4.1 opened the mode to macOS), a named pipe of this
//! user's on Windows.
#![cfg(any(windows, target_os = "linux", target_os = "macos"))]

use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const TOKEN: &str = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
const PROMPT: &str = "dev@rocky.lan's password: ";

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// The program's run as ssh starts it: its output, error text and exit status.
fn run_askpass(endpoint: &str, args: &[&str]) -> (String, String, Option<i32>) {
    let out = Command::new(HELPER)
        .args(args)
        .env("AICC_ASKPASS_TOKEN", TOKEN)
        .env("AICC_ASKPASS_ENDPOINT", endpoint)
        .stdin(Stdio::null())
        .output()
        .expect("the helper runs");
    (String::from_utf8_lossy(&out.stdout).into_owned(), String::from_utf8_lossy(&out.stderr).into_owned(), out.status.code())
}

/// Read one line from `s` (at most 8 KiB), then write `reply`.
fn serve_one<S: Read + Write>(mut s: S, reply: &str) -> String {
    let mut got = Vec::new();
    let mut b = [0u8; 256];
    while !got.contains(&b'\n') && got.len() < 8192 {
        let n = s.read(&mut b).expect("read the line");
        if n == 0 {
            break;
        }
        got.extend_from_slice(&b[..n]);
    }
    s.write_all(reply.as_bytes()).expect("answer");
    let _ = s.flush();
    String::from_utf8_lossy(&got).into_owned()
}

#[cfg(unix)]
mod server {
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::UnixListener;
    use std::path::PathBuf;

    /// A folder of this test's own, of `mode`, with a socket in it named as
    /// the app names one. Removed when dropped.
    pub struct Server {
        pub dir: PathBuf,
        pub listener: UnixListener,
    }

    /// Where the test's folders go: the temporary folder on Linux; /tmp on
    /// macOS, where the app falls back to as well, because the temporary
    /// folder there (under /var/folders) leaves a socket path close to the
    /// askpass's bound on an endpoint (`askpass.rs` `valid_endpoint`).
    fn base() -> PathBuf {
        if cfg!(target_os = "macos") {
            PathBuf::from("/tmp")
        } else {
            std::env::temp_dir()
        }
    }

    impl Server {
        pub fn new(name: &str, mode: u32) -> Server {
            let dir = base().join(format!("aicc-askpass-test-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir(&dir).expect("a folder");
            std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(mode)).expect("its mode");
            let listener = UnixListener::bind(dir.join("askpass.sock")).expect("bind");
            Server { dir, listener }
        }
        pub fn endpoint(&self) -> String {
            self.dir.join("askpass.sock").to_string_lossy().into_owned()
        }
        /// Answer the next connection with `reply`; the line it sent comes
        /// back on the channel. The server goes with the thread, and its
        /// folder once it has answered.
        pub fn answer(self, reply: &'static str) -> (String, std::sync::mpsc::Receiver<String>) {
            let (tx, rx) = std::sync::mpsc::channel();
            let endpoint = self.endpoint();
            std::thread::spawn(move || {
                if let Ok((s, _)) = self.listener.accept() {
                    let _ = tx.send(super::serve_one(s, reply));
                }
            });
            (endpoint, rx)
        }
    }

    impl Drop for Server {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }
}

#[cfg(windows)]
mod server {
    use aicc_helper::transport::Listener;

    /// A pipe of this user's, named as the app names one.
    pub struct Server {
        pub listener: Listener,
    }

    impl Server {
        pub fn new(_name: &str, _mode: u32) -> Server {
            let random = aicc_helper::random::hex(16).expect("random");
            let listener = Listener::bind_at(&format!(r"\\.\pipe\aicc-askpass-{random}")).expect("bind");
            Server { listener }
        }
        pub fn endpoint(&self) -> String {
            self.listener.endpoint().to_string()
        }
        /// Answer the next connection with `reply`; the line it sent comes
        /// back on the channel. The server goes with the thread.
        pub fn answer(self, reply: &'static str) -> (String, std::sync::mpsc::Receiver<String>) {
            let (tx, rx) = std::sync::mpsc::channel();
            let endpoint = self.endpoint();
            std::thread::spawn(move || {
                if let Ok(s) = self.listener.accept() {
                    let _ = tx.send(super::serve_one(s, reply));
                }
            });
            (endpoint, rx)
        }
    }
}

#[test]
fn the_answer_is_printed_with_a_line_end_and_nothing_else_on_exit_0() {
    let (endpoint, rx) = server::Server::new("answered", 0o700).answer("ok 73336372657420776f7264\n");
    let (out, err, code) = run_askpass(&endpoint, &[PROMPT]);
    assert_eq!((out.as_str(), err.as_str(), code), ("s3cret word\n", "", Some(0)));
    let line = rx.recv_timeout(Duration::from_secs(10)).expect("the server got a line");
    assert_eq!(line, format!("AICC-ASKPASS 1 {TOKEN} {}\n", hex(PROMPT.as_bytes())));
}

#[test]
fn a_prompt_split_into_words_is_sent_as_it_was_written() {
    let (endpoint, rx) = server::Server::new("split", 0o700).answer("no\n");
    let (out, _err, code) = run_askpass(&endpoint, &["dev@rocky.lan's", "password:"]);
    assert_eq!((out.as_str(), code), ("", Some(1)));
    let line = rx.recv_timeout(Duration::from_secs(10)).expect("the server got a line");
    assert_eq!(line, format!("AICC-ASKPASS 1 {TOKEN} {}\n", hex(b"dev@rocky.lan's password:")));
}

#[test]
fn no_and_a_line_that_is_not_an_answer_print_nothing_and_exit_1() {
    for reply in ["no\n", "ok 7365637265740a\n", "OK 736563726574\n", "ok 7365637265 74\n", "\n"] {
        let (endpoint, _rx) = server::Server::new(&format!("refused-{}", reply.len()), 0o700).answer(reply);
        let (out, err, code) = run_askpass(&endpoint, &[PROMPT]);
        assert_eq!((out.as_str(), err.as_str(), code), ("", "", Some(1)), "{reply:?}");
    }
}

#[test]
fn with_no_server_there_it_prints_nothing_and_exits_1_at_once() {
    let server = server::Server::new("gone", 0o700);
    let endpoint = server.endpoint();
    drop(server);
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let _ = tx.send(run_askpass(&endpoint, &[PROMPT]));
    });
    let (out, _err, code) = rx.recv_timeout(Duration::from_secs(20)).expect("it ends by itself");
    assert_eq!((out.as_str(), code), ("", Some(1)));
}

#[test]
fn an_endpoint_the_app_does_not_make_is_never_reached() {
    let (out, _err, code) = run_askpass(if cfg!(windows) { r"\\.\pipe\aicc-helper-something" } else { "/tmp/not-an-askpass-endpoint.sock" }, &[PROMPT]);
    assert_eq!((out.as_str(), code), ("", Some(1)));
}

#[cfg(unix)]
#[test]
fn a_socket_in_a_folder_other_users_may_open_is_never_reached() {
    let server = server::Server::new("open", 0o755);
    let endpoint = server.endpoint();
    server.listener.set_nonblocking(true).expect("nonblocking");
    let (out, _err, code) = run_askpass(&endpoint, &[PROMPT]);
    assert_eq!((out.as_str(), code), ("", Some(1)));
    // Nothing connected.
    assert!(server.listener.accept().is_err(), "the program connected to a socket in an open folder");
}

#[test]
fn with_the_token_set_a_helper_command_is_still_that_command() {
    let (out, err, code) = run_askpass(if cfg!(windows) { r"\\.\pipe\aicc-askpass-00000000000000000000000000000000" } else { "/tmp/x/askpass.sock" }, &["version"]);
    assert_eq!(code, Some(0), "{err}");
    assert!(out.starts_with("aicc-helper "), "{out}");
}
