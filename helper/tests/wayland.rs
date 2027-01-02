//! The holder's private Wayland data-control socket (capability `wayland`,
//! from 2.1.3-beta.25, Linux only; ADR-032 R4; docs/remote/helper-protocol.md
//! section 15): the server by itself, with a test client that speaks the
//! wire protocol as arboard's Wayland reader does (registry, a round trip,
//! the seat and a data-control manager bound, a data device, a round trip,
//! then a `receive` of `image/png` into a pipe and one more round trip), and
//! the server behind a holder started with `hold --detach`, as a launch that
//! asks for it gets it.
//!
//! Each refusal has its test: another user's connection, a second client
//! while the first holds on, an over-long message, string, object count,
//! descriptor count or picture, a malformed request, an idle client, a busy
//! client past its lifetime, a client that never reads its events and a
//! reader that never reads the picture. A session folder too deep for a
//! socket's address has its tests too: the socket is reached by a short
//! link in the run folder.
#![cfg(target_os = "linux")]
#![allow(unsafe_code)]

use aicc_helper::client::Client;
use aicc_helper::frame::{Body, Frame};
use aicc_helper::hello;
use aicc_helper::json::Value;
use aicc_helper::paste::{self, Sha256};
use aicc_helper::pids;
use aicc_helper::store::Record;
use aicc_helper::wayland::{self, Endpoint, Server, Unavailable};
use std::ffi::CString;
use std::fs;
use std::io::{self, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
const FAKE: &str = env!("CARGO_BIN_EXE_aicc-fake-cli");
const WAIT: Duration = Duration::from_secs(20);
const DISPLAY: u32 = 1;
const EXT: &str = "ext_data_control_manager_v1";
const WLR: &str = "zwlr_data_control_manager_v1";

/// A picture's bytes as the stand-in reads them: PNG's signature, then
/// `n` more bytes, not all alike.
fn png(n: usize) -> Vec<u8> {
    let mut b = b"\x89PNG\r\n\x1a\n".to_vec();
    b.extend((0..n).map(|i| (i.wrapping_mul(31) + 7) as u8));
    b
}

// ── a folder of the test's own ────────────────────────────────────────────

/// A new, empty folder, 0700, removed when dropped: the device folder of a
/// store `store` in it, so a session's folder is `sessions/<sid>` in it.
struct Folder(PathBuf);

impl Folder {
    fn new(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("aicc-wl-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("a folder");
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).expect("the folder's mode");
        Folder(dir)
    }

    fn store(&self) -> String {
        self.0.join("store").to_string_lossy().into_owned()
    }

    fn session(&self, sid: &str) -> PathBuf {
        self.0.join("sessions").join(sid)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// A server on a new socket in `folder`'s session `sid`, serving `picture`.
fn serve(folder: &Folder, sid: &str, picture: Option<Vec<u8>>) -> Arc<Endpoint> {
    let endpoint = Arc::new(Endpoint::open(&folder.session(sid)).expect("the socket"));
    Server::start(Arc::clone(&endpoint), Box::new(move || picture.clone())).expect("the server");
    endpoint
}

/// A session id of this test run's own, so that its short name in the
/// user's run folder is no other run's.
fn own_sid(name: &str) -> String {
    format!("wl-{name}-{}", std::process::id())
}

/// The short name a session `sid` too deep for a socket's address is given
/// in the user's run folder; a link there is removed when this is dropped.
struct RunLink(PathBuf);

impl RunLink {
    fn of(sid: &str) -> RunLink {
        RunLink(aicc_helper::transport::run_dir().join(format!("{}{sid}", wayland::LINK_PREFIX)))
    }
}

impl Drop for RunLink {
    fn drop(&mut self) {
        if fs::symlink_metadata(&self.0).map_or(false, |md| md.file_type().is_symlink()) {
            let _ = fs::remove_file(&self.0);
        }
    }
}

/// Set a link's own times far in the past, as a link nobody used for years.
fn age(link: &Path) {
    let c = CString::new(link.as_os_str().as_bytes()).expect("a path");
    let old = libc::timespec { tv_sec: 1_000_000_000, tv_nsec: 0 };
    let times = [old, old];
    assert_eq!(unsafe { libc::utimensat(libc::AT_FDCWD, c.as_ptr(), times.as_ptr(), libc::AT_SYMLINK_NOFOLLOW) }, 0, "age the link");
}

/// True when the link's own time is within the last minute.
fn used_lately(link: &Path) -> bool {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("the time").as_secs() as i64;
    fs::symlink_metadata(link).map_or(false, |md| now - md.mtime() < 60)
}

// ── a test client that speaks the wire protocol ───────────────────────────

/// One argument of a request.
enum A<'a> {
    U(u32),
    S(&'a str),
}

/// One request as its bytes: object, then size and opcode, then arguments.
fn encode(object: u32, opcode: u32, args: &[A]) -> Vec<u8> {
    let mut body: Vec<u8> = Vec::new();
    for a in args {
        match a {
            A::U(n) => body.extend_from_slice(&n.to_ne_bytes()),
            A::S(s) => {
                let len = s.len() + 1;
                body.extend_from_slice(&(len as u32).to_ne_bytes());
                body.extend_from_slice(s.as_bytes());
                body.resize(body.len() + 1 + ((4 - len % 4) % 4), 0);
            }
        }
    }
    let mut out = object.to_ne_bytes().to_vec();
    out.extend_from_slice(&((((8 + body.len()) as u32) << 16) | opcode).to_ne_bytes());
    out.extend_from_slice(&body);
    out
}

/// One event: its object, opcode and the bytes of its arguments.
#[derive(Debug, Clone)]
struct Ev {
    obj: u32,
    op: u32,
    body: Vec<u8>,
}

impl Ev {
    fn word(&self, n: usize) -> u32 {
        u32::from_ne_bytes(self.body[n * 4..n * 4 + 4].try_into().expect("four bytes"))
    }

    /// The string at byte `at`.
    fn string_at(&self, at: usize) -> String {
        let len = u32::from_ne_bytes(self.body[at..at + 4].try_into().expect("four bytes")) as usize;
        String::from_utf8(self.body[at + 4..at + 3 + len].to_vec()).expect("UTF-8")
    }

    /// A `wl_registry.global`: name, interface, version.
    fn global(&self) -> (u32, String, u32) {
        let len = u32::from_ne_bytes(self.body[4..8].try_into().expect("four bytes")) as usize;
        let at = 8 + ((len + 3) & !3);
        (self.word(0), self.string_at(4), u32::from_ne_bytes(self.body[at..at + 4].try_into().expect("four bytes")))
    }
}

struct Wl {
    s: UnixStream,
    inbox: Vec<u8>,
    next: u32,
    ended: bool,
}

impl Wl {
    fn connect(path: &Path) -> Wl {
        let s = UnixStream::connect(path).expect("connect to the socket");
        s.set_write_timeout(Some(Duration::from_secs(5))).expect("a write timeout");
        Wl { s, inbox: Vec::new(), next: 2, ended: false }
    }

    fn id(&mut self) -> u32 {
        let id = self.next;
        self.next += 1;
        id
    }

    fn send(&mut self, object: u32, opcode: u32, args: &[A]) -> io::Result<()> {
        self.s.write_all(&encode(object, opcode, args))
    }

    /// `bytes` in one message with `fds` passed beside them.
    fn send_fds(&mut self, bytes: &[u8], fds: &[RawFd]) -> io::Result<()> {
        let mut control = [0u64; 32];
        let size = std::mem::size_of_val(fds);
        let mut iov = libc::iovec { iov_base: bytes.as_ptr() as *mut libc::c_void, iov_len: bytes.len() };
        let mut msg: libc::msghdr = unsafe { std::mem::zeroed() };
        msg.msg_iov = &mut iov;
        msg.msg_iovlen = 1;
        msg.msg_control = control.as_mut_ptr().cast();
        msg.msg_controllen = unsafe { libc::CMSG_SPACE(size as libc::c_uint) } as _;
        unsafe {
            let c = libc::CMSG_FIRSTHDR(&msg);
            (*c).cmsg_level = libc::SOL_SOCKET;
            (*c).cmsg_type = libc::SCM_RIGHTS;
            (*c).cmsg_len = libc::CMSG_LEN(size as libc::c_uint) as _;
            let data = libc::CMSG_DATA(c) as *mut libc::c_int;
            for (i, fd) in fds.iter().enumerate() {
                std::ptr::write_unaligned(data.add(i), *fd);
            }
        }
        let n = unsafe { libc::sendmsg(self.s.as_raw_fd(), &msg, libc::MSG_NOSIGNAL) };
        if n < 0 {
            return Err(io::Error::last_os_error());
        }
        assert_eq!(n as usize, bytes.len(), "a short send");
        Ok(())
    }

    /// The next event within `wait`; None at the end of the stream (then
    /// `ended`) or when none came.
    fn next_event(&mut self, wait: Duration) -> Option<Ev> {
        let until = Instant::now() + wait;
        loop {
            if self.inbox.len() >= 8 {
                let size = (u32::from_ne_bytes(self.inbox[4..8].try_into().expect("four")) >> 16) as usize;
                if self.inbox.len() >= size {
                    let obj = u32::from_ne_bytes(self.inbox[0..4].try_into().expect("four"));
                    let op = u32::from_ne_bytes(self.inbox[4..8].try_into().expect("four")) & 0xffff;
                    let body = self.inbox[8..size].to_vec();
                    self.inbox.drain(..size);
                    return Some(Ev { obj, op, body });
                }
            }
            if self.ended {
                return None;
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return None;
            }
            self.s.set_read_timeout(Some(left)).expect("a read timeout");
            let mut buf = [0u8; 4096];
            match io::Read::read(&mut self.s, &mut buf) {
                Ok(0) => self.ended = true,
                Ok(n) => self.inbox.extend_from_slice(&buf[..n]),
                Err(e) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => return None,
                Err(_) => self.ended = true,
            }
        }
    }

    /// `wl_display.sync`: true when its `done` came, false when the
    /// connection ended first.
    fn try_roundtrip(&mut self) -> bool {
        let callback = self.id();
        if self.send(DISPLAY, 0, &[A::U(callback)]).is_err() {
            self.ended = true;
            return false;
        }
        loop {
            match self.next_event(WAIT) {
                Some(ev) if ev.obj == callback && ev.op == 0 => return true,
                Some(_) => {}
                None => return false,
            }
        }
    }

    /// `wl_display.sync`, and every event before its `done`.
    fn roundtrip(&mut self) -> Vec<Ev> {
        let callback = self.id();
        self.send(DISPLAY, 0, &[A::U(callback)]).expect("send sync");
        let mut got = Vec::new();
        loop {
            match self.next_event(WAIT) {
                Some(ev) if ev.obj == callback && ev.op == 0 => return got,
                Some(ev) => got.push(ev),
                None => panic!("no done for the sync (the end: {}); got {got:?}", self.ended),
            }
        }
    }

    /// The registry, and the globals it named: name, interface, version.
    fn registry(&mut self) -> (u32, Vec<(u32, String, u32)>) {
        let reg = self.id();
        self.send(DISPLAY, 1, &[A::U(reg)]).expect("send get_registry");
        let globals = self.roundtrip().iter().filter(|e| e.obj == reg && e.op == 0).map(Ev::global).collect();
        (reg, globals)
    }

    fn bind(&mut self, reg: u32, name: u32, interface: &str, version: u32) -> u32 {
        let id = self.id();
        self.send(reg, 0, &[A::U(name), A::S(interface), A::U(version), A::U(id)]).expect("send bind");
        id
    }

    /// The protocol error the server ends the connection with, as (object,
    /// code), once the connection has ended; None when it sent none.
    fn error_and_end(&mut self) -> Option<(u32, u32)> {
        let mut error = None;
        while let Some(ev) = self.next_event(WAIT) {
            if ev.obj == DISPLAY && ev.op == 0 {
                error = Some((ev.word(0), ev.word(1)));
            }
        }
        assert!(self.ended, "the server did not end the connection");
        error
    }
}

/// A new pipe: its read end and its write end.
fn pipe() -> (OwnedFd, OwnedFd) {
    let mut fds = [0 as libc::c_int; 2];
    assert_eq!(unsafe { libc::pipe2(fds.as_mut_ptr(), libc::O_CLOEXEC) }, 0, "a pipe");
    unsafe { (OwnedFd::from_raw_fd(fds[0]), OwnedFd::from_raw_fd(fds[1])) }
}

/// Everything `fd` gives until its end, within `wait`; None when its end did
/// not come in time.
fn read_all_within(fd: &OwnedFd, wait: Duration) -> Option<Vec<u8>> {
    let until = Instant::now() + wait;
    let mut out = Vec::new();
    let mut buf = vec![0u8; 65536];
    loop {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return None;
        }
        let mut p = libc::pollfd { fd: fd.as_raw_fd(), events: libc::POLLIN, revents: 0 };
        if unsafe { libc::poll(&mut p, 1, left.as_millis().clamp(1, 60_000) as libc::c_int) } <= 0 {
            continue;
        }
        let n = unsafe { libc::read(fd.as_raw_fd(), buf.as_mut_ptr().cast(), buf.len()) };
        if n == 0 {
            return Some(out);
        }
        if n > 0 {
            out.extend_from_slice(&buf[..n as usize]);
        }
    }
}

/// What the device's selection is, from the events after `get_data_device`:
/// the offer and the types it named, or None for an empty selection; and
/// whether an (empty) primary selection came.
fn selection(evs: &[Ev], device: u32) -> (Option<(u32, Vec<String>)>, bool) {
    let primary = evs.iter().any(|e| e.obj == device && e.op == 3 && e.word(0) == 0);
    let chosen = evs.iter().find(|e| e.obj == device && e.op == 1).expect("a selection event").word(0);
    if chosen == 0 {
        assert!(!evs.iter().any(|e| e.obj == device && e.op == 0), "an offer came for an empty selection");
        return (None, primary);
    }
    assert!(evs.iter().any(|e| e.obj == device && e.op == 0 && e.word(0) == chosen), "the selection names an offer never introduced");
    let types = evs.iter().filter(|e| e.obj == chosen && e.op == 0).map(|e| e.string_at(0)).collect();
    (Some((chosen, types)), primary)
}

/// A paste as arboard's reader makes it through `manager` (`EXT` at version
/// 1, or `WLR` at `version`): the bytes a `receive` of `asked` gets, or None
/// when the selection holds no picture. Asserts the selection's shape.
fn paste_as(path: &Path, manager: &str, version: u32, asked: &str) -> Option<Vec<u8>> {
    let mut wl = Wl::connect(path);
    let (reg, globals) = wl.registry();
    let name = globals.iter().find(|g| g.1 == manager).expect("the manager's global").0;
    let seat = wl.bind(reg, 1, "wl_seat", 2);
    let m = wl.bind(reg, name, manager, version);
    let evs = wl.roundtrip();
    assert!(evs.iter().any(|e| e.obj == seat && e.op == 0 && e.word(0) == 0), "the seat named no capabilities");
    assert!(evs.iter().any(|e| e.obj == seat && e.op == 1 && e.string_at(0) == "seat0"), "the seat has no name");
    let device = wl.id();
    wl.send(m, 1, &[A::U(device), A::U(seat)]).expect("send get_data_device");
    let evs = wl.roundtrip();
    let (offer, primary) = selection(&evs, device);
    assert_eq!(primary, manager == EXT || version >= 2, "the primary selection with {manager} version {version}");
    let (offer, types) = offer?;
    assert_eq!(types, vec![wayland::PNG.to_string()], "the offer's types");
    let (read, write) = pipe();
    wl.send_fds(&encode(offer, 0, &[A::S(asked)]), &[write.as_raw_fd()]).expect("send receive");
    drop(write);
    wl.roundtrip();
    drop(wl);
    Some(read_all_within(&read, WAIT).expect("the picture's end never came"))
}

fn paste(path: &Path) -> Option<Vec<u8>> {
    paste_as(path, EXT, 1, wayland::PNG)
}

// ── the server by itself ──────────────────────────────────────────────────

#[test]
fn the_socket_offers_a_seat_and_both_managers_and_serves_the_picture_to_a_receive_of_png() {
    let folder = Folder::new("serve");
    let picture = png(300_000);
    let endpoint = serve(&folder, "wl-serve-01", Some(picture.clone()));
    let mut wl = Wl::connect(endpoint.path());
    let (_, globals) = wl.registry();
    assert_eq!(globals, vec![(1, "wl_seat".to_string(), 7), (2, EXT.to_string(), 1), (3, WLR.to_string(), 2)], "no compositor, nothing else");
    drop(wl);
    assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]), "by the ext manager");
    assert_eq!(paste_as(endpoint.path(), WLR, 2, wayland::PNG).as_deref(), Some(&picture[..]), "by the zwlr manager, version 2");
    assert_eq!(paste_as(endpoint.path(), WLR, 1, wayland::PNG).as_deref(), Some(&picture[..]), "by the zwlr manager, version 1");
    // Another type of the same offer: its pipe ends with nothing in it.
    assert_eq!(paste_as(endpoint.path(), EXT, 1, "text/plain;charset=utf-8"), Some(Vec::new()));
}

#[test]
fn back_to_back_connections_are_each_served_as_codexs_three_per_paste_are() {
    let folder = Folder::new("turns");
    let picture = png(4096);
    let endpoint = serve(&folder, "wl-turns-01", Some(picture.clone()));
    for n in 0..6 {
        assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]), "paste {n}");
    }
}

#[test]
fn with_no_picture_or_one_over_20_mib_or_an_empty_one_the_selection_is_empty() {
    let folder = Folder::new("none");
    let none = serve(&folder, "wl-none-01", None);
    assert_eq!(paste(none.path()), None);
    let over = serve(&folder, "wl-none-02", Some(vec![0x89; wayland::MAX_PICTURE + 1]));
    assert_eq!(paste(over.path()), None, "a picture over 20 MiB was offered");
    let empty = serve(&folder, "wl-none-03", Some(Vec::new()));
    assert_eq!(paste(empty.path()), None, "an empty picture was offered");
    let largest = serve(&folder, "wl-none-04", Some(vec![7; wayland::MAX_PICTURE]));
    assert_eq!(paste(largest.path()).map(|b| b.len()), Some(wayland::MAX_PICTURE), "the largest picture");
}

#[test]
fn a_copy_is_cancelled_at_once_and_the_selection_stays_the_picture() {
    let folder = Folder::new("copy");
    let picture = png(64);
    let endpoint = serve(&folder, "wl-copy-01", Some(picture.clone()));
    let mut wl = Wl::connect(endpoint.path());
    let (reg, _) = wl.registry();
    let seat = wl.bind(reg, 1, "wl_seat", 2);
    let m = wl.bind(reg, 2, EXT, 1);
    let device = wl.id();
    wl.send(m, 1, &[A::U(device), A::U(seat)]).expect("get_data_device");
    wl.roundtrip();
    let source = wl.id();
    wl.send(m, 0, &[A::U(source)]).expect("create_data_source");
    wl.send(source, 0, &[A::S("text/plain")]).expect("offer");
    wl.send(device, 0, &[A::U(source)]).expect("set_selection");
    let evs = wl.roundtrip();
    assert!(evs.iter().any(|e| e.obj == source && e.op == 1), "the source was not cancelled: {evs:?}");
    assert!(!evs.iter().any(|e| e.obj == source && e.op == 0), "the server asked the copy for its content");
    assert!(!evs.iter().any(|e| e.obj == device && e.op == 1), "the selection changed");
    // A new device still finds the session's picture.
    let again = wl.id();
    wl.send(m, 1, &[A::U(again), A::U(seat)]).expect("get_data_device");
    let (offer, _) = selection(&wl.roundtrip(), again);
    assert!(offer.is_some(), "the picture is gone after a copy");
    // A source is set once; an offer after it is refused too.
    wl.send(device, 0, &[A::U(source)]).expect("set_selection again");
    assert_eq!(wl.error_and_end(), Some((device, wayland::DEVICE_USED_SOURCE)));
    assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]), "the next client after a refusal");
}

fn refuse_every_peer(_uid: u32) -> bool {
    false
}

#[test]
fn another_users_connection_is_closed_before_a_byte() {
    let folder = Folder::new("peer");
    let endpoint = Arc::new(Endpoint::open(&folder.session("wl-peer-01")).expect("the socket"));
    Server::start_checking(Arc::clone(&endpoint), Box::new(|| Some(png(16))), refuse_every_peer).expect("the server");
    let mut wl = Wl::connect(endpoint.path());
    let reg = wl.id();
    let _ = wl.send(DISPLAY, 1, &[A::U(reg)]);
    let _ = wl.send(DISPLAY, 0, &[A::U(reg + 1)]);
    assert!(wl.next_event(WAIT).is_none() && wl.ended, "a refused peer read an event");
}

#[test]
fn a_second_client_waits_for_the_first_and_is_closed_unread_if_it_holds_on() {
    let folder = Folder::new("second");
    let picture = png(32);
    let endpoint = serve(&folder, "wl-second-01", Some(picture.clone()));
    let mut first = Wl::connect(endpoint.path());
    first.registry();
    // The first holds on, busy (a round trip every 300 ms, well inside its
    // idle time), for longer than a second client waits.
    let busy_for = wayland::SECOND_CLIENT_WAIT + Duration::from_secs(1);
    let keep = std::thread::spawn(move || {
        let until = Instant::now() + busy_for;
        while Instant::now() < until {
            first.roundtrip();
            std::thread::sleep(Duration::from_millis(300));
        }
        first
    });
    std::thread::sleep(Duration::from_millis(100));
    let started = Instant::now();
    let mut second = Wl::connect(endpoint.path());
    let reg = second.id();
    let _ = second.send(DISPLAY, 1, &[A::U(reg)]);
    assert!(second.next_event(WAIT).is_none() && second.ended, "a second client was served while the first held on");
    let waited = started.elapsed();
    assert!(waited >= wayland::SECOND_CLIENT_WAIT - Duration::from_millis(200), "refused before its wait: {waited:?}");
    // The first is still served, and once it lets go the next is at once.
    let mut first = keep.join().expect("the first client's thread");
    first.registry();
    drop(first);
    let started = Instant::now();
    assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]));
    assert!(started.elapsed() < wayland::SECOND_CLIENT_WAIT, "the next client waited for a turn that was free");
}

#[test]
fn an_idle_client_is_closed_and_the_next_is_served() {
    let folder = Folder::new("idle");
    let picture = png(32);
    let endpoint = serve(&folder, "wl-idle-01", Some(picture.clone()));
    let started = Instant::now();
    let mut idle = Wl::connect(endpoint.path());
    assert!(idle.next_event(WAIT).is_none() && idle.ended, "an idle client was kept");
    let waited = started.elapsed();
    assert!(waited >= wayland::IDLE - Duration::from_millis(200) && waited < wayland::IDLE + Duration::from_secs(3), "closed after {waited:?}");
    assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]));
}

#[test]
fn a_reader_that_never_reads_is_let_go_in_time_and_one_picture_is_written_at_a_time() {
    let folder = Folder::new("stall");
    let picture = png(1024 * 1024);
    let endpoint = serve(&folder, "wl-stall-01", Some(picture.clone()));
    let mut wl = Wl::connect(endpoint.path());
    let (reg, _) = wl.registry();
    let seat = wl.bind(reg, 1, "wl_seat", 2);
    let m = wl.bind(reg, 2, EXT, 1);
    let device = wl.id();
    wl.send(m, 1, &[A::U(device), A::U(seat)]).expect("get_data_device");
    let (offer, _) = selection(&wl.roundtrip(), device);
    let offer = offer.expect("an offer").0;
    let (stalled, w) = pipe();
    wl.send_fds(&encode(offer, 0, &[A::S(wayland::PNG)]), &[w.as_raw_fd()]).expect("receive");
    drop(w);
    wl.roundtrip();
    // While that picture waits for its reader, another receive gets nothing.
    let (second, w) = pipe();
    wl.send_fds(&encode(offer, 0, &[A::S(wayland::PNG)]), &[w.as_raw_fd()]).expect("receive again");
    drop(w);
    wl.roundtrip();
    assert_eq!(read_all_within(&second, Duration::from_secs(1)), Some(Vec::new()), "two pictures were written at once");
    drop(wl);
    std::thread::sleep(wayland::WRITE_WITHIN + Duration::from_secs(1));
    let got = read_all_within(&stalled, WAIT).expect("the stalled picture's descriptor was never closed");
    assert!(!got.is_empty() && got.len() < picture.len(), "a reader that never read got {} bytes", got.len());
    assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]), "the next paste after a stalled one");
}

#[test]
fn over_long_messages_strings_objects_types_and_descriptors_end_the_connection() {
    let folder = Folder::new("long");
    let endpoint = serve(&folder, "wl-long-01", Some(png(32)));
    let path = endpoint.path();

    // A message over 4096 bytes, by its header.
    let mut wl = Wl::connect(path);
    let mut big = encode(DISPLAY, 0, &[A::U(2)]);
    big[4..8].copy_from_slice(&(4100u32 << 16).to_ne_bytes());
    wl.s.write_all(&big).expect("send");
    assert_eq!(wl.error_and_end(), Some((DISPLAY, wayland::INVALID_METHOD)), "a message over 4096 bytes");

    // A string of 257 bytes with its NUL.
    let mut wl = Wl::connect(path);
    let (reg, _) = wl.registry();
    let long = "a".repeat(256);
    wl.send(reg, 0, &[A::U(1), A::S(&long), A::U(1), A::U(9)]).expect("send");
    assert_eq!(wl.error_and_end(), Some((DISPLAY, wayland::NO_MEMORY)), "a string over 256 bytes");

    // More than 64 objects.
    let mut wl = Wl::connect(path);
    let (reg, _) = wl.registry();
    let m = wl.bind(reg, 2, EXT, 1);
    for _ in 0..wayland::MAX_OBJECTS {
        let id = wl.id();
        if wl.send(m, 0, &[A::U(id)]).is_err() {
            break;
        }
    }
    assert_eq!(wl.error_and_end(), Some((DISPLAY, wayland::NO_MEMORY)), "more than 64 objects");

    // More than 16 types on one source.
    let mut wl = Wl::connect(path);
    let (reg, _) = wl.registry();
    let m = wl.bind(reg, 2, EXT, 1);
    let source = wl.id();
    wl.send(m, 0, &[A::U(source)]).expect("create_data_source");
    for n in 0..=wayland::MAX_SOURCE_OFFERS {
        if wl.send(source, 0, &[A::S(&format!("text/x-{n}"))]).is_err() {
            break;
        }
    }
    assert_eq!(wl.error_and_end(), Some((DISPLAY, wayland::NO_MEMORY)), "more than 16 types");

    // More than four descriptors held.
    let mut wl = Wl::connect(path);
    let pipes: Vec<(OwnedFd, OwnedFd)> = (0..=wayland::MAX_FDS).map(|_| pipe()).collect();
    let fds: Vec<RawFd> = pipes.iter().map(|p| p.1.as_raw_fd()).collect();
    let sync = wl.id();
    wl.send_fds(&encode(DISPLAY, 0, &[A::U(sync)]), &fds).expect("send");
    assert_eq!(wl.error_and_end(), Some((DISPLAY, wayland::NO_MEMORY)), "five descriptors");

    // The next client is served after each.
    assert!(paste(path).is_some());
}

#[test]
fn malformed_requests_end_the_connection_with_the_protocol_error() {
    let folder = Folder::new("bad");
    let endpoint = serve(&folder, "wl-bad-01", Some(png(32)));
    let path = endpoint.path();

    // On a new connection: the registry, then `bad` (given the registry's id
    // and the next free id) sends what breaks a rule; the error expected.
    type Bad = fn(&mut Wl, u32, u32) -> (u32, u32);
    let cases: [(&str, Bad); 14] = [
        ("a request to an object that is not there", |wl, _, _| {
            wl.send(99, 0, &[]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("an opcode the display does not have", |wl, _, _| {
            wl.send(DISPLAY, 5, &[]).unwrap();
            (DISPLAY, wayland::INVALID_METHOD)
        }),
        ("a sync with no argument", |wl, _, _| {
            wl.send(DISPLAY, 0, &[]).unwrap();
            (DISPLAY, wayland::INVALID_METHOD)
        }),
        ("a sync with one argument too many", |wl, _, next| {
            wl.send(DISPLAY, 0, &[A::U(next), A::U(0)]).unwrap();
            (DISPLAY, wayland::INVALID_METHOD)
        }),
        ("a new id that is taken", |wl, reg, _| {
            wl.send(DISPLAY, 1, &[A::U(reg)]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("a new id in the server's range", |wl, _, _| {
            wl.send(DISPLAY, 1, &[A::U(0xff00_0001)]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("a bind to a global that is not there", |wl, reg, next| {
            wl.send(reg, 0, &[A::U(9), A::S("wl_seat"), A::U(1), A::U(next)]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("a bind of another interface", |wl, reg, next| {
            wl.send(reg, 0, &[A::U(1), A::S("wl_compositor"), A::U(1), A::U(next)]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("a bind above the global's version", |wl, reg, next| {
            wl.send(reg, 0, &[A::U(2), A::S(EXT), A::U(2), A::U(next)]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("a bind at version 0", |wl, reg, next| {
            wl.send(reg, 0, &[A::U(1), A::S("wl_seat"), A::U(0), A::U(next)]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("a string with no NUL at its end", |wl, reg, next| {
            let mut m = encode(reg, 0, &[A::U(1), A::S("wl_seat"), A::U(1), A::U(next)]);
            m[8 + 4 + 4 + 7] = b'x';
            wl.s.write_all(&m).unwrap();
            (DISPLAY, wayland::INVALID_METHOD)
        }),
        ("a data device for an object that is no seat", |wl, reg, next| {
            wl.send(reg, 0, &[A::U(2), A::S(EXT), A::U(1), A::U(next)]).unwrap();
            wl.send(next, 1, &[A::U(next + 1), A::U(reg)]).unwrap();
            (DISPLAY, wayland::INVALID_OBJECT)
        }),
        ("a pointer from a seat with none", |wl, reg, next| {
            wl.send(reg, 0, &[A::U(1), A::S("wl_seat"), A::U(7), A::U(next)]).unwrap();
            wl.send(next, 0, &[A::U(next + 1)]).unwrap();
            (next, wayland::SEAT_MISSING_CAPABILITY)
        }),
        ("a primary selection on a zwlr device of version 1", |wl, reg, next| {
            wl.send(reg, 0, &[A::U(1), A::S("wl_seat"), A::U(2), A::U(next)]).unwrap();
            wl.send(reg, 0, &[A::U(3), A::S(WLR), A::U(1), A::U(next + 1)]).unwrap();
            wl.send(next + 1, 1, &[A::U(next + 2), A::U(next)]).unwrap();
            wl.send(next + 2, 2, &[A::U(0)]).unwrap();
            (next + 2, wayland::INVALID_METHOD)
        }),
    ];
    for (what, bad) in cases {
        let mut wl = Wl::connect(path);
        let (reg, _) = wl.registry();
        let next = wl.id();
        let expected = bad(&mut wl, reg, next);
        assert_eq!(wl.error_and_end(), Some(expected), "{what}");
    }

    // A receive with no descriptor beside it.
    let mut wl = Wl::connect(path);
    let (reg, _) = wl.registry();
    let seat = wl.bind(reg, 1, "wl_seat", 2);
    let m = wl.bind(reg, 2, EXT, 1);
    let device = wl.id();
    wl.send(m, 1, &[A::U(device), A::U(seat)]).unwrap();
    let (offer, _) = selection(&wl.roundtrip(), device);
    wl.send(offer.expect("an offer").0, 0, &[A::S(wayland::PNG)]).unwrap();
    assert_eq!(wl.error_and_end(), Some((DISPLAY, wayland::INVALID_METHOD)), "a receive with no descriptor");

    assert!(paste(path).is_some(), "the next client after the refusals");
}

#[test]
fn the_socket_is_made_0600_in_a_private_session_folder_and_only_its_own_file_is_removed() {
    let folder = Folder::new("made");
    let session = folder.session("wl-made-01");
    let endpoint = Endpoint::open(&session).expect("the socket");
    for dir in [folder.0.join("sessions"), session.clone()] {
        let md = fs::symlink_metadata(&dir).expect("made");
        assert!(md.is_dir() && md.mode() & 0o777 == 0o700, "{} is {:o}", dir.display(), md.mode() & 0o777);
    }
    let md = fs::symlink_metadata(endpoint.path()).expect("the socket file");
    assert!(md.file_type().is_socket() && md.mode() & 0o777 == 0o600, "the socket is {:o}", md.mode() & 0o777);
    assert_eq!(endpoint.path(), session.join("wl"));
    // A socket the holder left (killed before its end) is taken away.
    let again = Endpoint::open(&session).expect("a socket over a stale one");
    // The first endpoint's file is gone: removing it leaves the second's.
    endpoint.remove();
    assert!(fs::symlink_metadata(again.path()).is_ok(), "an endpoint removed a socket not its own");
    again.remove();
    assert!(fs::symlink_metadata(session.join("wl")).is_err(), "the socket was not removed");
    // Anything else in its place is left, and there is no socket.
    fs::write(session.join("wl"), b"not a socket").expect("a file");
    assert_eq!(Endpoint::open(&session).err(), Some(Unavailable::InTheWay));
    assert_eq!(fs::read(session.join("wl")).expect("the file"), b"not a socket");
    fs::remove_file(session.join("wl")).expect("remove");
    // A session folder open to others, or a link, gets none.
    fs::set_permissions(&session, fs::Permissions::from_mode(0o755)).expect("loosen");
    assert_eq!(Endpoint::open(&session).err(), Some(Unavailable::NotPrivate));
    let elsewhere = folder.0.join("elsewhere");
    fs::create_dir(&elsewhere).expect("a folder");
    fs::set_permissions(&elsewhere, fs::Permissions::from_mode(0o700)).expect("mode");
    let linked = folder.session("wl-made-02");
    std::os::unix::fs::symlink(&elsewhere, &linked).expect("a link");
    assert_eq!(Endpoint::open(&linked).err(), Some(Unavailable::NotPrivate));
    assert!(fs::read_dir(&elsewhere).expect("the folder").next().is_none(), "a socket was made through a link");
    // A session folder whose own name makes even a short name too long for
    // a socket's address gets none, and nothing is made.
    let deep = folder.0.join("deep");
    assert_eq!(Endpoint::open(&deep.join("sessions").join("s".repeat(90))).err(), Some(Unavailable::PathTooLong));
    assert!(!deep.exists());
}

#[test]
fn a_session_folder_too_deep_for_a_socket_address_is_reached_by_a_short_link_in_the_run_folder() {
    let folder = Folder::new("link");
    let deep = folder.0.join("d".repeat(80));
    let sid = "wl-link-01";
    let session = deep.join("sessions").join(sid);
    // A run folder of the test's own, so that the user's is never loosened.
    let run = folder.0.join("run");
    let link = run.join(format!("{}{sid}", wayland::LINK_PREFIX));
    for dir in [&deep, &run] {
        fs::create_dir(dir).expect("a folder");
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).expect("mode");
    }
    // A link a holder of this session left (killed before its end) is taken
    // away, and the run folder is checked first: a mode that drifted is set
    // back to 0700.
    std::os::unix::fs::symlink(session.join("wl"), &link).expect("a stale link");
    fs::set_permissions(&run, fs::Permissions::from_mode(0o750)).expect("loosen the run folder");
    let endpoint = Arc::new(Endpoint::open_in(&session, &run).expect("the socket"));
    assert_eq!(fs::symlink_metadata(&run).map(|md| md.mode() & 0o777).ok(), Some(0o700), "a short name was made in a run folder open to others");
    let picture = png(2048);
    let served = picture.clone();
    Server::start(Arc::clone(&endpoint), Box::new(move || Some(served.clone()))).expect("the server");
    assert!(endpoint.path().as_os_str().len() > wayland::MAX_PATH_BYTES, "the session folder is not deep enough");
    assert_eq!(endpoint.path(), session.join("wl"));
    let md = fs::symlink_metadata(endpoint.path()).expect("the socket file");
    assert!(md.file_type().is_socket() && md.mode() & 0o777 == 0o600, "the socket is {:o}", md.mode() & 0o777);
    assert_eq!(endpoint.name(), link.as_path(), "the name the child is given");
    assert_eq!(fs::read_link(&link).ok(), Some(session.join("wl")), "the short name is not a link to the socket");
    assert_eq!(paste(endpoint.name()).as_deref(), Some(&picture[..]), "a paste through the short name");
    // A link taken away (a cleaner of /tmp) is made again, and a link's
    // time is marked as used.
    fs::remove_file(&link).expect("take the link away");
    endpoint.keep();
    assert_eq!(fs::read_link(&link).ok(), Some(session.join("wl")), "the link was not made again");
    age(&link);
    endpoint.touch();
    assert!(used_lately(&link), "the link was not marked as used");
    // The run folder is checked before the link is made again, as a client
    // of the holder checks it: a run folder open to others (as one another
    // user made first would be; a test has no second user) or one that is a
    // link gets no link from the holder, and a private one gets it back.
    fs::remove_file(&link).expect("take the link away");
    fs::set_permissions(&run, fs::Permissions::from_mode(0o750)).expect("loosen the run folder");
    endpoint.keep();
    assert!(fs::symlink_metadata(&link).is_err(), "a link was made in a run folder open to others");
    fs::set_permissions(&run, fs::Permissions::from_mode(0o700)).expect("the run folder's mode back");
    let moved = folder.0.join("run-moved");
    fs::rename(&run, &moved).expect("move the run folder");
    std::os::unix::fs::symlink(&moved, &run).expect("a link in the run folder's place");
    endpoint.keep();
    assert!(fs::read_dir(&moved).expect("the moved folder").next().is_none(), "a link was made through a run folder that is a link");
    fs::remove_file(&run).expect("remove the link in the run folder's place");
    fs::rename(&moved, &run).expect("the run folder back");
    endpoint.keep();
    assert_eq!(fs::read_link(&link).ok(), Some(session.join("wl")), "the link was not made again in a private run folder");
    // The end takes both, and neither is made again after.
    endpoint.remove();
    assert!(fs::symlink_metadata(&link).is_err(), "the link outlived its socket");
    assert!(fs::symlink_metadata(endpoint.path()).is_err(), "the socket was not removed");
    endpoint.keep();
    assert!(fs::symlink_metadata(&link).is_err(), "the link was made again after the end");
    // A link of something else in its place is neither replaced, marked nor
    // removed, and is in the way of the next socket, which is then not made.
    let again = Endpoint::open_in(&session, &run).expect("a socket again");
    fs::remove_file(&link).expect("take the link away");
    std::os::unix::fs::symlink(folder.0.join("elsewhere"), &link).expect("another link");
    again.keep();
    assert_eq!(fs::read_link(&link).ok(), Some(folder.0.join("elsewhere")), "a link not its own was replaced");
    age(&link);
    again.touch();
    assert!(!used_lately(&link), "a link not its own was marked as used");
    again.remove();
    assert_eq!(fs::read_link(&link).ok(), Some(folder.0.join("elsewhere")), "a link not its own was removed");
    assert_eq!(Endpoint::open_in(&session, &run).err(), Some(Unavailable::InTheWay));
    assert!(fs::symlink_metadata(session.join("wl")).is_err(), "a socket was made with its short name in the way");
    fs::remove_file(&link).expect("remove the other link");
    fs::write(&link, b"not a link").expect("a file");
    assert_eq!(Endpoint::open_in(&session, &run).err(), Some(Unavailable::InTheWay));
    assert_eq!(fs::read(&link).expect("the file"), b"not a link");
    fs::remove_file(&link).expect("remove the file");
    // A run folder that is a link gets no short name, and no socket is made.
    let linked_run = folder.0.join("linked-run");
    std::os::unix::fs::symlink(&run, &linked_run).expect("a link to a folder");
    assert_eq!(Endpoint::open_in(&session, &linked_run).err(), Some(Unavailable::NotPrivate));
    assert!(fs::symlink_metadata(session.join("wl")).is_err(), "a socket was made with no private run folder");
    assert!(fs::read_dir(&run).expect("the run folder").next().is_none(), "a short name was made through a link");
}

#[test]
fn a_busy_client_is_closed_at_its_lifetime_and_the_next_is_served() {
    let folder = Folder::new("life");
    let picture = png(32);
    let endpoint = serve(&folder, "wl-life-01", Some(picture.clone()));
    let started = Instant::now();
    let mut wl = Wl::connect(endpoint.path());
    // A round trip about every 700 ms, well inside its idle time, until the
    // server ends the connection or long past its lifetime.
    let give_up = wayland::LIFETIME + Duration::from_secs(5);
    let mut trips = 0;
    while started.elapsed() < give_up {
        if !wl.try_roundtrip() {
            break;
        }
        trips += 1;
        std::thread::sleep(Duration::from_millis(700));
    }
    let lived = started.elapsed();
    assert!(wl.ended, "a busy client was served for {lived:?}, past its lifetime");
    assert!(trips >= 3, "the client was hardly served ({trips} round trips)");
    assert!(lived >= wayland::LIFETIME - Duration::from_millis(200) && lived < wayland::LIFETIME + Duration::from_secs(3), "closed after {lived:?}");
    assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]), "the next client");
}

#[test]
fn a_client_that_never_reads_its_events_is_closed_within_the_write_limit() {
    let folder = Folder::new("deaf");
    let picture = png(32);
    let endpoint = serve(&folder, "wl-deaf-01", Some(picture.clone()));
    let mut wl = Wl::connect(endpoint.path());
    wl.s.set_write_timeout(Some(Duration::from_millis(500))).expect("a write timeout");
    // Syncs, each answered with two events, sent and never read, until the
    // server takes no more: its writes to this client are stuck.
    let callback = wl.id();
    let batch: Vec<u8> = (0..341).flat_map(|_| encode(DISPLAY, 0, &[A::U(callback)])).collect();
    let give_up = Instant::now() + WAIT;
    loop {
        match wl.s.write(&batch) {
            Ok(_) => assert!(Instant::now() < give_up, "the server took requests it could not answer"),
            Err(e) if matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut) => break,
            Err(e) => panic!("the connection ended before its writes were stuck: {e}"),
        }
    }
    let stuck = Instant::now();
    // The server's end, seen without reading what it sent.
    let mut p = libc::pollfd { fd: wl.s.as_raw_fd(), events: libc::POLLRDHUP, revents: 0 };
    let within = wayland::EVENTS_WITHIN + Duration::from_secs(3);
    let r = unsafe { libc::poll(&mut p, 1, within.as_millis() as libc::c_int) };
    let waited = stuck.elapsed();
    assert!(r == 1 && p.revents & (libc::POLLRDHUP | libc::POLLHUP) != 0, "a client that never read was still served {waited:?} after the server's writes were stuck");
    assert!(waited >= wayland::EVENTS_WITHIN - Duration::from_secs(2), "closed after {waited:?}, before the write limit");
    drop(wl);
    assert_eq!(paste(endpoint.path()).as_deref(), Some(&picture[..]), "the next client");
}

// ── behind a holder ───────────────────────────────────────────────────────

static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

/// Every holder test here starts processes, one at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn hold(folder: &Folder, sid: &str) -> Record {
    let out_path = folder.0.join(format!("detach-{sid}.out"));
    let err_path = folder.0.join(format!("detach-{sid}.err"));
    let status = Command::new(HELPER)
        .args(["hold", "--detach", "--store", &folder.store(), "--session", sid, "--away", "60"])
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

/// The program's whole environment for a launch: the search path only.
fn minimal_env() -> Value {
    Value::Obj(std::env::var("PATH").map(|v| vec![("PATH".to_string(), Value::Str(v))]).unwrap_or_default())
}

/// Launch the fake CLI (asking for the socket when `wayland`) and attach;
/// the `term.launched` reply.
fn launch(app: &mut App, cwd: &Path, wayland: bool) -> Value {
    let id = app.id();
    let mut fields = vec![("argv", Value::strs(&[FAKE])), ("cwd", Value::Str(cwd.to_string_lossy().into_owned())), ("env", minimal_env()), ("cols", Value::uint(120)), ("rows", Value::uint(30))];
    if wayland {
        fields.push(("wayland", Value::Bool(true)));
    }
    let launched = app.call(msg("term.launch", id, fields));
    assert_eq!(t_of(&launched), "term.launched", "{}", launched.to_json());
    let id = app.id();
    let attached = app.call(msg("term.attach", id, vec![("from", Value::uint(0))]));
    assert_eq!(t_of(&attached), "term.attached", "{}", attached.to_json());
    assert!(app.shows("FAKE-CLI READY", WAIT), "the fake CLI's banner never came");
    launched
}

#[test]
fn a_launch_that_asks_gets_its_socket_and_the_bus_guard_and_reads_the_sessions_picture_through_it() {
    let _serial = one_at_a_time();
    let folder = Folder::new("holder");
    let sid = "wl-holder-01";
    let held = Held(hold(&folder, sid));
    let mut app = App::connect(&held.0);
    // From stage 6 of lane MACP41 a Linux holder offers `picture` where it offered `wayland`; a launch's `wayland` member is still read (an app of before).
    assert!(app.client.hello.caps.iter().any(|c| c == "picture"), "the hello offers no picture: {:?}", app.client.hello.caps);
    assert!(!app.client.hello.caps.iter().any(|c| c == "wayland"), "the hello still offers wayland: {:?}", app.client.hello.caps);
    let launched = launch(&mut app, &folder.0, true);
    assert_eq!(launched.get("wayland").and_then(Value::as_str), Some("ok"), "{}", launched.to_json());
    let socket = folder.session(sid).join("wl");
    assert_eq!(app.env("WAYLAND_DISPLAY").as_deref(), Some(socket.to_str().expect("UTF-8")));
    assert_eq!(app.env("DBUS_SESSION_BUS_ADDRESS").as_deref(), Some(wayland::NO_SESSION_BUS));
    let md = fs::symlink_metadata(&socket).expect("the socket");
    assert!(md.file_type().is_socket() && md.mode() & 0o777 == 0o600);
    // No picture yet: an empty selection.
    assert_eq!(paste(&socket), None);
    let first = png(5000);
    app.put("paste-1.png", &first);
    assert_eq!(paste(&socket).as_deref(), Some(&first[..]), "the picture file.put brought");
    let second = png(7000);
    app.put("paste-2.png", &second);
    assert_eq!(paste(&socket).as_deref(), Some(&second[..]), "the newer picture");
    // A JPEG is the stand-in's for Claude Code, never offered here.
    let mut jpeg = b"\xff\xd8\xff".to_vec();
    jpeg.extend_from_slice(&[1; 100]);
    app.put("paste-3.jpg", &jpeg);
    assert_eq!(paste(&socket), None, "a JPEG was offered as image/png");
    // The session's end takes the socket with the pictures.
    let id = app.id();
    let ended = app.call(msg("term.end", id, vec![]));
    assert_eq!(t_of(&ended), "term.ended", "{}", ended.to_json());
    assert!(until(WAIT, || !pids::alive(held.0.pid)), "the holder did not end");
    assert!(fs::symlink_metadata(&socket).is_err(), "the socket outlived its session");
    assert!(fs::symlink_metadata(folder.session(sid).join("paste")).is_err(), "the pictures outlived their session");
}

#[test]
fn a_launch_that_does_not_ask_has_no_socket_and_neither_variable() {
    let _serial = one_at_a_time();
    let folder = Folder::new("plain");
    let sid = "wl-plain-01";
    let held = Held(hold(&folder, sid));
    let mut app = App::connect(&held.0);
    let launched = launch(&mut app, &folder.0, false);
    assert!(launched.get("wayland").is_none(), "a reply to a launch that did not ask: {}", launched.to_json());
    assert_eq!(app.env("WAYLAND_DISPLAY"), None);
    assert_eq!(app.env("DBUS_SESSION_BUS_ADDRESS"), None);
    assert!(fs::symlink_metadata(folder.session(sid).join("wl")).is_err(), "a socket for a launch that did not ask");
}

#[test]
fn a_launch_in_a_session_folder_too_deep_for_a_socket_address_gets_its_socket_by_a_short_name() {
    let _serial = one_at_a_time();
    // A device folder deep enough that `sessions/<sid>/wl` is over 107 bytes.
    let folder = Folder::new("deep");
    let deep = Folder(folder.0.join("d".repeat(80)));
    fs::create_dir(&deep.0).expect("a deep folder");
    fs::set_permissions(&deep.0, fs::Permissions::from_mode(0o700)).expect("mode");
    let sid = own_sid("deep");
    let link = RunLink::of(&sid);
    let held = Held(hold(&deep, &sid));
    let mut app = App::connect(&held.0);
    let launched = launch(&mut app, &folder.0, true);
    assert_eq!(launched.get("wayland").and_then(Value::as_str), Some("ok"), "{}", launched.to_json());
    let socket = deep.session(&sid).join("wl");
    assert!(socket.as_os_str().len() > wayland::MAX_PATH_BYTES, "the session folder is not deep enough");
    assert_eq!(app.env("WAYLAND_DISPLAY").as_deref(), Some(link.0.to_str().expect("UTF-8")), "the child's name for the socket");
    assert_eq!(app.env("DBUS_SESSION_BUS_ADDRESS").as_deref(), Some(wayland::NO_SESSION_BUS));
    assert_eq!(fs::read_link(&link.0).ok(), Some(socket.clone()), "the short name is not a link to the socket");
    let md = fs::symlink_metadata(&socket).expect("the socket in the session folder");
    assert!(md.file_type().is_socket() && md.mode() & 0o777 == 0o600);
    let picture = png(3000);
    app.put("paste-1.png", &picture);
    assert_eq!(paste(&link.0).as_deref(), Some(&picture[..]), "a paste through the short name");
    // The holder keeps the link: made again once a cleaner of /tmp takes
    // it, and marked as used as its own socket is.
    fs::remove_file(&link.0).expect("take the link away");
    assert!(until(WAIT, || fs::read_link(&link.0).ok().as_ref() == Some(&socket)), "the holder did not make the link again");
    age(&link.0);
    assert!(until(WAIT, || used_lately(&link.0)), "the holder did not mark the link as used");
    assert_eq!(paste(&link.0).as_deref(), Some(&picture[..]), "a paste through the link made again");
    // The session's end takes the socket and its short name.
    let id = app.id();
    let ended = app.call(msg("term.end", id, vec![]));
    assert_eq!(t_of(&ended), "term.ended", "{}", ended.to_json());
    assert!(until(WAIT, || !pids::alive(held.0.pid)), "the holder did not end");
    assert!(fs::symlink_metadata(&link.0).is_err(), "the short name outlived its session");
    assert!(fs::symlink_metadata(&socket).is_err(), "the socket outlived its session");
    drop(held);
    drop(deep);
}

#[test]
fn a_launch_whose_socket_cannot_be_made_starts_without_one_and_with_the_bus_guard() {
    let _serial = one_at_a_time();
    // A file of the user's own where the socket goes.
    let folder = Folder::new("inway");
    let sid = "wl-inway-01";
    let session = folder.session(sid);
    for dir in [folder.0.join("sessions"), session.clone()] {
        fs::create_dir(&dir).expect("a folder");
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).expect("mode");
    }
    fs::write(session.join("wl"), b"not a socket").expect("a file");
    let held = Held(hold(&folder, sid));
    let mut app = App::connect(&held.0);
    let launched = launch(&mut app, &folder.0, true);
    assert_eq!(launched.get("wayland").and_then(Value::as_str), Some("in-the-way"), "{}", launched.to_json());
    assert_eq!(app.env("WAYLAND_DISPLAY"), None);
    assert_eq!(app.env("DBUS_SESSION_BUS_ADDRESS").as_deref(), Some(wayland::NO_SESSION_BUS));
    assert_eq!(fs::read(session.join("wl")).expect("the file"), b"not a socket", "the file in the way was changed");
    drop(held);
}
