//! The memory mode (2.1.3-beta.34, lane MB; protocol section 4, "The memory
//! mode"): `aicc-helper memory` run with a home folder made here, on every
//! OS the Helper jobs run. The cases of each part are the unit tests in
//! `src/memory.rs`.

use aicc_helper::json::{self, Value};
use aicc_helper::memory::{enc, LINE_FIELDS};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");

/// A fresh folder by its long name (a Windows runner's temp folder can be
/// given by its short 8.3 name, and the keys are matched against the names
/// on disk).
fn base(name: &str) -> PathBuf {
    let root = std::env::temp_dir().join(format!("aicc-memory-mode-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).expect("a folder");
    let long = fs::canonicalize(&root).expect("its long name");
    let text = long.to_str().expect("a Unicode path").to_string();
    PathBuf::from(text.strip_prefix("\\\\?\\").map(str::to_string).unwrap_or(text))
}

fn dir(p: &Path) -> PathBuf {
    fs::create_dir_all(p).expect("a folder");
    p.to_path_buf()
}

/// The mode with `home` as this OS's home folder, standard input closed.
fn memory(args: &[&str], home: &Path) -> Output {
    let mut c = Command::new(HELPER);
    c.arg("memory").args(args).stdin(Stdio::null());
    c.env(if cfg!(windows) { "USERPROFILE" } else { "HOME" }, home);
    c.output().expect("the helper ran")
}

#[test]
fn prints_one_line_of_counts_and_no_note_name() {
    let at = base("line");
    let home = dir(&at.join("home"));
    let project = dir(&at.join("code").join("infra"));
    fs::write(project.join("CLAUDE.md"), "a\nb\nc\n").expect("a file");
    let key = enc(project.to_str().expect("a Unicode path"));
    let mem = dir(&home.join(".claude").join("projects").join(&key).join("memory"));
    fs::write(home.join(".claude").join("CLAUDE.md"), "one\n").expect("a file");
    fs::write(mem.join("MEMORY.md"), "- [secret-plan](secret-plan.md)\n").expect("a file");
    fs::write(mem.join("secret-plan.md"), "the plan").expect("a file");
    fs::write(mem.join("other-note.md"), "x").expect("a file");
    let out = memory(&[], &home);
    assert_eq!(out.status.code(), Some(0), "stderr: {}", String::from_utf8_lossy(&out.stderr));
    let text = String::from_utf8(out.stdout).expect("UTF-8");
    assert!(text.ends_with('\n'));
    assert_eq!(text.matches('\n').count(), 1, "one line: {text}");
    assert!(!text.contains("secret-plan") && !text.contains("other-note") && !text.contains("the plan"), "no note name or text: {text}");
    let v = json::parse(text.trim_end().as_bytes()).expect("JSON");
    assert_eq!(v.keys().expect("an object"), LINE_FIELDS.to_vec());
    assert_eq!(v.get("v").and_then(Value::as_u64), Some(1));
    let projects = v.get("projects").and_then(Value::as_array).expect("projects");
    let p = projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(key.as_str())).expect("the project");
    assert_eq!(p.get("notes").and_then(Value::as_u64), Some(2));
    assert_eq!(p.get("in_index").and_then(Value::as_u64), Some(1));
    assert_eq!(p.get("claude").and_then(|c| c.get("lines")).and_then(Value::as_u64), Some(3));
    assert_eq!(p.get("gone").and_then(Value::as_bool), Some(false));
    let _ = fs::remove_dir_all(&at);
}

#[test]
fn an_argument_is_a_usage_error_and_reads_nothing() {
    let at = base("usage");
    let out = memory(&["--all"], &at);
    assert_eq!(out.status.code(), Some(2));
    assert!(out.stdout.is_empty());
    let _ = fs::remove_dir_all(&at);
}
