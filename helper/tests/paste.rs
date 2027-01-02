//! The session's pictures through a holder (protocol section 15, capability
//! `paste`, from 2.1.3-beta.21; ADR-032; probe PH1's checks, here on each OS
//! the Helper job runs): a holder started with `hold --detach`, and test
//! connections standing in for the app. `file.put` and its bytes on the
//! paste channel put one picture into the session's own folder beside the
//! store (`<folder>/sessions/<sid>/paste`, the store being `<folder>/store`);
//! each refusal comes before a byte is taken, and the caps, a bad hash, a
//! byte past size, a stalled upload, a connection that lets go and the
//! session's end each leave nothing behind.
//!
//! From helper 0.5.0 (lane MACP41) every picture sent here is a real PNG or
//! JPEG (its type's own first bytes). On Linux the claims are as they were:
//! stored, read back by name, the modes, the 100 MiB. On a Mac the picture is
//! put on the pasteboard and never has a name; on Windows (stage 4) it is
//! stored under its name for the writer to read and removed once the writer
//! has ended: on both the claim is "stored, and the folder is empty". The
//! 100 MiB and the name already there stay claims on Windows too (the upload
//! is stored under its name, so the folder is measured). The module `mac`
//! below holds the rest of what a Mac does (the turn, the writer,
//! `signed-out`), the module `host_clipboard` what Windows does.

use aicc_helper::client::Client;
use aicc_helper::frame::{self, Body, Direction, Frame};
use aicc_helper::hello;
use aicc_helper::json::Value;
use aicc_helper::paste::{self, Sha256};
use aicc_helper::pids;
use aicc_helper::store::Record;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
/// The least a connection acks to send a picture (a helper tab on a remote
/// machine acks the rest it takes beside it).
const TAB_CAPS: [&str; 3] = ["core", "local", "paste"];
/// True where a stored picture keeps its name in the session's folder: Linux.
/// A Mac never gives one a name, and Windows removes it once its writer has
/// ended (helper 0.5.0, lane MACP41, stage 4): there the claim is "stored, and
/// the folder is empty".
const KEEPS_NAMES: bool = cfg!(not(any(target_os = "macos", windows)));

/// What the session's picture folder holds after the picture `name` was stored.
fn kept(name: &str) -> Vec<String> {
    if KEEPS_NAMES {
        vec![name.to_string()]
    } else {
        Vec::new()
    }
}

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here starts processes, one at a time (as in status.rs).
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A new, empty folder of this test, 0700 on macOS and Linux, removed when
/// dropped. The holder's store is `store` in it, so the session's picture
/// folder is in it too.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-paste-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("a folder");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).expect("the folder's mode");
        }
        Folder(dir)
    }

    fn store(&self) -> String {
        self.0.join("store").to_string_lossy().into_owned()
    }

    fn pictures(&self, sid: &str) -> PathBuf {
        self.0.join("sessions").join(sid).join("paste")
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// The names in `dir`, sorted; none when it is not there.
fn names(dir: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(dir).map(|r| r.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default();
    out.sort();
    out
}

/// Wait until `ok`, at most `wait`.
fn until(wait: Duration, mut ok: impl FnMut() -> bool) -> bool {
    let end = Instant::now() + wait;
    while Instant::now() < end {
        if ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    ok()
}

fn t_of(v: &Value) -> &str {
    v.get("t").and_then(Value::as_str).unwrap_or("")
}

fn num(v: &Value, key: &str) -> Option<u64> {
    v.get(key).and_then(Value::as_u64)
}

fn code_of(v: &Value) -> &str {
    v.get("code").and_then(Value::as_str).unwrap_or("")
}

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

fn sha_of(bytes: &[u8]) -> String {
    let mut s = Sha256::new();
    s.update(bytes);
    paste::hex(&s.finish())
}

/// A 6 by 4 JPEG, every pixel red 200, green 40, blue 40, made by
/// Windows' own encoder at quality 100.
const RED_JPEG_HEX: [&str; 14] = [
    "ffd8ffe000104a46494600010101006000600000ffdb0043000101010101010101010101010101010101010101010101",
    "0101010101010101010101010101010101010101010101010101010101010101010101010101010101ffdb0043010101",
    "010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101",
    "0101010101010101010101010101ffc00011080004000603012200021101031101ffc4001f0000010501010101010100",
    "000000000000000102030405060708090a0bffc400b5100002010303020403050504040000017d010203000411051221",
    "31410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a",
    "434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a9293949596979899",
    "9aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1",
    "f2f3f4f5f6f7f8f9faffc4001f0100030101010101010101010000000000000102030405060708090a0bffc400b51100",
    "020102040403040705040400010277000102031104052131061241510761711322328108144291a1b1c109233352f015",
    "6272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a63646566676869",
    "6a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4",
    "c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9faffda000c03010002110311003f00fc",
    "bfa28a2bf89cff00a803ffd9",
];

fn red_jpeg() -> Vec<u8> {
    let hex: String = RED_JPEG_HEX.concat();
    (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).expect("hex")).collect()
}

fn crc32_of(bytes: &[u8]) -> u32 {
    let mut c = 0xffff_ffffu32;
    for &b in bytes {
        c ^= u32::from(b);
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 };
        }
    }
    !c
}

/// One PNG chunk: its length, type, data and the CRC of type and data.
fn chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
    let mut typed = kind.to_vec();
    typed.extend_from_slice(data);
    let mut out = (data.len() as u32).to_be_bytes().to_vec();
    out.extend_from_slice(&typed);
    out.extend_from_slice(&crc32_of(&typed).to_be_bytes());
    out
}

/// A real PNG (one pixel, its data in one stored deflate block: any reader,
/// Windows' GDI+ included, decodes it), without its closing `IEND` chunk.
fn png_without_end() -> Vec<u8> {
    // The zlib stream of one row: filter byte 0 then one RGBA pixel.
    let raw = [0u8, 200, 40, 40, 255];
    let mut z = vec![0x78, 0x01, 0x01, raw.len() as u8, 0, !(raw.len() as u8), 0xff];
    z.extend_from_slice(&raw);
    let (mut a, mut b) = (1u32, 0u32);
    for &x in &raw {
        a = (a + u32::from(x)) % 65521;
        b = (b + a) % 65521;
    }
    z.extend_from_slice(&((b << 16) | a).to_be_bytes());
    let mut header = Vec::new();
    header.extend_from_slice(&1u32.to_be_bytes());
    header.extend_from_slice(&1u32.to_be_bytes());
    header.extend_from_slice(&[8, 6, 0, 0, 0]);
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    out.extend(chunk(b"IHDR", &header));
    out.extend(chunk(b"IDAT", &z));
    out
}

/// A PNG picture's bytes, a real one: `n` of them when `n` is at least its
/// smallest size plus 12 (a private ancillary chunk, `ruSt`, carries the
/// rest, which every reader skips), else the smallest size or
/// that plus 12. A test that sends it says its length (`len()`), never `n`.
fn picture(n: usize) -> Vec<u8> {
    let mut v = png_without_end();
    let end = chunk(b"IEND", &[]);
    let extra = n.saturating_sub(v.len() + end.len());
    if extra > 0 {
        let pad: Vec<u8> = (0..extra.saturating_sub(12)).map(|i| (i.wrapping_mul(31) + 7) as u8).collect();
        v.extend(chunk(b"ruSt", &pad));
    }
    v.extend(end);
    v
}

/// A JPEG picture's bytes, a real one (the red 6 by 4 above): `n` of them when
/// `n` is at least its size and the rest can be comment segments (4 bytes
/// of framing each, up to 65537), else the nearest length above.
fn jpeg(n: usize) -> Vec<u8> {
    let base = red_jpeg();
    let mut extra = n.saturating_sub(base.len());
    // After SOI and the JFIF application segment (2 + 2 + 16 bytes).
    let mut v = base[..20].to_vec();
    let mut k = 0usize;
    while extra > 0 {
        let size = extra.clamp(4, 65_537);
        let data = size - 4;
        v.extend_from_slice(&[0xff, 0xfe]);
        v.extend_from_slice(&((data + 2) as u16).to_be_bytes());
        v.extend((0..data).map(|i| ((i + k).wrapping_mul(17) + 3) as u8));
        k += 1;
        extra = extra.saturating_sub(size);
    }
    v.extend_from_slice(&base[20..]);
    v
}

/// Bytes that are no picture: none of a type's own first bytes.
#[allow(dead_code)]
fn junk(n: usize) -> Vec<u8> {
    (0..n).map(|i| (i.wrapping_mul(31) + 7) as u8).collect()
}

/// What the session's picture folder holds mid-upload: a partial file on
/// Windows and Linux, nothing on a Mac (the file has no name from the first byte).
fn partial(name: &str) -> Vec<String> {
    if cfg!(target_os = "macos") {
        Vec::new()
    } else {
        vec![name.to_string()]
    }
}

/// The program's whole environment for a launch: the search path (and on
/// Windows the system folder), never this test's environment wholesale.
fn minimal_env() -> Value {
    let mut env: Vec<(String, Value)> = Vec::new();
    for name in ["PATH", "SystemRoot"] {
        if let Ok(v) = std::env::var(name) {
            env.push((name.to_string(), Value::Str(v)));
        }
    }
    Value::Obj(env)
}

/// Start a detached holder; the record it printed. Its output goes to files
/// in the test's folder: a holder it starts outlives it, and would hold a pipe open.
fn hold(folder: &Folder, sid: &str) -> Record {
    hold_with(folder, sid, &[])
}

/// `hold`, with environment variables in the holder's environment (a build
/// with debug assertions reads some of them, `picture.rs`).
fn hold_with(folder: &Folder, sid: &str, envs: &[(&str, &str)]) -> Record {
    let out_path = folder.0.join(format!("detach-{sid}.out"));
    let err_path = folder.0.join(format!("detach-{sid}.err"));
    let status = Command::new(HELPER)
        .args(["hold", "--detach", "--store", &folder.store(), "--session", sid, "--away", "60"])
        .envs(envs.iter().copied())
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
    let v = aicc_helper::json::parse(stdout.trim().as_bytes()).unwrap_or_else(|e| panic!("hold printed {stdout:?} ({e:?})"));
    Record::from_value(&v).unwrap_or_else(|e| panic!("hold printed a record that does not read ({e}): {stdout}"))
}

/// A holder this test started, ended when dropped (quietly: a clean-up may
/// run while the test is failing). Declared after its folder, so it is
/// dropped before it.
struct Held(Record);

impl Drop for Held {
    fn drop(&mut self) {
        if !pids::alive(self.0.pid) {
            return;
        }
        if let Ok(mut client) = Client::to_record(&self.0, WAIT) {
            if client.ack().is_ok() && client.send(msg("term.end", 2, vec![])).is_ok() {
                until(WAIT, || !pids::alive(self.0.pid));
            }
        }
    }
}

/// A connection standing in for the app: the JSON messages it read and has
/// not looked at yet, and the terminal's output.
struct App {
    client: Client,
    got: Vec<Value>,
    out: Vec<u8>,
    next_id: u64,
}

impl App {
    fn connect(rec: &Record, caps: &[&str]) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, caps)).expect("ack the hello");
        App { client, got: Vec::new(), out: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    /// The next JSON message before `until`, the terminal's output kept on
    /// the way; None at the end of the stream, or when none came.
    fn read(&mut self, until: Instant) -> Option<Value> {
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return None;
            }
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => return Some(v),
                Ok(Some(Frame { channel: 1, body: Body::Raw(b) })) => self.out.extend_from_slice(&b),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => return None,
            }
        }
    }

    /// The answer to request `id`, one already read first.
    fn answer_to(&mut self, id: u64, wait: Duration) -> Value {
        if let Some(at) = self.got.iter().position(|m| num(m, "re") == Some(id)) {
            return self.got.remove(at);
        }
        let until = Instant::now() + wait;
        loop {
            match self.read(until) {
                Some(m) if num(&m, "re") == Some(id) => return m,
                Some(m) => self.got.push(m),
                None => panic!("no answer to request {id}; got {:?}", self.got.iter().map(Value::to_json).collect::<Vec<String>>()),
            }
        }
    }

    fn call(&mut self, v: Value) -> Value {
        let id = num(&v, "id").expect("a request id");
        self.client.send(v).expect("send a request");
        self.answer_to(id, WAIT)
    }

    /// A ping answered: the connection is still served.
    fn pings(&mut self) -> bool {
        let id = self.id();
        if self.client.send(msg("ping", id, vec![])).is_err() {
            return false;
        }
        let until = Instant::now() + WAIT;
        loop {
            match self.read(until) {
                Some(m) if num(&m, "re") == Some(id) => return t_of(&m) == "pong",
                Some(m) => self.got.push(m),
                None => return false,
            }
        }
    }

    /// Send `file.put`, then a ping, and wait for its pong, as the app does:
    /// the holder answers in order, so a refusal of the request comes first.
    /// Ok(id) when it was taken (no byte has been sent yet), else the refusal.
    fn put(&mut self, name: &str, size: u64, sha: &str) -> Result<u64, Value> {
        let id = self.id();
        self.client.send(msg("file.put", id, vec![("name", Value::str(name)), ("size", Value::uint(size)), ("sha256", Value::str(sha))])).expect("send file.put");
        assert!(self.pings(), "no pong after file.put");
        match self.got.iter().position(|m| num(m, "re") == Some(id)) {
            Some(at) => Err(self.got.remove(at)),
            None => Ok(id),
        }
    }

    /// `put` after an upload that ended on another connection or by a
    /// detach: sent again while the session's slot is still held (`busy`,
    /// which counts toward no budget), until WAIT. That upload is dropped on
    /// its own connection's thread, which removes its partial file and then
    /// gives the slot back (`Upload`'s `Drop` body runs before its fields
    /// are dropped), so its empty folder can be seen a moment before the
    /// slot is free.
    fn put_once_free(&mut self, name: &str, size: u64, sha: &str) -> Result<u64, Value> {
        let until = Instant::now() + WAIT;
        loop {
            match self.put(name, size, sha) {
                Err(v) if code_of(&v) == "busy" && Instant::now() < until => std::thread::sleep(Duration::from_millis(20)),
                other => return other,
            }
        }
    }

    /// The bytes on the paste channel, at most 64 KiB a frame.
    fn chunks(&mut self, bytes: &[u8]) {
        for c in bytes.chunks(65536) {
            self.client.send_raw(paste::CHANNEL, c).expect("send a chunk");
        }
    }

    /// True once the holder closed this connection, within `wait`.
    fn closed_within(&mut self, wait: Duration) -> bool {
        let until = Instant::now() + wait;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => self.got.push(v),
                Ok(Some(_)) => {}
                Ok(None) => return true,
                Err(e) if matches!(e.kind(), io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock) => return false,
                Err(_) => return true,
            }
        }
    }

    /// The terminal's output holds `text`, within `wait`: looked at after
    /// every frame, so it answers as soon as the text is there.
    fn shows(&mut self, text: &str, wait: Duration) -> bool {
        let until = Instant::now() + wait;
        loop {
            if String::from_utf8_lossy(&self.out).contains(text) {
                return true;
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return false;
            }
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => self.got.push(v),
                Ok(Some(Frame { channel: 1, body: Body::Raw(b) })) => self.out.extend_from_slice(&b),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => return String::from_utf8_lossy(&self.out).contains(text),
            }
        }
    }
}

/// Launch the fake CLI from `app`'s connection in `cwd`, then attach it from 0.
fn launch_and_attach(app: &mut App, cwd: &Path) {
    let id = app.id();
    let launched = app.call(msg(
        "term.launch",
        id,
        vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.to_string_lossy().into_owned())), ("env", minimal_env()), ("cols", Value::uint(100)), ("rows", Value::uint(30))],
    ));
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    assert!(app.shows("FAKE-CLI READY", WAIT), "the fake CLI's banner never came");
}

#[test]
fn a_picture_round_trips_into_the_sessions_own_folder_and_replaces_the_one_before() {
    let _serial = one_at_a_time();
    let folder = Folder::new("round");
    let sid = "paste-round-01";
    let held = Held(hold(&folder, sid));
    let mut app = App::connect(&held.0, &TAB_CAPS);
    assert!(app.client.hello.caps.iter().any(|c| c == "paste"), "the hello offers no paste: {:?}", app.client.hello.caps);
    launch_and_attach(&mut app, &folder.0);
    let dir = folder.pictures(sid);
    let bytes = picture(150_000);
    let id = app.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).unwrap_or_else(|r| panic!("refused: {}", r.to_json()));
    app.chunks(&bytes);
    let stored = app.answer_to(id, WAIT);
    // The hash only: no path, and nothing typed.
    assert_eq!(stored.to_json(), format!("{{\"t\":\"file.stored\",\"re\":{id},\"sha256\":\"{}\"}}", sha_of(&bytes)));
    // A Mac keeps no name for it and Windows removes it once its writer has
    // ended: stored, and the folder is empty. Linux keeps it, whole.
    assert_eq!(names(&dir), kept("paste-1.png"));
    if KEEPS_NAMES {
        assert_eq!(fs::read(dir.join("paste-1.png")).expect("the picture"), bytes);
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = |p: &Path| fs::metadata(p).expect("a mode").permissions().mode() & 0o777;
        assert_eq!(mode(&dir.join("paste-1.png")), 0o600);
        for f in [dir.clone(), folder.0.join("sessions").join(sid), folder.0.join("sessions")] {
            assert_eq!(mode(&f), 0o700, "{}", f.display());
        }
    }
    // Typed input is not held up while a picture is being sent, and the next
    // picture replaces the one before.
    let jpg = jpeg(70_000);
    let id = app.put("paste-2.jpg", jpg.len() as u64, &sha_of(&jpg)).unwrap_or_else(|r| panic!("refused: {}", r.to_json()));
    app.chunks(&jpg[..65536]);
    app.client.send_raw(1, b"during\r").expect("type");
    assert!(app.shows("echo: during", WAIT), "typed input waited behind the picture");
    app.chunks(&jpg[65536..]);
    assert_eq!(t_of(&app.answer_to(id, WAIT)), "file.stored");
    assert_eq!(names(&dir), kept("paste-2.jpg"));
    assert!(app.pings());
}

#[test]
fn every_refusal_comes_before_a_byte_and_the_connection_goes_on() {
    let _serial = one_at_a_time();
    let folder = Folder::new("refusals");
    let sid = "paste-refuse-01";
    let held = Held(hold(&folder, sid));
    let dir = folder.pictures(sid);
    let small = picture(10);
    let sha = sha_of(&small);
    let mut app = App::connect(&held.0, &TAB_CAPS);
    // Before a launch: not-found.
    assert_eq!(code_of(&app.put("paste-1.png", 10, &sha).unwrap_err()), "not-found");
    launch_and_attach(&mut app, &folder.0);
    // The request's own rules: bad-field and too-large.
    for (name, size, code) in [("paste-01.png", 10u64, "bad-field"), ("../paste-1.png", 10, "bad-field"), ("paste-1.gif", 10, "bad-field"), ("paste-1.png", 0, "bad-field"), ("paste-1.png", paste::MAX_PICTURE + 1, "too-large")] {
        let refusal = app.put(name, size, &sha).unwrap_err();
        assert_eq!(code_of(&refusal), code, "{name} {size}: {}", refusal.to_json());
    }
    // A name there already: bad-field. (A Mac keeps no name, so none is there;
    // Windows removed it once its writer had ended, so one is put there by hand.)
    let id = app.put("paste-2.png", small.len() as u64, &sha).expect("taken");
    app.chunks(&small);
    assert_eq!(t_of(&app.answer_to(id, WAIT)), "file.stored");
    #[cfg(windows)]
    {
        fs::write(dir.join("paste-2.png"), b"a picture of that name").expect("a name put there by hand");
    }
    #[cfg(not(target_os = "macos"))]
    assert_eq!(code_of(&app.put("paste-2.png", 10, &sha).unwrap_err()), "bad-field");
    #[cfg(windows)]
    {
        fs::remove_file(dir.join("paste-2.png")).expect("take the name away again");
    }
    // The folder's 100 MiB with what it holds (a sparse file stands in): one
    // byte more is too large. (A Mac holds nothing, so has no sum to cap.)
    #[cfg(not(target_os = "macos"))]
    {
        let big = fs::File::create(dir.join("paste-9.png")).expect("a big file");
        // On Windows nothing else is kept in the folder (its writer's end removed the picture), so the
        // sparse file alone leaves less room than the 11 bytes asked for.
        let room: u64 = if cfg!(windows) { 5 } else { 20 };
        big.set_len(paste::MAX_HELD - room).expect("its size");
        drop(big);
        assert_eq!(code_of(&app.put("paste-3.png", 11, &sha).unwrap_err()), "too-large");
        fs::remove_file(dir.join("paste-9.png")).expect("remove the big file");
    }
    // One at a time: a second picture while one is being sent is busy, from any connection.
    let open = app.put("paste-4.png", small.len() as u64, &sha).expect("taken");
    assert_eq!(code_of(&app.put("paste-5.png", 10, &sha).unwrap_err()), "busy");
    app.chunks(&small);
    assert_eq!(t_of(&app.answer_to(open, WAIT)), "file.stored");
    // A connection that acked paste but is not attached: not-connected.
    let mut other = App::connect(&held.0, &TAB_CAPS);
    assert_eq!(code_of(&other.put("paste-6.png", 10, &sha).unwrap_err()), "not-connected");
    assert!(other.pings());
    // Every refusal came before a byte was taken: nothing but the stored
    // picture (on Linux), and the connection is still served.
    assert_eq!(names(&dir), kept("paste-4.png"));
    assert!(app.pings());
    // A connection that did not ack paste: unknown-type, and it is closed.
    let mut plain = App::connect(&held.0, &["core", "local"]);
    let id = plain.id();
    plain.client.send(msg("file.put", id, vec![("name", Value::str("paste-7.png")), ("size", Value::uint(10)), ("sha256", Value::str(&sha))])).expect("send");
    assert!(plain.closed_within(WAIT), "a connection without paste was not closed");
    assert!(plain.got.iter().any(|m| code_of(m) == "unknown-type"), "{:?}", plain.got.iter().map(Value::to_json).collect::<Vec<String>>());
}

#[test]
fn a_bad_hash_a_byte_past_size_and_bytes_with_no_picture_leave_nothing() {
    let _serial = one_at_a_time();
    let folder = Folder::new("nothing");
    let sid = "paste-nothing-01";
    let held = Held(hold(&folder, sid));
    let dir = folder.pictures(sid);
    let mut app = App::connect(&held.0, &TAB_CAPS);
    launch_and_attach(&mut app, &folder.0);
    let bytes = picture(1000);
    // A bad hash: bad-field after the last byte, nothing kept, the connection goes on.
    let id = app.put("paste-1.png", 1000, &sha_of(b"another picture")).expect("taken");
    app.chunks(&bytes);
    assert_eq!(code_of(&app.answer_to(id, WAIT)), "bad-field");
    assert_eq!(names(&dir), Vec::<String>::new());
    assert!(app.pings());
    // A byte past size: too-large, and no partial file.
    let id = app.put("paste-2.png", 999, &sha_of(&bytes[..999])).expect("taken");
    app.chunks(&bytes);
    assert_eq!(code_of(&app.answer_to(id, WAIT)), "too-large");
    assert_eq!(names(&dir), Vec::<String>::new());
    assert!(app.pings());
    // Bytes on the paste channel with no picture being sent: bad-frame, and a close.
    app.chunks(b"stray");
    assert!(app.closed_within(WAIT), "stray bytes on the paste channel did not close the connection");
    assert!(app.got.iter().any(|m| code_of(m) == "bad-frame"));
}

#[test]
fn a_stalled_upload_ends_with_timeout_and_the_connection_goes_on() {
    let _serial = one_at_a_time();
    let folder = Folder::new("stall");
    let sid = "paste-stall-01";
    let held = Held(hold(&folder, sid));
    let dir = folder.pictures(sid);
    let mut app = App::connect(&held.0, &TAB_CAPS);
    launch_and_attach(&mut app, &folder.0);
    let bytes = picture(1000);
    let started = Instant::now();
    let id = app.put("paste-1.png", 1000, &sha_of(&bytes)).expect("taken");
    app.chunks(&bytes[..400]);
    assert_eq!(names(&dir), partial(".part-1"));
    let answer = app.answer_to(id, paste::CHUNK_WAIT + WAIT);
    assert_eq!(code_of(&answer), "timeout", "{}", answer.to_json());
    assert!(started.elapsed() >= paste::CHUNK_WAIT - Duration::from_millis(300), "timed out after {:?}", started.elapsed());
    assert_eq!(names(&dir), Vec::<String>::new());
    // The connection goes on, and the next picture is taken.
    assert!(app.pings());
    let id = app.put("paste-2.png", 1000, &sha_of(&bytes)).expect("taken after the timeout");
    app.chunks(&bytes);
    assert_eq!(t_of(&app.answer_to(id, WAIT)), "file.stored");
}

#[test]
fn a_frame_begun_before_the_next_chunk_is_due_is_read_whole_and_the_overdue_upload_ends_with_the_link_up() {
    let _serial = one_at_a_time();
    let folder = Folder::new("midframe");
    let sid = "paste-midframe-01";
    let held = Held(hold(&folder, sid));
    let dir = folder.pictures(sid);
    let mut app = App::connect(&held.0, &TAB_CAPS);
    launch_and_attach(&mut app, &folder.0);
    let bytes = picture(1000);
    let id = app.put("paste-1.png", 1000, &sha_of(&bytes)).expect("taken");
    // The holder takes the chunk once it is sent, so the next one is due no
    // earlier than CHUNK_WAIT (CHUNK_WAIT_TEST in this build) after this.
    let sent = Instant::now();
    app.chunks(&bytes[..400]);
    // 64 KiB of typed input in one frame on the terminal channel, as a large
    // text paste sends it: lines of 256 bytes, each ended by Enter.
    let mut typed = Vec::with_capacity(frame::MAX_RAW);
    for i in 0..frame::MAX_RAW / 256 {
        typed.extend_from_slice(format!("{:<255}\r", format!("typed while a picture waits {i:03}")).as_bytes());
    }
    let whole = frame::encode(&Frame::raw(1, typed), Direction::AppToHelper).expect("a frame");
    // Its 9 header bytes 500 ms before the chunk is due, the rest 1 s later:
    // the frame is still arriving when the chunk wait runs out.
    std::thread::sleep((sent + paste::CHUNK_WAIT - Duration::from_millis(500)).saturating_duration_since(Instant::now()));
    app.client.send_bytes(&whole[..9]).expect("send the frame's header");
    std::thread::sleep(Duration::from_secs(1));
    let rest = app.client.send_bytes(&whole[9..]);
    // The upload's own timeout answer, not a close: the frame was read whole.
    let answer = app.answer_to(id, WAIT);
    assert_eq!((t_of(&answer), code_of(&answer)), ("error", "timeout"), "{}", answer.to_json());
    rest.expect("send the rest of the frame");
    assert_eq!(names(&dir), Vec::<String>::new());
    assert!(app.pings(), "the connection did not go on after the overdue upload's timeout");
}

#[test]
fn a_connection_that_lets_go_mid_picture_leaves_nothing_and_the_folder_goes_at_the_end() {
    let _serial = one_at_a_time();
    let folder = Folder::new("letgo");
    let sid = "paste-letgo-01";
    let held = Held(hold(&folder, sid));
    let dir = folder.pictures(sid);
    let bytes = picture(1000);
    let mut app = App::connect(&held.0, &TAB_CAPS);
    launch_and_attach(&mut app, &folder.0);
    // A detach mid-picture: its partial file goes.
    app.put("paste-1.png", 1000, &sha_of(&bytes)).expect("taken");
    app.chunks(&bytes[..300]);
    assert_eq!(names(&dir), partial(".part-1"));
    let id = app.id();
    assert_eq!(t_of(&app.call(msg("term.detach", id, vec![]))), "term.detached");
    assert!(until(WAIT, || names(&dir).is_empty()), "left {:?}", names(&dir));
    // A replacement mid-picture: the same.
    let mut first = App::connect(&held.0, &TAB_CAPS);
    let id = first.id();
    assert_eq!(t_of(&first.call(msg("term.attach", id, vec![("from", Value::uint(0))]))), "term.attached");
    first.put_once_free("paste-2.png", 1000, &sha_of(&bytes)).expect("taken");
    first.chunks(&bytes[..300]);
    let mut second = App::connect(&held.0, &TAB_CAPS);
    let id = second.id();
    assert_eq!(t_of(&second.call(msg("term.attach", id, vec![("from", Value::uint(0))]))), "term.attached");
    assert!(first.closed_within(WAIT), "the replaced connection was not closed");
    assert!(until(WAIT, || names(&dir).is_empty()), "left {:?}", names(&dir));
    // A picture stored, then the session's end: the folder goes with it.
    let id = second.put_once_free("paste-3.png", 1000, &sha_of(&bytes)).expect("taken");
    second.chunks(&bytes);
    assert_eq!(t_of(&second.answer_to(id, WAIT)), "file.stored");
    assert_eq!(names(&dir), kept("paste-3.png"));
    let id = second.id();
    assert_eq!(t_of(&second.call(msg("term.end", id, vec![]))), "term.ended");
    assert!(until(WAIT, || !pids::alive(held.0.pid)), "the holder did not end");
    assert!(!dir.exists(), "the session's picture folder is still there: {:?}", names(&dir));
}

/// On a Windows host a stored picture is put on the host's clipboard
/// (2.1.3-beta.30, plan step L4.6; ADR-032 R1 and PR4), for the CLI's own
/// clipboard paste there: CF_DIB, which Claude Code reads, and for a PNG the
/// registered `PNG` format holding the picture's own bytes. The holder's
/// window station is this test's (the holder is its descendant), so the
/// test reads the clipboard the holder wrote.
///
/// From helper 0.5.0 (lane MACP41, stage 4) the holder offers `picture` there
/// and no longer `clipboard`, and the stored file is removed once the writer
/// has ended, whatever the writer answered: the session's picture folder is
/// empty after a picture shown, refused, failed, cut off or left by a holder
/// that was killed.
#[cfg(windows)]
mod host_clipboard {
    use super::*;
    use aicc_helper::hostclip;
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW};
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};

    /// The standard clipboard format of a device-independent bitmap.
    const CF_DIB: u32 = 8;

    /// The clipboard, opened by this test and closed when dropped. Another
    /// process may hold it for a moment, so the open is tried for 5 s.
    struct Opened;

    impl Opened {
        fn new() -> Opened {
            let until = Instant::now() + Duration::from_secs(5);
            loop {
                if unsafe { OpenClipboard(std::ptr::null_mut()) } != 0 {
                    return Opened;
                }
                assert!(Instant::now() < until, "the clipboard could not be opened in 5 s");
                std::thread::sleep(Duration::from_millis(50));
            }
        }

        /// The clipboard's data in `format`, as many bytes as its memory
        /// holds (Windows may round that up); None when it has none.
        fn bytes(&self, format: u32) -> Option<Vec<u8>> {
            unsafe {
                if IsClipboardFormatAvailable(format) == 0 {
                    return None;
                }
                let memory = GetClipboardData(format);
                if memory.is_null() {
                    return None;
                }
                let size = GlobalSize(memory);
                let at = GlobalLock(memory) as *const u8;
                if at.is_null() {
                    return None;
                }
                let out = std::slice::from_raw_parts(at, size).to_vec();
                GlobalUnlock(memory);
                Some(out)
            }
        }
    }

    impl Drop for Opened {
        fn drop(&mut self) {
            unsafe { CloseClipboard() };
        }
    }

    /// Empty the clipboard, so nothing an earlier write left can pass for
    /// the holder's.
    fn empty_the_clipboard() {
        let _opened = Opened::new();
        unsafe { EmptyClipboard() };
    }

    /// The registered `PNG` format's number.
    fn png_format() -> u32 {
        let name: Vec<u16> = "PNG".encode_utf16().chain(std::iter::once(0)).collect();
        unsafe { RegisterClipboardFormatW(name.as_ptr()) }
    }

    fn crc32(bytes: &[u8]) -> u32 {
        let mut c = 0xffff_ffffu32;
        for &b in bytes {
            c ^= u32::from(b);
            for _ in 0..8 {
                c = if c & 1 != 0 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 };
            }
        }
        !c
    }

    fn adler32(bytes: &[u8]) -> u32 {
        let (mut a, mut b) = (1u32, 0u32);
        for &x in bytes {
            a = (a + u32::from(x)) % 65521;
            b = (b + a) % 65521;
        }
        (b << 16) | a
    }

    /// A PNG of `width` by `height` pixels, `rgba` row by row from the top,
    /// 8 bits a channel, its data stored (not compressed) so this test needs
    /// no compressor.
    fn png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
        let mut raw = Vec::new();
        for row in rgba.chunks(width as usize * 4) {
            raw.push(0);
            raw.extend_from_slice(row);
        }
        assert!(raw.len() <= 65535, "one stored block holds the whole picture");
        let len = raw.len() as u16;
        let mut z = vec![0x78, 0x01, 0x01];
        z.extend_from_slice(&len.to_le_bytes());
        z.extend_from_slice(&(!len).to_le_bytes());
        z.extend_from_slice(&raw);
        z.extend_from_slice(&adler32(&raw).to_be_bytes());
        let mut header = Vec::new();
        header.extend_from_slice(&width.to_be_bytes());
        header.extend_from_slice(&height.to_be_bytes());
        header.extend_from_slice(&[8, 6, 0, 0, 0]);
        let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
        for (kind, data) in [(b"IHDR", header), (b"IDAT", z), (b"IEND", Vec::new())] {
            out.extend_from_slice(&(data.len() as u32).to_be_bytes());
            let mut typed = kind.to_vec();
            typed.extend_from_slice(&data);
            out.extend_from_slice(&typed);
            out.extend_from_slice(&crc32(&typed).to_be_bytes());
        }
        out
    }

    /// A CF_DIB read back: its width and height and its pixels as BGRA rows
    /// from the top, after checking it is the plain form this side writes
    /// (a 40-byte header, one plane, 32 bits a pixel, no compression, rows
    /// from the bottom).
    fn read_dib(dib: &[u8]) -> (u32, u32, Vec<Vec<u8>>) {
        let u32_at = |i: usize| u32::from_le_bytes([dib[i], dib[i + 1], dib[i + 2], dib[i + 3]]);
        let u16_at = |i: usize| u16::from_le_bytes([dib[i], dib[i + 1]]);
        assert!(dib.len() >= 40, "a CF_DIB of {} bytes", dib.len());
        assert_eq!(u32_at(0), 40, "the header's size");
        let (width, height) = (u32_at(4) as i32, u32_at(8) as i32);
        assert!(width > 0 && height > 0, "{width} by {height}: rows from the bottom have a positive height");
        assert_eq!((u16_at(12), u16_at(14), u32_at(16)), (1, 32, 0), "one plane, 32 bits, BI_RGB");
        let (width, height) = (width as u32, height as u32);
        let row = width as usize * 4;
        assert!(dib.len() >= 40 + row * height as usize, "a CF_DIB of {} bytes for {width} by {height}", dib.len());
        let mut rows: Vec<Vec<u8>> = (0..height as usize).map(|r| dib[40 + r * row..40 + (r + 1) * row].to_vec()).collect();
        rows.reverse();
        (width, height, rows)
    }

    /// Store `bytes` as `name` through a holder of `sid`: its answer, and the
    /// names in the session's picture folder then (the folder goes with the
    /// session, when the holder is ended on the way out).
    fn store(folder: &Folder, sid: &str, name: &str, bytes: &[u8]) -> (Value, Vec<String>) {
        let held = Held(hold(folder, sid));
        let mut app = App::connect(&held.0, &TAB_CAPS);
        launch_and_attach(&mut app, &folder.0);
        let id = app.put(name, bytes.len() as u64, &sha_of(bytes)).unwrap_or_else(|r| panic!("refused: {}", r.to_json()));
        app.chunks(bytes);
        let answer = app.answer_to(id, WAIT);
        assert!(app.pings(), "the connection is not served after the picture");
        (answer, names(&folder.pictures(sid)))
    }

    #[test]
    fn the_holder_offers_picture_in_the_systems_place_and_no_longer_clipboard() {
        let _serial = one_at_a_time();
        let folder = Folder::new("clip-caps");
        let held = Held(hold(&folder, "paste-clip-caps-01"));
        let app = App::connect(&held.0, &TAB_CAPS);
        let caps = app.client.hello.caps.clone();
        assert!(caps.iter().any(|c| c == "picture"), "the hello offers no picture: {caps:?}");
        assert!(!caps.iter().any(|c| c == "clipboard"), "the hello still offers clipboard: {caps:?}");
        assert_eq!(caps[10], "picture", "the system's own place of the one list: {caps:?}");
    }

    #[test]
    fn a_png_is_put_on_the_hosts_clipboard_as_a_bitmap_and_as_itself() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-png");
        // Red, green, blue on the top row; white, black, grey under them.
        let rgba = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255];
        let bytes = png(3, 2, &rgba);
        let (answer, left) = store(&folder, "paste-clip-png-01", "paste-1.png", &bytes);
        assert_eq!(t_of(&answer), "file.stored", "{}", answer.to_json());
        // Shown, and the folder is empty: the file went once the writer had ended.
        assert_eq!(left, Vec::<String>::new(), "a picture is left in the session's folder after it was put on the clipboard");
        let opened = Opened::new();
        let dib = opened.bytes(CF_DIB).expect("no CF_DIB on the clipboard");
        let png_bytes = opened.bytes(png_format()).expect("no PNG on the clipboard");
        drop(opened);
        let (width, height, rows) = read_dib(&dib);
        assert_eq!((width, height), (3, 2));
        assert_eq!(rows[0], vec![0, 0, 255, 255, 0, 255, 0, 255, 255, 0, 0, 255], "the top row, as BGRA");
        assert_eq!(rows[1], vec![255, 255, 255, 255, 0, 0, 0, 255, 128, 128, 128, 255], "the bottom row, as BGRA");
        assert!(png_bytes.len() >= bytes.len() && png_bytes[..bytes.len()] == bytes[..], "the PNG format does not hold the picture's own bytes");
    }

    #[test]
    fn a_jpeg_is_put_on_the_hosts_clipboard_as_a_bitmap_alone() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-jpg");
        let (answer, left) = store(&folder, "paste-clip-jpg-01", "paste-1.jpg", &red_jpeg());
        assert_eq!(t_of(&answer), "file.stored", "{}", answer.to_json());
        assert_eq!(left, Vec::<String>::new(), "a picture is left in the session's folder after it was put on the clipboard");
        let opened = Opened::new();
        let dib = opened.bytes(CF_DIB).expect("no CF_DIB on the clipboard");
        let png_bytes = opened.bytes(png_format());
        drop(opened);
        assert!(png_bytes.is_none(), "a JPEG was put on the clipboard as a PNG");
        let (width, height, rows) = read_dib(&dib);
        assert_eq!((width, height), (6, 4));
        let near = |got: u8, want: u8| got.abs_diff(want) <= 12;
        for row in &rows {
            for px in row.chunks(4) {
                assert!(near(px[0], 40) && near(px[1], 40) && near(px[2], 200), "a pixel read {px:?} (BGRA), not about 40, 40, 200");
            }
        }
    }

    #[test]
    fn a_picture_windows_cannot_read_is_refused_and_bytes_of_no_picture_are_wrong_type_and_neither_is_kept() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-bad");
        // A PNG's signature, then nothing a PNG holds.
        let mut broken = b"\x89PNG\r\n\x1a\n".to_vec();
        broken.extend(std::iter::repeat(0x5a).take(500));
        let (answer, left) = store(&folder, "paste-clip-bad-01", "paste-1.png", &broken);
        assert_eq!(code_of(&answer), "io", "{}", answer.to_json());
        let text = answer.get("text").and_then(Value::as_str).unwrap_or("");
        assert!(text.contains("clipboard"), "{text}");
        // Nothing is kept: the refusal is the clipboard's, and the writer has ended.
        assert_eq!(left, Vec::<String>::new());
        // Bytes that do not begin as their name's type says are refused, as a
        // Mac refuses them (`wrong-type`), before any writer starts, and put on
        // no clipboard: `file.stored` says the picture is where the assistant reads it.
        let folder = Folder::new("clip-none");
        let (answer, left) = store(&folder, "paste-clip-none-01", "paste-1.png", &junk(1000));
        assert_eq!(code_of(&answer), "wrong-type", "{}", answer.to_json());
        assert_eq!(left, Vec::<String>::new());
        let opened = Opened::new();
        assert!(opened.bytes(CF_DIB).is_none(), "bytes of no picture were put on the clipboard");
    }

    #[test]
    fn a_link_cut_after_the_picture_was_stored_leaves_the_folder_empty() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-cut");
        let sid = "paste-clip-cut-01";
        let held = Held(hold(&folder, sid));
        let dir = folder.pictures(sid);
        let bytes = picture(20_000);
        let mut app = App::connect(&held.0, &TAB_CAPS);
        launch_and_attach(&mut app, &folder.0);
        let id = app.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).expect("taken");
        app.chunks(&bytes);
        assert_eq!(t_of(&app.answer_to(id, WAIT)), "file.stored");
        // The file went before `file.stored` was written (once the writer had
        // ended), so a link cut after it has nothing of the picture to clean up.
        assert_eq!(names(&dir), Vec::<String>::new(), "the picture was still in the folder when file.stored was written");
        drop(app);
        assert_eq!(names(&dir), Vec::<String>::new());
        // The session goes on: another connection attaches and sends the next picture.
        let mut again = App::connect(&held.0, &TAB_CAPS);
        let id = again.id();
        assert_eq!(t_of(&again.call(msg("term.attach", id, vec![("from", Value::uint(0))]))), "term.attached");
        let next = jpeg(30_000);
        let id = again.put_once_free("paste-2.jpg", next.len() as u64, &sha_of(&next)).expect("taken after the link was cut");
        again.chunks(&next);
        assert_eq!(t_of(&again.answer_to(id, WAIT)), "file.stored");
        assert_eq!(names(&dir), Vec::<String>::new());
    }

    #[test]
    fn a_holder_killed_after_its_writer_ended_leaves_the_folder_empty() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-killed");
        let sid = "paste-clip-killed-01";
        let held = Held(hold(&folder, sid));
        let dir = folder.pictures(sid);
        let bytes = picture(20_000);
        let mut app = App::connect(&held.0, &TAB_CAPS);
        launch_and_attach(&mut app, &folder.0);
        let id = app.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).expect("taken");
        app.chunks(&bytes);
        assert_eq!(t_of(&app.answer_to(id, WAIT)), "file.stored");
        // The file went before `file.stored` was written, so a kill after it has nothing to leave.
        assert_eq!(names(&dir), Vec::<String>::new(), "the picture was still in the folder when file.stored was written");
        // The holder is ended from outside, with no chance to clean up.
        let pid = held.0.pid;
        let status = Command::new("taskkill").args(["/F", "/PID", &pid.to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status().expect("run taskkill");
        assert!(status.success(), "taskkill /F /PID {pid} failed");
        assert!(until(WAIT, || !pids::alive(pid)), "the holder did not end");
        assert_eq!(names(&dir), Vec::<String>::new(), "a picture was left by a holder that was killed after its writer ended");
    }

    #[test]
    fn a_link_cut_while_the_writer_runs_leaves_the_folder_empty_and_the_session_goes_on() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-cut-run");
        let sid = "paste-clip-cut-run-01";
        // The writer holds the stored picture open for 2 s (the debug build's own knob).
        let held = Held(hold_with(&folder, sid, &[("AICC_PICTURE_WRITER_DELAY_MS", "2000")]));
        let dir = folder.pictures(sid);
        let bytes = picture(20_000);
        let mut app = App::connect(&held.0, &TAB_CAPS);
        launch_and_attach(&mut app, &folder.0);
        app.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).expect("taken");
        app.chunks(&bytes);
        // The picture is in its folder with its writer running: the link goes now.
        assert!(until(WAIT, || names(&dir) == vec!["paste-1.png".to_string()]), "the picture never reached its folder: {:?}", names(&dir));
        drop(app);
        // The writer ends by itself, and the file goes with it.
        assert!(until(WAIT, || names(&dir).is_empty()), "the picture is left after its link was cut while its writer ran: {:?}", names(&dir));
        // The session goes on: another connection attaches and sends the next picture.
        let mut again = App::connect(&held.0, &TAB_CAPS);
        let id = again.id();
        assert_eq!(t_of(&again.call(msg("term.attach", id, vec![("from", Value::uint(0))]))), "term.attached");
        let next = jpeg(30_000);
        let id = again.put_once_free("paste-2.jpg", next.len() as u64, &sha_of(&next)).expect("taken after the link was cut");
        again.chunks(&next);
        assert_eq!(t_of(&again.answer_to(id, WAIT)), "file.stored");
        assert_eq!(names(&dir), Vec::<String>::new());
    }

    #[test]
    fn a_holder_that_ends_while_its_writer_runs_ends_the_writer_and_the_folder_is_empty() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-ending");
        let sid = "paste-clip-ending-01";
        // A writer held alive for a minute: far past the holder's own limit on it.
        let held = Held(hold_with(&folder, sid, &[("AICC_PICTURE_WRITER_DELAY_MS", "60000")]));
        let pid = held.0.pid;
        let dir = folder.pictures(sid);
        let bytes = picture(3_000);
        let mut app = App::connect(&held.0, &TAB_CAPS);
        launch_and_attach(&mut app, &folder.0);
        let id = app.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).expect("taken");
        app.chunks(&bytes);
        assert!(until(WAIT, || names(&dir) == vec!["paste-1.png".to_string()]), "the picture never reached its folder: {:?}", names(&dir));
        // The session is ended from another connection while the writer runs.
        let mut ender = App::connect(&held.0, &TAB_CAPS);
        let end_id = ender.id();
        let ended_at = Instant::now();
        ender.client.send(msg("term.end", end_id, vec![])).expect("send term.end");
        let gone = until(Duration::from_secs(6), || !pids::alive(pid));
        let took = ended_at.elapsed();
        assert!(gone, "the holder was still there {took:?} after its end was asked");
        // Well before the 8 s the holder gives a writer: the writer was told to stop, not waited out.
        assert!(took < Duration::from_secs(4), "the holder took {took:?} to end while its writer ran");
        // The writer had the file open: it was ended and waited for, so the folder went with the session.
        assert_eq!(names(&dir), Vec::<String>::new(), "a picture is left in the ended session's folder");
        // names() is empty for a folder that is not there as well as for an empty one: the folder goes with the session.
        assert!(!dir.exists(), "the session's picture folder is still there: {:?}", names(&dir));
        // The picture's own answer, if one got out before the link closed, is `io`.
        let until_at = Instant::now() + WAIT;
        while let Some(m) = app.read(until_at) {
            if num(&m, "re") == Some(id) {
                assert_eq!(code_of(&m), "io", "{}", m.to_json());
                break;
            }
        }
    }

    #[test]
    fn a_writer_that_outlasts_the_holders_wait_is_ended_waited_for_and_the_folder_is_empty() {
        let _serial = one_at_a_time();
        empty_the_clipboard();
        let folder = Folder::new("clip-slow");
        let sid = "paste-clip-slow-01";
        // A writer held alive for a minute by the debug build's own knob.
        let held = Held(hold_with(&folder, sid, &[("AICC_PICTURE_WRITER_DELAY_MS", "60000")]));
        let dir = folder.pictures(sid);
        let bytes = picture(3_000);
        let mut app = App::connect(&held.0, &TAB_CAPS);
        launch_and_attach(&mut app, &folder.0);
        let started = Instant::now();
        let id = app.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).expect("taken");
        app.chunks(&bytes);
        let answer = app.answer_to(id, hostclip::WAIT + WAIT);
        assert_eq!(code_of(&answer), "io", "{}", answer.to_json());
        assert!(started.elapsed() >= hostclip::WAIT - Duration::from_millis(300), "gave up after {:?}", started.elapsed());
        // Within the 10 s in which the holder answers a picture.
        assert!(started.elapsed() < paste::REPLY_WITHIN, "answered after {:?}", started.elapsed());
        // The writer had the file open; it was ended and waited for, then the file went.
        assert_eq!(names(&dir), Vec::<String>::new(), "the picture is left after its writer was ended");
        assert!(app.pings());
    }
}

/// A Mac's picture (helper 0.5.0, lane MACP41; `src/picture.rs`): the holder
/// offers `picture`, puts the picture on the pasteboard through a writer it
/// starts itself, never gives it a name, keeps the turn on the account's
/// clipboard, and answers `signed-out` before a byte when nobody is signed in
/// at the desktop. Each turn's length is `picture::TURN_AFTER_STORED` (a short
/// one in this build) and a slow writer is held alive by a debug-build knob
/// (`AICC_PICTURE_WRITER_DELAY_MS`), so no test waits 30 s. Two holders here
/// are two sessions of one account, as two tabs of one Mac are.
#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use aicc_helper::picture;
    use std::ffi::{c_char, c_void, CString};

    type Id = *mut c_void;
    type Sel = *mut c_void;

    /// The bytes the general pasteboard holds as `uti` (such as `public.png`),
    /// read as the Mac probe read them, from this process; None when it has
    /// none of that type.
    fn pasteboard(uti: &str) -> Option<Vec<u8>> {
        let c = |s: &str| CString::new(s).expect("a name with no NUL");
        // SAFETY: each call is made with names and types as the Objective-C
        // runtime defines them, the pointers handed to it are NUL-ended and
        // live through their call, and the bytes are copied before the data
        // object that holds them is let go.
        unsafe {
            let objc = libc::dlopen(c("/usr/lib/libobjc.A.dylib").as_ptr(), libc::RTLD_NOW);
            let kit = libc::dlopen(c("/System/Library/Frameworks/AppKit.framework/AppKit").as_ptr(), libc::RTLD_NOW);
            if objc.is_null() || kit.is_null() {
                return None;
            }
            let get_class: unsafe extern "C" fn(*const c_char) -> Id = std::mem::transmute(libc::dlsym(objc, c("objc_getClass").as_ptr()));
            let sel: unsafe extern "C" fn(*const c_char) -> Sel = std::mem::transmute(libc::dlsym(objc, c("sel_registerName").as_ptr()));
            let send = libc::dlsym(objc, c("objc_msgSend").as_ptr());
            let push: unsafe extern "C" fn() -> *mut c_void = std::mem::transmute(libc::dlsym(objc, c("objc_autoreleasePoolPush").as_ptr()));
            push();
            let id0: unsafe extern "C" fn(Id, Sel) -> Id = std::mem::transmute(send);
            let id1: unsafe extern "C" fn(Id, Sel, Id) -> Id = std::mem::transmute(send);
            let int0: unsafe extern "C" fn(Id, Sel) -> isize = std::mem::transmute(send);
            let text: unsafe extern "C" fn(Id, Sel, *const c_char) -> Id = std::mem::transmute(send);
            let class = |name: &str| get_class(c(name).as_ptr());
            let selector = |name: &str| sel(c(name).as_ptr());
            let pb = id0(class("NSPasteboard"), selector("generalPasteboard"));
            if pb.is_null() {
                return None;
            }
            let name = text(class("NSString"), selector("stringWithUTF8String:"), c(uti).as_ptr());
            let data = id1(pb, selector("dataForType:"), name);
            if data.is_null() {
                return None;
            }
            let n = int0(data, selector("length")) as usize;
            let p = id0(data, selector("bytes")) as *const u8;
            if n == 0 || p.is_null() {
                return Some(Vec::new());
            }
            Some(std::slice::from_raw_parts(p, n).to_vec())
        }
    }

    /// True once the pasteboard holds exactly `want` as `uti`, within `wait`.
    fn pasteboard_is(uti: &str, want: &[u8], wait: Duration) -> bool {
        until(wait, || pasteboard(uti).as_deref() == Some(want))
    }

    /// One picture in, answered `file.stored`; the id of its `file.put`.
    fn stored(app: &mut App, name: &str, bytes: &[u8]) -> u64 {
        let id = app.put(name, bytes.len() as u64, &sha_of(bytes)).unwrap_or_else(|r| panic!("refused: {}", r.to_json()));
        app.chunks(bytes);
        let answer = app.answer_to(id, WAIT);
        assert_eq!(t_of(&answer), "file.stored", "{}", answer.to_json());
        id
    }

    /// A holder of its own, and its folder: sessions of one account.
    fn session(folder: &Folder, sid: &str, envs: &[(&str, &str)]) -> (Held, App) {
        let held = Held(hold_with(folder, sid, envs));
        let mut app = App::connect(&held.0, &TAB_CAPS);
        launch_and_attach(&mut app, &folder.0);
        (held, app)
    }

    fn done(put: u64) -> Value {
        Value::obj(vec![("t", Value::str("file.done")), ("put", Value::uint(put))])
    }

    /// The pid of a picture writer the holder `holder` started and that is
    /// alive now: a child of the holder whose command line names the hidden
    /// `__clipboard` mode. None when there is none.
    fn writer_of(holder: u32) -> Option<u32> {
        let listing = Command::new("ps").args(["-A", "-o", "pid=,ppid=,command="]).output().ok()?;
        let text = String::from_utf8_lossy(&listing.stdout).into_owned();
        let found = text.lines().find_map(|line| {
            let mut words = line.split_whitespace();
            let pid: u32 = words.next()?.parse().ok()?;
            let parent: u32 = words.next()?.parse().ok()?;
            (parent == holder && words.any(|w| w == picture::COMMAND)).then_some(pid)
        });
        found
    }

    /// Wait until the holder `holder` has a writer alive, and give its pid: a
    /// test that cuts a link or kills a holder "during" a writer shows there
    /// was one, instead of sleeping and assuming it.
    fn the_writer_of(holder: u32) -> u32 {
        let mut writer = None;
        let seen = until(WAIT, || {
            writer = writer_of(holder);
            writer.is_some()
        });
        assert!(seen, "the holder started no writer");
        writer.expect("a writer")
    }

    fn kill_9(pid: u32) {
        let status = Command::new("kill").args(["-9", &pid.to_string()]).status().expect("run kill");
        assert!(status.success(), "kill -9 {pid} failed");
        assert!(until(WAIT, || !pids::alive(pid)), "the holder did not end");
    }

    /// B asks for the turn until it is free, and sends its picture; the time
    /// it took from `since`.
    fn b_gets_the_turn(app_b: &mut App, since: Instant, name: &str, bytes: &[u8]) -> Duration {
        let id = app_b.put_once_free(name, bytes.len() as u64, &sha_of(bytes)).unwrap_or_else(|r| panic!("never got the turn: {}", r.to_json()));
        let waited = since.elapsed();
        app_b.chunks(bytes);
        assert_eq!(t_of(&app_b.answer_to(id, WAIT)), "file.stored");
        waited
    }

    fn is_busy(app: &mut App, name: &str) -> bool {
        let small = picture(10);
        match app.put(name, small.len() as u64, &sha_of(&small)) {
            Err(v) => code_of(&v) == "busy",
            Ok(_) => false,
        }
    }

    #[test]
    fn hold_starts_the_writer_after_its_link_is_gone_and_the_same_bytes_are_on_the_pasteboard() {
        let _serial = one_at_a_time();
        assert!(picture::desktop(), "the runner has no pasteboard service in this job's session");
        let folder = Folder::new("mac-writer");
        // `hold --detach` returned before the app connected: the connection
        // that started this holder has gone.
        let (held, mut app) = session(&folder, "mac-writer-01", &[]);
        assert_eq!(app.client.hello.caps, serve_caps(), "what a Mac offers");
        assert!(app.client.hello.caps.iter().any(|c| c == "picture"));
        let png = picture(5_000);
        stored(&mut app, "paste-1.png", &png);
        assert!(pasteboard_is("public.png", &png, WAIT), "the pasteboard does not hold the PNG that was sent");
        assert_eq!(names(&folder.pictures("mac-writer-01")), Vec::<String>::new());
        let jpg = jpeg(4_000);
        stored(&mut app, "paste-2.jpg", &jpg);
        assert!(pasteboard_is("public.jpeg", &jpg, WAIT), "the pasteboard does not hold the JPEG that was sent");
        assert_eq!(names(&folder.pictures("mac-writer-01")), Vec::<String>::new());
        assert!(app.pings());
        drop(held);
    }

    fn serve_caps() -> Vec<String> {
        aicc_helper::serve::HOLDER_CAPS.iter().map(|c| c.to_string()).collect()
    }

    #[test]
    fn nobody_signed_in_is_answered_signed_out_before_a_byte() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-signed-out");
        // A service that is not there stands in for an account with no
        // desktop (a build with debug assertions reads the name).
        let (_held, mut app) = session(&folder, "mac-signed-out-01", &[("AICC_PICTURE_LOOKUP", "com.example.aicc.none")]);
        let png = picture(500);
        let refusal = app.put("paste-1.png", png.len() as u64, &sha_of(&png)).unwrap_err();
        assert_eq!(code_of(&refusal), "signed-out", "{}", refusal.to_json());
        assert!(refusal.get("why").is_none(), "{}", refusal.to_json());
        assert!(app.pings(), "the connection is not served after the refusal");
        assert_eq!(names(&folder.pictures("mac-signed-out-01")), Vec::<String>::new());
    }

    #[test]
    fn bytes_that_do_not_begin_as_their_type_are_wrong_type_and_leave_nothing() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-wrong-type");
        let (_held, mut app) = session(&folder, "mac-wrong-type-01", &[]);
        let bytes = junk(1000);
        let id = app.put("paste-1.png", 1000, &sha_of(&bytes)).expect("taken");
        app.chunks(&bytes);
        let answer = app.answer_to(id, WAIT);
        assert_eq!(code_of(&answer), "wrong-type", "{}", answer.to_json());
        assert_eq!(names(&folder.pictures("mac-wrong-type-01")), Vec::<String>::new());
        // The turn went with it: the next picture is taken at once.
        let png = picture(1000);
        stored(&mut app, "paste-2.png", &png);
    }

    #[test]
    fn two_holders_on_one_account_the_second_gets_busy_a_closed_link_does_not_free_the_turn_and_the_turns_end_does() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-two");
        let (_a, mut app_a) = session(&folder, "mac-two-a", &[]);
        let (_b, mut app_b) = session(&folder, "mac-two-b", &[]);
        let png_a = picture(3_000);
        stored(&mut app_a, "paste-1.png", &png_a);
        let t0 = Instant::now();
        assert!(is_busy(&mut app_b, "paste-1.png"), "the second holder took the turn");
        assert!(app_b.pings());
        // The link closes after file.stored: the turn is not freed.
        drop(app_a);
        std::thread::sleep(Duration::from_millis(700));
        assert!(t0.elapsed() < picture::TURN_AFTER_STORED - Duration::from_secs(2), "the test was too slow to say anything: {:?}", t0.elapsed());
        assert!(is_busy(&mut app_b, "paste-1.png"), "a closed link freed the turn");
        // Its end frees it: no sooner than the turn, and not much later.
        let png_b = picture(2_000);
        let waited = b_gets_the_turn(&mut app_b, t0, "paste-1.png", &png_b);
        assert!(waited >= picture::TURN_AFTER_STORED - Duration::from_millis(300), "freed after {waited:?}, before the turn's end {:?}", picture::TURN_AFTER_STORED);
        assert!(waited < picture::TURN_AFTER_STORED + Duration::from_secs(6), "freed only after {waited:?}");
        assert!(pasteboard_is("public.png", &png_b, WAIT));
        note_the_lock_kind();
    }

    /// Which place the real holders took the account's lock in: a file named
    /// `picture.lock` in the run folder exists only when the system refused a
    /// lock on the folder itself. Written to the real standard output (the
    /// harness captures only the print macros) as a run annotation.
    fn note_the_lock_kind() {
        use std::io::Write;
        let uid = Command::new("id").arg("-u").output().ok().and_then(|o| String::from_utf8(o.stdout).ok()).unwrap_or_default();
        let lock = Path::new(&format!("/tmp/aicc-{}", uid.trim())).join(picture::LOCK_FILE);
        let kind = if lock.exists() { "the file picture.lock (the system refused a lock on the folder)" } else { "the run folder itself (no picture.lock was made)" };
        let _ = writeln!(std::io::stdout(), "\n::notice title=picture turn, real holders::the account's lock was taken on {kind}");
    }

    #[test]
    fn a_link_closed_during_the_upload_frees_the_turn_at_once() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-cut");
        let (_a, mut app_a) = session(&folder, "mac-cut-a", &[]);
        let (_b, mut app_b) = session(&folder, "mac-cut-b", &[]);
        let bytes = picture(3_000);
        app_a.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).expect("taken");
        app_a.chunks(&bytes[..300]);
        assert!(is_busy(&mut app_b, "paste-1.png"), "the second holder took the turn of an open upload");
        drop(app_a);
        let since = Instant::now();
        let waited = b_gets_the_turn(&mut app_b, since, "paste-1.png", &picture(2_000));
        assert!(waited < picture::TURN_AFTER_STORED - Duration::from_secs(1), "the turn was kept {waited:?} after the link closed");
    }

    #[test]
    fn a_killed_holder_frees_the_turn() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-killed");
        let (a, mut app_a) = session(&folder, "mac-killed-a", &[]);
        let (_b, mut app_b) = session(&folder, "mac-killed-b", &[]);
        stored(&mut app_a, "paste-1.png", &picture(3_000));
        let t0 = Instant::now();
        assert!(is_busy(&mut app_b, "paste-1.png"));
        kill_9(a.0.pid);
        let waited = b_gets_the_turn(&mut app_b, t0, "paste-1.png", &picture(2_000));
        assert!(waited < picture::TURN_AFTER_STORED - Duration::from_secs(1), "the system freed it only after {waited:?}");
    }

    #[test]
    fn file_done_from_another_connection_does_nothing_and_from_the_sender_ends_the_turn() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-done");
        let (a, mut app_a) = session(&folder, "mac-done-a", &[]);
        let (_b, mut app_b) = session(&folder, "mac-done-b", &[]);
        let put = stored(&mut app_a, "paste-1.png", &picture(3_000));
        let t0 = Instant::now();
        // Another connection of the same holder (it acked paste, and is not attached).
        let mut other = App::connect(&a.0, &TAB_CAPS);
        other.client.send(done(put)).expect("send file.done");
        assert!(other.pings(), "the holder did not serve the connection after file.done");
        assert!(is_busy(&mut app_b, "paste-1.png"), "file.done from another connection ended the turn");
        // Another picture's id, from the sender: nothing either.
        app_a.client.send(done(put + 2)).expect("send file.done");
        assert!(app_a.pings());
        assert!(is_busy(&mut app_b, "paste-1.png"), "file.done for another picture ended the turn");
        // From the connection that sent it, for that picture: at once.
        app_a.client.send(done(put)).expect("send file.done");
        assert!(app_a.pings());
        let waited = b_gets_the_turn(&mut app_b, t0, "paste-1.png", &picture(2_000));
        assert!(waited < picture::TURN_AFTER_STORED - Duration::from_secs(1), "file.done freed the turn only after {waited:?}");
    }

    #[test]
    fn a_link_cut_during_a_slow_writer_does_not_free_the_turn_under_it() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-slow-cut");
        let (a, mut app_a) = session(&folder, "mac-slow-cut-a", &[("AICC_PICTURE_WRITER_DELAY_MS", "1500")]);
        let (_b, mut app_b) = session(&folder, "mac-slow-cut-b", &[]);
        let png_a = picture(3_000);
        app_a.put("paste-1.png", png_a.len() as u64, &sha_of(&png_a)).expect("taken");
        app_a.chunks(&png_a);
        // The writer sleeps 1.5 s: the link is cut while it is seen alive.
        let writer = the_writer_of(a.0.pid);
        drop(app_a);
        let cut = Instant::now();
        assert!(is_busy(&mut app_b, "paste-1.png"), "the turn was free under a writer that was still alive");
        // Then B's own, once A's writer has gone; the pasteboard ends with B's.
        // The app never got file.stored, so it will press no key and send no
        // file.done: the turn is not kept for TURN_AFTER_STORED after the
        // writer, it ends when the writer has gone (the answer could not be written).
        let png_b = picture(2_000);
        let waited = b_gets_the_turn(&mut app_b, cut, "paste-1.png", &png_b);
        assert!(waited < picture::TURN_AFTER_STORED - Duration::from_secs(1), "the turn was kept {waited:?} after the link was cut, a whole turn after the writer");
        assert!(!pids::alive(writer), "B was given the turn while A's writer was alive");
        assert!(pasteboard_is("public.png", &png_b, WAIT));
        assert_eq!(pasteboard("public.png").as_deref(), Some(&png_b[..]), "a late writer replaced the newer picture");
    }

    #[test]
    fn a_holder_killed_during_a_slow_writer_leaves_a_writer_that_writes_nothing() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-slow-kill");
        let (a, mut app_a) = session(&folder, "mac-slow-kill-a", &[("AICC_PICTURE_WRITER_DELAY_MS", "2500")]);
        let (_b, mut app_b) = session(&folder, "mac-slow-kill-b", &[]);
        let png_a = picture(3_001);
        app_a.put("paste-1.png", png_a.len() as u64, &sha_of(&png_a)).expect("taken");
        app_a.chunks(&png_a);
        // The holder is killed while its writer is seen alive (it sleeps 2.5 s).
        let writer = the_writer_of(a.0.pid);
        kill_9(a.0.pid);
        // The system freed the lock with the holder: B takes the turn and writes.
        let png_b = picture(2_002);
        b_gets_the_turn(&mut app_b, Instant::now(), "paste-1.png", &png_b);
        assert!(pasteboard_is("public.png", &png_b, WAIT));
        // A's writer, a child of nobody now, wakes and must write nothing: it
        // is waited for until it has ended, and then the pasteboard is read.
        assert!(until(WAIT, || !pids::alive(writer)), "the orphaned writer did not end");
        assert_eq!(pasteboard("public.png").as_deref(), Some(&png_b[..]), "the orphaned writer replaced the newer picture");
    }

    #[test]
    fn a_refused_retry_after_a_picture_that_may_not_have_shown_gives_back_the_earlier_end() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-retry");
        let (_a, mut app_a) = session(&folder, "mac-retry-a", &[]);
        let (_b, mut app_b) = session(&folder, "mac-retry-b", &[]);
        stored(&mut app_a, "paste-1.png", &picture(3_000));
        let t0 = Instant::now();
        std::thread::sleep(Duration::from_millis(1000));
        // The same session asks again, and the second picture fails (a bad hash).
        let bytes = picture(500);
        let id = app_a.put("paste-2.png", 500, &sha_of(b"another picture")).expect("the session that holds the turn takes it again");
        app_a.chunks(&bytes);
        assert_eq!(code_of(&app_a.answer_to(id, WAIT)), "bad-field");
        // The first picture is still protected: B is refused until its own end.
        assert!(is_busy(&mut app_b, "paste-1.png"), "a failed retry freed the turn the first picture still needed");
        let waited = b_gets_the_turn(&mut app_b, t0, "paste-1.png", &picture(2_000));
        assert!(waited >= picture::TURN_AFTER_STORED - Duration::from_millis(300), "freed after {waited:?}, before the first picture's end");
    }

    #[test]
    fn a_writer_that_fails_leaves_the_folder_empty_and_the_turn_free() {
        let _serial = one_at_a_time();
        let folder = Folder::new("mac-fail");
        // A writer that outlasts the holder's wait for it.
        let (_a, mut app_a) = session(&folder, "mac-fail-a", &[("AICC_PICTURE_WRITER_DELAY_MS", "60000")]);
        let (_b, mut app_b) = session(&folder, "mac-fail-b", &[]);
        let bytes = picture(3_000);
        let started = Instant::now();
        let id = app_a.put("paste-1.png", bytes.len() as u64, &sha_of(&bytes)).expect("taken");
        app_a.chunks(&bytes);
        let answer = app_a.answer_to(id, picture::WRITER_WAIT + WAIT);
        assert_eq!(code_of(&answer), "io", "{}", answer.to_json());
        assert!(started.elapsed() >= picture::WRITER_WAIT - Duration::from_millis(300), "gave up after {:?}", started.elapsed());
        assert_eq!(names(&folder.pictures("mac-fail-a")), Vec::<String>::new());
        // The turn is free at once: B takes it.
        let waited = b_gets_the_turn(&mut app_b, Instant::now(), "paste-1.png", &picture(2_000));
        assert!(waited < Duration::from_secs(2), "the turn was kept {waited:?} after the writer failed");
    }
}
