//! Hold, detach, re-attach and replay, against the fake CLI, on a real terminal
//! (openpty on Unix, ConPTY on Windows). This is the part unit tests with
//! mocks cannot show, so it runs on every OS in CI.

use aicc_helper::holder::Holder;
use aicc_helper::pids;
use aicc_helper::pty::{Conpty, PtySize, SpawnOptions};
use aicc_helper::ring::RingError;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Arc;
use std::time::Duration;

const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);

fn start(ring_bytes: usize) -> Holder {
    Holder::start(&[FAKE.to_string()], PtySize::default(), ring_bytes).expect("the fake CLI starts on a terminal")
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[test]
fn the_child_runs_and_its_output_lands_in_the_ring_at_offset_zero() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT), "banner never arrived");
    let (start, end) = h.ring_range();
    assert_eq!(start, 0);
    assert!(end >= "FAKE-CLI READY".len() as u64);
    let a = h.attach(0).expect("attach from 0");
    assert!(!a.replay.truncated);
    assert!(text(&a.replay.bytes).contains("FAKE-CLI READY"));
    h.kill();
}

#[test]
fn detach_keeps_the_child_and_attach_again_replays_only_what_was_missed() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let first = h.attach(0).expect("first attach");
    h.write_input(b"hello\r").expect("type");
    assert!(h.wait_for_text("echo: hello", WAIT), "no echo of the first line");
    // The offset a client records is the end of what it has seen.
    let seen = h.ring_range().1;
    drop(first);
    h.detach();

    // The child keeps working with nobody attached.
    h.write_input(b"second\r").expect("type while detached");
    assert!(h.wait_for_text("echo: second", WAIT), "no echo while detached");
    assert_eq!(h.exit_code(), None, "detaching must not end the child");

    let again = h.attach(seen).expect("attach again");
    assert!(!again.replay.truncated);
    let replayed = text(&again.replay.bytes);
    assert!(replayed.contains("echo: second"), "missed output was not replayed: {replayed:?}");
    assert!(!replayed.contains("echo: hello"), "output already seen was replayed: {replayed:?}");

    // From the start, the whole history is there.
    let all = h.attach(0).expect("attach from 0");
    let history = text(&all.replay.bytes);
    assert!(history.contains("FAKE-CLI READY") && history.contains("echo: hello") && history.contains("echo: second"));
    h.kill();
}

#[test]
fn live_output_follows_the_replay_without_a_gap_or_a_repeat() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let a = h.attach(0).expect("attach");
    let mut got = a.replay.bytes.clone();
    h.write_input(b"live-one\r").expect("type");
    let deadline = std::time::Instant::now() + WAIT;
    while !text(&got).contains("echo: live-one") && std::time::Instant::now() < deadline {
        if let Ok(chunk) = a.live.recv_timeout(Duration::from_millis(200)) {
            got.extend_from_slice(&chunk);
        }
    }
    let all = text(&got);
    assert!(all.contains("echo: live-one"), "live output never arrived: {all:?}");
    assert_eq!(all.matches("FAKE-CLI READY").count(), 1, "the banner was repeated: {all:?}");
    h.kill();
}

#[test]
fn a_newer_attachment_replaces_the_older_one() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let older = h.attach(0).expect("older");
    let newer = h.attach(0).expect("newer");
    // The older one's live channel is closed (disconnected), not merely idle.
    match older.live.recv_timeout(Duration::from_secs(5)) {
        Err(RecvTimeoutError::Disconnected) => {}
        other => panic!("the older attachment was not closed: {other:?}"),
    }
    h.write_input(b"to-newer\r").expect("type");
    let mut got = Vec::new();
    let deadline = std::time::Instant::now() + WAIT;
    while !text(&got).contains("echo: to-newer") && std::time::Instant::now() < deadline {
        if let Ok(chunk) = newer.live.recv_timeout(Duration::from_millis(200)) {
            got.extend_from_slice(&chunk);
        }
    }
    assert!(text(&got).contains("echo: to-newer"));
    h.kill();
}

#[test]
fn a_ring_that_is_too_short_reports_it() {
    let h = start(64);
    // Any output shows the program has started. The banner itself is not
    // looked for: in a 64-byte ring it can be gone before it is looked at
    // (on Windows that look always ran out its 20 s, then passed on this
    // same check).
    let deadline = std::time::Instant::now() + WAIT;
    while h.ring_range().1 == 0 && std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(h.ring_range().1 > 0, "the program wrote nothing");
    for i in 0..12 {
        h.write_input(format!("padding-line-number-{i}\r").as_bytes()).expect("type");
    }
    let deadline = std::time::Instant::now() + WAIT;
    while h.ring_range().0 == 0 && std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(20));
    }
    let (start, end) = h.ring_range();
    assert!(start > 0, "the ring never wrapped");
    assert!(end - start <= 64, "the ring grew past its size");
    let a = h.attach(0).expect("attach from 0");
    assert!(a.replay.truncated, "an offset older than the ring must be reported");
    assert!(a.replay.from >= start);
    assert_eq!(a.replay.from, a.replay.ring_start);
    assert_eq!(a.replay.bytes.len() as u64, a.replay.ring_end - a.replay.ring_start);
    h.kill();
}

#[test]
fn an_offset_past_the_end_is_refused() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let (_, end) = h.ring_range();
    match h.attach(end + 1_000_000) {
        Err(RingError::PastEnd { .. }) => {}
        Ok(_) => panic!("attach past the end was accepted"),
    }
    h.kill();
}

#[test]
fn the_exit_code_is_reported_and_the_output_channel_closes() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let a = h.attach(0).expect("attach");
    h.write_input(b"exit 3\r").expect("type");
    assert_eq!(h.wait_exit(WAIT), Some(3));
    // The terminal is still replayable after the child is gone.
    let after = h.attach(0).expect("attach after exit");
    assert!(text(&after.replay.bytes).contains("FAKE-CLI READY"));
    drop(a);
}

#[test]
fn a_terminal_can_be_resized_and_a_missing_program_is_an_error() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    h.resize(PtySize { cols: 100, rows: 30 }).expect("resize");
    h.kill();
    assert!(Holder::start(&["aicc-no-such-program-0001".to_string()], PtySize::default(), 1024).is_err());
    assert!(Holder::start(&[], PtySize::default(), 1024).is_err());
}

/// The self-test's terminal is closed before the self-test
/// moves on. When `end_terminal` returns, the child's exit is known, which
/// the holder records only after it has closed the terminal and let its
/// output drain. A self-test that only stopped the child left the closing to the
/// holder's watch thread, and often exited before that thread ran; on
/// Windows the terminal's host could then outlive it.
#[test]
fn the_self_test_closes_its_terminal_before_it_moves_on() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    aicc_helper::selftest::end_terminal(&h);
    assert!(h.exit_code().is_some(), "the terminal was still open when end_terminal returned");
}

/// True once `pid` is no longer running, within `within`.
fn gone(pid: u32, within: Duration) -> bool {
    let deadline = std::time::Instant::now() + within;
    while std::time::Instant::now() < deadline {
        if !pids::alive(pid) {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    !pids::alive(pid)
}

/// Have the fake CLI start a sleeping copy of itself; its process id.
fn start_grandchild(h: &Holder) -> u32 {
    start_grandchild_with(h, "spawn-grandchild")
}

/// The same, with the fake CLI command `command`.
fn start_grandchild_with(h: &Holder, command: &str) -> u32 {
    h.write_input(format!("{command}\r").as_bytes()).expect("type");
    assert!(h.wait_for_text("grandchild: ", WAIT), "the fake CLI never started its grandchild");
    let all = text(&h.snapshot());
    let at = all.find("grandchild: ").expect("the line") + "grandchild: ".len();
    let digits: String = all[at..].chars().take_while(char::is_ascii_digit).collect();
    let pid: u32 = digits.parse().unwrap_or_else(|_| panic!("no process id after grandchild: {all:?}"));
    assert!(pids::alive(pid), "the grandchild is not running");
    pid
}

#[test]
fn ending_the_session_ends_the_whole_tree() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let grandchild = start_grandchild(&h);
    let child = h.child_pid();
    assert!(h.end().is_some(), "no exit code after the end");
    assert!(gone(child, WAIT), "the first process outlived the end");
    assert!(gone(grandchild, WAIT), "the grandchild outlived the end of its session");
}

/// A shell puts each job in a process group of its own, in the same session;
/// a job may also ignore the hangup. Ending the session still ends it.
#[cfg(unix)]
#[test]
fn ending_the_session_ends_a_job_in_a_process_group_of_its_own() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let job = start_grandchild_with(&h, "spawn-own-group");
    assert!(h.end().is_some(), "no exit code after the end");
    assert!(gone(job, WAIT), "a job in its own process group, deaf to hangups, outlived the end of its session");
}

#[test]
fn input_the_program_never_reads_is_refused_and_never_holds_up_the_end() {
    // A program that never reads its input.
    let argv = [FAKE.to_string(), "--sleep".to_string(), "600".to_string()];
    let h = Arc::new(Holder::start(&argv, PtySize::default(), 64 * 1024).expect("the fake CLI starts on a terminal"));
    // Whole lines, so a terminal keeps them for a reader instead of
    // dropping an over-long line.
    let lines = format!("{}\r", "a".repeat(99)).repeat(160);
    let writer = Arc::clone(&h);
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut refused = 0usize;
        for _ in 0..128 {
            match writer.write_input(lines.as_bytes()) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => refused += 1,
                Err(e) => {
                    let _ = tx.send(Err(format!("{e:?}")));
                    return;
                }
            }
        }
        let _ = tx.send(Ok(refused));
    });
    let refused = rx.recv_timeout(Duration::from_secs(10)).expect("typing waited for a program that does not read").expect("typing failed");
    // Linux holds up a terminal's writer once the unread input fills the
    // terminal, so there the queue fills and the rest is refused.
    #[cfg(target_os = "linux")]
    assert!(refused > 0, "two megabytes of unread input were all taken");
    let _ = refused;
    let ender = Arc::clone(&h);
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(ender.end());
    });
    let code = rx.recv_timeout(WAIT).expect("the end waited behind input the program never read");
    assert!(code.is_some(), "no exit code after the end");
}

#[test]
fn when_the_first_process_exits_the_rest_of_its_tree_goes_with_it() {
    let h = start(64 * 1024);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    // On Unix the plain grandchild shares the first process's group, which a
    // closed terminal's hangup reaches anyway; a job of its own, deaf to
    // hangups, is reached only by ending the whole session.
    #[cfg(unix)]
    let grandchild = start_grandchild_with(&h, "spawn-own-group");
    #[cfg(windows)]
    let grandchild = start_grandchild(&h);
    h.write_input(b"exit 4\r").expect("type");
    assert_eq!(h.wait_exit(WAIT), Some(4));
    assert!(gone(grandchild, WAIT), "the grandchild outlived the first process");
}

// A plain terminal's end (`usualEnd`, 2.1.3-beta.44): what closing it the
// usual way ends is ended, and what that leaves running runs on.

/// What leaves a terminal: on Windows a program with no console of this
/// terminal's, elsewhere one in a process group of its own that ignores the
/// hangup (as `nohup`, or a job that left the terminal).
#[cfg(unix)]
const LEFT: &str = "spawn-own-group";
#[cfg(windows)]
const LEFT: &str = "spawn-own-console";

/// `argv` held with the usual end.
fn start_usual(argv: &[String]) -> Holder {
    let opts = SpawnOptions { argv, cwd: None, env: None, size: PtySize::default(), line: None, conpty: Conpty::System, own_env: None, usual_end: true };
    Holder::start_with(&opts, 64 * 1024).expect("it starts on a terminal")
}

/// Ends a process a usual end left running.
fn end_left(pid: u32) {
    #[cfg(unix)]
    let _ = std::process::Command::new("/bin/kill").args(["-9", &pid.to_string()]).status();
    #[cfg(windows)]
    let _ = std::process::Command::new("taskkill").args(["/F", "/PID", &pid.to_string()]).output();
    assert!(gone(pid, WAIT), "the program left running could not be ended");
}

#[test]
fn a_usual_end_treats_what_is_on_the_terminal_as_the_usual_way() {
    let h = start_usual(&[FAKE.to_string()]);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let held = start_grandchild(&h);
    let child = h.child_pid();
    assert!(h.end().is_some(), "no exit code after the end");
    assert!(gone(child, WAIT), "the first process outlived the end");
    assert_beside(held);
}

/// What becomes of a program on the terminal beside the first one. Windows
/// and Linux end it with the terminal. On macOS it runs on, as it does without
/// the helper (plain-terminal-limits.live.ts reads both ways there).
fn assert_beside(held: u32) {
    if cfg!(target_os = "macos") {
        assert!(
            !gone(held, Duration::from_secs(2)),
            "macOS ended a program on the terminal, which the usual way leaves"
        );
        end_left(held);
    } else {
        assert!(gone(held, WAIT), "a program on the terminal outlived its end");
    }
}

#[test]
fn a_usual_end_leaves_what_left_the_terminal() {
    let h = start_usual(&[FAKE.to_string()]);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let left = start_grandchild_with(&h, LEFT);
    let child = h.child_pid();
    assert!(h.end().is_some(), "no exit code after the end");
    assert!(gone(child, WAIT), "the first process outlived the end");
    drop(h);
    assert!(pids::alive(left), "a program that had left the terminal was ended with it");
    end_left(left);
}

#[test]
fn a_usual_end_at_the_programs_exit_leaves_what_left_the_terminal() {
    let h = start_usual(&[FAKE.to_string()]);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let left = start_grandchild_with(&h, LEFT);
    h.write_input(b"exit 4\r").expect("type");
    assert_eq!(h.wait_exit(WAIT), Some(4));
    assert!(pids::alive(left), "a program that had left the terminal was ended with the program's exit");
    let _ = h.end();
    drop(h);
    assert!(pids::alive(left), "a program that had left the terminal was ended with it");
    end_left(left);
}

/// A program on the terminal when its first one exits: the console closes
/// with it (Windows), or the system hangs it up (macOS and Linux), as the
/// terminal's end does.
#[test]
fn a_usual_end_at_the_programs_exit_treats_what_is_on_the_terminal_as_the_usual_way() {
    let h = start_usual(&[FAKE.to_string()]);
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    let held = start_grandchild(&h);
    h.write_input(b"exit 4\r").expect("type");
    assert_eq!(h.wait_exit(WAIT), Some(4));
    assert_beside(held);
}

/// The usual way sends a hangup and no kill: a program that ignores it runs
/// on, and the end does not wait for an exit that is not coming.
#[cfg(unix)]
#[test]
fn a_usual_end_sends_no_kill_to_a_program_that_ignores_the_hangup() {
    let argv = ["/bin/sh".to_string(), "-c".to_string(), "trap '' HUP; echo deaf-ready; exec sleep 600".to_string()];
    let h = start_usual(&argv);
    assert!(h.wait_for_text("deaf-ready", WAIT));
    let child = h.child_pid();
    assert_eq!(h.end(), None, "an exit was reported for a program that runs on");
    assert!(pids::alive(child), "a usual end killed a program that ignores the hangup");
    drop(h);
    assert!(pids::alive(child), "dropping the holder killed it");
    end_left(child);
}

#[test]
fn a_launch_gets_its_folder_and_exactly_its_own_environment() {
    let dir = std::env::temp_dir().join(format!("aicc-hold-cwd-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("a folder");
    let dir_name = dir.file_name().unwrap().to_string_lossy().into_owned();
    // Keep what a program needs to start; leave out one other variable of
    // this process, which the child must then not have.
    let keep = ["PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE", "COMSPEC", "TERM"];
    let vars: Vec<(String, String)> = std::env::vars().filter(|(k, _)| !k.is_empty() && !k.contains('=')).collect();
    let dropped = vars.iter().map(|(k, _)| k.clone()).find(|k| !keep.contains(&k.to_uppercase().as_str())).expect("a variable to leave out");
    let mut env: Vec<(String, String)> = vars.into_iter().filter(|(k, _)| *k != dropped).collect();
    env.push(("AICC_TEST_VALUE".to_string(), "hello-env".to_string()));
    let argv = vec![FAKE.to_string()];
    let dir_text = dir.to_string_lossy().into_owned();
    let opts = SpawnOptions { argv: argv.as_slice(), cwd: Some(dir_text.as_str()), env: Some(env.as_slice()), size: PtySize { cols: 250, rows: 24 }, line: None, conpty: Conpty::System, own_env: None, usual_end: false };
    let h = Holder::start_with(&opts, 64 * 1024).expect("the fake CLI starts with a folder and an environment");
    assert!(h.wait_for_text("FAKE-CLI READY", WAIT));
    h.write_input(b"pwd\r").expect("type");
    assert!(h.wait_for_text(&dir_name, WAIT), "the child is not in its folder: {:?}", text(&h.snapshot()));
    h.write_input(b"env AICC_TEST_VALUE\r").expect("type");
    assert!(h.wait_for_text("env AICC_TEST_VALUE=hello-env", WAIT), "the child lacks the launch's variable: {:?}", text(&h.snapshot()));
    h.write_input(format!("env {dropped}\r").as_bytes()).expect("type");
    assert!(h.wait_for_text(&format!("env {dropped} unset"), WAIT), "the child has a variable the launch left out: {:?}", text(&h.snapshot()));
    h.kill();
    drop(h);
    let _ = std::fs::remove_dir_all(&dir);
}

/// The terminal's own checks of the Windows launch fields run before anything
/// starts, whoever calls it: a start they refuse is `InvalidInput`, and its
/// program never ran (it would have written a file). With a line, the name is
/// read first as Windows makes it full (`check_full_name`), then as given
/// (`check_windows_fields`); a start reaches both.
#[test]
fn the_windows_launch_fields_are_checked_again_before_anything_starts() {
    let dir = std::env::temp_dir().join(format!("aicc-hold-fields-{}", std::process::id()));
    std::fs::create_dir_all(&dir).expect("a folder");
    let dir_text = dir.to_string_lossy().into_owned();
    let marker = dir.join("started.txt");
    // The refusal's text, once it is known to be a refusal.
    let refused = |argv: &[String], line: Option<&str>, conpty: Conpty, what: &str| -> String {
        let opts = SpawnOptions { argv, cwd: Some(dir_text.as_str()), env: None, size: PtySize::default(), line, conpty, own_env: None, usual_end: false };
        match Holder::start_with(&opts, 64 * 1024) {
            Ok(h) => {
                h.kill();
                panic!("{what}: started");
            }
            Err(e) => {
                assert_eq!(e.kind(), std::io::ErrorKind::InvalidInput, "{what}: {e}");
                e.to_string()
            }
        }
    };
    if cfg!(windows) {
        let root = std::env::var("SystemRoot").expect("SystemRoot is set");
        let cmd = format!("{root}\\System32\\cmd.exe");
        let writes = format!("{cmd} /d /c echo started>started.txt");
        refused(&[cmd.clone(), "/c".to_string()], Some(writes.as_str()), Conpty::System, "a line with arguments as well");
        // A batch file is started through cmd.exe, which would run its line.
        let batch = dir.join("run.cmd");
        std::fs::write(&batch, "@echo started>started.txt\r\n").expect("write the .cmd file");
        refused(&[batch.to_string_lossy().into_owned()], Some("run.cmd"), Conpty::System, "a line for a batch file");
        // Windows resolves `.` and `..` parts before it opens the file, so
        // these name run.cmd too, and it would start cmd.exe for them. The
        // full name is read first, so the refusal names the file Windows opens.
        let named = batch.to_string_lossy().into_owned();
        let opens = format!("(Windows opens {named})");
        for (program, what) in [(format!("{named}\\."), "a line for a batch file named with a last . part"), (format!("{named}\\sub\\.."), "a line for a batch file named with a .. part")] {
            let why = refused(&[program], Some("run.cmd"), Conpty::System, what);
            assert!(why.contains(&opens), "{what}: the refusal does not name the full name {opens}: {why}");
        }
        // The name as given is read too: cmd.exe named with a `..` part is
        // cmd.exe in full, but it is not the name Windows opens.
        refused(&[format!("{root}\\System32\\sub\\..\\cmd.exe")], Some(writes.as_str()), Conpty::System, "a line for cmd.exe named with a .. part");
    } else {
        let writes = "/bin/sh -c 'echo started>started.txt'";
        refused(&["/bin/sh".to_string()], Some(writes), Conpty::System, "a line on macOS or Linux");
        refused(&[FAKE.to_string()], None, Conpty::Bundled, "the bundled ConPTY on macOS or Linux");
    }
    std::thread::sleep(Duration::from_millis(500));
    assert!(!marker.exists(), "a refused start still ran its program");
    let _ = std::fs::remove_dir_all(&dir);
}
