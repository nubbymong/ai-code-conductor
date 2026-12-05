//! The unsafe code of the helper's Windows modes (2.1.3-beta.30, plan steps
//! L4.5 and L4.6): every unsafe block or function in `src/run.rs` and
//! `src/hostclip.rs` has a note of its own saying why it is sound, a line
//! with `SAFETY:` above a block, or a `# Safety` section in the docs of a
//! function. A note shared by two blocks does not count for the second. The
//! files are read as text, so this runs on every OS the Helper job runs on,
//! though most of the blocks are Windows' own.

const FILES: [(&str, &str); 2] = [("src/run.rs", include_str!("../src/run.rs")), ("src/hostclip.rs", include_str!("../src/hostclip.rs"))];

/// How many lines above a block its note may begin.
const WINDOW: usize = 14;

/// The code on `line`: nothing for a comment line, and without a comment at its end.
fn code(line: &str) -> &str {
    if line.trim_start().starts_with("//") {
        return "";
    }
    line.find("//").map_or(line, |at| &line[..at])
}

/// True when `code` opens an unsafe block or declares an unsafe function (not
/// an `unsafe extern` function type, and not the `unsafe_code` lint).
fn is_site(code: &str) -> bool {
    code.contains("unsafe {") || code.contains("unsafe fn ")
}

fn is_note(line: &str) -> bool {
    line.contains("SAFETY:") || line.contains("# Safety")
}

/// Each unsafe site of `text` that has no note between the site before it
/// (or the top) and itself, within `WINDOW` lines: `line number: its text`.
fn without_note(text: &str) -> Vec<String> {
    let lines: Vec<&str> = text.lines().collect();
    let mut missing = Vec::new();
    let mut before: Option<usize> = None;
    for (i, line) in lines.iter().enumerate() {
        if !is_site(code(line)) {
            continue;
        }
        let from = i.saturating_sub(WINDOW).max(before.map_or(0, |p| p + 1));
        if !lines[from..=i].iter().any(|l| is_note(l)) {
            missing.push(format!("{}: {}", i + 1, line.trim()));
        }
        before = Some(i);
    }
    missing
}

#[test]
fn every_unsafe_site_of_the_windows_modes_has_its_own_note() {
    for (file, text) in FILES {
        let missing = without_note(text);
        assert!(missing.is_empty(), "{file} has unsafe code with no SAFETY note of its own:\n{}", missing.join("\n"));
    }
}

#[test]
fn the_check_sees_a_site_with_no_note_or_one_the_site_before_it_used() {
    let bare = "fn f() {\n    unsafe { g() };\n}\n";
    assert_eq!(without_note(bare), vec!["2: unsafe { g() };".to_string()]);
    let shared = "// SAFETY: both are fine.\nunsafe { a() };\nunsafe { b() };\n";
    assert_eq!(without_note(shared), vec!["3: unsafe { b() };".to_string()]);
    let noted = "// SAFETY: a.\nunsafe { a() };\n// SAFETY: b.\nlet x = unsafe { b() };\n/// # Safety\n///\n/// c.\nunsafe fn c() {}\n";
    assert!(without_note(noted).is_empty());
    // A note too far above does not count, and a comment or a lint is no site.
    let far = format!("// SAFETY: far.\n{}unsafe {{ a() }};\n", "let y = 1;\n".repeat(WINDOW));
    assert_eq!(without_note(&far).len(), 1);
    assert!(without_note("// unsafe { a() }\n#![allow(unsafe_code)]\ntype F = unsafe extern \"system\" fn();\n").is_empty());
}
