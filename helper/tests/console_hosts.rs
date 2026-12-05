//! aicc_planning #330: when the app is ended from outside, a console host it
//! made for a tab can keep running, with no app left to close it. At its next
//! start the app runs `aicc-helper console-hosts` with the pid and creation
//! time it recorded for the run before, and that ends each such host, and
//! nothing else.
//!
//! The run here is `aicc-helper __console-parent`: like the app with one tab,
//! it opens one terminal on Windows' own ConPTY, so it has one `conhost.exe`
//! child (it is started with no console of its own), and waits. Whether a
//! host outlives its run by itself depends on the Windows build: on the CI
//! runner it usually ends with it. So the test does not wait for chance. Once
//! the host is seen, every thread of it is suspended, so it cannot end by
//! itself, and then the run is ended from outside: from then on only an end
//! from outside can end that host (a suspended process can still be ended).
//! A second run, which keeps running, has a host of its own that must keep
//! running too. Every process is held by a handle from the moment it is seen,
//! so its pid cannot pass to another process while the test looks at it; the
//! run's own handle is held to the end, so its pid stays the run's, as it does
//! when a process still has a handle to an app that was ended.
//!
//! aicc_planning #363: while the app runs, a terminal on Windows' own ConPTY
//! whose program ended by itself keeps its console host, because node-pty
//! forgets the pseudoconsole, unclosed, when the program exits. The app times
//! the terminal's start and, after the program's exit, runs `aicc-helper
//! end-console-host` with that time. Here this test process is the app: it
//! opens terminals itself (the helper's own `Pty`, whose pseudoconsole stays
//! open until it is dropped, as node-pty's stays), so their hosts are its
//! children, and the mode it runs names it as the process that started it.
//! The app's clock runs up to one Windows clock tick behind the creation times
//! Windows stamps, so the app widens the time it passes, and that time can
//! hold a running terminal's host as well: the mode never ends a host that
//! still has a program of its terminal, nor one made less than 6 s before it
//! ran (until then a running terminal's program may not have started in its
//! host). So each test waits until its hosts are 6 s old before it asks for
//! one to be ended.
#![cfg(windows)]

use aicc_helper::pty::{Pty, PtySize};
use std::ffi::c_void;
use std::io::{BufRead, BufReader, Read};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, Thread32First, Thread32Next, PROCESSENTRY32W, TH32CS_SNAPPROCESS, TH32CS_SNAPTHREAD, THREADENTRY32,
};
use windows_sys::Win32::System::Threading::{
    GetProcessIdOfThread, GetProcessTimes, OpenProcess, OpenThread, SuspendThread, TerminateProcess, WaitForSingleObject, PROCESS_QUERY_INFORMATION,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE, PROCESS_TERMINATE, THREAD_QUERY_LIMITED_INFORMATION, THREAD_SUSPEND_RESUME,
};

#[link(name = "ntdll", kind = "raw-dylib")]
unsafe extern "system" {
    fn NtQueryInformationProcess(process: HANDLE, class: u32, info: *mut c_void, length: u32, returned: *mut u32) -> i32;
}

/// `ProcessConsoleHostProcess`: the information class NtQueryInformationProcess
/// answers a process's console host for, as `end-console-host` reads it.
const PROCESS_CONSOLE_HOST_PROCESS: u32 = 49;

const HELPER: &str = env!("CARGO_BIN_EXE_aicc-helper");
/// `DETACHED_PROCESS`: no console of its own, so no console host but its terminal's.
const DETACHED_PROCESS: u32 = 0x0000_0008;
/// `WAIT_OBJECT_0`: the process has exited.
const WAIT_OBJECT_0: u32 = 0;
/// `WAIT_TIMEOUT`: it is still running.
const WAIT_TIMEOUT: u32 = 0x0000_0102;
/// The terminal's console host.
const HOST: &str = "conhost.exe";

/// The ids of the running processes whose parent is `parent` and whose
/// program is `exe`, as the process list has them now.
fn children(parent: u32, exe: &str) -> Vec<u32> {
    let mut found = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return found;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut more = Process32FirstW(snap, &mut entry) != 0;
        while more {
            let len = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(entry.szExeFile.len());
            if entry.th32ParentProcessID == parent && String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case(exe) {
                found.push(entry.th32ProcessID);
            }
            more = Process32NextW(snap, &mut entry) != 0;
        }
        CloseHandle(snap);
    }
    found
}

/// The ids of the threads of process `pid`, as the thread list has them now.
fn threads_of(pid: u32) -> Vec<u32> {
    let mut found = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snap == INVALID_HANDLE_VALUE {
            return found;
        }
        let mut entry: THREADENTRY32 = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<THREADENTRY32>() as u32;
        let mut more = Thread32First(snap, &mut entry) != 0;
        while more {
            if entry.th32OwnerProcessID == pid {
                found.push(entry.th32ThreadID);
            }
            more = Thread32Next(snap, &mut entry) != 0;
        }
        CloseHandle(snap);
    }
    found
}

/// When the process behind `handle` was made, as a FILETIME count.
fn made_at(handle: HANDLE) -> Option<u64> {
    let zero = || FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let (mut made, mut exited, mut kernel, mut user) = (zero(), zero(), zero(), zero());
    if unsafe { GetProcessTimes(handle, &mut made, &mut exited, &mut kernel, &mut user) } == 0 {
        return None;
    }
    Some((u64::from(made.dwHighDateTime) << 32) | u64::from(made.dwLowDateTime))
}

/// What process `pid` answers for its console host
/// (`ProcessConsoleHostProcess`), its two flag bits included. The caller
/// holds a handle to it, so its pid is its own.
fn console_host_answer(pid: u32) -> usize {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_INFORMATION, 0, pid);
        assert!(!process.is_null(), "process {pid} could not be opened to read its console host");
        let mut value: usize = 0;
        let size = std::mem::size_of::<usize>() as u32;
        let status = NtQueryInformationProcess(process, PROCESS_CONSOLE_HOST_PROCESS, (&mut value as *mut usize).cast(), size, std::ptr::null_mut());
        CloseHandle(process);
        assert!(status >= 0, "the console host of process {pid} could not be read (status {status:#x})");
        value
    }
}

/// A process held open from the moment it was seen. Ended when dropped, so
/// a failed run leaves nothing behind (a suspended process is ended too).
struct Held {
    pid: u32,
    handle: HANDLE,
}

impl Held {
    fn open(pid: u32) -> Option<Held> {
        let handle = unsafe { OpenProcess(PROCESS_SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE, 0, pid) };
        if handle.is_null() {
            None
        } else {
            Some(Held { pid, handle })
        }
    }

    /// Close the handle without ending the process: for one that was only
    /// looked at.
    fn let_go(self) {
        unsafe { CloseHandle(self.handle) };
        std::mem::forget(self);
    }

    fn running(&self) -> bool {
        unsafe { WaitForSingleObject(self.handle, 0) == WAIT_TIMEOUT }
    }

    fn gone_within(&self, wait: Duration) -> bool {
        unsafe { WaitForSingleObject(self.handle, wait.as_millis() as u32) == WAIT_OBJECT_0 }
    }

    /// Suspend every thread of it, looking again until none is left running.
    /// True when it still runs with its threads suspended: from then on it
    /// cannot end by itself.
    fn freeze(&self) -> bool {
        let mut frozen: Vec<u32> = Vec::new();
        for _ in 0..10 {
            let mut more = false;
            for tid in threads_of(self.pid) {
                if frozen.contains(&tid) {
                    continue;
                }
                unsafe {
                    let thread = OpenThread(THREAD_SUSPEND_RESUME | THREAD_QUERY_LIMITED_INFORMATION, 0, tid);
                    if thread.is_null() {
                        continue;
                    }
                    // A thread id can pass to another process's thread after
                    // the list was taken: only this process's is suspended.
                    if GetProcessIdOfThread(thread) == self.pid && SuspendThread(thread) != u32::MAX {
                        frozen.push(tid);
                        more = true;
                    }
                    CloseHandle(thread);
                }
            }
            if !more {
                break;
            }
        }
        !frozen.is_empty() && self.running()
    }
}

impl Drop for Held {
    fn drop(&mut self) {
        unsafe {
            if WaitForSingleObject(self.handle, 0) == WAIT_TIMEOUT {
                TerminateProcess(self.handle, 1);
                WaitForSingleObject(self.handle, 2000);
            }
            CloseHandle(self.handle);
        }
    }
}

/// A run, ended and waited for when dropped; its handle is held until then.
struct Run(Child);

impl Drop for Run {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Start a run and wait for it to say its terminal is open.
fn start_run() -> Run {
    let mut child = Command::new(HELPER)
        .arg("__console-parent")
        .creation_flags(DETACHED_PROCESS)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .expect("start aicc-helper __console-parent");
    let out = child.stdout.take().expect("its standard output");
    let run = Run(child);
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        for line in BufReader::new(out).lines() {
            let Ok(line) = line else { break };
            if tx.send(line).is_err() {
                break;
            }
        }
    });
    match rx.recv_timeout(Duration::from_secs(20)) {
        Ok(line) if line == "ready" => run,
        other => panic!("aicc-helper __console-parent did not say it was ready: {other:?}"),
    }
}

/// The run's console host, held: its one `conhost.exe` child, made no earlier than it.
fn host_of(run: &Run) -> Held {
    let since = made_at(run.0.as_raw_handle() as HANDLE).expect("the run's start time");
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        for id in children(run.0.id(), HOST) {
            if let Some(h) = Held::open(id) {
                // Held, its id is its own: it is the run's when it still names
                // the run as its parent and was not made before it.
                if made_at(h.handle).is_some_and(|t| t >= since) && children(run.0.id(), HOST).contains(&id) {
                    return h;
                }
            }
        }
        assert!(Instant::now() < deadline, "no console host of run {} was seen", run.0.id());
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// `aicc-helper console-hosts --pid <pid> --created <created>`: whether it
/// exited 0, its standard output and its standard error.
fn console_hosts(pid: u32, created: u64) -> (bool, String, String) {
    let out = Command::new(HELPER)
        .args(["console-hosts", "--pid", &pid.to_string(), "--created", &created.to_string()])
        .stdin(Stdio::null())
        .output()
        .expect("run aicc-helper console-hosts");
    (out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned(), String::from_utf8_lossy(&out.stderr).into_owned())
}

/// The tests here run one at a time: each starts runs with terminals, suspends
/// and ends processes, and has the mode read the whole process list.
static ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn one_at_a_time() -> std::sync::MutexGuard<'static, ()> {
    ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner())
}

/// The count after `"ended":` in the mode's answer.
fn ended_in(out: &str) -> Option<u32> {
    let at = out.find("\"ended\":")? + "\"ended\":".len();
    out[at..].chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().ok()
}

#[test]
fn it_ends_the_console_host_a_run_ended_from_outside_left_and_nothing_else() {
    let _serial = one_at_a_time();
    let mut old = start_run();
    let old_pid = old.0.id();
    // The run's creation time in the form the app records: steps of 100 ns
    // since 1601, to the microsecond (start.rs app_created).
    let created = made_at(old.0.as_raw_handle() as HANDLE).expect("the run's start time") / 10 * 10;
    let host = host_of(&old);
    let mut other = start_run();
    let other_host = host_of(&other);

    // While the run still runs, its pid has its creation time: nothing is ended.
    let (ok, out, err) = console_hosts(old_pid, created);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "{out}{err}");
    assert!(host.running(), "the host of a run that still runs was ended");

    // A record whose pid another process has now: here the other run, made
    // after the record's start. Its host was made after that start and before
    // this mode, but after the pid's owner too, so it names that owner as its
    // parent, not the run the record is of: nothing is ended.
    let (ok, out, err) = console_hosts(other.0.id(), created);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "{out}{err}");
    assert!(other_host.running(), "a host made after the pid's owner was ended");

    // The host cannot end by itself from now on; then the run is ended from outside.
    assert!(host.freeze(), "the run's host could not be suspended");
    old.0.kill().expect("end the run from outside");
    let _ = old.0.wait();
    assert!(host.running(), "the suspended host ended with its run");

    // A record of another start is another run's: nothing is ended.
    let (ok, out, err) = console_hosts(old_pid, created + 10_000_000);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "{out}{err}");
    assert!(host.running(), "a host was ended for a record of another start");

    // The run's own record: its host is ended, and nothing else.
    let (ok, out, err) = console_hosts(old_pid, created);
    assert!(ok, "{out}{err}");
    assert!(out.starts_with(&format!("{{\"pid\":{},\"created\":\"", std::process::id())), "it names the process that started it: {out}");
    assert_eq!(ended_in(&out), Some(1), "{out}{err}");
    assert!(host.gone_within(Duration::from_secs(5)), "the host the run left (process {}) still ran", host.pid);
    assert!(other_host.running(), "the host of a run that still runs was ended");
    assert!(matches!(other.0.try_wait(), Ok(None)), "the other run was ended");
}

/// A run ended from outside, its host suspended first so only an end from
/// outside can end it: the run (its handle held, so its pid stays its own),
/// its pid, its creation time in the app's form, and its host.
fn ended_run_with_host() -> (Run, u32, u64, Held) {
    let mut run = start_run();
    let pid = run.0.id();
    let created = made_at(run.0.as_raw_handle() as HANDLE).expect("the run's start time") / 10 * 10;
    let host = host_of(&run);
    // A moment for the host to finish starting, as the first test's looks give it.
    std::thread::sleep(Duration::from_millis(300));
    assert!(host.running(), "the run's host (process {}) ended by itself before it was suspended", host.pid);
    assert!(host.freeze(), "the run's host (process {}) could not be suspended (still running: {})", host.pid, host.running());
    run.0.kill().expect("end the run from outside");
    let _ = run.0.wait();
    assert!(host.running(), "the suspended host ended with its run");
    (run, pid, created, host)
}

/// The run's own record ends its host: so a case that ended nothing before
/// did so by its rule, not because the host could not be ended.
fn its_own_record_ends_it(pid: u32, created: u64, host: &Held) {
    let (ok, out, err) = console_hosts(pid, created);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(1), "{out}{err}");
    assert!(host.gone_within(Duration::from_secs(5)), "the host the run left (process {}) still ran", host.pid);
}

#[test]
fn a_record_whose_pid_another_process_took_after_its_run_had_gone_ends_nothing() {
    // The record is of a start one second before the process that has the
    // pid now (the ended run, still held here). So that process took the pid
    // after the record's run had gone, and the host was made after it: it is
    // not the record's run's host, and nothing is ended.
    let _serial = one_at_a_time();
    let (_run, pid, created, host) = ended_run_with_host();
    let (ok, out, err) = console_hosts(pid, created - 10_000_000);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "{out}{err}");
    assert!(host.running(), "a host made after the pid's owner was ended");
    its_own_record_ends_it(pid, created, &host);
}

#[test]
fn a_record_from_before_windows_last_started_ends_nothing() {
    // Nothing of a run from before the last start of Windows runs now.
    let _serial = one_at_a_time();
    let (_run, pid, created, host) = ended_run_with_host();
    let (ok, out, err) = console_hosts(pid, 1);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "{out}{err}");
    assert!(err.contains("before Windows last started"), "no note for a record from before the last start: {err}");
    assert!(host.running(), "a host was ended for a record from before the last start");
    its_own_record_ends_it(pid, created, &host);
}

#[test]
fn with_no_record_it_only_says_which_process_started_it() {
    let _serial = one_at_a_time();
    let out = Command::new(HELPER).arg("console-hosts").stdin(Stdio::null()).output().expect("run aicc-helper console-hosts");
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    assert!(out.status.success(), "{text}{}", String::from_utf8_lossy(&out.stderr));
    let me = made_at(unsafe { windows_sys::Win32::System::Threading::GetCurrentProcess() }).expect("this test's start time") / 10 * 10;
    assert_eq!(text.trim(), format!("{{\"pid\":{},\"created\":\"{me}\",\"ended\":0}}", std::process::id()));
}

/// The system time now, in steps of 100 ns since 1601 (UTC), as the app
/// passes a terminal's start time.
fn filetime_now() -> u64 {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).expect("after 1970");
    since.as_secs() * 10_000_000 + u64::from(since.subsec_nanos()) / 100 + 116_444_736_000_000_000
}

/// Wait until a host made before `to` is old enough for `end-console-host`
/// to end it: 6 s (`NEW_HOST_WAIT` in consoles.rs), and half a second more.
fn wait_until_old(to: u64) {
    let until = to + 65_000_000;
    loop {
        let now = filetime_now();
        if now >= until {
            return;
        }
        std::thread::sleep(Duration::from_millis((until - now) / 10_000 + 1));
    }
}

/// A terminal of this process on Windows' own ConPTY, kept open until it is
/// dropped, and the time its start took: from just before the pseudoconsole
/// was made to just after (`to` not included).
struct Terminal {
    pty: Pty,
    from: u64,
    to: u64,
}

/// Open a terminal running `argv`, its output read and dropped.
fn terminal(argv: &[String]) -> Terminal {
    let from = filetime_now();
    let (pty, mut out) = Pty::spawn(argv, PtySize::default()).expect("open a terminal");
    let to = filetime_now() + 1;
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        while matches!(out.read(&mut buf), Ok(n) if n > 0) {}
    });
    Terminal { pty, from, to }
}

/// A program that keeps running while its terminal is open.
fn keeps_running() -> Vec<String> {
    vec![HELPER.to_string(), "__echo".to_string()]
}

/// Wait until the terminal's program has exited.
fn wait_ended(t: &mut Terminal) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while !matches!(t.pty.try_wait(), Ok(Some(_))) {
        assert!(Instant::now() < deadline, "the terminal's program did not end");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// The terminal's program ends while its pseudoconsole stays open, as
/// node-pty leaves one; to its host that is the program's own end (its one
/// client leaves). Whether a host then stays by itself is Windows' doing,
/// not the mode's (it stayed on windows-2025 and on the test VM's build in
/// probe P19, and on the published beta.13), so the test does not rest on it:
/// as the console-hosts tests above do, it suspends the host first, so it
/// cannot end by itself, then ends the program; from then on only an end from
/// outside can end that host.
fn end_program_keeping_host(t: &mut Terminal, host: &Held) {
    // A moment for the host to finish starting, as the tests above give it.
    std::thread::sleep(Duration::from_millis(300));
    assert!(host.running(), "the terminal's host (process {}) ended while its program ran", host.pid);
    assert!(host.freeze(), "the terminal's host (process {}) could not be suspended", host.pid);
    t.pty.kill();
    wait_ended(t);
    assert!(host.running(), "the suspended host ended with its program");
}

/// The console host this process made in `[from, to)`, held: its one
/// `conhost.exe` child made then.
fn host_made_in(from: u64, to: u64) -> Held {
    let me = std::process::id();
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        for id in children(me, HOST) {
            let Some(h) = Held::open(id) else { continue };
            if made_at(h.handle).is_some_and(|t| t >= from && t < to) && children(me, HOST).contains(&id) {
                return h;
            }
            // Another terminal's host, only looked at: a Held ends what it
            // holds when it is dropped, so this one is let go instead.
            h.let_go();
        }
        assert!(Instant::now() < deadline, "no console host made by this process in that time was seen");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// `aicc-helper end-console-host --made-from <from> --made-to <to>`: whether
/// it exited 0, its standard output and its standard error.
fn end_console_host(from: u64, to: u64) -> (bool, String, String) {
    let out = Command::new(HELPER)
        .args(["end-console-host", "--made-from", &from.to_string(), "--made-to", &to.to_string()])
        .stdin(Stdio::null())
        .output()
        .expect("run aicc-helper end-console-host");
    (out.status.success(), String::from_utf8_lossy(&out.stdout).into_owned(), String::from_utf8_lossy(&out.stderr).into_owned())
}

#[test]
fn a_terminal_whose_program_ended_has_its_console_host_ended_once_and_no_other() {
    let _serial = one_at_a_time();
    // A terminal whose program still runs, started first: its host is never ended.
    let live = terminal(&keeps_running());
    let live_host = host_made_in(live.from, live.to);
    let mut ended = terminal(&keeps_running());
    let host = host_made_in(ended.from, ended.to);
    end_program_keeping_host(&mut ended, &host);
    assert!(live_host.running(), "the host of the terminal still running (process {}) ended before the mode ran", live_host.pid);

    // Less than 6 s after its start a host is not ended, though its program
    // has: a running terminal's program may not have started in its host yet.
    // (Asked only when this runner got here within 5 s of the start, leaving
    // the mode a second to start.)
    if filetime_now() < ended.to + 50_000_000 {
        let (ok, out, err) = end_console_host(ended.from, ended.to);
        assert!(ok, "{out}{err}");
        assert_eq!(ended_in(&out), Some(0), "a host made less than 6 s before the mode was ended: {out}{err}");
        assert!(err.contains(&format!("(process {}) was made less than 6 s ago", host.pid)), "no note for a host made less than 6 s before: {err}");
        assert!(host.running(), "a host made less than 6 s before the mode was ended");
    } else {
        eprintln!("note: this runner took more than 5 s to end the terminal's program, so the ask within 6 s of its start was not made");
    }
    wait_until_old(ended.to);

    let (ok, out, err) = end_console_host(ended.from, ended.to);
    assert!(ok, "{out}{err}");
    assert!(out.starts_with(&format!("{{\"pid\":{},\"created\":\"", std::process::id())), "it names the process that started it: {out}");
    assert_eq!(ended_in(&out), Some(1), "{out}{err}");
    assert!(host.gone_within(Duration::from_secs(5)), "the host of the terminal whose program ended (process {}) still ran", host.pid);
    assert!(live_host.running(), "the host of a terminal still running was ended");

    // Once: asked again for the same start, nothing more is ended.
    let (ok, out, err) = end_console_host(ended.from, ended.to);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "{out}{err}");
    assert!(live_host.running(), "the host of a terminal still running was ended");
}

#[test]
fn two_ended_terminals_in_one_time_have_both_hosts_ended_by_one_ask_and_a_running_one_keeps_its_host() {
    // The app widens each start's time by 50 ms on each side, so terminals
    // started within about 50 ms of each other (for example tabs switched
    // through quickly) lie in each other's time. When their programs end
    // within a second or so of each other, the first ask finds both hosts with
    // no program: each has passed every rule by itself, so both are ended, and
    // a terminal still running in that time keeps its host. The time still
    // picks among ended hosts: one made before it is kept until its own ask.
    let _serial = one_at_a_time();
    // An ended terminal started before the time of the ask: its host has no
    // program and is old enough, so only the time keeps it.
    let mut early = terminal(&keeps_running());
    let early_host = host_made_in(early.from, early.to);
    std::thread::sleep(Duration::from_millis(50));
    let from = filetime_now();
    let mut a = terminal(&keeps_running());
    let mut b = terminal(&keeps_running());
    let live = terminal(&keeps_running());
    let to = filetime_now() + 1;
    let host_a = host_made_in(a.from, a.to);
    let host_b = host_made_in(b.from, b.to);
    let live_host = host_made_in(live.from, live.to);
    end_program_keeping_host(&mut early, &early_host);
    end_program_keeping_host(&mut a, &host_a);
    end_program_keeping_host(&mut b, &host_b);
    wait_until_old(to);
    assert!(host_a.running() && host_b.running(), "a suspended host ended before the mode ran");
    assert!(early_host.running(), "the suspended host of the terminal started before that time (process {}) ended before the mode ran", early_host.pid);
    assert!(live_host.running(), "the host of the terminal still running (process {}) ended before the mode ran", live_host.pid);

    // One ask, with a time that holds the three starts after the early one:
    // both hosts whose programs ended are ended, and only those.
    let (ok, out, err) = end_console_host(from, to);
    assert!(ok, "{out}{err}");
    assert!(out.starts_with(&format!("{{\"pid\":{},\"created\":\"", std::process::id())), "it names the process that started it: {out}");
    assert_eq!(ended_in(&out), Some(2), "{out}{err}");
    assert!(host_a.gone_within(Duration::from_secs(5)), "the first ended terminal's host (process {}) still ran", host_a.pid);
    assert!(host_b.gone_within(Duration::from_secs(5)), "the second ended terminal's host (process {}) still ran", host_b.pid);
    assert!(live_host.running(), "the host of a terminal whose program still runs (process {}) was ended", live_host.pid);
    assert!(err.contains(&format!("(process {}) still has a program", live_host.pid)), "no note for the host that still has a program: {err}");
    // The host of an ended terminal started before that time is kept: its
    // program has ended and it is old enough, so only the time keeps it.
    assert!(early_host.running(), "the host of an ended terminal started before that time (process {}) was ended", early_host.pid);

    // The other terminal's own ask, after: nothing is left in its time to end.
    let (ok, out, err) = end_console_host(b.from, b.to);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "{out}{err}");
    assert!(early_host.running(), "the host of an ended terminal started before that time (process {}) was ended by another's ask", early_host.pid);
    assert!(live_host.running(), "the host of a terminal whose program still runs (process {}) was ended", live_host.pid);

    // Its own ask, after: the time it is given holds it, so it is ended, and
    // only it.
    let (ok, out, err) = end_console_host(early.from, early.to);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(1), "{out}{err}");
    assert!(early_host.gone_within(Duration::from_secs(5)), "the host of the ended terminal started before that time (process {}) still ran after its own ask", early_host.pid);
    assert!(live_host.running(), "the host of a terminal whose program still runs (process {}) was ended", live_host.pid);
}

#[test]
fn a_terminal_whose_program_still_runs_keeps_its_host_when_asked_for_with_its_own_start() {
    // The app's time can hold a running terminal's host: its own, when the
    // program has not ended, or one started just before or after another
    // terminal. What keeps that host is that its terminal's program still runs.
    let _serial = one_at_a_time();
    let live = terminal(&keeps_running());
    let live_host = host_made_in(live.from, live.to);
    wait_until_old(live.to);
    assert!(live_host.running(), "the host of the terminal still running (process {}) ended before the mode ran", live_host.pid);

    let (ok, out, err) = end_console_host(live.from, live.to);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(0), "the host of a terminal whose program still runs was ended: {out}{err}");
    assert!(err.contains(&format!("(process {}) still has a program", live_host.pid)), "no note for a host that still has a program: {err}");
    assert!(live_host.running(), "the host of a terminal whose program still runs (process {}) was ended", live_host.pid);
}

#[test]
fn a_time_that_holds_a_running_terminal_and_an_ended_one_ends_only_the_ended_ones_host() {
    let _serial = one_at_a_time();
    let live = terminal(&keeps_running());
    let live_host = host_made_in(live.from, live.to);
    let mut ended = terminal(&keeps_running());
    let host = host_made_in(ended.from, ended.to);
    end_program_keeping_host(&mut ended, &host);
    wait_until_old(ended.to);
    assert!(live_host.running(), "the host of the terminal still running (process {}) ended before the mode ran", live_host.pid);
    assert!(host.running(), "the suspended host (process {}) ended before the mode ran", host.pid);

    // A time that holds both starts, as the app's widened time can: only the
    // host whose program has ended is ended.
    let (ok, out, err) = end_console_host(live.from, ended.to);
    assert!(ok, "{out}{err}");
    assert_eq!(ended_in(&out), Some(1), "{out}{err}");
    assert!(host.gone_within(Duration::from_secs(5)), "the host of the terminal whose program ended (process {}) still ran", host.pid);
    assert!(live_host.running(), "the host of a terminal whose program still runs (process {}) was ended", live_host.pid);
    assert!(err.contains(&format!("(process {}) still has a program", live_host.pid)), "no note for the host that still has a program: {err}");
}

#[test]
fn a_terminals_program_names_its_host_with_flag_bit_0_set_and_a_detached_process_names_no_other_host() {
    // What `keeps_host` (consoles.rs) rests on, read on this runner's Windows:
    // a terminal's program names its host's pid, and it is made after the
    // host, so the host is kept. It names it with flag bit 0 set; `keeps_host`
    // does not read the flag bits, this records what the runners answer.
    // `keeps_host` reads the order in which a process and the host were made:
    // a process made before the host never keeps it, whether it names a gone
    // maker's pid (flag bit 0 clear, read on the dev PC, build 26320, for 228
    // processes), or a stale pid with bit 0 set (3 processes there), or
    // attached to the host's console from outside the terminal. The first
    // two cannot be made here on purpose (Windows picks pids), and the third
    // needs a process that attaches from outside, so `keeps_host`'s unit
    // tests cover all three. A process started with no console of its own
    // (DETACHED_PROCESS) answered 1 on the windows-2025 and windows-11-arm
    // runners (CI run 47514845702): no pid, so it keeps no host.
    let _serial = one_at_a_time();
    let t = terminal(&keeps_running());
    let host = host_made_in(t.from, t.to);
    // The terminal holds its program's handle, so its pid is its own. The
    // program names its host once it has started in the pseudoconsole.
    let program = t.pty.pid();
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut value = console_host_answer(program);
    while value & !3 != host.pid as usize {
        assert!(Instant::now() < deadline, "the terminal's program (process {program}) never named its host (process {}): it answered {value:#x}", host.pid);
        std::thread::sleep(Duration::from_millis(50));
        value = console_host_answer(program);
    }
    assert_eq!(value & 1, 1, "the terminal's program (process {program}) named its host (process {}) with flag bit 0 clear: {value:#x}", host.pid);

    // A run started with no console of its own (DETACHED_PROCESS), made by
    // this process; its handle is held, so its pid is its own.
    let run = start_run();
    // Its terminal's host, held so that dropping it ends it, as in every other
    // test here that starts a run.
    let _host = host_of(&run);
    let value = console_host_answer(run.0.id());
    let me = std::process::id() as usize;
    assert!(value & !3 == 0 || value & !3 == me, "a process with no console (process {}) named neither no process nor this process, its maker ({me}): {value:#x}", run.0.id());
}

#[test]
fn a_start_time_it_cannot_take_is_refused() {
    // More than ten seconds is not one start; nothing is read or ended.
    let out = Command::new(HELPER)
        .args(["end-console-host", "--made-from", "1", "--made-to", "100000002"])
        .stdin(Stdio::null())
        .output()
        .expect("run aicc-helper end-console-host");
    let err = String::from_utf8_lossy(&out.stderr).into_owned();
    assert_eq!(out.status.code(), Some(2), "{err}");
    assert!(err.contains("by ten seconds at most"), "not refused for its length: {err}");
    assert!(out.stdout.is_empty(), "it answered: {}", String::from_utf8_lossy(&out.stdout));
}
