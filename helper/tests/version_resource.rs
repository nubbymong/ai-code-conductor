//! The keeper's version resource (2.1.3-beta.38, RECP3 PR 2; `build.rs`,
//! `src/version_info.rs`): what Task Manager and a file's Properties show
//! for aicc-helper.exe. Its FileDescription is "<product name> session
//! keeper", its ProductName the product's own, and both its versions the
//! helper's own (Cargo.toml), never the app's: the keeper's bytes change only
//! when the helper does, not at an app version bump. The product name comes from the app's
//! package.json `build.productName` (build.rs), the same the tray and the
//! notice name, so a rename needs no change in the helper. The bytes are
//! made with std only and checked here on every OS; the Windows build's
//! resource is read back with Windows' own calls.

use aicc_helper::json::{self, Value};
use aicc_helper::version_info::{self, Strings};

fn package() -> Value {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("package.json");
    let bytes = std::fs::read(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    json::parse(&bytes).expect("package.json reads as JSON")
}

fn product_name() -> String {
    package().get("build").and_then(|b| b.get("productName")).and_then(Value::as_str).expect("build.productName").to_string()
}

#[test]
fn the_tray_and_the_notice_name_the_product_the_build_names() {
    assert_eq!(aicc_helper::tray::PRODUCT, product_name());
    assert_eq!(aicc_helper::tray::OPEN_ITEM, format!("Open {}", product_name()));
    // The name build.rs falls back to when it cannot read package.json is
    // the product's name today.
    assert_eq!(version_info::FALLBACK_PRODUCT, "AI Code Conductor");
}

#[test]
fn the_product_name_is_read_from_package_json_and_checked() {
    let of = |text: &str| version_info::product_name_of(text.as_bytes());
    assert_eq!(of(r#"{"build":{"productName":"AI Code Conductor"}}"#).as_deref(), Some("AI Code Conductor"));
    assert_eq!(of(r#"{"build":{"productName":"Shift Conductor"},"version":"3.0.0"}"#).as_deref(), Some("Shift Conductor"));
    for bad in [
        r#"{}"#,
        r#"{"build":{}}"#,
        r#"{"build":{"productName":""}}"#,
        r#"{"build":{"productName":"   "}}"#,
        r#"{"build":{"productName":7}}"#,
        r#"{"build":{"productName":"Two\nlines"}}"#,
        r#"{"build":{"productName":"Tab\there"}}"#,
        r#"{"build":{"productName":"Over 64 characters, which no product name here needs to be, ever."}}"#,
        "not json",
    ] {
        assert_eq!(of(bad), None, "{bad}");
    }
}

#[test]
fn windows_reads_a_version_as_four_numbers() {
    assert_eq!(version_info::numbers("2.1.3-beta.37"), [2, 1, 3, 0]);
    assert_eq!(version_info::numbers("2.1.3"), [2, 1, 3, 0]);
    assert_eq!(version_info::numbers("0.4.0"), [0, 4, 0, 0]);
    assert_eq!(version_info::numbers("1.2"), [1, 2, 0, 0]);
    assert_eq!(version_info::numbers("1.2.3.4.5"), [1, 2, 3, 4]);
    assert_eq!(version_info::numbers("70000.1.2"), [0, 1, 2, 0], "a part too large for Windows reads 0");
    assert_eq!(version_info::numbers("x"), [0, 0, 0, 0]);
}

/// One block of a VS_VERSIONINFO: its key, its value's bytes, its children.
struct Block {
    key: String,
    kind: u16,
    value: Vec<u8>,
    children: Vec<Block>,
}

fn u16_at(b: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([b[at], b[at + 1]])
}

fn align4(n: usize) -> usize {
    (n + 3) & !3
}

/// Read the block at the start of `b`, as Windows walks one.
fn read_block(b: &[u8]) -> Block {
    let length = u16_at(b, 0) as usize;
    let value_length = u16_at(b, 2) as usize;
    let kind = u16_at(b, 4);
    assert!(length <= b.len() && length >= 6, "a block of {length} bytes in {}", b.len());
    let mut at = 6;
    let mut key = Vec::new();
    while u16_at(b, at) != 0 {
        key.push(u16_at(b, at));
        at += 2;
    }
    at = align4(at + 2);
    // A text value's length counts its characters, a binary one's its bytes.
    let value_bytes = if kind == 1 { value_length * 2 } else { value_length };
    let value = b[at..at + value_bytes].to_vec();
    at = align4(at + value_bytes);
    let mut children = Vec::new();
    while at < length {
        let child = read_block(&b[at..length]);
        let child_length = u16_at(b, at) as usize;
        children.push(child);
        at = align4(at + child_length);
    }
    Block { key: String::from_utf16(&key).expect("a UTF-16 key"), kind, value, children }
}

fn text(value: &[u8]) -> String {
    let units: Vec<u16> = value.chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    let n = units.iter().position(|u| *u == 0).unwrap_or(units.len());
    String::from_utf16(&units[..n]).expect("UTF-16 text")
}

#[test]
fn the_version_info_holds_the_names_and_versions_and_walks_as_windows_walks_it() {
    let strings = Strings { product: "AI Code Conductor", file_version: "0.4.0", product_version: "2.1.3-beta.38" };
    let info = version_info::version_info(&strings);
    assert_eq!(info.len() % 4, 0);
    let root = read_block(&info);
    assert_eq!(u16_at(&info, 0) as usize, info.len());
    assert_eq!(root.key, "VS_VERSION_INFO");
    assert_eq!(root.kind, 0);
    // VS_FIXEDFILEINFO: its signature, its structure version, the four
    // numbers of each version, an application for Windows NT.
    let fixed: Vec<u32> = root.value.chunks(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
    assert_eq!(fixed.len(), 13);
    assert_eq!(fixed[0], 0xFEEF_04BD);
    assert_eq!(fixed[1], 0x0001_0000);
    assert_eq!((fixed[2], fixed[3]), (4, 0), "file version 0.4.0.0");
    assert_eq!((fixed[4], fixed[5]), ((2 << 16) | 1, 3 << 16), "product version 2.1.3.0");
    assert_eq!(fixed[6], 0x3F);
    assert_eq!(fixed[8], 0x0004_0004);
    assert_eq!(fixed[9], 1);
    let keys: Vec<&str> = root.children.iter().map(|c| c.key.as_str()).collect();
    assert_eq!(keys, ["StringFileInfo", "VarFileInfo"]);
    let table = &root.children[0].children[0];
    assert_eq!(table.key, "040904B0");
    let strings: Vec<(String, String)> = table.children.iter().map(|s| (s.key.clone(), text(&s.value))).collect();
    let want = [
        ("FileDescription", "AI Code Conductor session keeper"),
        ("FileVersion", "0.4.0"),
        ("InternalName", "aicc-helper"),
        ("OriginalFilename", "aicc-helper.exe"),
        ("ProductName", "AI Code Conductor"),
        ("ProductVersion", "2.1.3-beta.38"),
    ];
    assert_eq!(strings, want.map(|(k, v)| (k.to_string(), v.to_string())));
    // No company, no person: nothing personal goes in a file the installer ships.
    assert!(table.children.iter().all(|s| s.key != "CompanyName" && s.key != "LegalCopyright"));
    assert!(table.children.iter().all(|s| s.kind == 1));
    let translation = &root.children[1].children[0];
    assert_eq!(translation.key, "Translation");
    assert_eq!(translation.value, [0x09, 0x04, 0xB0, 0x04]);
}

#[test]
fn the_res_file_is_an_empty_entry_then_one_version_entry() {
    let info = version_info::version_info(&Strings { product: "AI Code Conductor", file_version: "0.4.0", product_version: "2.1.3" });
    let res = version_info::res_file(&info);
    // The empty 32-byte entry every .res file starts with.
    let mut empty = vec![0u8, 0, 0, 0, 32, 0, 0, 0, 0xFF, 0xFF, 0, 0, 0xFF, 0xFF, 0, 0];
    empty.extend_from_slice(&[0u8; 16]);
    assert_eq!(&res[..32], &empty[..]);
    // RT_VERSION (16), name 1, moveable and pure, US English.
    let header = &res[32..64];
    assert_eq!(u32::from_le_bytes([header[0], header[1], header[2], header[3]]) as usize, info.len());
    assert_eq!(&header[4..16], &[32, 0, 0, 0, 0xFF, 0xFF, 16, 0, 0xFF, 0xFF, 1, 0]);
    assert_eq!(&header[16..20], &[0, 0, 0, 0]);
    assert_eq!(&header[20..24], &[0x30, 0, 0x09, 0x04]);
    assert_eq!(&header[24..32], &[0u8; 8]);
    assert_eq!(&res[64..64 + info.len()], &info[..]);
    assert_eq!(res.len(), 64 + align4(info.len()));
}

#[cfg(windows)]
mod built {
    use std::ffi::c_void;
    use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// The version resource of `exe`, as Windows reads it; None when it has none.
    fn resource(exe: &str) -> Option<Vec<u8>> {
        let path = wide(exe);
        let mut handle = 0u32;
        // SAFETY: `path` is NUL-ended and `handle` a local.
        let size = unsafe { GetFileVersionInfoSizeW(path.as_ptr(), &mut handle) };
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        // SAFETY: `data` holds `size` bytes.
        let ok = unsafe { GetFileVersionInfoW(path.as_ptr(), 0, size, data.as_mut_ptr() as *mut c_void) };
        assert_ne!(ok, 0, "GetFileVersionInfoW: {}", std::io::Error::last_os_error());
        Some(data)
    }

    fn query(data: &[u8], what: &str) -> Option<(*const u8, u32)> {
        let sub = wide(what);
        let mut at: *mut c_void = std::ptr::null_mut();
        let mut len = 0u32;
        // SAFETY: `data` is a whole resource GetFileVersionInfoW read, alive
        // through the call; the pointer given back points into it.
        let ok = unsafe { VerQueryValueW(data.as_ptr() as *const c_void, sub.as_ptr(), &mut at, &mut len) };
        (ok != 0 && !at.is_null()).then_some((at as *const u8, len))
    }

    fn string(data: &[u8], name: &str) -> Option<String> {
        let (at, len) = query(data, &format!("\\StringFileInfo\\040904B0\\{name}"))?;
        // SAFETY: VerQueryValueW points at `len` characters inside `data`.
        let units = unsafe { std::slice::from_raw_parts(at as *const u16, len as usize) };
        let n = units.iter().position(|u| *u == 0).unwrap_or(units.len());
        Some(String::from_utf16_lossy(&units[..n]))
    }

    #[test]
    fn the_keeper_exe_names_the_product_and_says_session_keeper() {
        let data = resource(env!("CARGO_BIN_EXE_aicc-helper")).expect("aicc-helper.exe has no version resource");
        let product = super::product_name();
        assert_eq!(string(&data, "FileDescription").as_deref(), Some(format!("{product} session keeper").as_str()));
        assert_eq!(string(&data, "ProductName").as_deref(), Some(product.as_str()));
        assert_eq!(string(&data, "ProductName").as_deref(), Some(aicc_helper::tray::PRODUCT), "the resource and the tray name two products");
        assert_eq!(string(&data, "FileVersion").as_deref(), Some(env!("CARGO_PKG_VERSION")));
        // The helper's own version, never the app's (package.json's), so the
        // keeper's bytes do not change at an app version bump alone.
        assert_eq!(string(&data, "ProductVersion").as_deref(), Some(env!("CARGO_PKG_VERSION")));
        let app = super::package().get("version").and_then(aicc_helper::json::Value::as_str).expect("version").to_string();
        if app != env!("CARGO_PKG_VERSION") {
            assert_ne!(string(&data, "ProductVersion").as_deref(), Some(app.as_str()), "the keeper carries the app's version");
        }
        assert_eq!(string(&data, "OriginalFilename").as_deref(), Some("aicc-helper.exe"));
        let (at, len) = query(&data, "\\").expect("no VS_FIXEDFILEINFO");
        assert_eq!(len, 52);
        // SAFETY: VerQueryValueW points at the 52-byte VS_FIXEDFILEINFO inside `data`.
        let fixed = unsafe { std::slice::from_raw_parts(at, 52) };
        assert_eq!(u32::from_le_bytes([fixed[0], fixed[1], fixed[2], fixed[3]]), 0xFEEF_04BD);
        let n = aicc_helper::version_info::numbers(env!("CARGO_PKG_VERSION"));
        let word = |at: usize| u32::from_le_bytes([fixed[at], fixed[at + 1], fixed[at + 2], fixed[at + 3]]);
        assert_eq!(word(8), (u32::from(n[0]) << 16) | u32::from(n[1]));
        // The product version's four numbers are the helper's too.
        assert_eq!((word(16), word(20)), ((u32::from(n[0]) << 16) | u32::from(n[1]), (u32::from(n[2]) << 16) | u32::from(n[3])));
    }

    #[test]
    fn only_the_keeper_carries_it() {
        // build.rs links the resource into the aicc-helper program alone.
        assert!(resource(env!("CARGO_BIN_EXE_aicc-fake-cli")).is_none(), "the fake CLI carries the keeper's version resource");
    }
}
