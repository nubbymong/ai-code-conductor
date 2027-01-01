//! The holder's loopback port for a session's tool events (capability
//! `hook-http`, ADR-061; protocol section 15, "The tool events port").
//!
//! The one file of the helper's source that uses the standard library's
//! networking (CI, the "No networking" step): it listens on 127.0.0.1, on a
//! port the system picks, and does nothing else with the network. The holder
//! opens it only when started with `--hook-port`, only when the app asks,
//! before the launch, and it stays bound until the holder's process ends,
//! whatever taking a connection reports: a port that was let go could be
//! taken by another program, which the CLI would then ask before a tool call.
//!
//! One request a connection, answered with a status and no body. The token is
//! checked from the head, before any of the body is looked at or waited for;
//! what of a refused request's body came in the same read as the head is
//! thrown away. This does its own framing and nothing else: the event in a
//! body is read by the holder, with `hook::event_from`, as the hook mode's is.

use crate::random;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, Shutdown, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

/// The capability that says the holder takes `hook.listen`.
pub const CAP: &str = "hook-http";
pub const LISTEN: &str = "hook.listen";
pub const LISTENING: &str = "hook.listening";
/// The one path a request is made to.
pub const PATH: &str = "/event";
/// The header that carries the token; a header's name is read in any case.
pub const TOKEN_HEADER: &str = "x-ccc-hook-token";
/// The two kinds of event that come this way, where the launch declared them.
pub const KINDS: [&str; 2] = ["PreToolUse", "PostToolUse"];
/// The token's random bytes, sent as hex.
pub const TOKEN_BYTES: usize = 32;
/// The most a request's head may be.
pub const HEAD_MAX: usize = 8 * 1024;
/// The most a body may be: what the hook mode reads at most.
pub const BODY_MAX: usize = crate::hook::MAX_STDIN;
/// The most the bodies held at once may add up to.
pub const BODIES_MAX: usize = 8 * 1024 * 1024;
/// The most connections served at once.
pub const CONNECTIONS_MAX: usize = 32;
/// The most a whole request may take.
pub const DEADLINE: Duration = Duration::from_secs(2);
/// A connection this old that has not shown the token gives up its place when
/// none is free. A caller with the token sends it at once.
const GRACE: Duration = Duration::from_millis(100);
/// How often a free place is looked for, and the longest a head is waited
/// for before its connection's place and time are looked at again.
const LOOK: Duration = Duration::from_millis(5);
/// How long what a caller still sends is read and thrown away after its
/// answer: closing with it unread can lose the answer.
const LINGER: Duration = Duration::from_millis(100);

/// What the holder does for a request that showed the token. The caller is
/// answered the same whatever it does.
pub trait Events: Send + Sync {
    /// A whole body, and how long since its connection was taken.
    fn event(&self, body: &[u8], spent: Duration);
    /// A body that is not kept: it is over `BODY_MAX`, found no room in its
    /// time, or did not come whole.
    fn refused(&self);
}

/// Where a holder listens, and the token a request must show there. The token
/// is in this process's memory only, and goes when the process does.
pub struct Listening {
    pub port: u16,
    pub token: String,
}

/// Listen on 127.0.0.1, on a port the system picks, with a token made now,
/// and serve until this process ends.
pub fn open(events: Arc<dyn Events>) -> io::Result<Listening> {
    let token = random::hex(TOKEN_BYTES)?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let port = listener.local_addr()?.port();
    let server = Arc::new(Server { events, token: token.clone(), host: format!("127.0.0.1:{port}"), places: Places::default(), bodies: Bodies::default() });
    thread::Builder::new().spawn(move || server.accept_on(&listener))?;
    Ok(Listening { port, token })
}

struct Server {
    events: Arc<dyn Events>,
    token: String,
    /// The one `Host` a request may name.
    host: String,
    places: Places,
    bodies: Bodies,
}

/// The connections being served.
#[derive(Default)]
struct Places {
    held: Mutex<Vec<Arc<Place>>>,
    freed: Condvar,
}

struct Place {
    since: Instant,
    /// The token was shown: this connection keeps its place.
    shown: AtomicBool,
    /// Its place was given to another: it ends.
    dropped: AtomicBool,
}

impl Places {
    /// A place for a new connection. With none free, the oldest one that has
    /// not shown the token gives its own up once it is `GRACE` old; with all
    /// of them shown, this waits for one to end.
    fn take(&self) -> Arc<Place> {
        let mut held = lock(&self.held);
        while held.len() >= CONNECTIONS_MAX {
            let oldest = held.iter().position(|p| !p.shown.load(Ordering::SeqCst));
            match oldest {
                Some(i) if held[i].since.elapsed() >= GRACE => held.remove(i).dropped.store(true, Ordering::SeqCst),
                _ => held = self.freed.wait_timeout(held, LOOK).unwrap_or_else(PoisonError::into_inner).0,
            }
        }
        let place = Arc::new(Place { since: Instant::now(), shown: AtomicBool::new(false), dropped: AtomicBool::new(false) });
        held.push(Arc::clone(&place));
        place
    }

    fn free(&self, place: &Arc<Place>) {
        lock(&self.held).retain(|p| !Arc::ptr_eq(p, place));
        self.freed.notify_all();
    }
}

/// A connection's place, given back when dropped: whatever ends its thread, a
/// panic included.
struct Seat(Arc<Server>, Arc<Place>);

impl Drop for Seat {
    fn drop(&mut self) {
        self.0.places.free(&self.1);
    }
}

/// The bytes of the bodies held, at most `BODIES_MAX`.
#[derive(Default)]
struct Bodies {
    held: Mutex<usize>,
    freed: Condvar,
}

impl Bodies {
    /// Room for `n` bytes, waited for until `until`; given back when dropped.
    fn room(&self, n: usize, until: Instant) -> Option<Room<'_>> {
        let mut held = lock(&self.held);
        while *held + n > BODIES_MAX {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return None;
            }
            held = self.freed.wait_timeout(held, left).unwrap_or_else(PoisonError::into_inner).0;
        }
        *held += n;
        Some(Room(self, n))
    }
}

struct Room<'a>(&'a Bodies, usize);

impl Drop for Room<'_> {
    fn drop(&mut self) {
        *lock(&self.0.held) -= self.1;
        self.0.freed.notify_all();
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Server {
    /// Take connections until the process ends.
    fn accept_on(self: Arc<Self>, listener: &TcpListener) -> ! {
        let mut failing = debug_accept_failures();
        loop {
            let taken = if failing > 0 {
                failing -= 1;
                Err(io::Error::from(io::ErrorKind::Other))
            } else {
                listener.accept()
            };
            let stream = match taken {
                Ok((stream, _)) => stream,
                // A passing failure: wait a moment and listen again.
                Err(_) => {
                    thread::sleep(Duration::from_millis(50));
                    continue;
                }
            };
            let seat = Seat(Arc::clone(&self), self.places.take());
            let served = thread::Builder::new().spawn(move || {
                let seat = seat;
                seat.0.serve(&stream, &seat.1);
            });
            if served.is_err() {
                // The connection and its place went with the closure.
                thread::sleep(Duration::from_millis(50));
            }
        }
    }

    /// One connection: one request, one answer, the whole in `DEADLINE`.
    fn serve(&self, stream: &TcpStream, place: &Place) {
        let until = place.since + DEADLINE;
        // A read takes what is there and never waits: `readable` waits.
        if stream.set_nonblocking(true).is_err() {
            return;
        }
        let (head, mut body) = match read_head(stream, until, place) {
            Some(Ok(read)) => read,
            Some(Err(status)) => return answer(stream, status),
            None => return,
        };
        let length = match self.check(&head, place) {
            Ok(length) => length,
            Err(status) => return answer(stream, status),
        };
        // From here the token was right and the head was this port's: the
        // answer is the empty 200, and a body that is not kept is counted.
        let mut chunk = vec![0u8; 64 * 1024];
        if length > BODY_MAX {
            // Read and thrown away, so the answer reaches the caller.
            let mut left = length.saturating_sub(body.len());
            while left > 0 {
                let Some(n) = read_by(stream, &mut chunk, until) else { break };
                left = left.saturating_sub(n);
            }
            return self.not_kept(stream);
        }
        // No room for it before its time was up.
        let Some(room) = self.bodies.room(length, until) else { return self.not_kept(stream) };
        body.reserve(length.saturating_sub(body.len()));
        while body.len() < length {
            // It did not come whole: its time is up, or the caller has gone.
            // Its room is given back before the answer, which may linger.
            let Some(n) = read_by(stream, &mut chunk, until) else {
                drop(body);
                drop(room);
                return self.not_kept(stream);
            };
            body.extend_from_slice(&chunk[..n]);
        }
        // What came after the body is another request, and is not read.
        body.truncate(length);
        self.events.event(&body, place.since.elapsed());
        drop(body);
        drop(room);
        answer(stream, 200);
    }

    /// A body that is not kept: counted, and answered as one that was.
    fn not_kept(&self, stream: &TcpStream) {
        self.events.refused();
        answer(stream, 200);
    }

    /// The body's length, from a head that is this port's. The token is
    /// looked at first, so a caller without it is told nothing more.
    fn check(&self, head: &[u8], place: &Place) -> Result<usize, u16> {
        let text = std::str::from_utf8(head).map_err(|_| 400u16)?;
        let mut lines = text.split("\r\n");
        let first = lines.next().unwrap_or_default();
        let (mut tokens, mut hosts, mut lengths) = (Vec::new(), Vec::new(), Vec::new());
        let (mut origin, mut encoded, mut bare) = (false, false, false);
        for line in lines {
            let Some((name, value)) = line.split_once(':') else {
                bare = true;
                continue;
            };
            let value = value.trim_matches(|c: char| c == ' ' || c == '\t');
            if name.eq_ignore_ascii_case(TOKEN_HEADER) {
                tokens.push(value);
            } else if name.eq_ignore_ascii_case("host") {
                hosts.push(value);
            } else if name.eq_ignore_ascii_case("content-length") {
                lengths.push(value);
            } else if name.eq_ignore_ascii_case("origin") {
                // A page in a browser names where it is from; the CLI does not.
                origin = true;
            } else if name.eq_ignore_ascii_case("transfer-encoding") {
                encoded = true;
            }
        }
        if !matches!(tokens[..], [given] if same_token(given.as_bytes(), self.token.as_bytes())) {
            return Err(401);
        }
        place.shown.store(true, Ordering::SeqCst);
        let mut parts = first.split(' ');
        let (method, path, version) = (parts.next(), parts.next(), parts.next());
        if parts.next().is_some() || !version.is_some_and(|v| v.starts_with("HTTP/1.")) {
            return Err(400);
        }
        if method != Some("POST") {
            return Err(405);
        }
        if path != Some(PATH) {
            return Err(404);
        }
        if hosts != [self.host.as_str()] || origin {
            return Err(403);
        }
        if encoded || bare || lengths.len() > 1 {
            return Err(400);
        }
        let Some(length) = lengths.first() else { return Err(411) };
        if length.is_empty() || !length.bytes().all(|b| b.is_ascii_digit()) {
            return Err(400);
        }
        // More digits than a number holds is over the limit like any other.
        Ok(length.parse().unwrap_or(usize::MAX))
    }
}

/// Whether `given` is the token, in a time that does not depend on how much
/// of it was right.
fn same_token(given: &[u8], token: &[u8]) -> bool {
    if given.len() != token.len() {
        return false;
    }
    let mut differ = 0u8;
    for (a, b) in given.iter().zip(token) {
        differ |= std::hint::black_box(a ^ b);
    }
    std::hint::black_box(differ) == 0
}

/// A request's head, without its empty line, and what of the body came with
/// it; `Err` for a head over `HEAD_MAX`; None where it did not come in time,
/// the caller went or its place was given away.
fn read_head(stream: &TcpStream, until: Instant, place: &Place) -> Option<Result<(Vec<u8>, Vec<u8>), u16>> {
    // It is waited for `LOOK` at most: what comes is taken as it comes, and a
    // place given away or a time that is up is still seen.
    let mut got = Vec::new();
    let mut chunk = [0u8; 2048];
    loop {
        if let Some(end) = got.windows(4).position(|w| w == b"\r\n\r\n") {
            if end + 4 > HEAD_MAX {
                return Some(Err(431));
            }
            let rest = got.split_off(end + 4);
            got.truncate(end);
            return Some(Ok((got, rest)));
        }
        if got.len() >= HEAD_MAX {
            return Some(Err(431));
        }
        if place.dropped.load(Ordering::SeqCst) || Instant::now() >= until {
            return None;
        }
        match read_within(stream, &mut chunk, LOOK) {
            Ok(0) => return None,
            Ok(n) => got.extend_from_slice(&chunk[..n]),
            Err(e) if nothing_yet(&e) => {}
            Err(_) => return None,
        }
    }
}

/// The next bytes of a connection, before `until`; None at its end, on a
/// fault or when the time is up.
fn read_by(stream: &TcpStream, into: &mut [u8], until: Instant) -> Option<usize> {
    loop {
        let left = until.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return None;
        }
        match read_within(stream, into, left) {
            Ok(0) => return None,
            Ok(n) => return Some(n),
            Err(e) if nothing_yet(&e) => {}
            Err(_) => return None,
        }
    }
}

/// What a connection has, waited for at most `limit`; `WouldBlock` when
/// nothing came. The wait is for the connection to have something and the read
/// takes what is there. A read with a time limit of its own can end, on
/// Windows, with error 997 when its bytes come just at that limit.
fn read_within(mut stream: &TcpStream, into: &mut [u8], limit: Duration) -> io::Result<usize> {
    if !readable(stream, limit)? {
        return Err(io::ErrorKind::WouldBlock.into());
    }
    stream.read(into)
}

/// Nothing came yet, or a signal ended the wait.
fn nothing_yet(e: &io::Error) -> bool {
    matches!(e.kind(), io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted)
}

/// A wait in whole milliseconds, never shorter than asked.
fn millis(limit: Duration) -> i32 {
    i32::try_from(limit.as_nanos().div_ceil(1_000_000)).unwrap_or(i32::MAX)
}

/// Whether `stream` has something for a read within `limit`: bytes, its end or
/// a fault.
#[cfg(windows)]
#[allow(unsafe_code)]
fn readable(stream: &TcpStream, limit: Duration) -> io::Result<bool> {
    use std::os::windows::io::AsRawSocket;
    use windows_sys::Win32::Networking::WinSock::{WSAPoll, POLLRDNORM, SOCKET, WSAPOLLFD};
    let mut one = WSAPOLLFD { fd: stream.as_raw_socket() as SOCKET, events: POLLRDNORM, revents: 0 };
    // SAFETY: one entry, which lives through the call, for an open socket.
    match unsafe { WSAPoll(&mut one, 1, millis(limit)) } {
        n if n < 0 => Err(io::Error::last_os_error()),
        n => Ok(n > 0),
    }
}

/// As above.
#[cfg(unix)]
#[allow(unsafe_code)]
fn readable(stream: &TcpStream, limit: Duration) -> io::Result<bool> {
    use std::os::fd::AsRawFd;
    let mut one = libc::pollfd { fd: stream.as_raw_fd(), events: libc::POLLIN, revents: 0 };
    // SAFETY: one entry, which lives through the call, for an open socket.
    match unsafe { libc::poll(&mut one, 1, millis(limit)) } {
        n if n < 0 => Err(io::Error::last_os_error()),
        n => Ok(n > 0),
    }
}

/// The answer and the end: a status and no body, so no answer holds anything
/// that could decide a permission or change a call.
fn answer(stream: &TcpStream, status: u16) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        411 => "Length Required",
        _ => "Request Header Fields Too Large",
    };
    // The answer is written with the wait a full buffer needs.
    if stream.set_nonblocking(false).is_err() || stream.set_write_timeout(Some(DEADLINE)).is_err() {
        return;
    }
    let mut out = stream;
    if out.write_all(format!("HTTP/1.1 {status} {reason}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).is_err() {
        return;
    }
    let _ = stream.shutdown(Shutdown::Write);
    if stream.set_nonblocking(true).is_err() {
        return;
    }
    let until = Instant::now() + LINGER;
    let mut chunk = [0u8; 4096];
    while read_by(stream, &mut chunk, until).is_some() {}
}

/// A build with debug assertions only, the one `cargo test` runs: the first
/// `AICC_HELPER_HOOK_ACCEPT_FAILS` connections are not taken but reported as
/// failures, so a test can see the port kept. A release build does nothing,
/// whatever the environment says.
fn debug_accept_failures() -> u32 {
    if !cfg!(debug_assertions) {
        return 0;
    }
    std::env::var("AICC_HELPER_HOOK_ACCEPT_FAILS").ok().and_then(|n| n.parse().ok()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_token_is_compared_in_constant_time() {
        assert!(same_token(b"abcd", b"abcd"));
        for wrong in [&b"abce"[..], b"xbcd", b"abc", b"abcde", b""] {
            assert!(!same_token(wrong, b"abcd"), "{wrong:?}");
        }
        // Every byte is looked at: a compare that stops at the first one that
        // differs tells a caller how much of its guess was right. No test of
        // behaviour can see that, so the source is read.
        let source = include_str!("hook_http.rs");
        let body = &source[source.find("fn same_token").expect("same_token")..];
        let body = &body[..body.find("\n}").expect("its end")];
        assert!(body.contains("differ |= ") && !body.contains("given == token"), "{body}");
    }

    #[test]
    fn no_read_of_a_connection_has_a_time_limit_of_its_own() {
        // What such a read does now and then (Windows error 997) no test can
        // bring about at will, so the source is read: one wait, `readable`,
        // before the one read.
        let source = include_str!("hook_http.rs");
        // The code alone: a comment neither breaks the rule nor keeps it.
        let code: String = source[..source.find("#[cfg(test)]").expect("the tests")]
            .lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n");
        for other in ["set_read_timeout", ".peek(", ".read_exact(", ".read_to_end(", ".read_vectored(", "Read::read("] {
            assert!(!code.contains(other), "{other}");
        }
        assert_eq!(code.matches(".read(").count(), 1);
        let one = &code[code.find("fn read_within").expect("read_within")..];
        let one = &one[..one.find("\n}").expect("its end")];
        assert!(one.find("readable(stream, limit)").expect("the wait") < one.find("stream.read(into)").expect("the read"), "{one}");
        // And the socket does not block before the first read of it.
        let serve = &code[code.find("fn serve").expect("serve")..];
        assert!(serve.find("set_nonblocking(true)").expect("the mode") < serve.find("read_head(").expect("the head"));
    }

    #[test]
    fn a_wait_is_never_shorter_than_asked() {
        assert_eq!(millis(Duration::ZERO), 0);
        assert_eq!(millis(Duration::from_nanos(1)), 1);
        assert_eq!(millis(Duration::from_micros(4_001)), 5);
        assert_eq!(millis(LOOK), 5);
        assert_eq!(millis(Duration::from_secs(1 << 40)), i32::MAX);
    }
}
