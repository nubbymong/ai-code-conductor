//! The tray process (2.1.3-beta.37, lane TRAY37; `src/tray.rs`), as the app
//! runs it on Windows: `aicc-helper tray` starts one tray per store and
//! prints `AICC-TRAY started <pid>`, hands a running tray a new app process
//! (`AICC-TRAY handed`), and asks it to end (`AICC-TRAY end asked`, or
//! `AICC-TRAY none` with no tray). A tray whose app process is gone with no
//! agent session held ends itself (a start that finds it so prints
//! `AICC-TRAY ended`). The app here is a stand-in that runs until
//! its standard input ends (`aicc-helper wait`). The tray's window is hidden
//! and its icon needs the shell's notification area, which a CI runner may
//! not have: nothing here reads the icon, only the process, its window and
//! its answers. macOS and Linux have no tray: exit 4.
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

fn started(o: &Output) -> Tray {
    let out = String::from_utf8_lossy(&o.stdout);
    let pid = out.trim().strip_prefix("AICC-TRAY started ").and_then(|p| p.parse::<u32>().ok());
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
