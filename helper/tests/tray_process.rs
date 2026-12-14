//! The tray process (2.1.3-beta.37, lane TRAY37; `src/tray.rs`), as the app
//! runs it on Windows: `aicc-helper tray` starts one tray per store and
//! prints `AICC-TRAY started <pid>`, hands a running tray a new app process
//! (`AICC-TRAY handed`), and asks it to end (`AICC-TRAY end asked`, or
//! `AICC-TRAY none` with no tray). A tray whose app process is gone with no
//! agent session held ends itself (a start that finds it so prints
//! `AICC-TRAY ended`). While an agent session is held it answers an end with
//! `AICC-TRAY kept`, stays after its app goes, and ends once none is held.
//! The app here is a stand-in that runs until its standard input ends
//! (`aicc-helper wait`), and so is a held session's holder: its record in
//! the store names such a stand-in, which is never asked anything (the tray
//! reads records, `store::held`, and connects to a holder only for End all,
//! which needs a user at its dialog). The tray's window is hidden
//! and its icon needs the shell's notification area, which a CI runner may
//! not have: nothing here reads the icon, only the process, its window and
//! its answers. macOS and Linux have no tray: exit 4.
//!
//! 2.1.3-beta.38 (RECP3 PR 3): a start with `--agents` gives the first
//! notice from the icon and leaves the store's told mark only once Windows
//! has taken it. Windows may hold it back (quiet time: a new user's first
//! hour, which a fresh runner's session is in; focus assist), and on a runner
//! with no notification area (no Shell_TrayWnd) the icon is never added, so
//! nothing is told: then no mark is left, and the next start tries again.
//! Either way the mark is an empty plain file, a start with no `--agents`
//! leaves none, and the tray runs on all the same.
#![cfg_attr(not(windows), allow(dead_code))]

use std::path::PathBuf;
use std::process::{Child, Command, Output, Stdio};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");

fn run(args: &[&str]) -> Output {
    Command::new(HELPER).args(args).stdin(Stdio::null()).output().expect("run aicc-helper")
}

fn text(o: &Output) -> String {
    format!("exit {:?}\nstdout: {}\nstderr: {}", o.status.code(), String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr))
}

/// A store of this test's own, removed at the end.
struct Store(PathBuf);

impl Store {
    fn new(name: &str) -> Store {
        let dir = std::env::temp_dir().join(format!("aicc-tray-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("make the store");
        Store(dir)
    }

    fn path(&self) -> &str {
        self.0.to_str().expect("a Unicode temp folder")
    }
}

impl Drop for Store {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// An app stand-in: runs until its standard input ends, or it is dropped.
struct App(Child);

impl App {
    fn start() -> App {
        App(Command::new(HELPER).arg("wait").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().expect("start the stand-in app"))
    }

    fn pid(&self) -> String {
        self.0.id().to_string()
    }

    /// The app goes, as a crash would take it.
    fn end(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

impl Drop for App {
    fn drop(&mut self) {
        self.end();
    }
}

/// The tray a start reported: ended at the end of the test if it still runs.
struct Tray(u32);

impl Drop for Tray {
    fn drop(&mut self) {
        if aicc_helper::pids::alive(self.0) {
            let _ = Command::new("taskkill").args(["/F", "/PID", &self.0.to_string()]).output();
        }
    }
}

/// The tray a start reported. A runner whose job does not let a process
/// leave it gets a tray inside that job, which the line says (`inside-job`).
fn started(o: &Output) -> Tray {
    let out = String::from_utf8_lossy(&o.stdout);
    let pid = out.trim().strip_prefix("AICC-TRAY started ").map(|p| p.strip_suffix(" inside-job").unwrap_or(p)).and_then(|p| p.parse::<u32>().ok());
    assert!(o.status.success(), "{}", text(o));
    Tray(pid.unwrap_or_else(|| panic!("no started line: {}", text(o))))
}

fn gone_within(pid: u32, wait: Duration) -> bool {
    let until = Instant::now() + wait;
    while Instant::now() < until {
        if !aicc_helper::pids::alive(pid) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    !aicc_helper::pids::alive(pid)
}

fn tray_args<'a>(store: &'a Store, app: &'a str) -> [&'a str; 5] {
    ["tray", "--store", store.path(), "--app-pid", app]
}

fn said(o: &Output) -> String {
    String::from_utf8_lossy(&o.stdout).trim().to_string()
}

/// A held agent session: its record in `store`, as a holder writes it,
/// naming a stand-in process (`aicc-helper wait`) started before the record,
/// so the store counts it as held while the stand-in runs (`store::held`).
/// Its end leaves the record, as a holder that crashed leaves it.
struct HeldAgent(Child);

impl HeldAgent {
    const SESSION: &'static str = "ag0123456789abcdef0123456789abcd";

    fn write(store: &std::path::Path) -> HeldAgent {
        let child = Command::new(HELPER).arg("wait").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().expect("start the stand-in holder");
        let random = "0".repeat(aicc_helper::transport::ENDPOINT_RANDOM_HEX);
        let rec = aicc_helper::store::Record {
            session: Self::SESSION.to_string(),
            label: "Terminal 1".to_string(),
            pid: child.id(),
            endpoint: aicc_helper::transport::endpoint_name(Self::SESSION, &random),
            nonce: "0123456789abcdef0123456789abcdef".to_string(),
            helper: aicc_helper::VERSION.to_string(),
            started: aicc_helper::store::now_ms(),
            // A tab's agent hold on Windows (manager.ts AGENT_AWAY_SECS): the
            // tray counts only a hold the app comes back for (tray.rs counted).
            lifetime: aicc_helper::store::Lifetime::Away(1800),
            attached: false,
            child: "running".to_string(),
            code: None,
        };
        let held = HeldAgent(child);
        aicc_helper::store::write(store, &rec).expect("write the held session's record");
        assert!(aicc_helper::store::is_agent(Self::SESSION));
        let read = aicc_helper::store::held(store).expect("read the store");
        assert_eq!(read.iter().map(|r| r.session.as_str()).collect::<Vec<_>>(), vec![Self::SESSION], "the store does not count the stand-in's record as held");
        held
    }

    /// The session ends; its record stays.
    fn end(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

impl Drop for HeldAgent {
    fn drop(&mut self) {
        self.end();
    }
}

#[cfg(windows)]
#[test]
fn one_tray_per_store_takes_the_next_app_and_ends_when_asked_with_nothing_held() {
    let store = Store::new("one");
    let first = App::start();
    let p1 = first.pid();
    let tray = started(&run(&tray_args(&store, &p1)));
    assert!(aicc_helper::pids::alive(tray.0), "the tray is not running");
    // The same store again, as the app's next start does: the running tray
    // takes the new app process, and no second one starts.
    let next = App::start();
    let p2 = next.pid();
    let handed = run(&tray_args(&store, &p2));
    assert!(handed.status.success(), "{}", text(&handed));
    assert_eq!(String::from_utf8_lossy(&handed.stdout).trim(), "AICC-TRAY handed", "{}", text(&handed));
    // The first app goes: the tray keeps the one it was handed.
    drop(first);
    std::thread::sleep(Duration::from_secs(2));
    assert!(aicc_helper::pids::alive(tray.0), "the tray ended though the app it was handed runs");
    // A normal quit with nothing held asks it to end.
    let end = run(&["tray", "--store", store.path(), "--end"]);
    assert!(end.status.success(), "{}", text(&end));
    assert_eq!(String::from_utf8_lossy(&end.stdout).trim(), "AICC-TRAY end asked", "{}", text(&end));
    assert!(gone_within(tray.0, Duration::from_secs(10)), "the tray did not end when asked");
    let none = run(&["tray", "--store", store.path(), "--end"]);
    assert!(none.status.success(), "{}", text(&none));
    assert_eq!(String::from_utf8_lossy(&none.stdout).trim(), "AICC-TRAY none", "{}", text(&none));
    drop(next);
}

#[cfg(windows)]
#[test]
fn the_tray_ends_itself_once_its_app_is_gone_with_no_agent_session_held() {
    let store = Store::new("gone");
    let mut app = App::start();
    let pid = app.pid();
    let tray = started(&run(&tray_args(&store, &pid)));
    assert!(aicc_helper::pids::alive(tray.0));
    app.end();
    assert!(gone_within(tray.0, Duration::from_secs(10)), "the tray stayed after its app went with nothing held");
}

#[cfg(windows)]
#[test]
fn a_tray_for_an_app_that_is_already_gone_with_nothing_held_starts_and_ends() {
    let store = Store::new("late");
    let mut app = App::start();
    let pid = app.pid();
    app.end();
    let o = run(&tray_args(&store, &pid));
    assert!(o.status.success(), "{}", text(&o));
    // It ended before the starter found its window (`AICC-TRAY ended`), or
    // the starter found it and it ends at once: either way it does not stay.
    if String::from_utf8_lossy(&o.stdout).trim() != "AICC-TRAY ended" {
        let tray = started(&o);
        assert!(gone_within(tray.0, Duration::from_secs(10)), "the tray stayed for an app that was gone");
    }
}

#[cfg(windows)]
#[test]
fn with_an_agent_session_held_the_tray_keeps_at_an_end_stays_after_its_app_and_ends_once_none_is_held() {
    // The store in a folder of the test's own, as the app keeps it: the tray
    // reads the app's running mark beside it (none here: a crash's close).
    let root = Store::new("held");
    let store = root.0.join("store");
    std::fs::create_dir_all(&store).expect("make the store");
    let store_arg = store.to_str().expect("a Unicode temp folder").to_string();
    let mut held = HeldAgent::write(&store);
    let mut app = App::start();
    let pid = app.pid();
    let tray = started(&run(&["tray", "--store", &store_arg, "--app-pid", &pid]));
    // A normal quit that could not end the agent session: the tray says it
    // keeps, and stays.
    let end = run(&["tray", "--store", &store_arg, "--end"]);
    assert!(end.status.success(), "{}", text(&end));
    assert_eq!(said(&end), "AICC-TRAY kept", "{}", text(&end));
    std::thread::sleep(Duration::from_secs(1));
    assert!(aicc_helper::pids::alive(tray.0), "the tray ended at an end while an agent session was held");
    // The app goes, as a crash would take it: the tray stays (amber) while the
    // session is held, and still keeps at an end.
    app.end();
    std::thread::sleep(Duration::from_secs(3));
    assert!(aicc_helper::pids::alive(tray.0), "the tray ended when its app went with an agent session held");
    let again = run(&["tray", "--store", &store_arg, "--end"]);
    assert_eq!(said(&again), "AICC-TRAY kept", "{}", text(&again));
    assert!(aicc_helper::pids::alive(tray.0), "the tray ended at a second end while an agent session was held");
    // The session ends and its record stays (nothing in the store changes):
    // the tray reads the store again within CLOSED_LOOK while closed, and ends.
    held.end();
    assert!(gone_within(tray.0, Duration::from_secs(12)), "the tray stayed once no agent session was held");
}

#[cfg(windows)]
#[test]
fn the_hidden_mode_is_single_per_store() {
    let store = Store::new("single");
    let app = App::start();
    let pid = app.pid();
    let tray = started(&run(&tray_args(&store, &pid)));
    let second = run(&["__tray", "--store", store.path(), "--app-pid", &pid]);
    assert_eq!(second.status.code(), Some(3), "{}", text(&second));
    assert!(aicc_helper::pids::alive(tray.0), "the first tray ended");
    drop(app);
    assert!(gone_within(tray.0, Duration::from_secs(10)));
}

#[test]
fn a_command_line_the_tray_does_not_take_is_a_usage_error() {
    let store = Store::new("usage");
    for bad in [
        vec!["tray"],
        vec!["tray", "--store", store.path()],
        vec!["tray", "--store", "relative", "--app-pid", "1"],
        vec!["tray", "--store", store.path(), "--app-pid", "0"],
        vec!["tray", "--store", store.path(), "--end", "--app-pid", "1"],
        vec!["tray", "--store", store.path(), "--app-pid", "1", "--open", "AI Code Conductor.exe"],
    ] {
        let o = run(&bad);
        assert_eq!(o.status.code(), Some(2), "{bad:?}: {}", text(&o));
        assert!(o.stdout.is_empty(), "{bad:?}: {}", text(&o));
    }
}

#[cfg(not(windows))]
#[test]
fn there_is_no_tray_on_this_system() {
    let store = Store::new("none");
    let o = run(&["tray", "--store", store.path(), "--app-pid", &std::process::id().to_string()]);
    assert_eq!(o.status.code(), Some(4), "{}", text(&o));
    assert!(o.stdout.is_empty(), "{}", text(&o));
    let end = run(&["tray", "--store", store.path(), "--end"]);
    assert_eq!(end.status.code(), Some(4), "{}", text(&end));
}

/// Whether this session has a taskbar (the notification area's window).
#[cfg(windows)]
fn has_taskbar() -> bool {
    let class: Vec<u16> = "Shell_TrayWnd".encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: `class` is NUL-ended and lives through the call.
    !unsafe { windows_sys::Win32::UI::WindowsAndMessaging::FindWindowW(class.as_ptr(), std::ptr::null()) }.is_null()
}

#[cfg(windows)]
#[test]
fn a_start_with_agents_leaves_an_empty_told_mark_only_where_windows_took_the_notice_and_none_without_agents() {
    let store = Store::new("told");
    let app = App::start();
    let pid = app.pid();
    let mut args = tray_args(&store, &pid).to_vec();
    args.push("--agents");
    let tray = started(&run(&args));
    let told = store.0.join(aicc_helper::tray::TOLD);
    let taskbar = has_taskbar();
    let until = Instant::now() + Duration::from_secs(10);
    while taskbar && !told.exists() && Instant::now() < until {
        std::thread::sleep(Duration::from_millis(100));
    }
    // The mark is left only once Windows took the notice, which needs the
    // notification area and is Windows' own call (quiet time, focus assist).
    let taken = told.exists();
    println!("taskbar {taskbar}, first notice taken by Windows {taken}");
    if !taskbar {
        assert!(!taken, "no notification area, yet a told mark {}", told.display());
    }
    if taken {
        let meta = std::fs::symlink_metadata(&told).expect("read the told mark");
        assert!(meta.is_file() && meta.len() == 0, "the told mark is an empty plain file: {}", told.display());
    }
    assert!(aicc_helper::pids::alive(tray.0), "the tray runs on");
    let end = run(&["tray", "--store", store.path(), "--end"]);
    assert_eq!(said(&end), "AICC-TRAY end asked", "{}", text(&end));
    assert!(gone_within(tray.0, Duration::from_secs(10)));
    // A start with no `--agents` leaves no mark where none was.
    let plain = Store::new("not-told");
    let tray = started(&run(&tray_args(&plain, &pid)));
    std::thread::sleep(Duration::from_secs(2));
    assert!(!plain.0.join(aicc_helper::tray::TOLD).exists(), "no --agents, no notice");
    let end = run(&["tray", "--store", plain.path(), "--end"]);
    assert_eq!(said(&end), "AICC-TRAY end asked", "{}", text(&end));
    assert!(gone_within(tray.0, Duration::from_secs(10)));
    drop(app);
}

/// "Once" at the process level: a store that already has the told mark keeps
/// it exactly as it was through a start with `--agents` (no truncation, no
/// removal and re-creation). That nothing is told again is `first_notice_due`'s
/// rule (tests/tray.rs); a notification is not something a process test can
/// read back, so this checks what the tray can be seen to do to the mark.
#[cfg(windows)]
#[test]
fn a_told_store_keeps_its_mark_as_it_was_through_a_start_with_agents() {
    let store = Store::new("already-told");
    let told = store.0.join(aicc_helper::tray::TOLD);
    std::fs::write(&told, b"seeded").expect("seed the told mark");
    let before = std::fs::metadata(&told).expect("read the seeded mark").modified().expect("its time");
    let app = App::start();
    let pid = app.pid();
    let mut args = tray_args(&store, &pid).to_vec();
    args.push("--agents");
    let tray = started(&run(&args));
    // Long enough for the tray's first look at its icon and the notice's
    // retries; the mark is read at the first show.
    std::thread::sleep(Duration::from_secs(3));
    assert!(aicc_helper::pids::alive(tray.0), "the tray runs on");
    let after = std::fs::metadata(&told).expect("the mark is still there");
    assert_eq!(std::fs::read(&told).expect("read the mark"), b"seeded", "the told mark's contents are as seeded");
    assert_eq!(after.modified().expect("its time"), before, "the told mark was not rewritten");
    let end = run(&["tray", "--store", store.path(), "--end"]);
    assert_eq!(said(&end), "AICC-TRAY end asked", "{}", text(&end));
    assert!(gone_within(tray.0, Duration::from_secs(10)));
    drop(app);
}
