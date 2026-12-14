//! The keeper's version resource (2.1.3-beta.38, RECP3 PR 2): the bytes of
//! the VS_VERSIONINFO that Task Manager and a file's Properties read from
//! aicc-helper.exe, and of the .res file that carries it to the linker.
//! `build.rs` takes this file (and `json.rs`) in by path, so the build script
//! and the library share one copy, and the bytes are tested on every OS
//! (`tests/version_resource.rs`). Std only: no resource compiler, no crate.
//!
//! Task Manager names a process by its FileDescription, so a held session's
//! keeper reads "AI Code Conductor session keeper" there, not a bare program
//! name a user might end by mistake. ProductName is the product's own,
//! FileVersion the helper's (Cargo.toml) and ProductVersion the app's
//! (package.json), as the app exe's own resource gives it
//! (scripts/win-exe-version.cjs). No company and no copyright line: nothing
//! about a person goes in a file the installer ships.

use crate::json::{self, Value};

/// The product's name when package.json cannot be read, or names none that
/// `product_name_of` takes: the name today. `tray::PRODUCT` is the build's
/// name, so the tray, the notice and the resource never name two products.
pub const FALLBACK_PRODUCT: &str = "AI Code Conductor";
/// The longest name or version taken from package.json.
const TEXT_MAX: usize = 64;
/// US English, Unicode: the one string table and its translation.
const LANGUAGE: u16 = 0x0409;
const CODE_PAGE: u16 = 0x04B0;
/// RT_VERSION, and the resource's name.
const RT_VERSION: u16 = 16;
const VERSION_NAME: u16 = 1;
/// MOVEABLE | PURE, as rc.exe marks a version resource.
const MEMORY_FLAGS: u16 = 0x0030;

/// `text` when it is one plain line: not blank, at most `TEXT_MAX`
/// characters, no control character.
fn plain(text: &str) -> Option<String> {
    let fits = !text.trim().is_empty() && text.chars().count() <= TEXT_MAX && !text.chars().any(char::is_control);
    fits.then(|| text.to_string())
}

/// package.json's `build.productName`, when it is a plain line.
pub fn product_name_of(package: &[u8]) -> Option<String> {
    let value = json::parse(package).ok()?;
    plain(value.get("build")?.get("productName")?.as_str()?)
}

/// package.json's `version`, when it is a plain line.
pub fn app_version_of(package: &[u8]) -> Option<String> {
    let value = json::parse(package).ok()?;
    plain(value.get("version").and_then(Value::as_str)?)
}

/// A version as Windows holds one: its first four numbers, before any
/// prerelease or build suffix; a part that is not a number Windows can hold
/// reads 0.
pub fn numbers(version: &str) -> [u16; 4] {
    let core = version.split(['-', '+']).next().unwrap_or("");
    let mut out = [0u16; 4];
    for (slot, part) in out.iter_mut().zip(core.split('.')) {
        *slot = part.parse::<u16>().unwrap_or(0);
    }
    out
}

/// The names and versions the resource carries.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Strings<'a> {
    pub product: &'a str,
    pub file_version: &'a str,
    pub product_version: &'a str,
}

fn utf16z(text: &str) -> Vec<u8> {
    text.encode_utf16().chain(std::iter::once(0)).flat_map(u16::to_le_bytes).collect()
}

fn pad4(bytes: &mut Vec<u8>) {
    while bytes.len() % 4 != 0 {
        bytes.push(0);
    }
}

/// One block of a VS_VERSIONINFO: its length (the padding after its last
/// part left out), its value's length (characters for text, bytes else), its
/// type (1 text, 0 binary), its key, its value and its children, each part
/// started on a four-byte boundary.
fn block(key: &str, text: bool, value: &[u8], value_length: usize, children: &[Vec<u8>]) -> Vec<u8> {
    let mut b = vec![0, 0];
    b.extend_from_slice(&(value_length as u16).to_le_bytes());
    b.extend_from_slice(&u16::from(text).to_le_bytes());
    b.extend_from_slice(&utf16z(key));
    pad4(&mut b);
    b.extend_from_slice(value);
    for child in children {
        pad4(&mut b);
        b.extend_from_slice(child);
    }
    let length = b.len() as u16;
    b[..2].copy_from_slice(&length.to_le_bytes());
    b
}

/// A string of the table: its value with its NUL, counted in characters.
fn string(key: &str, value: &str) -> Vec<u8> {
    let bytes = utf16z(value);
    block(key, true, &bytes, bytes.len() / 2, &[])
}

/// VS_FIXEDFILEINFO: an application for Windows NT, its two versions as
/// four numbers each.
fn fixed(file: [u16; 4], product: [u16; 4]) -> Vec<u8> {
    let high = |n: [u16; 4]| (u32::from(n[0]) << 16) | u32::from(n[1]);
    let low = |n: [u16; 4]| (u32::from(n[2]) << 16) | u32::from(n[3]);
    let words: [u32; 13] = [0xFEEF_04BD, 0x0001_0000, high(file), low(file), high(product), low(product), 0x3F, 0, 0x0004_0004, 1, 0, 0, 0];
    words.iter().flat_map(|w| w.to_le_bytes()).collect()
}

/// The VS_VERSIONINFO for `s`.
pub fn version_info(s: &Strings) -> Vec<u8> {
    let description = format!("{} session keeper", s.product);
    let strings = [
        string("FileDescription", &description),
        string("FileVersion", s.file_version),
        string("InternalName", "aicc-helper"),
        string("OriginalFilename", "aicc-helper.exe"),
        string("ProductName", s.product),
        string("ProductVersion", s.product_version),
    ];
    let table = block(&format!("{LANGUAGE:04X}{CODE_PAGE:04X}"), true, &[], 0, &strings);
    let string_info = block("StringFileInfo", true, &[], 0, &[table]);
    let mut translation = LANGUAGE.to_le_bytes().to_vec();
    translation.extend_from_slice(&CODE_PAGE.to_le_bytes());
    let var = block("Translation", false, &translation, translation.len(), &[]);
    let var_info = block("VarFileInfo", true, &[], 0, &[var]);
    let value = fixed(numbers(s.file_version), numbers(s.product_version));
    let mut info = block("VS_VERSION_INFO", false, &value, value.len(), &[string_info, var_info]);
    pad4(&mut info);
    info
}

/// One entry of a .res file: its header (a numbered type and name), then
/// its data, padded to four bytes.
fn entry(out: &mut Vec<u8>, kind: u16, name: u16, flags: u16, language: u16, data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out.extend_from_slice(&32u32.to_le_bytes());
    out.extend_from_slice(&[0xFF, 0xFF]);
    out.extend_from_slice(&kind.to_le_bytes());
    out.extend_from_slice(&[0xFF, 0xFF]);
    out.extend_from_slice(&name.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&language.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(data);
    pad4(out);
}

/// The .res file the linker takes: the empty entry every one starts with,
/// then the version resource.
pub fn res_file(info: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    entry(&mut out, 0, 0, 0, 0, &[]);
    entry(&mut out, RT_VERSION, VERSION_NAME, MEMORY_FLAGS, LANGUAGE, info);
    out
}
