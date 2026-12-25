//! The usage read (capability `usage`, helper 0.4.0, plan 2.1.3-beta.36 lane
//! SVB; protocol section 15, "The usage read"): a holder started with `hold
//! --detach`, and test connections standing in for the app, which ask
//! `usage.read` and read `usage.report`. On every OS the Helper jobs run. The
//! recorded cases (the bounds, the pinned bytes, the walk's cap, /proc's
//! lines) are the unit tests in `src/usage.rs`.
//!
//! The first test prints what it read to the job's log, past the test
//! harness's capture: one line per runner (`SVB usage report`), with the
//! session's figures before and after the program started a grandchild.

use aicc_helper::client::Client;
use aicc_helper::frame::{self, Body, Direction, Frame};
use aicc_helper::hello;
use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use aicc_helper::serve::{HEALTH_CAP, HOLDER_CAPS, USAGE_CAP};
use aicc_helper::store::Record;
use aicc_helper::usage::{self, MAX_NUMBER, MAX_PROCS, MAX_REPORT_BYTES, OWN_FIELDS, REPORT_FIELDS, SESSION_FIELDS};
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
/// What the app acks for a tab whose machine's usage may be read.
const APP_CAPS: [&str; 4] = ["core", "local", HEALTH_CAP, USAGE_CAP];

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time: on Windows a child
/// inherits every inheritable handle of its parent, so a spawn on one test
/// thread could carry another thread's pipe ends (as in health.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A line the job's log keeps: written past the test harness's capture.
fn reading(text: &str) {
    let _ = writeln!(std::io::stderr(), "{text}");
}

/// The runner's image, as GitHub names it.
fn runner() -> String {
    std::env::var("ImageOS").unwrap_or_else(|_| "not a hosted runner".to_string())
}

/// A new, empty folder of this test, 0700 whatever the umask on macOS and
/// Linux, removed when dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-usage-test-{name}-{}", std::process::id()));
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

fn num(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64)
}

/// `part.key` of a report: a number, or None for `null`.
fn fig(r: &Value, part: &str, key: &str) -> Option<u64> {
    r.get(part).and_then(|p| p.get(key)).and_then(Value::as_u64)
}

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

/// Start a detached holder; the record it printed. Its output goes to
/// files: a holder it starts outlives it, and would hold a pipe open.
fn hold(store_dir: &Folder, sid: &str) -> Record {
    let base = std::env::temp_dir().join(format!("aicc-usage-detach-{sid}-{}", std::process::id()));
    let (out_path, err_path) = (base.with_extension("out"), base.with_extension("err"));
    let status = Command::new(HELPER)
        .args(["hold", "--detach", "--store", &store_dir.arg(), "--session", sid, "--away", "60"])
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

/// A holder this test started, ended when dropped (from a fresh
/// connection; quiet, as a test's clean-up may run while it is failing).
/// Declared after its folders, so it is dropped before them.
struct Held(Record);

impl Drop for Held {
    fn drop(&mut self) {
        if !pids::alive(self.0.pid) {
            return;
        }
        if let Ok(mut client) = Client::to_record(&self.0, WAIT) {
            if client.ack().is_ok() && client.send(msg("term.end", 2, vec![])).is_ok() {
                let deadline = Instant::now() + WAIT;
                while pids::alive(self.0.pid) && Instant::now() < deadline {
                    std::thread::sleep(Duration::from_millis(50));
                }
            }
        }
    }
}

/// A connection standing in for the app: what the terminal sent, and the
/// JSON messages not yet looked at.
struct App {
    client: Client,
    screen: Vec<u8>,
    messages: Vec<Value>,
    next_id: u64,
}

impl App {
    /// Connect, read the hello and ack it with `caps`.
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, screen: Vec::new(), messages: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// Read one frame until `until`; false at the end of the stream, on an
    /// error, or once `until` has passed.
    fn pump(&mut self, until: Instant) -> bool {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return false;
        }
        match self.client.recv(left) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => {
                self.messages.push(v);
                true
            }
            Ok(Some(Frame { body: Body::Raw(bytes), .. })) => {
                self.screen.extend_from_slice(&bytes);
                true
            }
            Ok(Some(_)) => true,
            Ok(None) | Err(_) => false,
        }
    }

    /// Wait for a message `pick` chooses, from those that came or come.
    fn wait_message(&mut self, what: &str, pick: impl Fn(&Value) -> bool) -> Value {
        let until = Instant::now() + WAIT;
        loop {
            if let Some(at) = self.messages.iter().position(&pick) {
                return self.messages.remove(at);
            }
            if !self.pump(until) {
                panic!("no {what}; messages {:?}", self.messages.iter().map(Value::to_json).collect::<Vec<String>>());
            }
        }
    }

    /// Send `v` and wait for the message that answers it (its `re`).
    fn call(&mut self, v: Value) -> Value {
        let id = v.get("id").and_then(Value::as_u64).expect("a request id");
        self.client.send(v).expect("send a request");
        self.wait_message(&format!("answer to {id}"), |m| num(m, "re") == Some(id))
    }

    /// Ask for the usage report.
    fn report(&mut self) -> Value {
        let id = self.id();
        let r = self.call(msg(usage::READ, id, vec![]));
        assert_eq!(t_of(&r), usage::REPORT, "{}", r.to_json());
        r
    }

    fn wait_text(&mut self, needle: &str) {
        let until = Instant::now() + WAIT;
        while !String::from_utf8_lossy(&self.screen).contains(needle) {
            if !self.pump(until) {
                panic!("{needle:?} never appeared on the terminal: {:?}", String::from_utf8_lossy(&self.screen));
            }
        }
    }

    fn type_line(&mut self, line: &str) {
        self.client.send_raw(1, format!("{line}\r").as_bytes()).expect("type into the terminal");
    }

    /// True when the holder closed the connection within `wait`.
    fn closed(&mut self, wait: Duration) -> bool {
        let until = Instant::now() + wait;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            match self.client.recv(left) {
                Ok(None) => return true,
                Ok(Some(_)) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => return false,
                Err(_) => return true,
            }
        }
    }
}

/// What a launch hands the fake CLI: this test's environment, as much of it
/// as a launch allows (as in health.rs).
fn launch_env() -> Value {
    let mut seen: Vec<String> = Vec::new();
    let mut env: Vec<(String, Value)> = Vec::new();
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

/// Every rule a report meets: its fields in order, each within its bound, its
/// whole size within `MAX_REPORT_BYTES`, the holder's own figures read on
/// this system (never `null` here).
fn check(r: &Value) {
    let text = r.to_json();
    assert_eq!(r.keys().expect("an object"), REPORT_FIELDS.to_vec(), "{text}");
    assert_eq!(r.get("own").and_then(Value::keys).expect("own"), OWN_FIELDS.to_vec(), "{text}");
    assert_eq!(r.get("session").and_then(Value::keys).expect("session"), SESSION_FIELDS.to_vec(), "{text}");
    assert!(text.len() <= MAX_REPORT_BYTES, "{} bytes: {text}", text.len());
    assert!(frame::encode(&Frame::json(0, r.clone()), Direction::HelperToApp).is_ok());
    assert!(num(r, "at").is_some_and(|a| a <= MAX_NUMBER), "{text}");
    assert!(fig(r, "own", "cpu_us").is_some(), "the holder's CPU time is read on this system: {text}");
    assert!(fig(r, "own", "rss").is_some_and(|m| m > 0 && m < (1u64 << 40)), "the holder's memory is read on this system: {text}");
    if let Some(p) = fig(r, "session", "procs") {
        assert!(p <= MAX_PROCS, "{text}");
    }
}

#[test]
fn a_holder_reads_its_own_and_its_sessions_usage_only_when_asked() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-reads");
    let work = Folder::new("work-reads");
    let sid = "usage-reads-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &APP_CAPS);
    assert_eq!(app.client.hello.caps, HOLDER_CAPS.iter().map(|c| c.to_string()).collect::<Vec<String>>());
    assert_eq!(app.client.hello.caps.iter().rev().nth(5).map(String::as_str), Some("usage"), "`limits`, `hook-http`, `reading`, `conversation` and `usual-end` come after it");

    // Before a launch: the holder's own figures, and no session.
    let first = app.report();
    check(&first);
    assert_eq!(first.get("session").map(Value::to_json).as_deref(), Some(r#"{"cpu_us":null,"rss":null,"procs":null}"#), "{}", first.to_json());

    // A launched session: its program is in the figure.
    let id = app.id();
    let launched = app.call(msg(
        "term.launch",
        id,
        vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(work.arg())), ("env", launch_env()), ("cols", Value::uint(120)), ("rows", Value::uint(30))],
    ));
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    app.wait_text("FAKE-CLI READY");
    let one = app.report();
    check(&one);
    let procs1 = fig(&one, "session", "procs").unwrap_or_else(|| panic!("the session's processes are read: {}", one.to_json()));
    let rss1 = fig(&one, "session", "rss").unwrap_or_else(|| panic!("the session's memory is read: {}", one.to_json()));
    let cpu1 = fig(&one, "session", "cpu_us").unwrap_or_else(|| panic!("the session's CPU time is read: {}", one.to_json()));
    // The program alone: the holder is not in the session's figure.
    assert_eq!(procs1, 1, "the session is the program alone: {}", one.to_json());
    assert!(rss1 > 0, "{}", one.to_json());
    // The steady clock moves on.
    assert!(num(&one, "at") >= num(&first, "at"), "{} then {}", first.to_json(), one.to_json());

    // The program starts a grandchild, and works: the grandchild is in the
    // figure (one more process, more memory), the holder is not, and the
    // CPU time does not fall.
    app.type_line("spawn-grandchild");
    app.wait_text("grandchild: ");
    app.type_line("flood 2000");
    app.wait_text("flood done");
    let deadline = Instant::now() + WAIT;
    let mut two = app.report();
    while fig(&two, "session", "procs").map_or(true, |p| p <= procs1) && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(200));
        two = app.report();
    }
    check(&two);
    let procs2 = fig(&two, "session", "procs").unwrap_or_else(|| panic!("{}", two.to_json()));
    let rss2 = fig(&two, "session", "rss").unwrap_or_else(|| panic!("{}", two.to_json()));
    let cpu2 = fig(&two, "session", "cpu_us").unwrap_or_else(|| panic!("{}", two.to_json()));
    assert_eq!(procs2, procs1 + 1, "the grandchild is one more process: {} then {}", one.to_json(), two.to_json());
    assert!(rss2 > rss1, "the grandchild's memory is in the figure: {} then {}", one.to_json(), two.to_json());
    assert!(cpu2 >= cpu1, "the session's CPU time fell: {cpu1} then {cpu2}");

    // One read, one report: a link left quiet for 5 s carries no usage
    // frame, as the holder measures only to answer.
    let quiet_until = Instant::now() + Duration::from_secs(5);
    while app.pump(quiet_until) {}
    let unasked: Vec<String> = app.messages.iter().filter(|m| t_of(m) == usage::REPORT).map(Value::to_json).collect();
    assert!(unasked.is_empty(), "a report came with no read: {unasked:?}");

    reading(&format!(
        "SVB usage report on {} {} ({}): before the grandchild {}; after {}",
        std::env::consts::OS,
        std::env::consts::ARCH,
        runner(),
        one.to_json(),
        two.to_json()
    ));
}

#[test]
fn only_a_connection_that_acked_usage_may_ask_and_a_bad_read_is_refused() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-acks");
    let sid = "usage-acks-01";
    let held = Held(hold(&store_dir, sid));

    // No `usage` in the ack (an app from before 0.4.0, or one that read the
    // holder's report only): a type the connection does not allow, and a
    // close, exactly as before.
    let mut plain = App::connect(&held.0, &["core", "local", HEALTH_CAP]);
    plain.client.send(msg(usage::READ, 2, vec![])).expect("send");
    let refused = plain.wait_message("an answer", |m| t_of(m) == "error");
    assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str)), ("error", Some("unknown-type")), "{}", refused.to_json());
    assert!(plain.closed(WAIT), "the connection stayed open");

    // `usage` alone, without `local`: the report.
    let mut only = App::connect(&held.0, &["core", USAGE_CAP]);
    check(&only.report());

    // A read with a field it does not have, and one with an odd id:
    // `bad-field`, the first with its `re`; the connection goes on.
    let bad = only.call(msg(usage::READ, 4, vec![("x", Value::uint(1))]));
    assert_eq!((t_of(&bad), bad.get("code").and_then(Value::as_str), num(&bad, "re")), ("error", Some("bad-field"), Some(4)), "{}", bad.to_json());
    only.client.send(Value::obj(vec![("t", Value::str(usage::READ)), ("id", Value::uint(5))])).expect("send");
    let odd = only.wait_message("an answer", |m| t_of(m) == "error");
    assert_eq!((t_of(&odd), odd.get("code").and_then(Value::as_str), num(&odd, "re")), ("error", Some("bad-field"), None), "{}", odd.to_json());
    only.next_id = 6;
    check(&only.report());
}
