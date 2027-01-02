//! The fake CLI's Claude Code mode (2.1.3-beta.31, lane L7r):
//! with `AICC_FAKE_CLI_AS=claude` it draws Claude Code's prompt box and
//! footer as the app reads them (src/shared/claude-screen.ts), and runs the
//! SessionStart, UserPromptSubmit and Stop hooks its `--settings` name, as
//! Claude Code starts a command hook. Run here on pipes, so with no terminal:
//! no raw mode, and an 80x24 screen. On every OS the Helper jobs build; on
//! Windows the hooks run in Git for Windows' bash, as Claude Code's do there.
//!
//!  1. `--version` answers as Claude Code's does; `-p` and a subcommand of
//!     Claude Code's say they are not part of the stand-in and end 1.
//!  2. With no input it draws the ready, empty prompt, read on the screen the
//!     holder keeps (aicc_helper::screen): a rule, the pointer under it with
//!     nothing typed, a rule under that, then only the footer two columns
//!     in, and nothing busy. Its input ended, it ends 0, with a record of its
//!     start and its end.
//!  3. A prompt runs UserPromptSubmit with the event's JSON (its prompt, the
//!     session id, the folder) and adds what the hook prints; the turn's Stop
//!     hook blocks with a reason, which starts another turn whose Stop runs
//!     with `stop_hook_active` true and ends it.
//!  4. `busy 2` draws the busy row while its turn runs, and the ready prompt
//!     again after it.
//!  5. Ctrl+V and `ESC v` each put the next `[Image #N]` at the prompt, and
//!     the record names each key.
//!  6. An `http` hook is not run: the record says it was skipped.
//!  7. Without the variable, or with another value, it is the line program.
//!  8. (Fix round, review of lane L7r.) An escape sequence a read ends inside
//!     (`ESC` then `v`, a bracketed paste's markers) is read whole, and a lone
//!     Esc still ends a turn, also when the input stays open after it; an Esc
//!     followed by a control character (the app's Esc, then Ctrl+C) is two
//!     keys, not Alt and that key; a prompt a UserPromptSubmit hook blocks, taken
//!     from the queue, does not strand the prompts after it; a Stop hook that
//!     always blocks is heeded three times and the fourth block ends the turn;
//!     a hook that times out ends with what it started, and the stand-in moves
//!     on; its first row names the run.

use aicc_helper::json::{self, Value};
use aicc_helper::pty::PtySize;
use aicc_helper::screen::Screen;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const POINTER: char = '\u{276f}';
const RULE: char = '\u{2500}';

/// A folder of the test's own, removed when it is dropped.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-fake-claude-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("the test's folder");
        Folder(dir)
    }

    fn path(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }

    /// A file of the folder as one word of a POSIX shell (Git Bash's too:
    /// forward slashes).
    fn sh(&self, name: &str) -> String {
        format!("'{}'", self.path(name).display().to_string().replace('\\', "/"))
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct Ran {
    code: Option<i32>,
    out: Vec<u8>,
    records: Vec<Value>,
}

impl Ran {
    /// The records whose `t` is `what`, in order.
    fn records(&self, what: &str) -> Vec<&Value> {
        self.records.iter().filter(|r| r.get("t").and_then(Value::as_str) == Some(what)).collect()
    }

    /// The screen its output leaves, row by row.
    fn rows(&self) -> Vec<String> {
        let mut screen = Screen::new(PtySize { cols: 80, rows: 24 });
        screen.feed(&self.out);
        screen.read().lines.into_iter().map(|l| l.text).collect()
    }

    fn printed(&self) -> String {
        String::from_utf8_lossy(&self.out).into_owned()
    }
}

/// The fake CLI in folder `dir` with `args`, the mode's variable set to
/// `mode` (None: unset), given `input` piece by piece (a pause between
/// pieces), its input then closed; what it printed, how it ended and its
/// records. Killed after 60 s.
fn run(dir: &Folder, args: &[&str], mode: Option<&str>, input: &[&[u8]]) -> Ran {
    run_paced(dir, args, mode, input, 400)
}

/// As `run`, with `pause_ms` between the pieces of input: a short one, so a
/// piece reaches the program in the read after the one before it, as the two
/// halves of a key sequence a terminal cut in two do.
fn run_paced(dir: &Folder, args: &[&str], mode: Option<&str>, input: &[&[u8]], pause_ms: u64) -> Ran {
    let log = dir.path("record.jsonl");
    let _ = std::fs::remove_file(&log);
    let mut cmd = Command::new(FAKE);
    cmd.args(args).current_dir(&dir.0).env("AICC_FAKE_CLI_LOG", &log).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    match mode {
        Some(m) => cmd.env("AICC_FAKE_CLI_AS", m),
        None => cmd.env_remove("AICC_FAKE_CLI_AS"),
    };
    let mut child = cmd.spawn().expect("the fake CLI starts");
    let mut stdout = child.stdout.take().expect("its standard output");
    let reader = std::thread::spawn(move || {
        let mut all = Vec::new();
        let _ = stdout.read_to_end(&mut all);
        all
    });
    {
        let mut stdin = child.stdin.take().expect("its standard input");
        for (k, piece) in input.iter().enumerate() {
            if k > 0 {
                std::thread::sleep(Duration::from_millis(pause_ms));
            }
            stdin.write_all(piece).expect("the input is written");
            stdin.flush().expect("the input goes");
        }
    }
    let until = Instant::now() + Duration::from_secs(60);
    let code = loop {
        if let Some(status) = child.try_wait().expect("its status") {
            break status.code();
        }
        if Instant::now() > until {
            let _ = child.kill();
            let _ = child.wait();
            panic!("the fake CLI did not end within 60 s");
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let out = reader.join().expect("its output");
    let records = std::fs::read_to_string(&log)
        .unwrap_or_default()
        .lines()
        .map(|l| json::parse(l.as_bytes()).unwrap_or_else(|e| panic!("a record that is not JSON ({e:?}): {l}")))
        .collect();
    Ran { code, out, records }
}

/// Settings JSON whose hooks are `hooks`: (event, type, command).
fn settings(hooks: &[(&str, &str, &str)]) -> String {
    settings_timed(hooks, 10)
}

/// As `settings`, each hook given `timeout` seconds.
fn settings_timed(hooks: &[(&str, &str, &str)], timeout: u64) -> String {
    let mut events: Vec<(&str, Value)> = Vec::new();
    for (event, kind, command) in hooks {
        let hook = if *kind == "command" {
            Value::obj(vec![("type", Value::str(kind)), ("command", Value::str(command)), ("timeout", Value::uint(timeout))])
        } else {
            Value::obj(vec![("type", Value::str(kind)), ("url", Value::str(command)), ("timeout", Value::uint(timeout))])
        };
        events.push((*event, Value::Arr(vec![Value::obj(vec![("matcher", Value::str("")), ("hooks", Value::Arr(vec![hook]))])])));
    }
    Value::obj(vec![("hooks", Value::obj(events))]).to_json()
}

/// `text` written to the folder's settings file; its path, as the argument
/// after `--settings`.
fn settings_file(dir: &Folder, text: &str) -> String {
    let file = dir.path("settings.json");
    std::fs::write(&file, text).expect("written");
    file.display().to_string()
}

/// What the screen reads as Claude Code's prompt box (as claude-screen.ts
/// does for this drawing): the rows of its top rule, its prompt row and its
/// bottom rule, the lowest such box; and the rows under it.
fn prompt_box(rows: &[String]) -> Option<(usize, usize, usize)> {
    let rule = |t: &str| t.trim_end().chars().count() >= 8 && t.trim_end().chars().all(|c| c == RULE);
    let at = rows.iter().rposition(|r| r.starts_with(POINTER))?;
    if at == 0 || !rule(&rows[at - 1]) {
        return None;
    }
    let bottom = (at + 1..rows.len()).find(|&j| rule(&rows[j]))?;
    Some((at - 1, at, bottom))
}

/// What is typed at the prompt row (after the pointer and its space).
fn typed(row: &str) -> String {
    row.chars().skip(1).collect::<String>().trim_matches(|c: char| c == ' ' || c == '\u{a0}').to_string()
}

fn launcher_here() -> &'static str {
    if cfg!(windows) {
        "git-bash"
    } else {
        "sh"
    }
}

#[test]
fn version_answers_and_what_is_not_a_session_ends_1() {
    let dir = Folder::new("version");
    let v = run(&dir, &["--version"], Some("claude"), &[]);
    assert_eq!(v.code, Some(0));
    assert_eq!(v.printed().trim_end(), "2.1.332 (Claude Code)");
    for args in [&["-p", "hello"][..], &["mcp", "list"][..]] {
        let r = run(&dir, args, Some("claude"), &[]);
        assert_eq!(r.code, Some(1), "{args:?}");
        assert!(r.out.is_empty(), "{args:?} printed {:?}", r.printed());
    }
}

#[test]
fn with_no_input_it_draws_the_ready_empty_prompt_and_ends_0() {
    let dir = Folder::new("ready");
    let r = run(&dir, &[], Some("claude"), &[]);
    assert_eq!(r.code, Some(0));
    let rows = r.rows();
    let (_, prompt, bottom) = prompt_box(&rows).unwrap_or_else(|| panic!("no prompt box on the screen:\n{}", rows.join("\n")));
    assert_eq!(typed(&rows[prompt]), "", "the prompt holds text: {:?}", rows[prompt]);
    let under: Vec<&String> = rows[bottom + 1..].iter().filter(|r| !r.trim().is_empty()).collect();
    assert_eq!(under.len(), 1, "rows under the box: {under:?}");
    assert!(under[0].starts_with("  ") && under[0].contains("? for shortcuts"), "the footer: {:?}", under[0]);
    assert!(!rows.iter().any(|r| r.contains("esc to interrupt")), "a busy row on a ready screen:\n{}", rows.join("\n"));
    let start = r.records("start");
    assert_eq!(start.len(), 1);
    // The first row names the run, by the first eight characters of its session id: the row reads that to tell this run's screen from the last one's.
    let session = start[0].get("session").and_then(Value::as_str).expect("a session id");
    let named = format!("aicc-fake-cli {}: a stand-in for Claude Code", &session[..8]);
    assert!(rows[0].starts_with(named.as_str()), "the first row: {:?}, wanted it to start {named:?}", rows[0]);
    assert_eq!(start[0].get("raw").and_then(Value::as_bool), Some(false), "pipes are no terminal");
    assert_eq!(start[0].get("cols").and_then(Value::as_u64), Some(80));
    assert_eq!(start[0].get("rows").and_then(Value::as_u64), Some(24));
    assert_eq!(r.records("exit").len(), 1);
}

#[test]
fn a_prompt_runs_its_hooks_and_a_stop_block_runs_another_turn() {
    let dir = Folder::new("hooks");
    std::fs::write(dir.path("ups-out.json"), r#"{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"CTX-ONE"}}"#).expect("written");
    std::fs::write(dir.path("stop-out.json"), r#"{"decision":"block","reason":"REASON-ONE"}"#).expect("written");
    let ups = format!("cat > {}; cat {}", dir.sh("ups-in.json"), dir.sh("ups-out.json"));
    let stop = format!(
        "if [ -e {b} ]; then cat > {s2}; else cat > {s1}; : > {b}; cat {out}; fi",
        b = dir.sh("blocked"),
        s1 = dir.sh("stop-1.json"),
        s2 = dir.sh("stop-2.json"),
        out = dir.sh("stop-out.json")
    );
    let file = dir.path("settings.json");
    std::fs::write(&file, settings(&[("UserPromptSubmit", "command", ups.as_str()), ("Stop", "command", stop.as_str())])).expect("written");
    let file = file.display().to_string();
    let r = run(&dir, &["--settings", file.as_str()], Some("claude"), &[&b"hello\n"[..]]);
    assert_eq!(r.code, Some(0));
    let start = r.records("start");
    let session = start[0].get("session").and_then(Value::as_str).expect("a session id").to_string();
    assert_eq!(start[0].get("settings").and_then(Value::as_u64), Some(1));
    let hooks = start[0].get("hooks").expect("its hooks");
    assert_eq!(hooks.get("UserPromptSubmit").and_then(Value::as_u64), Some(1));
    assert_eq!(hooks.get("Stop").and_then(Value::as_u64), Some(1));
    assert_eq!(hooks.get("SessionStart").and_then(Value::as_u64), Some(0));
    let commands = start[0].get("commandHooks").expect("its command hooks");
    assert_eq!(commands.get("UserPromptSubmit").and_then(Value::as_u64), Some(1));
    assert_eq!(commands.get("Stop").and_then(Value::as_u64), Some(1));
    let prompts = r.records("prompt");
    assert_eq!(prompts.len(), 1);
    assert_eq!(prompts[0].get("text").and_then(Value::as_str), Some("hello"));
    let ran: Vec<(String, String, String)> = r
        .records("hook")
        .iter()
        .map(|h| {
            let s = |k: &str| h.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            (s("event"), s("launcher"), h.get("code").map(Value::to_json).unwrap_or_default())
        })
        .collect();
    let want = |e: &str| (e.to_string(), launcher_here().to_string(), "0".to_string());
    assert_eq!(ran, vec![want("UserPromptSubmit"), want("Stop"), want("Stop")], "the hooks run: {:?}", r.records("hook"));
    let context = r.records("context");
    assert_eq!(context.len(), 1);
    assert_eq!(context[0].get("text").and_then(Value::as_str), Some("CTX-ONE"));
    let blocks = r.records("stop-block");
    assert_eq!(blocks.len(), 1);
    assert_eq!(blocks[0].get("reason").and_then(Value::as_str), Some("REASON-ONE"));
    // What each hook read on its standard input: the event's JSON.
    let read = |name: &str| json::parse(&std::fs::read(dir.path(name)).unwrap_or_else(|e| panic!("{name}: {e}"))).unwrap_or_else(|e| panic!("{name}: {e:?}"));
    let ups_in = read("ups-in.json");
    assert_eq!(ups_in.get("hook_event_name").and_then(Value::as_str), Some("UserPromptSubmit"));
    assert_eq!(ups_in.get("prompt").and_then(Value::as_str), Some("hello"));
    assert_eq!(ups_in.get("session_id").and_then(Value::as_str), Some(session.as_str()));
    assert_eq!(ups_in.get("cwd").and_then(Value::as_str), start[0].get("cwd").and_then(Value::as_str));
    for (name, active) in [("stop-1.json", false), ("stop-2.json", true)] {
        let stop_in = read(name);
        assert_eq!(stop_in.get("hook_event_name").and_then(Value::as_str), Some("Stop"), "{name}");
        assert_eq!(stop_in.get("stop_hook_active").and_then(Value::as_bool), Some(active), "{name}");
        assert_eq!(stop_in.get("session_id").and_then(Value::as_str), Some(session.as_str()), "{name}");
    }
    let rows = r.rows();
    assert!(rows.iter().any(|l| l.contains("Stop hook feedback: REASON-ONE")), "{}", rows.join("\n"));
    assert!(rows.iter().any(|l| l.contains("UserPromptSubmit hook added: CTX-ONE")), "{}", rows.join("\n"));
    assert!(prompt_box(&rows).is_some() && !rows.iter().any(|l| l.contains("esc to interrupt")), "not ready at the end:\n{}", rows.join("\n"));
}

#[test]
fn a_busy_turn_draws_its_busy_row_then_the_ready_prompt() {
    let dir = Folder::new("busy");
    let r = run(&dir, &[], Some("claude"), &[&b"busy 2\n"[..]]);
    assert_eq!(r.code, Some(0));
    assert!(r.printed().contains("esc to interrupt"), "no busy row was drawn");
    let rows = r.rows();
    assert!(!rows.iter().any(|l| l.contains("esc to interrupt")), "still busy at the end:\n{}", rows.join("\n"));
    let (_, prompt, _) = prompt_box(&rows).expect("the prompt box");
    assert_eq!(typed(&rows[prompt]), "");
    let ended = r.records("turn-end");
    assert_eq!(ended.len(), 1);
    let prompt_at = r.records("prompt")[0].get("at").and_then(Value::as_u64).expect("its time");
    let end_at = ended[0].get("at").and_then(Value::as_u64).expect("its time");
    assert!(end_at >= prompt_at + 2000, "the turn took {} ms", end_at - prompt_at);
}

#[test]
fn each_image_paste_key_puts_the_next_placeholder_at_the_prompt() {
    let dir = Folder::new("paste");
    let r = run(&dir, &[], Some("claude"), &[&b"\x16"[..], &b"\x1bv"[..]]);
    assert_eq!(r.code, Some(0));
    let rows = r.rows();
    let (_, prompt, _) = prompt_box(&rows).unwrap_or_else(|| panic!("no prompt box:\n{}", rows.join("\n")));
    assert_eq!(typed(&rows[prompt]), "[Image #1] [Image #2]");
    let keys: Vec<(String, u64)> = r
        .records("paste-key")
        .iter()
        .map(|k| (k.get("key").and_then(Value::as_str).unwrap_or("").to_string(), k.get("image").and_then(Value::as_u64).unwrap_or(0)))
        .collect();
    assert_eq!(keys, vec![("ctrl+v".to_string(), 1), ("alt+v".to_string(), 2)]);
}

#[test]
fn an_http_hook_is_not_run() {
    let dir = Folder::new("http");
    let given = settings(&[("Stop", "http", "http://localhost:9/hooks")]);
    let r = run(&dir, &["--settings", given.as_str()], Some("claude"), &[&b"hi\n"[..]]);
    assert_eq!(r.code, Some(0));
    assert!(r.records("hook").is_empty(), "{:?}", r.records("hook"));
    let skipped = r.records("hook-skipped");
    assert_eq!(skipped.len(), 1);
    assert_eq!(skipped[0].get("event").and_then(Value::as_str), Some("Stop"));
    assert_eq!(skipped[0].get("type").and_then(Value::as_str), Some("http"));
}

#[test]
fn a_hook_with_args_is_started_as_a_program_with_no_shell() {
    // 2.1.3-beta.40: Claude Code 2.1.139 and later start a command hook that has `args` from its program and arguments, with no
    // shell between. The program here is this stand-in itself, asked for its version: a shell given the path and the word as one
    // command would not find a program of that name (the path is quoted nowhere), and the record would name the shell.
    let dir = Folder::new("program-hook");
    let hook = Value::obj(vec![
        ("type", Value::str("command")),
        ("command", Value::str(FAKE)),
        ("args", Value::Arr(vec![Value::str("--version")])),
        ("timeout", Value::uint(10)),
    ]);
    let group = Value::obj(vec![("matcher", Value::str("")), ("hooks", Value::Arr(vec![hook]))]);
    let given = Value::obj(vec![("hooks", Value::obj(vec![("Stop", Value::Arr(vec![group]))]))]).to_json();
    let file = settings_file(&dir, &given);
    let r = run(&dir, &["--settings", file.as_str()], Some("claude"), &[&b"hi\n"[..]]);
    assert_eq!(r.code, Some(0));
    let ran = r.records("hook");
    assert_eq!(ran.len(), 1, "{:?}", r.records);
    assert_eq!(ran[0].get("launcher").and_then(Value::as_str), Some("program"));
    assert_eq!(ran[0].get("code").map(Value::to_json).as_deref(), Some("0"));
    assert!(ran[0].get("out").and_then(Value::as_str).unwrap_or("").contains("(Claude Code)"), "{:?}", ran[0]);
    // A command with no `args` is still the shell's, and a list that is not all text is no list of arguments.
    let plain = settings(&[("Stop", "command", "exit 0")]);
    let r = run(&dir, &["--settings", plain.as_str()], Some("claude"), &[&b"hi\n"[..]]);
    assert_eq!(r.records("hook")[0].get("launcher").and_then(Value::as_str), Some(launcher_here()));
    let odd = Value::obj(vec![("type", Value::str("command")), ("command", Value::str("exit 0")), ("args", Value::Arr(vec![Value::uint(1)])), ("timeout", Value::uint(10))]);
    let group = Value::obj(vec![("matcher", Value::str("")), ("hooks", Value::Arr(vec![odd]))]);
    let given = Value::obj(vec![("hooks", Value::obj(vec![("Stop", Value::Arr(vec![group]))]))]).to_json();
    let r = run(&dir, &["--settings", given.as_str()], Some("claude"), &[&b"hi\n"[..]]);
    assert_eq!(r.records("hook")[0].get("launcher").and_then(Value::as_str), Some(launcher_here()));
}

#[test]
fn without_the_variable_it_is_the_line_program() {
    let dir = Folder::new("line");
    for mode in [None, Some("other")] {
        let r = run(&dir, &[], mode, &[&b"hello\nquit\n"[..]]);
        assert_eq!(r.code, Some(0), "{mode:?}");
        assert_eq!(r.printed().replace("\r\n", "\n"), "FAKE-CLI READY\necho: hello\nFAKE-CLI BYE\n", "{mode:?}");
        assert!(r.records.is_empty(), "{mode:?}: the line program keeps no record");
    }
}

// --- the fix round of the lane's review (2.1.3-beta.31, lane L7r) ---

/// The pause between two pieces that must reach the program in two reads, far
/// less than the program waits for a byte to follow an Esc.
const SHORT_PAUSE_MS: u64 = 60;

#[test]
fn an_alt_v_cut_across_two_reads_is_still_the_image_paste_key() {
    let dir = Folder::new("alt-v-split");
    // The terminal's `ESC v` as two reads: the Esc alone, then the `v`. Read as an Esc and a letter, the first would end a turn and the second would be typed.
    let r = run_paced(&dir, &[], Some("claude"), &[&b"\x1b"[..], &b"v"[..]], SHORT_PAUSE_MS);
    assert_eq!(r.code, Some(0));
    let rows = r.rows();
    let (_, prompt, _) = prompt_box(&rows).unwrap_or_else(|| panic!("no prompt box:\n{}", rows.join("\n")));
    assert_eq!(typed(&rows[prompt]), "[Image #1]", "the prompt row: {:?}", rows[prompt]);
    let keys: Vec<(String, u64)> = r
        .records("paste-key")
        .iter()
        .map(|k| (k.get("key").and_then(Value::as_str).unwrap_or("").to_string(), k.get("image").and_then(Value::as_u64).unwrap_or(0)))
        .collect();
    assert_eq!(keys, vec![("alt+v".to_string(), 1)]);
    assert!(r.records("interrupted").is_empty(), "the Esc ended something: {:?}", r.records("interrupted"));
}

#[test]
fn a_bracketed_paste_cut_inside_its_markers_is_one_paste() {
    let dir = Folder::new("paste-split");
    // `ESC [ 2 0 0 ~` cut after its `20`, the text cut, then the end marker cut after its `ESC [ 2`.
    let pieces: [&[u8]; 4] = [&b"\x1b[20"[..], &b"0~pas"[..], &b"ted\x1b[2"[..], &b"01~ done\n"[..]];
    let r = run_paced(&dir, &[], Some("claude"), &pieces, SHORT_PAUSE_MS);
    assert_eq!(r.code, Some(0));
    let prompts = r.records("prompt");
    assert_eq!(prompts.len(), 1, "{:?}", r.records);
    assert_eq!(prompts[0].get("text").and_then(Value::as_str), Some("pasted done"));
}

#[test]
fn a_lone_esc_still_ends_a_turn() {
    let dir = Folder::new("lone-esc");
    // The Esc comes alone, nothing after it: it ends the turn (no Stop hook, no turn-end), and the program ends once its input has.
    let r = run(&dir, &[], Some("claude"), &[&b"busy 30\n"[..], &b"\x1b"[..]]);
    assert_eq!(r.code, Some(0));
    assert_eq!(r.records("interrupted").len(), 1, "{:?}", r.records);
    assert!(r.records("turn-end").is_empty(), "the turn ran to its end: {:?}", r.records("turn-end"));
    let rows = r.rows();
    assert!(rows.iter().any(|l| l.contains("Interrupted by user")), "{}", rows.join("\n"));
    assert!(!rows.iter().any(|l| l.contains("esc to interrupt")), "still busy:\n{}", rows.join("\n"));
}

#[test]
fn an_esc_held_while_the_input_stays_open_is_an_esc_when_its_wait_is_over() {
    let dir = Folder::new("held-esc");
    // The Esc comes and the input stays open (the app's real case): 1 s of it, far past the 300 ms the program waits, then a line. The wait's timer must settle the Esc as an Esc, so the line is a prompt of its own; were the timer never to fire, the line would join the Esc as Alt+a and the prompt would be `fter`.
    let r = run_paced(&dir, &[], Some("claude"), &[&b"busy 30\n"[..], &b"\x1b"[..], &b"after\n"[..]], 1000);
    assert_eq!(r.code, Some(0), "{:?}", r.records);
    assert_eq!(r.records("interrupted").len(), 1, "{:?}", r.records);
    let prompts = r.records("prompt");
    let texts: Vec<String> = prompts.iter().map(|p| p.get("text").and_then(Value::as_str).unwrap_or("").to_string()).collect();
    assert_eq!(texts, vec!["busy 30", "after"], "the line after the Esc was not a prompt of its own");
    // The Esc was settled before the line came, not by it.
    let interrupted_at = r.records("interrupted")[0].get("at").and_then(Value::as_u64).expect("its time");
    let after_at = prompts[1].get("at").and_then(Value::as_u64).expect("its time");
    assert!(interrupted_at < after_at, "the Esc was settled at {interrupted_at}, the line came at {after_at}");
    // Only the second prompt's turn ended by itself; the first was interrupted.
    assert_eq!(r.records("turn-end").len(), 1, "{:?}", r.records("turn-end"));
}

#[test]
fn an_esc_then_a_ctrl_c_are_two_keys_not_one_alt_ctrl_c() {
    let dir = Folder::new("esc-ctrl-c");
    // The app's own quit keys for Claude Code (CLAUDE_EXIT_KEYS): an Esc, then a Ctrl+C 100 ms later. Joined as Alt+Ctrl+C, the Esc would not interrupt the turn and the Ctrl+C would be lost, and the turn would run its 30 s.
    let started = Instant::now();
    let r = run_paced(&dir, &[], Some("claude"), &[&b"busy 30\n"[..], &b"\x1b"[..], &b"\x03"[..]], 100);
    assert_eq!(r.code, Some(0), "{:?}", r.records);
    assert_eq!(r.records("interrupted").len(), 1, "the Esc did not interrupt the turn: {:?}", r.records);
    assert!(r.records("turn-end").is_empty(), "the turn ran to its end: {:?}", r.records("turn-end"));
    // The Ctrl+C then quit the idle prompt, well before the turn's 30 s.
    assert!(started.elapsed() < Duration::from_secs(15), "the program took {:?}", started.elapsed());
}

#[test]
fn a_queued_prompt_a_hook_blocks_does_not_strand_the_ones_after_it() {
    let dir = Folder::new("blocked-queue");
    std::fs::write(dir.path("block.json"), r#"{"decision":"block","reason":"NOPE"}"#).expect("written");
    let ups = format!(
        "cat > {input}; if grep -q BLOCKME {input}; then cat {block}; fi",
        input = dir.sh("ups-in.json"),
        block = dir.sh("block.json")
    );
    let file = settings_file(&dir, &settings(&[("UserPromptSubmit", "command", ups.as_str())]));
    // The first prompt's turn runs 2 s; the second and third wait for it, the second to be blocked. The input then closes: the program must run the third and end, not wait for ever on it.
    let r = run(&dir, &["--settings", file.as_str()], Some("claude"), &[&b"busy 2\n"[..], &b"BLOCKME\nafter it\n"[..]]);
    assert_eq!(r.code, Some(0), "{:?}", r.records);
    let texts: Vec<String> = r.records("prompt").iter().map(|p| p.get("text").and_then(Value::as_str).unwrap_or("").to_string()).collect();
    assert_eq!(texts, vec!["busy 2", "BLOCKME", "after it"]);
    assert_eq!(r.records("queued").len(), 2);
    assert_eq!(r.records("prompt-blocked").len(), 1);
    assert_eq!(r.records("turn-end").len(), 2, "the first and the third prompt each ran a turn");
}

#[test]
fn a_stop_hook_that_always_blocks_is_heeded_three_times_and_the_fourth_block_ends_the_turn() {
    let dir = Folder::new("block-cap");
    std::fs::write(dir.path("block.json"), r#"{"decision":"block","reason":"AGAIN"}"#).expect("written");
    let stop = format!("cat > /dev/null; cat {}", dir.sh("block.json"));
    let file = settings_file(&dir, &settings(&[("Stop", "command", stop.as_str())]));
    let r = run(&dir, &["--settings", file.as_str()], Some("claude"), &[&b"hi\n"[..]]);
    assert_eq!(r.code, Some(0), "{:?}", r.records);
    // One turn for the prompt and three more the blocks started: four Stops, each blocking, the fourth ending it.
    let blocks: Vec<u64> = r.records("stop-block").iter().map(|b| b.get("blocks").and_then(Value::as_u64).unwrap_or(0)).collect();
    assert_eq!(blocks, vec![1, 2, 3, 4]);
    let active: Vec<Option<bool>> = r.records("turn-end").iter().map(|t| t.get("stopActive").and_then(Value::as_bool)).collect();
    assert_eq!(active, vec![Some(false), Some(true), Some(true), Some(true)]);
    let stops = r.records("hook").iter().filter(|h| h.get("event").and_then(Value::as_str) == Some("Stop")).count();
    assert_eq!(stops, 4);
}

#[test]
fn a_hook_that_times_out_ends_with_what_it_started_and_the_stand_in_moves_on() {
    let dir = Folder::new("hook-timeout");
    // The hook starts a program in the background and waits on another: each holds the hook's output pipes after the hook's own shell is ended, as a hook's child can.
    let file = settings_file(&dir, &settings_timed(&[("Stop", "command", "sleep 20 & sleep 20")], 1));
    let started = Instant::now();
    let r = run(&dir, &["--settings", file.as_str()], Some("claude"), &[&b"hi\n"[..]]);
    assert_eq!(r.code, Some(0), "{:?}", r.records);
    let hooks = r.records("hook");
    assert_eq!(hooks.len(), 1, "{hooks:?}");
    assert_eq!(hooks[0].get("timedOut").and_then(Value::as_bool), Some(true), "{:?}", hooks[0]);
    // Its 1 s, then the end of what it started; not the 20 s of the programs it started.
    let ms = hooks[0].get("ms").and_then(Value::as_u64).expect("its time");
    assert!(ms < 8000, "the hook's run took {ms} ms");
    // Nothing the hook started still held its output pipes: its programs were ended, not waited out.
    assert_eq!(hooks[0].get("pipesClosed").and_then(Value::as_bool), Some(true), "a program the hook started still held its pipes: {:?}", hooks[0]);
    // The whole run, pipes and all (on Windows a program the hook left running also holds the pipe this test reads the program's output from, so the run only ends early if it was ended).
    assert!(started.elapsed() < Duration::from_secs(15), "the program took {:?}", started.elapsed());
}
