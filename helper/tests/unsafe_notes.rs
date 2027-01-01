//! The unsafe code of the helper's Windows modes (2.1.3-beta.30, plan steps
//! L4.5 and L4.6), of the holder's own report (helper 0.3.0, plan
//! 2.1.3-beta.32 lane L17), of the usage read (helper 0.4.0, lane SVB), of
//! the tray icon (2.1.3-beta.37, lane TRAY37) and of its notice window
//! (2.1.3-beta.38, RECP3 PR 2), of a Mac's picture writer (helper 0.5.0,
//! lane MACP41), of the conversation read (helper 0.7.0) and of the tool
//! events port's wait (helper 0.7.2): every unsafe block or function in
//! `src/run.rs`, `src/hostclip.rs`, `src/health.rs`, `src/usage.rs`,
//! `src/tray.rs`, `src/notice.rs`, `src/picture.rs`, `src/conversation.rs`
//! and `src/hook_http.rs` has a note of its own saying why it is sound: a
//! comment block directly above it (an attribute may sit between) with a
//! `SAFETY:` line in it, or, for a function, a `# Safety` section in its
//! docs. A note above some other line, or shared by two blocks, does not
//! count. The files are read as text, so this runs on every OS the Helper
//! job runs on, though most of the blocks are one system's own.

const FILES: [(&str, &str); 9] = [
    ("src/run.rs", include_str!("../src/run.rs")),
    ("src/hostclip.rs", include_str!("../src/hostclip.rs")),
    ("src/health.rs", include_str!("../src/health.rs")),
    ("src/usage.rs", include_str!("../src/usage.rs")),
    ("src/tray.rs", include_str!("../src/tray.rs")),
    ("src/notice.rs", include_str!("../src/notice.rs")),
    ("src/picture.rs", include_str!("../src/picture.rs")),
    ("src/conversation.rs", include_str!("../src/conversation.rs")),
    ("src/hook_http.rs", include_str!("../src/hook_http.rs")),
];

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

/// True when the comment block that ends directly above line `at` of `lines`
/// (attribute lines between it and the line are skipped) holds a note.
fn has_note(lines: &[&str], at: usize) -> bool {
    let mut top = at;
    while top > 0 && lines[top - 1].trim_start().starts_with("#[") {
        top -= 1;
    }
    let mut found = false;
    while top > 0 && lines[top - 1].trim_start().starts_with("//") {
        found |= is_note(lines[top - 1]);
        top -= 1;
    }
    found
}

/// Each unsafe site of `text` with no note of its own, as `line number: its text`.
fn without_note(text: &str) -> Vec<String> {
    let lines: Vec<&str> = text.lines().collect();
    let mut missing = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        if is_site(code(line)) && !has_note(&lines, i) {
            missing.push(format!("{}: {}", i + 1, line.trim()));
        }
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
fn the_check_sees_a_site_with_no_note_a_shared_one_or_one_that_is_not_directly_above() {
    let bare = "fn f() {\n    unsafe { g() };\n}\n";
    assert_eq!(without_note(bare), vec!["2: unsafe { g() };".to_string()]);
    let shared = "// SAFETY: both are fine.\nunsafe { a() };\nunsafe { b() };\n";
    assert_eq!(without_note(shared), vec!["3: unsafe { b() };".to_string()]);
    let far = "// SAFETY: not about this.\nlet y = 1;\nunsafe { a() };\n";
    assert_eq!(without_note(far), vec!["3: unsafe { a() };".to_string()]);
    let noted = "// SAFETY: a.\nunsafe { a() };\n// SAFETY: b.\nlet x = unsafe { b() };\n/// # Safety\n///\n/// c.\n#[inline]\nunsafe fn c() {}\n";
    assert!(without_note(noted).is_empty());
    let block = "// first\n// SAFETY: in the middle.\n// last\nunsafe { a() };\n";
    assert!(without_note(block).is_empty());
    // A comment, a lint and a function type are no site.
    assert!(without_note("// unsafe { a() }\n#![allow(unsafe_code)]\ntype F = unsafe extern \"system\" fn();\n").is_empty());
}
