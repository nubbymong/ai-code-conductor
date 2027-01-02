//! The fake CLI's `argv` line (plan 2.1.3-beta.29 section 5.8): it answers
//! its own argument list as it was started, the program as named first, each
//! argument's bytes in hex. The remote helper device check compares that
//! answer with a launch's argv on every host system, boundaries included,
//! where a joined process command line cannot show where one argument ends.
//! Run here on pipes, on every OS the Helper jobs build.

use std::io::Write;
use std::process::{Command, Stdio};

const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");

/// Two hex digits a byte, back to the bytes.
fn unhex(h: &str) -> Vec<u8> {
    assert!(h.len() % 2 == 0 && h.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)), "not lower-case hex: {h:?}");
    (0..h.len()).step_by(2).map(|i| u8::from_str_radix(&h[i..i + 2], 16).expect("two hex digits")).collect()
}

/// The fake CLI started with `args`, sent `lines` then `quit`: everything it
/// printed.
fn run(args: &[&str], lines: &str) -> String {
    let mut child = Command::new(FAKE)
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("the fake CLI starts");
    let mut stdin = child.stdin.take().expect("its standard input");
    stdin.write_all(format!("{lines}quit\n").as_bytes()).expect("the lines are written");
    drop(stdin);
    let done = child.wait_with_output().expect("it ends");
    assert!(done.status.success(), "it ended with {:?}", done.status);
    String::from_utf8(done.stdout).expect("its output is UTF-8")
}

/// The argument list one `argv` line answers, decoded: its count must be the
/// number of entries the line carries.
fn answered(args: &[&str]) -> Vec<String> {
    let text = run(args, "argv\n");
    let lines: Vec<&str> = text.lines().filter(|l| l.starts_with("argv ")).collect();
    assert_eq!(lines.len(), 1, "one argv line, in {text:?}");
    let (count, list) = lines[0]["argv ".len()..].split_once(": ").unwrap_or_else(|| panic!("no count in {:?}", lines[0]));
    let all: Vec<String> = list.split(',').map(|h| String::from_utf8(unhex(h)).expect("each argument is UTF-8 here")).collect();
    assert_eq!(count.parse::<usize>().expect("a count"), all.len(), "the count is the number of entries, in {:?}", lines[0]);
    all
}

#[test]
fn argv_answers_the_program_as_named_and_no_argument_when_it_was_given_none() {
    let all = answered(&[]);
    assert_eq!(all.len(), 1, "{all:?}");
    #[cfg(unix)]
    assert_eq!(all[0], FAKE);
    #[cfg(not(unix))]
    assert!(all[0].ends_with("aicc-fake-cli.exe"), "{all:?}");
}

#[test]
fn argv_answers_each_argument_whole_with_its_boundaries() {
    // Spaces, an empty argument, the separator the answer uses, quotes, a
    // letter outside ASCII, and arguments that look like options.
    let args = ["--model", "e2e model", "", "a,b", "it's \"quoted\"", "caf\u{e9}", "--", "-"];
    let all = answered(&args);
    assert_eq!(&all[1..], &args[..], "{all:?}");
}

#[test]
fn argv_is_answered_as_its_own_line_and_never_echoed() {
    let text = run(&["--resume", "x"], "argv\nhello\n");
    assert!(!text.contains("echo: argv"), "{text:?}");
    assert!(text.contains("echo: hello"), "{text:?}");
    assert!(text.contains("FAKE-CLI BYE"), "{text:?}");
}
