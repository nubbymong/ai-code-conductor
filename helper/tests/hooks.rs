//! Hook events through a holder (protocol section 15, capability `hooks`):
//! the hook mode run as Claude Code runs a command hook (`aicc-helper hook`,
//! the event on its standard input), a holder started with `hold --detach`,
//! and test connections standing in for the app. Stand-in holders on a real
//! endpoint cover what a real holder of this version never does: a hello
//! without `hooks`, no answer, no hello at all.

use aicc_helper::client::Client;
use aicc_helper::frame::{self, Body, Direction, Frame};
use aicc_helper::hello::{self, Hello, LOCAL_CAPS};
use aicc_helper::hook::{ACK_CAPS, DEADLINE, INBOX_ACK_CAPS, PRINT_MARGIN, SESSION_ENV, STORE_ENV};
use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use aicc_helper::serve::HOLDER_CAPS;
use aicc_helper::store::{self, Record};
use aicc_helper::transport::{self, Listener};
use std::ffi::OsString;
use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{mpsc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const NONCE: &str = "0123456789abcdef0123456789abcdef";
const WAIT: Duration = Duration::from_secs(20);
/// The hook mode's 2 s, and time to start and end its process.
const HOOK_BOUND: Duration = Duration::from_millis(2500);
/// How soon a holder answers a hook event, however slowly the app reads
/// (2.1.3-beta.31, the hook pump): at once, and well inside the hook mode's
/// 2 s. Before the pump an event posted while the app was slow waited for
/// the app, up to 5 s.
const ANSWERED: Duration = Duration::from_secs(1);

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time: on Windows a child
/// inherits every inheritable handle of its parent, so a spawn on one test
/// thread could carry another thread's pipe ends (as in probe_transport.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A CLI that starts the hook's program and drops its arguments gets 1, never
/// 2: 2 refuses a tool call, 1 only loses the event. Nothing on standard
/// output, so nothing is read as a hook's answer.
#[test]
fn started_with_no_argument_it_ends_with_1_not_2() {
    let _one = one_at_a_time();
    let out = Command::new(HELPER)
        .env_remove("AICC_ASKPASS_TOKEN")
        .env_remove("AICC_SUDO_TOKEN")
        .stdin(Stdio::null())
        .output()
        .expect("the helper starts");
    let err = String::from_utf8_lossy(&out.stderr);
    assert_eq!(out.status.code(), Some(1), "{err}");
    assert!(out.stdout.is_empty());
    assert!(err.starts_with("aicc-helper: no command"), "{err}");
}

/// A new, empty folder of this test, 0700 whatever the umask on macOS and
/// Linux (a crate's tests share one process and its umask), removed when
/// dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-hooks-test-{name}-{}", std::process::id()));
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

/// Every entry of `dir` by name, with the bytes of each file and when it was
/// last written (a file written again with the same bytes shows there), in
/// name order.
fn files(dir: &Folder) -> Vec<(String, Vec<u8>, Option<SystemTime>)> {
    let mut out: Vec<(String, Vec<u8>, Option<SystemTime>)> = fs::read_dir(&dir.0)
        .expect("read the folder")
        .map(|entry| {
            let entry = entry.expect("an entry");
            let modified = entry.metadata().and_then(|m| m.modified()).ok();
            (entry.file_name().to_string_lossy().into_owned(), fs::read(entry.path()).unwrap_or_default(), modified)
        })
        .collect();
    out.sort();
    out
}

fn t_of(v: &Value) -> &str {
    v.get("t").and_then(Value::as_str).unwrap_or("")
}

fn num(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64)
}

fn texts(messages: &[Value]) -> Vec<String> {
    messages.iter().map(Value::to_json).collect()
}

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

/// A hook event as Claude Code writes it, with `more` (members, each after
/// a comma) at the end.
fn event_input(kind: &str, more: &str) -> String {
    format!("{{\"session_id\":\"0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a00\",\"transcript_path\":\"/home/u/.claude/projects/p/s.jsonl\",\"cwd\":\"/home/u/p\",\"hook_event_name\":\"{kind}\"{more}}}")
}

/// A record of this test's process for `sid`, naming `endpoint`.
fn record(sid: &str, endpoint: &str) -> Record {
    Record {
        session: sid.to_string(),
        label: String::new(),
        pid: std::process::id(),
        endpoint: endpoint.to_string(),
        nonce: NONCE.to_string(),
        helper: "0.1.0".to_string(),
        started: store::now_ms(),
        lifetime: aicc_helper::store::Lifetime::Away(120),
        attached: false,
        child: "running".to_string(),
        code: None,
    }
}

/// Run `aicc-helper` with `args`, its output going to files: a holder it
/// starts outlives it, and would hold a pipe open.
fn detaching(args: &[&str], tag: &str) -> (bool, String, String) {
    let base = std::env::temp_dir().join(format!("aicc-hooks-detach-{tag}-{}", std::process::id()));
    let out_path = base.with_extension("out");
    let err_path = base.with_extension("err");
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
    (status.success(), stdout, stderr)
}

/// Start a detached holder; the record it printed.
fn hold(store_dir: &Folder, sid: &str) -> Record {
    let (ok, stdout, stderr) = detaching(&["hold", "--detach", "--store", &store_dir.arg(), "--session", sid, "--away", "60"], sid);
    assert!(ok, "hold --detach failed: {stdout} / {stderr}");
    let v = json::parse(stdout.trim().as_bytes()).unwrap_or_else(|e| panic!("hold printed {stdout:?} ({e:?})"));
    Record::from_value(&v).unwrap_or_else(|e| panic!("hold printed a record that does not read ({e}): {stdout}"))
}

/// End a holder that still runs, from a fresh connection; quiet, as a
/// test's clean-up may run while it is failing.
fn end(rec: &Record) {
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

/// A holder this test started, ended when dropped. Declared after its
/// folders, so it is dropped before them.
struct Held(Record);

impl Drop for Held {
    fn drop(&mut self) {
        end(&self.0);
    }
}

/// One run of the hook mode.
struct Ran {
    code: Option<i32>,
    stdout: Vec<u8>,
    stderr: Vec<u8>,
    took: Duration,
}

impl Ran {
    /// Exit 0, and not a byte on standard output or standard error.
    fn quiet(&self) -> bool {
        self.code == Some(0) && self.stdout.is_empty() && self.stderr.is_empty()
    }

    fn say(&self) -> String {
        format!("exit {:?} after {:?}; stdout {:?}; stderr {:?}", self.code, self.took, String::from_utf8_lossy(&self.stdout), String::from_utf8_lossy(&self.stderr))
    }
}

/// Run `aicc-helper hook` with `args`, `input` on its standard input, the way
/// Claude Code runs a command hook.
fn hook_run(args: &[&str], input: &[u8]) -> Ran {
    hook_run_with(args, input, &[])
}

/// `hook_run`, with in the hook mode's environment the variables `env`
/// names, and neither of the two it reads a store and a session from
/// otherwise (`hook::STORE_ENV`, `hook::SESSION_ENV`).
fn hook_run_with(args: &[&str], input: &[u8], env: &[(&str, &str)]) -> Ran {
    let started = Instant::now();
    let mut command = Command::new(HELPER);
    command.arg("hook").args(args).env_remove(STORE_ENV).env_remove(SESSION_ENV);
    for (name, value) in env {
        command.env(name, value);
    }
    let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().expect("start the hook mode");
    let mut stdin = child.stdin.take().expect("its standard input");
    let input = input.to_vec();
    // The hook mode may stop reading at its deadline: a write it does not
    // take is not a failure here. The input ends when the writer is done.
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(&input);
    });
    let out = child.wait_with_output().expect("wait for the hook mode");
    let _ = writer.join();
    Ran { code: out.status.code(), stdout: out.stdout, stderr: out.stderr, took: started.elapsed() }
}

fn hook_to(store_dir: &Folder, sid: &str, input: &[u8]) -> Ran {
    hook_run(&["--store", &store_dir.arg(), "--session", sid], input)
}

/// A connection standing in for the app: the JSON messages it read and has
/// not yet looked at, in the order they came, and what the terminal showed.
struct App {
    client: Client,
    got: Vec<Value>,
    screen: Vec<u8>,
    next_id: u64,
}

impl App {
    /// Connect, read the hello and ack it with `caps`.
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, got: Vec::new(), screen: Vec::new(), next_id: 2 }
    }

    /// Wait until the terminal has shown `needle`; messages that come
    /// meanwhile are kept.
    fn wait_text(&mut self, needle: &str) {
        let until = Instant::now() + WAIT;
        while !String::from_utf8_lossy(&self.screen).contains(needle) {
            match self.client.recv(until.saturating_duration_since(Instant::now())) {
                Ok(Some(Frame { channel: 1, body: Body::Raw(bytes) })) => self.screen.extend_from_slice(&bytes),
                Ok(Some(Frame { body: Body::Json(v), .. })) => self.got.push(v),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => panic!("{needle:?} never appeared on the terminal: {:?}", String::from_utf8_lossy(&self.screen)),
            }
        }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// The next JSON message from the stream, before `until`; None at the
    /// end of the stream or when none came.
    fn read(&mut self, until: Instant) -> Option<Value> {
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return None;
            }
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => return Some(v),
                Ok(Some(Frame { channel: 1, body: Body::Raw(bytes) })) => self.screen.extend_from_slice(&bytes),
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
            let m = match self.read(until) {
                Some(m) => m,
                None => panic!("no answer to request {id}; got {:?}", texts(&self.got)),
            };
            if num(&m, "re") == Some(id) {
                return m;
            }
            self.got.push(m);
        }
    }

    /// The next `n` messages, each of them a hook event.
    fn events(&mut self, n: usize) -> Vec<Value> {
        let mut out = Vec::new();
        for i in 0..n {
            let m = self.next(WAIT).unwrap_or_else(|| panic!("hook event {} of {n} never came", i + 1));
            assert_eq!(t_of(&m), "event", "expected a hook event, got {}", m.to_json());
            out.push(m);
        }
        out
    }

    /// True once the holder has closed this connection; what came before
    /// the end is kept.
    fn closed(&mut self) -> bool {
        let until = Instant::now() + WAIT;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            match self.client.recv(left) {
                Ok(Some(Frame { body: Body::Json(v), .. })) => self.got.push(v),
                Ok(Some(_)) => {}
                Ok(None) => return true,
                Err(e) if transport::is_timeout(&e) => return false,
                Err(_) => return true,
            }
        }
    }
}

/// What a launch hands the fake CLI: this test's environment, as much of it
/// as a launch allows.
fn launch_env() -> Vec<(String, String)> {
    let mut seen: Vec<String> = Vec::new();
    let mut env: Vec<(String, String)> = Vec::new();
    for (k, v) in std::env::vars() {
        let folded = k.to_uppercase();
        if k.is_empty() || k.contains('=') || k.chars().count() > 255 || v.chars().count() > 32767 || seen.contains(&folded) {
            continue;
        }
        seen.push(folded);
        env.push((k, v));
    }
    env.truncate(1000);
    env
}

/// Launch the fake CLI from `app`'s connection.
fn launch(app: &mut App, cwd: &Folder) {
    launch_declaring(app, cwd, None);
}

/// Launch the fake CLI from `app`'s connection, declaring the hook kinds
/// its session takes (`hookKinds`), or none.
fn launch_declaring(app: &mut App, cwd: &Folder, kinds: Option<&[&str]>) {
    let more = kinds.map(|kinds| vec![("hookKinds", Value::strs(kinds))]).unwrap_or_default();
    let launched = launch_answer(app, cwd, more);
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
}

/// Launch the fake CLI from `app`'s connection with the launch members
/// `more` besides the five every launch has: the answer.
fn launch_answer(app: &mut App, cwd: &Folder, more: Vec<(&str, Value)>) -> Value {
    let id = app.id();
    let env = Value::Obj(launch_env().into_iter().map(|(k, v)| (k, Value::Str(v))).collect());
    let mut fields = vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.arg())), ("env", env), ("cols", Value::uint(120)), ("rows", Value::uint(30))];
    fields.extend(more);
    app.call(msg("term.launch", id, fields))
}

/// Attach `app` from offset 0. Nothing may come before the reply.
fn attach(app: &mut App) {
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    assert!(app.got.is_empty(), "before term.attached came {:?}", texts(&app.got));
}

/// Post one hook event from `app`'s connection; the seq it took.
fn post(app: &mut App, n: u64) -> u64 {
    let id = app.id();
    let payload = Value::obj(vec![("hook_event_name", Value::str("Notification")), ("n", Value::uint(n))]);
    let taken = app.call(msg("hook.event", id, vec![("kind", Value::str("Notification")), ("payload", payload)]));
    assert_eq!(t_of(&taken), "hook.taken", "{}", taken.to_json());
    num(&taken, "seq").expect("a seq")
}

/// Attach `app` from offset 0 and read the replay its reply announces:
/// nothing comes before the reply, and no message comes inside the replay.
fn attach_whole(app: &mut App) {
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    assert!(app.got.is_empty(), "before term.attached came {:?}", texts(&app.got));
    let want = num(&attached, "ring_end").expect("ring_end") - num(&attached, "from").expect("from");
    let until = Instant::now() + WAIT;
    let mut replay = 0u64;
    while replay < want {
        match app.client.recv(until.saturating_duration_since(Instant::now())) {
            Ok(Some(Frame { channel: 1, body: Body::Raw(bytes) })) => {
                replay += bytes.len() as u64;
                app.screen.extend_from_slice(&bytes);
            }
            Ok(Some(Frame { body: Body::Json(v), .. })) => panic!("{} came inside the replay, after {replay} of {want} bytes", v.to_json()),
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => panic!("the replay stopped after {replay} of {want} bytes"),
        }
    }
}

/// A connection the holder let in: it read the hello and, unlike one turned
/// away at the door (`busy`), is sent nothing before its ack. Made again
/// while the holder still counts connections that have just gone, up to
/// `WAIT`.
fn admitted(rec: &Record) -> Client {
    let until = Instant::now() + WAIT;
    loop {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        match client.recv(Duration::from_millis(300)) {
            Err(e) if transport::is_timeout(&e) => return client,
            other => {
                assert!(Instant::now() < until, "the holder kept turning connections away: {other:?}");
                std::thread::sleep(Duration::from_millis(50));
            }
        }
    }
}

/// A `PreToolUse` event of about `kib` KiB as JSON, request `id`, its
/// payload numbered `n`: large enough that a few fill what any system
/// buffers for a connection that does not read. Under the hook mode's cut
/// (48 KiB) at 40, and under the holder's bound (`MAX_HOOK_PAYLOAD`) at 60.
fn big_event(id: u64, n: u64, kib: usize) -> Value {
    let payload = Value::obj(vec![
        ("hook_event_name", Value::str("PreToolUse")),
        ("tool_name", Value::str("Bash")),
        ("tool_input", Value::obj(vec![("command", Value::Str("x".repeat(kib * 1024)))])),
        ("n", Value::uint(n)),
    ]);
    msg("hook.event", id, vec![("kind", Value::str("PreToolUse")), ("payload", payload)])
}

/// Post `event` on a connection of its own, as a hook mode posts one: the
/// answer, and how long it took to come. The connection is closed after.
fn post_alone(rec: &Record, event: Value) -> (Value, Duration) {
    let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
    client.send(hello::ack_message(1, &ACK_CAPS)).expect("ack the hello");
    let started = Instant::now();
    client.send(event).expect("send the event");
    loop {
        match client.recv(WAIT) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => return (v, started.elapsed()),
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => panic!("no answer to the event after {:?}", started.elapsed()),
        }
    }
}

/// The `seq` of each hook event among `messages`, in order; none may carry
/// `lost`.
fn event_seqs(messages: &[Value]) -> Vec<u64> {
    messages
        .iter()
        .filter(|m| t_of(m) == "event")
        .map(|m| {
            assert!(m.get("lost").is_none(), "{}", m.to_json());
            num(m, "seq").expect("a seq")
        })
        .collect()
}

/// A stand-in holder on a real endpoint, with a record in `store_dir`: it
/// writes a hello offering `caps` (no hello at all for None), then reads
/// until the client goes, and never answers. It hands on the bytes it read.
fn stand_in(store_dir: &Folder, sid: &str, caps: Option<&[&str]>) -> mpsc::Receiver<Vec<u8>> {
    let listener = Listener::bind(sid).expect("listen");
    store::prepare(&store_dir.0).expect("a store");
    store::write(&store_dir.0, &record(sid, listener.endpoint())).expect("a record");
    let line = caps.map(|caps| {
        let h = Hello { nonce: NONCE, helper_version: "0.1.0", sha256: None, os: std::env::consts::OS, arch: std::env::consts::ARCH, caps, sid, state: "live" };
        hello::hello_line(&h).expect("a hello line")
    });
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut read: Vec<u8> = Vec::new();
        if let Ok(mut s) = listener.accept() {
            if let Some(line) = line {
                let _ = s.write_all(format!("{line}\n").as_bytes());
                let _ = s.flush();
            }
            let _ = s.set_read_timeout(Some(WAIT));
            let mut buf = [0u8; 4096];
            loop {
                match s.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => read.extend_from_slice(&buf[..n]),
                }
            }
        }
        let _ = tx.send(read);
    });
    rx
}

#[test]
fn hook_runs_reach_the_attached_app_in_order_and_whole() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-order");
    let work = Folder::new("work-order");
    let sid = "hooks-order-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    // Everything a holder of this version offers (`HOLDER_CAPS`), not a list
    // written out here that goes stale with each new capability.
    assert_eq!(app.client.hello.caps, HOLDER_CAPS.iter().map(|c| c.to_string()).collect::<Vec<String>>());
    launch(&mut app, &work);
    attach(&mut app);

    // Three runs, three events: in order, seq rising by one, the payload as
    // Claude Code wrote it.
    let inputs = [
        event_input("Stop", ",\"stop_hook_active\":false"),
        event_input("Notification", ",\"message\":\"Claude needs your permission to use Bash\""),
        event_input("UserPromptSubmit", ",\"prompt\":\"caf\\u00e9 \\ud83d\\ude00 and a \\\"quote\\\"\""),
    ];
    for input in &inputs {
        let ran = hook_to(&store_dir, sid, input.as_bytes());
        assert!(ran.quiet(), "{}", ran.say());
    }
    let events = app.events(3);
    for (n, (event, input)) in events.iter().zip(&inputs).enumerate() {
        let sent = json::parse(input.as_bytes()).expect("the input is JSON");
        assert_eq!(num(event, "seq"), Some(n as u64 + 1), "{}", event.to_json());
        assert_eq!(event.get("kind"), sent.get("hook_event_name"), "{}", event.to_json());
        assert_eq!(event.get("payload"), Some(&sent), "the payload changed on the way: {}", event.to_json());
        assert!(event.get("lost").is_none(), "{}", event.to_json());
    }

    // A 100 KiB tool output: the tool's input and output become their
    // sizes, the rest is whole, and the payload says it was cut.
    let big = event_input("PostToolUse", &format!(",\"tool_name\":\"Bash\",\"tool_input\":{{\"command\":\"cat big.txt\"}},\"tool_response\":\"{}\"", "x".repeat(100 * 1024)));
    let ran = hook_to(&store_dir, sid, big.as_bytes());
    assert!(ran.quiet(), "{}", ran.say());
    let event = app.events(1).remove(0);
    assert_eq!(num(&event, "seq"), Some(4), "{}", event.to_json());
    let want = json::parse(event_input("PostToolUse", ",\"tool_name\":\"Bash\",\"tool_input\":{\"cut\":25},\"tool_response\":{\"cut\":102402},\"cut\":true").as_bytes()).expect("JSON");
    assert_eq!(event.get("payload"), Some(&want), "{}", event.to_json());

    // A tool output cut inside a surrogate pair, as Node writes it: the
    // lone half reads as the replacement character, and the event comes.
    let lone = event_input("PostToolUse", ",\"tool_name\":\"Bash\",\"tool_response\":\"cut mid-emoji \\ud83d\"");
    let ran = hook_to(&store_dir, sid, lone.as_bytes());
    assert!(ran.quiet(), "{}", ran.say());
    let event = app.events(1).remove(0);
    assert_eq!(num(&event, "seq"), Some(5), "{}", event.to_json());
    let response = event.get("payload").and_then(|p| p.get("tool_response")).and_then(Value::as_str);
    assert_eq!(response, Some("cut mid-emoji \u{fffd}"), "{}", event.to_json());
    end(&held.0);
}

#[test]
fn a_hook_run_that_cannot_pass_its_event_on_exits_0_and_says_nothing() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-quiet");
    let work = Folder::new("work-quiet");
    let sid = "hooks-quiet-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    let good = event_input("Stop", "");

    // The command line: none, no session, a session id that breaks its
    // pattern, an unknown option, a store that is not there.
    let store_arg = store_dir.arg();
    let missing = store_dir.0.join("missing");
    let missing_arg = missing.to_string_lossy().into_owned();
    for args in [
        &[][..],
        &["--store", store_arg.as_str()][..],
        &["--store", store_arg.as_str(), "--session", "bad id"][..],
        &["--store", store_arg.as_str(), "--session", sid, "--verbose", "1"][..],
        &["--store", missing_arg.as_str(), "--session", sid][..],
    ] {
        let ran = hook_run(args, good.as_bytes());
        assert!(ran.quiet(), "{args:?}: {}", ran.say());
    }
    assert!(!missing.exists(), "the hook mode made the store");

    // What came on standard input is not an event this session takes:
    // nothing, not JSON, not an object, a kind its holder (launched with no
    // hookKinds, so the app's own) does not take, a name given twice, or over
    // 4 MiB. The hook mode sends the other kind on (its own check is the
    // kind's shape alone) and the holder refuses it.
    let over = format!("{{\"hook_event_name\":\"Stop\",\"x\":\"{}\"}}", "x".repeat(4 * 1024 * 1024));
    for (what, input) in [
        ("nothing", Vec::new()),
        ("not JSON", b"not json".to_vec()),
        ("not an object", b"[\"Stop\"]".to_vec()),
        ("another kind", event_input("PreCompact", "").into_bytes()),
        ("a name given twice", event_input("Stop", ",\"hook_event_name\":\"PreToolUse\"").into_bytes()),
        ("over 4 MiB", over.into_bytes()),
    ] {
        let ran = hook_to(&store_dir, sid, &input);
        assert!(ran.quiet(), "{what}: {}", ran.say());
    }

    // None of those reached the holder. The attached app would have got it
    // within the run, so a second more is ample.
    if let Some(m) = app.next(Duration::from_secs(1)) {
        panic!("a run that should have sent nothing reached the app: {}", m.to_json());
    }

    // A holder that serves 16 connections already (the app and 15 more)
    // answers busy. From 2.1.3-beta.31 the hook mode tries again until its
    // 2 s are used, then ends as quietly; nothing reaches the app.
    let idle: Vec<Client> = (0..15).map(|_| Client::to_record(&held.0, WAIT).expect("an idle connection")).collect();
    let ran = hook_to(&store_dir, sid, good.as_bytes());
    assert!(ran.quiet(), "busy: {}", ran.say());
    assert!(ran.took < HOOK_BOUND, "busy: {}", ran.say());
    if let Some(m) = app.next(Duration::from_secs(1)) {
        panic!("a run the holder answered busy reached the app: {}", m.to_json());
    }
    drop(idle);

    // The next good run's event is the session's first, whole. (A run made
    // while the holder still counts the idle connections is busy too, and
    // is made again.)
    let mut first = None;
    for _ in 0..10 {
        let ran = hook_to(&store_dir, sid, good.as_bytes());
        assert!(ran.quiet(), "{}", ran.say());
        first = app.next(Duration::from_secs(3));
        if first.is_some() {
            break;
        }
    }
    let first = first.expect("no hook event came once the idle connections had gone");
    assert_eq!(t_of(&first), "event", "{}", first.to_json());
    assert_eq!(num(&first, "seq"), Some(1), "a run that should have sent nothing took a seq: {}", first.to_json());
    assert_eq!(first.get("payload"), Some(&json::parse(good.as_bytes()).expect("JSON")), "{}", first.to_json());
    end(&held.0);
}

#[test]
fn a_hook_run_against_a_stale_record_exits_0_and_leaves_the_record_as_it_is() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-stale");
    // A record whose holder is gone: nothing listens on its endpoint. The
    // hook mode writes no file: unlike list mode, it does not remove it.
    let sid = "hooks-stale-01";
    let gone = transport::endpoint_name(sid, &"0".repeat(transport::ENDPOINT_RANDOM_HEX));
    store::prepare(&store_dir.0).expect("a store");
    store::write(&store_dir.0, &record(sid, &gone)).expect("a record");
    let before = files(&store_dir);
    assert!(before.iter().any(|(name, _, _)| name == &format!("{sid}.json")), "no record: {before:?}");
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert!(ran.quiet(), "a stale record: {}", ran.say());
    assert!(ran.took < HOOK_BOUND, "a stale record: {}", ran.say());
    assert_eq!(files(&store_dir), before, "the hook mode removed or changed a stale record");
}

#[test]
fn events_wait_while_no_connection_takes_them_and_the_last_256_come_with_the_count_lost() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-queue");
    let work = Folder::new("work-queue");
    let sid = "hooks-queue-01";
    let held = Held(hold(&store_dir, sid));

    // A connection that posts hook events and holds no terminal. The
    // holder writes nothing for them: the store is as it was.
    let mut poster = App::connect(&held.0, &ACK_CAPS);
    launch(&mut poster, &work);
    let before = files(&store_dir);
    assert!(!before.is_empty(), "no record in the store");
    for n in 1..=300 {
        assert_eq!(post(&mut poster, n), n);
    }
    assert_eq!(files(&store_dir), before, "posting hook events changed the store");

    // The app's own ack (core and local) takes the terminal and is never
    // sent a hook event; it may not post one either.
    let mut plain = App::connect(&held.0, &LOCAL_CAPS);
    attach(&mut plain);
    if let Some(m) = plain.next(Duration::from_secs(1)) {
        panic!("a connection that did not ack hooks got {}", m.to_json());
    }
    plain.client.send(msg("hook.event", 100, vec![("kind", Value::str("Stop")), ("payload", Value::obj(Vec::new()))])).expect("send");
    let refused = plain.next(WAIT).expect("an answer");
    assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str)), ("error", Some("unknown-type")), "{}", refused.to_json());
    assert!(plain.closed(), "the holder kept a connection that sent a type it does not allow");

    // A connection that acks hooks and attaches gets the newest 256 right
    // after its reply, the first saying 44 were lost.
    let mut app = App::connect(&held.0, &ACK_CAPS);
    attach(&mut app);
    let events = app.events(256);
    for (i, event) in events.iter().enumerate() {
        let seq = 45 + i as u64;
        assert_eq!(num(event, "seq"), Some(seq), "{}", event.to_json());
        assert_eq!(event.get("payload").and_then(|p| num(p, "n")), Some(seq), "{}", event.to_json());
        let lost = if i == 0 { Some(44) } else { None };
        assert_eq!(num(event, "lost"), lost, "{}", event.to_json());
    }
    // The poster holds no terminal: it got none of them.
    if let Some(m) = poster.next(Duration::from_millis(500)) {
        panic!("the poster got {}", m.to_json());
    }

    // Detached, the app gets no more; the next attach gets what came
    // meanwhile, with nothing lost.
    let id = app.id();
    let detached = app.call(msg("term.detach", id, vec![]));
    assert_eq!(t_of(&detached), "term.detached", "{}", detached.to_json());
    assert_eq!(post(&mut poster, 301), 301);
    assert_eq!(post(&mut poster, 302), 302);
    assert!(app.closed(), "the holder kept a detached connection open");
    assert!(app.got.iter().all(|m| t_of(m) != "event"), "a hook event after term.detached: {:?}", texts(&app.got));
    let mut again = App::connect(&held.0, &ACK_CAPS);
    attach(&mut again);
    let events = again.events(2);
    assert_eq!(events.iter().map(|e| num(e, "seq")).collect::<Vec<_>>(), vec![Some(301), Some(302)]);
    assert!(events.iter().all(|e| e.get("lost").is_none()), "{:?}", texts(&events));
    end(&held.0);
}

#[test]
fn a_holder_that_ends_drops_its_hook_events_and_the_next_one_counts_from_1() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-ends");
    let work = Folder::new("work-ends");
    let sid = "hooks-ends-01";

    // Two events wait in a holder no connection takes them from; it ends.
    let first = Held(hold(&store_dir, sid));
    let mut poster = App::connect(&first.0, &ACK_CAPS);
    launch(&mut poster, &work);
    assert_eq!(post(&mut poster, 1), 1);
    assert_eq!(post(&mut poster, 2), 2);
    end(&first.0);
    assert!(!pids::alive(first.0.pid), "the first holder still runs");

    // A new holder of the session has none of them, and counts from 1.
    let second = Held(hold(&store_dir, sid));
    let mut app = App::connect(&second.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    if let Some(m) = app.next(Duration::from_secs(1)) {
        panic!("a new holder sent {}", m.to_json());
    }
    let mut poster = App::connect(&second.0, &ACK_CAPS);
    assert_eq!(post(&mut poster, 3), 1);
    let event = app.events(1).remove(0);
    assert_eq!(event.get("payload").and_then(|p| num(p, "n")), Some(3), "{}", event.to_json());
    assert!(event.get("lost").is_none(), "{}", event.to_json());
    end(&second.0);
}

#[test]
fn a_holder_whose_hello_does_not_offer_hooks_is_sent_nothing() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-older");
    let sid = "hooks-older-01";
    let read = stand_in(&store_dir, sid, Some(&LOCAL_CAPS[..]));
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert!(ran.quiet(), "{}", ran.say());
    assert!(ran.took < HOOK_BOUND, "{}", ran.say());
    let bytes = read.recv_timeout(WAIT).expect("the stand-in saw the hook mode go");
    assert_eq!(bytes.len(), 0, "the hook mode wrote to a holder that does not offer hooks");
}

#[test]
fn a_hook_run_against_a_holder_that_never_answers_ends_by_its_deadline() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-mute");
    let input = event_input("Stop", "");

    // A hello that offers what a holder of this version offers, then
    // nothing: the hook mode acks, sends its event, and waits for a reply
    // that never comes. Its ack is its own caps, never `mcp`: `core`,
    // `local` and `hooks`, and `inbox` beside them (2.1.3-beta.31) only
    // when the hello offers it, so a holder from 2.1.3-beta.8 or beta.9
    // takes it too.
    let sid = "hooks-mute-0001";
    let read = stand_in(&store_dir, sid, Some(&HOLDER_CAPS[..]));
    let ran = hook_to(&store_dir, sid, input.as_bytes());
    assert!(ran.quiet(), "{}", ran.say());
    assert!(ran.took < HOOK_BOUND, "{}", ran.say());
    let bytes = read.recv_timeout(WAIT).expect("the stand-in saw the hook mode go");
    let ack = first_ack(&bytes);
    assert_eq!(hello::parse_ack(&ack), Some((1, ["core", "local", "hooks", "inbox"].iter().map(|c| c.to_string()).collect::<Vec<String>>())), "{}", ack.to_json());

    // A holder from before the inbox (2.1.3-beta.8 to beta.30): no `inbox`
    // in its hello (nor `health`, `usage`, `limits`, `hook-http`,
    // `reading`, `conversation` or `usual-end`, which came after it), and the ack is the three.
    let sid = "hooks-mute-0003";
    let before: Vec<&str> = HOLDER_CAPS.iter().copied().filter(|c| *c != "inbox" && *c != "health" && *c != "usage" && *c != "limits" && *c != "hook-http" && *c != "reading" && *c != "conversation" && *c != "usual-end").collect();
    let read = stand_in(&store_dir, sid, Some(&before[..]));
    let ran = hook_to(&store_dir, sid, input.as_bytes());
    assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());
    let bytes = read.recv_timeout(WAIT).expect("the stand-in saw the hook mode go");
    let ack = first_ack(&bytes);
    assert_eq!(hello::parse_ack(&ack), Some((1, vec!["core".to_string(), "local".to_string(), "hooks".to_string()])), "{}", ack.to_json());

    // No hello at all.
    let sid = "hooks-mute-0002";
    let _read = stand_in(&store_dir, sid, None);
    let ran = hook_to(&store_dir, sid, input.as_bytes());
    assert!(ran.quiet(), "{}", ran.say());
    assert!(ran.took < HOOK_BOUND, "{}", ran.say());
}

/// The hook mode's first frame among `bytes` (what a stand-in read): its
/// `hello.ack`.
fn first_ack(bytes: &[u8]) -> Value {
    let ack = match frame::read_frame(&mut Cursor::new(bytes), Direction::AppToHelper) {
        Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => v,
        Ok(Some(f)) => panic!("the hook mode's first frame is not a message: {f:?}"),
        Ok(None) => panic!("the hook mode sent nothing to a holder that offers hooks"),
        Err(e) => panic!("the hook mode's first frame does not read ({e}): {} bytes", bytes.len()),
    };
    assert_eq!(t_of(&ack), "hello.ack", "{}", ack.to_json());
    ack
}

#[test]
fn a_hook_run_whose_standard_input_never_ends_ends_by_its_deadline() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-open");
    let store_arg = store_dir.arg();
    let started = Instant::now();
    let mut child = Command::new(HELPER)
        .args(["hook", "--store", store_arg.as_str(), "--session", "hooks-open-0001"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("start the hook mode");
    // Part of an event, and the input left open, as a writer that hangs.
    let mut stdin = child.stdin.take().expect("its standard input");
    let _ = stdin.write_all(b"{\"hook_event_name\":\"Stop\",");
    let _ = stdin.flush();
    let mut ended = None;
    while ended.is_none() && started.elapsed() < WAIT {
        ended = child.try_wait().expect("look at the hook mode");
        std::thread::sleep(Duration::from_millis(20));
    }
    let took = started.elapsed();
    if ended.is_none() {
        let _ = child.kill();
    }
    let out = child.wait_with_output().expect("the hook mode's output");
    drop(stdin);
    let ran = Ran { code: out.status.code(), stdout: out.stdout, stderr: out.stderr, took };
    assert!(ran.quiet(), "{}", ran.say());
    assert!(ran.took < HOOK_BOUND, "{}", ran.say());
    // Not before its deadline either: it waited for the rest of its input
    // until then, and no longer.
    assert!(ran.took >= DEADLINE, "ended before its deadline: {}", ran.say());
}

/// An argument that is not Unicode: bytes that are not UTF-8 on macOS and
/// Linux, a lone surrogate on Windows.
fn not_unicode() -> OsString {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        OsString::from_vec(b"/tmp/aicc-\xff-store".to_vec())
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStringExt;
        let mut wide: Vec<u16> = "C:\\aicc-".encode_utf16().collect();
        wide.push(0xD800);
        OsString::from_wide(&wide)
    }
}

#[test]
fn a_hook_run_with_an_argument_that_is_not_unicode_exits_0_and_says_nothing() {
    let _serial = one_at_a_time();
    for args in [
        vec![OsString::from("hook"), OsString::from("--store"), not_unicode(), OsString::from("--session"), OsString::from("hooks-wide-0001")],
        vec![OsString::from("hook"), not_unicode()],
    ] {
        let started = Instant::now();
        let out = Command::new(HELPER).args(&args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).output().expect("run the hook mode");
        let ran = Ran { code: out.status.code(), stdout: out.stdout, stderr: out.stderr, took: started.elapsed() };
        assert!(ran.quiet(), "{args:?}: {}", ran.say());
    }
}

#[test]
fn no_hook_event_follows_term_exit_and_the_next_attach_gets_what_came_after() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-exit");
    let work = Folder::new("work-exit");
    let sid = "hooks-exit-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    app.wait_text("FAKE-CLI READY");
    app.client.send_raw(1, b"exit 3\r").expect("type into the terminal");
    let exit = app.next(WAIT).expect("a message once the program exits");
    assert_eq!((t_of(&exit), num(&exit, "code")), ("term.exit", Some(3)), "{}", exit.to_json());

    // An event after the program's end is not sent to the app that was told
    // of the end: it waits, and the next attach gets it after its reply.
    let mut poster = App::connect(&held.0, &ACK_CAPS);
    assert_eq!(post(&mut poster, 1), 1);
    if let Some(m) = app.next(Duration::from_secs(1)) {
        panic!("after term.exit the app got {}", m.to_json());
    }
    let mut again = App::connect(&held.0, &ACK_CAPS);
    attach(&mut again);
    let events = again.events(1);
    assert_eq!(num(&events[0], "seq"), Some(1), "{}", events[0].to_json());
    assert!(events[0].get("lost").is_none(), "{}", events[0].to_json());
    end(&held.0);
}

/// Six kinds a launch may declare for a CLI other than Claude Code (section 5
/// of the 2.1.3-beta.18 plan declares these for a held session):
/// PermissionRequest among them.
const DECLARED_SIX: [&str; 6] = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "PermissionRequest", "Stop"];

#[test]
fn the_kinds_a_launch_declares_decide_which_hook_events_its_holder_takes() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-kinds");
    let work = Folder::new("work-kinds");
    let permission = event_input("PermissionRequest", ",\"tool_name\":\"Bash\"");
    let notification = event_input("Notification", ",\"message\":\"Claude is waiting for your input\"");
    let stop = event_input("Stop", "");

    // A holder launched with the six: the hook mode, run as a CLI runs it,
    // passes PermissionRequest and Stop on, and the holder refuses
    // Notification, which is not among them. Each run is answered at once.
    let sid = "hooks-kinds-01";
    let declared = Held(hold(&store_dir, sid));
    let mut app = App::connect(&declared.0, &ACK_CAPS);
    launch_declaring(&mut app, &work, Some(&DECLARED_SIX[..]));
    attach(&mut app);
    for input in [&permission, &notification, &stop] {
        let ran = hook_to(&store_dir, sid, input.as_bytes());
        assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());
    }
    let events = app.events(2);
    for (n, (event, input)) in events.iter().zip([&permission, &stop]).enumerate() {
        let sent = json::parse(input.as_bytes()).expect("JSON");
        assert_eq!(num(event, "seq"), Some(n as u64 + 1), "{}", event.to_json());
        assert_eq!(event.get("kind"), sent.get("hook_event_name"), "{}", event.to_json());
        assert_eq!(event.get("payload"), Some(&sent), "{}", event.to_json());
    }
    if let Some(m) = app.next(Duration::from_secs(1)) {
        panic!("a kind the launch did not declare reached the app: {}", m.to_json());
    }
    end(&declared.0);

    // A holder launched without hookKinds takes the app's own kinds:
    // Notification is passed on and PreCompact, not among them, is dropped.
    let sid = "hooks-kinds-02";
    let nine = Held(hold(&store_dir, sid));
    let mut app = App::connect(&nine.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    let other = event_input("PreCompact", "");
    for input in [&other, &notification] {
        let ran = hook_to(&store_dir, sid, input.as_bytes());
        assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());
    }
    let event = app.events(1).remove(0);
    assert_eq!((num(&event, "seq"), event.get("kind").and_then(Value::as_str)), (Some(1), Some("Notification")), "{}", event.to_json());
    if let Some(m) = app.next(Duration::from_secs(1)) {
        panic!("PreCompact reached the app through a holder that declared no kinds: {}", m.to_json());
    }
    end(&nine.0);
}

#[test]
fn a_hook_run_reads_a_store_and_a_session_left_out_from_the_environment() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-env");
    let work = Folder::new("work-env");
    let sid = "hooks-env-0001";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    let store_arg = store_dir.arg();
    let stop = event_input("Stop", "");

    // Both from the environment; the session from the command line over a
    // variable that names another; the store from the command line and the
    // session from its variable.
    let runs: [(&[&str], Vec<(&str, &str)>); 3] = [
        (&[], vec![(STORE_ENV, store_arg.as_str()), (SESSION_ENV, sid)]),
        (&["--session", sid], vec![(STORE_ENV, store_arg.as_str()), (SESSION_ENV, "hooks-other-01")]),
        (&["--store", store_arg.as_str()], vec![(SESSION_ENV, sid)]),
    ];
    for (n, (args, env)) in runs.iter().enumerate() {
        let ran = hook_run_with(args, stop.as_bytes(), env);
        assert!(ran.quiet(), "{args:?} {env:?}: {}", ran.say());
        let event = app.events(1).remove(0);
        assert_eq!(num(&event, "seq"), Some(n as u64 + 1), "{args:?} {env:?}: {}", event.to_json());
    }
    // A session named by neither: nothing.
    let ran = hook_run_with(&[], stop.as_bytes(), &[(STORE_ENV, store_arg.as_str())]);
    assert!(ran.quiet(), "{}", ran.say());
    if let Some(m) = app.next(Duration::from_secs(1)) {
        panic!("a run with no session reached the app: {}", m.to_json());
    }
    end(&held.0);
}

/// The hook pump (2.1.3-beta.31, plan D17), the review's case: an attached
/// app that stops reading while tool events keep coming. Each is answered at
/// once, no slot is kept waiting on the app, a main agent's Stop gets in, the
/// app is cut once it has taken no event in 5 s, and the events it did not
/// take wait for the next attach, in order, none lost.
#[test]
fn a_slow_app_holds_back_no_hook_event_and_keeps_no_slot() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-slow");
    let work = Folder::new("work-slow");
    let sid = "hooks-slow-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    // From here the app reads nothing, and the program writes nothing more.
    app.wait_text("FAKE-CLI READY");

    // 20 tool events of about 40 KiB, each on a connection of its own as a
    // hook mode posts it: more than any system buffers for a connection that
    // does not read, so the pump is soon held writing to the app.
    for n in 1..=20 {
        let (taken, took) = post_alone(&held.0, big_event(2, n, 40));
        assert_eq!((t_of(&taken), num(&taken, "seq")), ("hook.taken", Some(n)), "{}", taken.to_json());
        assert!(took < ANSWERED, "event {n} was answered after {took:?}, behind an app that does not read");
    }
    let stalled = Instant::now();

    // A main agent's Stop, run as Claude Code runs it: answered inside its 2 s.
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());

    // None of those 21 connections is still counted: beside the app, 15
    // more are let in, as many as a holder serves.
    let idle: Vec<Client> = (0..15).map(|_| admitted(&held.0)).collect();
    drop(idle);

    // The app took no event in 5 s: the holder cut it. What it had read
    // came in order from 1.
    let cut_by = stalled + transport::WRITE_TIMEOUT + Duration::from_secs(1);
    std::thread::sleep(cut_by.saturating_duration_since(Instant::now()));
    assert!(app.closed(), "the holder kept an app that took no hook event in 5 s");
    let first = event_seqs(&app.got);
    assert_eq!(first, (1..=first.len() as u64).collect::<Vec<u64>>(), "{first:?}");
    assert!(first.len() < 21, "an app that read nothing was sent every event: {first:?}");

    // The rest waited for the next attach: from the one the cut stopped (or
    // the next), in order, the Stop last.
    let mut again = App::connect(&held.0, &ACK_CAPS);
    attach_whole(&mut again);
    let mut rest: Vec<Value> = Vec::new();
    while rest.last().and_then(|m| num(m, "seq")) != Some(21) {
        rest.extend(again.events(1));
    }
    let rest_seqs = event_seqs(&rest);
    let from = rest_seqs[0];
    assert!(from >= 1 && from <= first.len() as u64 + 1, "a hole between {first:?} and {rest_seqs:?}");
    assert_eq!(rest_seqs, (from..=21).collect::<Vec<u64>>());
    assert_eq!(rest.last().and_then(|m| m.get("kind")).and_then(Value::as_str), Some("Stop"));
    end(&held.0);
}

/// While the app is slow the hook queue keeps its bounds (2 MiB here), the
/// oldest dropped, the one the pump is writing among them: an event that
/// was written whole is not counted lost, and each event after a gap says
/// how wide it is.
#[test]
fn while_the_app_is_slow_the_queue_keeps_its_bound_and_the_next_event_says_how_many_were_lost() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-bound");
    let work = Folder::new("work-bound");
    let sid = "hooks-bound-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    app.wait_text("FAKE-CLI READY");

    // 48 events of about 60 KiB, near 3 MiB, while the app reads nothing:
    // the queue keeps about 34. Each is answered at once.
    let mut poster = App::connect(&held.0, &ACK_CAPS);
    for n in 1..=48 {
        let id = poster.id();
        let started = Instant::now();
        let taken = poster.call(big_event(id, n, 60));
        assert_eq!((t_of(&taken), num(&taken, "seq")), ("hook.taken", Some(n)), "{}", taken.to_json());
        assert!(started.elapsed() < ANSWERED, "event {n} was answered after {:?}", started.elapsed());
    }

    // The app reads again, inside the 5 s: every event comes whole and in
    // order, to the newest, and each one after a gap carries it as `lost`.
    let mut seen: Vec<(u64, u64)> = Vec::new();
    while seen.last().map(|(seq, _)| *seq) != Some(48) {
        let event = app.events(1).remove(0);
        let seq = num(&event, "seq").expect("a seq");
        assert_eq!(event.get("payload").and_then(|p| num(p, "n")), Some(seq), "event {seq} is not whole");
        seen.push((seq, num(&event, "lost").unwrap_or(0)));
    }
    let mut last = 0;
    let mut lost = 0;
    for (seq, said) in &seen {
        assert!(*seq > last, "{seq} after {last}: {seen:?}");
        assert_eq!(*said, *seq - last - 1, "event {seq} after {last}: {seen:?}");
        lost += *said;
        last = *seq;
    }
    // The bound held: about 2 MiB of these waited at most, so some were lost.
    assert!(lost > 0, "nothing was lost: {seen:?}");
    assert_eq!(seen.len() as u64 + lost, 48, "{seen:?}");
    end(&held.0);
}

/// Events go out in `seq` order, one writer, across a replacement and a
/// detach: none comes inside an attach's reply and replay, none after a
/// connection's last word (`replaced`, `term.detached`), and none twice.
#[test]
fn hook_events_keep_their_order_across_a_replacement_and_a_detach_and_never_follow_a_last_word() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-turns");
    let work = Folder::new("work-turns");
    let sid = "hooks-turns-01";
    let held = Held(hold(&store_dir, sid));
    let mut first = App::connect(&held.0, &ACK_CAPS);
    launch(&mut first, &work);
    attach(&mut first);
    first.wait_text("FAKE-CLI READY");
    // The first app reads on a thread of its own until its connection ends.
    let first_reads = std::thread::spawn(move || {
        let closed = first.closed();
        (closed, first.got)
    });
    let mut poster = App::connect(&held.0, &ACK_CAPS);
    for n in 1..=100 {
        assert_eq!(post(&mut poster, n), n);
    }

    // A second connection takes the terminal while the pump may still be
    // writing to the first.
    let mut second = App::connect(&held.0, &ACK_CAPS);
    attach_whole(&mut second);
    let (closed, got) = first_reads.join().expect("the first app's reader");
    assert!(closed, "the holder kept a replaced connection open");
    let last_word = got.last().expect("the first app was told it was replaced");
    assert_eq!((t_of(last_word), last_word.get("code").and_then(Value::as_str)), ("error", Some("replaced")), "{}", texts(&got).join(" "));
    let to_first = event_seqs(&got);

    // Then it detaches while events come.
    for n in 101..=160 {
        assert_eq!(post(&mut poster, n), n);
    }
    let id = second.id();
    let detached = second.call(msg("term.detach", id, vec![]));
    assert_eq!(t_of(&detached), "term.detached", "{}", detached.to_json());
    let to_second = event_seqs(&std::mem::take(&mut second.got));
    assert!(second.closed(), "the holder kept a detached connection open");
    assert!(second.got.iter().all(|m| t_of(m) != "event"), "a hook event after term.detached: {:?}", texts(&second.got));

    // What came meanwhile waits for the third.
    for n in 161..=200 {
        assert_eq!(post(&mut poster, n), n);
    }
    let mut third = App::connect(&held.0, &ACK_CAPS);
    attach_whole(&mut third);
    let mut rest: Vec<Value> = Vec::new();
    while rest.last().and_then(|m| num(m, "seq")) != Some(200) {
        rest.extend(third.events(1));
    }
    let all: Vec<u64> = to_first.iter().chain(&to_second).chain(&event_seqs(&rest)).copied().collect();
    assert_eq!(all, (1..=200).collect::<Vec<u64>>(), "first {to_first:?}, second {to_second:?}");
    end(&held.0);
}

/// A hook mode turned away at the door (`busy`) tries again inside its 2 s:
/// once a slot frees, its event is taken (2.1.3-beta.31).
#[test]
fn a_hook_run_turned_away_at_the_door_tries_again_and_its_event_is_taken() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-door");
    let work = Folder::new("work-door");
    let sid = "hooks-door-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    // The app and 15 more: the holder lets no other in.
    let mut idle: Vec<Client> = (0..15).map(|_| admitted(&held.0)).collect();
    let store_arg = store_dir.arg();
    let stop = event_input("Stop", "");
    let run = std::thread::spawn(move || hook_run(&["--store", &store_arg, "--session", sid], stop.as_bytes()));
    // A slot frees while the hook mode is being turned away.
    std::thread::sleep(Duration::from_millis(600));
    drop(idle.pop());
    let ran = run.join().expect("the hook run");
    assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());
    let event = app.events(1).remove(0);
    assert_eq!((num(&event, "seq"), event.get("kind").and_then(Value::as_str)), (Some(1), Some("Stop")), "{}", event.to_json());
    drop(idle);
    end(&held.0);
}

/// The session's inbox (2.1.3-beta.31, plan steps L13.2 and L13.3): a launch
/// asks for it with `true` alone. The holder offers `inbox` last (from
/// helper 0.3.0 just before `health`, the holder's own report, and from
/// helper 0.4.0 `usage` after that); to a
/// connection that did not ack it (an app from before), each of its frames
/// is a type the connection does not allow: `unknown-type`, and the
/// connection closes.
#[test]
fn a_launch_asks_for_the_inbox_and_a_connection_that_did_not_ack_it_sends_none_of_its_frames() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-inbox");
    let work = Folder::new("work-inbox");
    let sid = "hooks-inbox-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    let caps: Vec<&str> = app.client.hello.caps.iter().map(String::as_str).collect();
    assert_eq!(caps[caps.len().saturating_sub(8)..].to_vec(), vec!["inbox", "health", "usage", "limits", "hook-http", "reading", "conversation", "usual-end"], "{caps:?}");
    for bad in [Value::uint(1), Value::Bool(false), Value::str("true"), Value::Null] {
        let refused = launch_answer(&mut app, &work, vec![("inbox", bad.clone())]);
        assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str)), ("error", Some("bad-field")), "inbox {}: {}", bad.to_json(), refused.to_json());
    }
    let launched = launch_answer(&mut app, &work, vec![("inbox", Value::Bool(true))]);
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    attach(&mut app);
    app.wait_text("FAKE-CLI READY");

    let frames = [
        msg("inbox.put", 100, vec![("key", Value::str("c1:R1")), ("line", Value::str("Review R1"))]),
        msg("inbox.take", 100, vec![("keys", Value::strs(&["c1:R1"]))]),
        msg("inbox.list", 100, vec![]),
    ];
    for frame in frames {
        let mut other = App::connect(&held.0, &ACK_CAPS);
        other.client.send(frame.clone()).expect("send");
        let refused = other.next(WAIT).expect("an answer");
        assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str)), ("error", Some("unknown-type")), "{}: {}", frame.to_json(), refused.to_json());
        assert!(other.closed(), "the holder kept a connection that sent {}", frame.to_json());
    }
    // The attached app itself, which did not ack `inbox` either.
    app.client.send(msg("inbox.list", 200, vec![])).expect("send");
    let refused = app.next(WAIT).expect("an answer");
    assert_eq!(refused.get("code").and_then(Value::as_str), Some("unknown-type"), "{}", refused.to_json());
    assert!(app.closed(), "the holder kept the app after an inbox frame it did not ack");
    end(&held.0);
}

/// What the app's connection acks in the tests of the hand-over
/// (2.1.3-beta.31, plan step L13.3): `local`, `hooks` and `inbox`.
const APP_INBOX: [&str; 4] = ["core", "local", "hooks", "inbox"];

/// A holder for `sid` whose launch asked for the inbox, with its app
/// connection attached, `inbox` acked, and the program ready.
fn inbox_session(store_dir: &Folder, work: &Folder, sid: &str) -> (Held, App) {
    let held = Held(hold(store_dir, sid));
    let mut app = App::connect(&held.0, &APP_INBOX);
    let launched = launch_answer(&mut app, work, vec![("inbox", Value::Bool(true))]);
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    attach(&mut app);
    app.wait_text("FAKE-CLI READY");
    (held, app)
}

/// Give the holder one item from `app`: the answer.
fn put(app: &mut App, key: &str, line: &str) -> Value {
    let id = app.id();
    app.call(msg("inbox.put", id, vec![("key", Value::str(key)), ("line", Value::str(line))]))
}

/// Take `keys` back from the holder: each key and what it was.
fn take(app: &mut App, keys: &[&str]) -> Vec<(String, String)> {
    let id = app.id();
    let took = app.call(msg("inbox.take", id, vec![("keys", Value::strs(keys))]));
    assert_eq!(t_of(&took), "inbox.took", "{}", took.to_json());
    let items = took.get("items").and_then(Value::as_array).expect("items");
    items.iter().map(|i| (i.get("key").and_then(Value::as_str).expect("key").to_string(), i.get("was").and_then(Value::as_str).expect("was").to_string())).collect()
}

/// The items of an `inbox.state`: key, state and offer count each.
fn items_of(state: &Value) -> Vec<(String, String, u64)> {
    let items = state.get("items").and_then(Value::as_array).expect("items");
    items
        .iter()
        .map(|i| (i.get("key").and_then(Value::as_str).expect("key").to_string(), i.get("state").and_then(Value::as_str).expect("state").to_string(), num(i, "offers").expect("offers")))
        .collect()
}

/// The holder's list, as `app` asks for it.
fn listed(app: &mut App) -> Vec<(String, String, u64)> {
    let id = app.id();
    let state = app.call(msg("inbox.list", id, vec![]));
    assert_eq!(t_of(&state), "inbox.state", "{}", state.to_json());
    items_of(&state)
}

fn item(key: &str, state: &str, offers: u64) -> (String, String, u64) {
    (key.to_string(), state.to_string(), offers)
}

/// An `inbox.state` the holder wrote on its own (no `re`).
fn is_told(m: &Value) -> bool {
    t_of(m) == "inbox.state" && m.get("re").is_none()
}

/// The `inbox.state` messages the holder wrote to `app` on its own: read
/// until one has come (up to `WAIT`), then until nothing more comes for a
/// second. Every other message is kept for `next`.
fn told(app: &mut App) -> Vec<Value> {
    let mut states: Vec<Value> = Vec::new();
    let mut kept: Vec<Value> = Vec::new();
    for m in std::mem::take(&mut app.got) {
        if is_told(&m) {
            states.push(m);
        } else {
            kept.push(m);
        }
    }
    let until = Instant::now() + WAIT;
    loop {
        let by = if states.is_empty() { until } else { Instant::now() + Duration::from_secs(1) };
        match app.read(by) {
            Some(m) if is_told(&m) => states.push(m),
            Some(m) => kept.push(m),
            None => break,
        }
    }
    app.got = kept;
    states
}

/// A hook mode's connection made by hand, acked with `caps`: it posts one
/// `kind` event (its payload `hook_event_name` and `more`) and reads the
/// reply. The connection, still open, and the reply.
fn ask(rec: &Record, caps: &[&str], kind: &str, more: Vec<(&str, Value)>) -> (Client, Value) {
    let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
    client.send(hello::ack_message(1, caps)).expect("ack the hello");
    let mut members = vec![("hook_event_name", Value::str(kind))];
    members.extend(more);
    client.send(msg("hook.event", 2, vec![("kind", Value::str(kind)), ("payload", Value::obj(members))])).expect("send the event");
    loop {
        match client.recv(WAIT) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => return (client, v),
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => panic!("no answer to the {kind} event"),
        }
    }
}

/// The keys a reply offers, oldest first; none when it has no `offer`.
fn offered(reply: &Value) -> Vec<String> {
    match reply.get("offer").and_then(Value::as_array) {
        Some(items) => items.iter().map(|i| i.get("key").and_then(Value::as_str).expect("key").to_string()).collect(),
        None => Vec::new(),
    }
}

/// The hand-over (2.1.3-beta.31, plan step L13.3): the main
/// agent's Stop in a session that asked for the inbox is answered with the
/// held items. The hook mode prints one JSON object that blocks the stop
/// with their lines as its reason, says it printed them, and exits 0 inside
/// its 2 s; each is then handed, and the app is told once, by the pump. A
/// prompt is answered the same way, with the lines as added context, and a
/// handed item is never offered again.
#[test]
fn the_main_agents_stop_and_prompt_are_handed_the_held_decisions_and_the_app_is_told_once() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-hand");
    let work = Folder::new("work-hand");
    let (held, mut app) = inbox_session(&store_dir, &work, "hooks-inbox-02");
    let sid = "hooks-inbox-02";
    for (key, line) in [("c1:R1", "Review R1: 2 notes, canvas_review c1 R1"), ("c1:v2:approved", "Approved v2 on c1 \"as is\"")] {
        let state = put(&mut app, key, line);
        assert_eq!(t_of(&state), "inbox.state", "{}", state.to_json());
    }
    assert_eq!(listed(&mut app), vec![item("c1:R1", "held", 0), item("c1:v2:approved", "held", 0)]);

    let ran = hook_to(&store_dir, sid, event_input("Stop", ",\"stop_hook_active\":false").as_bytes());
    assert_eq!((ran.code, ran.stderr.is_empty()), (Some(0), true), "{}", ran.say());
    assert!(ran.took < HOOK_BOUND, "{}", ran.say());
    assert_eq!(String::from_utf8_lossy(&ran.stdout), "{\"decision\":\"block\",\"reason\":\"Review R1: 2 notes, canvas_review c1 R1\\nApproved v2 on c1 \\\"as is\\\"\"}\n", "{}", ran.say());
    let printed = json::parse(String::from_utf8_lossy(&ran.stdout).trim_end().as_bytes()).expect("one JSON object");
    assert_eq!(printed.get("reason").and_then(Value::as_str), Some("Review R1: 2 notes, canvas_review c1 R1\nApproved v2 on c1 \"as is\""));

    // Told once, by the pump: both handed. The Stop came as an event too.
    let states = told(&mut app);
    assert_eq!(states.len(), 1, "{}", texts(&states).join(" "));
    assert_eq!(items_of(&states[0]), vec![item("c1:R1", "handed", 1), item("c1:v2:approved", "handed", 1)]);
    let event = app.events(1).remove(0);
    assert_eq!(event.get("kind").and_then(Value::as_str), Some("Stop"), "{}", event.to_json());
    assert_eq!(listed(&mut app), vec![item("c1:R1", "handed", 1), item("c1:v2:approved", "handed", 1)]);

    // A put of a handed key leaves it handed; a new one is offered at the
    // next prompt, as added context, alone.
    put(&mut app, "c1:R1", "Review R1 again");
    put(&mut app, "c2:R1", "Review R1 on c2: rejected, 1 note");
    let ran = hook_to(&store_dir, sid, event_input("UserPromptSubmit", ",\"prompt\":\"go on\"").as_bytes());
    assert_eq!((ran.code, ran.stderr.is_empty()), (Some(0), true), "{}", ran.say());
    assert!(ran.took < HOOK_BOUND, "{}", ran.say());
    assert_eq!(
        String::from_utf8_lossy(&ran.stdout),
        "{\"hookSpecificOutput\":{\"hookEventName\":\"UserPromptSubmit\",\"additionalContext\":\"Review R1 on c2: rejected, 1 note\"}}\n",
        "{}",
        ran.say()
    );
    let states = told(&mut app);
    assert_eq!(states.len(), 1, "{}", texts(&states).join(" "));
    assert_eq!(items_of(&states[0]), vec![item("c1:R1", "handed", 1), item("c1:v2:approved", "handed", 1), item("c2:R1", "handed", 1)]);

    // Nothing is held now: the next Stop prints nothing.
    let ran = hook_to(&store_dir, sid, event_input("Stop", ",\"stop_hook_active\":true").as_bytes());
    assert!(ran.quiet(), "{}", ran.say());

    // The app takes each back: handed, so the holder forgets them.
    assert_eq!(take(&mut app, &["c1:R1", "c1:v2:approved", "c2:R1"]), vec![("c1:R1".to_string(), "handed".to_string()), ("c1:v2:approved".to_string(), "handed".to_string()), ("c2:R1".to_string(), "handed".to_string())]);
    assert_eq!(listed(&mut app), Vec::<(String, String, u64)>::new());
    end(&held.0);
}

/// Only the main agent's Stop or prompt, from a hook mode that acked
/// `inbox`, in a session that asked for the inbox, is offered anything: not
/// an event that names an `agent_id`, not a tool event, not a hook mode
/// that did not ack `inbox` (an older one, which sees the reply it always
/// did), and nothing in a session whose launch did not ask.
#[test]
fn an_agents_stop_an_older_hook_mode_and_a_session_without_the_inbox_are_offered_nothing() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-none");
    let work = Folder::new("work-none");
    let (held, mut app) = inbox_session(&store_dir, &work, "hooks-inbox-03");
    let sid = "hooks-inbox-03";
    put(&mut app, "k1", "a decision");
    for input in [event_input("Stop", ",\"agent_id\":\"a1b2c3\",\"agent_type\":\"general-purpose\""), event_input("UserPromptSubmit", ",\"prompt\":\"x\",\"agent_id\":\"a1\""), event_input("PreToolUse", ",\"tool_name\":\"Bash\"")] {
        let ran = hook_to(&store_dir, sid, input.as_bytes());
        assert!(ran.quiet() && ran.took < HOOK_BOUND, "{input}: {}", ran.say());
    }
    // An older hook mode: its ack has no `inbox`, and its reply is the one
    // it always read.
    let (older, reply) = ask(&held.0, &ACK_CAPS, "Stop", vec![]);
    drop(older);
    assert_eq!(reply.keys(), Some(vec!["t", "re", "seq"]), "{}", reply.to_json());
    // A hook mode that acked `inbox` but sent a subagent's Stop.
    let (agent, reply) = ask(&held.0, &INBOX_ACK_CAPS, "Stop", vec![("agent_id", Value::str("a9"))]);
    drop(agent);
    assert_eq!(offered(&reply), Vec::<String>::new(), "{}", reply.to_json());
    assert_eq!(listed(&mut app), vec![item("k1", "held", 0)]);
    end(&held.0);

    // A session whose launch did not ask: a put is refused, and a Stop
    // prints nothing.
    let store_dir = Folder::new("store-none-2");
    let work = Folder::new("work-none-2");
    let sid = "hooks-inbox-04";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &APP_INBOX);
    launch(&mut app, &work);
    attach(&mut app);
    app.wait_text("FAKE-CLI READY");
    let refused = put(&mut app, "k1", "a decision");
    assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str)), ("error", Some("bad-field")), "{}", refused.to_json());
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());
    let (plain, reply) = ask(&held.0, &INBOX_ACK_CAPS, "Stop", vec![]);
    drop(plain);
    assert_eq!(reply.keys(), Some(vec!["t", "re", "seq"]), "{}", reply.to_json());
    end(&held.0);
}

/// An offer is open on one connection at a time: another event is offered
/// nothing of it. A connection that ends without saying it printed puts the
/// items back to held, one offer counted, and the app is told once, by the
/// pump. After three offers an item waits for the app. A printed word from
/// a connection that was offered nothing changes nothing, and one that
/// breaks its rule is refused `bad-field` and the connection stays.
#[test]
fn an_offer_left_unprinted_comes_back_counted_one_is_open_at_a_time_and_three_is_the_most() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-back");
    let work = Folder::new("work-back");
    let (held, mut app) = inbox_session(&store_dir, &work, "hooks-inbox-05");
    let sid = "hooks-inbox-05";
    put(&mut app, "k1", "a decision");

    let (first, reply) = ask(&held.0, &INBOX_ACK_CAPS, "Stop", vec![]);
    assert_eq!(offered(&reply), vec!["k1".to_string()], "{}", reply.to_json());
    let (second, reply) = ask(&held.0, &INBOX_ACK_CAPS, "UserPromptSubmit", vec![("prompt", Value::str("x"))]);
    assert_eq!(offered(&reply), Vec::<String>::new(), "an item whose offer is open was offered again: {}", reply.to_json());
    drop(second);
    assert_eq!(listed(&mut app), vec![item("k1", "offered", 1)]);
    // The app's take of an offered item leaves it where it is.
    assert_eq!(take(&mut app, &["k1"]), vec![("k1".to_string(), "offered".to_string())]);
    assert_eq!(listed(&mut app), vec![item("k1", "offered", 1)]);

    // The first ends with no printed word: back to held, told once.
    drop(first);
    let states = told(&mut app);
    assert_eq!(states.len(), 1, "{}", texts(&states).join(" "));
    assert_eq!(items_of(&states[0]), vec![item("k1", "held", 1)]);

    // Two more offers that come back: three in all.
    for n in 2..=3 {
        let (conn, reply) = ask(&held.0, &INBOX_ACK_CAPS, "Stop", vec![]);
        assert_eq!(offered(&reply), vec!["k1".to_string()], "offer {n}: {}", reply.to_json());
        drop(conn);
        let states = told(&mut app);
        assert_eq!(states.len(), 1, "{}", texts(&states).join(" "));
        assert_eq!(items_of(&states[0]), vec![item("k1", "held", n)]);
    }
    // A fourth is not made: the item waits for the app, and a hook run
    // prints nothing.
    let (conn, reply) = ask(&held.0, &INBOX_ACK_CAPS, "Stop", vec![]);
    drop(conn);
    assert_eq!(offered(&reply), Vec::<String>::new(), "{}", reply.to_json());
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert!(ran.quiet(), "{}", ran.say());
    assert_eq!(listed(&mut app), vec![item("k1", "held", 3)]);

    // A printed word from a connection offered nothing: no answer and no
    // change. One that breaks its rule: `bad-field`, no `re`, and the
    // connection stays.
    let mut stranger = Client::to_record(&held.0, WAIT).expect("connect to the holder and read its hello");
    stranger.send(hello::ack_message(1, &INBOX_ACK_CAPS)).expect("ack the hello");
    stranger.send(Value::obj(vec![("t", Value::str("inbox.printed")), ("keys", Value::strs(&["k1"]))])).expect("send");
    stranger.send(Value::obj(vec![("t", Value::str("inbox.printed")), ("keys", Value::strs(&[]))])).expect("send");
    let refused = match stranger.recv(WAIT) {
        Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => v,
        other => panic!("no answer to a printed word that breaks its rule: {other:?}"),
    };
    assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str), refused.get("re")), ("error", Some("bad-field"), None), "{}", refused.to_json());
    stranger.send(msg("ping", 4, vec![])).expect("the connection stays");
    let pong = match stranger.recv(WAIT) {
        Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => v,
        other => panic!("the holder closed a connection after one bad-field: {other:?}"),
    };
    assert_eq!(num(&pong, "re"), Some(4), "{}", pong.to_json());
    drop(stranger);
    assert_eq!(listed(&mut app), vec![item("k1", "held", 3)]);
    end(&held.0);
}

/// The review's case with the inbox (plan section 5, L13.3): with the app
/// connection not reading and 20 tool events posted, the main agent's Stop
/// still gets its offer, and the hook mode prints and exits inside its 2 s.
/// The item is handed, and the next attach's list says so.
#[test]
fn a_slow_app_does_not_keep_the_main_agents_stop_from_its_offer() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-slow-hand");
    let work = Folder::new("work-slow-hand");
    let (held, mut app) = inbox_session(&store_dir, &work, "hooks-inbox-06");
    let sid = "hooks-inbox-06";
    put(&mut app, "c1:R2", "Review R2 on c1: rejected, 3 notes");
    // From here the app reads nothing.
    for n in 1..=20 {
        let (taken, took) = post_alone(&held.0, big_event(2, n, 40));
        assert_eq!((t_of(&taken), num(&taken, "seq")), ("hook.taken", Some(n)), "{}", taken.to_json());
        assert!(took < ANSWERED, "event {n} was answered after {took:?}, behind an app that does not read");
    }
    let stalled = Instant::now();
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert_eq!((ran.code, ran.stderr.is_empty()), (Some(0), true), "{}", ran.say());
    assert!(ran.took < HOOK_BOUND, "{}", ran.say());
    assert_eq!(String::from_utf8_lossy(&ran.stdout), "{\"decision\":\"block\",\"reason\":\"Review R2 on c1: rejected, 3 notes\"}\n", "{}", ran.say());

    // The holder cuts the app that took nothing in 5 s; the next attach
    // reads the list: handed.
    let cut_by = stalled + transport::WRITE_TIMEOUT + Duration::from_secs(1);
    std::thread::sleep(cut_by.saturating_duration_since(Instant::now()));
    assert!(app.closed(), "the holder kept an app that took no hook event in 5 s");
    let mut again = App::connect(&held.0, &APP_INBOX);
    attach_whole(&mut again);
    assert_eq!(listed(&mut again), vec![item("c1:R2", "handed", 1)]);
    end(&held.0);
}

/// The next JSON message on `client`, the answer to `what`.
fn next_json(client: &mut Client, what: &str) -> Value {
    loop {
        match client.recv(WAIT) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => return v,
            Ok(Some(_)) => {}
            other => panic!("no answer to {what}: {other:?}"),
        }
    }
}

/// The main agent's `Stop` on `client`, a connection the holder let in,
/// its hello acked: the reply.
fn stop_on(client: &mut Client) -> Value {
    let payload = Value::obj(vec![("hook_event_name", Value::str("Stop"))]);
    client.send(msg("hook.event", 2, vec![("kind", Value::str("Stop")), ("payload", payload)])).expect("send the Stop");
    next_json(client, "the Stop")
}

/// The app hears of each change of the inbox in the order it was made
/// (2.1.3-beta.31, plan D6): the holder answers the app's inbox frames under
/// the app connection's gate, as its hook pump writes `inbox.state` and the
/// events, so no word the pump read before an answer can follow it. A take
/// that comes while the pump is held writing to a slow app waits for that
/// write: the main agent's Stop, which comes meanwhile, is still offered
/// the item, and the take's answer, once the app reads again, says it was
/// offered. The hook mode then goes without printing, and the app is told
/// that the item is held again.
#[test]
fn an_inbox_frame_waits_for_the_pumps_write_so_the_app_hears_of_each_change_in_order() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-gate");
    let work = Folder::new("work-gate");
    let (held, mut app) = inbox_session(&store_dir, &work, "hooks-inbox-08");
    put(&mut app, "k1", "a decision");
    // From here the app reads nothing: the pump is soon held writing to it.
    for n in 1..=20 {
        let (taken, took) = post_alone(&held.0, big_event(2, n, 40));
        assert_eq!((t_of(&taken), num(&taken, "seq")), ("hook.taken", Some(n)), "{}", taken.to_json());
        assert!(took < ANSWERED, "event {n} was answered after {took:?}, behind an app that does not read");
    }
    let take_id = app.id();
    app.client.send(msg("inbox.take", take_id, vec![("keys", Value::strs(&["k1"]))])).expect("send the take");
    // The holder reads the take while this connection is let in (300 ms).
    let mut hook = admitted(&held.0);
    hook.send(hello::ack_message(1, &INBOX_ACK_CAPS)).expect("ack the hello");
    let reply = stop_on(&mut hook);
    assert_eq!(offered(&reply), vec!["k1".to_string()], "the take changed the inbox while the pump was writing to the app: {}", reply.to_json());

    // The app reads again: the take's answer says k1 was offered, and no
    // word of the inbox came before it.
    let until = Instant::now() + WAIT;
    let took = loop {
        let m = app.read(until).unwrap_or_else(|| panic!("no answer to the take; got {:?}", texts(&app.got)));
        if num(&m, "re") == Some(take_id) {
            break m;
        }
        app.got.push(m);
    };
    assert_eq!(t_of(&took), "inbox.took", "{}", took.to_json());
    let items = took.get("items").and_then(Value::as_array).expect("items");
    let was: Vec<(&str, &str)> = items.iter().map(|i| (i.get("key").and_then(Value::as_str).expect("key"), i.get("was").and_then(Value::as_str).expect("was"))).collect();
    assert_eq!(was, vec![("k1", "offered")], "{}", took.to_json());
    assert!(!app.got.iter().any(is_told), "{:?}", texts(&app.got));

    // The hook mode goes without printing: held again, and the app is told.
    drop(hook);
    let states = told(&mut app);
    assert_eq!(states.len(), 1, "{}", texts(&states).join(" "));
    assert_eq!(items_of(&states[0]), vec![item("k1", "held", 1)]);
    assert_eq!(listed(&mut app), vec![item("k1", "held", 1)]);
    end(&held.0);
}

/// Only the connection attached to the terminal uses the session's inbox
/// (2.1.3-beta.31, plan step L13.2): another connection that acked `inbox`
/// beside `local`, as a hook mode does, is answered `not-connected` for each
/// of the app's three frames, keeps its connection, and changes nothing.
#[test]
fn only_the_attached_app_uses_the_inbox_and_another_connection_is_not_connected() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-attached");
    let work = Folder::new("work-attached");
    let (held, mut app) = inbox_session(&store_dir, &work, "hooks-inbox-07");
    put(&mut app, "k1", "a decision");

    let mut other = admitted(&held.0);
    other.send(hello::ack_message(1, &INBOX_ACK_CAPS)).expect("ack the hello");
    let frames = [
        msg("inbox.put", 2, vec![("key", Value::str("k2")), ("line", Value::str("another decision"))]),
        msg("inbox.take", 4, vec![("keys", Value::strs(&["k1"]))]),
        msg("inbox.list", 6, vec![]),
    ];
    for frame in frames {
        other.send(frame.clone()).expect("send");
        let refused = next_json(&mut other, &frame.to_json());
        assert_eq!(
            (t_of(&refused), refused.get("code").and_then(Value::as_str), num(&refused, "re")),
            ("error", Some("not-connected"), num(&frame, "id")),
            "{}: {}",
            frame.to_json(),
            refused.to_json()
        );
    }
    other.send(msg("ping", 8, vec![])).expect("the connection stays");
    let pong = next_json(&mut other, "a ping");
    assert_eq!((t_of(&pong), num(&pong, "re")), ("pong", Some(8)), "{}", pong.to_json());
    drop(other);
    assert_eq!(listed(&mut app), vec![item("k1", "held", 0)]);
    end(&held.0);
}

/// A put of a new key into an inbox that holds 32 items is `busy`, with its
/// `re` (2.1.3-beta.31, plan step L13.2), and the connection stays: a put of
/// a key the holder has is still answered with the whole list.
#[test]
fn a_new_key_into_a_full_inbox_is_busy_and_the_connection_stays() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-full");
    let work = Folder::new("work-full");
    let (held, mut app) = inbox_session(&store_dir, &work, "hooks-inbox-09");
    for n in 1..=32 {
        let state = put(&mut app, &format!("k{n}"), "a decision");
        assert_eq!(t_of(&state), "inbox.state", "{}", state.to_json());
    }
    let id = app.id();
    let refused = app.call(msg("inbox.put", id, vec![("key", Value::str("k33")), ("line", Value::str("one too many"))]));
    assert_eq!((t_of(&refused), refused.get("code").and_then(Value::as_str), num(&refused, "re")), ("error", Some("busy"), Some(id)), "{}", refused.to_json());
    let state = put(&mut app, "k1", "a decision");
    assert_eq!(t_of(&state), "inbox.state", "the connection did not stay after busy: {}", state.to_json());
    let items = items_of(&state);
    assert_eq!((items.len(), items.first().cloned(), items.last().cloned()), (32, Some(item("k1", "held", 0)), Some(item("k32", "held", 0))), "{}", state.to_json());
    end(&held.0);
}

/// A stand-in holder on a real endpoint, with a record in `store_dir`: it
/// offers what a holder of this version offers, reads the hook mode's ack
/// and event, and answers `hook.taken` with `offer`, `after` the
/// connection came. It hands on the bytes it read after its answer, until
/// the hook mode went.
fn stand_in_offering(store_dir: &Folder, sid: &str, offer: Value, after: Duration) -> mpsc::Receiver<Vec<u8>> {
    let listener = Listener::bind(sid).expect("listen");
    store::prepare(&store_dir.0).expect("a store");
    store::write(&store_dir.0, &record(sid, listener.endpoint())).expect("a record");
    let h = Hello { nonce: NONCE, helper_version: "0.1.0", sha256: None, os: std::env::consts::OS, arch: std::env::consts::ARCH, caps: &HOLDER_CAPS[..], sid, state: "live" };
    let line = hello::hello_line(&h).expect("a hello line");
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut read: Vec<u8> = Vec::new();
        if let Ok(mut s) = listener.accept() {
            let came = Instant::now();
            let _ = s.write_all(format!("{line}\n").as_bytes());
            let _ = s.flush();
            let _ = s.set_read_timeout(Some(WAIT));
            let ack_and_event = (0..2).all(|_| matches!(frame::read_frame(&mut s, Direction::AppToHelper), Ok(Some(_))));
            if ack_and_event {
                std::thread::sleep((came + after).saturating_duration_since(Instant::now()));
                let reply = Value::obj(vec![("t", Value::str("hook.taken")), ("re", Value::uint(2)), ("seq", Value::uint(1)), ("offer", offer)]);
                let bytes = frame::encode(&Frame::json(0, reply), Direction::HelperToApp).expect("a frame");
                let _ = s.write_all(&bytes);
                let _ = s.flush();
                let mut buf = [0u8; 4096];
                loop {
                    match s.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => read.extend_from_slice(&buf[..n]),
                    }
                }
            }
        }
        let _ = tx.send(read);
    });
    rx
}

/// How long after its connection came a stand-in answers the hook mode's
/// Stop when the answer should come too late to print: at most 220 ms of
/// the hook mode's 2 s are then left, under `hook::PRINT_MARGIN`.
const LATE: Duration = Duration::from_millis(1780);

/// The hook mode prints an offer only with time left to say it printed it
/// (2.1.3-beta.31): a reply that comes with too little of its 2 s left is
/// not printed, and no printed word is sent, so the holder holds the items
/// again once the connection ends and offers them at a later Stop or prompt,
/// rather than hand over a print it may never hear of. The same reply in
/// good time is printed, then said to be.
#[test]
fn a_hook_mode_prints_an_offer_only_with_time_left_to_say_it_printed_it() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-margin");
    let offer = Value::Arr(vec![Value::obj(vec![("key", Value::str("k1")), ("line", Value::str("a decision"))])]);

    let sid = "hooks-margin-01";
    let read = stand_in_offering(&store_dir, sid, offer.clone(), Duration::ZERO);
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert_eq!((ran.code, ran.stderr.is_empty(), ran.took < HOOK_BOUND), (Some(0), true, true), "{}", ran.say());
    assert_eq!(String::from_utf8_lossy(&ran.stdout), "{\"decision\":\"block\",\"reason\":\"a decision\"}\n", "{}", ran.say());
    let after = read.recv_timeout(WAIT).expect("the stand-in saw the hook mode go");
    let printed = match frame::read_frame(&mut Cursor::new(&after[..]), Direction::AppToHelper) {
        Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => v,
        other => panic!("no printed word after the print: {other:?}"),
    };
    assert_eq!(printed.to_json(), "{\"t\":\"inbox.printed\",\"keys\":[\"k1\"]}");

    let sid = "hooks-margin-02";
    assert!(DEADLINE.saturating_sub(LATE) < PRINT_MARGIN, "a reply {:?} after the connection may still leave the margin", LATE);
    let read = stand_in_offering(&store_dir, sid, offer, LATE);
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert!(ran.quiet() && ran.took < HOOK_BOUND, "an offer that came with too little time left was printed: {}", ran.say());
    let after = read.recv_timeout(WAIT).expect("the stand-in saw the hook mode go");
    assert_eq!(after.len(), 0, "the hook mode said it printed an offer that came too late");
}

/// Post a `Notification` event numbered `n`, request `id`, on `client` (its
/// hello acked), saying it `spent` that many milliseconds when given: the
/// reply.
fn post_on(client: &mut Client, id: u64, n: u64, spent: Option<u64>) -> Value {
    let payload = Value::obj(vec![("hook_event_name", Value::str("Notification")), ("n", Value::uint(n))]);
    let mut more = vec![("kind", Value::str("Notification")), ("payload", payload)];
    if let Some(ms) = spent {
        more.push(("spent", Value::uint(ms)));
    }
    client.send(msg("hook.event", id, more)).expect("send the event");
    loop {
        match client.recv(WAIT) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) if num(&v, "re") == Some(id) => return v,
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => panic!("no answer to event {n}"),
        }
    }
}

/// The three numbers an event carries, as far as it carries them.
fn numbers(event: &Value) -> (Option<u64>, Option<u64>, Option<u64>) {
    (num(event, "spent"), num(event, "held"), num(event, "refused"))
}

/// The numbers (2.1.3-beta.31, plan step L13.4, fact F12): to
/// an app that acked `inbox`, an event whose hook mode said what it spent
/// carries that, how long the event waited in the holder (`held`), and how
/// many connections the door turned away since the holder last wrote an
/// event (`refused`). The real hook mode says what it spent; an event that
/// says nothing carries none of the three.
#[test]
fn an_app_that_acked_the_inbox_is_told_what_each_event_spent_how_long_it_waited_and_how_many_were_turned_away() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-numbers");
    let work = Folder::new("work-numbers");
    let sid = "hooks-numbers-01";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &APP_INBOX);
    let launched = launch_answer(&mut app, &work, vec![("inbox", Value::Bool(true))]);
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    // An event that waits for the app to attach says how long it waited.
    let mut hook = admitted(&held.0);
    hook.send(hello::ack_message(1, &INBOX_ACK_CAPS)).expect("ack the hello");
    let taken = post_on(&mut hook, 2, 1, Some(17));
    assert_eq!(t_of(&taken), "hook.taken", "{}", taken.to_json());
    std::thread::sleep(Duration::from_millis(400));
    attach(&mut app);
    let first = app.events(1).remove(0);
    let (spent, waited, refused) = numbers(&first);
    assert_eq!((num(&first, "seq"), spent, refused), (Some(1), Some(17), Some(0)), "{}", first.to_json());
    let waited = waited.expect("held");
    assert!((400..WAIT.as_millis() as u64).contains(&waited), "held {waited} ms: {}", first.to_json());

    // The real hook mode says what it spent, at most its deadline.
    let ran = hook_to(&store_dir, sid, event_input("Notification", "").as_bytes());
    assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());
    let real = app.events(1).remove(0);
    let (spent, waited, refused) = numbers(&real);
    assert!(spent.is_some_and(|ms| ms <= DEADLINE.as_millis() as u64), "{}", real.to_json());
    assert!(waited.is_some() && refused.is_some(), "{}", real.to_json());

    // The door turns three away: the next event written says so, and only it.
    let idle: Vec<Client> = (0..14).map(|_| admitted(&held.0)).collect();
    // Whatever the door met while the hook mode's connection was still
    // counted goes with this one.
    post_on(&mut hook, 4, 2, Some(5));
    assert!(numbers(&app.events(1).remove(0)).2.is_some());
    for k in 1..=3 {
        turned_away_at_the_door(&held.0, k);
    }
    post_on(&mut hook, 6, 3, Some(5));
    let told = app.events(1).remove(0);
    assert_eq!((numbers(&told).0, numbers(&told).2), (Some(5), Some(3)), "{}", told.to_json());
    post_on(&mut hook, 8, 4, Some(5));
    let again = app.events(1).remove(0);
    assert_eq!(numbers(&again).2, Some(0), "{}", again.to_json());

    // An event that says nothing spent (a hook mode from before) carries none,
    // and once it is written the count starts again all the same.
    for k in 4..=5 {
        turned_away_at_the_door(&held.0, k);
    }
    post_on(&mut hook, 10, 5, None);
    let plain = app.events(1).remove(0);
    assert_eq!((num(&plain, "seq"), numbers(&plain)), (Some(6), (None, None, None)), "{}", plain.to_json());
    post_on(&mut hook, 12, 6, Some(5));
    let after = app.events(1).remove(0);
    assert_eq!((num(&after, "seq"), numbers(&after).2), (Some(7), Some(0)), "{}", after.to_json());
    drop(idle);
    end(&held.0);
}

/// Connection `k` to a holder that serves 16 already: its hello, then
/// `error` `busy` with no `re`.
fn turned_away_at_the_door(rec: &Record, k: u64) {
    let mut away = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
    match away.recv(WAIT) {
        Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => {
            assert_eq!((t_of(&v), v.get("code").and_then(Value::as_str), v.get("re")), ("error", Some("busy"), None), "connection {k}: {}", v.to_json())
        }
        other => panic!("connection {k} was not turned away: {other:?}"),
    }
}

/// The numbers go only to an app that acked `inbox` (2.1.3-beta.31, plan
/// step L13.4): an app from before reads an event as it always did, whatever
/// its hook mode said.
#[test]
fn an_app_that_did_not_ack_the_inbox_is_sent_none_of_the_numbers() {
    let _serial = one_at_a_time();
    let store_dir = Folder::new("store-numbers-old");
    let work = Folder::new("work-numbers-old");
    let sid = "hooks-numbers-02";
    let held = Held(hold(&store_dir, sid));
    let mut app = App::connect(&held.0, &ACK_CAPS);
    launch(&mut app, &work);
    attach(&mut app);
    let mut hook = admitted(&held.0);
    hook.send(hello::ack_message(1, &INBOX_ACK_CAPS)).expect("ack the hello");
    let taken = post_on(&mut hook, 2, 1, Some(17));
    assert_eq!(t_of(&taken), "hook.taken", "{}", taken.to_json());
    let ran = hook_to(&store_dir, sid, event_input("Stop", "").as_bytes());
    assert!(ran.quiet() && ran.took < HOOK_BOUND, "{}", ran.say());
    for event in app.events(2) {
        assert_eq!(numbers(&event), (None, None, None), "{}", event.to_json());
        assert_eq!(event.keys(), Some(vec!["t", "seq", "kind", "payload"]), "{}", event.to_json());
    }
    end(&held.0);
}
