//! Folders for the library's own tests, each level made on its own with its
//! mode set outright, never left to the umask.
//!
//! The library's tests run on threads of one process, which has one umask,
//! and a socket's bind beside them sets it to 0177 for the moment of the bind
//! (`umask.rs`; transport/unix.rs, `bind_private`). A folder made in that
//! moment is 0600, with no search bit, so nothing can be made inside it. CI's
//! Helper job has failed with "Permission denied" where a test made something
//! in a folder it had just made: on the macOS runner (a folder, clip.rs), on
//! the Linux runner (a file, capture.rs), and on the Linux runner at
//! 2.1.3-beta.26 (a file, claims.rs). That bind is the one thing in the
//! library that changes the umask. A mode set with `set_permissions` is not
//! touched by the umask, so each missing level is set to 0700 before anything
//! is made inside it.

use std::path::{Path, PathBuf};

/// `at`, and each folder above it that is missing, made one level at a time
/// and each set to 0700 (macOS and Linux) before the next is made inside it.
/// Folders already there are left as they are.
pub(crate) fn made(at: &Path) -> PathBuf {
    let missing: Vec<&Path> = at.ancestors().take_while(|p| matches!(std::fs::symlink_metadata(p), Err(e) if e.kind() == std::io::ErrorKind::NotFound)).collect();
    for level in missing.iter().rev() {
        std::fs::create_dir(level).expect("a folder");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(level, std::fs::Permissions::from_mode(0o700)).expect("its mode");
        }
    }
    at.to_path_buf()
}

/// `at`, new and empty: whatever an earlier run left there removed, then
/// made as `made` makes it.
pub(crate) fn fresh(at: &Path) -> PathBuf {
    let _ = std::fs::remove_dir_all(at);
    made(at)
}
