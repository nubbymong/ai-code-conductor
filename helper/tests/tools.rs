//! The tools mode (2.1.3-beta.32, plan v3.3 lane L4, planning #535; protocol
//! section 4): `aicc-helper tools` run on this runner, and the runner the
//! mode starts its programs with (`tools::run_bounded`). On every OS the
//! Helper jobs run.
//!
//! The live tests print the runner's readings, which the job's log keeps
//! (the test harness does not capture them): `F10`, the mode's line on this
//! runner, and `F9`, how long each probe took (plan section 12). The
//! recorded cases of each probe are the unit tests in `src/tools.rs`.

use aicc_helper::json::{self, Value};
use aicc_helper::tools::{self, run_bounded, Ran, System, ThisMachine, ENTRY_FIELDS, LINE_FIELDS, MAX_COUNT, MAX_LINE_BYTES, MODE_LIMIT};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE_CLI: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
/// What a run of the mode may take past its own time: its start and its print.
const SLACK: Duration = Duration::from_secs(4);
/// A token as the app makes one (64 lower-case hex).
const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

/// The helper run with `args`, its standard input closed, neither token from
/// this process but the ones in `env`; with how long it took.
fn helper(args: &[&str], env: &[(&str, &str)]) -> (Output, Duration) {
    let mut c = Command::new(HELPER);
    c.args(args).stdin(Stdio::null());
    c.env_remove("AICC_ASKPASS_TOKEN").env_remove("AICC_SUDO_TOKEN");
    for (k, v) in env {
        c.env(k, v);
    }
    let started = Instant::now();
    let out = c.output().expect("the helper runs");
    (out, started.elapsed())
}

/// A line the job's log keeps: written past the test harness's capture.
fn reading(text: &str) {
    let _ = writeln!(std::io::stderr(), "{text}");
}

/// The runner's image, as GitHub names it.
fn runner() -> String {
    std::env::var("ImageOS").unwrap_or_else(|_| "not a hosted runner".to_string())
}

/// GitHub's own x86-64 Ubuntu runner, which holds Docker (plan section 5:
/// "Docker on the Linux runner at least").
fn on_github_ubuntu_x64() -> bool {
    cfg!(all(target_os = "linux", target_arch = "x86_64"))
        && std::env::var("GITHUB_ACTIONS").map_or(false, |v| v == "true")
        && std::env::var("ImageOS").map_or(false, |v| v.starts_with("ubuntu"))
}

#[test]
fn the_mode_prints_one_line_of_the_fixed_fields_for_this_systems_tools_within_its_time() {
    let (out, took) = helper(&["tools"], &[]);
    let stdout = String::from_utf8(out.stdout.clone()).expect("the line is UTF-8");
    assert!(out.status.success(), "{:?} {stdout:?} {}", out.status, String::from_utf8_lossy(&out.stderr));
    assert!(stdout.ends_with('\n') && stdout.matches('\n').count() == 1, "one line: {stdout:?}");
    assert!(stdout.len() <= MAX_LINE_BYTES, "{} bytes", stdout.len());
    let line = stdout.trim_end_matches(['\r', '\n']);
    let v = json::parse(line.as_bytes()).expect("the line is JSON");
    assert_eq!(v.keys().expect("an object"), LINE_FIELDS);
    assert_eq!(v.get("v").and_then(Value::as_u64), Some(1));
    let set: Vec<&str> = System::this().tools().iter().map(|t| t.id()).collect();
    let mut last: Option<usize> = None;
    for e in v.get("tools").and_then(Value::as_array).expect("a tools array") {
        let keys = e.keys().expect("an object");
        assert!(keys.as_slice() == ENTRY_FIELDS || keys.as_slice() == &ENTRY_FIELDS[..4], "{keys:?}");
        let id = e.get("tool").and_then(Value::as_str).expect("a tool");
        let at = set.iter().position(|t| *t == id).unwrap_or_else(|| panic!("{id} is not of this system's set {set:?}"));
        assert!(last.map_or(true, |l| at > l), "{line}: the set's order, each tool once");
        last = Some(at);
        assert_eq!(e.get("installed").and_then(Value::as_bool), Some(true), "{line}");
        assert!(e.get("running").and_then(Value::as_bool).is_some(), "{line}");
        let counted = e.get("counted").and_then(Value::as_bool).expect("counted");
        assert_eq!(counted, keys.len() == ENTRY_FIELDS.len(), "{line}");
        if counted {
            let all = e.get("count").and_then(Value::as_u64).expect("a count");
            let running = e.get("running_count").and_then(Value::as_u64).expect("a running count");
            assert!(all <= MAX_COUNT && running <= all, "{line}");
        }
    }
    reading(&format!("F10 tools on {} {} ({}): {line} in {} ms", std::env::consts::OS, std::env::consts::ARCH, runner(), took.as_millis()));
    assert!(took <= MODE_LIMIT + SLACK, "the mode took {took:?}");
    if on_github_ubuntu_x64() {
        assert!(line.contains(r#"{"tool":"docker","installed":true,"#), "GitHub's Ubuntu runner holds Docker: {line}");
    }
}

#[test]
fn each_probe_on_this_runner_ends_within_the_modes_time() {
    let started = Instant::now();
    let probed = tools::probe_timed(&ThisMachine, System::this());
    let took = started.elapsed();
    assert_eq!(probed.iter().map(|p| p.tool).collect::<Vec<_>>(), System::this().tools());
    for p in &probed {
        reading(&format!("F9 {} on {} {} ({}): {} ms, {:?}", p.tool.id(), std::env::consts::OS, std::env::consts::ARCH, runner(), p.took.as_millis(), p.entry));
        assert!(p.took <= MODE_LIMIT + SLACK, "{:?} took {:?}", p.tool, p.took);
    }
    assert!(took <= MODE_LIMIT + SLACK, "the probes took {took:?}");
}

#[test]
fn any_argument_is_a_usage_error_and_nothing_is_probed_or_printed() {
    for args in [&["tools", "extra"][..], &["tools", "--timeout", "5"][..], &["tools", ""][..]] {
        let (out, _) = helper(args, &[]);
        assert_eq!(out.status.code(), Some(2), "{args:?}");
        assert!(out.stdout.is_empty(), "{args:?}");
        assert!(String::from_utf8_lossy(&out.stderr).contains("tools takes no argument"), "{args:?}");
    }
}

#[cfg(unix)]
#[test]
fn an_argument_that_is_not_unicode_is_a_usage_error() {
    use std::os::unix::ffi::OsStrExt;
    let out = Command::new(HELPER)
        .arg("tools")
        .arg(std::ffi::OsStr::from_bytes(b"\xff"))
        .stdin(Stdio::null())
        .env_remove("AICC_ASKPASS_TOKEN")
        .env_remove("AICC_SUDO_TOKEN")
        .output()
        .expect("the helper runs");
    assert_eq!(out.status.code(), Some(2));
    assert!(out.stdout.is_empty());
}

/// With ssh's askpass token or sudo's set, `tools` is still the helper's own
/// command (askpass.rs HELPER_COMMANDS), not an asker.
#[test]
fn it_is_the_helpers_own_command_with_an_askpass_or_sudo_token_set() {
    for env in [[("AICC_ASKPASS_TOKEN", TOKEN)], [("AICC_SUDO_TOKEN", TOKEN)]] {
        let (out, _) = helper(&["tools"], &env);
        assert!(out.status.success(), "{env:?}: {:?} {}", out.status, String::from_utf8_lossy(&out.stderr));
        assert!(String::from_utf8_lossy(&out.stdout).starts_with(r#"{"v":1,"tools":["#), "{env:?}");
    }
}

#[test]
fn a_program_that_ends_gives_its_code_and_its_output() {
    match run_bounded(Path::new(HELPER), &["version"], Duration::from_secs(30)) {
        Ran::Ended { code, out, cut, .. } => {
            assert_eq!(code, Some(0));
            assert_eq!(String::from_utf8_lossy(&out).trim_end(), format!("aicc-helper {}", aicc_helper::VERSION));
            assert!(!cut);
        }
        other => panic!("{other:?}"),
    }
    match run_bounded(Path::new(HELPER), &["no-such-command"], Duration::from_secs(30)) {
        Ran::Ended { code, out, err, cut } => {
            assert_eq!(code, Some(2));
            assert!(out.is_empty() && !cut);
            assert!(String::from_utf8_lossy(&err).contains("unknown command"), "{}", String::from_utf8_lossy(&err));
        }
        other => panic!("{other:?}"),
    }
}

/// A tool that does not answer in its time: ended at its limit.
#[test]
fn a_program_still_running_at_its_limit_is_ended_and_reads_as_timed_out() {
    let started = Instant::now();
    assert_eq!(run_bounded(Path::new(FAKE_CLI), &["--sleep", "30"], Duration::from_millis(500)), Ran::TimedOut);
    let took = started.elapsed();
    assert!(took >= Duration::from_millis(500) && took < Duration::from_secs(5), "{took:?}");
}

#[test]
fn a_name_that_is_not_a_full_path_or_no_program_there_starts_nothing() {
    assert_eq!(run_bounded(Path::new("aicc-helper"), &["version"], Duration::from_secs(5)), Ran::NotStarted);
    let missing = Path::new(HELPER).with_file_name("no-such-program-here");
    assert_eq!(run_bounded(&missing, &[], Duration::from_secs(5)), Ran::NotStarted);
}
