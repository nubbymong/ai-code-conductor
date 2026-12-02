//! The session's sudo asks through a holder (2.1.3-beta.26, planning #488;
//! protocol section 15, capability `sudo`, `sudo.rs`): the asker mode run
//! as sudo runs an askpass (`sudo -A`: its prompt as the argument, the
//! launch's `AICC_SUDO_TOKEN`, `AICC_SUDO_STORE` and `AICC_SUDO_SESSION`
//! set), a holder started with `hold --detach`, and a test connection
//! standing in for the app, which acks `sudo` beside `local` and answers.
//!
//! planning #488's review: an ask the app gives no password for is asked in
//! the terminal (`sudo.rs` `tty::ask`). An asker this file starts itself is
//! in a process group of its own, so it never asks in the terminal `cargo
//! test` runs in; the one that asks in a terminal runs in a launch's.

use aicc_helper::client::Client;
use aicc_helper::frame::{Body, Frame};
use aicc_helper::hello;
use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use aicc_helper::serve::SUDO_CAP;
use aicc_helper::store::Record;
use aicc_helper::sudo::{SESSION_ENV, STORE_ENV, TOKEN_ENV};
use std::fs;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const PROMPT: &str = "[sudo] password for dev: ";

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time (as in hooks.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A new, empty folder of this test, 0700 on macOS and Linux, removed when dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-sudo-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("a folder");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).expect("the folder's mode");
        }
        Folder(dir)
    }

    fn arg(&self) -> String {
        self.0.to_string_lossy().into_owned()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn t_of(v: &Value) -> &str {
    v.get("t").and_then(Value::as_str).unwrap_or("")
}

fn text_of<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

/// Start a detached holder, its output going to files (it outlives the
/// command, and would hold a pipe open); the record it printed.
fn hold(store_dir: &Folder, sid: &str) -> Record {
    let base = std::env::temp_dir().join(format!("aicc-sudo-detach-{sid}-{}", std::process::id()));
    let out_path = base.with_extension("out");
    let err_path = base.with_extension("err");
    let store_arg = store_dir.arg();
    let args: [&str; 8] = ["hold", "--detach", "--store", store_arg.as_str(), "--session", sid, "--away", "60"];
    let status = Command::new(HELPER)
        .args(args)
        .stdin(Stdio::null())
        .stdout(fs::File::create(&out_path).expect("a file for stdout"))
        .stderr(fs::File::create(&err_path).expect("a file for stderr"))
        .status()
        .expect("run the helper");
    let stdout = fs::read_to_string(&out_path).unwrap_or_default();
    let stderr = fs::read_to_string(&err_path).unwrap_or_default();
    let _ = fs::remove_file(&out_path);
    let _ = fs::remove_file(&err_path);
    assert!(status.success(), "hold --detach failed: {stdout} / {stderr}");
    let v = json::parse(stdout.trim().as_bytes()).unwrap_or_else(|e| panic!("hold printed {stdout:?} ({e:?})"));
    Record::from_value(&v).unwrap_or_else(|e| panic!("hold printed a record that does not read ({e}): {stdout}"))
}

/// A holder this test started, ended when dropped (from a fresh connection,
/// quietly, as a clean-up may run while a test fails). Declared after its
/// folders, so it is dropped before them.
struct Held(Record);

impl Drop for Held {
    fn drop(&mut self) {
        let rec = &self.0;
        if !pids::alive(rec.pid) {
            return;
        }
        if let Ok(mut client) = Client::to_record(rec, WAIT) {
            if client.ack().is_ok() && client.send(msg("term.end", 2, vec![])).is_ok() {
                let deadline = Instant::now() + WAIT;
                while pids::alive(rec.pid) && Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(50));
                }
            }
        }
    }
}

/// A connection standing in for the app (or an asker): the JSON messages it
/// read and has not yet looked at.
struct App {
    client: Client,
    got: Vec<Value>,
    next_id: u64,
}

impl App {
    /// Connect, read the hello and ack it with `caps`.
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, got: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// The next JSON message from the stream before `until` (terminal
    /// bytes are skipped); None at the end of the stream or when none came.
    fn read(&mut self, until: Instant) -> Option<Value> {
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return None;
            }
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => return Some(v),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => return None,
            }
        }
    }

    /// The next JSON message, one already read first, within `wait`.
    fn next(&mut self, wait: Duration) -> Option<Value> {
        if !self.got.is_empty() {
            return Some(self.got.remove(0));
        }
        self.read(Instant::now() + wait)
    }

    /// Send `v` and wait for its answer; what came before it is kept.
    fn call(&mut self, v: Value) -> Value {
        let id = v.get("id").and_then(Value::as_u64).expect("a request id");
        self.client.send(v).expect("send a request");
        let until = Instant::now() + WAIT;
        loop {
            let m = self.read(until).unwrap_or_else(|| panic!("no answer to request {id}"));
            if m.get("re").and_then(Value::as_u64) == Some(id) {
                return m;
            }
            self.got.push(m);
        }
    }
}

/// What a launch hands the fake CLI: this test's environment, as much of it
/// as a launch allows (as in hooks.rs).
fn launch_env() -> Value {
    launch_env_with(&[])
}

/// `launch_env`, with `extra` first (planning #488's review).
fn launch_env_with(extra: &[(&str, &str)]) -> Value {
    let mut seen: Vec<String> = extra.iter().map(|(k, _)| k.to_uppercase()).collect();
    let mut env: Vec<(String, Value)> = extra.iter().map(|(k, v)| ((*k).to_string(), Value::str(v))).collect();
    for (k, v) in std::env::vars() {
        let folded = k.to_uppercase();
        if k.is_empty() || k.contains('=') || k.chars().count() > 255 || v.chars().count() > 32767 || seen.contains(&folded) {
            continue;
        }
        seen.push(folded);
        env.push((k, Value::Str(v)));
    }
    env.truncate(1000);
    Value::Obj(env)
}

/// Launch the fake CLI from `app`'s connection.
fn launch(app: &mut App, cwd: &Folder) {
    let id = app.id();
    let fields = vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.arg())), ("env", launch_env()), ("cols", Value::uint(120)), ("rows", Value::uint(30))];
    let launched = app.call(msg("term.launch", id, fields));
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
}

/// Attach `app` from offset 0. Nothing may come before the reply: an ask
/// waits for it.
fn attach(app: &mut App) {
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    assert!(app.got.is_empty(), "before term.attached came {:?}", app.got.iter().map(Value::to_json).collect::<Vec<_>>());
}

/// Start the asker mode as sudo starts an askpass. In a process group of its
/// own (planning #488's review): never in the foreground of the terminal
/// `cargo test` runs in, so an ask the app gives no password for is never
/// asked there.
fn asker(store_dir: &Folder, sid: &str) -> Child {
    let mut cmd = Command::new(HELPER);
    cmd.arg(PROMPT)
        .env(TOKEN_ENV, TOKEN)
        .env(STORE_ENV, store_dir.arg())
        .env(SESSION_ENV, sid)
        .env_remove("AICC_ASKPASS_TOKEN")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    cmd.spawn().expect("start the asker mode")
}

/// The next message on `app`, which must be a `sudo.ask` carrying the
/// asker's token and prompt: the holder's number for it.
fn the_ask(app: &mut App) -> u64 {
    let m = app.next(WAIT).expect("the sudo ask never came");
    assert_eq!(t_of(&m), "sudo.ask", "{}", m.to_json());
    assert_eq!(text_of(&m, "token"), Some(TOKEN));
    assert_eq!(text_of(&m, "prompt"), Some(PROMPT));
    m.get("ask").and_then(Value::as_u64).expect("its number")
}

#[test]
fn an_ask_before_the_app_attaches_is_asked_again_and_answered_once() {
    let _one = one_at_a_time();
    let store_dir = Folder::new("answered-store");
    let cwd = Folder::new("answered-cwd");
    let sid = "sudo-answered-1";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &["core", "local", SUDO_CAP]);
    assert!(app.client.hello.caps.iter().any(|c| c == SUDO_CAP), "the holder does not offer sudo: {:?}", app.client.hello.caps);
    launch(&mut app, &cwd);
    // sudo asks before the app has attached: `not-connected`, and the asker asks again.
    let child = asker(&store_dir, sid);
    std::thread::sleep(Duration::from_millis(700));
    attach(&mut app);
    let num = the_ask(&mut app);
    let id = app.id();
    let passed = app.call(msg("sudo.answer", id, vec![("ask", Value::uint(num)), ("secret", Value::str("s3cret pass"))]));
    assert_eq!(t_of(&passed), "sudo.passed", "{}", passed.to_json());
    let out = child.wait_with_output().expect("the asker's end");
    assert_eq!(out.status.code(), Some(0), "stderr {:?}", String::from_utf8_lossy(&out.stderr));
    assert_eq!(out.stdout, b"s3cret pass\n".to_vec());
    assert!(out.stderr.is_empty());
    // Answered: the ask is gone, and a second answer to it finds nothing.
    let id = app.id();
    let again = app.call(msg("sudo.answer", id, vec![("ask", Value::uint(num)), ("secret", Value::str("s3cret pass"))]));
    assert_eq!(t_of(&again), "error");
    assert_eq!(text_of(&again, "code"), Some("not-found"));
}

/// With no terminal to ask in (none, or not in its foreground: `asker`), a
/// declined ask prints nothing and exits 1, and sudo counts a failed try.
#[test]
fn a_declined_ask_with_no_terminal_to_ask_in_prints_nothing_and_exits_1() {
    let _one = one_at_a_time();
    let store_dir = Folder::new("declined-store");
    let cwd = Folder::new("declined-cwd");
    let sid = "sudo-declined-1";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &["core", "local", SUDO_CAP]);
    launch(&mut app, &cwd);
    attach(&mut app);
    let child = asker(&store_dir, sid);
    let num = the_ask(&mut app);
    let id = app.id();
    let passed = app.call(msg("sudo.answer", id, vec![("ask", Value::uint(num))]));
    assert_eq!(t_of(&passed), "sudo.passed", "{}", passed.to_json());
    let out = child.wait_with_output().expect("the asker's end");
    assert_eq!(out.status.code(), Some(1));
    assert!(out.stdout.is_empty(), "printed {:?}", String::from_utf8_lossy(&out.stdout));
    assert!(out.stderr.is_empty());
}

/// Read `app`'s stream until `shown` (the terminal's bytes) holds `want` or
/// `until` passes: its JSON messages kept for `app.next`. Whether it came.
#[cfg(unix)]
fn screen_until(app: &mut App, shown: &mut Vec<u8>, want: &[u8], until: Instant) -> bool {
    loop {
        if shown.windows(want.len()).any(|w| w == want) {
            return true;
        }
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return false;
        }
        match app.client.recv(left) {
            Ok(Some(Frame { channel: 1, body: Body::Raw(b) })) => shown.extend_from_slice(&b),
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => app.got.push(v),
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => return shown.windows(want.len()).any(|w| w == want),
        }
    }
}

/// planning #488's review (MINOR): the app gives no password (it declines,
/// as it does every ask after its one answer), so the asker asks in the
/// terminal, as an askpass on a terminal does: sudo's prompt shown there,
/// the line typed read with echo off and printed for sudo, so a wrong saved
/// password or a second sudo is typed in the tab, as on the usual SSH path.
/// The asker runs as sudo runs it from a tab's command: in a launch's
/// terminal, in its foreground, its output to sudo (here a file).
#[cfg(unix)]
#[test]
fn a_declined_ask_in_a_terminal_asks_there_with_echo_off_and_prints_the_line_typed() {
    let _one = one_at_a_time();
    let store_dir = Folder::new("tty-store");
    let cwd = Folder::new("tty-cwd");
    let sid = "sudo-tty-1";
    let printed = cwd.0.join("printed");
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &["core", "local", SUDO_CAP]);
    let store_arg = store_dir.arg();
    let printed_arg = printed.to_string_lossy().into_owned();
    let env = launch_env_with(&[
        (TOKEN_ENV, TOKEN),
        (STORE_ENV, store_arg.as_str()),
        (SESSION_ENV, sid),
        ("AICC_SUDO_TEST_HELPER", HELPER),
        ("AICC_SUDO_TEST_PROMPT", PROMPT),
        ("AICC_SUDO_TEST_PRINTED", printed_arg.as_str()),
    ]);
    let script = "unset AICC_ASKPASS_TOKEN; \"$AICC_SUDO_TEST_HELPER\" \"$AICC_SUDO_TEST_PROMPT\" > \"$AICC_SUDO_TEST_PRINTED\"; echo \"ASKER-EXIT-$?\"; sleep 30";
    let id = app.id();
    let fields = vec![("argv", Value::strs(&["/bin/sh", "-c", script])), ("cwd", Value::Str(cwd.arg())), ("env", env), ("cols", Value::uint(120)), ("rows", Value::uint(30))];
    let launched = app.call(msg("term.launch", id, fields));
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    attach(&mut app);
    let num = the_ask(&mut app);
    // Declined: no secret. Sent as it is, so the terminal's bytes after it are kept.
    let id = app.id();
    app.client.send(msg("sudo.answer", id, vec![("ask", Value::uint(num))])).expect("decline the ask");
    let mut shown: Vec<u8> = Vec::new();
    assert!(screen_until(&mut app, &mut shown, PROMPT.as_bytes(), Instant::now() + WAIT), "sudo's prompt never showed in the terminal: {:?}", String::from_utf8_lossy(&shown));
    assert!(app.got.iter().any(|m| t_of(m) == "sudo.passed" && m.get("re").and_then(Value::as_u64) == Some(id)), "the decline was not passed on: {:?}", app.got.iter().map(Value::to_json).collect::<Vec<_>>());
    app.client.send_raw(1, b"typed pass\r").expect("type into the terminal");
    assert!(screen_until(&mut app, &mut shown, b"ASKER-EXIT-0", Instant::now() + WAIT), "the asker did not exit 0: {:?}", String::from_utf8_lossy(&shown));
    assert_eq!(fs::read(&printed).expect("what it printed for sudo"), b"typed pass\n".to_vec());
    let text = String::from_utf8_lossy(&shown);
    assert!(!text.contains("typed pass"), "the line typed was echoed: {text:?}");
    // The asker sent nothing else: no second ask, nothing of the line typed.
    assert!(app.got.iter().all(|m| t_of(m) != "sudo.ask"), "{:?}", app.got.iter().map(Value::to_json).collect::<Vec<_>>());
    assert!(app.got.iter().all(|m| !m.to_json().contains("typed pass")));
}

#[test]
fn only_an_asker_asks_only_the_app_answers_and_an_app_without_sudo_is_never_asked() {
    let _one = one_at_a_time();
    let store_dir = Folder::new("roles-store");
    let cwd = Folder::new("roles-cwd");
    let sid = "sudo-roles-1";
    let held = Held(hold(&store_dir, sid));
    // The app attached without `sudo`: an ask is answered `not-connected`, and nothing reaches the app.
    let mut app = App::connect(&held.0, &["core", "local"]);
    launch(&mut app, &cwd);
    attach(&mut app);
    let mut by_hand = App::connect(&held.0, &["core", SUDO_CAP]);
    let asked = by_hand.call(msg("sudo.ask", 2, vec![("token", Value::str(TOKEN)), ("prompt", Value::str(PROMPT))]));
    assert_eq!(t_of(&asked), "error", "{}", asked.to_json());
    assert_eq!(text_of(&asked, "code"), Some("not-connected"));
    assert!(app.next(Duration::from_millis(500)).is_none(), "the app was sent {:?}", app.got.iter().map(Value::to_json).collect::<Vec<_>>());
    // An asker's connection does not answer: `sudo.answer` is a type it does not allow.
    let mut answers = App::connect(&held.0, &["core", SUDO_CAP]);
    answers.client.send(msg("sudo.answer", 2, vec![("ask", Value::uint(1)), ("secret", Value::str("x"))])).expect("send");
    let refused = answers.next(WAIT).expect("an answer");
    assert_eq!(text_of(&refused, "code"), Some("unknown-type"), "{}", refused.to_json());
    // An app's connection does not ask: `sudo.ask` is a type it does not allow.
    let mut asks = App::connect(&held.0, &["core", "local", SUDO_CAP]);
    asks.client.send(msg("sudo.ask", 2, vec![("token", Value::str(TOKEN)), ("prompt", Value::str(PROMPT))])).expect("send");
    let refused = asks.next(WAIT).expect("an answer");
    assert_eq!(text_of(&refused, "code"), Some("unknown-type"), "{}", refused.to_json());
}
