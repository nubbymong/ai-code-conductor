//! A clock holder and the app process that launched it (capability `app`,
//! launch field `appPid`, from 2.1.3-beta.24, aicc_planning#473), as a
//! program over its local transport:
//!
//! - While the app process that launched it runs, a clock holder nobody is
//!   attached to outlives its away time: an app whose main process stalls for
//!   minutes is still running, and attaches again once it recovers.
//! - Once that process is gone, the holder ends on its away time after that,
//!   not at once and not later: a crash, and an update's hand-over to the
//!   next version, are as before.
//! - A launch whose app process cannot be read (here an id no process can
//!   have) keeps nothing: the away clock runs as before. (Not an id whose
//!   process just ended: Windows may give such an id out again at once.)
//! - An attach after the app process is gone (the next version taking the
//!   terminal over, within the away time) keeps the holder while attached,
//!   and its away clock runs again once that connection lets go, when that
//!   attach names no process of its own.
//! - An attach that names its own app process (`appPid`, the next version
//!   after an update's hand-over) keeps the holder from then on as a launch
//!   does: past its away time while that process runs, and its away time
//!   after that process is gone.
//!
//! The "app process" here is the fake CLI, sleeping: a process the test
//! starts and ends. That an id given to another process since (another
//! start stamp) keeps nothing is `serve.rs`'s unit test: a test cannot make
//! the system give an id out again.

use aicc_helper::client::Client;
use aicc_helper::frame::{Body, Frame};
use aicc_helper::hello;
use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use aicc_helper::serve;
use std::fs;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
/// The away time of every holder here, in seconds.
const AWAY: u64 = 4;

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time (as probe_transport.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A new, empty folder of this test, its mode set outright on Unix, removed
/// when dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-app-process-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("a folder");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).expect("its mode");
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

/// A process standing in for the app's main process: the fake CLI, asleep,
/// ended and waited for when dropped (a test that fails leaves none behind).
struct FakeApp(Child);

impl FakeApp {
    fn start() -> FakeApp {
        let child = Command::new(FAKE).args(["--sleep", "300"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().expect("start the stand-in app process");
        FakeApp(child)
    }

    fn pid(&self) -> u32 {
        self.0.id()
    }

    /// End it and wait for it: from here no process runs with its id and
    /// stamp.
    fn end(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

impl Drop for FakeApp {
    fn drop(&mut self) {
        self.end();
    }
}

/// A holder's record as `hold --detach` prints it.
#[derive(Clone, Debug)]
struct Rec(Value);

impl Rec {
    fn text(&self, key: &str) -> String {
        self.0.get(key).and_then(Value::as_str).unwrap_or_else(|| panic!("no string {key} in {}", self.0.to_json())).to_string()
    }

    fn pid(&self) -> u32 {
        self.0.get("pid").and_then(Value::as_u64).expect("a pid") as u32
    }
}

fn t_of(v: &Value) -> &str {
    v.get("t").and_then(Value::as_str).unwrap_or("")
}

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

/// Start a detached clock holder of `AWAY` seconds; the record it printed.
/// Its output goes to files: the holder outlives the command, and would hold
/// a pipe open.
fn hold(store: &Folder, sid: &str) -> Rec {
    let base = std::env::temp_dir().join(format!("aicc-app-process-run-{sid}-{}", std::process::id()));
    let out_path = base.with_extension("out");
    let err_path = base.with_extension("err");
    let away = AWAY.to_string();
    let store_arg = store.arg();
    let status = Command::new(HELPER)
        .args(["hold", "--detach", "--store", store_arg.as_str(), "--session", sid, "--label", "Test terminal", "--away", away.as_str()])
        .stdin(Stdio::null())
        .stdout(fs::File::create(&out_path).expect("a file for stdout"))
        .stderr(fs::File::create(&err_path).expect("a file for stderr"))
        .status()
        .expect("run the helper");
    let stdout = fs::read_to_string(&out_path).unwrap_or_default();
    let stderr = fs::read_to_string(&err_path).unwrap_or_default();
    let _ = fs::remove_file(&out_path);
    let _ = fs::remove_file(&err_path);
    assert_eq!(status.code(), Some(0), "hold --detach failed: {stdout} / {stderr}");
    Rec(json::parse(stdout.trim().as_bytes()).unwrap_or_else(|e| panic!("hold printed {stdout:?} ({e:?})")))
}

/// True once the process is gone, within `within`.
fn gone(pid: u32, within: Duration) -> bool {
    let deadline = Instant::now() + within;
    while Instant::now() < deadline {
        if !pids::alive(pid) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    !pids::alive(pid)
}

/// What a launch hands the fake CLI: this test's environment, as much of it
/// as a launch allows.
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

/// One connection to a holder, as the app holds it.
struct App {
    client: Client,
    got: Vec<Value>,
    next_id: u64,
}

impl App {
    /// Connect, read the hello (it must carry the record's nonce and
    /// session) and ack it with the app's own caps.
    fn connect(rec: &Rec) -> App {
        let mut client = Client::connect(&rec.text("endpoint"), &rec.text("nonce"), &rec.text("session"), WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, &hello::LOCAL_CAPS)).expect("ack the hello");
        App { client, got: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// Send `v` and wait for the message that answers its id.
    fn call(&mut self, v: Value) -> Value {
        let id = v.get("id").and_then(Value::as_u64).expect("a request id");
        self.client.send(v).expect("send a request");
        let until = Instant::now() + WAIT;
        loop {
            if let Some(at) = self.got.iter().position(|m| m.get("re").and_then(Value::as_u64) == Some(id)) {
                return self.got.remove(at);
            }
            let left = until.saturating_duration_since(Instant::now());
            match self.client.recv(left) {
                Ok(Some(Frame { body: Body::Json(v), .. })) => self.got.push(v),
                Ok(Some(Frame { body: Body::Raw(_), .. })) => {}
                Ok(None) | Err(_) => panic!("no answer to request {id}; got {:?}", self.got.iter().map(Value::to_json).collect::<Vec<_>>()),
            }
        }
    }

    /// Launch the fake CLI in `cwd`, naming `app_pid` as the app's own
    /// process when given.
    fn launch(&mut self, cwd: &Folder, app_pid: Option<u32>) {
        let id = self.id();
        let mut fields = vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.arg())), ("env", launch_env()), ("cols", Value::uint(100)), ("rows", Value::uint(30))];
        if let Some(pid) = app_pid {
            fields.push(("appPid", Value::uint(u64::from(pid))));
        }
        let launched = self.call(msg("term.launch", id, fields));
        assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    }

    /// Attach from the first byte, naming `app_pid` as the app's own process
    /// when given.
    fn attach(&mut self, app_pid: Option<u32>) {
        let id = self.id();
        let mut fields = vec![("from", Value::uint(0))];
        if let Some(pid) = app_pid {
            fields.push(("appPid", Value::uint(u64::from(pid))));
        }
        let attached = self.call(msg("term.attach", id, fields));
        assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    }
}

/// A holder this test started, ended when dropped if it still runs (a test
/// that fails leaves none behind). Declared after its folders.
struct Held(Rec);

impl Drop for Held {
    fn drop(&mut self) {
        if !pids::alive(self.0.pid()) {
            return;
        }
        if let Ok(mut client) = Client::connect(&self.0.text("endpoint"), &self.0.text("nonce"), &self.0.text("session"), WAIT) {
            if client.send(hello::ack_message(1, &hello::LOCAL_CAPS)).is_ok() && client.send(msg("term.end", 2, vec![])).is_ok() {
                gone(self.0.pid(), WAIT);
            }
        }
    }
}

/// The ticket's case: the app process runs, but nothing reaches the holder
/// (a stalled main process: its connection gone, nobody attached) for well
/// past the away time. The holder is still there. Then the app process
/// ends, and the holder ends its away time later: not at once, not later.
#[test]
fn a_clock_holder_outlives_its_away_time_while_its_app_process_runs_and_ends_on_time_once_it_is_gone() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-runs");
    let work = Folder::new("work-runs");
    let mut app = FakeApp::start();
    let held = Held(hold(&store, "app-0001"));
    {
        let mut conn = App::connect(&held.0);
        assert!(conn.client.hello.caps.iter().any(|c| c == serve::APP_CAP), "the hello does not offer `app`: {:?}", conn.client.hello.caps);
        conn.launch(&work, Some(app.pid()));
        // The connection goes: nobody is attached from here.
    }
    std::thread::sleep(Duration::from_secs(AWAY * 2 + 2));
    assert!(pids::alive(held.0.pid()), "the holder ran out while the app process that launched it ran");
    app.end();
    let ended_app = Instant::now();
    // Seen running at most a second before it ended: the away time still
    // runs in full after that look.
    assert!(pids::alive(held.0.pid()), "the holder ended at once when its app process went");
    assert!(gone(held.0.pid(), WAIT), "the holder outlived its app process by more than {WAIT:?}");
    let took = ended_app.elapsed();
    assert!(took >= Duration::from_secs(AWAY - 2), "the holder ended {took:?} after its app process, before its away time");
    assert!(took <= Duration::from_secs(AWAY + 6), "the holder ended {took:?} after its app process, well past its away time");
}

/// A launch whose app process cannot be read (an id no process can have)
/// keeps nothing: the holder ends on its away time, as before.
#[test]
fn a_clock_holder_whose_app_process_cannot_be_read_ends_on_its_away_time() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-unread");
    let work = Folder::new("work-unread");
    // Nobody ever attaches: the away clock runs from the holder's start,
    // which is after this.
    let before = Instant::now();
    let held = Held(hold(&store, "app-0002"));
    {
        let mut conn = App::connect(&held.0);
        conn.launch(&work, Some(u32::MAX));
    }
    assert!(gone(held.0.pid(), WAIT), "the holder outlived its away time with no app process to keep it");
    let took = before.elapsed();
    assert!(took >= Duration::from_secs(AWAY), "the holder ended {took:?} after it started, before its away time");
}

/// An update's hand-over: the app process that launched the holder ends,
/// and within the away time the next version attaches. It keeps the
/// terminal while attached, past the away time; once it lets go, the away
/// clock runs out as before (nothing keeps the holder for the next
/// version's process, which names none of its own here).
#[test]
fn the_next_version_takes_the_terminal_over_within_the_away_time_and_its_away_clock_runs_once_it_lets_go() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-handover");
    let work = Folder::new("work-handover");
    let mut app = FakeApp::start();
    let held = Held(hold(&store, "app-0004"));
    {
        let mut conn = App::connect(&held.0);
        conn.launch(&work, Some(app.pid()));
        conn.attach(None);
    }
    app.end();
    // The next version, within the away time.
    std::thread::sleep(Duration::from_secs(1));
    assert!(pids::alive(held.0.pid()), "the holder ended before the next version could take it over");
    let let_go = {
        let mut next = App::connect(&held.0);
        next.attach(None);
        std::thread::sleep(Duration::from_secs(AWAY + 2));
        assert!(pids::alive(held.0.pid()), "the holder ran out while the next version was attached");
        Instant::now()
    };
    assert!(gone(held.0.pid(), WAIT), "the holder outlived its away time once the next version let go");
    let took = let_go.elapsed();
    assert!(took >= Duration::from_secs(AWAY - 1), "the holder ended {took:?} after the next version let go, before its away time");
}

/// The reviewer of aicc_planning#473: an update's hand-over where the next
/// version's attach names its own process. The app process that launched
/// the holder ends; within the away time the next version attaches naming
/// itself, and then its connection goes (it stalls, as the app that launched
/// the holder could). The holder outlives its away time while that next
/// process runs, and ends its away time after that one is gone.
#[test]
fn the_next_versions_attach_names_its_own_process_and_the_holder_outlives_its_away_time_while_that_one_runs() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-next");
    let work = Folder::new("work-next");
    let mut launcher = FakeApp::start();
    let held = Held(hold(&store, "app-0005"));
    {
        let mut conn = App::connect(&held.0);
        conn.launch(&work, Some(launcher.pid()));
        conn.attach(None);
    }
    launcher.end();
    // The next version, within the away time.
    std::thread::sleep(Duration::from_secs(1));
    assert!(pids::alive(held.0.pid()), "the holder ended before the next version could take it over");
    let mut next_app = FakeApp::start();
    {
        let mut next = App::connect(&held.0);
        next.attach(Some(next_app.pid()));
        // Its connection goes: nobody is attached from here.
    }
    std::thread::sleep(Duration::from_secs(AWAY * 2 + 2));
    assert!(pids::alive(held.0.pid()), "the holder ran out while the next version's process, named in its attach, ran");
    next_app.end();
    let ended_app = Instant::now();
    assert!(pids::alive(held.0.pid()), "the holder ended at once when the next version's process went");
    assert!(gone(held.0.pid(), WAIT), "the holder outlived the next version's process by more than {WAIT:?}");
    let took = ended_app.elapsed();
    assert!(took >= Duration::from_secs(AWAY - 2), "the holder ended {took:?} after the next version's process, before its away time");
    assert!(took <= Duration::from_secs(AWAY + 6), "the holder ended {took:?} after the next version's process, well past its away time");
}
