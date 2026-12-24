//! The limits reading (capability `reading`, from helper 0.6.0; PARI42 PR 9; protocol section 15, "The limits reading"): a holder
//! started with `hold --detach`, a test connection standing in for the app, and the stand-in CLI's `--record` mode as the line the
//! launch declares. The holder's state rules that need no program are unit tests in `src/reading.rs`.

use aicc_helper::client::Client;
use aicc_helper::frame::{Body, Frame};
use aicc_helper::hello;
use aicc_helper::json::Value;
use aicc_helper::json;
use aicc_helper::pids;
use aicc_helper::store::Record;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(30);
/// What the app acks for a tab whose machine renews its own limits.
const APP_CAPS: [&str; 3] = ["core", "local", "reading"];

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// One test at a time: each starts processes (as in usage.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A new, empty folder of this test, removed when dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-reading-test-{name}-{}", std::process::id()));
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

    fn file(&self, name: &str) -> String {
        self.0.join(name).to_string_lossy().into_owned()
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Start a detached holder; the record it printed. `gate`: the debug build's launch gate, where a test holds a launch.
fn hold(store_dir: &Folder, sid: &str, gate: Option<&str>) -> Record {
    let base = std::env::temp_dir().join(format!("aicc-reading-detach-{sid}-{}", std::process::id()));
    let (out_path, err_path) = (base.with_extension("out"), base.with_extension("err"));
    let mut cmd = Command::new(HELPER);
    cmd.args(["hold", "--detach", "--store", &store_dir.arg(), "--session", sid, "--away", "60"]);
    if let Some(gate) = gate {
        cmd.env("AICC_HELPER_LAUNCH_GATE", gate);
    }
    let status = cmd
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

/// A holder this test started, ended when dropped.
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

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

fn t_of(v: &Value) -> &str {
    v.get("t").and_then(Value::as_str).unwrap_or("")
}

fn code_of(v: &Value) -> &str {
    v.get("code").and_then(Value::as_str).unwrap_or("")
}

/// A connection standing in for the app: what it was sent, raw and JSON.
struct App {
    client: Client,
    screen: Vec<u8>,
    messages: Vec<Value>,
    seen: Vec<String>,
    next_id: u64,
}

impl App {
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, screen: Vec::new(), messages: Vec::new(), seen: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    fn pump(&mut self, until: Instant) -> bool {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return false;
        }
        match self.client.recv(left) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => {
                self.seen.push(v.to_json());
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

    fn wait_message(&mut self, what: &str, pick: impl Fn(&Value) -> bool) -> Value {
        let until = Instant::now() + WAIT;
        loop {
            if let Some(at) = self.messages.iter().position(&pick) {
                return self.messages.remove(at);
            }
            if !self.pump(until) {
                panic!("no {what}; messages {:?}", self.seen);
            }
        }
    }

    fn answer(&mut self, id: u64) -> Value {
        self.wait_message(&format!("answer to {id}"), |m| m.get("re").and_then(Value::as_u64) == Some(id))
    }

    fn call(&mut self, t: &str, more: Vec<(&str, Value)>) -> Value {
        let id = self.id();
        self.client.send(msg(t, id, more)).expect("send a request");
        self.answer(id)
    }

    /// `reading.run` sent, and its id: its answer is a `reading.done` or an error.
    fn run(&mut self) -> u64 {
        let id = self.id();
        self.client.send(msg("reading.run", id, vec![])).expect("send reading.run");
        id
    }

    fn done(&mut self, id: u64) -> Value {
        let r = self.answer(id);
        assert_eq!(t_of(&r), "reading.done", "{}", r.to_json());
        r
    }

    fn refused(&mut self, code: &str) {
        let id = self.run();
        let r = self.answer(id);
        assert_eq!((t_of(&r), code_of(&r)), ("error", code), "{}", r.to_json());
    }

    fn wait_text(&mut self, needle: &str) {
        let until = Instant::now() + WAIT;
        while !String::from_utf8_lossy(&self.screen).contains(needle) {
            if !self.pump(until) {
                panic!("{needle:?} never appeared on the terminal");
            }
        }
    }

    fn closed(&mut self) -> bool {
        let until = Instant::now() + WAIT;
        while Instant::now() < until {
            match self.client.recv(until.saturating_duration_since(Instant::now())) {
                Ok(None) => return true,
                Ok(Some(_)) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => return false,
                Err(_) => return true,
            }
        }
        false
    }
}

/// This test's environment as a launch allows it, with `extra` added.
fn env_with(extra: &[(&str, &str)]) -> Value {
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
    env.truncate(900);
    for (k, v) in extra {
        env.push((k.to_string(), Value::str(v)));
    }
    Value::Obj(env)
}

/// The line a launch declares: the stand-in CLI recording to `record`, with `more` after.
fn line(record: &str, more: &[&str]) -> Value {
    let mut argv = vec![FAKE, "--record", record];
    argv.extend_from_slice(more);
    Value::obj(vec![("argv", Value::strs(&argv)), ("env", env_with(&[("READING_ONLY", "yes")]))])
}

/// `term.launch` of the stand-in CLI in `work`, with `reading` when given.
fn launch_fields(work: &Folder, reading: Option<Value>) -> Vec<(&'static str, Value)> {
    let mut fields = vec![
        ("argv", Value::strs(&[FAKE])),
        ("cwd", Value::Str(work.arg())),
        ("env", env_with(&[("SESSION_ONLY", "1")])),
        ("cols", Value::uint(100)),
        ("rows", Value::uint(30)),
    ];
    if let Some(r) = reading {
        fields.push(("reading", r));
    }
    fields
}

fn launched(app: &mut App, work: &Folder, reading: Option<Value>) {
    let r = app.call("term.launch", launch_fields(work, reading));
    assert_eq!(t_of(&r), "term.launched", "{}", r.to_json());
}

/// The record the run wrote, once it is there; it is removed, so a later run's is new.
fn recorded(path: &str) -> String {
    let deadline = Instant::now() + WAIT;
    while !Path::new(path).exists() {
        assert!(Instant::now() < deadline, "the declared line never ran: no {path}");
        std::thread::sleep(Duration::from_millis(20));
    }
    let text = fs::read_to_string(path).expect("the record");
    fs::remove_file(path).expect("remove the record");
    text
}

/// The values after `key ` on the record's lines.
fn field<'a>(text: &'a str, key: &str) -> Vec<&'a str> {
    text.lines().filter_map(|l| l.strip_prefix(key).and_then(|r| r.strip_prefix(' '))).collect()
}

fn pid(text: &str, key: &str) -> u32 {
    field(text, key).first().and_then(|p| p.parse().ok()).unwrap_or_else(|| panic!("no {key} in {text}"))
}

fn gone(what: &str, pid: u32) {
    let deadline = Instant::now() + WAIT;
    while pids::alive(pid) {
        assert!(Instant::now() < deadline, "{what} (process {pid}) still runs");
        std::thread::sleep(Duration::from_millis(50));
    }
}

fn hex(text: &str) -> String {
    text.bytes().map(|b| format!("{b:02x}")).collect()
}

#[test]
fn only_the_declared_line_runs_when_asked_and_nothing_of_it_comes_back() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-line");
    let work = Folder::new("work-line");
    let held = Held(hold(&store, "reading-line-01", None));
    let mut app = App::connect(&held.0, &APP_CAPS);
    let caps = &app.client.hello.caps;
    assert_eq!(caps.get(caps.len().wrapping_sub(2)).map(String::as_str), Some("reading"), "offered, before the last");
    app.refused("not-found");

    let record = work.file("run.txt");
    launched(&mut app, &work, Some(line(&record, &["--exit", "3", "-p", "/usage", "--setting-sources", ""])));
    std::thread::sleep(Duration::from_millis(300));
    assert!(!Path::new(&record).exists(), "a launch starts nothing of the reading");

    let id = app.run();
    let done = app.done(id);
    assert_eq!(done.get("code").and_then(Value::as_i64), Some(3), "{}", done.to_json());
    let text = recorded(&record);
    let args: Vec<String> = ["--record", record.as_str(), "--exit", "3", "-p", "/usage", "--setting-sources", ""].iter().map(|a| hex(a)).collect();
    assert_eq!(field(&text, "argv"), vec![args.join(",").as_str()], "{text}");
    let cwd = fs::canonicalize(field(&text, "cwd")[0]).expect("its folder");
    assert_eq!(cwd, fs::canonicalize(&work.0).expect("the launch's folder"), "{text}");
    assert!(field(&text, "env").contains(&"READING_ONLY=yes"), "{text}");
    assert!(!field(&text, "env").iter().any(|e| e.starts_with("SESSION_ONLY=")), "the session's own environment is not the reading's: {text}");
    assert_eq!(field(&text, "stdin"), vec!["0"], "standard input is empty: {text}");
    #[cfg(unix)]
    assert_eq!(field(&text, "null"), vec!["0,1,2"], "all three are the null device: {text}");
    assert!(!app.seen.iter().any(|m| m.contains("READING-MARKER")), "{:?}", app.seen);
    assert!(!String::from_utf8_lossy(&app.screen).contains("READING-MARKER"));
}

#[test]
fn one_runs_at_a_time_and_is_ended_at_its_limit_with_what_it_started() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-limit");
    let work = Folder::new("work-limit");
    let held = Held(hold(&store, "reading-limit-01", None));
    let mut app = App::connect(&held.0, &APP_CAPS);
    let (record, gate) = (work.file("run.txt"), work.file("gate"));
    fs::write(&gate, b"").expect("the gate");
    launched(&mut app, &work, Some(line(&record, &["--while", &gate, "--child", "600"])));

    let first = app.run();
    let text = recorded(&record);
    app.refused("busy");
    fs::remove_file(&gate).expect("let it go");
    assert_eq!(app.done(first).get("code").and_then(Value::as_i64), Some(0));
    gone("what the first run started", pid(&text, "child"));

    // Held open past its limit (10 s in a debug build): ended, with its child.
    fs::write(&gate, b"").expect("the gate");
    let second = app.run();
    let text = recorded(&record);
    let began = Instant::now();
    let done = app.done(second);
    assert_eq!(done.get("code"), Some(&Value::Null), "{}", done.to_json());
    assert!(began.elapsed() >= Duration::from_secs(8), "ended early: {:?}", began.elapsed());
    gone("the run", pid(&text, "pid"));
    gone("what it started", pid(&text, "child"));
}

#[test]
fn a_run_is_ended_when_the_session_ends() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-end");
    let work = Folder::new("work-end");
    let held = Held(hold(&store, "reading-end-01", None));
    let mut app = App::connect(&held.0, &APP_CAPS);
    let (record, gate) = (work.file("run.txt"), work.file("gate"));
    fs::write(&gate, b"").expect("the gate");
    launched(&mut app, &work, Some(line(&record, &["--while", &gate, "--child", "600"])));
    let _ = app.run();
    let text = recorded(&record);
    let ended = app.call("term.end", vec![]);
    assert_eq!(t_of(&ended), "term.ended", "{}", ended.to_json());
    gone("the run", pid(&text, "pid"));
    gone("what it started", pid(&text, "child"));
}

/// A run that does not go at the hangup: the session's own program is told to end without waiting for it, so the two ends run side
/// by side and the run holds the session's end for no longer than its own time to go (macOS and Linux; a Windows job is ended at
/// once, with no hangup to ignore).
#[cfg(unix)]
#[test]
fn a_run_that_ignores_the_hangup_does_not_hold_the_sessions_end() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-deaf");
    let work = Folder::new("work-deaf");
    let held = Held(hold(&store, "reading-deaf-01", None));
    let mut app = App::connect(&held.0, &APP_CAPS);
    let (record, gate) = (work.file("run.txt"), work.file("gate"));
    fs::write(&gate, b"").expect("the gate");
    // `sh` sets the hangup to ignored, and an ignored signal stays ignored across the `exec`.
    let argv = ["/bin/sh", "-c", "trap '' HUP; exec \"$0\" \"$@\"", FAKE, "--record", record.as_str(), "--while", gate.as_str()];
    let deaf = Value::obj(vec![("argv", Value::strs(&argv)), ("env", env_with(&[]))]);
    let r = app.call("term.launch", launch_fields(&work, Some(deaf)));
    assert_eq!(t_of(&r), "term.launched", "{}", r.to_json());
    let session = r.get("pid").and_then(Value::as_u64).and_then(|p| u32::try_from(p).ok()).expect("the session's program");
    let _ = app.run();
    let run = pid(&recorded(&record), "pid");
    let began = Instant::now();
    let id = app.id();
    app.client.send(msg("term.end", id, vec![])).expect("send term.end");
    // The order: the session's program is gone while the run still has its time after the hangup.
    gone("the session's program", session);
    assert!(pids::alive(run), "the run was waited for before the session's program was told to end");
    let ended = app.answer(id);
    assert_eq!(t_of(&ended), "term.ended", "{}", ended.to_json());
    // The time: wide enough for a slow runner; the run has 2 s after the hangup and is then killed.
    assert!(began.elapsed() < Duration::from_secs(20), "the end was held: {:?}", began.elapsed());
    gone("the run", run);
}

#[test]
fn a_run_is_ended_once_the_sessions_program_has_exited_and_none_starts_after() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-exit");
    let work = Folder::new("work-exit");
    let held = Held(hold(&store, "reading-exit-01", None));
    let mut app = App::connect(&held.0, &APP_CAPS);
    let (record, gate) = (work.file("run.txt"), work.file("gate"));
    fs::write(&gate, b"").expect("the gate");
    launched(&mut app, &work, Some(line(&record, &["--while", &gate])));
    let attached = app.call("term.attach", vec![("from", Value::uint(0))]);
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    app.wait_text("FAKE-CLI READY");
    let _ = app.run();
    let text = recorded(&record);
    app.client.send_raw(1, b"quit\r").expect("type");
    gone("the run", pid(&text, "pid"));
    app.refused("not-found");
}

#[test]
fn none_without_a_declared_line_or_the_ack_and_a_field_of_another_shape_is_refused() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-none");
    let work = Folder::new("work-none");
    let held = Held(hold(&store, "reading-none-01", None));
    let mut app = App::connect(&held.0, &APP_CAPS);
    for bad in [
        Value::obj(vec![("argv", Value::strs(&[FAKE])), ("env", env_with(&[])), ("cwd", Value::Str(work.arg()))]),
        Value::obj(vec![("argv", Value::strs(&["aicc-fake-cli"])), ("env", env_with(&[]))]),
        Value::obj(vec![("argv", Value::strs(&[FAKE]))]),
        Value::str("usage"),
    ] {
        let r = app.call("term.launch", launch_fields(&work, Some(bad)));
        assert_eq!((t_of(&r), code_of(&r)), ("error", "bad-field"), "{}", r.to_json());
    }
    launched(&mut app, &work, None);
    app.refused("not-found");

    // A connection that did not ack it may not ask.
    let mut plain = App::connect(&held.0, &["core", "local"]);
    let _ = plain.run();
    assert!(plain.closed(), "the connection stayed open");
}

#[test]
fn none_runs_while_the_session_is_launching() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-launching");
    let work = Folder::new("work-launching");
    let gate = work.file("launch-gate");
    fs::write(&gate, b"").expect("the gate");
    let held = Held(hold(&store, "reading-launching-01", Some(&gate)));
    let mut app = App::connect(&held.0, &APP_CAPS);
    let record = work.file("run.txt");
    let id = app.id();
    app.client.send(msg("term.launch", id, launch_fields(&work, Some(line(&record, &[]))))).expect("send the launch");
    std::thread::sleep(Duration::from_millis(500));
    let mut other = App::connect(&held.0, &APP_CAPS);
    other.refused("not-found");
    fs::remove_file(&gate).expect("let the launch go on");
    let r = app.answer(id);
    assert_eq!(t_of(&r), "term.launched", "{}", r.to_json());
    assert!(!Path::new(&record).exists(), "nothing ran while it launched");
}

#[cfg(windows)]
#[test]
fn on_windows_the_holders_own_environment_and_the_folders_first_on_path_are_the_readings_too() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-ownenv");
    let work = Folder::new("work-ownenv");
    let held = Held(hold(&store, "reading-ownenv-01", None));
    let mut app = App::connect(&held.0, &APP_CAPS);
    let record = work.file("run.txt");
    let mut fields = launch_fields(&work, Some(Value::obj(vec![("argv", Value::strs(&[FAKE, "--record", &record])), ("env", Value::Obj(vec![("READING_ONLY".to_string(), Value::str("yes"))]))])));
    fields.push(("envBase", Value::str("own")));
    fields.push(("pathFirst", Value::strs(&[&work.arg()])));
    let r = app.call("term.launch", fields);
    assert_eq!(t_of(&r), "term.launched", "{}", r.to_json());
    let id = app.run();
    let _ = app.done(id);
    let text = recorded(&record);
    let env = field(&text, "env");
    assert!(env.contains(&"READING_ONLY=yes"), "{text}");
    assert!(env.iter().any(|e| e.to_ascii_uppercase().starts_with("SYSTEMROOT=")), "the holder's own is under it: {text}");
    let path = env.iter().find(|e| e.to_ascii_uppercase().starts_with("PATH=")).unwrap_or_else(|| panic!("no Path: {text}"));
    assert!(path[5..].starts_with(&work.arg()), "{path}");
}
