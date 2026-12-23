//! The Linux part of the one picture request (protocol section 15, capability
//! `picture`; lane MACP41, stages 5 and 6, issue 813; ADR-032): the holder makes
//! the session's stand-in scripts, `xclip` and `wl-paste`, in `bin` of the
//! session's own folder, from the launch's `pictures`, byte for byte what the
//! app's `files` script wrote until 2.1.3-beta.41 (helper/fixtures/standin.json),
//! and for a clipboard reader the session's data-control socket. A Linux holder
//! offers `picture` from stage 6: the app writes no script of its own, and a
//! picture put by `file.put` stays in the session's `paste/` for them to read.
//!
//! What is claimed:
//!
//! - the two scripts are the documented bytes, 0700, in a private `bin`, with
//!   the real tool's path when one is found on the holder's own search path
//!   and left out when there is none or its path cannot be quoted;
//! - a folder name the scripts cannot hold (a quote, a backslash, a colon, a
//!   control character) makes nothing and is said (`Why::Io`); a space, a
//!   leading dash, glob characters, `$` and a backtick make scripts that run
//!   the helper with the arguments they were given, exactly;
//! - a link in place of `bin` or a `bin` open to others is `not-private` and
//!   nothing is written through the link; a folder or a socket in a script's
//!   place is left as it is and said (`in-the-way`) with nothing else written
//!   or replaced; a plain file with other bytes, another mode or an earlier
//!   helper's path, or a link, is replaced by the staged rename, as the
//!   app's own script does, and nothing is written through a link;
//! - `programs-path` puts `bin` first on the launch's `PATH` whenever the
//!   scripts are there, made or found (as the app's own wrapper does), and
//!   not when they could not be made; `programs` never touches it;
//! - a script is never named as its own real tool, a relative entry of the
//!   search path is passed over, and a folder name the scripts cannot hold
//!   still lets a real holder start the program, with no scripts;
//! - an old app's launch (no `pictures`) makes nothing and touches nothing, a
//!   Linux holder offers `picture` and not `wayland`, and the scripts the
//!   holder made serve the picture `file.put` brought, through the real
//!   helper; the picture stays (a wrong type, or a `.jpg` for a session that
//!   reads the clipboard itself, is refused before it is kept).
//!
//! Every test starts processes or writes files that are then run, one at a
//! time.
#![cfg(target_os = "linux")]

use aicc_helper::client::Client;
use aicc_helper::frame::{Body, Frame};
use aicc_helper::hello;
use aicc_helper::json::Value;
use aicc_helper::paste::{self, Sha256};
use aicc_helper::picture::{self, Place, Reader, Why};
use aicc_helper::pids;
use aicc_helper::store::Record;
use aicc_helper::wayland;
use std::ffi::OsStr;
use std::fs;
use std::os::unix::fs::{symlink, FileTypeExt, MetadataExt, PermissionsExt};
use std::os::unix::net::UnixListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
const SID: &str = "standin-test-01";

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every test here writes files it then runs or starts processes, one at a
/// time: a file another thread's child still holds open for writing cannot be
/// run ("text file busy").
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A picture's bytes: PNG's signature, then `n` more bytes, not all alike.
fn png(n: usize) -> Vec<u8> {
    let mut b = b"\x89PNG\r\n\x1a\n".to_vec();
    b.extend((0..n).map(|i| (i.wrapping_mul(31) + 7) as u8));
    b
}

/// A JPEG picture's bytes: its signature, then `n` more bytes, not all alike.
fn jpeg(n: usize) -> Vec<u8> {
    let mut b = b"\xff\xd8\xff\xe0".to_vec();
    b.extend((0..n).map(|i| (i.wrapping_mul(17) + 3) as u8));
    b
}

/// The closed word of an error frame: its `code`.
fn code_of(v: &Value) -> &str {
    v.get("code").and_then(Value::as_str).unwrap_or("")
}

fn write_exe(path: &Path, text: &str) {
    fs::write(path, text).expect("a file");
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).expect("its mode");
}

/// A script the way the holder (and the app's `files` script) leaves one: 0700.
fn write_private_exe(path: &Path, text: &str) {
    fs::write(path, text).expect("a file");
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).expect("its mode");
}

fn private(path: &Path) {
    fs::set_permissions(path, fs::Permissions::from_mode(0o700)).expect("a private mode");
}

/// A new, empty folder of this test, 0700, removed when dropped, and in it
/// the device folder `leaf` (0700): the store is `<leaf>/store`, so a
/// session's own folder is `<leaf>/sessions/<sid>`, as on a machine the app
/// added.
struct Dev {
    root: PathBuf,
    device: PathBuf,
}

impl Dev {
    fn new(name: &str, leaf: &str) -> Dev {
        let root = std::env::temp_dir().join(format!("aicc-standin-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).expect("a folder");
        private(&root);
        let device = root.join(leaf);
        fs::create_dir(&device).expect("the device folder");
        private(&device);
        Dev { root, device }
    }

    fn store(&self) -> PathBuf {
        self.device.join("store")
    }

    fn store_text(&self) -> String {
        self.store().to_string_lossy().into_owned()
    }

    fn session(&self, sid: &str) -> PathBuf {
        self.device.join("sessions").join(sid)
    }

    fn bin(&self, sid: &str) -> PathBuf {
        self.session(sid).join("bin")
    }

    /// A folder with a real `xclip` and `wl-paste` in it (each prints `real`),
    /// as the holder's search path may hold.
    fn tools(&self, name: &str) -> PathBuf {
        let tools = self.root.join(name);
        fs::create_dir_all(&tools).expect("the tools folder");
        for tool in picture::STAND_IN_TOOLS {
            write_exe(&tools.join(tool), "#!/bin/sh\necho real\n");
        }
        tools
    }

    /// A stand-in for the helper's file, inside the device folder as the real
    /// one is: it prints each argument it was given as `arg[<it>]`.
    fn helper(&self) -> PathBuf {
        let folder = self.device.join("helper");
        fs::create_dir_all(&folder).expect("the helper folder");
        let file = folder.join("aicc-helper");
        write_exe(&file, "#!/bin/sh\nfor a in \"$@\"; do printf 'arg[%s]\\n' \"$a\"; done\n");
        file
    }
}

impl Drop for Dev {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

fn text(p: &Path) -> &str {
    p.to_str().expect("UTF-8")
}

/// The names in `dir`, sorted; none when it is not there.
fn names(dir: &Path) -> Vec<String> {
    let mut out: Vec<String> = fs::read_dir(dir).map(|r| r.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default();
    out.sort();
    out
}

fn mine(md: &fs::Metadata, dev: &Dev) -> bool {
    md.uid() == fs::metadata(&dev.root).expect("the folder").uid()
}

fn env_of(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
    pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
}

/// The script the holder should have written for `tool`.
fn expected(helper: &Path, store: &Path, tool: &str, real: Option<&Path>) -> String {
    picture::standin_script(text(helper), text(store), SID, tool, real.map(text))
}

// ── the scripts, in process ───────────────────────────────────────────────

#[test]
fn a_program_reader_gets_bin_and_both_scripts_the_documented_bytes_and_nothing_else() {
    let _serial = one_at_a_time();
    let dev = Dev::new("bytes", "device");
    let tools = dev.tools("tools");
    let helper = dev.helper();
    let store = dev.store();
    let search = text(&tools).to_string();
    let place = Place { store: &store, sid: SID, helper: &helper, search: Some(OsStr::new(&search)) };
    let mut env = env_of(&[("PATH", "/usr/bin:/bin")]);
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut env), None);
    assert_eq!(env, env_of(&[("PATH", "/usr/bin:/bin")]), "programs: the launch's PATH is its own, the shell text puts bin first");
    let bin = dev.bin(SID);
    let md = fs::symlink_metadata(&bin).expect("bin");
    assert!(md.is_dir() && md.mode() & 0o7777 == 0o700 && mine(&md, &dev), "bin is a private real folder of this user's: {:o}", md.mode());
    assert_eq!(names(&bin), vec!["wl-paste", "xclip"], "nothing but the two scripts, no staging file");
    for tool in picture::STAND_IN_TOOLS {
        let path = bin.join(tool);
        let md = fs::symlink_metadata(&path).expect(tool);
        assert!(md.file_type().is_file() && md.mode() & 0o7777 == 0o700 && mine(&md, &dev), "{tool}: {:o}", md.mode());
        let real = tools.join(tool);
        let got = fs::read_to_string(&path).expect(tool);
        assert_eq!(got, expected(&helper, &store, tool, Some(&real)), "{tool}");
        // The form itself, written out: two lines, the helper's own `clip` mode.
        let line = format!("#!/bin/sh\nexec '{}' clip --store '{}' --session '{SID}' --as {tool} --real '{}' -- \"$@\"\n", text(&helper), text(&store), text(&real));
        assert_eq!(got, line, "{tool}");
    }
}

#[test]
fn the_real_tool_is_the_first_executable_one_by_an_absolute_entry_and_one_that_cannot_be_quoted_is_left_out() {
    let _serial = one_at_a_time();
    let dev = Dev::new("real", "device");
    let helper = dev.helper();
    let store = dev.store();
    // A relative entry, an empty one and a folder whose xclip is no program
    // are passed over; the first absolute entry with a program in it wins.
    let skipped = dev.root.join("skipped");
    fs::create_dir_all(&skipped).expect("a folder");
    fs::write(skipped.join("xclip"), "#!/bin/sh\necho no\n").expect("a file that is not executable");
    fs::set_permissions(skipped.join("xclip"), fs::Permissions::from_mode(0o644)).expect("its mode");
    let found = dev.tools("found");
    let later = dev.tools("later");
    // The relative entry names a folder with real programs in it, reached from the working folder, and comes first: only
    // being relative passes it over (an empty entry beside it names no folder at all).
    let reached = dev.tools("reached");
    let up = std::env::current_dir().expect("the working folder").components().count();
    let relative = format!("{}{}", "../".repeat(up), text(&reached).trim_start_matches('/'));
    assert!(fs::metadata(Path::new(&relative).join("xclip")).is_ok_and(|md| md.is_file() && md.mode() & 0o111 != 0), "the relative entry reaches a program: {relative}");
    let search = format!("{relative}::{}:{}:{}", text(&skipped), text(&found), text(&later));
    let place = Place { store: &store, sid: SID, helper: &helper, search: Some(OsStr::new(&search)) };
    let mut env = Vec::new();
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut env), None);
    for tool in picture::STAND_IN_TOOLS {
        let got = fs::read_to_string(dev.bin(SID).join(tool)).expect(tool);
        assert_eq!(got, expected(&helper, &store, tool, Some(&found.join(tool))), "{tool}: the first absolute folder with a program in it");
    }
    // No search path at all, and one with nothing on it: no --real.
    for (what, search) in [("no search path", None), ("a folder with neither", Some(text(&dev.root.join("nothing")).to_string()))] {
        let dev = Dev::new("real-none", "device");
        let helper = dev.helper();
        let store = dev.store();
        let place = Place { store: &store, sid: SID, helper: &helper, search: search.as_deref().map(OsStr::new) };
        assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), None, "{what}");
        for tool in picture::STAND_IN_TOOLS {
            let got = fs::read_to_string(dev.bin(SID).join(tool)).expect(tool);
            assert_eq!(got, expected(&helper, &store, tool, None), "{what}: {tool}");
            assert!(!got.contains("--real"), "{what}: {tool}");
        }
    }
    // A real tool whose path holds a single quote cannot be quoted: left out,
    // and the scripts are still written. A space is no matter.
    for (what, leaf, with_real) in [("a single quote", "to'ols", false), ("a backslash", "to\\ols", false), ("a space", "to ols", true)] {
        let dev = Dev::new("real-odd", "device");
        let helper = dev.helper();
        let store = dev.store();
        let tools = dev.tools(leaf);
        let search = text(&tools).to_string();
        let place = Place { store: &store, sid: SID, helper: &helper, search: Some(OsStr::new(&search)) };
        assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), None, "{what}");
        for tool in picture::STAND_IN_TOOLS {
            let got = fs::read_to_string(dev.bin(SID).join(tool)).expect(tool);
            let real = tools.join(tool);
            assert_eq!(got, expected(&helper, &store, tool, if with_real { Some(real.as_path()) } else { None }), "{what}: {tool}");
        }
    }
}

#[test]
fn a_folder_name_the_scripts_cannot_hold_makes_nothing_and_is_said_for_each_reader() {
    let _serial = one_at_a_time();
    for (what, leaf) in [("a single quote", "o'brien"), ("a backslash", "a\\b"), ("a colon", "a:b"), ("a newline", "a\nb"), ("a tab", "a\tb"), ("a control character", "a\u{1}b"), ("DEL", "a\u{7f}b")] {
        for reader in [Reader::Programs, Reader::ProgramsPath] {
            let dev = Dev::new("refused", leaf);
            let helper = dev.root.join("aicc-helper");
            let store = dev.store();
            let place = Place { store: &store, sid: SID, helper: &helper, search: None };
            let mut env = env_of(&[("PATH", "/usr/bin:/bin")]);
            assert_eq!(picture::prepare_with(Some(reader), &place, &mut env), Some(Why::Io), "{what}, {}", reader.word());
            assert_eq!(env, env_of(&[("PATH", "/usr/bin:/bin")]), "{what}, {}: the PATH changed", reader.word());
            assert!(names(&dev.device).is_empty(), "{what}, {}: something was made: {:?}", reader.word(), names(&dev.device));
        }
    }
}

#[test]
fn a_folder_name_with_a_space_a_leading_dash_or_a_shell_character_makes_scripts_that_pass_their_arguments_exactly() {
    let _serial = one_at_a_time();
    for (what, leaf) in [
        ("a space", "my user"),
        ("a leading dash", "-rf"),
        ("a name that looks like an option", "--help"),
        ("a double quote", "a\"b"),
        ("a dollar sign", "a$HOME"),
        ("a backtick", "a`id`b"),
        ("glob characters", "a*b?[c]"),
        ("a semicolon and an ampersand", "a;b&c"),
        ("non-ASCII letters", "\u{fc}n\u{ef}"),
    ] {
        let dev = Dev::new("allowed", leaf);
        let helper = dev.helper();
        let store = dev.store();
        let place = Place { store: &store, sid: SID, helper: &helper, search: None };
        assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), None, "{what}");
        let odd = "a b'c\"d $HOME `x` *";
        for tool in picture::STAND_IN_TOOLS {
            let script = dev.bin(SID).join(tool);
            assert_eq!(fs::read_to_string(&script).expect(tool), expected(&helper, &store, tool, None), "{what}: {tool}");
            let ran = Command::new(&script).args(["-selection", "clipboard", "-o", "-t", "TARGETS", odd, ""]).env_clear().env("PATH", "/usr/bin:/bin").stdin(Stdio::null()).output().expect("run the script");
            assert!(ran.status.success(), "{what}: {tool} ended {:?}: {}", ran.status, String::from_utf8_lossy(&ran.stderr));
            let out = String::from_utf8_lossy(&ran.stdout).into_owned();
            let lines: Vec<&str> = out.lines().collect();
            let want = ["clip", "--store", text(&store), "--session", SID, "--as", tool, "--", "-selection", "clipboard", "-o", "-t", "TARGETS", odd, ""];
            let want: Vec<String> = want.iter().map(|a| format!("arg[{a}]")).collect();
            assert_eq!(lines, want, "{what}: {tool}: the helper was given other arguments");
        }
    }
}

#[test]
fn a_script_with_a_real_tool_passes_what_it_cannot_serve_to_that_tool() {
    let _serial = one_at_a_time();
    let dev = Dev::new("passthrough", "device");
    let tools = dev.tools("tools");
    let helper = dev.helper();
    let store = dev.store();
    let search = text(&tools).to_string();
    let place = Place { store: &store, sid: SID, helper: &helper, search: Some(OsStr::new(&search)) };
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), None);
    let script = fs::read_to_string(dev.bin(SID).join("xclip")).expect("xclip");
    assert!(script.contains(&format!(" --real '{}' -- ", text(&tools.join("xclip")))), "{script}");
}

#[test]
fn a_link_in_place_of_bin_is_never_followed_and_bin_open_to_others_is_not_private() {
    let _serial = one_at_a_time();
    let dev = Dev::new("bin-link", "device");
    let helper = dev.helper();
    let store = dev.store();
    let place = Place { store: &store, sid: SID, helper: &helper, search: None };
    let session = dev.session(SID);
    for dir in [dev.device.join("sessions"), session.clone()] {
        fs::create_dir(&dir).expect("a folder");
        private(&dir);
    }
    // A link to a private folder of this user's, which stays empty.
    let elsewhere = dev.root.join("elsewhere");
    fs::create_dir(&elsewhere).expect("a folder");
    private(&elsewhere);
    symlink(&elsewhere, session.join("bin")).expect("a link");
    let mut env = env_of(&[("PATH", "/usr/bin")]);
    assert_eq!(picture::prepare_with(Some(Reader::ProgramsPath), &place, &mut env), Some(Why::NotPrivate));
    assert_eq!(env, env_of(&[("PATH", "/usr/bin")]));
    assert!(names(&elsewhere).is_empty(), "something was written through the link");
    assert!(fs::symlink_metadata(session.join("bin")).expect("the link").file_type().is_symlink(), "the link was replaced");
    // A real folder open to others.
    fs::remove_file(session.join("bin")).expect("take the link away");
    fs::create_dir(session.join("bin")).expect("a folder");
    fs::set_permissions(session.join("bin"), fs::Permissions::from_mode(0o755)).expect("a mode");
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), Some(Why::NotPrivate));
    assert!(names(&session.join("bin")).is_empty(), "something was written into a folder open to others");
}

#[test]
fn a_session_folder_open_to_others_is_not_private_and_nothing_is_made_in_it() {
    let _serial = one_at_a_time();
    let dev = Dev::new("open-session", "device");
    let helper = dev.helper();
    let store = dev.store();
    let place = Place { store: &store, sid: SID, helper: &helper, search: None };
    let sessions = dev.device.join("sessions");
    fs::create_dir(&sessions).expect("a folder");
    fs::set_permissions(&sessions, fs::Permissions::from_mode(0o755)).expect("a mode");
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), Some(Why::NotPrivate));
    assert!(names(&sessions).is_empty(), "something was made in a sessions folder open to others");
}

#[test]
fn a_folder_or_a_socket_in_a_scripts_place_is_left_as_it_is_and_said_and_nothing_else_is_written() {
    let _serial = one_at_a_time();
    for what in ["a folder", "a socket"] {
        let dev = Dev::new("inway", "device");
        let helper = dev.helper();
        let store = dev.store();
        let place = Place { store: &store, sid: SID, helper: &helper, search: None };
        let bin = dev.bin(SID);
        fs::create_dir_all(&bin).expect("bin");
        for dir in [dev.device.join("sessions"), dev.session(SID), bin.clone()] {
            private(&dir);
        }
        let at = bin.join("xclip");
        let _socket = if what == "a socket" {
            Some(UnixListener::bind(&at).expect("a socket in the way"))
        } else {
            fs::create_dir(&at).expect("a folder in the way");
            None
        };
        let before = fs::symlink_metadata(&at).expect("it");
        let mut env = env_of(&[("PATH", "/usr/bin")]);
        assert_eq!(picture::prepare_with(Some(Reader::ProgramsPath), &place, &mut env), Some(Why::InTheWay), "{what}");
        assert_eq!(env, env_of(&[("PATH", "/usr/bin")]), "{what}: the PATH changed");
        let after = fs::symlink_metadata(&at).expect("it still");
        assert_eq!((after.ino(), after.file_type().is_dir(), after.file_type().is_socket()), (before.ino(), before.file_type().is_dir(), before.file_type().is_socket()), "{what}: it was changed");
        assert_eq!(names(&bin), vec!["xclip"], "{what}: the other script was written beside it");
        if what == "a folder" {
            assert!(names(&at).is_empty(), "{what}: something was written into it");
        }
    }
}

#[test]
fn a_file_or_a_link_in_a_scripts_place_is_replaced_by_the_script_as_the_apps_own_is_and_nothing_is_written_through_a_link() {
    let _serial = one_at_a_time();
    // The session's id is the tab's, so a folder an earlier holder left (or the app wrote) is met again after an update: a script
    // there may name an earlier release's helper, or be a file or a link a user put.
    for what in ["a link", "a link to nothing", "other bytes", "the right bytes, 0600", "an earlier helper's path", "a file much longer than a script", "an empty file"] {
        let dev = Dev::new("replace", "device");
        let helper = dev.helper();
        let store = dev.store();
        let place = Place { store: &store, sid: SID, helper: &helper, search: None };
        let bin = dev.bin(SID);
        fs::create_dir_all(&bin).expect("bin");
        for dir in [dev.device.join("sessions"), dev.session(SID), bin.clone()] {
            private(&dir);
        }
        let target = dev.root.join("target");
        fs::write(&target, "kept\n").expect("a file");
        let wanted = expected(&helper, &store, "xclip", None);
        let at = bin.join("xclip");
        match what {
            "a link" => symlink(&target, &at).expect("a link in the way"),
            "a link to nothing" => symlink(dev.root.join("nowhere"), &at).expect("a link to nothing"),
            "other bytes" => write_exe(&at, "#!/bin/sh\necho mine\n"),
            "the right bytes, 0600" => {
                fs::write(&at, &wanted).expect("a file");
                fs::set_permissions(&at, fs::Permissions::from_mode(0o600)).expect("a mode");
            }
            "an earlier helper's path" => write_private_exe(&at, &picture::standin_script("/earlier/release/aicc-helper", text(&store), SID, "xclip", None)),
            "a file much longer than a script" => write_private_exe(&at, &"x".repeat(1 << 20)),
            _ => write_private_exe(&at, ""),
        }
        let mut env = env_of(&[("PATH", "/usr/bin")]);
        assert_eq!(picture::prepare_with(Some(Reader::ProgramsPath), &place, &mut env), None, "{what}");
        let first = format!("{}:/usr/bin", text(&bin));
        assert_eq!(env, env_of(&[("PATH", first.as_str())]), "{what}: bin first");
        let md = fs::symlink_metadata(&at).expect("it");
        assert!(md.file_type().is_file() && md.mode() & 0o7777 == 0o700 && mine(&md, &dev), "{what}: a plain private file of this user's: {:o}", md.mode());
        assert_eq!(fs::read_to_string(&at).expect("it"), wanted, "{what}");
        assert_eq!(fs::read_to_string(&target).expect("the target"), "kept\n", "{what}: written through");
        assert_eq!(fs::read_to_string(bin.join("wl-paste")).expect("wl-paste"), expected(&helper, &store, "wl-paste", None), "{what}");
        assert_eq!(names(&bin), vec!["wl-paste", "xclip"], "{what}: nothing else in bin, no staging file");
    }
}

#[test]
fn a_script_in_the_way_of_the_second_is_said_and_nothing_is_written_or_replaced_and_the_path_is_not_changed() {
    let _serial = one_at_a_time();
    for (what, first) in [("the first missing", None), ("the first with other bytes", Some("#!/bin/sh\necho mine\n"))] {
        let dev = Dev::new("inway-second", "device");
        let helper = dev.helper();
        let store = dev.store();
        let place = Place { store: &store, sid: SID, helper: &helper, search: None };
        let bin = dev.bin(SID);
        fs::create_dir_all(bin.join("wl-paste")).expect("a folder in the second's place");
        for dir in [dev.device.join("sessions"), dev.session(SID), bin.clone()] {
            private(&dir);
        }
        if let Some(body) = first {
            write_private_exe(&bin.join("xclip"), body);
        }
        let mut env = env_of(&[("PATH", "/usr/bin")]);
        assert_eq!(picture::prepare_with(Some(Reader::ProgramsPath), &place, &mut env), Some(Why::InTheWay), "{what}");
        assert_eq!(env, env_of(&[("PATH", "/usr/bin")]), "{what}: bin first on a PATH for a stand-in that is not whole");
        assert!(bin.join("wl-paste").is_dir(), "{what}");
        match first {
            None => assert_eq!(names(&bin), vec!["wl-paste"], "{what}: the first script was written before the second place was looked at"),
            Some(kept) => assert_eq!(fs::read_to_string(bin.join("xclip")).expect("xclip"), kept, "{what}: the first script was replaced before the second place was looked at"),
        }
    }
}

#[test]
fn scripts_there_with_the_same_bytes_are_found_and_left_untouched_and_a_missing_one_is_filled_in() {
    let _serial = one_at_a_time();
    let dev = Dev::new("found", "device");
    let helper = dev.helper();
    let store = dev.store();
    let place = Place { store: &store, sid: SID, helper: &helper, search: None };
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), None, "made");
    let bin = dev.bin(SID);
    let seen = |tool: &str| {
        let md = fs::symlink_metadata(bin.join(tool)).expect(tool);
        (md.ino(), md.mtime(), md.mtime_nsec(), md.mode())
    };
    let before = [seen("xclip"), seen("wl-paste")];
    let mut env = env_of(&[("PATH", "/usr/bin")]);
    assert_eq!(picture::prepare_with(Some(Reader::ProgramsPath), &place, &mut env), None, "found");
    let first = format!("{}:/usr/bin", text(&bin));
    assert_eq!(env, env_of(&[("PATH", first.as_str())]), "found, not made: bin is first on the PATH all the same, as the app's own text puts it");
    assert_eq!([seen("xclip"), seen("wl-paste")], before, "a script that was right was written again");
    // One missing: the other stays as it is and the missing one is made, and bin is first on the PATH.
    fs::remove_file(bin.join("wl-paste")).expect("take one away");
    let kept = seen("xclip");
    let mut env = env_of(&[("PATH", "/usr/bin")]);
    assert_eq!(picture::prepare_with(Some(Reader::ProgramsPath), &place, &mut env), None, "filled in");
    assert_eq!(env, env_of(&[("PATH", first.as_str())]), "filled in: bin first");
    assert_eq!(seen("xclip"), kept);
    assert_eq!(fs::read_to_string(bin.join("wl-paste")).expect("wl-paste"), expected(&helper, &store, "wl-paste", None));
    assert_eq!(names(&bin), vec!["wl-paste", "xclip"]);
}

#[test]
fn programs_path_puts_bin_first_on_the_launchs_path_and_programs_never_does() {
    let _serial = one_at_a_time();
    for (what, given, as_text) in [("a PATH", Some("/usr/bin:/bin"), "{bin}:/usr/bin:/bin"), ("an empty PATH", Some(""), "{bin}"), ("no PATH", None, "{bin}")] {
        let dev = Dev::new("pathfirst", "device");
        let helper = dev.helper();
        let store = dev.store();
        let place = Place { store: &store, sid: SID, helper: &helper, search: None };
        let bin_text = text(&dev.bin(SID)).to_string();
        let mut env = env_of(&[("HOME", "/home/x")]);
        if let Some(path) = given {
            env.push(("PATH".to_string(), path.to_string()));
        }
        assert_eq!(picture::prepare_with(Some(Reader::ProgramsPath), &place, &mut env), None, "{what}");
        let want = as_text.replace("{bin}", &bin_text);
        assert_eq!(env.iter().filter(|(k, _)| k == "PATH").count(), 1, "{what}: one PATH");
        assert_eq!(env.iter().find(|(k, _)| k == "PATH").map(|(_, v)| v.as_str()), Some(want.as_str()), "{what}");
        assert_eq!(env.iter().find(|(k, _)| k == "HOME").map(|(_, v)| v.as_str()), Some("/home/x"), "{what}: another variable was changed");
        assert!(!env.iter().any(|(_, v)| v.ends_with(':')), "{what}: a trailing colon puts the working folder on the PATH");
    }
    // `programs`: made, and the PATH is the launch's own (the shell text puts bin first).
    let dev = Dev::new("pathfirst-programs", "device");
    let helper = dev.helper();
    let store = dev.store();
    let place = Place { store: &store, sid: SID, helper: &helper, search: None };
    let mut env = env_of(&[("PATH", "/usr/bin:/bin")]);
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut env), None);
    assert_eq!(env, env_of(&[("PATH", "/usr/bin:/bin")]));
    assert!(dev.bin(SID).is_dir(), "programs made nothing");
}

#[test]
fn a_script_is_never_named_as_its_own_real_tool_whatever_the_search_path_holds() {
    let _serial = one_at_a_time();
    let dev = Dev::new("self-real", "device");
    let helper = dev.helper();
    let store = dev.store();
    let tools = dev.tools("tools");
    // The first call has no search path, so it makes the scripts with no real tool.
    let place = Place { store: &store, sid: SID, helper: &helper, search: None };
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), None);
    let bin = dev.bin(SID);
    // The second call's search path names `bin` first, with the two scripts in it, and a folder with real tools after it.
    let search = format!("{}:{}", text(&bin), text(&tools));
    let place = Place { store: &store, sid: SID, helper: &helper, search: Some(OsStr::new(&search)) };
    assert_eq!(picture::prepare_with(Some(Reader::Programs), &place, &mut Vec::new()), None);
    for tool in picture::STAND_IN_TOOLS {
        let got = fs::read_to_string(bin.join(tool)).expect(tool);
        assert!(!got.contains("--real"), "{tool}: a script that names a real tool when the first program on the path is itself: {got}");
        assert_eq!(got, expected(&helper, &store, tool, None), "{tool}");
    }
}

#[test]
fn a_reader_that_runs_no_programs_and_a_launch_with_no_reader_make_nothing() {
    let _serial = one_at_a_time();
    for (what, reader) in [("a clipboard reader", Some(Reader::Clipboard)), ("no reader", None)] {
        let dev = Dev::new("no-scripts", "device");
        let helper = dev.helper();
        let store = dev.store();
        let place = Place { store: &store, sid: SID, helper: &helper, search: None };
        let mut env = env_of(&[("PATH", "/usr/bin")]);
        assert_eq!(picture::prepare_with(reader, &place, &mut env), None, "{what}");
        assert_eq!(env, env_of(&[("PATH", "/usr/bin")]), "{what}");
        assert!(!dev.session(SID).exists(), "{what}: a session folder was made");
    }
}

#[test]
fn the_helper_is_named_as_its_folder_spells_it_only_when_that_is_the_same_file() {
    let _serial = one_at_a_time();
    let dev = Dev::new("spelling", "real-home");
    // The app's launcher spells the helper from `$HOME`, here a link to the real home.
    let home_link = dev.root.join("home");
    symlink(dev.root.join("real-home"), &home_link).expect("a link");
    let real_device = dev.root.join("real-home").join("dev");
    fs::create_dir_all(real_device.join("helper").join("0.5.0-test")).expect("the helper's folder");
    let exe = real_device.join("helper").join("0.5.0-test").join("aicc-helper");
    fs::write(&exe, "the helper").expect("a file");
    let store = home_link.join("dev").join("store");
    let spelled = home_link.join("dev").join("helper").join("0.5.0-test").join("aicc-helper");
    assert_eq!(picture::helper_spelling(&store, &exe), Ok(spelled), "the app's spelling, when it is the same file");
    // A helper that runs from somewhere else: its own real path.
    let elsewhere = dev.root.join("elsewhere");
    fs::create_dir_all(&elsewhere).expect("a folder");
    let other = elsewhere.join("aicc-helper");
    fs::write(&other, "another file").expect("a file");
    assert_eq!(picture::helper_spelling(&store, &other), Ok(fs::canonicalize(&other).expect("its real path")), "run from elsewhere");
    // A file of the folder's name that is not this one is never named.
    let same_name = dev.root.join("g").join("0.5.0-test");
    fs::create_dir_all(&same_name).expect("a folder");
    let third = same_name.join("aicc-helper");
    fs::write(&third, "a third").expect("a file");
    assert_eq!(picture::helper_spelling(&store, &third), Ok(fs::canonicalize(&third).expect("its real path")), "a file that is not the one the folder names");
    // A helper that is gone has no scripts to name it.
    fs::remove_file(&other).expect("take it away");
    assert_eq!(picture::helper_spelling(&store, &other), Err(Why::Io));
}

// ── behind a holder ───────────────────────────────────────────────────────

fn hold(dev: &Dev, sid: &str, path: &str) -> Record {
    let out_path = dev.root.join(format!("detach-{sid}.out"));
    let err_path = dev.root.join(format!("detach-{sid}.err"));
    let store = dev.store_text();
    let status = Command::new(HELPER)
        .args(["hold", "--detach", "--store", &store, "--session", sid, "--away", "60"])
        .env("PATH", path)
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

/// A holder this test started, ended when dropped.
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

fn msg(t: &str, id: u64, more: Vec<(&str, Value)>) -> Value {
    let mut members = vec![("t", Value::str(t)), ("id", Value::uint(id))];
    members.extend(more);
    Value::obj(members)
}

fn t_of(v: &Value) -> &str {
    v.get("t").and_then(Value::as_str).unwrap_or("")
}

/// A connection standing in for the app.
struct App {
    client: Client,
    got: Vec<Value>,
    out: Vec<u8>,
    next_id: u64,
}

impl App {
    fn connect(rec: &Record) -> App {
        let mut client = Client::to_record(rec, WAIT).expect("connect to the holder and read its hello");
        client.send(hello::ack_message(1, &["core", "local", "paste"])).expect("ack the hello");
        App { client, got: Vec::new(), out: Vec::new(), next_id: 2 }
    }

    fn id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 2;
        id
    }

    fn call(&mut self, v: Value) -> Value {
        let id = v.get("id").and_then(Value::as_u64).expect("a request id");
        self.client.send(v).expect("send a request");
        if let Some(at) = self.got.iter().position(|m| m.get("re").and_then(Value::as_u64) == Some(id)) {
            return self.got.remove(at);
        }
        let until = Instant::now() + WAIT;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(m) })) if m.get("re").and_then(Value::as_u64) == Some(id) => return m,
                Ok(Some(Frame { channel: 0, body: Body::Json(m) })) => self.got.push(m),
                Ok(Some(Frame { channel: 1, body: Body::Raw(b) })) => self.out.extend_from_slice(&b),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => panic!("no answer to request {id}"),
            }
        }
    }

    /// The terminal's output holds `text`, within `wait`.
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

    /// The fake CLI's answer to `env NAME`: its value, or None when unset.
    /// Only a whole line counts, so a value is never read cut short.
    fn env(&mut self, name: &str) -> Option<String> {
        self.out.clear();
        self.client.send_raw(1, format!("env {name}\r").as_bytes()).expect("type");
        let set = format!("env {name}=");
        let unset = format!("env {name} unset");
        let answer = |out: &[u8]| -> Option<Option<String>> {
            let text = String::from_utf8_lossy(out).into_owned();
            let whole = &text[..text.rfind('\n')?];
            for line in whole.lines().map(|l| l.trim_end_matches('\r')) {
                if let Some(v) = line.strip_prefix(&set) {
                    return Some(Some(v.to_string()));
                }
                if line.starts_with(&unset) {
                    return Some(None);
                }
            }
            None
        };
        let until = Instant::now() + WAIT;
        loop {
            if let Some(found) = answer(&self.out) {
                return found;
            }
            let left = until.saturating_duration_since(Instant::now());
            assert!(!left.is_zero(), "no answer to env {name}: {:?}", String::from_utf8_lossy(&self.out));
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(v) })) => self.got.push(v),
                Ok(Some(Frame { channel: 1, body: Body::Raw(b) })) => self.out.extend_from_slice(&b),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => {}
            }
        }
    }

    /// A `file.put` and nothing after it: the holder's answer to the request
    /// itself (an error where it refuses before a byte; a holder that takes it
    /// waits for the bytes, so this never returns for a request it accepts).
    fn put_request(&mut self, name: &str, bytes: &[u8]) -> Value {
        let mut sha = Sha256::new();
        sha.update(bytes);
        let id = self.id();
        self.call(msg("file.put", id, vec![("name", Value::str(name)), ("size", Value::uint(bytes.len() as u64)), ("sha256", Value::str(&paste::hex(&sha.finish())))]))
    }

    /// A picture by `file.put` and its bytes: the holder's answer, whatever it is.
    fn put_answer(&mut self, name: &str, bytes: &[u8]) -> Value {
        let mut sha = Sha256::new();
        sha.update(bytes);
        let id = self.id();
        self.client.send(msg("file.put", id, vec![("name", Value::str(name)), ("size", Value::uint(bytes.len() as u64)), ("sha256", Value::str(&paste::hex(&sha.finish())))])).expect("file.put");
        for c in bytes.chunks(65536) {
            self.client.send_raw(paste::CHANNEL, c).expect("a chunk");
        }
        let until = Instant::now() + WAIT;
        loop {
            if let Some(at) = self.got.iter().position(|m| m.get("re").and_then(Value::as_u64) == Some(id)) {
                return self.got.remove(at);
            }
            let left = until.saturating_duration_since(Instant::now());
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(m) })) => self.got.push(m),
                Ok(Some(Frame { channel: 1, body: Body::Raw(b) })) => self.out.extend_from_slice(&b),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => panic!("no answer to file.put"),
            }
        }
    }

    /// A picture by `file.put` and its bytes, answered `file.stored`.
    fn put(&mut self, name: &str, bytes: &[u8]) {
        let mut sha = Sha256::new();
        sha.update(bytes);
        let id = self.id();
        self.client.send(msg("file.put", id, vec![("name", Value::str(name)), ("size", Value::uint(bytes.len() as u64)), ("sha256", Value::str(&paste::hex(&sha.finish())))])).expect("file.put");
        for c in bytes.chunks(65536) {
            self.client.send_raw(paste::CHANNEL, c).expect("a chunk");
        }
        let until = Instant::now() + WAIT;
        loop {
            if let Some(at) = self.got.iter().position(|m| m.get("re").and_then(Value::as_u64) == Some(id)) {
                let m = self.got.remove(at);
                assert_eq!(t_of(&m), "file.stored", "{}", m.to_json());
                return;
            }
            let left = until.saturating_duration_since(Instant::now());
            match self.client.recv(left) {
                Ok(Some(Frame { channel: 0, body: Body::Json(m) })) => self.got.push(m),
                Ok(Some(Frame { channel: 1, body: Body::Raw(b) })) => self.out.extend_from_slice(&b),
                Ok(Some(_)) => {}
                Ok(None) | Err(_) => panic!("no answer to file.put"),
            }
        }
    }
}

/// Launch the fake CLI with `env` as its whole environment and `more` beside
/// the usual members, attach, and wait for its banner: the `term.launched`
/// reply.
fn launch(app: &mut App, cwd: &Path, env: &[(&str, &str)], more: Vec<(&str, Value)>) -> Value {
    let id = app.id();
    let env_value = Value::Obj(env.iter().map(|(k, v)| (k.to_string(), Value::Str(v.to_string()))).collect());
    let mut fields = vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.to_string_lossy().into_owned())), ("env", env_value), ("cols", Value::uint(120)), ("rows", Value::uint(30))];
    fields.extend(more);
    let launched = app.call(msg("term.launch", id, fields));
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    assert!(app.shows("FAKE-CLI READY", WAIT), "the fake CLI's banner never came");
    launched
}

fn end(app: &mut App, held: &Held) {
    let id = app.id();
    let ended = app.call(msg("term.end", id, vec![]));
    assert_eq!(t_of(&ended), "term.ended", "{}", ended.to_json());
    assert!(until(WAIT, || !pids::alive(held.0.pid)), "the holder did not end");
}

#[test]
fn a_linux_holder_offers_picture_and_not_wayland_and_a_launch_that_names_programs_makes_the_scripts_that_serve_the_sessions_picture() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder", "device");
    let tools = dev.tools("tools");
    let path = format!("{}:/usr/bin:/bin", text(&tools));
    let held = Held(hold(&dev, SID, &path));
    let mut app = App::connect(&held.0);
    let caps = app.client.hello.caps.clone();
    assert!(caps.iter().any(|c| c == "picture"), "a Linux holder offers picture: {caps:?}");
    assert_eq!(caps[10], "picture", "the system's own place of the one list: {caps:?}");
    assert!(!caps.iter().any(|c| c == "wayland" || c == "clipboard"), "a Linux holder offers neither wayland nor clipboard any more: {caps:?}");
    let launched = launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str("programs"))]);
    assert!(launched.get("wayland").is_none() && launched.get("pictures").is_none(), "the reply to the launch carries nothing new: {}", launched.to_json());
    // The same helper file the holder runs, as its path is spelled here, and the search path it was started with.
    let helper = fs::canonicalize(HELPER).expect("the helper's real path");
    let store = dev.store();
    let bin = dev.bin(SID);
    assert_eq!(names(&bin), vec!["wl-paste", "xclip"]);
    for tool in picture::STAND_IN_TOOLS {
        let got = fs::read_to_string(bin.join(tool)).expect(tool);
        assert_eq!(got, expected(&helper, &store, tool, Some(&tools.join(tool))), "{tool}");
        let md = fs::symlink_metadata(bin.join(tool)).expect(tool);
        assert_eq!(md.mode() & 0o7777, 0o700, "{tool}");
    }
    // The picture `file.put` brought, through the holder's scripts and the real helper.
    let picture = png(5000);
    app.put("paste-1.png", &picture);
    let run = |script: &str, args: &[&str]| Command::new(bin.join(script)).args(args).env_clear().env("PATH", "/usr/bin:/bin").stdin(Stdio::null()).output().expect("run the script");
    let types = run("xclip", &["-selection", "clipboard", "-o", "-t", "TARGETS"]);
    assert!(types.status.success(), "{}", String::from_utf8_lossy(&types.stderr));
    assert_eq!(String::from_utf8_lossy(&types.stdout), "image/png\n");
    let read = run("xclip", &["-selection", "clipboard", "-o", "-t", "image/png"]);
    assert!(read.status.success() && read.stdout == picture, "xclip did not serve the picture");
    let listed = run("wl-paste", &["--list-types"]);
    assert_eq!(String::from_utf8_lossy(&listed.stdout), "image/png\n");
    let got = run("wl-paste", &["--type", "image/png", "--no-newline"]);
    assert!(got.status.success() && got.stdout == picture, "wl-paste did not serve the picture");
    // Anything else goes to the real tool the scripts name.
    let other = run("xclip", &["-version"]);
    assert_eq!(String::from_utf8_lossy(&other.stdout), "real\n");
    end(&mut app, &held);
    assert!(!dev.session(SID).exists() || !dev.session(SID).join("paste").exists(), "the pictures outlived their session");
}

#[test]
fn programs_path_puts_bin_first_on_the_programs_path_in_a_launch_and_programs_does_not() {
    let _serial = one_at_a_time();
    for (reader, first) in [("programs-path", true), ("programs", false)] {
        let dev = Dev::new("holder-path", "device");
        let sid = if first { "standin-path-01" } else { "standin-path-02" };
        let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
        let mut app = App::connect(&held.0);
        launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str(reader))]);
        let bin = dev.bin(sid);
        assert!(bin.is_dir(), "{reader}: no bin");
        let want = if first { format!("{}:/usr/bin:/bin", text(&bin)) } else { "/usr/bin:/bin".to_string() };
        assert_eq!(app.env("PATH").as_deref(), Some(want.as_str()), "{reader}");
        end(&mut app, &held);
    }
}

#[test]
fn programs_path_over_a_folder_that_was_there_puts_bin_first_and_leaves_scripts_that_were_right_untouched() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder-there", "device");
    let tools = dev.tools("tools");
    let path = format!("{}:/usr/bin:/bin", text(&tools));
    let sid = "standin-there-01";
    // The app's own `files` script has written the scripts already, as it still does.
    let helper = fs::canonicalize(HELPER).expect("the helper's real path");
    let store = dev.store();
    let bin = dev.bin(sid);
    fs::create_dir_all(&bin).expect("bin");
    for dir in [dev.device.join("sessions"), dev.session(sid), bin.clone()] {
        private(&dir);
    }
    for tool in picture::STAND_IN_TOOLS {
        let script = picture::standin_script(text(&helper), text(&store), sid, tool, Some(text(&tools.join(tool))));
        write_private_exe(&bin.join(tool), &script);
    }
    let seen = |tool: &str| {
        let md = fs::symlink_metadata(bin.join(tool)).expect(tool);
        (md.ino(), md.mtime(), md.mtime_nsec())
    };
    let before = [seen("xclip"), seen("wl-paste")];
    let held = Held(hold(&dev, sid, &path));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str("programs-path"))]);
    let first = format!("{}:/usr/bin:/bin", text(&bin));
    assert_eq!(app.env("PATH").as_deref(), Some(first.as_str()), "bin was not put first though its scripts are there");
    assert_eq!([seen("xclip"), seen("wl-paste")], before, "scripts that were right were written again");
    end(&mut app, &held);
}

#[test]
fn a_launch_over_the_folder_an_earlier_holder_of_the_same_session_left_replaces_its_scripts_and_puts_bin_first() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder-earlier", "device");
    let tools = dev.tools("tools");
    let path = format!("{}:/usr/bin:/bin", text(&tools));
    let sid = "standin-earlier-01";
    // The session's id is the tab's, so after an update the same folder holds scripts that name an earlier release's helper.
    let helper = fs::canonicalize(HELPER).expect("the helper's real path");
    let store = dev.store();
    let bin = dev.bin(sid);
    fs::create_dir_all(&bin).expect("bin");
    for dir in [dev.device.join("sessions"), dev.session(sid), bin.clone()] {
        private(&dir);
    }
    for tool in picture::STAND_IN_TOOLS {
        write_private_exe(&bin.join(tool), &picture::standin_script("/earlier/release/aicc-helper", text(&store), sid, tool, None));
    }
    let held = Held(hold(&dev, sid, &path));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str("programs-path"))]);
    for tool in picture::STAND_IN_TOOLS {
        let want = picture::standin_script(text(&helper), text(&store), sid, tool, Some(text(&tools.join(tool))));
        assert_eq!(fs::read_to_string(bin.join(tool)).expect(tool), want, "{tool}: the earlier release's script was left");
    }
    assert_eq!(names(&bin), vec!["wl-paste", "xclip"]);
    let first = format!("{}:/usr/bin:/bin", text(&bin));
    assert_eq!(app.env("PATH").as_deref(), Some(first.as_str()), "bin first");
    // And the picture put in the session is read through them, by the real helper.
    let picture = png(3000);
    app.put("paste-1.png", &picture);
    let read = Command::new(bin.join("xclip")).args(["-selection", "clipboard", "-o", "-t", "image/png"]).env_clear().env("PATH", "/usr/bin:/bin").stdin(Stdio::null()).output().expect("run the script");
    assert!(read.status.success() && read.stdout == picture, "the replaced script did not serve the picture");
    end(&mut app, &held);
}

#[test]
fn a_folder_the_scripts_cannot_hold_still_starts_the_program_with_no_scripts_and_the_path_as_given() {
    let _serial = one_at_a_time();
    for (reader, sid) in [("programs", "standin-colon-01"), ("programs-path", "standin-colon-02")] {
        let dev = Dev::new("holder-colon", "dev:ice");
        let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
        let mut app = App::connect(&held.0);
        // `launch` waits for the program's banner: the session starts.
        launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str(reader))]);
        assert!(fs::symlink_metadata(dev.bin(sid)).is_err(), "{reader}: scripts were made where the scripts cannot hold the name");
        assert_eq!(app.env("PATH").as_deref(), Some("/usr/bin:/bin"), "{reader}");
        end(&mut app, &held);
    }
}

#[test]
fn an_old_apps_launch_makes_nothing_and_touches_nothing() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder-old-app", "device");
    let sid = "standin-old-01";
    // A folder the app wrote, with scripts that are not the holder's bytes: left as they are.
    let bin = dev.bin(sid);
    fs::create_dir_all(&bin).expect("bin");
    for dir in [dev.device.join("sessions"), dev.session(sid), bin.clone()] {
        private(&dir);
    }
    write_exe(&bin.join("xclip"), "#!/bin/sh\necho the app's\n");
    let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
    let mut app = App::connect(&held.0);
    // No `pictures`; one that asks for the socket as a launch has since beta.25.
    let launched = launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("wayland", Value::Bool(true))]);
    assert_eq!(launched.get("wayland").and_then(Value::as_str), Some("ok"), "{}", launched.to_json());
    assert_eq!(names(&bin), vec!["xclip"], "the holder wrote a script for a launch that named no reader");
    assert_eq!(fs::read_to_string(bin.join("xclip")).expect("it"), "#!/bin/sh\necho the app's\n");
    assert_eq!(app.env("PATH").as_deref(), Some("/usr/bin:/bin"));
    assert_eq!(app.env("WAYLAND_DISPLAY").as_deref(), Some(text(&dev.session(sid).join("wl"))));
    end(&mut app, &held);
}

#[test]
fn a_launch_that_names_no_reader_on_a_plain_session_makes_no_bin() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder-plain", "device");
    let sid = "standin-plain-01";
    let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![]);
    assert!(fs::symlink_metadata(dev.bin(sid)).is_err(), "a bin for a launch that named no reader");
    assert_eq!(app.env("PATH").as_deref(), Some("/usr/bin:/bin"));
    end(&mut app, &held);
}

#[test]
fn a_clipboard_reader_gets_the_sessions_socket_and_the_bus_guard_whether_or_not_it_also_asks_wayland() {
    let _serial = one_at_a_time();
    for (also, word, sid) in [(false, None, "standin-clip-01"), (true, Some("ok"), "standin-clip-02")] {
        let dev = Dev::new("holder-clipboard", "device");
        let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
        let mut app = App::connect(&held.0);
        let mut more = vec![("pictures", Value::str("clipboard"))];
        if also {
            more.push(("wayland", Value::Bool(true)));
        }
        let launched = launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], more);
        assert_eq!(launched.get("wayland").and_then(Value::as_str), word, "the reply to a launch that {} asked wayland: {}", if also { "also" } else { "never" }, launched.to_json());
        let socket = dev.session(sid).join("wl");
        assert_eq!(app.env("WAYLAND_DISPLAY").as_deref(), Some(text(&socket)), "also={also}");
        assert_eq!(app.env("DBUS_SESSION_BUS_ADDRESS").as_deref(), Some(wayland::NO_SESSION_BUS), "also={also}");
        let md = fs::symlink_metadata(&socket).expect("the socket");
        assert!(md.file_type().is_socket() && md.mode() & 0o777 == 0o600, "also={also}");
        assert!(fs::symlink_metadata(dev.bin(sid)).is_err(), "a clipboard reader got scripts");
        end(&mut app, &held);
    }
}

#[test]
fn a_program_reader_is_given_no_socket_and_neither_variable() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder-nowl", "device");
    let sid = "standin-nowl-01";
    let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str("programs"))]);
    assert_eq!(app.env("WAYLAND_DISPLAY"), None, "Claude Code is given no WAYLAND_DISPLAY");
    assert_eq!(app.env("DBUS_SESSION_BUS_ADDRESS"), None);
    assert!(fs::symlink_metadata(dev.session(sid).join("wl")).is_err(), "a socket for a program reader");
    end(&mut app, &held);
}

// ── stage 6 (2.1.3-beta.42): a Linux holder offers `picture`, so the one picture request is its own ──

#[test]
fn a_linux_picture_stays_for_its_reader_the_next_replaces_it_and_bytes_that_do_not_begin_as_their_type_are_wrong_type() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder-kept", "device");
    let sid = "standin-kept-01";
    let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str("programs"))]);
    let pictures = dev.session(sid).join("paste");
    // Kept where the scripts read it (Linux has no writer to deliver to), and the next one replaces it.
    app.put("paste-1.png", &png(3000));
    assert_eq!(names(&pictures), vec!["paste-1.png"], "the picture is kept for its reader");
    app.put("paste-2.jpg", &jpeg(3000));
    assert_eq!(names(&pictures), vec!["paste-2.jpg"], "a program reader takes a JPEG, and the newest is the only one kept");
    // Bytes that do not begin as their type: wrong-type at the end, nothing kept in their place.
    let junk: Vec<u8> = (0..2000).map(|i| (i % 251) as u8).collect();
    let answer = app.put_answer("paste-3.png", &junk);
    assert_eq!(code_of(&answer), "wrong-type", "{}", answer.to_json());
    assert_eq!(names(&pictures), vec!["paste-2.jpg"], "a refused picture changed the folder");
    // The session takes the next one all the same.
    app.put("paste-4.png", &png(100));
    assert_eq!(names(&pictures), vec!["paste-4.png"]);
    end(&mut app, &held);
}

#[test]
fn a_clipboard_session_refuses_a_jpeg_before_a_byte_and_still_takes_a_png() {
    let _serial = one_at_a_time();
    let dev = Dev::new("holder-clipjpeg", "device");
    let sid = "standin-clipjpeg-01";
    let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str("clipboard"))]);
    // The socket serves a PNG only: the request alone is answered, with no byte sent.
    let answer = app.put_request("paste-1.jpg", &jpeg(3000));
    assert_eq!(code_of(&answer), "wrong-type", "{}", answer.to_json());
    app.put("paste-2.png", &png(3000));
    assert_eq!(names(&dev.session(sid).join("paste")), vec!["paste-2.png"]);
    end(&mut app, &held);
}

#[test]
fn a_session_that_could_not_be_given_pictures_refuses_the_put_no_reader_with_its_why_and_one_that_asked_for_none_takes_it() {
    let _serial = one_at_a_time();
    // A store the scripts cannot be made under (a colon): the program starts, the session has no pictures, and says why when asked.
    let dev = Dev::new("holder-noreader", "dev:ice");
    let sid = "standin-noreader-01";
    let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![("pictures", Value::str("programs"))]);
    let answer = app.put_request("paste-1.png", &png(100));
    assert_eq!(code_of(&answer), "no-reader", "{}", answer.to_json());
    assert_eq!(answer.get("why").and_then(Value::as_str), Some("io"), "{}", answer.to_json());
    end(&mut app, &held);
    // A launch that named no reader (an old app's, or a provider that asks for none) is as it was: its pictures are taken.
    let dev = Dev::new("holder-nopictures", "device");
    let sid = "standin-nopictures-01";
    let held = Held(hold(&dev, sid, "/usr/bin:/bin"));
    let mut app = App::connect(&held.0);
    launch(&mut app, &dev.device, &[("PATH", "/usr/bin:/bin")], vec![]);
    app.put("paste-1.png", &png(100));
    assert_eq!(names(&dev.session(sid).join("paste")), vec!["paste-1.png"]);
    end(&mut app, &held);
}
