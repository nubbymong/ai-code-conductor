//! The holder's private Wayland data-control socket (capability `wayland`,
//! from 2.1.3-beta.25, Linux only; ADR-032 R4; probe PR2 passed on the Rocky
//! test host, 1 Dec 2026): how Codex in a remote session on a Linux host reads
//! the picture this computer sent (`file.put`, into the session's `paste/`
//! folder). Codex reads a picture through arboard, which on Linux asks a
//! Wayland compositor's data-control protocol first whenever
//! `WAYLAND_DISPLAY` is set (ADR-032's table). A launch that asks for it
//! (`wayland` in `term.launch`) gets one socket, `wl` in the session's own
//! folder (`<store>/../sessions/<sid>/wl`), and the child's `WAYLAND_DISPLAY`
//! names it by its absolute path. Nothing else of Wayland is served.
//!
//! A Unix socket's address holds at most `MAX_PATH_BYTES` bytes, and the
//! session folder is deep (a home folder, then 84 bytes of `.aicc/<device
//! id>/sessions/<sid>/wl`), so a home folder of more than 23 bytes would put
//! the socket out of reach. Then the socket is still made in the session's
//! folder (bound by a short name of that folder: its open descriptor under
//! `/proc/self/fd`), and the child is given a short name for it: a link,
//! `wl-<sid>`, in the user's run folder (`transport::run_dir`, 0700, where
//! the holder's own sockets are), which a client's connect follows. The
//! holder keeps that link as it keeps its own socket there: made again if a
//! cleaner of /tmp takes it (only in a run folder that is still a real
//! folder of this user's, open to nobody else), and marked as used every
//! `TOUCH_EVERY` (`serve.rs`). It goes at the session's end with the socket.
//! The child's own connect through that name makes no check of the run
//! folder, as the holder's clients do (threat model 3.3).
//!
//! What it serves is the least PR2 found Codex needs: three globals,
//! `wl_seat` (version 7, no capabilities, named `seat0`),
//! `ext_data_control_manager_v1` (version 1) and
//! `zwlr_data_control_manager_v1` (version 2), and no `wl_compositor`, so no
//! window can be drawn on it. A data device's selection is the session's
//! current picture when it is a PNG (`clip::current_picture`, every check of
//! the clipboard stand-in), offered as `image/png` alone, and empty
//! otherwise; its primary selection is always empty. A `receive` of
//! `image/png` from that offer gets the picture's bytes, written into the
//! file descriptor the client passed (its pipe) by a thread of its own within
//! `WRITE_WITHIN`; a `receive` of any other type has its descriptor closed
//! unwritten. A client that sets a selection (a copy) has its source
//! cancelled at once: the socket takes nothing from a client, and the
//! session's picture is the one thing it gives. The picture goes from
//! `paste/` into the client's descriptor and nowhere else: no copy of it is
//! written anywhere.
//!
//! The refusals:
//!
//! - **Who.** The socket is in the session's folder, which must be a real
//!   folder of this user's own and open to nobody else (with `sessions/`
//!   above it, made when missing, as `file.put` makes them), and is made
//!   0600. Every connection's peer user id must be this user's: one that is
//!   not is closed before a byte is read or written, as the holder's own
//!   socket does (`transport/unix.rs`).
//! - **One client at a time.** A connection that comes while another is
//!   served waits for it to end, at most `SECOND_CLIENT_WAIT`, and is closed
//!   unread if it has not: Codex opens three short connections per paste,
//!   one after the other, so the next one never has to wait long.
//! - **Time.** A connection with no request for `IDLE` is closed, and none
//!   is served for longer than `LIFETIME`. A picture is written within
//!   `WRITE_WITHIN`, one at a time; a `receive` while one is being written
//!   has its descriptor closed unwritten.
//! - **Sizes.** A message is at most `MAX_MESSAGE` bytes, as libwayland's
//!   own limit; a string at most `MAX_STRING` bytes with its NUL; a
//!   connection holds at most `MAX_OBJECTS` objects and `MAX_FDS` file
//!   descriptors not yet used; a data source at most `MAX_SOURCE_OFFERS`
//!   types; and a picture is served only of 1 byte to `MAX_PICTURE`.
//! - **Malformed requests.** An unknown object, an unknown request, a body
//!   that is not exactly its request's arguments, a string that is not UTF-8
//!   or not ended by its NUL, a new id that is taken or out of the client's
//!   range, a bind to a global that is not there (or of another interface, or
//!   above its version), an argument of the wrong kind of object, a
//!   `receive` with no file descriptor: each is answered with the protocol's
//!   `wl_display.error` and the connection is closed, as a compositor does.
//!
//! The socket goes at the session's end (`Endpoint::remove`, from the holder's
//! end), and with the session folder (`unsession`; a Check's `sweep`). A
//! socket the holder left in its place (a holder killed before its end) is
//! taken away by the next holder of that session that is asked for one, and
//! so is a link in the run folder that names it: only one holder of a
//! session runs at a time.
//!
//! The child's environment: the launch that asks also has
//! `DBUS_SESSION_BUS_ADDRESS` set to `NO_SESSION_BUS`, a socket path that
//! never answers. PR2 recorded that Codex's start reached the login's
//! session bus and that D-Bus then started that host's desktop services
//! (portals, PipeWire, at-spi), leaving one failed on a host with no display.
//! A helper tab's launch carries no bus address and no `XDG_RUNTIME_DIR` of
//! its own, yet a D-Bus client in Rust finds `/run/user/<uid>/bus` without
//! either; an address that cannot be reached is the one thing every D-Bus
//! library takes as "no session bus", with no fallback and no autolaunch.
#![allow(unsafe_code)]

use crate::holder::lock;
use std::collections::{HashMap, VecDeque};
use std::ffi::CString;
use std::fs;
use std::io::{self, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{FileTypeExt, MetadataExt, OpenOptionsExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

/// The capability a holder offers on Linux: it takes `wayland` in a launch.
pub const CAP: &str = "wayland";
/// The socket's name in the session's folder.
pub const SOCKET: &str = "wl";
/// The variable that names the socket for the child.
pub const DISPLAY_VAR: &str = "WAYLAND_DISPLAY";
/// The variable that names the child's session bus.
pub const BUS_VAR: &str = "DBUS_SESSION_BUS_ADDRESS";
/// The session bus a launch that asks for the socket is given: a path where
/// no bus can listen (connecting there is refused at once).
pub const NO_SESSION_BUS: &str = "unix:path=/dev/null";
/// The longest socket path a client can connect to: a Unix socket's address
/// holds 108 bytes on Linux, its ending NUL among them.
pub const MAX_PATH_BYTES: usize = 107;
/// The start of the socket's short name in the user's run folder,
/// `wl-<sid>`: a link to the socket, given to the child when the socket's
/// own path is over `MAX_PATH_BYTES`.
pub const LINK_PREFIX: &str = "wl-";
/// The type the picture is offered as.
pub const PNG: &str = "image/png";
/// The most one message may be, its header included: libwayland's own limit.
pub const MAX_MESSAGE: usize = 4096;
/// The most bytes a string may be, its ending NUL included.
pub const MAX_STRING: usize = 256;
/// The most objects one connection may hold, its display among them.
pub const MAX_OBJECTS: usize = 64;
/// The most file descriptors one connection may hold that no request has used.
pub const MAX_FDS: usize = 4;
/// The most types one data source may offer.
pub const MAX_SOURCE_OFFERS: u32 = 16;
/// The largest picture served: `file.put`'s bound for one picture.
pub const MAX_PICTURE: usize = 20 * 1024 * 1024;
/// How long a second connection waits for the one being served to end.
pub const SECOND_CLIENT_WAIT: Duration = Duration::from_secs(2);
/// A connection with no request in this time is closed, in the build the
/// installers carry.
pub const IDLE_RELEASE: Duration = Duration::from_secs(10);
/// The same in a build with debug assertions, the one `cargo test` runs.
pub const IDLE_TEST: Duration = Duration::from_secs(2);
/// A connection with no request in this time is closed, in this build.
pub const IDLE: Duration = if cfg!(debug_assertions) { IDLE_TEST } else { IDLE_RELEASE };
/// No connection is served longer than this, in the build the installers carry.
pub const LIFETIME_RELEASE: Duration = Duration::from_secs(60);
/// The same in a build with debug assertions.
pub const LIFETIME_TEST: Duration = Duration::from_secs(6);
/// No connection is served longer than this, in this build.
pub const LIFETIME: Duration = if cfg!(debug_assertions) { LIFETIME_TEST } else { LIFETIME_RELEASE };
/// A picture must be taken by its reader in this time, in the build the
/// installers carry; then its descriptor is closed.
pub const WRITE_WITHIN_RELEASE: Duration = Duration::from_secs(10);
/// The same in a build with debug assertions.
pub const WRITE_WITHIN_TEST: Duration = Duration::from_secs(2);
/// A picture must be taken by its reader in this time, in this build.
pub const WRITE_WITHIN: Duration = if cfg!(debug_assertions) { WRITE_WITHIN_TEST } else { WRITE_WITHIN_RELEASE };
/// Events to a client must be written in this time: a client that stops
/// reading them is closed then.
pub const EVENTS_WITHIN: Duration = Duration::from_secs(5);
/// After an accept fails (out of descriptors, say), the next is tried this much later.
const ACCEPT_AGAIN: Duration = Duration::from_millis(100);

/// The display object every connection begins with.
const DISPLAY: u32 = 1;
/// Ids from here up are the server's own (a data offer).
const SERVER_ID_START: u32 = 0xff00_0000;
/// The fewest file descriptors one read makes room for: libwayland sends at most 28 with one message.
const FD_ROOM: usize = 28;

const SEAT: &str = "wl_seat";
const EXT_MANAGER: &str = "ext_data_control_manager_v1";
const WLR_MANAGER: &str = "zwlr_data_control_manager_v1";
/// The globals: name, interface, version.
pub const GLOBALS: [(u32, &str, u32); 3] = [(1, SEAT, 7), (2, EXT_MANAGER, 1), (3, WLR_MANAGER, 2)];

/// `wl_display.error` codes.
pub const INVALID_OBJECT: u32 = 0;
pub const INVALID_METHOD: u32 = 1;
pub const NO_MEMORY: u32 = 2;
/// `wl_seat.error.missing_capability`.
pub const SEAT_MISSING_CAPABILITY: u32 = 0;
/// The data-control device's `error.used_source`.
pub const DEVICE_USED_SOURCE: u32 = 1;
/// The data-control source's `error.invalid_offer`.
pub const SOURCE_INVALID_OFFER: u32 = 1;

/// Why a launch that asked for the socket has none: the word `term.launched`
/// carries in place of `ok`. The launch starts all the same.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unavailable {
    /// The socket's path is over `MAX_PATH_BYTES`, and so is its short name
    /// in the run folder (a session folder's name of more than about 80
    /// bytes: never one a holder takes, whose session id is at most 32).
    PathTooLong,
    /// The session's folder, or `sessions/`, is a link, another user's, or
    /// open to other users; or so is the run folder, when the socket needs
    /// a short name there.
    NotPrivate,
    /// Something that is not a socket of this user's is where the socket
    /// goes, or something that is not a link to it is where its short name
    /// goes.
    InTheWay,
    /// Anything else: the folder or the socket could not be made, the store
    /// names no folder, or the server could not start.
    Io,
}

impl Unavailable {
    /// The word `term.launched` carries.
    pub fn word(self) -> &'static str {
        match self {
            Unavailable::PathTooLong => "path-too-long",
            Unavailable::NotPrivate => "not-private",
            Unavailable::InTheWay => "in-the-way",
            Unavailable::Io => "io",
        }
    }
}

fn euid() -> u32 {
    crate::store::euid()
}

/// Where the socket goes, and the short name the child is given for it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Names {
    /// The socket: `wl` in the session's own folder.
    pub socket: PathBuf,
    /// When `socket` is over `MAX_PATH_BYTES`: a link to it in the user's
    /// run folder, `wl-<sid>`, which the child is given in its place.
    pub link: Option<PathBuf>,
}

/// The socket's names for `session`, the session's own folder: `<session>/wl`
/// alone when a client can connect to it (an absolute path of at most
/// `MAX_PATH_BYTES` bytes, in UTF-8 so that it can go into the child's
/// environment), else with a short name in `run`, the user's run folder,
/// which must fit itself.
pub fn names(session: &Path, run: &Path) -> Result<Names, Unavailable> {
    let socket = session.join(SOCKET);
    if !socket.is_absolute() {
        return Err(Unavailable::Io);
    }
    if socket.as_os_str().as_bytes().len() <= MAX_PATH_BYTES {
        if socket.to_str().is_none() {
            return Err(Unavailable::Io);
        }
        return Ok(Names { socket, link: None });
    }
    let sid = session.file_name().and_then(|n| n.to_str()).ok_or(Unavailable::Io)?;
    let link = run.join(format!("{LINK_PREFIX}{sid}"));
    if link.as_os_str().as_bytes().len() > MAX_PATH_BYTES {
        return Err(Unavailable::PathTooLong);
    }
    Ok(Names { socket, link: Some(link) })
}

fn private_or_io(e: io::Error) -> Unavailable {
    if e.kind() == io::ErrorKind::PermissionDenied {
        Unavailable::NotPrivate
    } else {
        Unavailable::Io
    }
}

/// True when `link` is a link that names `socket`.
fn links_to(link: &Path, socket: &Path) -> bool {
    fs::read_link(link).map_or(false, |to| to == socket)
}

/// Bind the socket at `path`, in `session`. A path too long for a socket's
/// address is bound by a short name of the same place: the session folder's
/// open descriptor, `/proc/self/fd/<n>/wl` (the folder opened as itself,
/// never through a link).
fn bind_in(session: &Path, path: &Path) -> io::Result<UnixListener> {
    if path.as_os_str().as_bytes().len() <= MAX_PATH_BYTES {
        return UnixListener::bind(path);
    }
    let dir = fs::OpenOptions::new().read(true).custom_flags(libc::O_PATH | libc::O_DIRECTORY | libc::O_NOFOLLOW).open(session)?;
    UnixListener::bind(format!("/proc/self/fd/{}/{SOCKET}", dir.as_raw_fd()))
}

/// The socket, bound and listening.
pub struct Endpoint {
    listener: UnixListener,
    path: PathBuf,
    /// The socket file's device and inode, so only this one is ever removed.
    id: (u64, u64),
    /// The short name the child is given, when `path` is too long (`Names`).
    link: Option<PathBuf>,
    /// True once `remove` ran: the short name is never made again after.
    /// Taken alone, or after `Serve::wayland`.
    removed: Mutex<bool>,
}

impl Endpoint {
    /// Bind the socket in `session`, the session's own folder: the folder
    /// (and `sessions/` above it) made when missing and checked first, and
    /// the run folder too when the socket needs a short name; a socket of
    /// this user's own left in its place taken away, and a link left in its
    /// short name's place that names it; then a new socket, 0600, and its
    /// short name, when it needs one, in the user's run folder
    /// (`transport::run_dir`).
    pub fn open(session: &Path) -> Result<Endpoint, Unavailable> {
        Endpoint::open_in(session, &crate::transport::run_dir())
    }

    /// The same, with `run` as the run folder a short name goes in: a test
    /// gives a folder of its own, so that it never loosens the user's.
    pub fn open_in(session: &Path, run: &Path) -> Result<Endpoint, Unavailable> {
        let Names { socket: path, link } = names(session, run)?;
        crate::paste::prepare_session(session).map_err(private_or_io)?;
        if let Some(link) = &link {
            crate::transport::prepare_run_dir(run).map_err(private_or_io)?;
            match fs::symlink_metadata(link) {
                Ok(_) if links_to(link, &path) => fs::remove_file(link).map_err(|_| Unavailable::Io)?,
                Ok(_) => return Err(Unavailable::InTheWay),
                Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                Err(_) => return Err(Unavailable::Io),
            }
        }
        match fs::symlink_metadata(&path) {
            Ok(md) if md.file_type().is_socket() && md.uid() == euid() => fs::remove_file(&path).map_err(|_| Unavailable::Io)?,
            Ok(_) => return Err(Unavailable::InTheWay),
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return Err(Unavailable::Io),
        }
        let listener = bind_in(session, &path).map_err(|_| Unavailable::Io)?;
        // The folder is open to nobody else, so the socket was this user's
        // alone from its first moment; it is made 0600 as well.
        let made = fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).and_then(|()| fs::symlink_metadata(&path));
        let id = match made {
            Ok(md) if md.file_type().is_socket() => (md.dev(), md.ino()),
            _ => {
                drop(listener);
                let _ = fs::remove_file(&path);
                return Err(Unavailable::Io);
            }
        };
        let endpoint = Endpoint { listener, path, id, link, removed: Mutex::new(false) };
        if let Some(link) = &endpoint.link {
            if std::os::unix::fs::symlink(&endpoint.path, link).is_err() {
                endpoint.remove_files();
                return Err(Unavailable::Io);
            }
        }
        Ok(endpoint)
    }

    /// The socket's own absolute path, in the session's folder.
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// The name the child's `WAYLAND_DISPLAY` carries: the socket's short
    /// name in the run folder when it has one, else its own path. UTF-8
    /// either way (`names`).
    pub fn name(&self) -> &Path {
        self.link.as_deref().unwrap_or(&self.path)
    }

    /// True while the file at the socket's path is the socket bound here.
    fn still_bound(&self) -> bool {
        fs::symlink_metadata(&self.path).map_or(false, |md| (md.dev(), md.ino()) == self.id)
    }

    /// Keep the short name, when there is one: made again once it is gone (a
    /// cleaner of /tmp, a removal by hand), until `remove` runs. Anything in
    /// its place is left (the link is never made over it). The run folder is
    /// checked first, as a client of the holder checks it (a real folder, this
    /// user's, open to nobody else): a cleaner of /tmp can take the folder
    /// too, and another user can make one of that name first, and no link of
    /// this session's is ever made in theirs. The holder calls it every tick,
    /// just after it has bound its own socket in the run folder again if that
    /// was gone, the folder made again with its checks (`serve.rs`,
    /// `keep_endpoint`); while the folder is not there, or not private, the
    /// next tick tries again.
    pub fn keep(&self) {
        let Some(link) = &self.link else { return };
        let removed = lock(&self.removed);
        if *removed {
            return;
        }
        let Some(run) = link.parent() else { return };
        if crate::transport::check_dir(run).is_ok() {
            let _ = std::os::unix::fs::symlink(&self.path, link);
        }
    }

    /// Mark the short name, when there is one and it still names the
    /// socket, as used now, so a cleaner of old files in /tmp does not take
    /// it from a long session. The holder calls it every `TOUCH_EVERY`, as it
    /// marks its own socket.
    pub fn touch(&self) {
        let Some(link) = &self.link else { return };
        if !links_to(link, &self.path) {
            return;
        }
        if let Ok(c) = CString::new(link.as_os_str().as_bytes()) {
            unsafe {
                libc::utimensat(libc::AT_FDCWD, c.as_ptr(), std::ptr::null(), libc::AT_SYMLINK_NOFOLLOW);
            }
        }
    }

    /// Remove the socket file, if it is still the one bound here, and its
    /// short name, if it still names it; neither is made again after.
    pub fn remove(&self) {
        let mut removed = lock(&self.removed);
        *removed = true;
        self.remove_files();
    }

    fn remove_files(&self) {
        if let Some(link) = &self.link {
            if links_to(link, &self.path) {
                let _ = fs::remove_file(link);
            }
        }
        if self.still_bound() {
            let _ = fs::remove_file(&self.path);
        }
    }
}

/// Where the socket's picture comes from: a PNG's bytes, or None.
pub type Picture = Box<dyn Fn() -> Option<Vec<u8>> + Send + Sync>;

/// The session's current picture as the socket serves it: a PNG in the
/// session's picture folder beside `store`, read with every check of the
/// clipboard stand-in (`clip::current_picture`); a JPEG, or none, is no
/// picture here.
pub fn session_picture(store: PathBuf, sid: String) -> Picture {
    Box::new(move || match crate::clip::current_picture(&store, &sid, euid()) {
        Some((crate::paste::Kind::Png, bytes)) => Some(bytes),
        _ => None,
    })
}

/// The socket's server: one thread that accepts, one that serves the client
/// whose turn it is, and one that writes a picture.
pub struct Server {
    endpoint: Arc<Endpoint>,
    picture: Picture,
    peer_ok: fn(u32) -> bool,
    /// True while a client is served.
    busy: Mutex<bool>,
    freed: Condvar,
    /// True while a picture is written.
    writing: Arc<AtomicBool>,
}

fn same_user(uid: u32) -> bool {
    crate::transport::peer_allowed(uid, euid())
}

impl Server {
    /// Serve `endpoint` from a thread of its own, for the rest of the
    /// process, with this user's connections only.
    pub fn start(endpoint: Arc<Endpoint>, picture: Picture) -> io::Result<()> {
        Server::start_checking(endpoint, picture, same_user)
    }

    /// The same, with `peer_ok` as the check of a connection's peer user id:
    /// a test gives one that refuses, to stand in for another user.
    pub fn start_checking(endpoint: Arc<Endpoint>, picture: Picture, peer_ok: fn(u32) -> bool) -> io::Result<()> {
        let server = Arc::new(Server { endpoint, picture, peer_ok, busy: Mutex::new(false), freed: Condvar::new(), writing: Arc::new(AtomicBool::new(false)) });
        thread::Builder::new().name("wayland".to_string()).spawn(move || server.accept_loop()).map(|_| ())
    }

    fn accept_loop(self: Arc<Self>) {
        loop {
            let stream = match self.endpoint.listener.accept() {
                Ok((s, _)) => s,
                Err(_) => {
                    thread::sleep(ACCEPT_AGAIN);
                    continue;
                }
            };
            // Another user's connection is closed before a byte either way.
            match crate::transport::peer_uid(stream.as_raw_fd()) {
                Ok(uid) if (self.peer_ok)(uid) => {}
                _ => continue,
            }
            let turn = match Turn::take(&self) {
                Some(t) => t,
                // A second client while the first holds on: closed unread.
                None => continue,
            };
            let me = Arc::clone(&self);
            // A thread that cannot start drops its closure: the turn is given
            // back and the connection closed.
            let _ = thread::Builder::new().name("wayland-client".to_string()).spawn(move || {
                let _turn = turn;
                Client::new(&me, stream).run();
            });
        }
    }

    /// Write `bytes` into `fd` from a thread of its own, unless a picture is
    /// being written already: then `fd` is closed unwritten.
    fn give(&self, fd: OwnedFd, bytes: Arc<Vec<u8>>) {
        if self.writing.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
            return;
        }
        let gate = Writing(Arc::clone(&self.writing));
        let _ = thread::Builder::new().name("wayland-picture".to_string()).spawn(move || {
            let _gate = gate;
            let _ = write_within(&fd, &bytes, WRITE_WITHIN);
        });
    }
}

/// A client's turn: given back when dropped, however its thread ends.
struct Turn(Arc<Server>);

impl Turn {
    /// The turn, once no client is served, waiting at most
    /// `SECOND_CLIENT_WAIT`; None when another client still holds it.
    fn take(server: &Arc<Server>) -> Option<Turn> {
        let deadline = Instant::now() + SECOND_CLIENT_WAIT;
        let mut busy = lock(&server.busy);
        while *busy {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return None;
            }
            busy = server.freed.wait_timeout(busy, left).map(|(g, _)| g).unwrap_or_else(|p| p.into_inner().0);
        }
        *busy = true;
        Some(Turn(Arc::clone(server)))
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        *lock(&self.0.busy) = false;
        self.0.freed.notify_all();
    }
}

/// The picture writer's hold, given back when dropped.
struct Writing(Arc<AtomicBool>);

impl Drop for Writing {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Write all of `bytes` into `fd` within `within`, however slowly it is read;
/// `fd` is made non-blocking for that (a pipe a client passed). Then the
/// caller closes it.
pub fn write_within(fd: &OwnedFd, bytes: &[u8], within: Duration) -> io::Result<()> {
    let raw = fd.as_raw_fd();
    let flags = unsafe { libc::fcntl(raw, libc::F_GETFL) };
    if flags < 0 || unsafe { libc::fcntl(raw, libc::F_SETFL, flags | libc::O_NONBLOCK) } < 0 {
        return Err(io::Error::last_os_error());
    }
    let deadline = Instant::now() + within;
    let mut at = 0;
    while at < bytes.len() {
        let rest = &bytes[at..];
        let n = unsafe { libc::write(raw, rest.as_ptr().cast(), rest.len()) };
        if n > 0 {
            at += n as usize;
            continue;
        }
        if n == 0 {
            return Err(io::Error::new(io::ErrorKind::WriteZero, "the reader took no bytes"));
        }
        let e = io::Error::last_os_error();
        match e.kind() {
            io::ErrorKind::Interrupted => {}
            io::ErrorKind::WouldBlock => wait_writable(raw, deadline)?,
            _ => return Err(e),
        }
    }
    Ok(())
}

fn wait_writable(fd: RawFd, deadline: Instant) -> io::Result<()> {
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(io::Error::new(io::ErrorKind::TimedOut, "the reader did not take the picture in time"));
        }
        let ms = left.as_millis().clamp(1, i32::MAX as u128) as libc::c_int;
        let mut p = libc::pollfd { fd, events: libc::POLLOUT, revents: 0 };
        let r = unsafe { libc::poll(&mut p, 1, ms) };
        if r > 0 {
            // Room, or an error or hang-up the next write reports.
            return Ok(());
        }
        if r < 0 {
            let e = io::Error::last_os_error();
            if e.kind() != io::ErrorKind::Interrupted {
                return Err(e);
            }
        }
    }
}

/// What one read took: its bytes, and whether file descriptors were left
/// out for want of room.
struct Received {
    bytes: usize,
    truncated: bool,
}

/// One read from `fd` into `buf`, every file descriptor that came with it
/// owned at once in `fds` (close-on-exec), so each is closed whatever happens
/// next.
fn recv_with_fds(fd: RawFd, buf: &mut [u8], fds: &mut VecDeque<OwnedFd>) -> io::Result<Received> {
    // Aligned for a cmsghdr, with room for FD_ROOM descriptors.
    let mut control = [0u64; 32];
    let room = unsafe { libc::CMSG_SPACE((FD_ROOM * std::mem::size_of::<libc::c_int>()) as libc::c_uint) } as usize;
    let room = room.min(std::mem::size_of_val(&control));
    let mut iov = libc::iovec { iov_base: buf.as_mut_ptr().cast(), iov_len: buf.len() };
    let mut msg: libc::msghdr = unsafe { std::mem::zeroed() };
    msg.msg_iov = &mut iov;
    msg.msg_iovlen = 1;
    msg.msg_control = control.as_mut_ptr().cast();
    msg.msg_controllen = room as _;
    let n = unsafe { libc::recvmsg(fd, &mut msg, libc::MSG_CMSG_CLOEXEC) };
    if n < 0 {
        return Err(io::Error::last_os_error());
    }
    unsafe {
        let mut c = libc::CMSG_FIRSTHDR(&msg);
        while !c.is_null() {
            if (*c).cmsg_level == libc::SOL_SOCKET && (*c).cmsg_type == libc::SCM_RIGHTS {
                let data = libc::CMSG_DATA(c) as *const libc::c_int;
                let len = ((*c).cmsg_len as usize).saturating_sub(libc::CMSG_LEN(0) as usize);
                for i in 0..len / std::mem::size_of::<libc::c_int>() {
                    fds.push_back(OwnedFd::from_raw_fd(std::ptr::read_unaligned(data.add(i))));
                }
            }
            c = libc::CMSG_NXTHDR(&msg, c);
        }
    }
    Ok(Received { bytes: n as usize, truncated: msg.msg_flags & libc::MSG_CTRUNC != 0 })
}

/// A protocol error: the `wl_display.error` the connection ends with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Fatal {
    object: u32,
    code: u32,
    text: &'static str,
}

fn fatal<T>(object: u32, code: u32, text: &'static str) -> Result<T, Fatal> {
    Err(Fatal { object, code, text })
}

/// The arguments of one request, read in order.
struct Args<'b> {
    body: &'b [u8],
    at: usize,
}

const MALFORMED: Fatal = Fatal { object: DISPLAY, code: INVALID_METHOD, text: "a request's arguments break its signature" };

impl<'b> Args<'b> {
    fn uint(&mut self) -> Result<u32, Fatal> {
        let end = self.at + 4;
        let b = self.body.get(self.at..end).ok_or(MALFORMED)?;
        self.at = end;
        Ok(u32::from_ne_bytes([b[0], b[1], b[2], b[3]]))
    }

    /// A string that may not be null: UTF-8, ended by its NUL, with no other.
    fn string(&mut self) -> Result<String, Fatal> {
        let len = self.uint()? as usize;
        if len == 0 {
            return Err(MALFORMED);
        }
        if len > MAX_STRING {
            return fatal(DISPLAY, NO_MEMORY, "a string is over 256 bytes");
        }
        let padded = (len + 3) & !3;
        let b = self.body.get(self.at..self.at + padded).ok_or(MALFORMED)?;
        self.at += padded;
        let (text, end) = b[..len].split_at(len - 1);
        if end != [0] || text.contains(&0) {
            return Err(MALFORMED);
        }
        String::from_utf8(text.to_vec()).map_err(|_| MALFORMED)
    }

    /// Nothing may follow the last argument.
    fn end(&self) -> Result<(), Fatal> {
        if self.at == self.body.len() {
            Ok(())
        } else {
            Err(MALFORMED)
        }
    }
}

/// One argument of an event.
enum Arg<'a> {
    U(u32),
    S(&'a str),
}

/// The objects a connection holds.
#[derive(Clone)]
enum Obj {
    Display,
    Registry,
    Seat { version: u32 },
    Manager { wlr: bool, version: u32 },
    Device { wlr: bool, version: u32 },
    Source { wlr: bool, used: bool, offers: u32 },
    /// An offer of the session's picture: made only when there is one.
    Offer { picture: Arc<Vec<u8>> },
}

/// One connection being served.
struct Client<'s> {
    server: &'s Server,
    stream: UnixStream,
    objects: HashMap<u32, Obj>,
    fds: VecDeque<OwnedFd>,
    inbox: Vec<u8>,
    out: Vec<u8>,
    next_offer: u32,
    /// The session's picture, read once for this connection at its first data device.
    picture: Option<Option<Arc<Vec<u8>>>>,
}

impl<'s> Client<'s> {
    fn new(server: &'s Server, stream: UnixStream) -> Client<'s> {
        let mut objects = HashMap::new();
        objects.insert(DISPLAY, Obj::Display);
        Client { server, stream, objects, fds: VecDeque::new(), inbox: Vec::new(), out: Vec::new(), next_offer: SERVER_ID_START, picture: None }
    }

    fn run(&mut self) {
        let deadline = Instant::now() + LIFETIME;
        if self.stream.set_write_timeout(Some(EVENTS_WITHIN)).is_err() {
            return;
        }
        let mut buf = vec![0u8; MAX_MESSAGE];
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() || self.stream.set_read_timeout(Some(left.min(IDLE))).is_err() {
                return;
            }
            let got = match recv_with_fds(self.stream.as_raw_fd(), &mut buf, &mut self.fds) {
                Ok(r) => r,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                // Its time ran out, or the connection failed.
                Err(_) => return,
            };
            if got.bytes == 0 {
                return;
            }
            let step = if got.truncated || self.fds.len() > MAX_FDS {
                fatal(DISPLAY, NO_MEMORY, "too many file descriptors")
            } else {
                self.inbox.extend_from_slice(&buf[..got.bytes]);
                self.take_messages()
            };
            if let Err(f) = step {
                self.event(DISPLAY, 0, &[Arg::U(f.object), Arg::U(f.code), Arg::S(f.text)]);
                let _ = self.flush();
                return;
            }
            if self.flush().is_err() {
                return;
            }
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        if self.out.is_empty() {
            return Ok(());
        }
        let out = std::mem::take(&mut self.out);
        self.stream.write_all(&out)
    }

    /// Every whole message in the inbox, in order.
    fn take_messages(&mut self) -> Result<(), Fatal> {
        while self.inbox.len() >= 8 {
            let object = u32::from_ne_bytes([self.inbox[0], self.inbox[1], self.inbox[2], self.inbox[3]]);
            let word = u32::from_ne_bytes([self.inbox[4], self.inbox[5], self.inbox[6], self.inbox[7]]);
            let size = (word >> 16) as usize;
            let opcode = word & 0xffff;
            if !(8..=MAX_MESSAGE).contains(&size) || size % 4 != 0 {
                return fatal(DISPLAY, INVALID_METHOD, "a message's size breaks the wire format or is over 4096 bytes");
            }
            if self.inbox.len() < size {
                break;
            }
            let body: Vec<u8> = self.inbox[8..size].to_vec();
            self.inbox.drain(..size);
            self.request(object, opcode, &body)?;
        }
        Ok(())
    }

    fn event(&mut self, object: u32, opcode: u32, args: &[Arg]) {
        let mut body: Vec<u8> = Vec::new();
        for a in args {
            match a {
                Arg::U(n) => body.extend_from_slice(&n.to_ne_bytes()),
                Arg::S(s) => {
                    let len = s.len() + 1;
                    body.extend_from_slice(&(len as u32).to_ne_bytes());
                    body.extend_from_slice(s.as_bytes());
                    body.resize(body.len() + 1 + ((4 - len % 4) % 4), 0);
                }
            }
        }
        let size = (8 + body.len()) as u32;
        self.out.extend_from_slice(&object.to_ne_bytes());
        self.out.extend_from_slice(&((size << 16) | opcode).to_ne_bytes());
        self.out.extend_from_slice(&body);
    }

    /// A new id the client names: in its own range, not taken, and room for it.
    fn check_new(&self, id: u32) -> Result<(), Fatal> {
        if id <= DISPLAY || id >= SERVER_ID_START || self.objects.contains_key(&id) {
            return fatal(DISPLAY, INVALID_OBJECT, "a new id is taken or out of the client's range");
        }
        if self.objects.len() >= MAX_OBJECTS {
            return fatal(DISPLAY, NO_MEMORY, "a connection holds at most 64 objects");
        }
        Ok(())
    }

    /// A client's object goes, and the client is told its id is free.
    fn destroy(&mut self, id: u32) {
        self.objects.remove(&id);
        self.event(DISPLAY, 1, &[Arg::U(id)]);
    }

    fn picture(&mut self) -> Option<Arc<Vec<u8>>> {
        if self.picture.is_none() {
            let read = (self.server.picture)().filter(|b| !b.is_empty() && b.len() <= MAX_PICTURE).map(Arc::new);
            self.picture = Some(read);
        }
        self.picture.clone().flatten()
    }

    fn request(&mut self, object: u32, opcode: u32, body: &[u8]) -> Result<(), Fatal> {
        let obj = match self.objects.get(&object) {
            Some(o) => o.clone(),
            None => return fatal(DISPLAY, INVALID_OBJECT, "a request names no object of this connection"),
        };
        let mut a = Args { body, at: 0 };
        let unknown = Fatal { object, code: INVALID_METHOD, text: "no such request on this object" };
        match obj {
            Obj::Display => match opcode {
                // sync: done at once, and the callback's id is free again.
                0 => {
                    let id = a.uint()?;
                    a.end()?;
                    self.check_new(id)?;
                    self.event(id, 0, &[Arg::U(0)]);
                    self.event(DISPLAY, 1, &[Arg::U(id)]);
                }
                // get_registry: the three globals.
                1 => {
                    let id = a.uint()?;
                    a.end()?;
                    self.check_new(id)?;
                    self.objects.insert(id, Obj::Registry);
                    for (name, interface, version) in GLOBALS {
                        self.event(id, 0, &[Arg::U(name), Arg::S(interface), Arg::U(version)]);
                    }
                }
                _ => return Err(unknown),
            },
            Obj::Registry => match opcode {
                0 => {
                    let name = a.uint()?;
                    let interface = a.string()?;
                    let version = a.uint()?;
                    let id = a.uint()?;
                    a.end()?;
                    let global = match GLOBALS.iter().find(|g| g.0 == name && g.1 == interface && (1..=g.2).contains(&version)) {
                        Some(g) => g.1,
                        None => return fatal(DISPLAY, INVALID_OBJECT, "a bind names no global of that interface and version"),
                    };
                    self.check_new(id)?;
                    match global {
                        SEAT => {
                            self.objects.insert(id, Obj::Seat { version });
                            self.event(id, 0, &[Arg::U(0)]);
                            if version >= 2 {
                                self.event(id, 1, &[Arg::S("seat0")]);
                            }
                        }
                        EXT_MANAGER => {
                            self.objects.insert(id, Obj::Manager { wlr: false, version });
                        }
                        _ => {
                            self.objects.insert(id, Obj::Manager { wlr: true, version });
                        }
                    }
                }
                _ => return Err(unknown),
            },
            Obj::Seat { version } => match opcode {
                0..=2 => {
                    let _ = a.uint()?;
                    a.end()?;
                    return fatal(object, SEAT_MISSING_CAPABILITY, "this seat has no pointer, keyboard or touch");
                }
                3 if version >= 5 => {
                    a.end()?;
                    self.destroy(object);
                }
                _ => return Err(unknown),
            },
            Obj::Manager { wlr, version } => match opcode {
                0 => {
                    let id = a.uint()?;
                    a.end()?;
                    self.check_new(id)?;
                    self.objects.insert(id, Obj::Source { wlr, used: false, offers: 0 });
                }
                1 => {
                    let id = a.uint()?;
                    let seat = a.uint()?;
                    a.end()?;
                    self.check_new(id)?;
                    if !matches!(self.objects.get(&seat), Some(Obj::Seat { .. })) {
                        return fatal(DISPLAY, INVALID_OBJECT, "get_data_device names no seat");
                    }
                    self.objects.insert(id, Obj::Device { wlr, version });
                    self.offer_selection(id, wlr, version)?;
                }
                2 => {
                    a.end()?;
                    self.destroy(object);
                }
                _ => return Err(unknown),
            },
            Obj::Device { wlr, version } => match opcode {
                0 => {
                    let source = a.uint()?;
                    a.end()?;
                    self.set_selection(object, wlr, source)?;
                }
                2 if !wlr || version >= 2 => {
                    let source = a.uint()?;
                    a.end()?;
                    self.set_selection(object, wlr, source)?;
                }
                1 => {
                    a.end()?;
                    self.destroy(object);
                }
                _ => return Err(unknown),
            },
            Obj::Source { used, .. } => match opcode {
                0 => {
                    let _type = a.string()?;
                    a.end()?;
                    if used {
                        return fatal(object, SOURCE_INVALID_OFFER, "a data source offers nothing once it is set");
                    }
                    if let Some(Obj::Source { offers, .. }) = self.objects.get_mut(&object) {
                        *offers += 1;
                        if *offers > MAX_SOURCE_OFFERS {
                            return fatal(DISPLAY, NO_MEMORY, "a data source offers at most 16 types");
                        }
                    }
                }
                1 => {
                    a.end()?;
                    self.destroy(object);
                }
                _ => return Err(unknown),
            },
            Obj::Offer { picture } => match opcode {
                0 => {
                    let asked = a.string()?;
                    a.end()?;
                    let fd = match self.fds.pop_front() {
                        Some(fd) => fd,
                        None => return fatal(DISPLAY, INVALID_METHOD, "receive came with no file descriptor"),
                    };
                    if asked == PNG {
                        self.server.give(fd, picture);
                    } else {
                        // Any other type: the reader gets nothing.
                        drop(fd);
                    }
                }
                // An id of the server's own: no delete_id for it.
                1 => {
                    a.end()?;
                    self.objects.remove(&object);
                }
                _ => return Err(unknown),
            },
        }
        Ok(())
    }

    /// A new data device's selection: the picture, offered as `image/png`
    /// alone, or none; and an empty primary selection.
    fn offer_selection(&mut self, device: u32, wlr: bool, version: u32) -> Result<(), Fatal> {
        match self.picture() {
            Some(bytes) => {
                if self.objects.len() >= MAX_OBJECTS {
                    return fatal(DISPLAY, NO_MEMORY, "a connection holds at most 64 objects");
                }
                let offer = self.next_offer;
                self.next_offer = match offer.checked_add(1) {
                    Some(n) => n,
                    None => return fatal(DISPLAY, NO_MEMORY, "no server id is left"),
                };
                self.objects.insert(offer, Obj::Offer { picture: bytes });
                self.event(device, 0, &[Arg::U(offer)]);
                self.event(offer, 0, &[Arg::S(PNG)]);
                self.event(device, 1, &[Arg::U(offer)]);
            }
            None => self.event(device, 1, &[Arg::U(0)]),
        }
        if !wlr || version >= 2 {
            self.event(device, 3, &[Arg::U(0)]);
        }
        Ok(())
    }

    /// A copy: the client's source is cancelled at once, and the selection
    /// stays the session's picture. Null sets nothing.
    fn set_selection(&mut self, device: u32, wlr: bool, source: u32) -> Result<(), Fatal> {
        if source == 0 {
            return Ok(());
        }
        match self.objects.get_mut(&source) {
            Some(Obj::Source { wlr: w, used, .. }) if *w == wlr => {
                if *used {
                    return fatal(device, DEVICE_USED_SOURCE, "a data source is set once");
                }
                *used = true;
            }
            _ => return fatal(DISPLAY, INVALID_OBJECT, "a selection names no data source of its own kind"),
        }
        self.event(source, 1, &[]);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The bounds, as the module comment and the protocol section give them.
    #[test]
    fn the_bounds_are_the_documented_ones() {
        assert_eq!((MAX_PATH_BYTES, MAX_MESSAGE, MAX_STRING, MAX_OBJECTS, MAX_FDS, MAX_SOURCE_OFFERS), (107, 4096, 256, 64, 4, 16));
        assert_eq!(MAX_PICTURE, crate::paste::MAX_PICTURE as usize);
        assert_eq!((IDLE_RELEASE, LIFETIME_RELEASE, WRITE_WITHIN_RELEASE, SECOND_CLIENT_WAIT, EVENTS_WITHIN), (Duration::from_secs(10), Duration::from_secs(60), Duration::from_secs(10), Duration::from_secs(2), Duration::from_secs(5)));
        assert_eq!(GLOBALS, [(1, "wl_seat", 7), (2, "ext_data_control_manager_v1", 1), (3, "zwlr_data_control_manager_v1", 2)]);
        assert_eq!((CAP, SOCKET, LINK_PREFIX, DISPLAY_VAR, BUS_VAR, NO_SESSION_BUS), ("wayland", "wl", "wl-", "WAYLAND_DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "unix:path=/dev/null"));
    }

    /// The socket's own path when it fits a socket address (107 bytes with
    /// `/wl`); one byte more and the child is given a short name in the run
    /// folder; a session folder whose name makes even that too long gets
    /// none; and a relative one gets none.
    #[test]
    fn a_socket_path_over_107_bytes_gets_a_short_name_in_the_run_folder() {
        let fits = format!("/{}", "a".repeat(MAX_PATH_BYTES - 4));
        let run = Path::new("/tmp/aicc-1000");
        let named = names(Path::new(&fits), run).expect("a path that fits");
        assert_eq!((named.socket.as_os_str().len(), named.link), (107, None));
        // A home folder of 24 bytes, a device id and a session id of 32.
        let deep = format!("/home/{}/.aicc/{}/sessions/ag{}", "u".repeat(18), "d".repeat(32), "0".repeat(30));
        let named = names(Path::new(&deep), run).expect("a path that does not fit");
        assert_eq!(named.socket.as_os_str().len(), 108);
        assert_eq!(named.link, Some(run.join(format!("wl-ag{}", "0".repeat(30)))));
        assert!(named.link.as_ref().map_or(0, |l| l.as_os_str().len()) <= MAX_PATH_BYTES);
        let unnameable = format!("/{}/{}", "a".repeat(20), "s".repeat(90));
        assert_eq!(names(Path::new(&unnameable), run), Err(Unavailable::PathTooLong));
        assert_eq!(names(Path::new("sessions/rm0"), run), Err(Unavailable::Io));
        let words: Vec<&str> = [Unavailable::PathTooLong, Unavailable::NotPrivate, Unavailable::InTheWay, Unavailable::Io].iter().map(|u| u.word()).collect();
        assert_eq!(words, ["path-too-long", "not-private", "in-the-way", "io"]);
    }

    /// A string argument: its NUL counted, padded to four bytes; a null, an
    /// unended, an over-long or a non-UTF-8 one is refused, and so is a body
    /// with bytes past its last argument.
    #[test]
    fn a_string_argument_is_read_by_the_wire_rules() {
        let mut body = 6u32.to_ne_bytes().to_vec();
        body.extend_from_slice(b"image\0\0\0");
        let mut a = Args { body: &body, at: 0 };
        assert_eq!(a.string(), Ok("image".to_string()));
        assert_eq!(a.end(), Ok(()));
        let read = |len: u32, bytes: &[u8]| {
            let mut body = len.to_ne_bytes().to_vec();
            body.extend_from_slice(bytes);
            let mut a = Args { body: &body, at: 0 };
            a.string().and_then(|s| a.end().map(|()| s))
        };
        assert_eq!(read(0, b""), Err(MALFORMED), "a null string");
        assert_eq!(read(4, b"abcd"), Err(MALFORMED), "no NUL at its end");
        assert_eq!(read(4, b"a\0c\0"), Err(MALFORMED), "a NUL inside");
        assert_eq!(read(3, b"\xff\xfe\0\0"), Err(MALFORMED), "not UTF-8");
        assert_eq!(read(8, b"abc\0"), Err(MALFORMED), "shorter than its length");
        assert_eq!(read(4, b"abc\0\0\0\0\0"), Err(MALFORMED), "bytes past the last argument");
        let long = vec![b'a'; MAX_STRING];
        assert_eq!(read(MAX_STRING as u32 + 1, &long), Err(Fatal { object: DISPLAY, code: NO_MEMORY, text: "a string is over 256 bytes" }));
        let mut longest = vec![b'a'; MAX_STRING - 1];
        longest.push(0);
        assert_eq!(read(MAX_STRING as u32, &longest).map(|s| s.len()), Ok(MAX_STRING - 1));
    }
}
