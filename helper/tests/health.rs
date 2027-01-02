//! The holder's own report (capability `health`, helper 0.3.0, plan
//! 2.1.3-beta.32 lane L17 step L17.1; protocol section 15,
//! "The holder's report"): a holder started with `hold --detach`, and test
//! connections standing in for the app, which ask `health.read` and read
//! `health.report`. On every OS the Helper jobs run. The recorded cases (the
//! share, the samples, the bounds, the pinned bytes) are the unit tests in
//! `src/health.rs`.
//!
//! The first test prints the report it read to the job's log, past the test
//! harness's capture: one report per runner (`L17 health report`), and how
//! its uptime and history grew between two asks (`L17 health grew`). In the
//! test build the holder samples every second (`health::SAMPLE_EVERY_TEST`),
//! so a few seconds show samples come.

use aicc_helper::client::Client;
use aicc_helper::frame::{self, Body, Direction, Frame};
use aicc_helper::health::{self, HISTORY, HISTORY_FIELDS, MAX_CPU, MAX_NUMBER, MAX_REPORT_BYTES, REPORT_FIELDS};
use aicc_helper::hello;
use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use aicc_helper::serve::{HEALTH_CAP, HOLDER_CAPS};
use aicc_helper::store::Record;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
/// What the app acks for a tab that also reads the holder's report.
const APP_CAPS: [&str; 3] = ["core", "local", HEALTH_CAP];

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time: on Windows a child
/// inherits every inheritable handle of its parent, so a spawn on one test
/// thread could carry another thread's pipe ends (as in status.rs).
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
        let dir = std::env::temp_dir().join(format!("aicc-health-test-{name}-{}", std::process::id()));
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

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

/// Start a detached holder; the record it printed. Its output goes to
/// files: a holder it starts outlives it, and would hold a pipe open.
fn hold(store_dir: &Folder, sid: &str) -> Record {
    let base = std::env::temp_dir().join(format!("aicc-health-detach-{sid}-{}", std::process::id()));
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

/// A connection standing in for the app.
struct App {
    client: Client,
    next_id: u64,
}

impl App {
    /// Connect, read the hello and ack it with `caps`.
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// The next JSON message within `wait`, terminal output passed over;
    /// None at the end of the stream or when none came.
    fn next(&mut self, wait: Duration) -> Option<Value> {
        let until = Instant::now() + wait;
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

    /// True when the holder closed the connection within `wait`, with
    /// nothing more said.
    fn closed(&mut self, wait: Duration) -> bool {
        let until = Instant::now() + wait;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            match self.client.recv(left) {
                Ok(None) => return true,
                Ok(Some(Frame { body: Body::Raw(_), .. })) => {}
                Ok(Some(f)) => panic!("expected the end of the stream, got {f:?}"),
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => return false,
                Err(_) => return true,
            }
        }
    }

    /// Send `v` and wait for the message that answers it (its `re`); others
    /// are passed over.
    fn call(&mut self, v: Value) -> Value {
        let id = v.get("id").and_then(Value::as_u64).expect("a request id");
        self.client.send(v).expect("send a request");
        let until = Instant::now() + WAIT;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let m = self.next(left).unwrap_or_else(|| panic!("no answer to request {id}"));
            if num(&m, "re") == Some(id) {
                return m;
            }
        }
    }

    /// Ask for the holder's report.
    fn report(&mut self) -> Value {
        let id = self.id();
        let r = self.call(msg(health::READ, id, vec![]));
        assert_eq!(t_of(&r), health::REPORT, "{}", r.to_json());
        r
    }
}

/// What a launch hands the fake CLI: this test's environment, as much of it
/// as a launch allows (as in status.rs).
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

/// The history's two arrays, each entry a number or `null`.
fn history(r: &Value) -> (Vec<Value>, Vec<Value>) {
    let h = r.get("history").expect("a history");
    assert_eq!(h.keys().expect("an object"), HISTORY_FIELDS.to_vec(), "{}", r.to_json());
    let arr = |k: &str| h.get(k).and_then(Value::as_array).cloned().unwrap_or_else(|| panic!("history.{k} is an array: {}", r.to_json()));
    (arr("cpu"), arr("mem"))
}

/// Every rule a report from this holder meets: its fields in order, each
/// within its bound, its whole size within `MAX_REPORT_BYTES`, its version
/// this build's, its start the record's; `held` as given; CPU and memory
/// read on this system (not `null`); a history of at most `HISTORY` samples.
fn check(r: &Value, rec: &Record, held: u64) {
    let text = r.to_json();
    assert_eq!(r.keys().expect("an object"), REPORT_FIELDS.to_vec(), "{text}");
    assert!(text.len() <= MAX_REPORT_BYTES, "{} bytes: {text}", text.len());
    assert!(frame::encode(&Frame::json(0, r.clone()), Direction::HelperToApp).is_ok());
    assert_eq!(r.get("version").and_then(Value::as_str), Some(aicc_helper::VERSION), "{text}");
    assert_eq!(num(r, "started"), Some(rec.started), "{text}");
    assert_eq!(num(r, "held"), Some(held), "{text}");
    let up = num(r, "up").expect("up");
    assert!(up < 600, "a holder started by this test has run {up} s: {text}");
    let cpu = num(r, "cpu").unwrap_or_else(|| panic!("cpu is read on this system: {text}"));
    assert!(cpu <= MAX_CPU, "{text}");
    let mem = num(r, "mem").unwrap_or_else(|| panic!("mem is read on this system: {text}"));
    assert!(mem > 0 && mem < (1u64 << 40), "{text}");
    assert!(num(r, "errors").expect("errors") <= MAX_NUMBER, "{text}");
    let (cpus, mems) = history(r);
    assert_eq!(cpus.len(), mems.len(), "{text}");
    assert!(cpus.len() <= HISTORY, "{text}");
    for c in &cpus {
        assert!(c.as_u64().is_some_and(|c| c <= MAX_CPU), "a sample's cpu: {text}");
    }
    for m in &mems {
        assert!(m.as_u64().is_some_and(|m| m > 0 && m < (1u64 << 40)), "a sample's mem: {text}");
    }
}

/// One refusal the holder counts: a resize to no columns.
fn refuse_one(app: &mut App) {
    let id = app.id();
    let refused = app.call(msg("term.resize", id, vec![("cols", Value::uint(0)), ("rows", Value::uint(30))]));
    assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str)), ("error", Some("bad-field")), "{}", refused.to_json());
}

#[test]
fn a_holder_reports_its_own_figures_within_their_bounds_and_its_uptime_grows() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-grows");
    let work = Folder::new("work-grows");
    let sid = "health-grows-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &APP_CAPS);
    assert_eq!(app.client.hello.caps, HOLDER_CAPS.iter().map(|c| c.to_string()).collect::<Vec<String>>());
    // Last until `usage` came after it (helper 0.4.0).
    let caps: Vec<&str> = app.client.hello.caps.iter().map(String::as_str).collect();
    assert_eq!(caps[caps.len().saturating_sub(7)..].to_vec(), vec!["health", "usage", "limits", "hook-http", "reading", "conversation", "usual-end"], "{caps:?}");

    // Before a launch: nothing held, no error sent yet.
    let first = app.report();
    check(&first, &held.0, 0);
    assert_eq!(num(&first, "errors"), Some(0), "{}", first.to_json());

    // A launched session is held.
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

    // Long enough for the uptime to move on and samples to come, then ask
    // again until the history holds two and more than the first report's,
    // within WAIT: the clock thread may run late on a busy runner (macOS
    // gave exactly two in 3.2 s), which is no defect.
    std::thread::sleep(health::SAMPLE_EVERY * 2 + Duration::from_millis(1200));
    let n1 = history(&first).0.len();
    let grown = |r: &Value| history(r).0.len() >= 2 && history(r).0.len() > n1;
    let mut second = app.report();
    let deadline = Instant::now() + WAIT;
    while !grown(&second) && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(500));
        second = app.report();
    }
    check(&second, &held.0, 1);
    assert_eq!(num(&second, "errors"), Some(0), "{}", second.to_json());
    let (up1, up2) = (num(&first, "up").unwrap(), num(&second, "up").unwrap());
    assert!(up2 > up1, "the uptime did not grow: {up1} then {up2}");
    let n2 = history(&second).0.len();
    assert!(n2 >= 2 && n2 > n1, "the history did not grow: {n1} then {n2} samples");

    // One refusal (a resize to no columns): in the next report, and a read
    // does not take it away, so the report after says the same.
    refuse_one(&mut app);
    let third = app.report();
    check(&third, &held.0, 1);
    assert_eq!(num(&third, "errors"), Some(1), "{}", third.to_json());
    let fourth = app.report();
    assert_eq!(num(&fourth, "errors"), Some(1), "a read changed the count: {}", fourth.to_json());
    // A second reader sees the same count, and its read took nothing from the
    // first's.
    let mut other = App::connect(&held.0, &["core", HEALTH_CAP]);
    let seen = other.report();
    check(&seen, &held.0, 1);
    assert_eq!(num(&seen, "errors"), Some(1), "{}", seen.to_json());
    let fifth = app.report();
    assert_eq!(num(&fifth, "errors"), Some(1), "the other reader's read took the count: {}", fifth.to_json());
    // Another refusal is one more, for both.
    refuse_one(&mut app);
    for reader in [&mut app, &mut other] {
        let r = reader.report();
        assert_eq!(num(&r, "errors"), Some(2), "{}", r.to_json());
    }

    reading(&format!("L17 health report on {} {} ({}): {}", std::env::consts::OS, std::env::consts::ARCH, runner(), second.to_json()));
    reading(&format!(
        "L17 health grew on {} {} ({}): up {up1} s then {up2} s, history {n1} then {n2} samples, errors 0 then 1 then 1 then 2",
        std::env::consts::OS,
        std::env::consts::ARCH,
        runner()
    ));
}

#[test]
fn only_a_connection_that_acked_health_may_ask_and_a_bad_read_is_refused_and_counted() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-acks");
    let sid = "health-acks-01";
    let held = Held(hold(&store_dir, sid));

    // No `health` in the ack: a type the connection does not allow, and a
    // close.
    let mut plain = App::connect(&held.0, &["core", "local"]);
    plain.client.send(msg(health::READ, 2, vec![])).expect("send");
    let refused = plain.next(WAIT).expect("an answer");
    assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str)), ("error", Some("unknown-type")), "{}", refused.to_json());
    assert!(plain.closed(WAIT), "the connection stayed open");

    // `health` alone, without `local`: the report, and the one error sent
    // above counted in it.
    let mut only = App::connect(&held.0, &["core", HEALTH_CAP]);
    let r = only.report();
    check(&r, &held.0, 0);
    assert_eq!(num(&r, "errors"), Some(1), "{}", r.to_json());

    // A read with a field it does not have, and one with an odd id:
    // `bad-field`, the first with its `re`; the connection goes on.
    let bad = only.call(msg(health::READ, 4, vec![("x", Value::uint(1))]));
    assert_eq!((t_of(&bad), bad.get("code").and_then(Value::as_str), num(&bad, "re")), ("error", Some("bad-field"), Some(4)), "{}", bad.to_json());
    only.client.send(Value::obj(vec![("t", Value::str(health::READ)), ("id", Value::uint(5))])).expect("send");
    let odd = only.next(WAIT).expect("an answer");
    assert_eq!((t_of(&odd), odd.get("code").and_then(Value::as_str), num(&odd, "re")), ("error", Some("bad-field"), None), "{}", odd.to_json());
    only.next_id = 6;
    let r = only.report();
    // Three since the holder started: the first read did not take the one it
    // reported.
    assert_eq!(num(&r, "errors"), Some(3), "{}", r.to_json());
    // A report changes nothing in the session: still nothing launched.
    assert_eq!(num(&r, "held"), Some(0));
    let mut app = App::connect(&held.0, &["core", "local"]);
    let id = app.id();
    let attach = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!((t_of(&attach), attach.get("code").and_then(Value::as_str)), ("error", Some("not-found")), "{}", attach.to_json());
}
