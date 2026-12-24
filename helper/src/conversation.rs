//! The conversation files of a session (capability `conversation`, from
//! helper 0.7.0; protocol section 15, "The conversation files").
//!
//! The launch may say which members of a hook event name a file of the
//! session's conversation (`term.launch`'s `conversation`: `named`, `beside`,
//! `firstLine`). With that word the holder keeps the paths its own session's
//! events name (`Files::note`), and a connection that acked `conversation`
//! beside `local` asks for them: `conversation.list` answers numbers, kinds,
//! sizes, change times and a conversation's own id, `conversation.read` the
//! bytes of one entry of the newest list. No path is sent in a request or
//! answered, and no error text holds one. The helper knows no assistant by
//! name: the word is all it is told.
//!
//! What can be listed: the files an event named (`.jsonl`, an absolute path
//! of plain parts); with `beside`, the `.jsonl` files of the folder of the
//! same name beside each, `MAX_DEPTH` levels down; with `firstLine`, the
//! `.jsonl` files of a named file's own folder whose first line names that
//! conversation. Each is a regular file of this user's own (on Windows its
//! owner is not read, as the field mode's is not), opened without following a
//! link, and the file opened must be the one looked at. No folder that is a
//! link or a junction is walked. The folders above a named file may be links
//! (an account folder's `projects`), so a read is bound to the very file
//! listed, by its volume and file id, whatever the names lead to by then.
//!
//! Nothing runs at rest, and nothing is kept without the word. One request at
//! a time runs, on a thread of its own that ends with it (`serve.rs`).

// The one call that reads a file's id on Windows.
#![allow(unsafe_code)]

use crate::frame;
use crate::json::{self, Value};
use crate::request::{keys_fit, request_id, Refusal, CODE_BAD_FIELD};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// The capability that allows the two requests.
pub const CAP: &str = "conversation";
/// The requests and their answers.
pub const LIST: &str = "conversation.list";
pub const LISTING: &str = "conversation.listing";
pub const READ: &str = "conversation.read";
pub const CHUNK: &str = "conversation.chunk";
/// The channel a read's bytes travel on, from the holder only.
pub const CHANNEL: u32 = 3;
/// The most entries a list holds.
pub const MAX_ENTRIES: usize = 512;
/// How many levels below a folder beside a named file are read.
pub const MAX_DEPTH: usize = 4;
/// The most directory entries one list looks at.
pub const MAX_WALKED: usize = 8192;
/// The most named files a holder keeps.
pub const MAX_NAMED: usize = 512;
/// The most listed files a holder remembers the number of.
pub const MAX_NUMBERED: usize = 2048;
/// The most bytes one read answers.
pub const MAX_READ: u64 = 1024 * 1024;
/// The longest first line read.
pub const MAX_FIRST_LINE: usize = 256 * 1024;
/// The longest path an event may name, in bytes.
const MAX_PATH: usize = 4096;
/// The largest whole number a message holds.
const MAX_NUMBER: u64 = 9_007_199_254_740_991;

/// A conversation's id: a UUID, 8-4-4-4-12 hex digits.
pub fn conversation_id(s: &str) -> bool {
    let parts: Vec<&str> = s.split('-').collect();
    parts.len() == 5 && parts.iter().zip([8, 4, 4, 4, 12]).all(|(p, n)| p.len() == n && p.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// `term.launch`'s `conversation`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Word {
    /// The members of a hook event that name a file; the first names the
    /// conversation's own.
    pub named: Vec<String>,
    /// The folder of the same name beside each named file counts.
    pub beside: bool,
    /// The files of a named file's folder whose first line names its
    /// conversation count.
    pub first_line: Option<FirstLine>,
}

/// Where a file's first line, a JSON object, names its conversation: the
/// `type` it must have, and the members that lead to the id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FirstLine {
    pub kind: String,
    pub id: Vec<String>,
}

/// A member's name the word may hold.
fn member_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
}

/// The word, or None where it breaks a rule: `named` of 1 to 4 names, none
/// twice; `beside` true or left out; `firstLine` `{type, id}` or left out,
/// `id` 1 to 4 names joined by dots.
pub fn parse_word(v: &Value) -> Option<Word> {
    if !keys_fit(v, &["named"], &["beside", "firstLine"]) {
        return None;
    }
    let items = v.get("named")?.as_array()?;
    if items.is_empty() || items.len() > 4 {
        return None;
    }
    let mut named: Vec<String> = Vec::new();
    for item in items {
        let name = item.as_str().filter(|s| member_name(s))?;
        if named.iter().any(|n| n == name) {
            return None;
        }
        named.push(name.to_string());
    }
    let beside = match v.get("beside") {
        None => false,
        Some(Value::Bool(true)) => true,
        Some(_) => return None,
    };
    let first_line = match v.get("firstLine") {
        None => None,
        Some(f) => Some(parse_first_line(f)?),
    };
    Some(Word { named, beside, first_line })
}

fn parse_first_line(v: &Value) -> Option<FirstLine> {
    if !keys_fit(v, &["type", "id"], &[]) {
        return None;
    }
    let kind = v.get("type")?.as_str().filter(|s| member_name(s))?;
    let parts: Vec<&str> = v.get("id")?.as_str()?.split('.').collect();
    if parts.len() > 4 || !parts.iter().all(|p| member_name(p)) {
        return None;
    }
    Some(FirstLine { kind: kind.to_string(), id: parts.into_iter().map(str::to_string).collect() })
}

/// `conversation.read`: its numbers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReadAsk {
    pub id: u64,
    pub gen: u64,
    pub n: u64,
    pub from: u64,
    pub max: u64,
}

/// Exactly `t`, `id`, `gen`, `n`, `from` and `max`, each once: an even id,
/// `gen` and `n` from 1, `from` from 0, `max` from 1 to `MAX_READ`.
pub fn parse_read(v: &Value) -> Result<ReadAsk, Refusal> {
    let id = match request_id(v) {
        Some(id) => id,
        None => return Err(Refusal { code: CODE_BAD_FIELD, re: None, text: "id must be an even whole number up to 2^53 - 1".to_string(), why: None }),
    };
    let bad = |text: &str| Err(Refusal { code: CODE_BAD_FIELD, re: Some(id), text: text.to_string(), why: None });
    if !keys_fit(v, &["t", "id", "gen", "n", "from", "max"], &[]) {
        return bad("a field is unknown, missing or given twice");
    }
    let number = |key: &str, least: u64, most: u64| v.get(key).and_then(Value::as_u64).filter(|n| (least..=most).contains(n));
    match (number("gen", 1, MAX_NUMBER), number("n", 1, MAX_NUMBER), number("from", 0, MAX_NUMBER), number("max", 1, MAX_READ)) {
        (Some(gen), Some(n), Some(from), Some(max)) => Ok(ReadAsk { id, gen, n, from, max }),
        _ => bad("gen and n are whole numbers from 1, from a whole number, max from 1 to 1048576"),
    }
}

/// The closing message of a read: `len` bytes went, the file is `size` long.
pub fn chunk_message(ask: &ReadAsk, len: u64, size: u64) -> Value {
    Value::obj(vec![
        ("t", Value::str(CHUNK)),
        ("re", Value::uint(ask.id)),
        ("gen", Value::uint(ask.gen)),
        ("n", Value::uint(ask.n)),
        ("from", Value::uint(ask.from)),
        ("len", Value::uint(len)),
        ("size", Value::uint(size.min(MAX_NUMBER))),
    ])
}

/// An absolute path of plain parts: no empty part, no `.` and no `..`.
pub fn plain_unix_path(s: &str) -> bool {
    s.strip_prefix('/').is_some_and(|rest| rest.split('/').all(|p| !p.is_empty() && p != "." && p != ".."))
}

/// A `\\?\` prefix dropped (a resolved path carries one).
pub(crate) fn verbatim_off(path: &str) -> &str {
    path.strip_prefix("\\\\?\\").unwrap_or(path)
}

/// A drive path of plain Windows names (`C:\a\b`), `/` read as `\` and a
/// leading `\\?\` taken off; None for anything else, a share and a device
/// among them.
pub fn plain_windows_path(s: &str) -> Option<String> {
    let s = verbatim_off(s).replace('/', "\\");
    let b = s.as_bytes();
    let drive = b.len() > 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && b[2] == b'\\';
    (drive && s[3..].split('\\').all(crate::field::plain_windows_name)).then_some(s)
}

#[cfg(unix)]
fn plain_path(s: &str) -> Option<PathBuf> {
    plain_unix_path(s).then(|| PathBuf::from(s))
}

#[cfg(not(unix))]
fn plain_path(s: &str) -> Option<PathBuf> {
    plain_windows_path(s).map(PathBuf::from)
}

/// The name ends in `.jsonl`, with something before it.
fn jsonl(name: &str) -> bool {
    let b = name.as_bytes();
    b.len() > 6 && b[b.len() - 6..].eq_ignore_ascii_case(b".jsonl")
}

/// The file an event's string names, when it may be one: a `.jsonl` file by
/// an absolute path of plain parts. Nothing is looked at.
fn named_path(s: &str) -> Option<PathBuf> {
    if s.len() > MAX_PATH || s.chars().any(char::is_control) || !jsonl(s) {
        return None;
    }
    plain_path(s)
}

/// What an entry is: the conversation's own file, an agent's, or one of the
/// folder beside.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Conversation,
    Agent,
    Beside,
}

impl Kind {
    pub fn word(self) -> &'static str {
        match self {
            Kind::Conversation => "conversation",
            Kind::Agent => "agent",
            Kind::Beside => "beside",
        }
    }
}

#[derive(Debug, Clone)]
struct Named {
    path: PathBuf,
    kind: Kind,
    id: Option<String>,
}

/// A file's volume and file id.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Identity(u64, u64);

struct Opened {
    file: File,
    identity: Identity,
    len: u64,
    time: u64,
}

fn modified_ms(md: &std::fs::Metadata) -> u64 {
    md.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| (d.as_millis() as u64).min(MAX_NUMBER))
}

/// The file at `path`, opened, and what it is: a regular file of user `me`'s
/// own, not a link, and the one looked at. No pipe or device is opened. The
/// one rule for opening a file a session names (`codex_status.rs` reads with
/// it too).
#[cfg(unix)]
pub(crate) fn open_own(path: &Path, me: u32) -> Option<(File, std::fs::Metadata)> {
    use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
    let seen = std::fs::symlink_metadata(path).ok()?;
    if !seen.file_type().is_file() || seen.uid() != me {
        return None;
    }
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_NOCTTY | libc::O_CLOEXEC)
        .open(path)
        .ok()?;
    let md = file.metadata().ok()?;
    (md.is_file() && (md.dev(), md.ino()) == (seen.dev(), seen.ino()) && md.uid() == me).then(|| (file, md))
}

/// The same on Windows: a regular file that is no reparse point, opened as
/// itself. Its owner is not read.
#[cfg(not(unix))]
pub(crate) fn open_own(path: &Path) -> Option<(File, std::fs::Metadata)> {
    use std::os::windows::fs::OpenOptionsExt;
    /// Open a reparse point itself, never what it leads to.
    const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    let seen = std::fs::symlink_metadata(path).ok()?;
    if !seen.is_file() || linked(&seen) {
        return None;
    }
    let file = std::fs::OpenOptions::new().read(true).custom_flags(OPEN_REPARSE_POINT).open(path).ok()?;
    let md = file.metadata().ok()?;
    (md.is_file() && !linked(&md)).then(|| (file, md))
}

/// The file at `path`, opened by `open_own`, with its identity.
#[cfg(unix)]
fn open_listed(path: &Path) -> Option<Opened> {
    use std::os::unix::fs::MetadataExt;
    let (file, md) = open_own(path, crate::store::euid())?;
    Some(Opened { identity: Identity(md.dev(), md.ino()), len: md.len(), time: modified_ms(&md), file })
}

#[cfg(not(unix))]
fn open_listed(path: &Path) -> Option<Opened> {
    let (file, md) = open_own(path)?;
    Some(Opened { identity: identity_of(&file)?, len: md.len(), time: modified_ms(&md), file })
}

/// A link, a junction and every other reparse point.
#[cfg(not(unix))]
pub(crate) fn linked(md: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    md.file_attributes() & 0x400 != 0
}

#[cfg(not(unix))]
fn identity_of(file: &File) -> Option<Identity> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::HANDLE;
    use windows_sys::Win32::Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION};
    // SAFETY: the handle is that of the file held open by `file` for the whole
    // call. The structure is plain numbers, zeroed before the call, which
    // writes within it, and it is read only after the call said it succeeded.
    let info = unsafe {
        let mut info: BY_HANDLE_FILE_INFORMATION = std::mem::zeroed();
        if GetFileInformationByHandle(file.as_raw_handle() as HANDLE, &mut info) == 0 {
            return None;
        }
        info
    };
    Some(Identity(u64::from(info.dwVolumeSerialNumber), (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow)))
}

/// A folder the walk may read: a folder of this user's own, not a link.
fn own_folder(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|md| md.is_dir() && own(&md))
}

#[cfg(unix)]
fn own(md: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    md.uid() == crate::store::euid()
}

#[cfg(not(unix))]
fn own(md: &std::fs::Metadata) -> bool {
    !linked(md)
}

/// What a list found, before it is numbered.
struct Found {
    path: PathBuf,
    kind: Kind,
    id: Option<String>,
    identity: Identity,
    len: u64,
    time: u64,
}

#[derive(Default)]
struct Collected {
    found: Vec<Found>,
    seen: HashSet<Identity>,
    walked: usize,
}

impl Collected {
    /// The file at `path`, when it may be listed and is not yet.
    fn add(&mut self, path: PathBuf, kind: Kind, id: Option<String>) {
        let Some(opened) = open_listed(&path) else { return };
        if self.seen.insert(opened.identity) {
            self.found.push(Found { path, kind, id, identity: opened.identity, len: opened.len, time: opened.time });
        }
    }

    /// One directory entry more; false once the list has looked at enough.
    fn step(&mut self) -> bool {
        self.walked += 1;
        self.walked <= MAX_WALKED
    }

    /// The `.jsonl` files of `folder` and of its folders, `MAX_DEPTH` levels
    /// down.
    fn walk(&mut self, folder: &Path, level: usize, id: &Option<String>) {
        if !own_folder(folder) {
            return;
        }
        let Ok(entries) = std::fs::read_dir(folder) else { return };
        for entry in entries.flatten() {
            if !self.step() {
                return;
            }
            let path = entry.path();
            let Ok(md) = std::fs::symlink_metadata(&path) else { continue };
            if md.is_dir() {
                if level < MAX_DEPTH {
                    self.walk(&path, level + 1, id);
                }
            } else if entry.file_name().to_str().is_some_and(jsonl) {
                self.add(path, Kind::Beside, id.clone());
            }
        }
    }
}

/// What a file's first line said, kept by its path while its id stays.
type Lines = HashMap<PathBuf, (Identity, Option<String>)>;

/// The conversation the file's first line names: None while no whole line is
/// there (asked again next time), Some(None) when it names none.
fn first_line_id(file: &mut File, first: &FirstLine) -> Option<Option<String>> {
    let mut line: Vec<u8> = Vec::new();
    let mut chunk = [0u8; 16 * 1024];
    loop {
        let got = file.read(&mut chunk).ok()?;
        if got == 0 {
            return None;
        }
        let end = chunk[..got].iter().position(|&b| b == b'\n');
        line.extend_from_slice(&chunk[..end.unwrap_or(got)]);
        if line.len() > MAX_FIRST_LINE {
            return Some(None);
        }
        if end.is_some() {
            return Some(named_conversation(&line, first));
        }
    }
}

fn named_conversation(line: &[u8], first: &FirstLine) -> Option<String> {
    let value = json::parse(line).ok()?;
    if value.get("type")?.as_str()? != first.kind {
        return None;
    }
    let mut at = &value;
    for part in &first.id {
        at = at.get(part)?;
    }
    at.as_str().filter(|s| conversation_id(s)).map(str::to_string)
}

/// What one list works on, taken out of `Files` so no lock is held while the
/// disk is read.
pub struct Walk {
    word: Option<Word>,
    named: Vec<Named>,
    lines: Lines,
}

/// What it found.
pub struct Walked {
    found: Vec<Found>,
    cut: bool,
    lines: Lines,
}

impl Walk {
    /// The named files, then those found beside them and by their first
    /// lines, newest first; `MAX_ENTRIES` in all.
    pub fn run(mut self) -> Walked {
        let mut all = Collected::default();
        let Some(word) = self.word.take() else { return Walked { found: Vec::new(), cut: false, lines: self.lines } };
        for n in &self.named {
            all.add(n.path.clone(), n.kind, n.id.clone());
        }
        let named = all.found.len();
        if word.beside {
            for n in &self.named {
                all.walk(&n.path.with_extension(""), 1, &n.id);
            }
        }
        if let Some(first) = &word.first_line {
            by_first_line(&mut all, first, &self.named, &mut self.lines);
        }
        all.found[named..].sort_by(|a, b| b.time.cmp(&a.time).then_with(|| a.path.cmp(&b.path)));
        let cut = all.found.len() > MAX_ENTRIES || all.walked > MAX_WALKED;
        all.found.truncate(MAX_ENTRIES);
        Walked { found: all.found, cut, lines: self.lines }
    }
}

/// The files of each named file's folder whose first line names a
/// conversation named there.
fn by_first_line(all: &mut Collected, first: &FirstLine, named: &[Named], lines: &mut Lines) {
    let mut folders: Vec<(&Path, HashSet<&str>)> = Vec::new();
    for n in named {
        let (Some(folder), Some(id)) = (n.path.parent(), n.id.as_deref()) else { continue };
        match folders.iter().position(|(f, _)| *f == folder) {
            Some(at) => {
                folders[at].1.insert(id);
            }
            None => folders.push((folder, HashSet::from([id]))),
        }
    }
    if lines.len() > MAX_WALKED {
        lines.clear();
    }
    for (folder, ids) in folders {
        let Ok(entries) = std::fs::read_dir(folder) else { continue };
        for entry in entries.flatten() {
            if !all.step() {
                return;
            }
            if !entry.file_name().to_str().is_some_and(jsonl) {
                continue;
            }
            let path = entry.path();
            let Some(mut opened) = open_listed(&path) else { continue };
            if all.seen.contains(&opened.identity) {
                continue;
            }
            let line = match lines.get(&path) {
                Some((identity, line)) if *identity == opened.identity => line.clone(),
                _ => match first_line_id(&mut opened.file, first) {
                    Some(line) => {
                        lines.insert(path.clone(), (opened.identity, line.clone()));
                        line
                    }
                    None => continue,
                },
            };
            let Some(id) = line.filter(|l| ids.contains(l.as_str())) else { continue };
            all.seen.insert(opened.identity);
            all.found.push(Found { path, kind: Kind::Agent, id: Some(id), identity: opened.identity, len: opened.len, time: opened.time });
        }
    }
}

/// A session's conversation files: the word its launch said, the files its
/// events named, and the newest list.
#[derive(Default)]
pub struct Files {
    word: Option<Word>,
    named: Vec<Named>,
    /// For the `MAX_NUMBERED` files listed last: the file a path was, its
    /// number, and the newest list it was in. A file that leaves a list and
    /// comes back has its number.
    numbers: HashMap<PathBuf, (Identity, u64, u64)>,
    listed: HashMap<u64, (PathBuf, Identity)>,
    lines: Lines,
    next: u64,
    gen: u64,
}

impl Files {
    /// A launch: what it said, and nothing named yet.
    pub fn start(&mut self, word: Option<Word>) {
        *self = Files { word, ..Files::default() };
    }

    /// One event of this session: the files it names are kept. With no word,
    /// nothing is read and nothing is kept.
    pub fn note(&mut self, payload: &Value) {
        let Some(word) = &self.word else { return };
        let agent = payload.get("agent_id").and_then(Value::as_str).is_some();
        let id = payload.get("session_id").and_then(Value::as_str).filter(|s| conversation_id(s)).map(str::to_string);
        let mut found: Vec<(PathBuf, Kind)> = Vec::new();
        for (i, member) in word.named.iter().enumerate() {
            if let Some(path) = payload.get(member).and_then(Value::as_str).and_then(named_path) {
                found.push((path, if i == 0 && !agent { Kind::Conversation } else { Kind::Agent }));
            }
        }
        for (path, kind) in found {
            self.keep(path, kind, id.clone());
        }
    }

    fn keep(&mut self, path: PathBuf, kind: Kind, id: Option<String>) {
        if let Some(named) = self.named.iter_mut().find(|n| n.path == path) {
            if kind == Kind::Conversation {
                named.kind = kind;
            }
            if id.is_some() {
                named.id = id;
            }
            return;
        }
        // Full: the oldest name that is not a conversation's own goes, and a
        // conversation's own only when nothing else is left.
        if self.named.len() >= MAX_NAMED {
            let oldest = self.named.iter().position(|n| n.kind != Kind::Conversation).unwrap_or(0);
            self.named.remove(oldest);
        }
        self.named.push(Named { path, kind, id });
    }

    /// What a list works on.
    pub fn begin(&mut self) -> Walk {
        Walk { word: self.word.clone(), named: self.named.clone(), lines: std::mem::take(&mut self.lines) }
    }

    /// The answer to the list `re`: a new generation of entries.
    pub fn finish(&mut self, walked: Walked, re: u64) -> Value {
        self.lines = walked.lines;
        self.gen += 1;
        self.listed.clear();
        let mut entries = Vec::with_capacity(walked.found.len());
        for f in walked.found {
            let n = match self.numbers.get(&f.path) {
                Some((identity, n, _)) if *identity == f.identity => *n,
                _ => {
                    self.next += 1;
                    self.next
                }
            };
            self.numbers.insert(f.path.clone(), (f.identity, n, self.gen));
            let mut members = vec![("n", Value::uint(n)), ("kind", Value::str(f.kind.word())), ("size", Value::uint(f.len.min(MAX_NUMBER))), ("time", Value::uint(f.time))];
            if let Some(id) = &f.id {
                members.push(("id", Value::str(id)));
            }
            entries.push(Value::obj(members));
            self.listed.insert(n, (f.path, f.identity));
        }
        self.forget_numbers();
        Value::obj(vec![("t", Value::str(LISTING)), ("re", Value::uint(re)), ("gen", Value::uint(self.gen)), ("cut", Value::Bool(walked.cut)), ("entries", Value::Arr(entries))])
    }

    /// Past `MAX_NUMBERED`, the numbers of the files listed longest ago go;
    /// the newest list's are never among them.
    fn forget_numbers(&mut self) {
        let over = self.numbers.len().saturating_sub(MAX_NUMBERED);
        if over == 0 {
            return;
        }
        let mut oldest: Vec<(u64, u64, PathBuf)> = self.numbers.iter().map(|(path, (_, n, gen))| (*gen, *n, path.clone())).collect();
        oldest.sort_unstable();
        for (_, _, path) in oldest.into_iter().take(over) {
            self.numbers.remove(&path);
        }
    }

    /// Entry `n` of the newest list, when `gen` is its generation.
    pub fn entry(&self, gen: u64, n: u64) -> Option<(PathBuf, Identity)> {
        if gen != self.gen {
            return None;
        }
        self.listed.get(&n).cloned()
    }
}

/// The listed file opened and its length now, when it is still that file.
pub fn open_entry(path: &Path, identity: Identity) -> Option<(File, u64)> {
    let opened = open_listed(path)?;
    (opened.identity == identity).then_some((opened.file, opened.len))
}

/// Hand `send` at most `max` bytes of `file` from `from`, a frame's worth at a
/// time from one buffer: how many went. None when the file could not be read
/// or a piece could not be sent.
pub fn send_from(file: &mut File, from: u64, max: u64, mut send: impl FnMut(&[u8]) -> bool) -> Option<u64> {
    file.seek(SeekFrom::Start(from)).ok()?;
    let mut buffer = vec![0u8; frame::MAX_RAW];
    let mut sent = 0u64;
    while sent < max {
        let want = (max - sent).min(buffer.len() as u64) as usize;
        let got = file.read(&mut buffer[..want]).ok()?;
        if got == 0 {
            break;
        }
        if !send(&buffer[..got]) {
            return None;
        }
        sent += got as u64;
    }
    Some(sent)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn value(text: &str) -> Value {
        json::parse(text.as_bytes()).expect("JSON")
    }

    #[test]
    fn a_word_is_read_and_one_that_breaks_a_rule_is_not() {
        let word = parse_word(&value("{\"named\":[\"transcript_path\"],\"beside\":true,\"firstLine\":{\"type\":\"session_meta\",\"id\":\"payload.session_id\"}}")).expect("a word");
        assert_eq!(word.named, vec!["transcript_path"]);
        assert!(word.beside);
        assert_eq!(word.first_line, Some(FirstLine { kind: "session_meta".to_string(), id: vec!["payload".to_string(), "session_id".to_string()] }));
        for bad in ["true", "{}", "{\"named\":[]}", "{\"named\":[\"a\",\"a\"]}", "{\"named\":[\"A\"]}", "{\"named\":[\"a\"],\"beside\":false}", "{\"named\":[\"a\"],\"firstLine\":{\"type\":\"x\"}}"] {
            assert_eq!(parse_word(&value(bad)), None, "{bad}");
        }
    }

    #[test]
    fn only_plain_absolute_jsonl_paths_are_names() {
        assert!(plain_unix_path("/a/b.jsonl"));
        for bad in ["a/b.jsonl", "/a//b.jsonl", "/a/../b.jsonl", "/a/./b.jsonl", "/"] {
            assert!(!plain_unix_path(bad), "{bad}");
        }
        assert_eq!(plain_windows_path("C:/a/b.jsonl"), Some("C:\\a\\b.jsonl".to_string()));
        assert_eq!(plain_windows_path("\\\\?\\C:\\a\\b.jsonl"), Some("C:\\a\\b.jsonl".to_string()));
        for bad in ["\\\\host\\share\\b.jsonl", "\\\\.\\pipe\\b.jsonl", "\\\\?\\UNC\\host\\b.jsonl", "a\\b.jsonl", "C:\\a\\NUL.jsonl", "C:\\a\\..\\b.jsonl", "C:b.jsonl"] {
            assert_eq!(plain_windows_path(bad), None, "{bad}");
        }
        assert!(jsonl("a.JSONL"));
        for bad in [".jsonl", "a.json", "a.jsonl.txt"] {
            assert!(!jsonl(bad), "{bad}");
        }
    }

    #[test]
    fn the_limits_are_the_documented_ones() {
        assert_eq!((MAX_ENTRIES, MAX_DEPTH, MAX_WALKED, MAX_NAMED, MAX_NUMBERED), (512, 4, 8192, 512, 2048));
        assert_eq!((MAX_READ, MAX_FIRST_LINE, CHANNEL), (1024 * 1024, 256 * 1024, 3));
    }

    #[test]
    fn nothing_is_kept_without_the_word_and_a_conversation_goes_only_when_nothing_else_is_left() {
        let mut files = Files::default();
        // An event naming `path`, of the session itself or of one of its agents.
        let event = |path: &str, agent: bool| {
            let agent = if agent { ",\"agent_id\":\"a1\"" } else { "" };
            value(&format!("{{\"session_id\":\"0b7c5f1e-6a3d-4c8e-9f21-5d4e3c2b1a00\",\"transcript_path\":\"{path}\"{agent}}}"))
        };
        let path = |i: usize| if cfg!(unix) { format!("/a/{i}.jsonl") } else { format!("C:/a/{i}.jsonl") };
        let named = |files: &Files, i: usize| files.named.iter().find(|n| n.path == named_path(&path(i)).expect("a path")).map(|n| n.kind);
        files.note(&event(&path(0), false));
        assert!(files.named.is_empty());
        files.start(parse_word(&value("{\"named\":[\"transcript_path\"]}")));
        // A conversation's own file, then agents' past the bound: theirs go,
        // oldest first, and an agent's event naming it again leaves its kind.
        files.note(&event(&path(0), false));
        for i in 1..MAX_NAMED + 2 {
            files.note(&event(&path(i), true));
        }
        files.note(&event(&path(0), true));
        assert_eq!(files.named.len(), MAX_NAMED);
        assert_eq!([named(&files, 0), named(&files, 1), named(&files, 2)], [Some(Kind::Conversation), None, None]);
        assert_eq!(named(&files, 3), Some(Kind::Agent));
        // Conversations only: the oldest of them goes.
        files.start(parse_word(&value("{\"named\":[\"transcript_path\"]}")));
        for i in 0..MAX_NAMED + 2 {
            files.note(&event(&path(i), false));
        }
        assert_eq!(files.named.len(), MAX_NAMED);
        assert_eq!(files.named[0].path, named_path(&path(2)).expect("a path"));
    }

    #[test]
    fn the_numbers_of_the_files_listed_last_are_kept_and_no_more() {
        let found = |i: u64| Found { path: PathBuf::from(format!("{i}")), kind: Kind::Beside, id: None, identity: Identity(0, i), len: 0, time: 0 };
        let mut files = Files::default();
        // The number each file of a list of `at` has.
        let mut list = |at: std::ops::Range<u64>| {
            files.finish(Walked { found: at.clone().map(&found).collect(), cut: false, lines: Lines::new() }, 2);
            assert!(files.numbers.len() <= MAX_NUMBERED, "{} numbers", files.numbers.len());
            at.map(|i| files.numbers[&PathBuf::from(format!("{i}"))].1).collect::<Vec<u64>>()
        };
        let firsts: Vec<Vec<u64>> = (0..4).map(|batch| list(batch * 512..(batch + 1) * 512)).collect();
        // 2048 files: each has its number still.
        assert_eq!(list(0..512), firsts[0]);
        // 512 more: the batch listed longest ago (the second) is forgotten,
        // the one listed again is not.
        list(2048..2560);
        assert_eq!(list(0..512), firsts[0]);
        assert_eq!(list(1536..2048), firsts[3]);
        assert!(list(512..1024).iter().zip(&firsts[1]).all(|(new, old)| new > old), "forgotten files are numbered anew");
    }
}
