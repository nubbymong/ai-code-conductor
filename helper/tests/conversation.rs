//! The conversation files of a session (capability `conversation`, helper
//! 0.7.0; protocol section 15, "The conversation files"), against a real
//! holder: it is started with `hold --detach`, a test connection stands in
//! for the app and asks `conversation.list` and `conversation.read`, and the
//! events that name the files come by the hook mode (a started program). The
//! other way, the holder's loopback port, is proved in `tests/hook_http.rs`,
//! the one test file that may open a connection. No answer may hold a path. On
//! every OS the Helper jobs run. The last test prints what a list and a 1 MiB
//! read take on the runner.

use aicc_helper::client::Client;
use aicc_helper::conversation::{parse_word, Files};
use aicc_helper::frame::{Body, Frame};
use aicc_helper::hello;
use aicc_helper::hook::{SESSION_ENV, STORE_ENV};
use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use aicc_helper::serve::HOLDER_CAPS;
use aicc_helper::store::Record;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
/// What an app acks here: the hook events beside the read.
const APP: [&str; 5] = ["core", "local", "hooks", "inbox", "conversation"];
/// In the name of every folder these tests make: no answer may hold it.
const MARK: &str = "aicc-conv-test";
const MIB: usize = 1024 * 1024;
/// A conversation, one of its agents, and another conversation.
const S: &str = "0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a00";
const A: &str = "0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a01";
const O: &str = "0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a02";

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time (as in hooks.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A new, empty folder of this test, 0700 on macOS and Linux, removed when
/// dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("{MARK}-{name}-{}", std::process::id()));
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

    /// The path of `rel` (names joined by `/`) in this folder.
    fn path(&self, rel: &str) -> PathBuf {
        rel.split('/').fold(self.0.clone(), |p, part| p.join(part))
    }

    /// Write `bytes` at `rel`, its folders made; the file's path as text.
    fn put(&self, rel: &str, bytes: &[u8]) -> String {
        let path = self.path(rel);
        fs::create_dir_all(path.parent().expect("a parent")).expect("its folders");
        fs::write(&path, bytes).expect("a file");
        text(&path)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn text(path: &Path) -> String {
    path.to_string_lossy().into_owned()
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

/// One entry of a listing.
#[derive(Debug, Clone, PartialEq)]
struct Entry {
    n: u64,
    kind: String,
    size: u64,
    id: Option<String>,
}

struct Listing {
    gen: u64,
    cut: bool,
    entries: Vec<Entry>,
}

impl Listing {
    /// The entries' kinds, sizes and ids, in order.
    fn shape(&self) -> Vec<(&str, u64, Option<&str>)> {
        self.entries.iter().map(|e| (e.kind.as_str(), e.size, e.id.as_deref())).collect()
    }

    fn sizes(&self) -> Vec<u64> {
        let mut all: Vec<u64> = self.entries.iter().map(|e| e.size).collect();
        all.sort_unstable();
        all
    }
}

/// A `conversation.listing`: exactly its members and each entry's.
fn listing_of(m: &Value) -> Listing {
    assert_eq!(t_of(m), "conversation.listing", "{}", m.to_json());
    assert_eq!(m.keys().expect("an object"), vec!["t", "re", "gen", "cut", "entries"], "{}", m.to_json());
    let entries = m.get("entries").and_then(Value::as_array).expect("entries").iter().map(|e| {
        let keys = e.keys().expect("an entry");
        let want: &[&str] = if keys.len() == 5 { &["n", "kind", "size", "time", "id"] } else { &["n", "kind", "size", "time"] };
        assert_eq!(keys, want.to_vec(), "{}", e.to_json());
        assert!(num(e, "time").is_some_and(|t| t > 1_600_000_000_000), "{}", e.to_json());
        Entry {
            n: num(e, "n").expect("n"),
            kind: e.get("kind").and_then(Value::as_str).expect("kind").to_string(),
            size: num(e, "size").expect("size"),
            id: e.get("id").and_then(Value::as_str).map(str::to_string),
        }
    });
    let entries = entries.collect();
    Listing { gen: num(m, "gen").expect("gen"), cut: m.get("cut").and_then(Value::as_bool).expect("cut"), entries }
}

/// A connection standing in for the app: the JSON messages not yet looked at,
/// what the terminal sent, and the bytes of the conversation channel.
struct App {
    client: Client,
    got: Vec<Value>,
    screen: Vec<u8>,
    data: Vec<u8>,
    next_id: u64,
}

impl App {
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, got: Vec::new(), screen: Vec::new(), data: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// Read one frame before `until`; false once nothing more comes.
    fn pump(&mut self, until: Instant) -> bool {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return false;
        }
        match self.client.recv(left) {
            Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => self.got.push(v),
            Ok(Some(Frame { channel: 1, body: Body::Raw(bytes) })) => self.screen.extend_from_slice(&bytes),
            Ok(Some(Frame { channel: 3, body: Body::Raw(bytes) })) => {
                assert!(bytes.len() <= 64 * 1024, "a frame of {} bytes", bytes.len());
                self.data.extend_from_slice(&bytes);
            }
            Ok(Some(_)) => {}
            Ok(None) | Err(_) => return false,
        }
        true
    }

    /// The answer to request `id`; what else came is kept.
    fn answer(&mut self, id: u64) -> Value {
        let until = Instant::now() + WAIT;
        loop {
            if let Some(at) = self.got.iter().position(|m| num(m, "re") == Some(id)) {
                let m = self.got.remove(at);
                assert!(!m.to_json().contains(MARK), "an answer holds a path: request {id}");
                return m;
            }
            assert!(self.pump(until), "no answer to request {id}");
        }
    }

    fn call(&mut self, v: Value) -> Value {
        let id = v.get("id").and_then(Value::as_u64).expect("a request id");
        self.client.send(v).expect("send a request");
        self.answer(id)
    }

    fn list(&mut self) -> Listing {
        let id = self.id();
        let m = self.call(msg("conversation.list", id, vec![]));
        listing_of(&m)
    }

    /// Take what the holder still sends, until nothing comes for a moment.
    fn quiet(&mut self) {
        while self.pump(Instant::now() + Duration::from_millis(300)) {}
    }

    /// A list that holds `count` entries: an event is taken on its own thread.
    fn list_of(&mut self, count: usize) -> Listing {
        let until = Instant::now() + WAIT;
        loop {
            let listing = self.list();
            if listing.entries.len() >= count {
                return listing;
            }
            assert!(Instant::now() < until, "never {count} entries: {:?}", listing.entries);
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    fn read_request(&mut self, gen: u64, n: u64, from: u64, max: u64) -> Value {
        let id = self.id();
        msg("conversation.read", id, vec![("gen", Value::uint(gen)), ("n", Value::uint(n)), ("from", Value::uint(from)), ("max", Value::uint(max))])
    }

    /// The bytes and the file's size, or the refusal's code.
    fn read(&mut self, gen: u64, n: u64, from: u64, max: u64) -> Result<(Vec<u8>, u64), String> {
        let request = self.read_request(gen, n, from, max);
        self.data.clear();
        let m = self.call(request);
        if t_of(&m) == "error" {
            assert!(self.data.is_empty(), "bytes before a refusal");
            return Err(code_of(&m).to_string());
        }
        Ok(self.chunk(&m, gen, n, from))
    }

    /// A read's closing message, checked against the bytes that came.
    fn chunk(&mut self, m: &Value, gen: u64, n: u64, from: u64) -> (Vec<u8>, u64) {
        assert_eq!(t_of(m), "conversation.chunk", "{}", m.to_json());
        assert_eq!(m.keys().expect("an object"), vec!["t", "re", "gen", "n", "from", "len", "size"], "{}", m.to_json());
        assert_eq!((num(m, "gen"), num(m, "n"), num(m, "from")), (Some(gen), Some(n), Some(from)), "{}", m.to_json());
        assert_eq!(num(m, "len"), Some(self.data.len() as u64), "{}", m.to_json());
        (std::mem::take(&mut self.data), num(m, "size").expect("size"))
    }

    fn attach(&mut self) {
        let id = self.id();
        let attached = self.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
        assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    }
}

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

fn launch_message(app: &mut App, cwd: &Folder, word: Option<Value>) -> Value {
    let id = app.id();
    let mut fields = vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.arg())), ("env", launch_env()), ("cols", Value::uint(120)), ("rows", Value::uint(30))];
    if let Some(word) = word {
        fields.push(("conversation", word));
    }
    msg("term.launch", id, fields)
}

/// A word with two members, and the folder beside.
fn word_beside() -> Value {
    Value::obj(vec![("named", Value::strs(&["transcript_path", "agent_transcript_path"])), ("beside", Value::Bool(true))])
}

/// The two fields, no folder beside.
fn word_named() -> Value {
    Value::obj(vec![("named", Value::strs(&["transcript_path", "agent_transcript_path"]))])
}

/// A word with one member, and the files of the folder whose first line names
/// the conversation.
fn word_first_line() -> Value {
    let first = Value::obj(vec![("type", Value::str("session_meta")), ("id", Value::str("payload.session_id"))]);
    Value::obj(vec![("named", Value::strs(&["transcript_path"])), ("firstLine", first)])
}

/// Start a detached holder; its record.
fn hold(store_dir: &Folder, sid: &str) -> Record {
    let base = std::env::temp_dir().join(format!("aicc-conv-detach-{sid}-{}", std::process::id()));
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

/// A holder this test started, ended when dropped.
struct Held(Record);

impl Drop for Held {
    fn drop(&mut self) {
        if !pids::alive(self.0.pid) {
            return;
        }
        if let Ok(mut client) = Client::to_record(&self.0, WAIT) {
            if client.ack().is_ok() && client.send(msg("term.end", 2, vec![])).is_ok() {
                let until = Instant::now() + WAIT;
                while pids::alive(self.0.pid) && Instant::now() < until {
                    std::thread::sleep(Duration::from_millis(50));
                }
            }
        }
    }
}

/// A launched holder. Dropped in this order: the connection, the holder, its
/// folders.
struct Served {
    app: App,
    sid: String,
    held: Held,
    store: Folder,
    work: Folder,
}

fn served(name: &str, word: Option<Value>) -> Served {
    let store = Folder::new(&format!("store-{name}"));
    let work = Folder::new(&format!("work-{name}"));
    let sid = format!("conv-{name}-01");
    let held = Held(hold(&store, &sid));
    let mut app = App::connect(&held.0, &APP);
    let request = launch_message(&mut app, &work, word);
    let launched = app.call(request);
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    Served { app, sid, held, store, work }
}

/// A hook event as the CLI writes one.
fn event(kind: &str, session: &str, more: &[(&str, &str)]) -> String {
    let mut members = vec![("hook_event_name", Value::str(kind)), ("session_id", Value::str(session)), ("cwd", Value::str("/home/u/p"))];
    members.extend(more.iter().map(|(name, value)| (*name, Value::str(value))));
    Value::obj(members).to_json()
}

/// The event by a started program: the hook mode, as the CLI runs it.
fn by_hook(s: &Served, input: &str) {
    let mut child = Command::new(HELPER)
        .args(["hook", "--store", &s.store.arg(), "--session", &s.sid])
        .env_remove(STORE_ENV)
        .env_remove(SESSION_ENV)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .expect("start the hook mode");
    child.stdin.take().expect("its standard input").write_all(input.as_bytes()).expect("write the event");
    assert_eq!(child.wait().expect("wait for the hook mode").code(), Some(0));
}

/// `count` bytes that differ along the file.
fn bytes(count: usize, seed: u8) -> Vec<u8> {
    (0..count).map(|i| (i % 251) as u8 ^ seed).collect()
}

#[test]
fn the_files_an_event_named_are_listed_and_read() {
    let _serial = one_at_a_time();
    let mut s = served("named", Some(word_named()));
    assert_eq!(s.app.client.hello.caps.iter().rev().nth(1).map(String::as_str), Some("conversation"), "offered, before `usual-end`");
    assert_eq!(HOLDER_CAPS.iter().rev().nth(1).copied(), Some("conversation"));
    let main = s.work.put("c/main.jsonl", b"{\"one\":1}\n");
    let agent = s.work.put("c/agent.jsonl", b"{\"agent\":true}\n{\"agent\":2}\n");
    s.work.put("c/never.jsonl", b"no event names this one\n");
    s.work.put("c/never/beside.jsonl", b"nor this\n");

    let empty = s.app.list();
    assert_eq!((empty.entries.len(), empty.cut), (0, false), "nothing is named before an event");

    by_hook(&s, &event("PreToolUse", S, &[("transcript_path", &main)]));
    let one = s.app.list_of(1);
    assert_eq!(one.shape(), vec![("conversation", 10, Some(S))]);
    assert!(one.gen > empty.gen);
    let (got, size) = s.app.read(one.gen, one.entries[0].n, 0, MIB as u64).expect("read the conversation");
    assert_eq!((got.as_slice(), size), (&b"{\"one\":1}\n"[..], 10));

    by_hook(&s, &event("SubagentStop", S, &[("transcript_path", &main), ("agent_transcript_path", &agent), ("agent_id", A)]));
    let two = s.app.list_of(2);
    assert_eq!(two.shape(), vec![("conversation", 10, Some(S)), ("agent", 27, Some(S))]);
    assert_eq!(two.entries[0].n, one.entries[0].n, "a file keeps its number");
    let (got, _) = s.app.read(two.gen, two.entries[1].n, 0, MIB as u64).expect("read the agent's file");
    assert_eq!(got, b"{\"agent\":true}\n{\"agent\":2}\n".to_vec());
    let (part, size) = s.app.read(two.gen, two.entries[1].n, 2, 5).expect("read a part");
    assert_eq!((part.as_slice(), size), (&b"agent"[..], 27));
}

#[test]
fn the_folder_beside_counts_only_where_the_launch_says_so() {
    let _serial = one_at_a_time();
    for (name, word, beside) in [("beside", word_beside(), true), ("plain", word_named(), false)] {
        let mut s = served(name, Some(word));
        let main = s.work.put("c/main.jsonl", b"m\n");
        s.work.put("c/main/subagents/agent-1.jsonl", b"sub\n");
        s.work.put("c/main/subagents/agent-1.meta.json", b"{}\n");
        s.work.put("c/main/subagents/workflows/r1/journal.jsonl", b"journal\n");
        // Four levels below the folder beside are read, a fifth is not.
        s.work.put("c/main/a/b/c/four.jsonl", b"four4\n\n");
        s.work.put("c/main/a/b/c/d/five.jsonl", b"not listed, too deep\n");
        s.work.put("c/main.txt", b"not a conversation's file\n");
        by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
        let listing = s.app.list_of(if beside { 4 } else { 1 });
        if beside {
            assert_eq!(listing.sizes(), vec![2, 4, 7, 8]);
            assert_eq!(listing.entries[0].kind, "conversation");
            assert!(listing.entries[1..].iter().all(|e| e.kind == "beside" && e.id.as_deref() == Some(S)), "{:?}", listing.entries);
        } else {
            assert_eq!(listing.shape(), vec![("conversation", 2, Some(S))]);
        }
    }
}

#[test]
fn the_folder_of_the_first_line_word() {
    let _serial = one_at_a_time();
    let meta = |conversation: &str, own: &str| format!("{{\"timestamp\":\"2026-12-23T10:00:00.000Z\",\"type\":\"session_meta\",\"payload\":{{\"session_id\":\"{conversation}\",\"id\":\"{own}\"}}}}\n{{\"type\":\"event_msg\"}}\n");
    let day = "sessions/2026/12/23";
    for (name, word, subs) in [("first", word_first_line(), true), ("nofirst", word_named(), false)] {
        let mut s = served(name, Some(word));
        let main = s.work.put(&format!("{day}/rollout-a-{S}.jsonl"), meta(S, S).as_bytes());
        s.work.put(&format!("{day}/rollout-b-{A}.jsonl"), meta(S, A).as_bytes());
        s.work.put(&format!("{day}/rollout-c-{O}.jsonl"), meta(O, O).as_bytes());
        // A first line not written yet, one that names the conversation in its
        // text only, another type, and one over the bound.
        s.work.put(&format!("{day}/rollout-d.jsonl"), meta(S, A).trim_end_matches("{\"type\":\"event_msg\"}\n").trim_end().as_bytes());
        s.work.put(&format!("{day}/rollout-e.jsonl"), format!("{{\"type\":\"session_meta\",\"payload\":{{\"note\":\"\\\"session_id\\\":\\\"{S}\\\"\"}}}}\n").as_bytes());
        s.work.put(&format!("{day}/rollout-f.jsonl"), meta(S, A).replace("session_meta", "other_line").as_bytes());
        s.work.put(&format!("{day}/rollout-g.jsonl"), meta(S, A).replace("\"id\"", &format!("\"pad\":\"{}\",\"id\"", "x".repeat(300 * 1024))).as_bytes());
        by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
        let listing = s.app.list_of(if subs { 2 } else { 1 });
        let main_size = meta(S, S).len() as u64;
        if subs {
            assert_eq!(listing.shape(), vec![("conversation", main_size, Some(S)), ("agent", meta(S, A).len() as u64, Some(S))]);
        } else {
            assert_eq!(listing.shape(), vec![("conversation", main_size, Some(S))]);
        }
        // An agent's own tool event names its own file: an agent's, not the
        // conversation's.
        let own = s.work.put(&format!("{day}/rollout-h-{A}.jsonl"), b"{}\n");
        by_hook(&s, &event("PostToolUse", S, &[("transcript_path", &own), ("agent_id", A)]));
        let listing = s.app.list_of(if subs { 3 } else { 2 });
        assert!(listing.entries.iter().any(|e| e.size == 3 && e.kind == "agent"), "{:?}", listing.entries);
        assert_eq!(listing.entries.iter().filter(|e| e.kind == "conversation").count(), 1);
    }
}

#[cfg(unix)]
fn sudo(args: &[&str]) -> bool {
    Command::new("sudo").arg("-n").args(args).stdin(Stdio::null()).output().map(|o| o.status.success()).unwrap_or(false)
}

#[cfg(windows)]
fn junction(link: &Path, target: &Path) {
    let ran = Command::new("cmd.exe").args(["/d", "/c", "mklink", "/J"]).arg(link).arg(target).stdin(Stdio::null()).output().expect("mklink");
    assert!(ran.status.success(), "mklink failed");
}

#[test]
fn a_link_a_pipe_a_device_and_anothers_file_are_never_listed() {
    let _serial = one_at_a_time();
    let mut s = served("links", Some(word_beside()));
    let outside = Folder::new("outside-links");
    let secret = outside.put("secret.jsonl", b"a file no event named\n");
    let main = s.work.put("c/main.jsonl", b"m\n");
    s.work.put("c/main/kept.jsonl", b"kept\n");
    // What an event may name and must never be listed.
    let mut named: Vec<String> = vec![s.work.put("c/key.txt", b"not a jsonl file\n"), "main.jsonl".to_string(), "c/main.jsonl".to_string()];
    #[cfg(unix)]
    {
        let fifo = s.work.path("c/main/pipe.jsonl");
        assert!(Command::new("mkfifo").arg(&fifo).status().expect("mkfifo").success());
        std::os::unix::fs::symlink(&secret, s.work.path("c/main/link.jsonl")).expect("a link to a file");
        std::os::unix::fs::symlink(&outside.0, s.work.path("c/main/folder")).expect("a link to a folder");
        std::os::unix::fs::symlink("/dev/null", s.work.path("c/main/null.jsonl")).expect("a link to a device");
        std::os::unix::fs::symlink(&secret, s.work.path("c/named-link.jsonl")).expect("a named link");
        // The folder beside a named file is a link: it is not walked.
        std::os::unix::fs::symlink(&outside.0, s.work.path("c/linked")).expect("a link beside");
        named.push(text(&s.work.path("c/linked.jsonl")));
        named.push(text(&fifo));
        named.push(text(&s.work.path("c/named-link.jsonl")));
        named.push("/dev/null".to_string());
        // A file of another user's, and a device node, where sudo answers
        // with no password (the hosted runners).
        let theirs = s.work.put("c/main/theirs.jsonl", b"another user's\n");
        if sudo(&["chown", "nobody", &theirs]) {
            named.push(theirs);
            if cfg!(target_os = "linux") {
                let node = text(&s.work.path("c/main/device.jsonl"));
                assert!(sudo(&["mknod", &node, "c", "1", "3"]), "a device node");
                named.push(node);
            }
        } else {
            fs::remove_file(&theirs).expect("remove it");
            let _ = writeln!(std::io::stderr(), "UNI44: no sudo here, another user's file was not tried");
        }
    }
    #[cfg(windows)]
    {
        junction(&s.work.path("c/main/folder"), &outside.0);
        // The folder beside a named file is a junction: it is not walked.
        junction(&s.work.path("c/linked"), &outside.0);
        named.push(text(&s.work.path("c/linked.jsonl")));
        if std::os::windows::fs::symlink_file(&secret, s.work.path("c/main/link.jsonl")).is_ok() {
            named.push(text(&s.work.path("c/main/link.jsonl")));
        }
        named.push(text(&s.work.path("c/NUL.jsonl")));
        named.push(format!("\\\\localhost\\{}", secret.replacen(':', "$", 1)));
        named.push(format!("\\\\.\\pipe\\{MARK}.jsonl"));
    }
    for path in &named {
        by_hook(&s, &event("PreToolUse", S, &[("transcript_path", path)]));
    }
    by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
    let listing = s.app.list_of(2);
    assert_eq!(listing.sizes(), vec![2, 5], "only the conversation and the plain file beside it: {:?}", listing.entries);
    assert!(!listing.cut);
}

#[test]
fn the_bounds_of_a_list_and_of_a_read() {
    let _serial = one_at_a_time();
    let mut s = served("bounds", Some(word_beside()));
    let main = s.work.put("c/main.jsonl", b"0123456789");
    for i in 0..512 {
        s.work.put(&format!("c/main/subagents/agent-{i:04}.jsonl"), b"x\n");
    }
    by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
    // 513 files: 512 entries, the conversation first, and said to be cut.
    let listing = s.app.list_of(512);
    assert_eq!((listing.entries.len(), listing.cut), (512, true));
    assert_eq!(listing.entries[0].kind, "conversation");
    let numbers: std::collections::BTreeSet<u64> = listing.entries.iter().map(|e| e.n).collect();
    assert_eq!(numbers.len(), 512, "no number twice");

    let (gen, n) = (listing.gen, listing.entries[0].n);
    assert_eq!(s.app.read(gen, n, 4, 3), Ok((b"456".to_vec(), 10)));
    // Past the end: no bytes, the size.
    assert_eq!(s.app.read(gen, n, 10, 100), Ok((Vec::new(), 10)));
    assert_eq!(s.app.read(gen, n, 1000, 100), Ok((Vec::new(), 10)));
    // What a read refuses.
    assert_eq!(s.app.read(gen, n, 0, 0), Err("bad-field".to_string()));
    assert_eq!(s.app.read(gen, n, 0, MIB as u64 + 1), Err("bad-field".to_string()));
    assert_eq!(s.app.read(gen, 0, 0, 10), Err("bad-field".to_string()));
    assert_eq!(s.app.read(gen, 100_000, 0, 10), Err("not-found".to_string()));
    let id = s.app.id();
    let extra = s.app.call(msg("conversation.read", id, vec![("gen", Value::uint(gen)), ("n", Value::uint(n)), ("from", Value::uint(0)), ("max", Value::uint(1)), ("path", Value::str("x"))]));
    assert_eq!((t_of(&extra), code_of(&extra)), ("error", "bad-field"), "{}", extra.to_json());
    let id = s.app.id();
    let extra = s.app.call(msg("conversation.list", id, vec![("path", Value::str("x"))]));
    assert_eq!((t_of(&extra), code_of(&extra)), ("error", "bad-field"), "{}", extra.to_json());
    // An old generation.
    let newer = s.app.list();
    assert!(newer.gen > gen);
    assert_eq!(s.app.read(gen, n, 0, 10), Err("not-found".to_string()));
    assert_eq!(s.app.read(newer.gen, n, 0, 2), Ok((b"01".to_vec(), 10)));
}

#[test]
fn a_file_that_grows_is_cut_replaced_or_turned_into_a_link_between_a_list_and_a_read() {
    let _serial = one_at_a_time();
    let mut s = served("changes", Some(word_named()));
    let main = s.work.put("c/main.jsonl", b"first\n");
    by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
    let listing = s.app.list_of(1);
    let (gen, n) = (listing.gen, listing.entries[0].n);

    let mut file = fs::OpenOptions::new().append(true).open(&main).expect("open to append");
    file.write_all(b"second\n").expect("grow");
    drop(file);
    assert_eq!(s.app.read(gen, n, 6, 100), Ok((b"second\n".to_vec(), 13)));

    fs::OpenOptions::new().write(true).open(&main).expect("open to cut").set_len(3).expect("cut");
    assert_eq!(s.app.read(gen, n, 13, 100), Ok((Vec::new(), 3)));
    assert_eq!(s.app.read(gen, n, 0, 100), Ok((b"fir".to_vec(), 3)));

    // Another file under the same name: not the one listed.
    let other = s.work.put("c/other.tmp", b"another file\n");
    fs::rename(&other, &main).expect("replace it");
    assert_eq!(s.app.read(gen, n, 0, 100), Err("not-found".to_string()));
    let next = s.app.list();
    assert_eq!(next.sizes(), vec![13]);
    assert_ne!(next.entries[0].n, n, "a replaced file has a number of its own");
    assert_eq!(s.app.read(next.gen, next.entries[0].n, 0, 100), Ok((b"another file\n".to_vec(), 13)));

    // A link in its place, to a file the session never named.
    let outside = Folder::new("outside-changes");
    let secret = outside.put("secret.jsonl", b"never read\n");
    fs::remove_file(&main).expect("remove it");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&secret, &main).expect("a link");
    #[cfg(windows)]
    let linked = std::os::windows::fs::symlink_file(&secret, &main).is_ok();
    #[cfg(unix)]
    let linked = true;
    if linked {
        assert_eq!(s.app.read(next.gen, next.entries[0].n, 0, 100), Err("not-found".to_string()));
        assert_eq!(s.app.list().entries.len(), 0);
    }

    // Its folder exchanged for another with a file of the same name.
    let _ = fs::remove_file(&main);
    fs::write(&main, b"first\n").expect("back");
    let before = s.app.list();
    let kept = before.entries[0].n;
    fs::rename(s.work.path("c"), s.work.path("was")).expect("move the folder");
    s.work.put("c/main.jsonl", b"swapped\n");
    assert_eq!(s.app.read(before.gen, kept, 0, 100), Err("not-found".to_string()));
}

#[test]
fn one_read_at_a_time_and_the_terminal_still_answers() {
    let _serial = one_at_a_time();
    let mut s = served("busy", Some(word_named()));
    let content = bytes(2 * MIB, 7);
    let main = s.work.put("c/main.jsonl", &content);
    by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
    let listing = s.app.list_of(1);
    let (gen, n) = (listing.gen, listing.entries[0].n);
    s.app.attach();

    // Both asked before either is read: the first is still writing, so the
    // second is refused. A line typed is echoed all the same (where the echo
    // stands among the read's bytes is the next test's).
    let first = s.app.read_request(gen, n, 0, MIB as u64);
    let second = s.app.read_request(gen, n, 0, 16);
    let (first_id, second_id) = (num(&first, "id").expect("id"), num(&second, "id").expect("id"));
    s.app.data.clear();
    s.app.client.send(first).expect("the first read");
    s.app.client.send(second).expect("the second read");
    s.app.client.send_raw(1, b"hello\r").expect("type a line");
    let refused = s.app.answer(second_id);
    assert_eq!((t_of(&refused), code_of(&refused)), ("error", "busy"), "{}", refused.to_json());
    let done = s.app.answer(first_id);
    let (got, size) = s.app.chunk(&done, gen, n, 0);
    assert_eq!(size, 2 * MIB as u64);
    assert!(got == content[..MIB], "the first MiB, {} bytes", got.len());
    let until = Instant::now() + WAIT;
    while !String::from_utf8_lossy(&s.app.screen).contains("echo: hello") {
        assert!(s.app.pump(until), "the terminal never echoed");
    }
    // The slot is free again.
    assert_eq!(s.app.read(gen, n, MIB as u64, 4), Ok((content[MIB..MIB + 4].to_vec(), 2 * MIB as u64)));
}

/// Terminal output goes before the rest of a read: with a read blocked on a
/// connection nobody takes from, a typed line's echo is written after the
/// frame under way, not after the read. With the holder's wait for terminal
/// output removed, this was seen red on macOS only.
#[test]
fn terminal_output_goes_before_the_rest_of_a_read() {
    let _serial = one_at_a_time();
    let mut s = served("order", Some(word_named()));
    let content = bytes(MIB, 5);
    let main = s.work.put("c/main.jsonl", &content);
    by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
    let listing = s.app.list_of(1);
    let (gen, n) = (listing.gen, listing.entries[0].n);
    s.app.attach();
    // Several rounds: with no rule, which writer takes the connection next is
    // a race.
    for round in 0..8 {
        s.app.quiet();
        s.app.screen.clear();
        s.app.data.clear();
        let request = s.app.read_request(gen, n, 0, MIB as u64);
        let id = num(&request, "id").expect("id");
        s.app.client.send(request).expect("the read");
        s.app.client.send_raw(1, format!("line{round}\r").as_bytes()).expect("type a line");
        // Nothing is taken from the connection: the read blocks in a write,
        // and the echo waits to be written.
        std::thread::sleep(Duration::from_millis(500));
        let echo = format!("echo: line{round}");
        let until = Instant::now() + WAIT;
        while !String::from_utf8_lossy(&s.app.screen).contains(&echo) {
            assert!(s.app.pump(until), "round {round}: the terminal never echoed");
        }
        // The echo stands before the read's closing message, with half of the
        // read or more still to come (no system's connection holds that much).
        assert!(s.app.got.iter().all(|m| num(m, "re") != Some(id)), "round {round}: the read ended before the echo");
        let before = s.app.data.len();
        assert!(before < MIB / 2, "round {round}: {before} bytes of the read came before the echo");
        let done = s.app.answer(id);
        let (got, _) = s.app.chunk(&done, gen, n, 0);
        assert!(got == content, "round {round}: {} bytes", got.len());
    }
}

/// A session's files with no holder: the word its launch said.
fn noted(word: Value) -> Files {
    let mut files = Files::default();
    files.start(parse_word(&word));
    files
}

/// One event, noted as the holder notes it.
fn note(files: &mut Files, event: &str) {
    files.note(&json::parse(event.as_bytes()).expect("an event"));
}

/// One list, as the holder makes and answers it.
fn list_files(files: &mut Files) -> Listing {
    let walked = files.begin().run();
    listing_of(&files.finish(walked, 2))
}

#[test]
fn the_conversation_keeps_its_place_past_the_bound_of_names() {
    let _serial = one_at_a_time();
    let work = Folder::new("names");
    let main = work.put("c/main.jsonl", b"the conversation\n");
    let mut files = noted(word_named());
    note(&mut files, &event("SessionStart", S, &[("transcript_path", &main)]));
    let first = list_files(&mut files).entries;
    assert_eq!(first.len(), 1);
    // One agent file more than the names a session keeps (512), each event
    // naming both.
    for i in 0..513 {
        let agent = work.put(&format!("c/agent-{i:04}.jsonl"), b"x\n");
        note(&mut files, &event("SubagentStop", S, &[("transcript_path", &main), ("agent_transcript_path", &agent), ("agent_id", A)]));
    }
    let after = list_files(&mut files).entries;
    assert_eq!(after.len(), 512);
    assert_eq!(after[0], first[0], "the conversation is first still, its kind and number as they were");
    assert!(after[1..].iter().all(|e| e.kind == "agent"));
}

#[test]
fn a_file_that_leaves_a_list_and_comes_back_has_its_number() {
    let _serial = one_at_a_time();
    let work = Folder::new("numbers");
    let main = work.put("c/main.jsonl", b"m\n");
    // Written first, so no file beside it is older, and named to sort last
    // among files of one time: the one a full list leaves out.
    work.put("c/main/zz-old.jsonl", b"the oldest one\n");
    let mut files = noted(word_beside());
    note(&mut files, &event("SessionStart", S, &[("transcript_path", &main)]));
    let old = |listing: &Listing| listing.entries.iter().find(|e| e.size == 15).map(|e| e.n);
    let number = old(&list_files(&mut files)).expect("listed");
    let newer: Vec<String> = (0..511).map(|i| work.put(&format!("c/main/new-{i:04}.jsonl"), b"x\n")).collect();
    let cut = list_files(&mut files);
    assert_eq!((cut.entries.len(), cut.cut, old(&cut)), (512, true, None));
    fs::remove_file(&newer[0]).expect("one goes");
    let back = list_files(&mut files);
    assert_eq!((back.cut, old(&back)), (false, Some(number)));
}

#[test]
fn without_the_word_nothing_is_noted_and_a_word_that_breaks_a_rule_refuses_the_launch() {
    let _serial = one_at_a_time();
    let mut s = served("noword", None);
    let main = s.work.put("c/main.jsonl", b"m\n");
    by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
    by_hook(&s, &event("PreToolUse", S, &[("transcript_path", &main)]));
    assert_eq!(s.app.list().entries.len(), 0);

    let store = Folder::new("store-badword");
    let work = Folder::new("work-badword");
    let held = Held(hold(&store, "conv-badword-01"));
    let mut app = App::connect(&held.0, &APP);
    let field = |named: &[&str]| Value::obj(vec![("named", Value::strs(named))]);
    let mut bad = vec![
        Value::Bool(true),
        Value::str("transcript_path"),
        Value::obj(vec![]),
        field(&[]),
        field(&["a", "b", "c", "d", "e"]),
        field(&["a", "a"]),
        field(&["a.b"]),
        field(&["Path"]),
        Value::obj(vec![("named", Value::strs(&["a"])), ("beside", Value::Bool(false))]),
        Value::obj(vec![("named", Value::strs(&["a"])), ("other", Value::Bool(true))]),
    ];
    for (kind, id) in [("", "payload.id"), ("x", ""), ("x", "a..b"), ("x", "a.b.c.d.e"), ("X", "a")] {
        let first = Value::obj(vec![("type", Value::str(kind)), ("id", Value::str(id))]);
        bad.push(Value::obj(vec![("named", Value::strs(&["a"])), ("firstLine", first)]));
    }
    for word in bad {
        let request = launch_message(&mut app, &work, Some(word.clone()));
        let refused = app.call(request);
        assert_eq!((t_of(&refused), code_of(&refused)), ("error", "bad-field"), "{}: {}", word.to_json(), refused.to_json());
    }
    let request = launch_message(&mut app, &work, Some(word_beside()));
    let launched = app.call(request);
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
}

#[test]
fn a_connection_that_did_not_ack_it_may_not_ask() {
    let _serial = one_at_a_time();
    let store = Folder::new("store-noack");
    let held = Held(hold(&store, "conv-noack-01"));
    for caps in [&["core", "local"][..], &["core", "conversation"][..]] {
        let mut app = App::connect(&held.0, caps);
        let id = app.id();
        app.client.send(msg("conversation.list", id, vec![])).expect("ask");
        // A type the connection does not allow is refused with no `re`.
        let until = Instant::now() + WAIT;
        loop {
            if let Some(m) = app.got.iter().find(|m| t_of(m) == "error") {
                assert_eq!(code_of(m), "unknown-type", "{}", m.to_json());
                break;
            }
            assert!(app.pump(until), "no refusal");
        }
    }
}

/// The holder's threads now, as this system counts them.
fn threads(pid: u32) -> usize {
    #[cfg(target_os = "linux")]
    {
        let status = fs::read_to_string(format!("/proc/{pid}/status")).expect("the holder's status");
        status.lines().find_map(|l| l.strip_prefix("Threads:")).and_then(|n| n.trim().parse().ok()).expect("a count")
    }
    #[cfg(target_os = "macos")]
    {
        let ran = Command::new("/bin/ps").args(["-M", "-p", &pid.to_string()]).stdin(Stdio::null()).output().expect("ps");
        String::from_utf8_lossy(&ran.stdout).lines().count().saturating_sub(1)
    }
    #[cfg(windows)]
    {
        let ask = format!("(Get-Process -Id {pid}).Threads.Count");
        let ran = Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &ask]).stdin(Stdio::null()).output().expect("powershell");
        String::from_utf8_lossy(&ran.stdout).trim().parse().expect("a count")
    }
}

#[test]
fn a_list_and_a_read_of_a_mib_leave_no_thread_behind() {
    let _serial = one_at_a_time();
    let mut s = served("cost", Some(word_beside()));
    let content = bytes(MIB, 3);
    let main = s.work.put("c/main.jsonl", &content);
    for i in 0..200 {
        s.work.put(&format!("c/main/subagents/agent-{i:04}.jsonl"), b"x\n");
    }
    by_hook(&s, &event("SessionStart", S, &[("transcript_path", &main)]));
    let listing = s.app.list_of(201);
    let n = listing.entries[0].n;
    assert_eq!(s.app.read(listing.gen, n, 0, 1).map(|(b, _)| b.len()), Ok(1));
    // The threads of the reads before are gone by now.
    std::thread::sleep(Duration::from_millis(500));
    let before = threads(s.held.0.pid);

    let started = Instant::now();
    let listing = s.app.list();
    let listed = started.elapsed();
    let started = Instant::now();
    let (got, _) = s.app.read(listing.gen, n, 0, MIB as u64).expect("read a MiB");
    let read = started.elapsed();
    assert!(got == content, "{} bytes", got.len());

    let until = Instant::now() + WAIT;
    let mut after = threads(s.held.0.pid);
    while after > before && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(100));
        after = threads(s.held.0.pid);
    }
    assert!(after <= before, "threads {before} before, {after} after");
    let runner = std::env::var("ImageOS").unwrap_or_else(|_| "not a hosted runner".to_string());
    let line = format!(
        "UNI44 conversation files [{runner} {} {}]: list of {} entries {:.1} ms, read of 1 MiB {:.1} ms, threads {before} before and {after} after",
        std::env::consts::OS,
        std::env::consts::ARCH,
        listing.entries.len(),
        listed.as_secs_f64() * 1000.0,
        read.as_secs_f64() * 1000.0,
    );
    let _ = writeln!(std::io::stderr(), "{line}");
}
