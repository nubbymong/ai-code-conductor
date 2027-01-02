//! The session helper's library: the pieces `main.rs` and the tests share.
//!
//! The helper's transport is local only (a named pipe on Windows, a Unix
//! socket in a private folder elsewhere, `transport/`). One thing more opens a
//! socket: the loopback port of a session's tool events (`hook_http.rs`,
//! ADR-061), in a holder started for the app's own computer, when the app asks.
//! CI fails if the standard library's networking module is used anywhere else
//! in `src/` (threat model 3.10).
#![deny(unsafe_code)]

pub mod askpass;
pub mod bridge;
pub mod capture;
pub mod claims;
pub mod clip;
pub mod client;
pub mod cmdline;
pub mod codex_status;
pub mod consoles;
pub mod conversation;
pub mod detach;
pub mod field;
pub mod frame;
pub mod health;
pub mod hello;
pub mod holder;
pub mod hook;
pub mod hook_http;
pub mod hostclip;
pub mod inbox;
pub mod json;
pub mod limits;
pub mod memory;
pub mod notice;
pub mod paste;
pub mod picture;
pub mod pids;
pub mod pty;
pub mod random;
pub mod reading;
pub mod relay;
pub mod request;
pub mod ring;
pub mod run;
pub mod screen;
pub mod selftest;
pub mod serve;
pub mod start;
pub mod status;
pub mod store;
pub mod sudo;
#[cfg(test)]
mod test_folder;
pub mod tools;
pub mod transport;
pub mod tray;
#[cfg(unix)]
mod umask;
pub mod usage;
pub mod version_info;
pub mod wait;
#[cfg(target_os = "linux")]
pub mod wayland;
#[cfg(windows)]
mod winproc;

/// The helper's version, from Cargo.toml.
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
