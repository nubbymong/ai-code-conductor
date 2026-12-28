//! The holder's own report (capability `health`, from helper 0.3.0, plan
//! 2.1.3-beta.32 lane L17 step L17.1; protocol section 15,
//! "The holder's report"): how the holder process itself is doing, for the
//! app's Services overlay (step L17.2).
//!
//! A connection that acked `health` may ask, `health.read` `{t, id}`, and is
//! answered with one `health.report` of fixed fields (`REPORT_FIELDS`) and
//! bounded size (`MAX_REPORT_BYTES`): the helper's version, how long the
//! holder has run (`up`, whole seconds from `started` to the holder's own
//! wall clock now, so a time the machine slept is counted) and when it
//! started (`started`, the record's milliseconds since 1970), whether it
//! holds a launched session (`held`, 0 or 1), the share of one CPU core it
//! used over its last sample window (`cpu`, hundredths of a percent, at most
//! `MAX_CPU`), its resident memory now (`mem`, bytes), the `error` messages
//! it has sent on any connection since it started (`errors`; a read never
//! changes it, so any number of readers see the same count), and its last
//! `HISTORY` one-minute samples of both (`history`). Every figure is a
//! number the holder measured of itself: no name, path or text from the
//! machine is in the report, and the version is the helper's own constant.
//! The holder does not know why the app started it, so the report has no
//! start reason. `up` is a figure shown, never one the holder decides by;
//! its clocks for decisions stay monotonic (`serve.rs`).
//!
//! It measures without starting a program: the process's CPU time by
//! `getrusage` on macOS and Linux, its resident memory by `/proc/self/status`
//! on Linux and `proc_pidinfo` on macOS, and both by `GetProcessTimes` and
//! `K32GetProcessMemoryInfo` on Windows. A figure the system did not give is
//! `null`, never a zero. The holder's clock thread takes a sample every
//! `SAMPLE_EVERY` (a minute in the build the installer ships), and each
//! report reads the memory once more; nothing else is read.
//!
//! The meter's lock (`Meter::samples`) is taken alone, never with another
//! lock held, and nothing is written to a connection while it is held.

use crate::holder::lock;
use crate::json::Value;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The capability that allows the holder's report.
pub const CAP: &str = "health";
/// The request.
pub const READ: &str = "health.read";
/// Its answer.
pub const REPORT: &str = "health.report";
/// The report's fields, in the order the holder writes them.
pub const REPORT_FIELDS: [&str; 10] = ["t", "re", "version", "up", "started", "held", "cpu", "mem", "errors", "history"];
/// The fields of its `history`, each an array of one entry per sample,
/// oldest first.
pub const HISTORY_FIELDS: [&str; 2] = ["cpu", "mem"];
/// The most samples the history keeps: the last half hour.
pub const HISTORY: usize = 30;
/// How often the holder takes a sample, in the build the installer ships.
pub const SAMPLE_EVERY_RELEASE: Duration = Duration::from_secs(60);
/// The same in a build with debug assertions, the one `cargo test` runs, so
/// a test sees samples come.
pub const SAMPLE_EVERY_TEST: Duration = Duration::from_secs(1);
/// How often the holder takes a sample in this build.
pub const SAMPLE_EVERY: Duration = if cfg!(debug_assertions) { SAMPLE_EVERY_TEST } else { SAMPLE_EVERY_RELEASE };
/// The largest `cpu`: hundredths of a percent of one core, so 100 cores'
/// worth. A larger share is sent as this.
pub const MAX_CPU: u64 = 1_000_000;
/// The largest of every other number: what a JavaScript number holds
/// exactly (`request::MAX_SAFE_INTEGER`). A larger one is sent as this.
pub const MAX_NUMBER: u64 = 9_007_199_254_740_991;
/// The longest `version`, in characters (`store::MAX_HELPER_VERSION_CHARS`).
pub const MAX_VERSION_CHARS: usize = 64;
/// The most a report may be, as compact JSON. The largest one possible is
/// well within it (a test here builds it).
pub const MAX_REPORT_BYTES: usize = 4096;
/// The most of `/proc/self/status` read for the resident memory.
#[cfg(target_os = "linux")]
const MAX_STATUS_FILE: u64 = 64 * 1024;

/// One reading of the process, either part None when the system did not
/// give it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Usage {
    /// The CPU time the process has used since it started, user and system
    /// together, in microseconds.
    pub cpu_us: Option<u64>,
    /// Its resident memory now, in bytes.
    pub rss: Option<u64>,
}

/// One sample: the share of one core used over its minute (`cpu`, as in the
/// report), and the resident memory at its end (`mem`, bytes).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Sample {
    pub cpu: Option<u64>,
    pub mem: Option<u64>,
}

/// What a report says, every figure already within its bound.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Figures<'a> {
    pub version: &'a str,
    pub up: u64,
    pub started: u64,
    pub held: bool,
    pub cpu: Option<u64>,
    pub mem: Option<u64>,
    pub errors: u64,
    pub history: &'a [Sample],
}

/// The most processors a hello names (src/main/session-helper/protocol.ts
/// HELPER_CPUS_MAX). A larger count is sent as this.
pub const MAX_PROCESSORS: u64 = 4096;

/// The processors this process may run on (from helper 0.7.1, the hello's
/// `cpus`); None where the system does not say.
pub fn processors() -> Option<u64> {
    std::thread::available_parallelism().ok().map(|n| u64::try_from(n.get()).unwrap_or(MAX_PROCESSORS).min(MAX_PROCESSORS))
}

/// This process now.
pub fn own_usage() -> Usage {
    Usage { cpu_us: own_cpu_us(), rss: own_rss() }
}

/// The CPU time this process has used, user and system, all its threads,
/// in microseconds: `getrusage` for the process itself (not its children).
#[cfg(unix)]
#[allow(unsafe_code)]
fn own_cpu_us() -> Option<u64> {
    // SAFETY: `rusage` holds only integers and `timeval`s, for which all
    // zeros is a valid value.
    let mut usage: libc::rusage = unsafe { std::mem::zeroed() };
    // SAFETY: RUSAGE_SELF asks about this process only; `usage` is a valid
    // `rusage` the call may write, and nothing is kept past the call.
    if unsafe { libc::getrusage(libc::RUSAGE_SELF, &mut usage) } != 0 {
        return None;
    }
    let user = micros(i64::from(usage.ru_utime.tv_sec), i64::from(usage.ru_utime.tv_usec))?;
    let system = micros(i64::from(usage.ru_stime.tv_sec), i64::from(usage.ru_stime.tv_usec))?;
    user.checked_add(system)
}

/// A `timeval`'s seconds and microseconds as microseconds; None for a
/// negative part or one too large.
#[cfg(unix)]
fn micros(secs: i64, us: i64) -> Option<u64> {
    u64::try_from(secs).ok()?.checked_mul(1_000_000)?.checked_add(u64::try_from(us).ok()?)
}

/// The CPU time this process has used, kernel and user, all its threads, in
/// microseconds: `GetProcessTimes` on its own pseudo handle.
#[cfg(windows)]
#[allow(unsafe_code)]
fn own_cpu_us() -> Option<u64> {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
    let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
    // SAFETY: GetCurrentProcess gives this process's pseudo handle, which is
    // never closed; the four times are valid FILETIMEs the call may write,
    // and nothing is kept past the call.
    let ok = unsafe { GetProcessTimes(GetCurrentProcess(), &mut created, &mut exited, &mut kernel, &mut user) };
    if ok == 0 {
        return None;
    }
    // Steps of 100 ns.
    let steps = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
    steps(kernel).checked_add(steps(user)).map(|s| s / 10)
}

#[cfg(not(any(unix, windows)))]
fn own_cpu_us() -> Option<u64> {
    None
}

/// The resident memory of this process, in bytes: `VmRSS` of
/// `/proc/self/status`, read up to 64 KiB.
#[cfg(target_os = "linux")]
fn own_rss() -> Option<u64> {
    use std::io::Read;
    let mut text = String::new();
    std::fs::File::open("/proc/self/status").ok()?.take(MAX_STATUS_FILE).read_to_string(&mut text).ok()?;
    rss_of_status(&text)
}

/// The resident memory of this process, in bytes: `proc_pidinfo`'s task
/// information about itself.
#[cfg(target_vendor = "apple")]
#[allow(unsafe_code)]
fn own_rss() -> Option<u64> {
    let size = std::mem::size_of::<libc::proc_taskinfo>();
    let size_arg = libc::c_int::try_from(size).ok()?;
    let pid = libc::c_int::try_from(std::process::id()).ok()?;
    // SAFETY: `proc_taskinfo` holds only integers, for which all zeros is a
    // valid value.
    let mut info: libc::proc_taskinfo = unsafe { std::mem::zeroed() };
    // SAFETY: asks about this process only; the buffer is `info`, exactly
    // `size_arg` bytes, which the call may write, and nothing is kept past
    // the call.
    let got = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTASKINFO, 0, (&mut info as *mut libc::proc_taskinfo).cast(), size_arg) };
    if got != size_arg {
        return None;
    }
    Some(info.pti_resident_size)
}

/// The resident memory of this process, in bytes: its working set, by
/// `K32GetProcessMemoryInfo` on its own pseudo handle (kernel32, so the
/// helper imports no other DLL for it).
#[cfg(windows)]
#[allow(unsafe_code)]
fn own_rss() -> Option<u64> {
    use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    let size = u32::try_from(std::mem::size_of::<PROCESS_MEMORY_COUNTERS>()).ok()?;
    let mut counters = PROCESS_MEMORY_COUNTERS {
        cb: size,
        PageFaultCount: 0,
        PeakWorkingSetSize: 0,
        WorkingSetSize: 0,
        QuotaPeakPagedPoolUsage: 0,
        QuotaPagedPoolUsage: 0,
        QuotaPeakNonPagedPoolUsage: 0,
        QuotaNonPagedPoolUsage: 0,
        PagefileUsage: 0,
        PeakPagefileUsage: 0,
    };
    // SAFETY: GetCurrentProcess gives this process's pseudo handle, which is
    // never closed; `counters` is a valid PROCESS_MEMORY_COUNTERS of `size`
    // bytes the call may write, and nothing is kept past the call.
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, size) };
    if ok == 0 {
        return None;
    }
    u64::try_from(counters.WorkingSetSize).ok()
}

#[cfg(not(any(target_os = "linux", target_vendor = "apple", windows)))]
fn own_rss() -> Option<u64> {
    None
}

/// From the text of a `/proc/<pid>/status`: `VmRSS` in bytes. The line is
/// `VmRSS:`, then a whole number of kibibytes, then `kB`; None when there is
/// no such line, or it holds anything else. On every system, so its tests
/// run everywhere; only Linux reads it.
pub fn rss_of_status(status: &str) -> Option<u64> {
    let line = status.lines().find(|l| l.starts_with("VmRSS:"))?;
    let mut parts = line["VmRSS:".len()..].split_ascii_whitespace();
    let kib = parts.next()?;
    if kib.is_empty() || !kib.bytes().all(|b| b.is_ascii_digit()) || parts.next()? != "kB" || parts.next().is_some() {
        return None;
    }
    kib.parse::<u64>().ok()?.checked_mul(1024)
}

/// The share of one core `cpu_us` of CPU time is over `wall_us` of time, in
/// hundredths of a percent, rounded to the nearest, at most `MAX_CPU`; None
/// over no time at all.
pub fn share(cpu_us: u64, wall_us: u64) -> Option<u64> {
    if wall_us == 0 {
        return None;
    }
    let hundredths = (u128::from(cpu_us) * 10_000 + u128::from(wall_us) / 2) / u128::from(wall_us);
    Some(u64::try_from(hundredths).unwrap_or(u64::MAX).min(MAX_CPU))
}

fn micros_of(d: Duration) -> u64 {
    u64::try_from(d.as_micros()).unwrap_or(u64::MAX)
}

/// A number, or `null` for none.
fn number(n: Option<u64>) -> Value {
    n.map_or(Value::Null, |n| Value::uint(n.min(MAX_NUMBER)))
}

/// The `health.report` answering request `re`.
pub fn report_message(re: u64, f: &Figures) -> Value {
    let version: String = f.version.chars().take(MAX_VERSION_CHARS).collect();
    let history = Value::obj(vec![
        ("cpu", Value::Arr(f.history.iter().map(|s| number(s.cpu.map(|c| c.min(MAX_CPU)))).collect())),
        ("mem", Value::Arr(f.history.iter().map(|s| number(s.mem)).collect())),
    ]);
    Value::obj(vec![
        ("t", Value::str(REPORT)),
        ("re", Value::uint(re.min(MAX_NUMBER))),
        ("version", Value::str(&version)),
        ("up", Value::uint(f.up.min(MAX_NUMBER))),
        ("started", Value::uint(f.started.min(MAX_NUMBER))),
        ("held", Value::uint(u64::from(f.held))),
        ("cpu", number(f.cpu.map(|c| c.min(MAX_CPU)))),
        ("mem", number(f.mem)),
        ("errors", Value::uint(f.errors.min(MAX_NUMBER))),
        ("history", history),
    ])
}

/// Check a `health.read`: exactly `t` and an even `id`, each once
/// (`request::parse_id_only`); its id.
pub use crate::request::parse_id_only as parse_read;

/// The samples so far.
struct Samples {
    /// The CPU time read when the meter began, if it was read.
    start_cpu: Option<u64>,
    /// When the last sample was taken (when the meter began, before the
    /// first).
    sampled_at: Instant,
    /// The last CPU time read, and when: each sample's window runs from it.
    last_cpu: Option<(Instant, u64)>,
    /// The last `HISTORY` samples, oldest first.
    ring: VecDeque<Sample>,
}

/// The holder's meter: its start, its samples, and the count of `error`
/// messages sent since the holder started, which every connection adds to
/// and no read ever changes.
pub struct Meter {
    start: Instant,
    started_ms: u64,
    errors: Arc<AtomicU64>,
    samples: Mutex<Samples>,
}

impl Meter {
    /// A meter that begins now, for a holder whose record says it started at
    /// `started_ms` (milliseconds since 1970).
    pub fn new(started_ms: u64) -> Meter {
        Meter::starting_at(Instant::now(), started_ms, own_usage().cpu_us)
    }

    /// A meter that began at `start`, with `start_cpu` the CPU time read then.
    pub fn starting_at(start: Instant, started_ms: u64, start_cpu: Option<u64>) -> Meter {
        Meter {
            start,
            started_ms,
            errors: Arc::new(AtomicU64::new(0)),
            samples: Mutex::new(Samples { start_cpu, sampled_at: start, last_cpu: start_cpu.map(|c| (start, c)), ring: VecDeque::with_capacity(HISTORY) }),
        }
    }

    /// The count each `error` sent adds one to.
    pub fn errors(&self) -> Arc<AtomicU64> {
        Arc::clone(&self.errors)
    }

    /// True when a sample is due at `now`.
    pub fn due(&self, now: Instant) -> bool {
        now.saturating_duration_since(lock(&self.samples).sampled_at) >= SAMPLE_EVERY
    }

    /// The clock's look: a sample, when one is due. The process is read only
    /// then.
    pub fn tick(&self) {
        let now = Instant::now();
        if self.due(now) {
            self.sample(now, own_usage());
        }
    }

    /// Take a sample at `at` of the reading `usage`: the share of one core
    /// used since the last CPU time read, and the memory now. The oldest goes
    /// once `HISTORY` are kept.
    pub fn sample(&self, at: Instant, usage: Usage) {
        let mut s = lock(&self.samples);
        let cpu = match (s.last_cpu, usage.cpu_us) {
            (Some((then, before)), Some(now)) => share(now.saturating_sub(before), micros_of(at.saturating_duration_since(then))),
            _ => None,
        };
        if let Some(now) = usage.cpu_us {
            s.last_cpu = Some((at, now));
        }
        s.sampled_at = at;
        if s.ring.len() >= HISTORY {
            s.ring.pop_front();
        }
        s.ring.push_back(Sample { cpu, mem: usage.rss });
    }

    /// The report answering `re`, now, for a holder that holds a launched
    /// session (`held`) or not. It changes nothing: the count of errors is
    /// read, not taken.
    pub fn report(&self, re: u64, held: bool) -> Value {
        self.report_at(re, held, Instant::now(), crate::store::now_ms(), own_usage())
    }

    /// The report answering `re` at `now` on the monotonic clock and `now_ms`
    /// on the wall clock (milliseconds since 1970), with the reading `usage`:
    /// `up` is the whole seconds from `started` to `now_ms` (0 if the wall
    /// clock was set back before it), which counts a time the machine slept;
    /// `cpu` is the newest sample's, or before the first the share since the
    /// start (a window on the monotonic clock, as the process's CPU time does
    /// not run while the machine sleeps); `mem` is the reading's.
    pub fn report_at(&self, re: u64, held: bool, now: Instant, now_ms: u64, usage: Usage) -> Value {
        let errors = self.errors.load(Ordering::SeqCst);
        let (cpu, history) = {
            let s = lock(&self.samples);
            let cpu = match s.ring.back() {
                Some(newest) => newest.cpu,
                None => match (s.start_cpu, usage.cpu_us) {
                    (Some(before), Some(now_cpu)) => share(now_cpu.saturating_sub(before), micros_of(now.saturating_duration_since(self.start))),
                    _ => None,
                },
            };
            (cpu, s.ring.iter().copied().collect::<Vec<Sample>>())
        };
        report_message(
            re,
            &Figures {
                version: crate::VERSION,
                up: now_ms.saturating_sub(self.started_ms) / 1000,
                started: self.started_ms,
                held,
                cpu,
                mem: usage.rss,
                errors,
                history: &history,
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::frame::{self, Direction, Frame};
    use crate::json;
    use crate::request::CODE_BAD_FIELD;

    /// A `/proc/self/status` as a Linux 6.8 kernel writes it for a small
    /// process, cut to its first lines and the memory ones.
    const STATUS: &str = "Name:\taicc-helper\nUmask:\t0077\nState:\tS (sleeping)\nTgid:\t4242\nNgid:\t0\nPid:\t4242\nPPid:\t1\nVmPeak:\t   14920 kB\nVmSize:\t   14916 kB\nVmLck:\t       0 kB\nVmPin:\t       0 kB\nVmHWM:\t    5480 kB\nVmRSS:\t    5332 kB\nRssAnon:\t     896 kB\nRssFile:\t    4436 kB\nRssShmem:\t       0 kB\nThreads:\t4\n";

    #[test]
    fn the_resident_memory_is_vmrss_in_kibibytes_and_anything_else_is_none() {
        assert_eq!(rss_of_status(STATUS), Some(5332 * 1024));
        // The process name is in the file too, and may look like anything.
        assert_eq!(rss_of_status("Name:\tVmRSS: 9 kB\nVmRSS:\t12 kB\n"), Some(12 * 1024));
        assert_eq!(rss_of_status("VmRSS:\t0 kB"), Some(0));
        for bad in [
            "",
            "Name:\tx\nVmSize:\t5 kB\n",
            "VmRSS:\t\n",
            "VmRSS:\t12\n",
            "VmRSS:\t12 MB\n",
            "VmRSS:\t12 kB extra\n",
            "VmRSS:\t-12 kB\n",
            "VmRSS:\t+12 kB\n",
            "VmRSS:\t1.5 kB\n",
            "VmRSS:\t99999999999999999999 kB\n",
            "VmRSS:\t18014398509481984 kB\n",
            " VmRSS:\t12 kB\n",
        ] {
            assert_eq!(rss_of_status(bad), None, "{bad:?}");
        }
    }

    #[test]
    fn the_processors_are_at_least_one_and_bounded() {
        let n = processors().expect("the test machine says its processors");
        assert!((1..=MAX_PROCESSORS).contains(&n));
    }

    #[test]
    fn the_share_is_of_one_core_in_hundredths_of_a_percent_rounded_and_bounded() {
        // 600 ms of CPU over a minute: one percent of a core.
        assert_eq!(share(600_000, 60_000_000), Some(100));
        assert_eq!(share(0, 60_000_000), Some(0));
        // A whole core, and two.
        assert_eq!(share(60_000_000, 60_000_000), Some(10_000));
        assert_eq!(share(120_000_000, 60_000_000), Some(20_000));
        // 3 ms over a minute is 0.005 %: rounded to the nearest hundredth.
        assert_eq!(share(3_000, 60_000_000), Some(1));
        assert_eq!(share(2_999, 60_000_000), Some(0));
        // At most 100 cores' worth, however much the clock says.
        assert_eq!(share(u64::MAX, 1), Some(MAX_CPU));
        assert_eq!(share(101 * 60_000_000, 60_000_000), Some(MAX_CPU));
        assert_eq!(share(5, 0), None, "over no time");
    }

    /// The pinned report: the TS contract test parses this line
    /// (tests/unit/scripts/helper-status-line.test.ts).
    #[test]
    fn a_report_is_the_documented_bytes() {
        let history = [Sample { cpu: Some(12), mem: Some(4_321_280) }, Sample { cpu: None, mem: None }, Sample { cpu: Some(7), mem: Some(4_325_376) }];
        let f = Figures { version: "0.3.0", up: 185, started: 1_765_190_000_000, held: true, cpu: Some(7), mem: Some(4_329_472), errors: 1, history: &history };
        assert_eq!(
            report_message(2, &f).to_json(),
            r#"{"t":"health.report","re":2,"version":"0.3.0","up":185,"started":1765190000000,"held":1,"cpu":7,"mem":4329472,"errors":1,"history":{"cpu":[12,null,7],"mem":[4321280,null,4325376]}}"#
        );
        let v = report_message(4, &Figures { held: false, cpu: None, mem: None, history: &[], ..f });
        assert_eq!(v.keys().unwrap(), REPORT_FIELDS.to_vec());
        assert_eq!(v.get("history").and_then(Value::keys).unwrap(), HISTORY_FIELDS.to_vec());
        assert_eq!(v.to_json(), r#"{"t":"health.report","re":4,"version":"0.3.0","up":185,"started":1765190000000,"held":0,"cpu":null,"mem":null,"errors":1,"history":{"cpu":[],"mem":[]}}"#);
    }

    #[test]
    fn the_largest_report_is_within_its_bound_and_every_figure_is_held_to_its_own() {
        let full = [Sample { cpu: Some(u64::MAX), mem: Some(u64::MAX) }; HISTORY];
        let version = "9".repeat(MAX_VERSION_CHARS + 10);
        let f = Figures { version: &version, up: u64::MAX, started: u64::MAX, held: true, cpu: Some(u64::MAX), mem: Some(u64::MAX), errors: u64::MAX, history: &full };
        let v = report_message(u64::MAX, &f);
        let text = v.to_json();
        assert!(text.len() <= MAX_REPORT_BYTES, "the largest report is {} bytes", text.len());
        // The figure protocol section 15 gives.
        assert_eq!(text.len(), 1019, "the largest report");
        assert_eq!(v.get("version").and_then(Value::as_str).map(|s| s.chars().count()), Some(MAX_VERSION_CHARS));
        for key in ["re", "up", "started", "mem", "errors"] {
            assert_eq!(v.get(key).and_then(Value::as_u64), Some(MAX_NUMBER), "{key}");
        }
        assert_eq!(v.get("cpu").and_then(Value::as_u64), Some(MAX_CPU));
        let history = v.get("history").unwrap();
        assert!(history.get("cpu").and_then(Value::as_array).unwrap().iter().all(|c| c.as_u64() == Some(MAX_CPU)));
        assert!(history.get("mem").and_then(Value::as_array).unwrap().iter().all(|m| m.as_u64() == Some(MAX_NUMBER)));
        // It goes in one frame to the app, and reads back the same.
        let bytes = frame::encode(&Frame::json(0, v.clone()), Direction::HelperToApp).expect("the report encodes");
        assert_eq!(frame::decode(&bytes, Direction::HelperToApp).unwrap().body, frame::Body::Json(json::parse(text.as_bytes()).unwrap()));
    }

    #[test]
    fn the_bounds_are_the_protocols_own() {
        assert_eq!(MAX_NUMBER, crate::request::MAX_SAFE_INTEGER);
        assert_eq!(MAX_VERSION_CHARS, crate::store::MAX_HELPER_VERSION_CHARS);
        assert!(crate::VERSION.chars().count() <= MAX_VERSION_CHARS);
        assert_eq!(SAMPLE_EVERY_RELEASE, Duration::from_secs(60));
        assert_eq!(SAMPLE_EVERY, if cfg!(debug_assertions) { SAMPLE_EVERY_TEST } else { SAMPLE_EVERY_RELEASE });
        assert_eq!(HISTORY, 30);
        assert_eq!((CAP, READ, REPORT), ("health", "health.read", "health.report"));
    }

    #[test]
    fn a_read_has_exactly_its_fields_and_an_even_id() {
        let read = |text: &str| parse_read(&json::parse(text.as_bytes()).unwrap());
        assert_eq!(read(r#"{"t":"health.read","id":2}"#), Ok(2));
        assert_eq!(read(r#"{"t":"health.read","id":9007199254740990}"#), Ok(9_007_199_254_740_990));
        for (text, re) in [
            (r#"{"t":"health.read","id":2,"x":1}"#, Some(2)),
            (r#"{"t":"health.read","id":2,"id":2}"#, Some(2)),
            (r#"{"t":"health.read","id":2,"t":"health.read"}"#, Some(2)),
            (r#"{"t":"health.read","id":3}"#, None),
            (r#"{"t":"health.read"}"#, None),
            (r#"{"t":"health.read","id":"2"}"#, None),
            (r#"{"t":"health.read","id":9007199254740992}"#, None),
        ] {
            let r = read(text).unwrap_err();
            assert_eq!((r.code, r.re), (CODE_BAD_FIELD, re), "{text}");
        }
    }

    /// Recorded readings, a minute apart: each sample is the share over its
    /// own minute and the memory at its end; a reading the system did not
    /// give is a gap, and the next window runs from the last CPU time read.
    #[test]
    fn samples_are_taken_from_recorded_readings_and_the_ring_keeps_the_last_thirty() {
        let t0 = Instant::now();
        let minute = Duration::from_secs(60);
        let started = 1_765_190_000_000u64;
        // The wall clock `secs` seconds after the start, as an awake machine
        // reads it.
        let wall = |secs: u64| started + secs * 1000;
        let m = Meter::starting_at(t0, started, Some(1_000));
        assert!(!m.due(t0));
        assert!(m.due(t0 + SAMPLE_EVERY));
        // Before any sample: the share since the start (6 ms over 30 s, 0.02 %).
        let v = m.report_at(2, false, t0 + Duration::from_secs(30), wall(30), Usage { cpu_us: Some(7_000), rss: Some(5_000_000) });
        assert_eq!(v.get("cpu").and_then(Value::as_u64), Some(2));
        assert_eq!(v.get("up").and_then(Value::as_u64), Some(30));
        assert_eq!(v.get("mem").and_then(Value::as_u64), Some(5_000_000));
        // 600 ms in the first minute: one percent.
        m.sample(t0 + minute, Usage { cpu_us: Some(601_000), rss: Some(5_100_000) });
        // The next reading fails whole: a gap, and the window after it runs
        // from the last CPU time read (two minutes, 1.2 s: one percent).
        m.sample(t0 + 2 * minute, Usage { cpu_us: None, rss: None });
        m.sample(t0 + 3 * minute, Usage { cpu_us: Some(1_801_000), rss: Some(5_200_000) });
        let v = m.report_at(4, true, t0 + 3 * minute + Duration::from_secs(5), wall(185), Usage { cpu_us: Some(1_900_000), rss: Some(5_300_000) });
        assert_eq!(
            v.to_json(),
            format!(r#"{{"t":"health.report","re":4,"version":"{}","up":185,"started":1765190000000,"held":1,"cpu":100,"mem":5300000,"errors":0,"history":{{"cpu":[100,null,100],"mem":[5100000,null,5200000]}}}}"#, crate::VERSION)
        );
        // 40 more minutes: the last 30 are kept, oldest first.
        for i in 4..44u64 {
            m.sample(t0 + Duration::from_secs(60 * i), Usage { cpu_us: Some(1_801_000 + (i - 3) * 6_000), rss: Some(i) });
        }
        let v = m.report_at(6, true, t0 + Duration::from_secs(60 * 44), wall(60 * 44), Usage::default());
        let mem: Vec<u64> = v.get("history").and_then(|h| h.get("mem")).and_then(Value::as_array).unwrap().iter().map(|x| x.as_u64().unwrap()).collect();
        assert_eq!(mem, (14..44).collect::<Vec<u64>>());
        let cpu = v.get("history").and_then(|h| h.get("cpu")).and_then(Value::as_array).unwrap();
        assert_eq!(cpu.len(), HISTORY);
        // 6 ms a minute: 0.01 %.
        assert!(cpu.iter().all(|c| c.as_u64() == Some(1)), "{}", v.to_json());
        assert_eq!(v.get("cpu").and_then(Value::as_u64), Some(1));
        // A reading of no memory is `null`, never a zero.
        assert_eq!(v.get("mem"), Some(&Value::Null));
    }

    /// The count is of every `error` since the holder started, and a read
    /// does not change it: any number of readers see the same count, and a
    /// report whose reply is lost takes nothing with it.
    #[test]
    fn the_count_of_errors_is_since_the_holder_started_and_a_read_does_not_change_it() {
        let t0 = Instant::now();
        let m = Meter::starting_at(t0, 1, None);
        let count = m.errors();
        let errors = |v: &Value| v.get("errors").and_then(Value::as_u64);
        assert_eq!(errors(&m.report_at(2, false, t0, 1, Usage::default())), Some(0));
        count.fetch_add(3, Ordering::SeqCst);
        let v = m.report_at(4, false, t0, 1, Usage::default());
        assert_eq!(errors(&v), Some(3));
        // No reading at the start and none now: no share, not a zero.
        assert_eq!(v.get("cpu"), Some(&Value::Null));
        // Read again, and again (two readers, or a reply that was lost): the
        // same count, never a part of it.
        for id in [6, 8, 10] {
            assert_eq!(errors(&m.report_at(id, false, t0, 1, Usage::default())), Some(3), "read {id}");
        }
        assert_eq!(errors(&m.report(12, false)), Some(3));
        // One more error is one more in every later read.
        count.fetch_add(1, Ordering::SeqCst);
        assert_eq!(errors(&m.report_at(14, false, t0, 1, Usage::default())), Some(4));
        assert_eq!(errors(&m.report_at(16, false, t0, 1, Usage::default())), Some(4));
    }

    /// `up` is the wall clock's seconds from `started`: a machine that slept
    /// (the monotonic clock stopped on macOS and Linux) is still up that long,
    /// and a wall clock set back before the start gives 0, never a wrap.
    #[test]
    fn the_uptime_is_the_wall_clocks_seconds_from_the_start_and_counts_a_sleep() {
        let t0 = Instant::now();
        let started = 1_765_190_000_000u64;
        let m = Meter::starting_at(t0, started, None);
        let up = |v: &Value| v.get("up").and_then(Value::as_u64);
        // Awake: both clocks agree, whole seconds rounded down.
        assert_eq!(up(&m.report_at(2, false, t0, started, Usage::default())), Some(0));
        assert_eq!(up(&m.report_at(4, false, t0 + Duration::from_secs(185), started + 185_999, Usage::default())), Some(185));
        // Slept for an hour: the monotonic clock moved a minute, the wall
        // clock an hour and a minute.
        assert_eq!(up(&m.report_at(6, false, t0 + Duration::from_secs(60), started + 3_660_000, Usage::default())), Some(3_660));
        // A day and a half, as the overlay shows it ("Up 1d 12h").
        assert_eq!(up(&m.report_at(8, false, t0, started + 129_600_000, Usage::default())), Some(129_600));
        // The wall clock set back before the start: 0.
        assert_eq!(up(&m.report_at(10, false, t0 + Duration::from_secs(60), started - 5_000, Usage::default())), Some(0));
        assert_eq!(up(&m.report_at(12, false, t0, 0, Usage::default())), Some(0));
        // The share since the start is of the monotonic window, not of `up`:
        // 300 ms of CPU in the minute the process was awake is 0.5 %, however
        // long the machine slept.
        let m = Meter::starting_at(t0, started, Some(0));
        let v = m.report_at(2, false, t0 + Duration::from_secs(60), started + 3_660_000, Usage { cpu_us: Some(300_000), rss: None });
        assert_eq!((v.get("cpu").and_then(Value::as_u64), up(&v)), (Some(50), Some(3_660)));
    }

    /// This process, read the way a holder reads itself: CPU time that only
    /// grows, and a resident size of more than nothing and less than a
    /// terabyte, on every system the Helper jobs run.
    #[test]
    fn this_process_reads_on_this_system() {
        let first = own_usage();
        let mut spin = 0u64;
        for i in 0..2_000_000u64 {
            spin = spin.wrapping_add(i * i);
        }
        std::hint::black_box(spin);
        let second = own_usage();
        let (a, b) = (first.cpu_us.expect("CPU time is read here"), second.cpu_us.expect("CPU time is read here"));
        assert!(b >= a, "CPU time went back: {a} then {b}");
        let rss = second.rss.expect("the resident size is read here");
        assert!(rss > 0 && rss < (1u64 << 40), "{rss}");
    }
}
