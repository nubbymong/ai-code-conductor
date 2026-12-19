//! Probe of lane MACP41 (issue #813): a Mac pasteboard writer and reader with
//! no crate, and the cheap readings that could tell a holder, before a paste,
//! that its account has no pasteboard. Never in the product: one file, built
//! with rustc alone by b41-mac-paste-ci.yml on a GitHub-hosted Mac.
//!
//!   rustc --edition 2021 -C opt-level=s -C strip=symbols b41-mac-pasteboard.rs
//!   ... --cfg linked      the same, AppKit linked at build time, not loaded
//!
//! Modes (each prints one line of JSON, and exits 0 when it did its work):
//!   noop                          nothing: what starting the program costs
//!   info                          is there a general pasteboard; its change count and types
//!   put <uti>=<file>... [--host-only]   clear it, then one item with each type's bytes
//!   get <uti> <file>              one type's bytes into a file
//!   clear [--if <change count>]   leave it empty (with --if: only when nothing was copied since)
//!   sense                         each cheap reading with its time in microseconds
//!
//! A pasteboard is only ever written on a throwaway CI runner.
#![allow(clippy::missing_safety_doc)]

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("macOS only");
    std::process::exit(2);
}

#[cfg(target_os = "macos")]
fn main() {
    std::process::exit(mac::run());
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{c_char, c_int, c_void, CStr, CString};
    use std::time::Instant;

    type Id = *mut c_void;
    type Sel = *mut c_void;

    #[cfg(linked)]
    #[link(name = "AppKit", kind = "framework")]
    extern "C" {
        static NSPasteboardTypePNG: Id;
    }

    extern "C" {
        fn dlopen(path: *const c_char, flags: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, name: *const c_char) -> *mut c_void;
        fn getuid() -> u32;
        static bootstrap_port: u32;
        fn bootstrap_look_up(bp: u32, name: *const c_char, port: *mut u32) -> c_int;
    }

    const RTLD_NOW: c_int = 2;
    const APPKIT: &str = "/System/Library/Frameworks/AppKit.framework/AppKit";
    const OBJC: &str = "/usr/lib/libobjc.A.dylib";

    fn c(s: &str) -> CString {
        CString::new(s).unwrap()
    }

    struct Objc {
        get_class: unsafe extern "C" fn(*const c_char) -> Id,
        sel: unsafe extern "C" fn(*const c_char) -> Sel,
        send: *mut c_void,
    }

    impl Objc {
        fn load() -> Option<Objc> {
            unsafe {
                let lib = dlopen(c(OBJC).as_ptr(), RTLD_NOW);
                #[cfg(linked)]
                std::hint::black_box(NSPasteboardTypePNG);
                if lib.is_null() || dlopen(c(APPKIT).as_ptr(), RTLD_NOW).is_null() {
                    return None;
                }
                let get_class = dlsym(lib, c("objc_getClass").as_ptr());
                let sel = dlsym(lib, c("sel_registerName").as_ptr());
                let send = dlsym(lib, c("objc_msgSend").as_ptr());
                let push = dlsym(lib, c("objc_autoreleasePoolPush").as_ptr());
                if get_class.is_null() || sel.is_null() || send.is_null() || push.is_null() {
                    return None;
                }
                let push: unsafe extern "C" fn() -> *mut c_void = std::mem::transmute(push);
                push();
                Some(Objc { get_class: std::mem::transmute(get_class), sel: std::mem::transmute(sel), send })
            }
        }
        unsafe fn class(&self, name: &str) -> Id {
            (self.get_class)(c(name).as_ptr())
        }
        unsafe fn s(&self, name: &str) -> Sel {
            (self.sel)(c(name).as_ptr())
        }
        unsafe fn id0(&self, o: Id, m: &str) -> Id {
            let f: unsafe extern "C" fn(Id, Sel) -> Id = std::mem::transmute(self.send);
            f(o, self.s(m))
        }
        unsafe fn id1(&self, o: Id, m: &str, a: Id) -> Id {
            let f: unsafe extern "C" fn(Id, Sel, Id) -> Id = std::mem::transmute(self.send);
            f(o, self.s(m), a)
        }
        unsafe fn int0(&self, o: Id, m: &str) -> isize {
            let f: unsafe extern "C" fn(Id, Sel) -> isize = std::mem::transmute(self.send);
            f(o, self.s(m))
        }
        unsafe fn int1(&self, o: Id, m: &str, a: usize) -> isize {
            let f: unsafe extern "C" fn(Id, Sel, usize) -> isize = std::mem::transmute(self.send);
            f(o, self.s(m), a)
        }
        unsafe fn string(&self, s: &str) -> Id {
            let f: unsafe extern "C" fn(Id, Sel, *const c_char) -> Id = std::mem::transmute(self.send);
            f(self.class("NSString"), self.s("stringWithUTF8String:"), c(s).as_ptr())
        }
        unsafe fn text(&self, s: Id) -> String {
            if s.is_null() {
                return String::new();
            }
            let p = self.id0(s, "UTF8String") as *const c_char;
            if p.is_null() { String::new() } else { CStr::from_ptr(p).to_string_lossy().into_owned() }
        }
        unsafe fn data(&self, bytes: &[u8]) -> Id {
            let f: unsafe extern "C" fn(Id, Sel, *const u8, usize) -> Id = std::mem::transmute(self.send);
            f(self.class("NSData"), self.s("dataWithBytes:length:"), bytes.as_ptr(), bytes.len())
        }
        unsafe fn pasteboard(&self) -> Id {
            self.id0(self.class("NSPasteboard"), "generalPasteboard")
        }
        unsafe fn types(&self, pb: Id) -> Vec<String> {
            let list = self.id0(pb, "types");
            if list.is_null() {
                return Vec::new();
            }
            (0..self.int0(list, "count") as usize)
                .map(|i| {
                    let f: unsafe extern "C" fn(Id, Sel, usize) -> Id = std::mem::transmute(self.send);
                    self.text(f(list, self.s("objectAtIndex:"), i))
                })
                .collect()
        }
    }

    fn quoted(s: &str) -> String {
        let mut out = String::from("\"");
        for ch in s.chars() {
            match ch {
                '"' | '\\' => {
                    out.push('\\');
                    out.push(ch)
                }
                c if (c as u32) < 0x20 => out.push(' '),
                c => out.push(c),
            }
        }
        out.push('"');
        out
    }

    fn info(o: &Objc) -> String {
        unsafe {
            let pb = o.pasteboard();
            if pb.is_null() {
                return "\"pasteboard\":false".into();
            }
            let types: Vec<String> = o.types(pb).iter().map(|t| quoted(t)).collect();
            format!("\"pasteboard\":true,\"changeCount\":{},\"types\":[{}]", o.int0(pb, "changeCount"), types.join(","))
        }
    }

    pub fn run() -> i32 {
        let args: Vec<String> = std::env::args().skip(1).collect();
        let mode = args.first().map(String::as_str).unwrap_or("");
        let started = Instant::now();
        if mode == "noop" {
            return 0;
        }
        if mode == "sense" {
            println!("{{{}}}", sense());
            return 0;
        }
        let Some(o) = Objc::load() else {
            println!("{{\"error\":\"AppKit did not load\"}}");
            return 5;
        };
        let loaded = started.elapsed().as_micros();
        let pb = unsafe { o.pasteboard() };
        let (code, body) = match mode {
            "info" => (if pb.is_null() { 7 } else { 0 }, info(&o)),
            _ if pb.is_null() => (7, "\"pasteboard\":false".to_string()),
            // `clear --if <n>`: only while nothing has been copied since change count <n>.
            "clear" => unsafe {
                let now = o.int0(pb, "changeCount");
                match args.get(2).and_then(|n| n.parse().ok()) {
                    Some(n) if args[1] == "--if" && now != n => (0, format!("\"left\":{now}")),
                    _ => (0, format!("\"changeCount\":{}", o.int0(pb, "clearContents"))),
                }
            },
            "put" => unsafe {
                let host_only = args.iter().any(|a| a == "--host-only");
                let count = if host_only { o.int1(pb, "prepareForNewContentsWithOptions:", 1) } else { o.int0(pb, "clearContents") };
                let mut said = Vec::new();
                let mut all = true;
                for a in args.iter().skip(1).filter(|a| !a.starts_with("--")) {
                    let (uti, file) = a.split_once('=').unwrap_or((a, ""));
                    match std::fs::read(file) {
                        Ok(bytes) => {
                            let f: unsafe extern "C" fn(Id, Sel, Id, Id) -> i8 = std::mem::transmute(o.send);
                            let ok = f(pb, o.s("setData:forType:"), o.data(&bytes), o.string(uti)) != 0;
                            all &= ok;
                            said.push(format!("{}:{}", quoted(uti), ok));
                        }
                        Err(e) => {
                            all = false;
                            said.push(format!("{}:{}", quoted(uti), quoted(&e.to_string())));
                        }
                    }
                }
                (if all { 0 } else { 7 }, format!("\"cleared\":{count},\"hostOnly\":{host_only},\"put\":{{{}}},{}", said.join(","), info(&o)))
            },
            "get" if args.len() == 3 => unsafe {
                let d = o.id1(pb, "dataForType:", o.string(&args[1]));
                if d.is_null() {
                    (6, "\"bytes\":null".to_string())
                } else {
                    let n = o.int0(d, "length") as usize;
                    let p = o.id0(d, "bytes") as *const u8;
                    let bytes = if n == 0 { &[][..] } else { std::slice::from_raw_parts(p, n) };
                    match std::fs::write(&args[2], bytes) {
                        Ok(()) => (0, format!("\"bytes\":{n}")),
                        Err(e) => (3, format!("\"error\":{}", quoted(&e.to_string()))),
                    }
                }
            },
            _ => (2, "\"error\":\"usage\"".to_string()),
        };
        println!("{{{body},\"loadMicros\":{loaded},\"allMicros\":{}}}", started.elapsed().as_micros());
        code
    }

    fn timed<F: FnOnce() -> String>(name: &str, f: F) -> String {
        let t = Instant::now();
        let said = f();
        format!("{}:{{\"says\":{said},\"micros\":{}}}", quoted(name), t.elapsed().as_micros())
    }

    /// The service the pasteboard server answers on, looked up in this
    /// process's own bootstrap: no framework, nothing started, nothing asked.
    fn look_up(name: &str) -> String {
        unsafe {
            let mut port = 0u32;
            let r = bootstrap_look_up(bootstrap_port, c(name).as_ptr(), &mut port);
            format!("{{\"status\":{r},\"port\":{}}}", port != 0)
        }
    }

    fn run_program(program: &str, args: &[&str]) -> String {
        match std::process::Command::new(program).args(args).output() {
            Ok(out) => {
                let first = String::from_utf8_lossy(if out.stdout.is_empty() { &out.stderr } else { &out.stdout }).lines().next().unwrap_or("").to_string();
                format!("{{\"exit\":{},\"first\":{}}}", out.status.code().unwrap_or(-1), quoted(&first))
            }
            Err(e) => quoted(&e.to_string()),
        }
    }

    fn sense() -> String {
        let uid = unsafe { getuid() };
        let mut said = vec![format!("\"uid\":{uid}")];
        said.push(timed("bootstrap_look_up com.apple.pasteboard.1", || look_up("com.apple.pasteboard.1")));
        said.push(timed("bootstrap_look_up com.apple.pboard", || look_up("com.apple.pboard")));
        said.push(timed("bootstrap_look_up com.apple.windowserver.active", || look_up("com.apple.windowserver.active")));
        said.push(timed("bootstrap_look_up no such service", || look_up("com.example.aicc.none")));
        said.push(timed("launchctl print gui/uid", || run_program("/bin/launchctl", &["print", &format!("gui/{uid}")])));
        said.push(timed("launchctl print user/uid", || run_program("/bin/launchctl", &["print", &format!("user/{uid}")])));
        said.push(timed("launchctl managername", || run_program("/bin/launchctl", &["managername"])));
        said.push(timed("launchctl manageruid", || run_program("/bin/launchctl", &["manageruid"])));
        said.push(timed("stat /dev/console", || run_program("/usr/bin/stat", &["-f%Su", "/dev/console"])));
        said.push(timed("SessionGetInfo", || unsafe {
            let lib = dlopen(c("/System/Library/Frameworks/Security.framework/Security").as_ptr(), RTLD_NOW);
            let f = if lib.is_null() { std::ptr::null_mut() } else { dlsym(lib, c("SessionGetInfo").as_ptr()) };
            if f.is_null() {
                return "null".into();
            }
            let f: unsafe extern "C" fn(u32, *mut u32, *mut u32) -> i32 = std::mem::transmute(f);
            let (mut id, mut bits) = (0u32, 0u32);
            let r = f(u32::MAX, &mut id, &mut bits);
            format!("{{\"status\":{r},\"session\":{id},\"graphic\":{},\"remote\":{},\"bits\":{bits}}}", bits & 0x10 != 0, bits & 0x1000 != 0)
        }));
        said.push(timed("CGSessionCopyCurrentDictionary", || unsafe {
            let lib = dlopen(c("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics").as_ptr(), RTLD_NOW);
            let f = if lib.is_null() { std::ptr::null_mut() } else { dlsym(lib, c("CGSessionCopyCurrentDictionary").as_ptr()) };
            if f.is_null() {
                return "null".into();
            }
            let f: unsafe extern "C" fn() -> *mut c_void = std::mem::transmute(f);
            format!("{{\"dictionary\":{}}}", !f().is_null())
        }));
        said.push(timed("NSPasteboard generalPasteboard (AppKit loaded for it)", || match Objc::load() {
            Some(o) => format!("{{{}}}", info(&o)),
            None => "null".into(),
        }));
        said.join(",")
    }
}
