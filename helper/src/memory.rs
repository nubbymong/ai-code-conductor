//! `aicc-helper memory` (2.1.3-beta.34, lane MB; docs/remote/helper-protocol.md
//! section 4, "The memory mode"): what Claude Code's memory and rules are on
//! this machine, as counts and sizes, for the app's Memory page. A machine's
//! card there is filled from it; This computer is read by the app itself.
//!
//! It takes no argument (any is a usage error, 2) and prints one line of
//! JSON, version 1, then exits 0:
//!
//! ```text
//! {"v":1,"sep":"/","global":{"lines":28,"bytes":1946},"projects":[{"key":"-home-you-code-infra","path":"~/code/infra","gone":false,"claude":{"lines":64,"bytes":3174},"index":{"lines":88,"bytes":9626},"notes":61,"in_index":55,"note_bytes":214300}],"truncated":false}
//! ```
//!
//! - `global`: `~/.claude/CLAUDE.md` (lines and bytes), or null where there
//!   is none. The home folder is `HOME` (`USERPROFILE` on Windows), only
//!   when it is a full path; without one the line has no project and
//!   `global` null.
//! - One entry for each project memory folder,
//!   `~/.claude/projects/<key>/memory`, in the order of the keys, at most
//!   `MAX_PROJECTS`: its key (the folder's own name), the project folder the
//!   key stands for (`path`, with the home folder written `~`), whether no
//!   folder answers to the key any more (`gone`: moved or deleted), the
//!   project's `CLAUDE.md` (or `.claude/CLAUDE.md`, then with
//!   `in_dot_claude` true) and `AGENTS.md` (lines and bytes, and for
//!   AGENTS.md how Claude Code takes it: `imported` by CLAUDE.md, `only`
//!   with no CLAUDE.md, `off` beside a CLAUDE.md that does not import it),
//!   whether the project folder is a git repository's own folder (`git`:
//!   its `.git` is a folder, or a file naming a repository's own git folder,
//!   as a submodule's does, not a worktree's; Claude Code keys the memory of
//!   every folder in a repository, and of its other worktrees, by that
//!   folder) and those worktrees' folders (`worktrees`, from
//!   `<git folder>/worktrees/*/gitdir`, at most `MAX_WORKTREES`), its
//!   `MEMORY.md` (lines and bytes), how many
//!   notes the folder holds (`*.md` at its top, MEMORY.md aside), how many
//!   of them MEMORY.md names, and their bytes.
//! - The project folder is found as Claude Code names the memory folder:
//!   the folder's path with every character that is not an ASCII letter or
//!   digit written `-` (src/shared/project-key.ts). Each key is matched
//!   against the folder names on the way down from its root (`/`, or a
//!   drive `X:\`); one that no folder matches is `gone`, its `path` the
//!   deepest folder reached and what of the key is left. A key over 200
//!   characters (Claude Code cuts those and adds a hash) or of another shape
//!   is not walked: its `path` is the key and it is not `gone`.
//! - Counts, sizes and those folders only. A note's name never leaves the
//!   machine, nor any text of any file: MEMORY.md and CLAUDE.md are read
//!   here (up to `MAX_TEXT` bytes) and reduced to their lines, whether
//!   MEMORY.md names each note, and whether CLAUDE.md imports AGENTS.md.
//! - It only reads: nothing is written, started or changed, and a link is
//!   never followed inside `~/.claude` (a link to a folder is followed only
//!   while matching a key, to see that it is a folder).
//! - Every read is bounded: `MAX_ENTRIES` names a folder, `MAX_RESOLVE_READS`
//!   folders listed to match the keys, `MODE_LIMIT` for the whole mode,
//!   and `MAX_LINE_BYTES` for the line (projects past it are left out). A
//!   reading a bound cut short says so: `truncated` true. `MAX_WORKTREES`
//!   is the one bound that does not: the worktrees only place a running
//!   session, and every folder, note and rules file is read in full.

use crate::json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::time::{Duration, Instant};

/// The line's version.
pub const LINE_VERSION: u64 = 1;
/// The whole mode's time, its print aside.
pub const MODE_LIMIT: Duration = Duration::from_secs(8);
/// Project memory folders read, in the keys' order.
pub const MAX_PROJECTS: usize = 256;
/// Names read from one folder.
pub const MAX_ENTRIES: usize = 20_000;
/// Bytes of one file's text read, to count its lines.
pub const MAX_TEXT: u64 = 4 * 1024 * 1024;
/// Folders listed to match the keys, in all.
pub const MAX_RESOLVE_READS: usize = 600;
/// Folders deep a key is matched.
pub const MAX_RESOLVE_DEPTH: usize = 40;
/// The longest key that is walked.
pub const KEY_MAX: usize = 200;
/// The longest line, its line end aside.
pub const MAX_LINE_BYTES: usize = 262_144;
/// A repository's other worktrees named, at most. They only place a running
/// session, so a repository with more is not `truncated`.
pub const MAX_WORKTREES: usize = 256;
/// Bytes of a worktree's `gitdir` file, or a `.git` file, read (one path).
pub const MAX_GITDIR: u64 = 4096;
/// The line's fields, in order.
pub const LINE_FIELDS: [&str; 5] = ["v", "sep", "global", "projects", "truncated"];

/// Where the mode reads: the home folder, and whether its paths are Windows'.
pub struct Place {
    pub home: String,
    pub win: bool,
}

impl Place {
    /// This machine's: `HOME` (`USERPROFILE` on Windows), when it is a full path.
    pub fn this() -> Option<Place> {
        let win = cfg!(windows);
        let home = std::env::var(if win { "USERPROFILE" } else { "HOME" }).ok()?;
        let home = home.trim_end_matches(|c| c == '/' || c == '\\').to_string();
        if !full(&home, win) {
            return None;
        }
        Some(Place { home, win })
    }
}

fn full(p: &str, win: bool) -> bool {
    if p.chars().any(|c| (c as u32) < 0x20) {
        return false;
    }
    if win {
        let b = p.as_bytes();
        b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':'
    } else {
        p.starts_with('/')
    }
}

/// Claude Code's rule for one name: each character that is not an ASCII
/// letter or digit is `-`, one for each UTF-16 unit it takes.
pub fn enc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else {
            for _ in 0..c.len_utf16() {
                out.push('-');
            }
        }
    }
    out
}

/// Its lines: a last line with no line end counts; an empty text has none.
pub fn line_count(text: &str) -> u64 {
    if text.is_empty() {
        return 0;
    }
    let n = text.bytes().filter(|b| *b == b'\n').count() as u64;
    if text.ends_with('\n') { n } else { n + 1 }
}

fn name_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-'
}

/// Does the index name this note: its file name, not inside a longer name.
pub fn named(index: &str, name: &str) -> bool {
    if name.is_empty() {
        return false;
    }
    let mut from = 0;
    while let Some(at) = index[from..].find(name) {
        let start = from + at;
        let before = index[..start].chars().next_back();
        if before.map_or(true, |c| !name_char(c)) {
            return true;
        }
        from = start + name.len();
    }
    false
}

/// Does CLAUDE.md import AGENTS.md: `@AGENTS.md` or `@./AGENTS.md`, at a
/// line's start or after a space or `(`, with no name character after it.
pub fn imports_agents(text: &str) -> bool {
    for form in ["@AGENTS.md", "@./AGENTS.md", "@.\\AGENTS.md"] {
        let mut from = 0;
        while let Some(at) = text[from..].find(form) {
            let start = from + at;
            let end = start + form.len();
            let before = text[..start].chars().next_back();
            let after = text[end..].chars().next();
            let lead = before.map_or(true, |c| c.is_whitespace() || c == '(');
            let tail = after.map_or(true, |c| !name_char(c));
            if lead && tail {
                return true;
            }
            from = end;
        }
    }
    false
}

struct Text {
    lines: u64,
    bytes: u64,
    text: String,
}

struct Reader {
    win: bool,
    deadline: Instant,
    truncated: bool,
    resolve_reads: usize,
    listed: HashMap<String, Option<Vec<String>>>,
}

impl Reader {
    fn sep(&self) -> char {
        if self.win { '\\' } else { '/' }
    }

    fn join(&self, dir: &str, name: &str) -> String {
        let s = self.sep();
        if dir.ends_with(s) { format!("{dir}{name}") } else { format!("{dir}{s}{name}") }
    }

    fn late(&mut self) -> bool {
        if Instant::now() >= self.deadline {
            self.truncated = true;
            return true;
        }
        false
    }

    fn same(&self, a: &str, b: &str) -> bool {
        if self.win { a.eq_ignore_ascii_case(b) } else { a == b }
    }

    fn starts(&self, s: &str, head: &str) -> bool {
        if s.len() < head.len() || !s.is_char_boundary(head.len()) {
            return false;
        }
        self.same(&s[..head.len()], head)
    }

    /// A folder's entries, up to the bound; None where it cannot be read.
    fn entries(&mut self, dir: &str) -> Option<Vec<fs::DirEntry>> {
        let rd = fs::read_dir(dir).ok()?;
        let mut out = Vec::new();
        for e in rd {
            let Ok(e) = e else { continue };
            if out.len() >= MAX_ENTRIES {
                self.truncated = true;
                break;
            }
            out.push(e);
        }
        Some(out)
    }

    /// A plain file (not a link): its lines and bytes, and its text up to `MAX_TEXT`.
    fn text_file(&mut self, p: &str) -> Option<Text> {
        let meta = fs::symlink_metadata(p).ok()?;
        if !meta.is_file() {
            return None;
        }
        let file = fs::File::open(p).ok()?;
        let mut buf = Vec::new();
        file.take(MAX_TEXT).read_to_end(&mut buf).ok()?;
        if meta.len() > MAX_TEXT {
            self.truncated = true;
        }
        let text = String::from_utf8_lossy(&buf).into_owned();
        Some(Text { lines: line_count(&text), bytes: meta.len(), text })
    }

    /// A folder's sub-folders by name (a link to a folder included), sorted; cached.
    fn subfolders(&mut self, dir: &str) -> Option<Vec<String>> {
        if let Some(found) = self.listed.get(dir) {
            return found.clone();
        }
        if self.resolve_reads >= MAX_RESOLVE_READS || self.late() {
            self.truncated = true;
            return None;
        }
        self.resolve_reads += 1;
        let names = self.entries(dir).map(|list| {
            let mut names: Vec<String> = list
                .iter()
                .filter(|e| match e.file_type() {
                    Ok(t) if t.is_dir() => true,
                    Ok(t) if t.is_symlink() => fs::metadata(e.path()).map(|m| m.is_dir()).unwrap_or(false),
                    _ => false,
                })
                .filter_map(|e| e.file_name().to_str().map(str::to_string))
                .collect();
            names.sort();
            names
        });
        self.listed.insert(dir.to_string(), names.clone());
        names
    }

    /// The deepest folder reached and what of the key is left past it ("" when it all matched).
    fn walk_key(&mut self, dir: String, rest: &str, depth: usize) -> (String, String) {
        if rest.is_empty() || depth > MAX_RESOLVE_DEPTH {
            return (dir, rest.to_string());
        }
        let Some(names) = self.subfolders(&dir) else { return (dir, rest.to_string()) };
        for name in &names {
            let e = enc(name);
            if !e.is_empty() && self.same(rest, &e) {
                return (self.join(&dir, name), String::new());
            }
        }
        let mut best = (dir.clone(), rest.to_string());
        for name in &names {
            let e = enc(name);
            let head = format!("{e}-");
            if e.is_empty() || !self.starts(rest, &head) {
                continue;
            }
            let next = self.join(&dir, name);
            let found = self.walk_key(next, &rest[head.len()..], depth + 1);
            if found.1.is_empty() {
                return found;
            }
            if found.1.len() < best.1.len() {
                best = found;
            }
        }
        best
    }

    /// (path, gone, known): `known` false for a key that is not walked.
    fn resolve(&mut self, key: &str) -> (String, bool, bool) {
        let (root, rest) = if self.win {
            let b = key.as_bytes();
            if b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b'-' && b[2] == b'-' {
                (format!("{}:\\", (b[0] as char).to_ascii_uppercase()), &key[3..])
            } else {
                return (key.to_string(), false, false);
            }
        } else if let Some(r) = key.strip_prefix('-') {
            ("/".to_string(), r)
        } else {
            return (key.to_string(), false, false);
        };
        if key.len() > KEY_MAX {
            return (key.to_string(), false, false);
        }
        if !fs::metadata(&root).map(|m| m.is_dir()).unwrap_or(false) {
            return (format!("{root}{rest}"), true, true);
        }
        let (dir, left) = self.walk_key(root, rest, 0);
        if left.is_empty() {
            (dir, false, true)
        } else {
            let at = self.join(&dir, &left);
            (at, true, true)
        }
    }

    fn size(t: &Text) -> Value {
        Value::obj(vec![("lines", Value::uint(t.lines)), ("bytes", Value::uint(t.bytes))])
    }

    /// The git folder of a repository's own folder, or None where the folder
    /// is none: its `.git` is a folder (not a link), or a file naming a git
    /// folder that is a repository of its own (a submodule's, or one set up
    /// with a separate git folder): a plain folder that holds `HEAD` and no
    /// `commondir`. The `.git` file of a worktree is not one: its git folder
    /// sits in the main repository's `.git/worktrees` and holds `commondir`.
    fn git_dir(&self, dir: &str) -> Option<String> {
        let own = self.join(dir, ".git");
        let meta = fs::symlink_metadata(&own).ok()?;
        if meta.is_dir() {
            return Some(own);
        }
        if !meta.is_file() {
            return None;
        }
        let mut buf = Vec::new();
        fs::File::open(&own).ok()?.take(MAX_GITDIR).read_to_end(&mut buf).ok()?;
        let text = String::from_utf8(buf).ok()?;
        let first = text.lines().next()?.trim();
        let named = first.strip_prefix("gitdir:")?.trim();
        if named.is_empty() || named.chars().any(|c| (c as u32) < 0x20) {
            return None;
        }
        // Git writes it with `/` on Windows too.
        let named = if self.win { named.replace('/', "\\") } else { named.to_string() };
        let target = if full(&named, self.win) { named } else { self.join(dir, &named) };
        if !fs::symlink_metadata(&target).map(|m| m.is_dir()).unwrap_or(false) {
            return None;
        }
        if fs::symlink_metadata(self.join(&target, "commondir")).is_ok() {
            return None;
        }
        if fs::symlink_metadata(self.join(&target, "HEAD")).is_err() {
            return None;
        }
        Some(target)
    }

    /// The folder of a repository's other worktree, from its
    /// `<git folder>/worktrees/<name>/gitdir`: one full path to that worktree's
    /// `.git` file. None for anything else.
    fn worktree_root(&self, file: &str) -> Option<String> {
        let meta = fs::symlink_metadata(file).ok()?;
        if !meta.is_file() {
            return None;
        }
        let mut buf = Vec::new();
        fs::File::open(file).ok()?.take(MAX_GITDIR).read_to_end(&mut buf).ok()?;
        let text = String::from_utf8(buf).ok()?;
        let first = text.lines().next()?.trim();
        // Git writes it with `/` on Windows too.
        let line = if self.win { first.replace('/', "\\") } else { first.to_string() };
        let tail = format!("{}.git", self.sep());
        if line.len() <= tail.len() || !line.is_char_boundary(line.len() - tail.len()) {
            return None;
        }
        let (root, end) = line.split_at(line.len() - tail.len());
        if !self.same(end, &tail) || !full(root, self.win) {
            return None;
        }
        Some(root.to_string())
    }

    /// The folders of a repository's other worktrees, by their names under
    /// `<git folder>/worktrees`, at most `MAX_WORKTREES`. The cap only limits
    /// where a session is placed: nothing else is read from these, so a cut
    /// here is no reason to call the reading partial.
    fn worktrees(&mut self, git_folder: &str) -> Vec<String> {
        let at = self.join(git_folder, "worktrees");
        let mut names: Vec<String> = self
            .entries(&at)
            .unwrap_or_default()
            .iter()
            .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
            .filter_map(|e| e.file_name().to_str().map(str::to_string))
            .collect();
        names.sort();
        let mut out = Vec::new();
        for name in &names {
            if out.len() >= MAX_WORKTREES {
                break;
            }
            let file = self.join(&self.join(&at, name), "gitdir");
            if let Some(root) = self.worktree_root(&file) {
                out.push(root);
            }
        }
        out
    }

    /// One project memory folder's entry; None where `<key>/memory` is not a plain folder.
    fn project(&mut self, root: &str, key: &str, home: &str) -> Option<Value> {
        let memory = self.join(&self.join(root, key), "memory");
        if !fs::symlink_metadata(&memory).map(|m| m.is_dir()).unwrap_or(false) {
            return None;
        }
        let list = self.entries(&memory).unwrap_or_default();
        let mut index: Option<Text> = None;
        let mut notes: Vec<(String, u64)> = Vec::new();
        for e in &list {
            let Ok(t) = e.file_type() else { continue };
            let Some(name) = e.file_name().to_str().map(str::to_string) else { continue };
            if t.is_file() && name == "MEMORY.md" {
                index = self.text_file(&self.join(&memory, &name));
            } else if t.is_file() && name.to_ascii_lowercase().ends_with(".md") {
                let bytes = e.metadata().map(|m| m.len()).unwrap_or(0);
                notes.push((name, bytes));
            }
        }
        let in_index = match &index {
            Some(ix) => notes.iter().filter(|(n, _)| named(&ix.text, n)).count() as u64,
            None => 0,
        };
        let note_bytes: u64 = notes.iter().map(|(_, b)| *b).sum();
        let (path, gone, known) = self.resolve(key);
        let mut members: Vec<(&str, Value)> = vec![
            ("key", Value::str(key)),
            ("path", Value::str(&self.shown(&path, home))),
            ("gone", Value::Bool(gone)),
        ];
        if known && !gone {
            let (claude, in_dot_claude) = match self.text_file(&self.join(&path, "CLAUDE.md")) {
                Some(own) => (Some(own), false),
                None => {
                    let inner = self.join(&self.join(&path, ".claude"), "CLAUDE.md");
                    let found = self.text_file(&inner);
                    let there = found.is_some();
                    (found, there)
                }
            };
            let agents = self.text_file(&self.join(&path, "AGENTS.md"));
            if let Some(c) = &claude {
                let mut size = vec![("lines", Value::uint(c.lines)), ("bytes", Value::uint(c.bytes))];
                if in_dot_claude {
                    size.push(("in_dot_claude", Value::Bool(true)));
                }
                members.push(("claude", Value::obj(size)));
            }
            if let Some(a) = &agents {
                let load = match &claude {
                    None => "only",
                    Some(c) if imports_agents(&c.text) => "imported",
                    Some(_) => "off",
                };
                members.push(("agents", Value::obj(vec![("lines", Value::uint(a.lines)), ("bytes", Value::uint(a.bytes)), ("load", Value::str(load))])));
            }
            if let Some(git_folder) = self.git_dir(&path) {
                members.push(("git", Value::Bool(true)));
                let found = self.worktrees(&git_folder);
                let trees: Vec<Value> = found.iter().map(|w| Value::str(&self.shown(w, home))).collect();
                if !trees.is_empty() {
                    members.push(("worktrees", Value::Arr(trees)));
                }
            }
        }
        if let Some(ix) = &index {
            members.push(("index", Self::size(ix)));
        }
        members.push(("notes", Value::uint(notes.len() as u64)));
        members.push(("in_index", Value::uint(in_index)));
        members.push(("note_bytes", Value::uint(note_bytes)));
        Some(Value::obj(members))
    }

    /// A path under the home folder written from `~`.
    fn shown(&self, path: &str, home: &str) -> String {
        if self.same(path, home) {
            return "~".to_string();
        }
        let head = format!("{home}{}", self.sep());
        if self.starts(path, &head) {
            return format!("~{}{}", self.sep(), &path[head.len()..]);
        }
        path.to_string()
    }
}

/// This machine's reading, within `MODE_LIMIT` from `start`.
pub fn read(place: Option<&Place>, start: Instant) -> Value {
    let win = place.map_or(cfg!(windows), |p| p.win);
    let mut r = Reader { win, deadline: start + MODE_LIMIT, truncated: false, resolve_reads: 0, listed: HashMap::new() };
    let sep = if win { "\\" } else { "/" };
    let Some(place) = place else {
        return Value::obj(vec![("v", Value::uint(LINE_VERSION)), ("sep", Value::str(sep)), ("global", Value::Null), ("projects", Value::Arr(Vec::new())), ("truncated", Value::Bool(false))]);
    };
    let claude_dir = r.join(&place.home, ".claude");
    let global = r.text_file(&r.join(&claude_dir, "CLAUDE.md")).map(|t| Reader::size(&t)).unwrap_or(Value::Null);
    let root = r.join(&claude_dir, "projects");
    let mut keys: Vec<String> = r
        .entries(&root)
        .unwrap_or_default()
        .iter()
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
        .filter_map(|e| e.file_name().to_str().map(str::to_string))
        .collect();
    keys.sort();
    if keys.len() > MAX_PROJECTS {
        r.truncated = true;
        keys.truncate(MAX_PROJECTS);
    }
    let mut projects = Vec::new();
    // The line's own room: its fields with no project, and a margin.
    let mut room = MAX_LINE_BYTES.saturating_sub(256 + global.to_json().len());
    for key in &keys {
        if r.late() {
            break;
        }
        let Some(p) = r.project(&root, key, &place.home) else { continue };
        let n = p.to_json().len() + 1;
        if n > room {
            r.truncated = true;
            break;
        }
        room -= n;
        projects.push(p);
    }
    Value::obj(vec![
        ("v", Value::uint(LINE_VERSION)),
        ("sep", Value::str(sep)),
        ("global", global),
        ("projects", Value::Arr(projects)),
        ("truncated", Value::Bool(r.truncated)),
    ])
}

/// The line, compact JSON.
pub fn line(v: &Value) -> String {
    v.to_json()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;
    use crate::test_folder::fresh;
    use std::path::{Path, PathBuf};

    fn put(p: &Path, text: &str) {
        fs::write(p, text).expect("a file");
    }

    fn place_at(home: &Path) -> Place {
        Place { home: home.to_str().expect("a Unicode path").trim_end_matches(|c| c == '/' || c == '\\').to_string(), win: cfg!(windows) }
    }

    /// A fresh folder for one test, by its long name: the keys are matched
    /// against the names on disk, and a Windows runner's temp folder can be
    /// given by its short (8.3) name.
    fn base(name: &str) -> PathBuf {
        let root = fresh(&std::env::temp_dir().join(format!("aicc-memory-{name}-{}", std::process::id())));
        let long = fs::canonicalize(&root).expect("its long name");
        let text = long.to_str().expect("a Unicode path");
        PathBuf::from(text.strip_prefix("\\\\?\\").unwrap_or(text))
    }

    #[test]
    fn enc_follows_the_app_rule() {
        assert_eq!(enc("C:\\code\\app_dev"), "C--code-app-dev");
        assert_eq!(enc("/home/you/.claude-worktrees/x"), "-home-you--claude-worktrees-x");
        assert_eq!(enc("a\u{1F600}b"), "a--b");
    }

    #[test]
    fn lines_count_a_last_line_without_an_end() {
        assert_eq!(line_count(""), 0);
        assert_eq!(line_count("a"), 1);
        assert_eq!(line_count("a\n"), 1);
        assert_eq!(line_count("a\nb"), 2);
    }

    #[test]
    fn named_takes_a_whole_name_only() {
        assert!(named("- [x](review-rules.md) the rules", "review-rules.md"));
        assert!(!named("see old-review-rules.md", "review-rules.md"));
        assert!(!named("nothing here", "a.md"));
    }

    #[test]
    fn imports_agents_reads_the_import_forms() {
        assert!(imports_agents("# Rules\n@AGENTS.md\n"));
        assert!(imports_agents("see (@./AGENTS.md)"));
        assert!(!imports_agents("read AGENTS.md by hand"));
        assert!(!imports_agents("@AGENTS.md.bak"));
        assert!(!imports_agents("mail@AGENTS.md"));
    }

    #[test]
    fn reads_counts_and_finds_the_project_folder() {
        let at = base("read");
        let home = fresh(&at.join("home"));
        let project = fresh(&at.join("code").join("app_dev"));
        put(&project.join("CLAUDE.md"), "# Rules\n@AGENTS.md\n");
        put(&project.join("AGENTS.md"), "one\ntwo\nthree\n");
        let place = place_at(&home);
        let key = enc(project.to_str().expect("a Unicode path"));
        let memory = fresh(&home.join(".claude").join("projects").join(&key).join("memory"));
        put(&home.join(".claude").join("CLAUDE.md"), "g1\ng2\n");
        put(&memory.join("MEMORY.md"), "- [a](alpha.md)\n");
        put(&memory.join("alpha.md"), "aaaa");
        put(&memory.join("beta.md"), "bb");
        let sub = fresh(&memory.join("archive"));
        put(&sub.join("one.md"), "1");
        // A key no folder answers to: left behind.
        let gone_key = enc(at.join("code").join("moved-away").to_str().expect("a Unicode path"));
        fresh(&home.join(".claude").join("projects").join(&gone_key).join("memory"));
        let v = read(Some(&place), Instant::now());
        let text = line(&v);
        assert!(!text.contains("alpha"), "no note name leaves the machine: {text}");
        let parsed = json::parse(text.as_bytes()).expect("JSON");
        assert_eq!(parsed.keys().expect("an object"), LINE_FIELDS.to_vec());
        assert_eq!(parsed.get("global").and_then(|g| g.get("lines")).and_then(Value::as_u64), Some(2));
        let projects = parsed.get("projects").and_then(Value::as_array).expect("projects");
        let found = projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(key.as_str())).expect("the project");
        assert_eq!(found.get("gone").and_then(Value::as_bool), Some(false));
        assert_eq!(found.get("notes").and_then(Value::as_u64), Some(2));
        assert_eq!(found.get("in_index").and_then(Value::as_u64), Some(1));
        assert_eq!(found.get("note_bytes").and_then(Value::as_u64), Some(6));
        assert_eq!(found.get("index").and_then(|i| i.get("lines")).and_then(Value::as_u64), Some(1));
        assert_eq!(found.get("claude").and_then(|i| i.get("lines")).and_then(Value::as_u64), Some(2));
        assert_eq!(found.get("agents").and_then(|i| i.get("load")).and_then(Value::as_str), Some("imported"));
        let left = projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(gone_key.as_str())).expect("the one left behind");
        assert_eq!(left.get("gone").and_then(Value::as_bool), Some(true));
        assert!(left.get("claude").is_none());
        let _ = fs::remove_dir_all(&at);
    }

    #[test]
    fn agents_beside_a_claude_md_that_does_not_import_it_is_off() {
        let at = base("off");
        let home = fresh(&at.join("home"));
        let project = fresh(&at.join("work"));
        put(&project.join("CLAUDE.md"), "# Rules\n");
        put(&project.join("AGENTS.md"), "x\n");
        let key = enc(project.to_str().expect("a Unicode path"));
        fresh(&home.join(".claude").join("projects").join(&key).join("memory"));
        let parsed = json::parse(line(&read(Some(&place_at(&home)), Instant::now())).as_bytes()).expect("JSON");
        let projects = parsed.get("projects").and_then(Value::as_array).expect("projects");
        let found = projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(key.as_str())).expect("the project");
        assert_eq!(found.get("agents").and_then(|i| i.get("load")).and_then(Value::as_str), Some("off"));
        assert!(found.get("index").is_none());
        let _ = fs::remove_dir_all(&at);
    }

    #[test]
    fn a_repository_names_its_worktrees_and_where_its_claude_md_is() {
        let at = base("git");
        let home = fresh(&at.join("home"));
        let repo = fresh(&at.join("src").join("repo"));
        fresh(&repo.join(".claude"));
        put(&repo.join(".claude").join("CLAUDE.md"), "inner\n");
        let wt = at.join("trees").join("feature");
        let wt_git = fresh(&repo.join(".git").join("worktrees").join("feature"));
        // Git writes the path with `/`, on Windows too.
        put(&wt_git.join("gitdir"), &format!("{}\n", wt.join(".git").to_str().expect("a Unicode path").replace('\\', "/")));
        let odd = fresh(&repo.join(".git").join("worktrees").join("odd"));
        put(&odd.join("gitdir"), "not a path\n");
        // A worktree's own folder: its .git is a file, so it is no repository of its own.
        let tree = fresh(&at.join("src").join("tree"));
        put(&tree.join(".git"), "gitdir: elsewhere\n");
        let key = enc(repo.to_str().expect("a Unicode path"));
        let tree_key = enc(tree.to_str().expect("a Unicode path"));
        fresh(&home.join(".claude").join("projects").join(&key).join("memory"));
        fresh(&home.join(".claude").join("projects").join(&tree_key).join("memory"));
        let parsed = json::parse(line(&read(Some(&place_at(&home)), Instant::now())).as_bytes()).expect("JSON");
        let projects = parsed.get("projects").and_then(Value::as_array).expect("projects");
        let found = projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(key.as_str())).expect("the repository");
        assert_eq!(found.get("git").and_then(Value::as_bool), Some(true));
        let trees: Vec<&str> = found.get("worktrees").and_then(Value::as_array).expect("its worktrees").iter().filter_map(Value::as_str).collect();
        assert_eq!(trees, vec![wt.to_str().expect("a Unicode path")]);
        assert_eq!(found.get("claude").and_then(|c| c.get("in_dot_claude")).and_then(Value::as_bool), Some(true));
        let other = projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(tree_key.as_str())).expect("the worktree");
        assert!(other.get("git").is_none());
        assert!(other.get("worktrees").is_none());
        assert!(other.get("claude").is_none());
        let _ = fs::remove_dir_all(&at);
    }

    fn project_of<'a>(projects: &'a [Value], key: &str) -> &'a Value {
        projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(key)).expect("the project")
    }

    /// A repository whose `.git/worktrees` holds `count` entries, each naming
    /// a worktree's folder under `trees`; its entry in the reading.
    fn repository_with_worktrees(name: &str, count: usize) -> (PathBuf, Value) {
        let at = base(name);
        let home = fresh(&at.join("home"));
        let repo = fresh(&at.join("src").join("repo"));
        for i in 0..count {
            let entry = fresh(&repo.join(".git").join("worktrees").join(format!("t{i:03}")));
            let tree = at.join("trees").join(format!("t{i:03}"));
            put(&entry.join("gitdir"), &format!("{}\n", tree.join(".git").to_str().expect("a Unicode path").replace('\\', "/")));
        }
        let key = enc(repo.to_str().expect("a Unicode path"));
        fresh(&home.join(".claude").join("projects").join(&key).join("memory"));
        let parsed = json::parse(line(&read(Some(&place_at(&home)), Instant::now())).as_bytes()).expect("JSON");
        let found = parsed.get("projects").and_then(Value::as_array).and_then(|all| all.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(key.as_str()))).expect("the repository").clone();
        assert_eq!(parsed.get("truncated").and_then(Value::as_bool), Some(false), "a repository's worktrees never make the reading partial");
        (at, found)
    }

    #[test]
    fn more_worktrees_than_the_old_cap_are_all_named_and_the_reading_is_whole() {
        let (at, found) = repository_with_worktrees("trees33", 33);
        assert_eq!(found.get("git").and_then(Value::as_bool), Some(true));
        assert_eq!(found.get("worktrees").and_then(Value::as_array).map(Vec::len), Some(33));
        let _ = fs::remove_dir_all(&at);
    }

    #[test]
    fn worktrees_past_the_cap_are_left_off_without_a_partial_reading() {
        let (at, found) = repository_with_worktrees("treesmax", MAX_WORKTREES + 5);
        assert_eq!(found.get("worktrees").and_then(Value::as_array).map(Vec::len), Some(MAX_WORKTREES));
        let _ = fs::remove_dir_all(&at);
    }

    #[test]
    fn a_submodule_is_a_repository_and_a_worktree_or_a_bare_folder_is_not() {
        let at = base("sub");
        let home = fresh(&at.join("home"));
        let outer = fresh(&at.join("src").join("outer"));
        // The submodule's git folder, in the outer repository's: HEAD and no
        // commondir. Its own worktree is named under it.
        let module = fresh(&outer.join(".git").join("modules").join("inner"));
        put(&module.join("HEAD"), "ref: refs/heads/main\n");
        let sub_tree = at.join("trees").join("inner-fix");
        let sub_entry = fresh(&module.join("worktrees").join("fix"));
        put(&sub_entry.join("gitdir"), &format!("{}\n", sub_tree.join(".git").to_str().expect("a Unicode path").replace('\\', "/")));
        // Its folder: a .git file naming that git folder, as git writes it.
        let inner = fresh(&outer.join("inner"));
        put(&inner.join(".git"), "gitdir: ../.git/modules/inner\n");
        // A worktree of the outer repository: its git folder holds commondir.
        let entry = fresh(&outer.join(".git").join("worktrees").join("feature"));
        put(&entry.join("HEAD"), "ref: refs/heads/feature\n");
        put(&entry.join("commondir"), "../..\n");
        let tree = fresh(&at.join("src").join("feature"));
        put(&tree.join(".git"), &format!("gitdir: {}\n", entry.to_str().expect("a Unicode path").replace('\\', "/")));
        // A .git file naming a folder that is no git folder (no HEAD).
        let hollow = fresh(&at.join("src").join("hollow"));
        fresh(&hollow.join("not-git"));
        put(&hollow.join(".git"), "gitdir: not-git\n");
        let keys: Vec<String> = [&outer, &inner, &tree, &hollow].iter().map(|p| enc(p.to_str().expect("a Unicode path"))).collect();
        for key in &keys {
            fresh(&home.join(".claude").join("projects").join(key).join("memory"));
        }
        let parsed = json::parse(line(&read(Some(&place_at(&home)), Instant::now())).as_bytes()).expect("JSON");
        let projects = parsed.get("projects").and_then(Value::as_array).expect("projects");
        assert_eq!(project_of(projects, &keys[0]).get("git").and_then(Value::as_bool), Some(true));
        let sub = project_of(projects, &keys[1]);
        assert_eq!(sub.get("git").and_then(Value::as_bool), Some(true));
        let sub_trees: Vec<&str> = sub.get("worktrees").and_then(Value::as_array).expect("its worktrees").iter().filter_map(Value::as_str).collect();
        assert_eq!(sub_trees, vec![sub_tree.to_str().expect("a Unicode path")]);
        for key in [&keys[2], &keys[3]] {
            assert!(project_of(projects, key).get("git").is_none());
            assert!(project_of(projects, key).get("worktrees").is_none());
        }
        let _ = fs::remove_dir_all(&at);
    }

    #[test]
    fn a_claude_md_in_the_project_folder_is_not_marked() {
        let at = base("own");
        let home = fresh(&at.join("home"));
        let project = fresh(&at.join("plain"));
        put(&project.join("CLAUDE.md"), "own\n");
        let key = enc(project.to_str().expect("a Unicode path"));
        fresh(&home.join(".claude").join("projects").join(&key).join("memory"));
        let parsed = json::parse(line(&read(Some(&place_at(&home)), Instant::now())).as_bytes()).expect("JSON");
        let projects = parsed.get("projects").and_then(Value::as_array).expect("projects");
        let found = projects.iter().find(|p| p.get("key").and_then(Value::as_str) == Some(key.as_str())).expect("the project");
        assert_eq!(found.get("claude").and_then(|c| c.keys()), Some(vec!["lines", "bytes"]));
        assert!(found.get("git").is_none());
        let _ = fs::remove_dir_all(&at);
    }

    #[test]
    fn no_home_reads_nothing() {
        let parsed = json::parse(line(&read(None, Instant::now())).as_bytes()).expect("JSON");
        assert_eq!(parsed.get("projects").and_then(Value::as_array).map(Vec::len), Some(0));
        assert_eq!(parsed.get("global"), Some(&Value::Null));
    }
}
