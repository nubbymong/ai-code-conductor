//! The tools mode (2.1.3-beta.32, plan v3.3 lane L4, planning #535; protocol
//! section 4): `aicc-helper tools` run on this runner, and the runner the
//! mode starts its programs with (`tools::run_bounded`). On every OS the
//! Helper jobs run.
//!
//! The live tests print the runner's readings, which the job's log keeps
//! (the test harness does not capture them): `F10`, the mode's line on this
//! runner, and `F9`, how long each probe took (plan section 12). They run
//! one at a time (`alone`), so each reading is of its own run, not of one
//! sharing the runner with another test's PowerShell or Podman start. The
//! recorded cases of each probe are the unit tests in `src/tools.rs`.

use aicc_helper::json::{self, Value};
use aicc_helper::tools::{self, run_bounded, Ran, System, ThisMachine, ENTRY_FIELDS, LINE_FIELDS, MAX_COUNT, MAX_LINE_BYTES, MODE_LIMIT};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE_CLI: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
/// What a run of the mode may take past its own time: its start and its print.
const SLACK: Duration = Duration::from_secs(4);
/// A token as the app makes one (64 lower-case hex).
const TOKEN: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

/// The live tests' turn: one at a time.
static LIVE: Mutex<()> = Mutex::new(());

fn alone() -> MutexGuard<'static, ()> {
    LIVE.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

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

fn on_github() -> bool {
    std::env::var("GITHUB_ACTIONS").map_or(false, |v| v == "true")
}

/// GitHub's own x86-64 Ubuntu runner, which holds Docker (plan section 5:
/// "Docker on the Linux runner at least").
fn on_github_ubuntu_x64() -> bool {
    cfg!(all(target_os = "linux", target_arch = "x86_64")) && on_github() && runner().starts_with("ubuntu")
}

/// The tools GitHub's runner image holds, by F10 (runs 48052446213 and
/// 48056366020): Hyper-V and WSL on the Windows Server 2025 image, Docker
/// and Podman on the arm64 Ubuntu image, Docker on the x86-64 one. Only
/// their presence is held, not their state or counts.
fn held_here() -> Vec<&'static str> {
    let image = runner();
    if !on_github() {
        Vec::new()
    } else if cfg!(windows) && image.starts_with("win25") {
        vec!["hyper-v", "wsl"]
    } else if cfg!(all(target_os = "linux", target_arch = "aarch64")) && image.starts_with("ubuntu24") {
        vec!["docker", "podman"]
    } else if on_github_ubuntu_x64() {
        vec!["docker"]
    } else {
        Vec::new()
    }
}

/// The mode's one line, its checks passed: one line of the fixed fields,
/// within its bounds, this system's tools in their order.
fn checked_line(out: &Output) -> String {
    let stdout = String::from_utf8(out.stdout.clone()).expect("the line is UTF-8");
    assert!(out.status.success(), "{:?} {stdout:?} {}", out.status, String::from_utf8_lossy(&out.stderr));
    assert!(stdout.ends_with('\n') && stdout.matches('\n').count() == 1, "one line: {stdout:?}");
    assert!(stdout.len() <= MAX_LINE_BYTES, "{} bytes", stdout.len());
    let line = stdout.trim_end_matches(['\r', '\n']).to_string();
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
    line
}

/// A tool's reading in a line: (running, counted), or None with no entry.
fn reading_of(line: &str, id: &str) -> Option<(bool, bool)> {
    let v = json::parse(line.trim_end().as_bytes()).ok()?;
    let e = v.get("tools")?.as_array()?.iter().find(|e| e.get("tool").and_then(Value::as_str) == Some(id))?;
    Some((e.get("running").and_then(Value::as_bool) == Some(true), e.get("counted").and_then(Value::as_bool) == Some(true)))
}

#[test]
fn the_mode_prints_one_line_of_the_fixed_fields_for_this_systems_tools_within_its_time() {
    let _alone = alone();
    let (out, took) = helper(&["tools"], &[]);
    let line = checked_line(&out);
    reading(&format!("F10 tools on {} {} ({}): {line} in {} ms", std::env::consts::OS, std::env::consts::ARCH, runner(), took.as_millis()));
    assert!(took <= MODE_LIMIT + SLACK, "the mode took {took:?}");
    for id in held_here() {
        assert!(reading_of(&line, id).is_some(), "{} holds {id}: {line}", runner());
    }
    if on_github_ubuntu_x64() {
        // Its engine runs at its own socket: read there, by --host, and counted.
        assert_eq!(reading_of(&line, "docker"), Some((true, true)), "GitHub's Ubuntu runner's Docker is counted: {line}");
    }
}

#[test]
fn each_probe_on_this_runner_ends_within_the_modes_time() {
    let _alone = alone();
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
    let _alone = alone();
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
    let _alone = alone();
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
    let _alone = alone();
    for env in [[("AICC_ASKPASS_TOKEN", TOKEN)], [("AICC_SUDO_TOKEN", TOKEN)]] {
        let (out, _) = helper(&["tools"], &env);
        assert!(out.status.success(), "{env:?}: {:?} {}", out.status, String::from_utf8_lossy(&out.stderr));
        assert!(String::from_utf8_lossy(&out.stdout).starts_with(r#"{"v":1,"tools":["#), "{env:?}");
    }
}

#[test]
fn a_program_that_ends_gives_its_code_and_its_output() {
    let _alone = alone();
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

/// A tool that does not answer in its time: ended at its limit, and waited
/// for no longer than `DRAIN_AT_LEAST` more.
#[test]
fn a_program_still_running_at_its_limit_is_ended_and_reads_as_timed_out() {
    let _alone = alone();
    let started = Instant::now();
    assert_eq!(run_bounded(Path::new(FAKE_CLI), &["--sleep", "30"], Duration::from_millis(500)), Ran::TimedOut);
    let took = started.elapsed();
    assert!(took >= Duration::from_millis(500) && took < Duration::from_secs(5), "{took:?}");
}

/// This process's children that have ended and were not waited for: each
/// process whose `stat` gives state `Z` and this process as its parent
/// (after its name, which is in parentheses: the state, then the parent).
#[cfg(target_os = "linux")]
fn zombie_children() -> Vec<String> {
    let me = std::process::id().to_string();
    let mut found = Vec::new();
    for entry in std::fs::read_dir("/proc").expect("the process table").flatten() {
        let pid = entry.file_name().to_string_lossy().into_owned();
        if pid.is_empty() || !pid.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        let stat = std::fs::read_to_string(entry.path().join("stat")).unwrap_or_default();
        let Some((_, rest)) = stat.rsplit_once(") ") else { continue };
        let mut fields = rest.split_whitespace();
        if fields.next() == Some("Z") && fields.next() == Some(me.as_str()) {
            found.push(pid);
        }
    }
    found
}

/// A program ended at its limit is waited for, so it leaves no zombie
/// behind in a long-running process.
#[cfg(target_os = "linux")]
#[test]
fn a_program_ended_at_its_limit_leaves_no_zombie() {
    let _alone = alone();
    // The check can fail: a child that ended and was not waited for is seen.
    let mut unwaited = Command::new(FAKE_CLI).args(["--sleep", "0"]).stdin(Stdio::null()).spawn().expect("the fake CLI starts");
    let pid = unwaited.id().to_string();
    std::thread::sleep(Duration::from_millis(500));
    assert!(zombie_children().contains(&pid), "a zombie is seen: {:?}", zombie_children());
    unwaited.wait().expect("waited for");
    assert!(!zombie_children().contains(&pid));

    assert_eq!(run_bounded(Path::new(FAKE_CLI), &["--sleep", "30"], Duration::from_millis(300)), Ran::TimedOut);
    assert_eq!(zombie_children(), Vec::<String>::new());
}

#[test]
fn a_name_that_is_not_a_full_path_or_no_program_there_starts_nothing() {
    let _alone = alone();
    assert_eq!(run_bounded(Path::new("aicc-helper"), &["version"], Duration::from_secs(5)), Ran::NotStarted);
    let missing = Path::new(HELPER).with_file_name("no-such-program-here");
    assert_eq!(run_bounded(&missing, &[], Duration::from_secs(5)), Ran::NotStarted);
}

/// Hyper-V's service state is read from sc.exe's answer on each Windows
/// runner whose image has Hyper-V: its number found, in the runner's own
/// language. sc.exe's own state line is kept in the job's log.
#[cfg(windows)]
#[test]
fn the_hyper_v_service_state_is_read_where_hyper_v_is() {
    let _alone = alone();
    let root = std::env::var("SystemRoot").expect("SystemRoot");
    if !Path::new(&format!(r"{root}\System32\vmms.exe")).is_file() {
        reading(&format!("F9 vmms on {} ({}): no Hyper-V", std::env::consts::ARCH, runner()));
        return;
    }
    let sc = format!(r"{root}\System32\sc.exe");
    let said = match run_bounded(Path::new(&sc), &["query", "vmms"], Duration::from_secs(30)) {
        Ran::Ended { code, out, .. } => {
            let text = String::from_utf8_lossy(&out).into_owned();
            let state = text.lines().map(str::trim).find(|l| l.contains(" : ") && (l.contains("RUNNING") || l.contains("STOPPED") || l.contains("PENDING") || l.contains("PAUSED"))).unwrap_or("no state line").to_string();
            format!("exit {code:?}, {state}")
        }
        other => format!("{other:?}"),
    };
    let started = Instant::now();
    let state = tools::hyper_v_service(&ThisMachine, Instant::now() + Duration::from_secs(30));
    reading(&format!("F9 vmms on {} ({}): {state:?} in {} ms; sc.exe: {said}", std::env::consts::ARCH, runner(), started.elapsed().as_millis()));
    assert!(matches!(state, tools::Service::Running | tools::Service::Stopped), "{state:?}; sc.exe: {said}");
}

/// wsl.exe's two quiet lists where WSL is: how each ended and the start of
/// its bytes, kept in the job's log. A reading for the rule the WSL probe
/// counts by (a quiet list ends with 0, with no distribution too), not a
/// check: the probe reads any other end as not counted.
#[cfg(windows)]
#[test]
fn wsl_quiet_lists_are_read_where_wsl_is() {
    const LISTS: [&[&str]; 2] = [&["--list", "--quiet"], &["--list", "--running", "--quiet"]];
    let _alone = alone();
    let Some(program) = tools::wsl_program(&ThisMachine) else {
        reading(&format!("F10 wsl on {} ({}): none", std::env::consts::ARCH, runner()));
        return;
    };
    for args in LISTS {
        let started = Instant::now();
        let said = match run_bounded(Path::new(&program), args, Duration::from_secs(30)) {
            Ran::Ended { code, out, .. } => {
                let start: String = out.iter().take(64).map(|b| format!("{b:02x}")).collect();
                format!("exit {code:?}, {} bytes, {start}", out.len())
            }
            other => format!("{other:?}"),
        };
        reading(&format!("F10 wsl {} on {} ({}): {said}, in {} ms", args.join(" "), std::env::consts::ARCH, runner(), started.elapsed().as_millis()));
    }
}


/// On GitHub's x86-64 Ubuntu runner, its own engine: Docker is counted at
/// the endpoint of the context in use only where that endpoint is of this
/// machine, whichever names it (`DOCKER_CONFIG`'s current context,
/// `DOCKER_CONTEXT`, `DOCKER_HOST`); never at one on another machine.
#[cfg(target_os = "linux")]
#[test]
fn docker_is_counted_at_an_endpoint_of_this_machine_only() {
    if !on_github_ubuntu_x64() {
        return;
    }
    let _alone = alone();
    let docker = ["/usr/bin/docker", "/usr/local/bin/docker"].into_iter().find(|p| Path::new(p).is_file()).expect("GitHub's Ubuntu runner holds Docker");
    let config = std::env::temp_dir().join(format!("aicc-tools-docker-{}", std::process::id()));
    std::fs::create_dir_all(&config).expect("a config folder");
    let dir = config.to_str().expect("a Unicode path").to_string();
    let cli = |args: &[&str]| {
        let out = Command::new(docker).arg("--config").arg(&dir).args(args).stdin(Stdio::null()).output().expect("docker runs");
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
    };
    let docker_reading = |env: &[(&str, &str)]| {
        let (out, _) = helper(&["tools"], env);
        let line = checked_line(&out);
        (reading_of(&line, "docker"), line)
    };
    cli(&["context", "create", "aicc-here", "--docker", "host=unix:///var/run/docker.sock"]);
    cli(&["context", "create", "aicc-elsewhere", "--docker", "host=tcp://docker.invalid:2375"]);

    cli(&["context", "use", "aicc-here"]);
    let (here, line) = docker_reading(&[("DOCKER_CONFIG", dir.as_str())]);
    assert_eq!(here, Some((true, true)), "a context of this machine's socket: {line}");
    let (named, line) = docker_reading(&[("DOCKER_CONFIG", dir.as_str()), ("DOCKER_CONTEXT", "aicc-elsewhere")]);
    assert_eq!(named, Some((false, false)), "DOCKER_CONTEXT names another machine's: {line}");

    cli(&["context", "use", "aicc-elsewhere"]);
    let (elsewhere, line) = docker_reading(&[("DOCKER_CONFIG", dir.as_str())]);
    assert_eq!(elsewhere, Some((false, false)), "the config's context is another machine's: {line}");
    let (named, line) = docker_reading(&[("DOCKER_CONFIG", dir.as_str()), ("DOCKER_CONTEXT", "aicc-here")]);
    assert_eq!(named, Some((true, true)), "DOCKER_CONTEXT names this machine's over the config's: {line}");
    let (host, line) = docker_reading(&[("DOCKER_CONFIG", dir.as_str()), ("DOCKER_HOST", "unix:///var/run/docker.sock")]);
    assert_eq!(host, Some((true, true)), "DOCKER_HOST, this machine's socket, over the config's: {line}");
    let (host, line) = docker_reading(&[("DOCKER_HOST", "tcp://docker.invalid:2375")]);
    assert_eq!(host, Some((false, false)), "DOCKER_HOST, another machine's: {line}");
    reading(&format!("F10 docker contexts on {} ({}): this machine's counted, another machine's not", std::env::consts::ARCH, runner()));

    let _ = std::fs::remove_dir_all(&config);
}

/// On GitHub's Linux runners that hold Podman, its tool takes `--remote=false`
/// and lists this machine's own containers: the list the mode runs
/// (`PODMAN_ARGS`) ends with 0 (a Podman that does not know the flag would
/// fail it), and the mode reads Podman as running. Only how it ended and how
/// many bytes it printed are kept, never a name.
#[cfg(target_os = "linux")]
#[test]
fn podman_takes_remote_off_and_lists_here_where_the_runner_holds_it() {
    if !on_github() {
        return;
    }
    let _alone = alone();
    let Some(podman) = ["/usr/bin/podman", "/usr/local/bin/podman"].into_iter().find(|p| Path::new(p).is_file()) else {
        reading(&format!("F10 podman --remote=false on {} ({}): none", std::env::consts::ARCH, runner()));
        return;
    };
    let started = Instant::now();
    let ran = run_bounded(Path::new(podman), &tools::PODMAN_ARGS, Duration::from_secs(30));
    let said = match &ran {
        Ran::Ended { code, out, .. } => format!("exit {code:?}, {} bytes", out.len()),
        other => format!("{other:?}"),
    };
    reading(&format!("F10 podman --remote=false on {} ({}): {said}, in {} ms", std::env::consts::ARCH, runner(), started.elapsed().as_millis()));
    assert!(matches!(ran, Ran::Ended { code: Some(0), .. }), "podman --remote=false ps: {said}");
    let (out, _) = helper(&["tools"], &[]);
    let line = checked_line(&out);
    assert_eq!(reading_of(&line, "podman").map(|(running, _)| running), Some(true), "Podman is read as running: {line}");
}

/// Podman's wrapper under Docker's name is told from a script of another kind,
/// from text that is no script and from a program, by the files themselves as
/// this machine reads them: the podman-docker package's text, a script that
/// hands `docker` to another program, a file that only names podman, the
/// helper's own program (far larger than the read's bound) and a file that is
/// not there.
#[cfg(target_os = "linux")]
#[test]
fn podmans_wrapper_is_told_from_another_script_text_and_a_program_on_this_machine() {
    let _alone = alone();
    let dir = std::env::temp_dir().join(format!("aicc-tools-wrapper-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("a folder");
    let file = |name: &str, text: &str| {
        let path = dir.join(name);
        std::fs::write(&path, text).expect("a file");
        path.to_str().expect("a Unicode path").to_string()
    };
    let wrapper = file("podman-docker", "#!/bin/sh\n[ -e /etc/containers/nodocker ] || \\\necho \"Emulate Docker CLI using podman. Create /etc/containers/nodocker to quiet msg.\" >&2\nexec /usr/bin/podman \"$@\"\n");
    let own = file("own-script", "#!/bin/sh\nexec /opt/docker/bin/docker \"$@\"\n");
    let plain = file("plain-text", "podman\n");
    let missing = dir.join("no-such-file").to_str().expect("a Unicode path").to_string();
    assert!(tools::podman_wrapper(&ThisMachine, &wrapper), "the package's script is Podman's wrapper");
    assert!(!tools::podman_wrapper(&ThisMachine, &own), "a script that hands docker to another program is not");
    assert!(!tools::podman_wrapper(&ThisMachine, &plain), "text that only names podman is not");
    assert!(!tools::podman_wrapper(&ThisMachine, HELPER), "a program of megabytes is never read as a wrapper");
    assert!(!tools::podman_wrapper(&ThisMachine, &missing), "a file that is not there is not");
    reading(&format!("F10 podman wrapper on {} ({}): the package's script, another script, text, a program and none read apart", std::env::consts::ARCH, runner()));
    let _ = std::fs::remove_dir_all(&dir);
}
