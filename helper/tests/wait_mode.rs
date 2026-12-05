//! The wait mode (2.1.3-beta.30, plan step L4.9; protocol section 4):
//! `aicc-helper wait` reads its standard input to the end, keeps none of it,
//! prints nothing and exits 0. A script that must hold its exec open for a
//! tab's life and has no reader of its own runs it: the Windows anchor's
//! second start (`src/main/remote-helper/scripts-windows.ts`), which ran the
//! self-test's line echo, `__echo`, for that before. It takes no argument,
//! and it is the helper's own command with an askpass or sudo token set. On
//! every OS the Helper job runs.

use std::io::{Read, Write};
use std::process::{Child, Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
/// How long a mode that waits is watched before its input ends.
const HELD: Duration = Duration::from_millis(1500);
/// How long it may take to end once its input has.
const ENDS_WITHIN: Duration = Duration::from_secs(10);

/// The helper started with `args`, its three streams piped, neither token
/// from this process but the ones in `env`.
fn start(args: &[&str], env: &[(&str, &str)]) -> Child {
    let mut c = Command::new(HELPER);
    c.args(args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    c.env_remove("AICC_ASKPASS_TOKEN").env_remove("AICC_SUDO_TOKEN");
    for (k, v) in env {
        c.env(k, v);
    }
    c.spawn().expect("the helper starts")
}

/// Its exit status once it has ended, at most `wait` from now; None while it runs.
fn ended_within(child: &mut Child, wait: Duration) -> Option<ExitStatus> {
    let end = Instant::now() + wait;
    loop {
        if let Some(status) = child.try_wait().expect("the helper's status") {
            return Some(status);
        }
        if Instant::now() >= end {
            return None;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// What it printed on its standard output and its standard error, once it
/// has ended.
fn printed(child: &mut Child) -> (String, String) {
    let (mut out, mut err) = (String::new(), String::new());
    if let Some(mut o) = child.stdout.take() {
        let _ = o.read_to_string(&mut out);
    }
    if let Some(mut e) = child.stderr.take() {
        let _ = e.read_to_string(&mut err);
    }
    (out, err)
}

/// Started with `env`, sent a line, the mode still runs after `HELD`; its
/// input ended, it ends with 0 within `ENDS_WITHIN`, having printed nothing.
fn holds_until_its_input_ends(env: &[(&str, &str)]) {
    let mut child = start(&["wait"], env);
    // Bytes it is sent are read and dropped (the app sends the anchor none).
    if let Some(input) = child.stdin.as_mut() {
        let _ = input.write_all(b"anything at all\n");
        let _ = input.flush();
    }
    if let Some(status) = ended_within(&mut child, HELD) {
        let (out, err) = printed(&mut child);
        panic!("it ended before its input did, {status}: {out:?} {err:?}");
    }
    drop(child.stdin.take());
    let status = match ended_within(&mut child, ENDS_WITHIN) {
        Some(status) => status,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            panic!("it did not end within {ENDS_WITHIN:?} of the end of its input");
        }
    };
    let (out, err) = printed(&mut child);
    assert_eq!(status.code(), Some(0), "{out:?} {err:?}");
    assert_eq!((out.as_str(), err.as_str()), ("", ""));
}

#[test]
fn wait_holds_until_its_input_ends_then_exits_0_printing_nothing() {
    holds_until_its_input_ends(&[]);
}

#[test]
fn wait_is_the_helpers_own_command_with_an_askpass_or_sudo_token_set() {
    holds_until_its_input_ends(&[("AICC_ASKPASS_TOKEN", "a-token")]);
    holds_until_its_input_ends(&[("AICC_SUDO_TOKEN", "a-token")]);
}

#[test]
fn wait_on_an_input_already_at_its_end_exits_0_at_once() {
    let mut child = Command::new(HELPER)
        .arg("wait")
        .env_remove("AICC_ASKPASS_TOKEN")
        .env_remove("AICC_SUDO_TOKEN")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("the helper starts");
    let status = ended_within(&mut child, ENDS_WITHIN).expect("it ends at the end of its input");
    let (out, err) = printed(&mut child);
    assert_eq!(status.code(), Some(0), "{out:?} {err:?}");
    assert_eq!((out.as_str(), err.as_str()), ("", ""));
}

#[test]
fn wait_takes_no_argument() {
    for args in [&["wait", "--for", "60"][..], &["wait", "x"][..], &["wait", ""][..]] {
        let mut child = start(args, &[]);
        drop(child.stdin.take());
        let status = ended_within(&mut child, ENDS_WITHIN).expect("a usage error ends it");
        let (out, err) = printed(&mut child);
        assert_eq!(status.code(), Some(2), "{args:?}: {err:?}");
        assert_eq!(out, "", "{args:?}");
        assert!(err.starts_with("aicc-helper: wait takes no argument"), "{args:?}: {err:?}");
    }
}

/// An argument that is not Unicode is a usage error too, never a panic.
#[cfg(unix)]
#[test]
fn wait_with_an_argument_that_is_not_unicode_is_a_usage_error() {
    use std::ffi::OsStr;
    use std::os::unix::ffi::OsStrExt;
    let mut child = Command::new(HELPER)
        .arg("wait")
        .arg(OsStr::from_bytes(b"\xff"))
        .env_remove("AICC_ASKPASS_TOKEN")
        .env_remove("AICC_SUDO_TOKEN")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("the helper starts");
    let status = ended_within(&mut child, ENDS_WITHIN).expect("a usage error ends it");
    let (_, err) = printed(&mut child);
    assert_eq!(status.code(), Some(2), "{err:?}");
}

/// The same on Windows, where an argument is UTF-16 that may not be Unicode:
/// a high surrogate with no low one after it (as `tests/bridge.rs` makes one).
#[cfg(windows)]
#[test]
fn wait_with_an_argument_that_is_not_unicode_is_a_usage_error_on_windows() {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    let not_text = OsString::from_wide(&[0x78, 0xd800]);
    let mut child = Command::new(HELPER)
        .arg("wait")
        .arg(&not_text)
        .env_remove("AICC_ASKPASS_TOKEN")
        .env_remove("AICC_SUDO_TOKEN")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("the helper starts");
    let status = ended_within(&mut child, ENDS_WITHIN).expect("a usage error ends it");
    let (out, err) = printed(&mut child);
    assert_eq!(status.code(), Some(2), "{err:?}");
    assert_eq!(out, "");
    assert!(err.starts_with("aicc-helper: wait takes no argument"), "{err:?}");
}
