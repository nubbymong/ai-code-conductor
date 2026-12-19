//! The usage read (capability `usage`, from helper 0.4.0, plan
//! 2.1.3-beta.36 lane SVB, the approved Services and Sentinel v4; protocol
//! section 15, "The usage read"): the CPU time and memory of the holder
//! process and of the session it holds, for the app's Services overlay,
//! which reads it only when the user opens a machine's usage.
//!
//! A connection that acked `usage` may ask, `usage.read` `{t, id}`, and is
//! answered with one `usage.report` of fixed fields (`REPORT_FIELDS`) and
//! bounded size (`MAX_REPORT_BYTES`): `at`, the holder's steady clock in
//! milliseconds from when it began serving; `own`, the holder process
//! (`cpu_us`, its CPU time so far, user and system, in microseconds, and
//! `rss`, its resident memory now, in bytes: the readings `health.rs` takes
//! of itself); and `session`, the session's process tree (`cpu_us`, `rss`
//! and `procs`, how many processes those figures cover). The app takes two
//! reads a moment apart and works the shares out itself.
//!
//! The session's tree: on Windows the terminal's own job (`pty/windows.rs`),
//! its accounting for the CPU time (processes that ended included) and its
//! process list for the memory; on Linux and macOS the processes whose
//! session id is the child's (`pty/unix.rs`: the child calls setsid), read
//! from /proc on Linux (each process's CPU time with that of the children it
//! has reaped) and by `proc_listallpids` and `proc_pidinfo` on macOS (the
//! processes alive at the read). The walk is bounded: past `MAX_WALK`
//! processes looked at, or `MAX_PROCS` in the session, the session's figures
//! are `null`, never a part sum.
//!
//! The holder measures only in answer to a read: no thread, no timer, no
//! history, and nothing kept between reads. A figure the system did not give
//! is `null`, never a zero. Every value is a number: no name, path or
//! command line of any process is read into the report.
//!
//! Known limits (protocol section 15): the Windows console host of a session
//! is the holder's own child, outside the terminal's job, so it is in neither
//! figure; a process that left the session for one of its own (a daemon that
//! called setsid) is beyond the session's figure, as it is beyond ending the
//! session.
#![allow(unsafe_code)]

use crate::health::Usage;
use crate::json::Value;
use crate::request::{keys_fit, request_id, Refusal, CODE_BAD_FIELD};

/// The capability that allows the usage read.
pub const CAP: &str = "usage";
/// The request.
pub const READ: &str = "usage.read";
/// Its answer.
pub const REPORT: &str = "usage.report";
/// The report's fields, in the order the holder writes them.
pub const REPORT_FIELDS: [&str; 5] = ["t", "re", "at", "own", "session"];
/// The fields of its `own`.
pub const OWN_FIELDS: [&str; 2] = ["cpu_us", "rss"];
/// The fields of its `session`.
pub const SESSION_FIELDS: [&str; 3] = ["cpu_us", "rss", "procs"];
/// The largest number: what a JavaScript number holds exactly
/// (`request::MAX_SAFE_INTEGER`, the health report's own). A larger one is
/// sent as this.
pub const MAX_NUMBER: u64 = 9_007_199_254_740_991;
/// The most processes the session's figures cover: past it, `null`.
pub const MAX_PROCS: u64 = 256;
/// The most processes the walk looks at to find the session's: past it,
/// `null`.
pub const MAX_WALK: usize = 32_768;
/// The most a report may be, as compact JSON. The largest one possible is
/// well within it (a test here builds it).
pub const MAX_REPORT_BYTES: usize = 512;

/// The session's figures, each None when the system did not give it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Session {
    /// The CPU time of the session's processes so far, user and system, in
    /// microseconds.
    pub cpu_us: Option<u64>,
    /// Their resident memory now, in bytes.
    pub rss: Option<u64>,
    /// How many processes the two figures cover.
    pub procs: Option<u64>,
}

impl Session {
    /// No figure: nothing held, or a walk that could not be made whole.
    pub const NONE: Session = Session { cpu_us: None, rss: None, procs: None };
}

/// One process of the session as the walk read it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Member {
    /// Its CPU time so far, in microseconds.
    pub cpu_us: u64,
    /// Its resident memory now, in bytes.
    pub rss: u64,
}

/// The session's figures from the members the walk found, at most `cap` of
/// them: one more is a walk that hit its cap, and gives `NONE`, never a part
/// sum. No member at all is a session with nothing in it now: no figure.
pub fn sum_members(members: impl IntoIterator<Item = Member>, cap: u64) -> Session {
    let (mut cpu_us, mut rss, mut procs) = (0u64, 0u64, 0u64);
    for m in members {
        procs += 1;
        if procs > cap {
            return Session::NONE;
        }
        cpu_us = cpu_us.saturating_add(m.cpu_us);
        rss = rss.saturating_add(m.rss);
    }
    if procs == 0 {
        return Session::NONE;
    }
    Session { cpu_us: Some(cpu_us), rss: Some(rss), procs: Some(procs) }
}

/// A number, or `null` for none.
fn number(n: Option<u64>, max: u64) -> Value {
    n.map_or(Value::Null, |n| Value::uint(n.min(max)))
}

/// The `usage.report` answering request `re`, at `at` on the holder's steady
/// clock (milliseconds), with the holder's own reading and the session's.
pub fn report_message(re: u64, at: u64, own: Usage, session: Session) -> Value {
    Value::obj(vec![
        ("t", Value::str(REPORT)),
        ("re", Value::uint(re.min(MAX_NUMBER))),
        ("at", Value::uint(at.min(MAX_NUMBER))),
        ("own", Value::obj(vec![("cpu_us", number(own.cpu_us, MAX_NUMBER)), ("rss", number(own.rss, MAX_NUMBER))])),
        (
            "session",
            Value::obj(vec![("cpu_us", number(session.cpu_us, MAX_NUMBER)), ("rss", number(session.rss, MAX_NUMBER)), ("procs", number(session.procs, MAX_PROCS))]),
        ),
    ])
}

/// Check a `usage.read`: exactly `t` and an even `id`, each once.
pub fn parse_read(v: &Value) -> Result<u64, Refusal> {
    let id = match request_id(v) {
        Some(id) => id,
        None => return Err(Refusal { code: CODE_BAD_FIELD, re: None, text: "id must be an even whole number up to 2^53 - 1".to_string(), why: None }),
    };
    if !keys_fit(v, &["t", "id"], &[]) {
        return Err(Refusal { code: CODE_BAD_FIELD, re: Some(id), text: "a field is unknown, missing or given twice".to_string(), why: None });
    }
    Ok(id)
}

/// From one /proc/<pid>/stat line: the process's session id (field 6), its
/// CPU time in clock ticks (fields 14 to 17: its user and system time, and
/// those of the children it has reaped, so a child that ended still counts)
/// and its resident pages (field 24). None for a line that does not read.
/// The name, field 2, is in brackets and may itself hold spaces and
/// brackets, so the fields are counted from the last `)`. On every system,
/// so its tests run everywhere; only Linux reads it.
pub fn parse_stat(stat: &str) -> Option<(u32, u64, u64)> {
    let at = stat.rfind(')')?;
    let fields: Vec<&str> = stat[at + 1..].split_ascii_whitespace().collect();
    // fields[0] is field 3, the state.
    let field = |n: usize| fields.get(n - 3).copied();
    let session = field(6)?.parse::<u32>().ok()?;
    let mut ticks = 0u64;
    for n in 14..=17 {
        // Signed in the kernel's own type: a value below zero counts as none.
        let t = field(n)?.parse::<i64>().ok()?;
        ticks = ticks.saturating_add(u64::try_from(t).unwrap_or(0));
    }
    let pages = u64::try_from(field(24)?.parse::<i64>().ok()?).unwrap_or(0);
    Some((session, ticks, pages))
}

/// The session `sid`'s figures on Linux: every process in /proc whose
/// session id is `sid`, at most `MAX_WALK` looked at.
#[cfg(target_os = "linux")]
pub fn of_session(sid: u32) -> Session {
    use std::io::Read;
    // SAFETY: sysconf only reads a system constant; nothing is passed to it
    // but the name, and nothing is kept past the call.
    let tick = unsafe { libc::sysconf(libc::_SC_CLK_TCK) };
    // SAFETY: as above, for the page size.
    let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    let (Ok(tick), Ok(page)) = (u64::try_from(tick), u64::try_from(page)) else { return Session::NONE };
    if tick == 0 || page == 0 || sid <= 1 {
        return Session::NONE;
    }
    let Ok(dir) = std::fs::read_dir("/proc") else { return Session::NONE };
    let mut members: Vec<Member> = Vec::new();
    let mut walked = 0usize;
    for entry in dir.flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(|n| n.parse::<u32>().ok()) else { continue };
        walked += 1;
        if walked > MAX_WALK {
            return Session::NONE;
        }
        let mut text = String::new();
        // A process that went since the list was read is no member.
        let Ok(file) = std::fs::File::open(format!("/proc/{pid}/stat")) else { continue };
        if file.take(4096).read_to_string(&mut text).is_err() {
            continue;
        }
        let Some((session, ticks, pages)) = parse_stat(&text) else { continue };
        if session != sid {
            continue;
        }
        if members.len() as u64 >= MAX_PROCS {
            return Session::NONE;
        }
        let cpu_us = u64::try_from(u128::from(ticks) * 1_000_000 / u128::from(tick)).unwrap_or(u64::MAX);
        members.push(Member { cpu_us, rss: pages.saturating_mul(page) });
    }
    sum_members(members, MAX_PROCS)
}

/// `mach_timebase_info_data_t` from `<mach/mach_time.h>`: what one tick of
/// the task information's times is in nanoseconds, `numer / denom`.
#[cfg(target_vendor = "apple")]
#[repr(C)]
struct Timebase {
    numer: u32,
    denom: u32,
}

#[cfg(target_vendor = "apple")]
extern "C" {
    /// In libSystem, which every program on macOS links.
    fn mach_timebase_info(info: *mut Timebase) -> libc::c_int;
}

/// The session `sid`'s figures on macOS: every process `proc_listallpids`
/// lists whose session id is `sid`, at most `MAX_WALK` looked at; for each,
/// the task information `proc_pidinfo` gives (its CPU time, in the ticks of
/// the machine's time base, and its resident size).
#[cfg(target_vendor = "apple")]
pub fn of_session(sid: u32) -> Session {
    let Ok(sid) = libc::pid_t::try_from(sid) else { return Session::NONE };
    if sid <= 1 {
        return Session::NONE;
    }
    let mut base = Timebase { numer: 0, denom: 0 };
    // SAFETY: `base` is a valid Timebase the call may write, and nothing is
    // kept past the call.
    if unsafe { mach_timebase_info(&mut base) } != 0 || base.numer == 0 || base.denom == 0 {
        return Session::NONE;
    }
    // SAFETY: a null buffer of no bytes asks only for the count.
    let count = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
    let Ok(count) = usize::try_from(count) else { return Session::NONE };
    if count == 0 || count > MAX_WALK {
        return Session::NONE;
    }
    // Room for processes started since the count.
    let mut pids: Vec<libc::pid_t> = vec![0; count + 256];
    let Ok(bytes) = libc::c_int::try_from(pids.len() * std::mem::size_of::<libc::pid_t>()) else { return Session::NONE };
    // SAFETY: the buffer is `pids`, exactly `bytes` bytes, which the call may
    // write, and nothing is kept past the call.
    let got = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
    let Ok(got) = usize::try_from(got) else { return Session::NONE };
    if got > MAX_WALK {
        return Session::NONE;
    }
    pids.truncate(got.min(pids.len()));
    let size = std::mem::size_of::<libc::proc_taskinfo>();
    let Ok(size_arg) = libc::c_int::try_from(size) else { return Session::NONE };
    let mut members: Vec<Member> = Vec::new();
    for pid in pids {
        // SAFETY: getsid only reads the session id of the process `pid`, and
        // takes nothing else.
        if pid <= 1 || unsafe { libc::getsid(pid) } != sid {
            continue;
        }
        if members.len() as u64 >= MAX_PROCS {
            return Session::NONE;
        }
        // SAFETY: `proc_taskinfo` holds only integers, for which all zeros is
        // a valid value.
        let mut info: libc::proc_taskinfo = unsafe { std::mem::zeroed() };
        // SAFETY: asks about the process `pid` only; the buffer is `info`,
        // exactly `size_arg` bytes, which the call may write, and nothing is
        // kept past the call.
        let read = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTASKINFO, 0, (&mut info as *mut libc::proc_taskinfo).cast(), size_arg) };
        // A process that went since the list was read is no member.
        if read != size_arg {
            continue;
        }
        let ticks = u128::from(info.pti_total_user) + u128::from(info.pti_total_system);
        let nanos = ticks * u128::from(base.numer) / u128::from(base.denom);
        let cpu_us = u64::try_from(nanos / 1000).unwrap_or(u64::MAX);
        members.push(Member { cpu_us, rss: info.pti_resident_size });
    }
    sum_members(members, MAX_PROCS)
}

/// Elsewhere on Unix the session is not walked.
#[cfg(all(unix, not(any(target_os = "linux", target_vendor = "apple"))))]
pub fn of_session(_sid: u32) -> Session {
    Session::NONE
}

/// `JOBOBJECT_BASIC_PROCESS_ID_LIST` with room for `MAX_PROCS` ids: the
/// counts, then the ids. One id more than fits is a walk past its cap.
#[cfg(windows)]
#[repr(C)]
struct JobPids {
    assigned: u32,
    listed: u32,
    ids: [usize; MAX_PROCS as usize],
}

/// The session's figures on Windows, from the terminal's job `job` (a handle
/// the terminal keeps open while this runs): the CPU time of every process
/// it has held, those that ended included, from its accounting; the working
/// set of each process in it now, from its process list.
#[cfg(windows)]
pub(crate) fn of_job(job: usize) -> Session {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_INVALID_PARAMETER, HANDLE, STILL_ACTIVE};
    use windows_sys::Win32::System::JobObjects::{
        JobObjectBasicAccountingInformation, JobObjectBasicProcessIdList, QueryInformationJobObject, JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,
    };
    use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ};
    if job == 0 {
        return Session::NONE;
    }
    // SAFETY: the accounting holds only integers, for which all zeros is a
    // valid value.
    let mut acct: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = unsafe { std::mem::zeroed() };
    let acct_size = std::mem::size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32;
    // SAFETY: `job` is the terminal's open job handle; the buffer is `acct`,
    // exactly `acct_size` bytes, which the call may write; no length is asked
    // back, and nothing is kept past the call.
    let ok = unsafe { QueryInformationJobObject(job as HANDLE, JobObjectBasicAccountingInformation, (&mut acct as *mut JOBOBJECT_BASIC_ACCOUNTING_INFORMATION).cast(), acct_size, std::ptr::null_mut()) };
    // Steps of 100 ns.
    let cpu_us = if ok == 0 {
        None
    } else {
        let user = u64::try_from(acct.TotalUserTime).ok();
        let kernel = u64::try_from(acct.TotalKernelTime).ok();
        user.zip(kernel).and_then(|(u, k)| u.checked_add(k)).map(|steps| steps / 10)
    };
    let mut list = JobPids { assigned: 0, listed: 0, ids: [0; MAX_PROCS as usize] };
    let list_size = std::mem::size_of::<JobPids>() as u32;
    // SAFETY: as above, with the buffer `list`, exactly `list_size` bytes.
    let ok = unsafe { QueryInformationJobObject(job as HANDLE, JobObjectBasicProcessIdList, (&mut list as *mut JobPids).cast(), list_size, std::ptr::null_mut()) };
    // A list that did not fit (more processes than `MAX_PROCS`) is a walk
    // past its cap: no memory figure, never a part sum.
    let memory = if ok == 0 || list.listed != list.assigned || list.listed as usize > list.ids.len() {
        None
    } else {
        let mut members: Vec<Member> = Vec::new();
        // A member this walk cannot read (an elevated process, say) makes the
        // figure null: never a sum of only some of the session.
        let mut unreadable = false;
        for &pid in &list.ids[..list.listed as usize] {
            let Ok(pid) = u32::try_from(pid) else { continue };
            // SAFETY: opens the process `pid` for reading its figures only;
            // the handle is not inheritable and is closed below.
            let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ, 0, pid) };
            if handle.is_null() {
                // SAFETY: reads this thread's last error, straight after the
                // failed call above and with no other call between.
                let why = unsafe { GetLastError() };
                // ERROR_INVALID_PARAMETER: no process has the pid now, it went
                // since the list was read, so it is no member. Any other
                // refusal is a member that cannot be read.
                if why == ERROR_INVALID_PARAMETER {
                    continue;
                }
                unreadable = true;
                break;
            }
            let size = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            // SAFETY: the counters hold only integers, for which all zeros is
            // a valid value.
            let mut counters: PROCESS_MEMORY_COUNTERS = unsafe { std::mem::zeroed() };
            counters.cb = size;
            // SAFETY: `handle` is the open process handle above; `counters` is
            // a valid PROCESS_MEMORY_COUNTERS of `size` bytes the call may
            // write, and nothing is kept past the call.
            let read = unsafe { K32GetProcessMemoryInfo(handle, &mut counters, size) };
            // A read that failed on a process that has ended since is no member;
            // on one still running it is a member that cannot be read.
            let ended = read == 0 && {
                let mut code: u32 = 0;
                // SAFETY: `handle` is the open process handle above, still
                // open here; `code` is a u32 the call may write.
                let got = unsafe { GetExitCodeProcess(handle, &mut code) };
                got != 0 && code != STILL_ACTIVE as u32
            };
            // SAFETY: `handle` was opened above and is closed once, here.
            unsafe { CloseHandle(handle) };
            if read == 0 {
                if ended {
                    continue;
                }
                unreadable = true;
                break;
            }
            members.push(Member { cpu_us: 0, rss: u64::try_from(counters.WorkingSetSize).unwrap_or(u64::MAX) });
        }
        if unreadable {
            None
        } else {
            let s = sum_members(members, MAX_PROCS);
            s.rss.zip(s.procs)
        }
    };
    match (cpu_us, memory) {
        (None, None) => Session::NONE,
        (cpu_us, Some((rss, procs))) => Session { cpu_us, rss: Some(rss), procs: Some(procs) },
        (cpu_us, None) => Session { cpu_us, rss: None, procs: None },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::{self, Direction, Frame};
    use crate::json;

    /// The pinned report: the TS contract test parses this line
    /// (tests/unit/scripts/helper-usage-line.test.ts), and the protocol shows it.
    #[test]
    fn a_report_is_the_documented_bytes() {
        let own = Usage { cpu_us: Some(1_250_000), rss: Some(4_329_472) };
        let session = Session { cpu_us: Some(84_600_000), rss: Some(512_753_664), procs: Some(3) };
        assert_eq!(
            report_message(2, 61_250, own, session).to_json(),
            r#"{"t":"usage.report","re":2,"at":61250,"own":{"cpu_us":1250000,"rss":4329472},"session":{"cpu_us":84600000,"rss":512753664,"procs":3}}"#
        );
        let v = report_message(4, 61_650, Usage::default(), Session::NONE);
        assert_eq!(v.keys().unwrap(), REPORT_FIELDS.to_vec());
        assert_eq!(v.get("own").and_then(Value::keys).unwrap(), OWN_FIELDS.to_vec());
        assert_eq!(v.get("session").and_then(Value::keys).unwrap(), SESSION_FIELDS.to_vec());
        // A figure the system did not give is `null`, never a zero.
        assert_eq!(v.to_json(), r#"{"t":"usage.report","re":4,"at":61650,"own":{"cpu_us":null,"rss":null},"session":{"cpu_us":null,"rss":null,"procs":null}}"#);
    }

    #[test]
    fn the_largest_report_is_within_its_bound_and_every_figure_is_held_to_its_own() {
        let own = Usage { cpu_us: Some(u64::MAX), rss: Some(u64::MAX) };
        let session = Session { cpu_us: Some(u64::MAX), rss: Some(u64::MAX), procs: Some(u64::MAX) };
        let v = report_message(u64::MAX, u64::MAX, own, session);
        let text = v.to_json();
        assert!(text.len() <= MAX_REPORT_BYTES, "the largest report is {} bytes", text.len());
        // The figure protocol section 15 gives.
        assert_eq!(text.len(), 194, "the largest report");
        for key in ["re", "at"] {
            assert_eq!(v.get(key).and_then(Value::as_u64), Some(MAX_NUMBER), "{key}");
        }
        for key in OWN_FIELDS {
            assert_eq!(v.get("own").and_then(|o| o.get(key)).and_then(Value::as_u64), Some(MAX_NUMBER), "own.{key}");
        }
        let s = v.get("session").unwrap();
        assert_eq!(s.get("cpu_us").and_then(Value::as_u64), Some(MAX_NUMBER));
        assert_eq!(s.get("rss").and_then(Value::as_u64), Some(MAX_NUMBER));
        assert_eq!(s.get("procs").and_then(Value::as_u64), Some(MAX_PROCS));
        // It goes in one frame to the app, and reads back the same.
        let bytes = frame::encode(&Frame::json(0, v.clone()), Direction::HelperToApp).expect("the report encodes");
        assert_eq!(frame::decode(&bytes, Direction::HelperToApp).unwrap().body, frame::Body::Json(json::parse(text.as_bytes()).unwrap()));
    }

    #[test]
    fn the_bounds_are_the_protocols_own() {
        assert_eq!(MAX_NUMBER, crate::request::MAX_SAFE_INTEGER);
        assert_eq!(MAX_NUMBER, crate::health::MAX_NUMBER);
        assert_eq!((CAP, READ, REPORT), ("usage", "usage.read", "usage.report"));
        assert_eq!((MAX_PROCS, MAX_WALK, MAX_REPORT_BYTES), (256, 32_768, 512));
    }

    #[test]
    fn a_read_has_exactly_its_fields_and_an_even_id() {
        let read = |text: &str| parse_read(&json::parse(text.as_bytes()).unwrap());
        assert_eq!(read(r#"{"t":"usage.read","id":2}"#), Ok(2));
        assert_eq!(read(r#"{"t":"usage.read","id":9007199254740990}"#), Ok(9_007_199_254_740_990));
        for (text, re) in [
            (r#"{"t":"usage.read","id":2,"x":1}"#, Some(2)),
            (r#"{"t":"usage.read","id":2,"id":2}"#, Some(2)),
            (r#"{"t":"usage.read","id":2,"t":"usage.read"}"#, Some(2)),
            (r#"{"t":"usage.read","id":3}"#, None),
            (r#"{"t":"usage.read"}"#, None),
            (r#"{"t":"usage.read","id":"2"}"#, None),
            (r#"{"t":"usage.read","id":9007199254740992}"#, None),
        ] {
            let r = read(text).unwrap_err();
            assert_eq!((r.code, r.re), (CODE_BAD_FIELD, re), "{text}");
        }
    }

    /// The walk's members: summed while within the cap; one more is no
    /// figure at all, never the part read so far; none is no figure.
    #[test]
    fn the_members_are_summed_within_the_cap_and_one_past_it_is_null() {
        let m = |cpu_us: u64, rss: u64| Member { cpu_us, rss };
        assert_eq!(sum_members([m(10, 100), m(5, 50)], 2), Session { cpu_us: Some(15), rss: Some(150), procs: Some(2) });
        assert_eq!(sum_members([m(10, 100), m(5, 50), m(1, 1)], 2), Session::NONE);
        assert_eq!(sum_members([], 2), Session::NONE);
        assert_eq!(sum_members([m(u64::MAX, u64::MAX), m(1, 1)], 2), Session { cpu_us: Some(u64::MAX), rss: Some(u64::MAX), procs: Some(2) });
        // At the real cap: MAX_PROCS members are summed, one more is none.
        let full = vec![m(1, 1); MAX_PROCS as usize];
        assert_eq!(sum_members(full.clone(), MAX_PROCS).procs, Some(MAX_PROCS));
        let over: Vec<Member> = full.into_iter().chain([m(1, 1)]).collect();
        assert_eq!(sum_members(over, MAX_PROCS), Session::NONE);
    }

    /// /proc/<pid>/stat lines as a Linux 6.8 kernel writes them: the session,
    /// the four CPU times added, the resident pages; a name with spaces and
    /// brackets in it; anything short or not numeric is None.
    #[test]
    fn a_stat_line_gives_its_session_cpu_ticks_and_resident_pages() {
        let line = "4242 (aicc-fake-cli) S 4241 4242 4242 34816 4242 4194560 312 0 0 0 7 3 2 1 20 0 1 0 98765 14916000 1333 18446744073709551615 0 0 0 0 0 0 0 0 0 0 0 0 17 3 0 0 0 0 0";
        assert_eq!(parse_stat(line), Some((4242, 13, 1333)));
        let odd = "4243 (a (b) c)) R 4242 4243 4242 34816 4242 4194560 0 0 0 0 100 50 0 0 20 0 1 0 98766 0 2 0";
        assert_eq!(parse_stat(odd), Some((4242, 150, 2)));
        // A negative child time is none, not a wrap.
        let neg = "9 (x) S 1 9 9 0 -1 0 0 0 0 0 4 4 -2 0 20 0 1 0 5 0 7 0";
        assert_eq!(parse_stat(neg), Some((9, 8, 7)));
        for bad in ["", "1 (x)", "1 (x) S 1 1 1", "1 (x) S 1 1 z 0 0 0 0 0 0 0 1 1 1 1 0 0 0 0 0 0 1", "no bracket S 1 1 1 0 0 0 0 0 0 0 1 1 1 1 0 0 0 0 0 0 1"] {
            assert_eq!(parse_stat(bad), None, "{bad:?}");
        }
    }

    /// This process is in a session of its own making only on the runners'
    /// shells; what the walk must show anywhere is that it finds the process
    /// it is asked about and gives whole figures for it.
    #[cfg(any(target_os = "linux", target_vendor = "apple"))]
    #[test]
    fn this_processs_own_session_reads_on_this_system() {
        // SAFETY: getsid(0) reads this process's own session id.
        let sid = unsafe { libc::getsid(0) };
        let s = of_session(u32::try_from(sid).expect("a session id"));
        // The walk finds at least this process; on a runner whose session
        // holds more than MAX_PROCS processes it says so with none.
        if let Some(procs) = s.procs {
            assert!(procs >= 1 && procs <= MAX_PROCS, "{s:?}");
            assert!(s.rss.is_some_and(|r| r > 0), "{s:?}");
            assert!(s.cpu_us.is_some(), "{s:?}");
        } else {
            assert_eq!(s, Session::NONE);
        }
        // Session 0 and 1 are never walked.
        assert_eq!(of_session(0), Session::NONE);
        assert_eq!(of_session(1), Session::NONE);
    }
}
