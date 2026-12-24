//! The holder's loopback port for a session's tool events (capability
//! `hook-http`, ADR-061; protocol section 15), against a real holder: the
//! holder is started with `hold --detach --hook-port`, a test connection
//! stands in for the app, and this file's own requests stand in for the
//! CLI's. The hook mode is run beside them where the two ways are compared.

use aicc_helper::client::Client;
use aicc_helper::frame::{Body, Frame};
use aicc_helper::hello;
use aicc_helper::hook::{SESSION_ENV, STORE_ENV};
use aicc_helper::hook_http;
use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use aicc_helper::serve::HOLDER_CAPS;
use aicc_helper::store::{self, Record};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
/// What an app that will ask for the port acks.
const APP: [&str; 5] = ["core", "local", "hooks", "inbox", "hook-http"];
/// The one answer a request that showed the token gets, whatever became of
/// its event.
const TAKEN: &[u8] = b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
const MIB: usize = 1024 * 1024;

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time (as in hooks.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A new, empty folder of this test, removed when dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-http-test-{name}-{}", std::process::id()));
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

fn code_of(v: &Value) -> &str {
    v.get("code").and_then(Value::as_str).unwrap_or("")
}

fn num(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64)
}

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

/// A connection standing in for the app.
struct App {
    client: Client,
    got: Vec<Value>,
    screen: Vec<u8>,
    next_id: u64,
}

impl App {
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, got: Vec::new(), screen: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// The next JSON message from the stream, before `until`.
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

    /// The next JSON message, one already read first.
    fn next(&mut self) -> Value {
        if !self.got.is_empty() {
            return self.got.remove(0);
        }
        self.read(Instant::now() + WAIT).expect("a message from the holder")
    }

    /// Send `v` and wait for its answer; what came before it is kept.
    fn call(&mut self, v: Value) -> Value {
        let id = v.get("id").and_then(Value::as_u64).expect("a request id");
        self.client.send(v).expect("send a request");
        let until = Instant::now() + WAIT;
        loop {
            let m = self.read(until).unwrap_or_else(|| panic!("no answer to request {id}"));
            if num(&m, "re") == Some(id) {
                return m;
            }
            self.got.push(m);
        }
    }

    /// The next `n` hook events, what else comes between them passed over.
    fn events(&mut self, n: usize) -> Vec<Value> {
        let mut out = Vec::new();
        while out.len() < n {
            let m = self.next();
            if t_of(&m) == "event" {
                out.push(m);
            }
        }
        out
    }

    fn wait_text(&mut self, needle: &str) {
        let until = Instant::now() + WAIT;
        while !String::from_utf8_lossy(&self.screen).contains(needle) {
            match self.client.recv(until.saturating_duration_since(Instant::now())) {
                Ok(Some(Frame { channel: 1, body: Body::Raw(bytes) })) => self.screen.extend_from_slice(&bytes),
                Ok(Some(Frame { body: Body::Json(v), .. })) => self.got.push(v),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => panic!("{needle:?} never appeared on the terminal"),
            }
        }
    }
}

/// Launch the fake CLI from `app`'s connection, with the launch members `more`.
fn launch(app: &mut App, cwd: &Folder, more: Vec<(&str, Value)>) {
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
    let id = app.id();
    let mut fields = vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.arg())), ("env", Value::Obj(env)), ("cols", Value::uint(120)), ("rows", Value::uint(30))];
    fields.extend(more);
    let launched = app.call(msg("term.launch", id, fields));
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
}

/// Attach `app` from offset 0.
fn attach(app: &mut App) {
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
}

/// The seq of an event of the app's own posted now: 1 where nothing has been
/// queued before it. For a connection that takes no events.
fn next_seq(app: &mut App) -> u64 {
    let id = app.id();
    let payload = Value::obj(vec![("hook_event_name", Value::str("Notification"))]);
    let taken = app.call(msg("hook.event", id, vec![("kind", Value::str("Notification")), ("payload", payload)]));
    assert_eq!(t_of(&taken), "hook.taken", "{}", taken.to_json());
    num(&taken, "seq").expect("a seq")
}

/// Ask for the port: the port and the token.
fn listen(app: &mut App) -> (u16, String) {
    let id = app.id();
    let m = app.call(msg("hook.listen", id, vec![]));
    assert_eq!(t_of(&m), "hook.listening", "{}", m.to_json());
    let port = u16::try_from(num(&m, "port").expect("a port")).expect("a port number");
    let token = m.get("token").and_then(Value::as_str).expect("a token").to_string();
    (port, token)
}

/// Start a detached holder with `more` arguments and `env`; its record.
fn hold(store_dir: &Folder, sid: &str, more: &[&str], env: &[(&str, &str)]) -> Record {
    let base = std::env::temp_dir().join(format!("aicc-http-detach-{sid}-{}", std::process::id()));
    let (out_path, err_path) = (base.with_extension("out"), base.with_extension("err"));
    let store_arg = store_dir.arg();
    let mut command = Command::new(HELPER);
    command.args(["hold", "--detach", "--store", &store_arg, "--session", sid, "--away", "60"]).args(more);
    for (name, value) in env {
        command.env(name, value);
    }
    let status = command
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

/// End a holder that still runs; quiet, as a test's clean-up may run while it
/// is failing.
fn end(rec: &Record) {
    if !pids::alive(rec.pid) {
        return;
    }
    if let Ok(mut client) = Client::to_record(rec, WAIT) {
        if client.ack().is_ok() && client.send(msg("term.end", 2, vec![])).is_ok() {
            gone(rec.pid);
        }
    }
}

fn gone(pid: u32) -> bool {
    let until = Instant::now() + WAIT;
    while pids::alive(pid) && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(50));
    }
    !pids::alive(pid)
}

/// A holder this test started, ended when dropped.
struct Held(Record);

impl Drop for Held {
    fn drop(&mut self) {
        end(&self.0);
    }
}

/// A holder started for the app's own computer, and an app connection that
/// has asked for its port. Dropped in this order: the connection, the
/// holder, its folders.
struct Served {
    app: App,
    port: u16,
    token: String,
    sid: String,
    held: Held,
    store: Folder,
    work: Folder,
}

fn served(name: &str) -> Served {
    served_with(name, &[])
}

fn served_with(name: &str, env: &[(&str, &str)]) -> Served {
    let store = Folder::new(&format!("store-{name}"));
    let work = Folder::new(&format!("work-{name}"));
    let sid = format!("http-{name}-01");
    let held = Held(hold(&store, &sid, &["--hook-port"], env));
    let mut app = App::connect(&held.0, &APP);
    let (port, token) = listen(&mut app);
    Served { app, port, token, sid, held, store, work }
}

/// The addresses the process `pid` listens on over TCP, as this system
/// itself gives them.
#[cfg(windows)]
fn listening(pid: u32) -> Vec<String> {
    let mut out = Vec::new();
    for protocol in ["TCP", "TCPv6"] {
        let ran = Command::new("netstat.exe").args(["-ano", "-p", protocol]).stdin(Stdio::null()).output().expect("run netstat");
        for line in String::from_utf8_lossy(&ran.stdout).lines() {
            let f: Vec<&str> = line.split_whitespace().collect();
            if f.len() == 5 && f[3] == "LISTENING" && f[4] == pid.to_string() {
                out.push(f[1].to_string());
            }
        }
    }
    out
}

#[cfg(target_os = "linux")]
fn listening(pid: u32) -> Vec<String> {
    let sockets: Vec<String> = fs::read_dir(format!("/proc/{pid}/fd"))
        .expect("the holder's descriptors")
        .filter_map(|e| fs::read_link(e.ok()?.path()).ok())
        .filter_map(|link| Some(link.to_str()?.strip_prefix("socket:[")?.strip_suffix(']')?.to_string()))
        .collect();
    let mut out = Vec::new();
    for table in ["/proc/net/tcp", "/proc/net/tcp6"] {
        for line in fs::read_to_string(table).unwrap_or_default().lines().skip(1) {
            let f: Vec<&str> = line.split_whitespace().collect();
            // State 0A is LISTEN; the tenth field is the socket's inode.
            if f.len() > 9 && f[3] == "0A" && sockets.iter().any(|s| s == f[9]) {
                let (address, port) = f[1].split_once(':').expect("an address and a port");
                let port = u16::from_str_radix(port, 16).expect("a port in hex");
                let address = if address == "0100007F" { "127.0.0.1" } else { address };
                out.push(format!("{address}:{port}"));
            }
        }
    }
    out
}

#[cfg(target_os = "macos")]
fn listening(pid: u32) -> Vec<String> {
    let pid = pid.to_string();
    let ran = Command::new("/usr/sbin/lsof").args(["-nP", "-a", "-p", &pid, "-iTCP", "-sTCP:LISTEN", "-Fn"]).stdin(Stdio::null()).output().expect("run lsof");
    String::from_utf8_lossy(&ran.stdout).lines().filter_map(|l| l.strip_prefix('n')).map(str::to_string).collect()
}

/// Send `request` on a connection of its own and read until the holder
/// closes it.
fn ask(port: u16, request: &[u8]) -> Vec<u8> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect to the holder's port");
    stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
    // A holder that has answered may close before the whole request is sent.
    let _ = stream.write_all(request);
    let mut answer = Vec::new();
    let _ = stream.read_to_end(&mut answer);
    answer
}

/// The status of an answer; None where the holder closed without one.
fn status(answer: &[u8]) -> Option<u16> {
    let text = String::from_utf8_lossy(answer);
    text.strip_prefix("HTTP/1.1 ")?.get(..3)?.parse().ok()
}

/// The head the CLI's request has: a POST of `length` bytes with the token.
fn head(port: u16, token: &str, length: usize) -> Vec<String> {
    vec![
        "POST /event HTTP/1.1".to_string(),
        format!("Host: 127.0.0.1:{port}"),
        "Content-Type: application/json".to_string(),
        format!("X-CCC-Hook-Token: {token}"),
        format!("Content-Length: {length}"),
    ]
}

fn request(lines: &[String], body: &[u8]) -> Vec<u8> {
    let mut out = lines.join("\r\n").into_bytes();
    out.extend_from_slice(b"\r\n\r\n");
    out.extend_from_slice(body);
    out
}

fn send(port: u16, token: &str, body: &[u8]) -> Vec<u8> {
    ask(port, &request(&head(port, token, body.len()), body))
}

/// A tool event as the CLI writes one, with `more` (members, each after a
/// comma).
fn tool_event(kind: &str, more: &str) -> String {
    format!("{{\"session_id\":\"0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a00\",\"cwd\":\"/home/u/p\",\"hook_event_name\":\"{kind}\"{more}}}")
}

/// The hook mode as the CLI runs a command hook: what it printed.
fn hook_run(store_dir: &Folder, sid: &str, input: &str) -> Vec<u8> {
    let store_arg = store_dir.arg();
    let mut child = Command::new(HELPER)
        .args(["hook", "--store", &store_arg, "--session", sid])
        .env_remove(STORE_ENV)
        .env_remove(SESSION_ENV)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("start the hook mode");
    let mut stdin = child.stdin.take().expect("its standard input");
    let input = input.as_bytes().to_vec();
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(&input);
    });
    let ran = child.wait_with_output().expect("wait for the hook mode");
    let _ = writer.join();
    assert_eq!(ran.status.code(), Some(0));
    ran.stdout
}

#[test]
fn the_capability_keeps_its_place_and_the_older_order_stays() {
    let older = ["core", "local", "hooks", "mcp", "away", "screen", "title", "status", "paste", "app", "picture", "sudo", "inbox", "health", "usage", "limits"];
    assert_eq!(HOLDER_CAPS.get(older.len()).copied(), Some("hook-http"), "{HOLDER_CAPS:?}");
    assert_eq!(&HOLDER_CAPS[..older.len()], &older[..]);
}

#[test]
fn a_holder_started_without_the_flag_refuses_and_opens_no_port() {
    let _one = one_at_a_time();
    let store = Folder::new("store-noflag");
    let held = Held(hold(&store, "http-noflag-01", &[], &[]));
    let mut app = App::connect(&held.0, &APP);
    let id = app.id();
    let refused = app.call(msg("hook.listen", id, vec![]));
    assert_eq!((t_of(&refused), code_of(&refused)), ("error", "bad-field"), "{}", refused.to_json());
    assert_eq!(listening(held.0.pid), Vec::<String>::new());
}

#[test]
fn it_is_refused_a_second_time_and_after_the_launch() {
    let _one = one_at_a_time();
    let mut s = served("twice");
    let mut second = App::connect(&s.held.0, &APP);
    for app in [&mut s.app, &mut second] {
        let id = app.id();
        let refused = app.call(msg("hook.listen", id, vec![]));
        assert_eq!((t_of(&refused), code_of(&refused)), ("error", "busy"), "{}", refused.to_json());
    }
    assert_eq!(listening(s.held.0.pid), vec![format!("127.0.0.1:{}", s.port)]);

    let store = Folder::new("store-after");
    let work = Folder::new("work-after");
    let held = Held(hold(&store, "http-after-01", &["--hook-port"], &[]));
    let mut app = App::connect(&held.0, &APP);
    launch(&mut app, &work, vec![]);
    let id = app.id();
    let refused = app.call(msg("hook.listen", id, vec![]));
    assert_eq!((t_of(&refused), code_of(&refused)), ("error", "busy"), "{}", refused.to_json());
    assert_eq!(listening(held.0.pid), Vec::<String>::new());
}

#[test]
fn a_relays_and_a_hook_modes_connection_are_refused() {
    let _one = one_at_a_time();
    let store = Folder::new("store-relay");
    let held = Held(hold(&store, "http-relay-01", &["--hook-port"], &[]));
    for caps in [["core", "local", "mcp", "away"], ["core", "local", "hooks", "inbox"]] {
        let mut other = App::connect(&held.0, &caps);
        let id = other.id();
        other.client.send(msg("hook.listen", id, vec![])).expect("send");
        let refused = other.next();
        assert_eq!((t_of(&refused), code_of(&refused)), ("error", "unknown-type"), "{caps:?}: {}", refused.to_json());
    }
    assert_eq!(listening(held.0.pid), Vec::<String>::new());
}

#[test]
fn the_fixtures_requests_are_taken_or_refused_as_written() {
    let _one = one_at_a_time();
    let doc = json::parse(include_str!("../fixtures/local.json").as_bytes()).expect("local.json");
    let part = doc.get("hook_listen").expect("hook_listen");
    let requests = part.get("requests").expect("requests");
    let cases = |name: &str| requests.get(name).and_then(Value::as_array).expect("cases").to_vec();
    let parsed = |case: &Value| json::parse(case.get("json").and_then(Value::as_str).expect("json").as_bytes()).expect("the case is JSON");
    let store = Folder::new("store-fixture");
    let held = Held(hold(&store, "http-fixture-01", &["--hook-port"], &[]));
    let mut app = App::connect(&held.0, &APP);
    for case in cases("invalid") {
        app.client.send(parsed(&case)).expect("send");
        let refused = app.next();
        assert_eq!(t_of(&refused), "error", "{}: {}", case.to_json(), refused.to_json());
        assert_eq!(Some(code_of(&refused)), case.get("code").and_then(Value::as_str), "{}", case.to_json());
        assert_eq!(num(&refused, "re"), num(&case, "re"), "{}", case.to_json());
    }
    for case in cases("valid") {
        let reply = app.call(parsed(&case));
        assert_eq!(t_of(&reply), "hook.listening", "{}", reply.to_json());
        assert_eq!(reply.keys(), Some(vec!["t", "re", "port", "token"]), "{}", reply.to_json());
    }
}

#[test]
fn it_listens_on_127_0_0_1_only_with_a_token_of_its_own() {
    let _one = one_at_a_time();
    let s = served("bind");
    assert_eq!(listening(s.held.0.pid), vec![format!("127.0.0.1:{}", s.port)]);
    assert_eq!(s.token.len(), 64, "32 bytes as hex");
    assert!(s.token.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)));
    let other = served("bind2");
    assert_ne!(other.token, s.token);
}

#[test]
fn the_port_and_token_outlive_the_apps_connection() {
    let _one = one_at_a_time();
    let mut s = served("outlive");
    drop(std::mem::replace(&mut s.app, App::connect(&s.held.0, &APP)));
    assert_eq!(send(s.port, &s.token, tool_event("PreToolUse", "").as_bytes()), TAKEN);
    assert_eq!(next_seq(&mut s.app), 2);
}

#[test]
fn without_the_token_it_is_401_and_the_body_is_neither_waited_for_nor_kept() {
    let _one = one_at_a_time();
    let mut s = served("token");
    let right = s.token.as_str();
    let wrong = format!("{}{}", if right.starts_with('0') { "1" } else { "0" }, &right[1..]);
    let long = format!("{right}0");
    let cases: [(&str, Vec<&str>); 5] = [
        ("no token", vec![]),
        ("a wrong one", vec![wrong.as_str()]),
        ("one a character short", vec![&right[..right.len() - 1]]),
        ("one a character long", vec![long.as_str()]),
        ("the right one given twice", vec![right, right]),
    ];
    for (what, tokens) in cases {
        let mut lines = vec!["POST /event HTTP/1.1".to_string(), format!("Host: 127.0.0.1:{}", s.port), "Content-Length: 100".to_string()];
        lines.extend(tokens.iter().map(|t| format!("X-CCC-Hook-Token: {t}")));
        // The head only: the body never comes.
        let started = Instant::now();
        let answer = ask(s.port, &request(&lines, b""));
        assert_eq!(status(&answer), Some(401), "{what}: {:?}", String::from_utf8_lossy(&answer));
        assert!(started.elapsed() < Duration::from_millis(1500), "{what}: answered after {:?}, so the body was waited for", started.elapsed());
    }
    // A whole tool event that comes in the same write as a head with a wrong
    // token is answered the same, and nothing of it is queued.
    let body = tool_event("PreToolUse", "");
    let answer = ask(s.port, &request(&head(s.port, &wrong, body.len()), body.as_bytes()));
    assert_eq!(status(&answer), Some(401), "{:?}", String::from_utf8_lossy(&answer));
    assert_eq!(next_seq(&mut s.app), 1);
}

#[test]
fn only_a_post_to_event_is_taken() {
    let _one = one_at_a_time();
    let mut s = served("method");
    let body = tool_event("PreToolUse", "");
    for (first, want) in [
        ("GET /event HTTP/1.1", 405),
        ("PUT /event HTTP/1.1", 405),
        ("POST /events HTTP/1.1", 404),
        ("POST /event?x=1 HTTP/1.1", 404),
        ("POST /hook/http-method-01 HTTP/1.1", 404),
    ] {
        let mut lines = head(s.port, &s.token, body.len());
        lines[0] = first.to_string();
        let answer = ask(s.port, &request(&lines, body.as_bytes()));
        assert_eq!(status(&answer), Some(want), "{first}");
    }
    assert_eq!(next_seq(&mut s.app), 1);
}

#[test]
fn an_origin_or_another_host_is_refused() {
    let _one = one_at_a_time();
    let mut s = served("origin");
    let body = tool_event("PreToolUse", "");
    let own = format!("Host: 127.0.0.1:{}", s.port);
    for hosts in [
        vec![own.clone(), format!("Origin: http://127.0.0.1:{}", s.port)],
        vec![own.clone(), "Origin: null".to_string()],
        vec![format!("Host: localhost:{}", s.port)],
        vec![format!("Host: 127.0.0.1:{}", s.port ^ 1)],
        vec!["Host: 127.0.0.1".to_string()],
        vec![own.clone(), own.clone()],
        vec![],
    ] {
        let mut lines = head(s.port, &s.token, body.len());
        lines.remove(1);
        lines.extend(hosts.clone());
        let answer = ask(s.port, &request(&lines, body.as_bytes()));
        assert_eq!(status(&answer), Some(403), "{hosts:?}");
    }
    assert_eq!(next_seq(&mut s.app), 1);
}

#[test]
fn a_chunked_body_or_no_one_length_is_refused() {
    let _one = one_at_a_time();
    let mut s = served("frame");
    let body = tool_event("PreToolUse", "");
    let length = format!("Content-Length: {}", body.len());
    for (what, lengths, want) in [
        ("a chunked body", vec!["Transfer-Encoding: chunked".to_string()], 400),
        ("chunked beside a length", vec![length.clone(), "Transfer-Encoding: chunked".to_string()], 400),
        ("no length", vec![], 411),
        ("two lengths", vec![length.clone(), length.clone()], 400),
        ("a length with a sign", vec![format!("Content-Length: +{}", body.len())], 400),
        ("a line with no colon", vec![length.clone(), "nonsense".to_string()], 400),
    ] {
        let mut lines = head(s.port, &s.token, body.len());
        lines.pop();
        lines.extend(lengths);
        let answer = ask(s.port, &request(&lines, body.as_bytes()));
        assert_eq!(status(&answer), Some(want), "{what}");
    }
    assert_eq!(next_seq(&mut s.app), 1);
}

#[test]
fn a_head_over_8_kib_is_refused() {
    let _one = one_at_a_time();
    let mut s = served("big-head");
    let body = tool_event("PreToolUse", "");
    let mut lines = head(s.port, &s.token, body.len());
    lines.push(format!("X-Pad: {}", "a".repeat(8 * 1024)));
    assert_eq!(status(&ask(s.port, &request(&lines, body.as_bytes()))), Some(431));
    assert_eq!(next_seq(&mut s.app), 1);
}

#[test]
fn a_head_sent_a_byte_at_a_time_is_cut_at_two_seconds() {
    let _one = one_at_a_time();
    let s = served("slow");
    let mut stream = TcpStream::connect(("127.0.0.1", s.port)).expect("connect");
    stream.set_nonblocking(true).expect("no waiting");
    let started = Instant::now();
    let mut answer = Vec::new();
    for byte in request(&head(s.port, &s.token, 2), b"{}") {
        if stream.write_all(&[byte]).is_err() {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
        let mut chunk = [0u8; 64];
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                answer.extend_from_slice(&chunk[..n]);
                break;
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => {}
            Err(_) => break,
        }
    }
    assert!(answer.is_empty(), "{:?}", String::from_utf8_lossy(&answer));
    let took = started.elapsed();
    assert!(took >= Duration::from_millis(1800) && took < Duration::from_secs(5), "closed after {took:?}");
}

#[test]
fn a_head_that_comes_in_pieces_is_taken_as_each_one_comes() {
    let _one = one_at_a_time();
    let mut s = served("pieces");
    let body = tool_event("PreToolUse", "");
    let whole = request(&head(s.port, &s.token, body.len()), body.as_bytes());
    let end = whole.windows(4).position(|w| w == b"\r\n\r\n").expect("a blank line") + 4;
    // Cut in the first line, and inside the blank line that ends the head.
    let (first, last) = (10, end - 2);
    let mut after_the_last = Vec::new();
    for round in 0..40u64 {
        let mut stream = TcpStream::connect(("127.0.0.1", s.port)).expect("connect");
        stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
        stream.set_nodelay(true).expect("each piece sent as written");
        stream.write_all(&whole[..first]).expect("the first piece");
        std::thread::sleep(Duration::from_millis(10));
        stream.write_all(&whole[first..last]).expect("the second piece");
        // Another wait each round, so a holder that only looked for bytes
        // now and then would be found at every point between two looks.
        std::thread::sleep(Duration::from_micros(10_000 + 250 * (round % 20)));
        let written = Instant::now();
        stream.write_all(&whole[last..]).expect("the last piece");
        let mut answer = Vec::new();
        let _ = stream.read_to_end(&mut answer);
        assert_eq!(answer, TAKEN, "{round}: {:?}", String::from_utf8_lossy(&answer));
        after_the_last.push(written.elapsed());
    }
    after_the_last.sort();
    let middle = after_the_last[after_the_last.len() / 2];
    assert!(middle < Duration::from_millis(2), "the middle answer of 40 came {middle:?} after the last piece");
    assert_eq!(next_seq(&mut s.app), 41);
}

/// With no place free, the oldest connection that has not shown the token
/// gives its own up while its head is waited for, and ends then, not when its
/// own time is up.
#[test]
fn a_place_given_away_while_a_head_is_waited_for_ends_that_connection_then() {
    let _one = one_at_a_time();
    let s = served("given");
    let open = || {
        let stream = TcpStream::connect(("127.0.0.1", s.port)).expect("connect");
        stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
        stream
    };
    let opened = Instant::now();
    let mut oldest = open();
    oldest.write_all(b"POST /event HTTP/1.1\r\n").expect("part of a head");
    std::thread::sleep(Duration::from_millis(50));
    let mut others: Vec<TcpStream> = (0..hook_http::CONNECTIONS_MAX - 1).map(|_| open()).collect();
    // Past the time a connection that has not shown the token keeps its place
    // against a new one.
    std::thread::sleep(Duration::from_millis(200));
    assert_eq!(send(s.port, &s.token, tool_event("PreToolUse", "").as_bytes()), TAKEN);
    let mut byte = [0u8; 1];
    match oldest.read(&mut byte) {
        Ok(0) => {}
        Err(e) if !matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
        other => panic!("the oldest was not closed: {other:?}"),
    }
    assert!(opened.elapsed() < Duration::from_millis(1500), "closed {:?} after it was opened, by its own time", opened.elapsed());
    // The next oldest keeps its place.
    others[0].set_read_timeout(Some(Duration::from_millis(50))).expect("a read timeout");
    match others[0].read(&mut byte) {
        Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
        other => panic!("another connection was ended too: {other:?}"),
    }
}

#[test]
fn a_head_that_never_ends_is_cut_at_two_seconds() {
    let _one = one_at_a_time();
    let s = served("unended");
    let whole = request(&head(s.port, &s.token, 2), b"{}");
    let end = whole.windows(4).position(|w| w == b"\r\n\r\n").expect("a blank line");
    let mut stream = TcpStream::connect(("127.0.0.1", s.port)).expect("connect");
    stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
    let started = Instant::now();
    // Every line of the head, the token among them, and never the blank one.
    stream.write_all(&whole[..end]).expect("part of a head");
    let mut answer = Vec::new();
    let _ = stream.read_to_end(&mut answer);
    let took = started.elapsed();
    assert!(answer.is_empty(), "{:?}", String::from_utf8_lossy(&answer));
    assert!(took >= Duration::from_millis(1800) && took < Duration::from_secs(5), "closed after {took:?}");
}

#[test]
fn one_request_a_connection() {
    let _one = one_at_a_time();
    let mut s = served("two");
    let body = tool_event("PreToolUse", "");
    let one = request(&head(s.port, &s.token, body.len()), body.as_bytes());
    let mut both = one.clone();
    both.extend_from_slice(&one);
    assert_eq!(ask(s.port, &both), TAKEN);
    assert_eq!(next_seq(&mut s.app), 2);
}

/// Twelve payloads: what each is, and its bytes. Two names begin `dropped`.
fn payloads() -> Vec<(&'static str, String)> {
    let long = |n: usize| "x".repeat(n);
    vec![
        ("before a tool call", tool_event("PreToolUse", ",\"tool_name\":\"Bash\",\"tool_input\":{\"command\":\"ls -l\"}")),
        ("after a tool call", tool_event("PostToolUse", ",\"tool_name\":\"Read\",\"tool_response\":{\"content\":\"a\\nb\"}")),
        ("text outside ASCII", tool_event("PreToolUse", ",\"tool_input\":{\"command\":\"echo caf\u{e9} \u{1f600}\"}")),
        ("escapes", tool_event("PostToolUse", ",\"tool_response\":\"\\\"\\\\\\/\\b\\f\\n\\r\\t\\u0041\"")),
        ("a broken surrogate, mended", tool_event("PreToolUse", ",\"tool_input\":{\"command\":\"a\\ud800b\"}")),
        ("numbers as written", tool_event("PostToolUse", ",\"n\":[1.5e10,-0,123456789012345678901234567890,true,null,{\"a\":{}}]")),
        ("dropped: a repeated name", tool_event("PreToolUse", ",\"tool_name\":\"a\",\"tool_name\":\"b\"")),
        ("a large input, cut", tool_event("PreToolUse", &format!(",\"tool_input\":{{\"command\":\"{}\"}}", long(60 * 1024)))),
        ("a large response, cut", tool_event("PostToolUse", &format!(",\"tool_response\":{{\"out\":\"{}\"}}", long(MIB)))),
        ("only the kept fields left", tool_event("PreToolUse", &(0..20).map(|i| format!(",\"f{i}\":\"{}\"", long(4000))).collect::<String>())),
        ("dropped: not JSON", "{\"hook_event_name\":\"PreToolUse\",".to_string()),
        ("too deep, cut", tool_event("PostToolUse", &format!(",\"tool_response\":{}{}", "[".repeat(31), "]".repeat(31)))),
    ]
}

#[test]
fn the_same_payloads_give_the_same_stored_event_by_the_command_and_by_http() {
    let _one = one_at_a_time();
    let mut s = served("parity");
    launch(&mut s.app, &s.work, vec![]);
    attach(&mut s.app);
    let mut seq = 0;
    for (what, body) in payloads() {
        let printed = hook_run(&s.store, &s.sid, &body);
        assert!(printed.is_empty(), "{what}: the command printed {:?}", String::from_utf8_lossy(&printed));
        assert_eq!(send(s.port, &s.token, body.as_bytes()), TAKEN, "{what}");
        if what.starts_with("dropped") {
            continue;
        }
        // The command's event, then the request's: each was answered only
        // once it was queued. A dropped one before would move the number.
        let pair = s.app.events(2);
        let stored = |e: &Value| (e.get("kind").and_then(Value::as_str).map(str::to_string), e.get("payload").map(Value::to_json));
        assert!(stored(&pair[0]).1.is_some(), "{what}");
        assert_eq!(stored(&pair[0]), stored(&pair[1]), "{what}");
        seq += 2;
        assert_eq!(num(&pair[1], "seq"), Some(seq), "{what}");
    }
    assert_eq!(seq, 20, "ten of the twelve are kept");
}

#[test]
fn a_dropped_event_is_answered_the_same_and_counted_as_refused() {
    let _one = one_at_a_time();
    let mut s = served("kinds");
    launch(&mut s.app, &s.work, vec![("hookKinds", Value::strs(&["PreToolUse", "Stop"]))]);
    attach(&mut s.app);
    let dropped: [(&str, Vec<u8>); 5] = [
        ("not JSON", b"{".to_vec()),
        ("a kind that is not a tool call's", tool_event("Stop", "").into_bytes()),
        ("a tool kind the launch did not declare", tool_event("PostToolUse", "").into_bytes()),
        ("a repeated name", tool_event("PreToolUse", ",\"a\":1,\"a\":2").into_bytes()),
        ("over 4 MiB", vec![b' '; 4 * MIB + 1]),
    ];
    for (what, body) in &dropped {
        assert_eq!(send(s.port, &s.token, body), TAKEN, "{what}");
    }
    assert_eq!(send(s.port, &s.token, tool_event("PreToolUse", "").as_bytes()), TAKEN);
    let event = s.app.events(1).remove(0);
    assert_eq!(num(&event, "seq"), Some(1), "{}", event.to_json());
    assert_eq!(num(&event, "refused"), Some(5), "{}", event.to_json());
    assert!(num(&event, "spent").is_some() && num(&event, "held").is_some(), "{}", event.to_json());
}

#[test]
fn a_stop_by_http_takes_no_canvas_decision() {
    let _one = one_at_a_time();
    let mut s = served("inbox");
    launch(&mut s.app, &s.work, vec![("inbox", Value::Bool(true))]);
    attach(&mut s.app);
    s.app.wait_text("FAKE-CLI READY");
    let id = s.app.id();
    let put = s.app.call(msg("inbox.put", id, vec![("key", Value::str("c1:R1")), ("line", Value::str("Review R1"))]));
    assert_eq!(t_of(&put), "inbox.state", "{}", put.to_json());
    let stop = tool_event("Stop", ",\"stop_hook_active\":false");
    assert_eq!(send(s.port, &s.token, stop.as_bytes()), TAKEN);
    // The command's Stop is still handed it, and is the first event queued.
    let printed = hook_run(&s.store, &s.sid, &stop);
    assert!(String::from_utf8_lossy(&printed).contains("Review R1"), "{:?}", String::from_utf8_lossy(&printed));
    let event = s.app.events(1).remove(0);
    assert_eq!(num(&event, "seq"), Some(1), "{}", event.to_json());
}

#[test]
fn events_wait_while_no_app_is_attached_and_the_last_256_come_in_order() {
    let _one = one_at_a_time();
    let mut s = served("wait");
    launch(&mut s.app, &s.work, vec![]);
    for n in 1..=300 {
        assert_eq!(send(s.port, &s.token, tool_event("PreToolUse", &format!(",\"n\":{n}")).as_bytes()), TAKEN, "{n}");
    }
    attach(&mut s.app);
    for (i, event) in s.app.events(256).iter().enumerate() {
        let seq = 45 + i as u64;
        assert_eq!(num(event, "seq"), Some(seq), "{}", event.to_json());
        assert_eq!(event.get("payload").and_then(|p| num(p, "n")), Some(seq), "{}", event.to_json());
        assert_eq!(num(event, "lost"), if i == 0 { Some(44) } else { None }, "{}", event.to_json());
    }
    // Beside the command's, in the order they came.
    hook_run(&s.store, &s.sid, &tool_event("PostToolUse", ",\"by\":\"command\""));
    assert_eq!(send(s.port, &s.token, tool_event("PostToolUse", ",\"by\":\"http\"").as_bytes()), TAKEN);
    let by: Vec<(Option<u64>, String)> = s
        .app
        .events(2)
        .iter()
        .map(|e| (num(e, "seq"), e.get("payload").and_then(|p| p.get("by")).and_then(Value::as_str).unwrap_or("").to_string()))
        .collect();
    assert_eq!(by, vec![(Some(301), "command".to_string()), (Some(302), "http".to_string())]);
}

#[test]
fn the_answer_comes_while_the_attached_app_reads_nothing() {
    let _one = one_at_a_time();
    let mut s = served("slowapp");
    launch(&mut s.app, &s.work, vec![]);
    attach(&mut s.app);
    let body = tool_event("PreToolUse", &format!(",\"tool_input\":{{\"command\":\"{}\"}}", "x".repeat(40 * 1024)));
    for n in 0..40 {
        let started = Instant::now();
        assert_eq!(send(s.port, &s.token, body.as_bytes()), TAKEN, "{n}");
        assert!(started.elapsed() < Duration::from_secs(1), "{n}: {:?}", started.elapsed());
    }
}

#[test]
fn the_answer_is_sent_only_once_the_event_is_queued() {
    let _one = one_at_a_time();
    let gate = std::env::temp_dir().join(format!("aicc-http-gate-{}", std::process::id()));
    fs::write(&gate, b"").expect("the gate");
    let gate_arg = gate.to_string_lossy().into_owned();
    let mut s = served_with("gate", &[("AICC_HELPER_HOOK_GATE", gate_arg.as_str())]);
    let (tx, rx) = mpsc::channel();
    let (port, token) = (s.port, s.token.clone());
    std::thread::spawn(move || {
        let _ = tx.send(send(port, &token, tool_event("PreToolUse", "").as_bytes()));
    });
    assert!(rx.recv_timeout(Duration::from_millis(700)).is_err(), "answered before the event was queued");
    assert_eq!(next_seq(&mut s.app), 1);
    fs::remove_file(&gate).expect("open the gate");
    assert_eq!(rx.recv_timeout(WAIT).expect("an answer"), TAKEN);
    assert_eq!(next_seq(&mut s.app), 3);
}

#[test]
fn connections_that_send_nothing_do_not_hold_up_a_good_one() {
    let _one = one_at_a_time();
    let s = served("silent");
    let mut silent: Vec<TcpStream> = (0..40).map(|_| TcpStream::connect(("127.0.0.1", s.port)).expect("connect")).collect();
    let started = Instant::now();
    assert_eq!(send(s.port, &s.token, tool_event("PreToolUse", "").as_bytes()), TAKEN);
    assert!(started.elapsed() < Duration::from_secs(2), "{:?}", started.elapsed());
    // And none of them is kept for ever.
    for (i, stream) in silent.iter_mut().enumerate() {
        stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
        let mut byte = [0u8; 1];
        match stream.read(&mut byte) {
            Ok(0) => {}
            Err(e) if !matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
            other => panic!("connection {i} was not closed: {other:?}"),
        }
    }
    assert!(started.elapsed() < Duration::from_secs(8), "{:?}", started.elapsed());
}

#[test]
fn thirty_two_good_requests_at_once_are_all_taken() {
    let _one = one_at_a_time();
    let mut s = served("full");
    let requests: Vec<_> = (0..32)
        .map(|i| {
            let (port, token) = (s.port, s.token.clone());
            std::thread::spawn(move || {
                let body = tool_event("PreToolUse", &format!(",\"n\":{i}"));
                let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect");
                stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
                stream.write_all(&request(&head(port, &token, body.len()), b"")).expect("the head");
                std::thread::sleep(Duration::from_millis(300));
                stream.write_all(body.as_bytes()).expect("the body");
                let mut answer = Vec::new();
                let _ = stream.read_to_end(&mut answer);
                answer
            })
        })
        .collect();
    for (i, one) in requests.into_iter().enumerate() {
        assert_eq!(one.join().expect("a request"), TAKEN, "{i}");
    }
    assert_eq!(next_seq(&mut s.app), 33);
}

#[test]
fn at_most_8_mib_of_bodies_are_held_at_once() {
    let _one = one_at_a_time();
    let s = served("bodies");
    let big = vec![b'x'; 4 * MIB];
    let mut two: Vec<TcpStream> = (0..2)
        .map(|_| {
            let mut stream = TcpStream::connect(("127.0.0.1", s.port)).expect("connect");
            stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
            stream.write_all(&request(&head(s.port, &s.token, big.len()), &big[..big.len() - 1])).expect("all but a byte");
            stream
        })
        .collect();
    std::thread::sleep(Duration::from_millis(100));
    let (tx, rx) = mpsc::channel();
    let (port, token) = (s.port, s.token.clone());
    std::thread::spawn(move || {
        let _ = tx.send(send(port, &token, tool_event("PreToolUse", "").as_bytes()));
    });
    assert!(rx.recv_timeout(Duration::from_millis(400)).is_err(), "a third body was taken while two held all 8 MiB");
    for stream in &mut two {
        stream.write_all(b"x").expect("the last byte");
        let mut answer = Vec::new();
        let _ = stream.read_to_end(&mut answer);
        assert_eq!(answer, TAKEN);
    }
    assert_eq!(rx.recv_timeout(WAIT).expect("the third is answered"), TAKEN);
}

/// Once the token was right the answer is the empty 200, and what is dropped
/// is counted: here a body that got no room before its time was up.
#[test]
fn a_body_with_no_room_in_its_time_gets_the_same_200_and_is_counted() {
    let _one = one_at_a_time();
    let mut s = served("noroom");
    launch(&mut s.app, &s.work, vec![]);
    attach(&mut s.app);
    // This caller's connection is taken first, so its 2 s end first; it sends
    // nothing yet.
    let mut third = TcpStream::connect(("127.0.0.1", s.port)).expect("connect");
    third.set_read_timeout(Some(WAIT)).expect("a read timeout");
    std::thread::sleep(Duration::from_millis(500));
    // Two bodies of 4 MiB, each a byte short, hold all 8 MiB until their own
    // time is up, half a second after this one's.
    let big = vec![b'x'; 4 * MIB];
    let mut two: Vec<TcpStream> = (0..2)
        .map(|_| {
            let mut stream = TcpStream::connect(("127.0.0.1", s.port)).expect("connect");
            stream.set_read_timeout(Some(WAIT)).expect("a read timeout");
            stream.write_all(&request(&head(s.port, &s.token, big.len()), &big[..big.len() - 1])).expect("all but a byte");
            stream
        })
        .collect();
    std::thread::sleep(Duration::from_millis(100));
    let body = tool_event("PreToolUse", "");
    third.write_all(&request(&head(s.port, &s.token, body.len()), body.as_bytes())).expect("the request");
    let mut answer = Vec::new();
    let _ = third.read_to_end(&mut answer);
    assert_eq!(answer, TAKEN, "{:?}", String::from_utf8_lossy(&answer));
    // The two that held the room never came whole: each is answered the same
    // once its time is up, and counted too.
    for stream in &mut two {
        let mut answer = Vec::new();
        let _ = stream.read_to_end(&mut answer);
        assert_eq!(answer, TAKEN, "{:?}", String::from_utf8_lossy(&answer));
    }
    assert_eq!(send(s.port, &s.token, body.as_bytes()), TAKEN);
    let event = s.app.events(1).remove(0);
    assert_eq!(num(&event, "seq"), Some(1), "{}", event.to_json());
    assert_eq!(num(&event, "refused"), Some(3), "{}", event.to_json());
}

#[test]
fn a_body_that_never_comes_whole_gets_the_same_200_and_is_counted() {
    let _one = one_at_a_time();
    let mut s = served("half");
    launch(&mut s.app, &s.work, vec![]);
    attach(&mut s.app);
    let body = tool_event("PreToolUse", "");
    let whole = request(&head(s.port, &s.token, body.len()), body.as_bytes());
    let answer = ask(s.port, &whole[..whole.len() - 5]);
    assert_eq!(answer, TAKEN, "{:?}", String::from_utf8_lossy(&answer));
    assert_eq!(send(s.port, &s.token, body.as_bytes()), TAKEN);
    let event = s.app.events(1).remove(0);
    assert_eq!(num(&event, "seq"), Some(1), "{}", event.to_json());
    assert_eq!(num(&event, "refused"), Some(1), "{}", event.to_json());
}

/// Events of a port of this test's own: reading each of the first
/// `CONNECTIONS_MAX` panics.
struct Panics(AtomicUsize);

impl hook_http::Events for Panics {
    fn event(&self, _body: &[u8], _spent: Duration) {
        assert!(self.0.fetch_add(1, Ordering::SeqCst) >= hook_http::CONNECTIONS_MAX, "a test's panic while an event is read");
    }

    fn refused(&self) {}
}

#[test]
fn a_connection_whose_event_panics_gives_its_place_back() {
    let _one = one_at_a_time();
    let listening = hook_http::open(Arc::new(Panics(AtomicUsize::new(0)))).expect("a port");
    let body = tool_event("PreToolUse", "");
    for n in 0..hook_http::CONNECTIONS_MAX {
        assert_eq!(status(&send(listening.port, &listening.token, body.as_bytes())), None, "{n}");
    }
    // Every place came back, so one more is served.
    assert_eq!(send(listening.port, &listening.token, body.as_bytes()), TAKEN);
}

#[test]
fn the_port_stays_bound_when_accepting_fails() {
    let _one = one_at_a_time();
    let mut s = served_with("accept", &[("AICC_HELPER_HOOK_ACCEPT_FAILS", "5")]);
    assert_eq!(send(s.port, &s.token, tool_event("PreToolUse", "").as_bytes()), TAKEN);
    assert_eq!(listening(s.held.0.pid), vec![format!("127.0.0.1:{}", s.port)]);
    assert_eq!(next_seq(&mut s.app), 2);
}

#[test]
fn an_ending_session_answers_the_same_and_its_port_goes_with_it() {
    let _one = one_at_a_time();
    let mut s = served("ending");
    launch(&mut s.app, &s.work, vec![]);
    attach(&mut s.app);
    // The end waits for the store's lock to remove the record: the session
    // is ending, and the holder still there, while this is held.
    let locked = store::lock(&s.store.0).expect("the store's lock");
    let id = s.app.id();
    s.app.client.send(msg("term.end", id, vec![])).expect("send term.end");
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(send(s.port, &s.token, tool_event("PreToolUse", "").as_bytes()), TAKEN);
    std::thread::sleep(Duration::from_millis(500));
    drop(locked);
    while t_of(&s.app.next()) != "term.ended" {}
    assert!(gone(s.held.0.pid), "the holder outlived term.end");
    // The system lets a process's sockets go as it runs the process down,
    // which can end a moment after its exit status can be read.
    let until = Instant::now() + WAIT;
    while TcpStream::connect(("127.0.0.1", s.port)).is_ok() {
        assert!(Instant::now() < until, "the port is still open long after the holder went");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Every file under `dir`, one after another.
fn all_bytes(dir: &Path, out: &mut Vec<u8>) {
    for entry in fs::read_dir(dir).expect("a folder").flatten() {
        let path = entry.path();
        if path.is_dir() {
            all_bytes(&path, out);
        } else {
            out.extend(fs::read(&path).unwrap_or_default());
        }
    }
}

/// What comes out of `pipe`, all of it, once it ends.
fn said(mut pipe: impl Read + Send + 'static) -> mpsc::Receiver<Vec<u8>> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut all = Vec::new();
        let _ = pipe.read_to_end(&mut all);
        let _ = tx.send(all);
    });
    rx
}

#[test]
fn nothing_the_holder_writes_names_the_token_or_the_address() {
    let _one = one_at_a_time();
    let store_dir = Folder::new("store-logs");
    let work = Folder::new("work-logs");
    let sid = "http-logs-01";
    let store_arg = store_dir.arg();
    let mut child = Command::new(HELPER)
        .args(["hold", "--store", &store_arg, "--session", sid, "--away", "60", "--hook-port"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("start the holder");
    let out = said(child.stdout.take().expect("its standard output"));
    let err = said(child.stderr.take().expect("its standard error"));
    let until = Instant::now() + WAIT;
    let rec = loop {
        if let Some(Ok(rec)) = store::read(&store_dir.0, sid) {
            break rec;
        }
        assert!(Instant::now() < until, "no record: {:?}", child.try_wait());
        std::thread::sleep(Duration::from_millis(25));
    };
    let held = Held(rec);
    let mut app = App::connect(&held.0, &["core", "local", "hooks", "inbox", "health", "hook-http"]);
    let (port, token) = listen(&mut app);
    launch(&mut app, &work, vec![]);
    attach(&mut app);
    let body = tool_event("PreToolUse", "");
    assert_eq!(send(port, &token, body.as_bytes()), TAKEN);
    assert_eq!(status(&send(port, "wrong", body.as_bytes())), Some(401));
    assert_eq!(send(port, &token, b"not json"), TAKEN);
    let id = app.id();
    let report = app.call(msg("health.read", id, vec![]));
    assert_eq!(t_of(&report), "health.report", "{}", report.to_json());
    let mut stored = Vec::new();
    all_bytes(&store_dir.0, &mut stored);
    assert!(!stored.is_empty(), "no record in the store");
    // The holder is this test's own child: it is waited for as one. Looked
    // for by its pid, on macOS it would still be there until it is reaped.
    let id = app.id();
    app.client.send(msg("term.end", id, vec![])).expect("send term.end");
    let until = Instant::now() + WAIT;
    while child.try_wait().expect("the holder's state").is_none() {
        assert!(Instant::now() < until, "the holder outlived term.end");
        std::thread::sleep(Duration::from_millis(50));
    }
    let written = [
        ("standard output", out.recv_timeout(WAIT).expect("its standard output ended")),
        ("standard error", err.recv_timeout(WAIT).expect("its standard error ended")),
        ("its store", stored),
        ("its health report", report.to_json().into_bytes()),
    ];
    for (what, bytes) in written {
        let text = String::from_utf8_lossy(&bytes);
        assert!(!text.contains(token.as_str()), "{what} names the token: {text}");
        assert!(!text.contains("127.0.0.1"), "{what} names the address: {text}");
    }
}

/// What an event on the port names is noted where the holder keeps an event, as
/// the hook mode's is (capability `conversation`, helper 0.7.0;
/// `tests/conversation.rs` has the rest).
#[test]
fn a_file_an_event_on_the_port_names_is_listed_and_read() {
    let _one = one_at_a_time();
    let store = Folder::new("store-named");
    let work = Folder::new("work-named");
    let held = Held(hold(&store, "http-named-01", &["--hook-port"], &[]));
    let mut app = App::connect(&held.0, &["core", "local", "hooks", "inbox", "hook-http", "conversation"]);
    let (port, token) = listen(&mut app);
    let word = Value::obj(vec![("named", Value::strs(&["transcript_path"]))]);
    launch(&mut app, &work, vec![("conversation", word)]);

    let named = work.0.join("named.jsonl");
    fs::write(&named, b"{}\n").expect("a file");
    let path = Value::str(&named.to_string_lossy()).to_json();
    let body = tool_event("PreToolUse", &format!(",\"transcript_path\":{path}"));
    // The port answers once the event is kept.
    assert_eq!(send(port, &token, body.as_bytes()), TAKEN);

    let id = app.id();
    let listing = app.call(msg("conversation.list", id, vec![]));
    let entry = listing.get("entries").and_then(Value::as_array).and_then(|all| all.first()).unwrap_or_else(|| panic!("no entry: {}", listing.to_json()));
    assert_eq!((entry.get("kind").and_then(Value::as_str), num(entry, "size")), (Some("conversation"), Some(3)), "{}", listing.to_json());
    let (gen, n) = (num(&listing, "gen").expect("gen"), num(entry, "n").expect("n"));
    let id = app.id();
    let ask = vec![("gen", Value::uint(gen)), ("n", Value::uint(n)), ("from", Value::uint(0)), ("max", Value::uint(100))];
    app.client.send(msg("conversation.read", id, ask)).expect("ask for the read");
    let mut got = Vec::new();
    loop {
        match app.client.recv(WAIT).expect("a frame").expect("the holder is there") {
            Frame { channel: 3, body: Body::Raw(bytes) } => got.extend_from_slice(&bytes),
            Frame { channel: 0, body: Body::Json(v) } if num(&v, "re") == Some(id) => {
                assert_eq!(t_of(&v), "conversation.chunk", "{}", v.to_json());
                break;
            }
            _ => {}
        }
    }
    assert_eq!(got, b"{}\n".to_vec());
}
