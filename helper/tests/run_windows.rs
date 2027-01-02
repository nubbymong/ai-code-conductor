//! The run mode on Windows (`aicc-helper run --nonce <n> --timeout <seconds>`,
//! from 2.1.3-beta.30, plan step L4.5, docs/remote/helper-protocol.md
//! section 4) as a program, the way the app runs it on a Windows machine:
//! the same request line, caps and result line as on macOS and Linux
//! (`tests/run.rs`). The program is named by a drive-absolute path and
//! started by that path with no shell between, never a batch file; it runs
//! in its folder, with the request's environment laid over the run mode's
//! own (the rule of a launch on the holder's own environment, plan step
//! L4.7); it is held in a job object, and the whole job is ended when it
//! exits, at the timeout, at the cap and when the exec closes. Its code is
//! the one Windows keeps, read as an unsigned 32-bit number, and `signal` is
//! always null. The programs run are cmd.exe from the system folder and the
//! helper's own fake CLI.
#![cfg(windows)]

use aicc_helper::json::{self, Value};
use aicc_helper::pids;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::OnceLock;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE, WAIT_TIMEOUT};
use windows_sys::Win32::Security::SECURITY_ATTRIBUTES;
use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS};
use windows_sys::Win32::System::Threading::{CreateEventW, SetEvent, WaitForSingleObject};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const NONCE: &str = "0123456789abcdef0123456789abcdef";
/// The protocol's bounds (section 4), as `run.rs` has them.
const MAX_REQUEST_BYTES: usize = 64 * 1024;
const MAX_INPUT_BYTES: usize = 2 * 1024 * 1024;
const MAX_OUTPUT_BYTES: usize = 4 * 1024 * 1024;
const MAX_ERROR_BYTES: usize = 64 * 1024;

/// A request line for `argv` in `cwd` with `env`, and its line end.
fn request(argv: &[&str], cwd: &str, env: &[(&str, &str)]) -> Vec<u8> {
    let env = Value::Obj(env.iter().map(|(k, v)| (k.to_string(), Value::str(v))).collect());
    let mut line = Value::obj(vec![("argv", Value::strs(argv)), ("cwd", Value::str(cwd)), ("env", env)]).to_json().into_bytes();
    line.push(b'\n');
    line
}

/// `request`, then `input` as the program's standard input.
fn with_input(mut request: Vec<u8>, input: &[u8]) -> Vec<u8> {
    request.extend_from_slice(input);
    request
}

/// A file in the system folder, by its drive-absolute path.
fn system(name: &str) -> String {
    let root = std::env::var("SystemRoot").expect("SystemRoot is set");
    format!("{root}\\System32\\{name}")
}

fn cmd() -> String {
    system("cmd.exe")
}

/// The folder the tests' runs start in.
fn folder() -> String {
    env!("CARGO_TARGET_TMPDIR").to_string()
}

/// A fresh folder of the test's own under the build's temporary folder. Its
/// path is written into cmd.exe lines, so it holds no space or quote.
fn scratch(name: &str) -> PathBuf {
    let dir = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("aicc-run-test-{name}-{}", std::process::id()));
    assert!(!dir.to_string_lossy().contains([' ', '"']), "{} holds a space or a quote", dir.display());
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("a folder");
    dir
}

/// The file each fake CLI started with `--while` runs for. It is made at
/// first use, and Windows deletes it when this test process ends and its one
/// handle closes, also when the process is ended before any test is over. So
/// a fake a run failed to end stops when this process does (as
/// `tests/start.rs`'s lease).
fn lease() -> &'static str {
    static LEASE: OnceLock<(String, std::fs::File)> = OnceLock::new();
    let (path, _) = LEASE.get_or_init(|| {
        use std::os::windows::fs::OpenOptionsExt;
        let path = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("aicc-run-test-{}.lease", std::process::id()));
        // Shared for reading, writing and deleting, so a fake can look at
        // it; FILE_FLAG_DELETE_ON_CLOSE.
        let file = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .share_mode(0x0000_0007)
            .custom_flags(0x0400_0000)
            .open(&path)
            .unwrap_or_else(|e| panic!("make {}: {e}", path.display()));
        (path.to_string_lossy().into_owned(), file)
    });
    path.as_str()
}

struct Ran {
    code: Option<i32>,
    out: Vec<u8>,
    err: String,
    took: Duration,
}

impl Ran {
    /// What the program printed (everything before the result line) and the
    /// result line's object; panics when the last line is not the result line.
    fn result(&self) -> (Vec<u8>, Value) {
        assert!(self.out.ends_with(b"\n"), "the output does not end with a line end: {:?} (errors: {})", String::from_utf8_lossy(&self.out), self.err);
        let body = &self.out[..self.out.len() - 1];
        let at = body.iter().rposition(|b| *b == b'\n').map_or(0, |i| i + 1);
        let last = String::from_utf8_lossy(&body[at..]).into_owned();
        let prefix = format!("AICC-RESULT {NONCE} ");
        let json_text = last.strip_prefix(&prefix).unwrap_or_else(|| panic!("the last line is not the result line: {last:?}"));
        let v = json::parse(json_text.as_bytes()).expect("the result line's object");
        assert_eq!(v.keys().unwrap(), vec!["code", "signal", "timeout", "cut"], "{json_text}");
        (self.out[..at].to_vec(), v)
    }
}

fn code_of(v: &Value) -> Option<i64> {
    v.get("code").and_then(Value::as_i64)
}
fn signal_of(v: &Value) -> Option<i64> {
    v.get("signal").and_then(Value::as_i64)
}
fn flag(v: &Value, name: &str) -> bool {
    v.get(name).and_then(Value::as_bool).unwrap_or_else(|| panic!("{name} is not a bool"))
}

/// A started run mode, with the thread that writes its input and when it
/// was started.
struct Started {
    child: Child,
    writer: JoinHandle<()>,
    began: Instant,
}

/// The run mode started on `args`, in this process's environment with `env`
/// added, with `input` written to its standard input and then closed.
fn start(args: &[&str], input: Vec<u8>, env: &[(&str, &str)]) -> Started {
    let began = Instant::now();
    let mut child = Command::new(HELPER)
        .arg("run")
        .args(args)
        .envs(env.iter().copied())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("start the run mode");
    let mut stdin = child.stdin.take().expect("its standard input");
    let writer = thread::spawn(move || {
        let _ = stdin.write_all(&input);
    });
    Started { child, writer, began }
}

/// What a started run printed and how it exited, giving up `limit` after it
/// was started.
fn finish(s: Started, limit: Duration) -> Ran {
    let Started { mut child, writer, began } = s;
    let mut out = child.stdout.take().expect("its standard output");
    let mut err = child.stderr.take().expect("its standard error");
    let reading = thread::spawn(move || {
        let mut b = Vec::new();
        let _ = out.read_to_end(&mut b);
        b
    });
    let erring = thread::spawn(move || {
        let mut b = Vec::new();
        let _ = err.read_to_end(&mut b);
        b
    });
    let code = loop {
        if let Some(status) = child.try_wait().expect("look at the run mode") {
            break status.code();
        }
        if began.elapsed() >= limit {
            let _ = child.kill();
            let _ = child.wait();
            panic!("the run mode still ran after {limit:?}");
        }
        thread::sleep(Duration::from_millis(20));
    };
    let took = began.elapsed();
    let _ = writer.join();
    let out = reading.join().expect("its output");
    let err = String::from_utf8_lossy(&erring.join().expect("its errors")).into_owned();
    Ran { code, out, err, took }
}

fn run_with(args: &[&str], input: Vec<u8>, limit: Duration) -> Ran {
    finish(start(args, input, &[]), limit)
}

fn run(timeout: &str, input: Vec<u8>) -> Ran {
    run_with(&["--nonce", NONCE, "--timeout", timeout], input, Duration::from_secs(30))
}

/// The run of `argv` in `folder()` with no variables of the request's own
/// and no input.
fn run_argv(argv: &[&str]) -> Ran {
    run("60", request(argv, &folder(), &[]))
}

/// True once `pid` is gone, within `within`.
fn gone_within(pid: u32, within: Duration) -> bool {
    let deadline = Instant::now() + within;
    while Instant::now() < deadline {
        if !pids::alive(pid) {
            return true;
        }
        thread::sleep(Duration::from_millis(50));
    }
    !pids::alive(pid)
}

/// Each running process: its id, its parent's id and its program file's name.
fn processes() -> Vec<(u32, u32, String)> {
    let mut all = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return all;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snap, &mut entry) != 0;
        while more {
            let len = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
            all.push((entry.th32ProcessID, entry.th32ParentProcessID, String::from_utf16_lossy(&entry.szExeFile[..len])));
            more = Process32NextW(snap, &mut entry) != 0;
        }
        CloseHandle(snap);
    }
    all
}

/// The copies of the fake CLI under `root`: its children, theirs, and on.
fn fakes_under(root: u32) -> Vec<u32> {
    under(root, "aicc-fake-cli.exe")
}

/// The processes whose program file is `name` under `root`: its children,
/// theirs, and on.
fn under(root: u32, name: &str) -> Vec<u32> {
    let all = processes();
    let mut tree = vec![root];
    let mut i = 0;
    while i < tree.len() {
        let parent = tree[i];
        for (pid, p, _) in &all {
            if *p == parent && *pid != parent && !tree.contains(pid) {
                tree.push(*pid);
            }
        }
        i += 1;
    }
    all.iter().filter(|(pid, _, file)| *pid != root && tree.contains(pid) && file.eq_ignore_ascii_case(name)).map(|(pid, _, _)| *pid).collect()
}

/// Wait until `count` copies of the fake CLI run under `root`, and their ids.
fn wait_for_fakes(root: u32, count: usize, within: Duration) -> Vec<u32> {
    let deadline = Instant::now() + within;
    loop {
        let found = fakes_under(root);
        if found.len() >= count {
            return found;
        }
        assert!(Instant::now() < deadline, "{} of {count} copies of the fake CLI ran under the run mode {root} after {within:?}", found.len());
        thread::sleep(Duration::from_millis(50));
    }
}

/// Each argument the fake CLI was given, read from its `argv` line.
fn fake_argv(out: &str) -> Vec<String> {
    let line = out.lines().find(|l| l.starts_with("argv ")).unwrap_or_else(|| panic!("no argv line in {out:?}"));
    let (_, list) = line.split_once(": ").expect("argv <n>: <hex>,...");
    list.split(',')
        .map(|hex| {
            let bytes: Vec<u8> = (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(&hex[i..i + 2], 16).expect("hex")).collect();
            String::from_utf8(bytes).expect("UTF-8")
        })
        .collect()
}

#[test]
fn the_program_gets_its_argv_word_for_word_with_no_shell_between() {
    let words = ["a b", "say \"hi\"", "trail\\", "", "*", "%PATH%", "^&|<>", "two  spaces"];
    let mut argv = vec![FAKE];
    argv.extend_from_slice(&words);
    let r = run("60", with_input(request(&argv, &folder(), &[]), b"argv\n"));
    assert_eq!(r.code, Some(0), "{}", r.err);
    let (out, v) = r.result();
    let out = String::from_utf8_lossy(&out).into_owned();
    assert!(out.starts_with("FAKE-CLI READY\n"), "{out:?}");
    let got = fake_argv(&out);
    assert_eq!(got.len(), argv.len(), "{got:?}");
    assert_eq!(&got[1..], &words[..], "{out:?}");
    assert_eq!((code_of(&v), signal_of(&v), flag(&v, "timeout"), flag(&v, "cut")), (Some(0), None, false, false));
}

#[test]
fn the_requests_environment_is_laid_over_the_run_modes_own() {
    // The run mode's own environment holds AICC_RUN_BASE and AICC_RUN_OVER;
    // the request gives AICC_RUN_ONLY and, spelled otherwise, aicc_run_over.
    let s = start(
        &["--nonce", NONCE, "--timeout", "60"],
        request(&[&cmd(), "/d", "/c", "set AICC_RUN& set SystemRoot"], &folder(), &[("AICC_RUN_ONLY", "1"), ("aicc_run_over", "request")]),
        &[("AICC_RUN_BASE", "base"), ("AICC_RUN_OVER", "old")],
    );
    let r = finish(s, Duration::from_secs(30));
    assert_eq!(r.code, Some(0), "{}", r.err);
    let (out, v) = r.result();
    assert_eq!(code_of(&v), Some(0), "{}", r.err);
    let out = String::from_utf8_lossy(&out).into_owned();
    let mut lines: Vec<&str> = out.lines().collect();
    lines.sort_by_key(|l| l.to_uppercase());
    // SystemRoot under the spelling this process has it (a runner may hand
    // it on as SYSTEMROOT), as the program gets the run mode's own names.
    let (name, root) = std::env::vars().find(|(k, _)| k.eq_ignore_ascii_case("SystemRoot")).expect("SystemRoot is set");
    let want = format!("{name}={root}");
    // One AICC_RUN_OVER, under the request's spelling and with its value.
    assert_eq!(lines, vec!["AICC_RUN_BASE=base", "AICC_RUN_ONLY=1", "aicc_run_over=request", want.as_str()], "{out:?}");
}

#[test]
fn what_follows_the_request_line_is_its_standard_input_then_closed() {
    let input = b"line one\r\nline two {\"argv\":[\"C:\\\\x.exe\"]}\nlast";
    let r = run("60", with_input(request(&[FAKE], &folder(), &[]), input));
    assert_eq!(r.code, Some(0), "{}", r.err);
    assert!(r.took < Duration::from_secs(20), "it took {:?}: its standard input did not close", r.took);
    let (out, v) = r.result();
    // The fake CLI answers each line and exits at the end of its input.
    assert_eq!(String::from_utf8_lossy(&out), "FAKE-CLI READY\necho: line one\necho: line two {\"argv\":[\"C:\\\\x.exe\"]}\necho: last\n");
    assert_eq!(code_of(&v), Some(0));
}

#[test]
fn it_runs_in_the_requests_folder() {
    let dir = scratch("cwd");
    let r = run("60", with_input(request(&[FAKE], dir.to_str().unwrap(), &[]), b"pwd\n"));
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!(r.code, Some(0), "{}", r.err);
    assert_eq!(String::from_utf8_lossy(&r.result().0), format!("FAKE-CLI READY\ncwd: {}\n", dir.display()));
}

#[test]
fn a_failing_program_is_named_by_its_code_and_its_errors_pass_on() {
    let r = run_argv(&[&cmd(), "/d", "/s", "/c", "echo out& 1>&2 echo err& exit /b 7"]);
    assert_eq!(r.code, Some(0), "the run mode itself exits 0 once the program ran: {}", r.err);
    let (out, v) = r.result();
    assert_eq!(String::from_utf8_lossy(&out), "out\r\n");
    assert_eq!((code_of(&v), signal_of(&v), flag(&v, "timeout"), flag(&v, "cut")), (Some(7), None, false, false));
    assert_eq!(r.err, "err\r\n");
}

#[test]
fn a_code_past_31_bits_is_read_unsigned() {
    // 0xC0000005, the code of a program ended by an access violation.
    let r = run_argv(&[&cmd(), "/d", "/c", "exit /b -1073741819"]);
    assert_eq!(r.code, Some(0), "{}", r.err);
    let (_, v) = r.result();
    assert_eq!((code_of(&v), signal_of(&v)), (Some(3_221_225_477), None));
}

#[test]
fn a_command_line_it_does_not_take_is_a_usage_error_and_starts_nothing() {
    let dir = scratch("usage");
    let mark = dir.join("started");
    let line = format!("type nul > {}", mark.display());
    let ok = request(&[&cmd(), "/d", "/s", "/c", &line], &folder(), &[]);
    let cases: [&[&str]; 12] = [
        &[],
        &["--timeout", "60"],
        &["--nonce", NONCE],
        &["--nonce", NONCE, "--timeout"],
        &["--nonce", NONCE, "--timeout", "29"],
        &["--nonce", NONCE, "--timeout", "901"],
        &["--nonce", NONCE, "--timeout", "60s"],
        &["--nonce", NONCE, "--timeout", "060"],
        &["--nonce", "0123456789ABCDEF0123456789ABCDEF", "--timeout", "60"],
        &["--nonce", NONCE, "--timeout", "60", "--shell"],
        &["--nonce", NONCE, "--timeout", "60", "--timeout", "61"],
        &["--nonce", NONCE, "--nonce", NONCE, "--timeout", "60"],
    ];
    for args in cases {
        let r = run_with(args, ok.clone(), Duration::from_secs(30));
        assert_eq!(r.code, Some(2), "{args:?}: {}", r.err);
        assert!(r.out.is_empty(), "{args:?}");
    }
    assert!(!mark.exists(), "a usage error started the program");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_request_it_refuses_starts_nothing() {
    let dir = scratch("refused");
    let mark = dir.join("started");
    let line = format!("type nul > {}", mark.display());
    let cmd = cmd();
    let here = folder();
    let good = request(&[&cmd, "/d", "/s", "/c", &line], &here, &[]);
    // A batch file that would make the mark, were it run.
    let batch = dir.join("make-mark.cmd");
    std::fs::write(&batch, format!("@{line}\r\n")).expect("a batch file");
    let batch = batch.to_string_lossy().into_owned();
    let drive = &cmd[..2];
    let rooted = &cmd[2..];
    let mut long = request(&[&cmd, "/d", "/s", "/c", &line, &"x".repeat(MAX_REQUEST_BYTES)], &here, &[]);
    long.truncate(MAX_REQUEST_BYTES + 10);
    let mut over_input = good.clone();
    over_input.extend(std::iter::repeat(b'x').take(MAX_INPUT_BYTES + 1));
    let extra = {
        let env = Value::Obj(Vec::new());
        let mut l = Value::obj(vec![("argv", Value::strs(&[&cmd, "/d", "/s", "/c", &line])), ("cwd", Value::str(&here)), ("env", env), ("shell", Value::str(&cmd))]).to_json().into_bytes();
        l.push(b'\n');
        l
    };
    let dotted = format!("{cmd}\\.");
    let trailing = format!("{batch}.");
    let spaced = format!("{batch} ");
    let unc = format!("\\\\localhost\\{}${rooted}", &drive[..1]);
    let drive_relative = format!("{drive}cmd.exe");
    for (what, input, says) in [
        ("not JSON", b"not json\n".to_vec(), ""),
        ("a field it does not take", extra, "exactly argv, cwd and env"),
        ("a name with =", request(&[&cmd, "/d", "/s", "/c", &line], &here, &[("A=B", "x")]), ""),
        ("a program named by its name alone", request(&["cmd.exe", "/d", "/s", "/c", &line], &here, &[]), "drive-absolute"),
        ("a program on a drive's own folder", request(&[&drive_relative, "/d", "/s", "/c", &line], &here, &[]), "drive-absolute"),
        ("a program from the root of the current drive", request(&[rooted, "/d", "/s", "/c", &line], &here, &[]), "drive-absolute"),
        ("a program on a share", request(&[&unc, "/d", "/s", "/c", &line], &here, &[]), "drive-absolute"),
        ("a batch file", request(&[&batch], &here, &[]), "batch file"),
        ("a batch file with a trailing dot", request(&[&trailing], &here, &[]), "Windows opens by another name"),
        ("a batch file with a trailing space", request(&[&spaced], &here, &[]), "Windows opens by another name"),
        ("a name with a part of a dot alone", request(&[&dotted, "/d", "/s", "/c", &line], &here, &[]), "Windows opens by another name"),
        ("a relative folder", request(&[&cmd, "/d", "/s", "/c", &line], "tmp", &[]), "drive-absolute"),
        ("a folder on a drive's own folder", request(&[&cmd, "/d", "/s", "/c", &line], &format!("{drive}tmp"), &[]), "drive-absolute"),
        ("no line end", good[..good.len() - 1].to_vec(), ""),
        ("a request line past 64 KiB", long, ""),
        ("an input past 2 MiB", over_input, "over 2 MiB"),
        ("no request at all", Vec::new(), ""),
    ] {
        let r = run("60", input);
        assert_eq!(r.code, Some(1), "{what}: {}", r.err);
        assert!(r.out.is_empty(), "{what}: {:?}", String::from_utf8_lossy(&r.out));
        assert!(r.err.starts_with("aicc-helper: run: "), "{what}: {}", r.err);
        assert!(r.err.contains(says), "{what}: {}", r.err);
    }
    assert!(!mark.exists(), "a refused request started the program");
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_program_or_folder_that_is_not_there_or_cannot_start_starts_nothing() {
    let r = run_argv(&["C:\\nonexistent-aicc-run-test\\program.exe"]);
    assert_eq!(r.code, Some(1), "{}", r.err);
    assert!(r.out.is_empty());
    assert!(r.err.contains("is not a file there"), "{}", r.err);
    let r = run("60", request(&[&cmd(), "/d", "/c", "rem"], "C:\\nonexistent-aicc-run-test", &[]));
    assert_eq!(r.code, Some(1), "{}", r.err);
    assert!(r.out.is_empty());
    assert!(r.err.contains("is not there"), "{}", r.err);
    // A folder is not a program.
    let root = std::env::var("SystemRoot").expect("SystemRoot is set");
    let r = run_argv(&[&root]);
    assert_eq!(r.code, Some(1), "{}", r.err);
    assert!(r.err.contains("is not a file there"), "{}", r.err);
    // A file that is not a program: Windows refuses to start it.
    let dir = scratch("not-a-program");
    let file = dir.join("text.exe");
    std::fs::write(&file, b"not a program\r\n").expect("a file");
    let r = run_argv(&[file.to_str().unwrap()]);
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!(r.code, Some(1), "{}", r.err);
    assert!(r.out.is_empty());
    assert!(r.err.contains("could not be started"), "{}", r.err);
}

#[test]
fn the_timeout_ends_the_programs_whole_job() {
    // A fake CLI that runs for as long as the lease, with a copy of its own
    // under it. The shortest timeout the mode takes is 30 s.
    let s = start(&["--nonce", NONCE, "--timeout", "30"], request(&[FAKE, "--while", lease(), "--child"], &folder(), &[]), &[]);
    let fakes = wait_for_fakes(s.child.id(), 2, Duration::from_secs(20));
    let r = finish(s, Duration::from_secs(60));
    assert_eq!(r.code, Some(0), "{}", r.err);
    assert!(r.took >= Duration::from_secs(30) && r.took < Duration::from_secs(45), "it took {:?}", r.took);
    let (out, v) = r.result();
    assert!(out.is_empty(), "{:?}", String::from_utf8_lossy(&out));
    assert!(flag(&v, "timeout"));
    assert!(!flag(&v, "cut"));
    assert_eq!((code_of(&v), signal_of(&v)), (None, None), "ended by the run mode, not by itself: {v:?}");
    for pid in fakes {
        assert!(gone_within(pid, Duration::from_secs(5)), "the fake CLI {pid} still runs");
    }
}

#[test]
fn what_the_program_leaves_in_its_job_is_ended_when_it_exits() {
    let r = run("60", with_input(request(&[FAKE], &folder(), &[]), b"spawn-grandchild\n"));
    assert_eq!(r.code, Some(0), "{}", r.err);
    assert!(r.took < Duration::from_secs(10), "it took {:?}", r.took);
    let (out, v) = r.result();
    assert_eq!(code_of(&v), Some(0), "{v:?}");
    let out = String::from_utf8_lossy(&out).into_owned();
    let pid: u32 = out
        .lines()
        .find_map(|l| l.strip_prefix("grandchild: "))
        .and_then(|p| p.trim().parse().ok())
        .unwrap_or_else(|| panic!("no grandchild in {out:?}"));
    assert!(gone_within(pid, Duration::from_secs(5)), "what it left, {pid}, still runs");
}

#[test]
fn output_past_the_cap_ends_the_program_and_no_byte_past_it_is_copied() {
    // 400000 lines of 12 bytes: past the 4 MiB cap.
    let r = run("60", with_input(request(&[FAKE], &folder(), &[]), b"flood 400000\n"));
    assert_eq!(r.code, Some(0), "{}", r.err);
    let (out, v) = r.result();
    assert!(flag(&v, "cut"), "{v:?}");
    assert!(!flag(&v, "timeout"));
    // Exactly the cap, then the line end the mode adds (the cap cuts a line).
    assert_eq!(out.len(), MAX_OUTPUT_BYTES + 1, "{} bytes before the result line", out.len());
    let mut want = String::from("FAKE-CLI READY\n");
    let mut i = 1;
    while want.len() < MAX_OUTPUT_BYTES {
        want.push_str(&format!("line {i:06}\n"));
        i += 1;
    }
    assert!(out[..MAX_OUTPUT_BYTES] == want.as_bytes()[..MAX_OUTPUT_BYTES], "the copied output is not the program's first 4 MiB");
    assert_eq!(out[MAX_OUTPUT_BYTES], b'\n');
}

#[test]
fn errors_past_their_cap_are_dropped_and_end_nothing() {
    // 200000 bytes of e on standard error, past the 64 KiB cap: a file typed
    // to it, so the bytes are exactly known (cmd's echo in a loop adds its
    // own).
    let dir = scratch("errors");
    let file = dir.join("e.txt");
    std::fs::write(&file, vec![b'e'; 200_000]).expect("the file of e");
    let r = run_argv(&[&cmd(), "/d", "/s", "/c", &format!("type {} 1>&2& echo done", file.display())]);
    let _ = std::fs::remove_dir_all(&dir);
    assert_eq!(r.code, Some(0), "{}", r.err.len());
    let (out, v) = r.result();
    assert_eq!(String::from_utf8_lossy(&out), "done\r\n");
    assert_eq!((code_of(&v), flag(&v, "cut")), (Some(0), false));
    assert_eq!(r.err.len(), MAX_ERROR_BYTES);
    let other: std::collections::BTreeSet<u8> = r.err.bytes().filter(|&b| b != b'e').collect();
    assert!(other.is_empty(), "bytes other than e: {other:?}");
}

#[test]
fn output_with_no_line_end_gets_one_before_the_result_line() {
    let r = run_argv(&[&cmd(), "/d", "/s", "/c", "<nul set /p =abc"]);
    assert_eq!(r.code, Some(0), "{}", r.err);
    assert_eq!(r.result().0, b"abc\n");
    // And none is added after output that ended with one, or no output.
    assert_eq!(run_argv(&[&cmd(), "/d", "/c", "echo abc"]).result().0, b"abc\r\n");
    assert_eq!(run_argv(&[&cmd(), "/d", "/c", "rem"]).result().0, b"");
}

/// The exec closes (the app's ssh ended) while the program prints: the next
/// write to standard output fails, and the program's whole job is ended at
/// once, not at its timeout. (A Windows pipe's writing end cannot be asked
/// whether its reader has gone, so a program that prints nothing more is
/// ended by its timeout, or by the job OpenSSH holds a connection's
/// processes in, which it ends at the disconnect.)
#[test]
fn the_exec_closing_ends_the_programs_whole_job() {
    let mut s = start(&["--nonce", NONCE, "--timeout", "300"], request(&[&cmd(), "/d", "/s", "/c", "for /l %i in (0,0,1) do @echo tick"], &folder(), &[]), &[]);
    let mut out = s.child.stdout.take().expect("its standard output");
    let mut first = [0u8; 5];
    out.read_exact(&mut first).expect("the program's first line");
    assert_eq!(&first, b"tick\r");
    let looping = under(s.child.id(), "cmd.exe");
    assert_eq!(looping.len(), 1, "{looping:?}");
    drop(out);
    let closed = Instant::now();
    let code = loop {
        if let Some(status) = s.child.try_wait().expect("look at the run mode") {
            break status.code();
        }
        if closed.elapsed() > Duration::from_secs(15) {
            let _ = s.child.kill();
            let _ = s.child.wait();
            panic!("the run mode still ran 15 s after its standard output closed");
        }
        thread::sleep(Duration::from_millis(20));
    };
    let _ = s.writer.join();
    let mut err = String::new();
    let _ = s.child.stderr.take().expect("its standard error").read_to_string(&mut err);
    assert_eq!(code, Some(1), "{err}");
    assert!(err.contains("the exec closed"), "{err}");
    assert!(gone_within(looping[0], Duration::from_secs(5)), "the program {} still runs", looping[0]);
}

/// The variable that names the event the probe below signals.
const PROBE_EVENT: &str = "AICC_RUN_TEST_PROBE_EVENT";

/// Not a test of its own: the program that `the_program_inherits_its_three_pipes_and_no_other_handle`
/// has the run mode start is this test file's own program, run for this one
/// test by name. With the variable unset, as in every ordinary run, it does
/// nothing. Set, it signals the event whose handle value the variable holds,
/// whatever that value is to it, and prints that it ran.
#[test]
fn inheritance_probe() {
    let Ok(value) = std::env::var(PROBE_EVENT) else { return };
    let handle: usize = value.parse().expect("an event handle's number");
    // SAFETY: the system checks a handle value; one that names nothing here
    // (the case under test) makes the call fail and changes nothing.
    let signalled = unsafe { SetEvent(handle as HANDLE) } != 0;
    println!("PROBE ran signalled={signalled}");
}

/// The program is started with a handle list: it inherits its three pipes and
/// no other handle, though this process holds an inheritable one that the run
/// mode itself inherited (Rust's `Command` lets a child inherit every
/// inheritable handle). A program that did inherit it could signal this
/// process's event, which is the one thing seen from out here.
#[test]
fn the_program_inherits_its_three_pipes_and_no_other_handle() {
    let attrs = SECURITY_ATTRIBUTES { nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: std::ptr::null_mut(), bInheritHandle: 1 };
    // SAFETY: `attrs` lives through the call; the event has no name.
    let event = unsafe { CreateEventW(&attrs, 1, 0, std::ptr::null()) };
    assert!(!event.is_null(), "an event could not be made: {}", std::io::Error::last_os_error());
    let program = std::env::current_exe().expect("this test program's path");
    let program = program.to_str().expect("a Unicode path").to_string();
    let value = (event as usize).to_string();
    let r = run("60", request(&[program.as_str(), "--exact", "inheritance_probe", "--nocapture"], &folder(), &[(PROBE_EVENT, value.as_str())]));
    // SAFETY: `event` is the open handle made above.
    let state = unsafe { WaitForSingleObject(event, 0) };
    // SAFETY: the same handle, closed once.
    unsafe { CloseHandle(event) };
    assert_eq!(r.code, Some(0), "{}", r.err);
    let (out, v) = r.result();
    let out = String::from_utf8_lossy(&out).into_owned();
    assert_eq!(code_of(&v), Some(0), "{out:?}");
    assert!(out.contains("PROBE ran signalled="), "the probe did not run: {out:?}");
    assert_eq!(state, WAIT_TIMEOUT, "the program signalled the event, so it inherited a handle that was not one of its three pipes: {out:?}");
}

/// A request line for `argv` with an exact command line `line` (plan step
/// L4.10), in `cwd`, with no variables of its own, and its line end.
fn request_with_line(argv: &[&str], line: Value, cwd: &str) -> Vec<u8> {
    let mut l = Value::obj(vec![("argv", Value::strs(argv)), ("cwd", Value::str(cwd)), ("env", Value::Obj(Vec::new())), ("line", line)]).to_json().into_bytes();
    l.push(b'\n');
    l
}

/// Plan step L4.10: a command file (an npm shim) starts as cmd.exe from the
/// system folder, by its full path, with the exact line the app built (the
/// launch's shim rule: no AutoRun, no `!` expansion, the file and each value
/// in double quotes). cmd.exe reads that line, not one built from argv, so
/// the command file gets its values whole, `&`, a space and brackets
/// included, and the run's code is the command file's. The path is taken in
/// any case of its ASCII letters, as Windows opens it.
#[test]
fn a_command_file_starts_through_cmd_exe_from_the_system_folder_on_its_exact_line() {
    let dir = scratch("line");
    let shim = dir.join("echo-args.cmd");
    std::fs::write(&shim, "@echo off\r\necho [%*]\r\nexit /b 7\r\n").expect("a command file");
    let shim = shim.to_string_lossy().into_owned();
    for program in [cmd(), cmd().to_uppercase()] {
        let line = format!("\"{program}\" /d /v:off /s /c \"\"{shim}\" \"a b\" \"c&d\" \"x(y)\"\"");
        let r = run("60", request_with_line(&[&program], Value::str(&line), &folder()));
        assert_eq!(r.code, Some(0), "{program}: {}", r.err);
        let (out, v) = r.result();
        assert_eq!(String::from_utf8_lossy(&out), "[\"a b\" \"c&d\" \"x(y)\"]\r\n", "{program}: {}", r.err);
        assert_eq!((code_of(&v), signal_of(&v), flag(&v, "timeout"), flag(&v, "cut")), (Some(7), None, false, false), "{program}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

/// Plan step L4.10: a line is taken only with argv holding cmd.exe from the
/// system folder alone (`<SystemRoot>\System32\cmd.exe`, by that full path),
/// as a non-empty string with no NUL, given once. Any other program, another
/// cmd.exe, arguments beside it or a line that is not one is refused, with
/// its own words, and nothing starts.
#[test]
fn a_line_for_any_other_program_or_that_is_not_one_is_refused_and_starts_nothing() {
    let dir = scratch("line-refused");
    let mark = dir.join("started");
    let make = format!("\"{}\" /d /s /c \"type nul > {}\"", cmd(), mark.display());
    let root = std::env::var("SystemRoot").expect("SystemRoot is set");
    let other_cmd = format!("{root}\\SysWOW64\\cmd.exe");
    let slashed = cmd().replace('\\', "/");
    let here = folder();
    let twice = {
        let line = Value::str(&make);
        let mut l = Value::obj(vec![("argv", Value::strs(&[&cmd()])), ("cwd", Value::str(&here)), ("env", Value::Obj(Vec::new())), ("line", line.clone()), ("line", line)]).to_json().into_bytes();
        l.push(b'\n');
        l
    };
    for (what, input, says) in [
        ("the helper's fake CLI", request_with_line(&[FAKE], Value::str(&make), &here), "cmd.exe"),
        ("another cmd.exe", request_with_line(&[&other_cmd], Value::str(&make), &here), "cmd.exe"),
        ("the system cmd.exe written with slashes", request_with_line(&[&slashed], Value::str(&make), &here), "cmd.exe"),
        ("cmd.exe with an argument beside the line", request_with_line(&[&cmd(), "/d"], Value::str(&make), &here), "argv holds the program alone"),
        ("an empty line", request_with_line(&[&cmd()], Value::str(""), &here), "line is empty"),
        ("a line with a NUL", request_with_line(&[&cmd()], Value::str(&format!("{make}\u{0}")), &here), "NUL"),
        ("a line that is not a string", request_with_line(&[&cmd()], Value::strs(&[&make]), &here), "line must be a string"),
        ("a line given twice", twice, "exactly argv, cwd and env"),
    ] {
        let r = run("60", input);
        assert_eq!(r.code, Some(1), "{what}: {}", r.err);
        assert!(r.out.is_empty(), "{what}: {:?}", String::from_utf8_lossy(&r.out));
        assert!(r.err.starts_with("aicc-helper: run: "), "{what}: {}", r.err);
        assert!(r.err.contains(says), "{what}: {}", r.err);
    }
    assert!(!mark.exists(), "a refused line started the program");
    let _ = std::fs::remove_dir_all(&dir);
}
