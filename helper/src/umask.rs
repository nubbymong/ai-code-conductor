//! The process's umask (macOS and Linux), from 2.1.3-beta.26.
//!
//! A socket's bind sets the umask to 0177 for the moment of the bind, so the
//! socket is 0600 from its first moment (transport/unix.rs, `bind_private`).
//! The umask is the whole process's, not a thread's, so while it is 0177:
//!
//! - a folder any other thread makes is 0600, with no search bit, and nothing
//!   can be made inside it ("Permission denied");
//! - a child any other thread starts keeps 0177 for its whole life, and every
//!   folder it makes is 0600 the same way.
//!
//! And `umask` sets the mask and gives back the old one in one call, but the
//! put-back is a second call: two binds that overlapped could each find the
//! other's 0177, and the last to put back left the process at 0177 for good.
//!
//! So the umask is changed here alone, under one lock held from the change to
//! its put-back (`with`). Two changes never overlap, and each puts back the
//! process's own umask. What must never run under another mask takes the same
//! lock while it runs (`steady`): the start of a terminal's child
//! (pty/unix.rs) and of a program with no terminal (run.rs: the run mode and
//! the limits reading), which a holder can make on a connection's thread while
//! its clock's thread binds its endpoint again (`serve.rs`), and the making of
//! the store folder (store.rs). Nothing is done under the lock but the change,
//! the one call it is for and the put-back, so it waits on no other lock. A
//! lock that a panic poisoned is taken as it is: the mask was put back as the
//! panic unwound (`PutBack`).
#![allow(unsafe_code)]

use std::sync::{Mutex, MutexGuard, PoisonError};

static LOCK: Mutex<()> = Mutex::new(());

/// While this is held, the umask is the process's own: no change is in force
/// and none can begin.
pub(crate) fn steady() -> MutexGuard<'static, ()> {
    LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Puts back the umask it holds when dropped, a panic's unwinding included.
struct PutBack(libc::mode_t);

impl Drop for PutBack {
    fn drop(&mut self) {
        unsafe {
            libc::umask(self.0);
        }
    }
}

/// `f`, run with the process's umask set to `mask`, and the umask found put
/// back after it, all under the lock.
pub(crate) fn with<T>(mask: libc::mode_t, f: impl FnOnce() -> T) -> T {
    // Dropped in the other order: the umask is put back, then the lock let go.
    let _steady = steady();
    let _back = PutBack(unsafe { libc::umask(mask) });
    f()
}

/// The process's umask, read under the lock (a read is a change and its
/// put-back).
#[cfg(test)]
pub(crate) fn now() -> libc::mode_t {
    let _steady = steady();
    unsafe {
        let mask = libc::umask(0o077);
        libc::umask(mask);
        mask
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::Duration;

    /// A mask other than `found` in others' read bit alone: a folder or file
    /// another test makes while it is in force is still the user's to use.
    fn other_than(found: libc::mode_t) -> libc::mode_t {
        found ^ 0o004
    }

    /// Two changes of the umask at the same moment, as two binds on two
    /// threads. Were they to overlap, the second would find the first's mask
    /// and put that back after the first had put back the umask found,
    /// leaving the process at the first's mask for good. Under the lock the
    /// second begins only once the first has put the umask back, and the
    /// umask found is the one left after both. The first is held up to 300
    /// ms for the second to begin beside it; none can, so it is held that
    /// long on every run, and no bind or start elsewhere waits longer.
    #[test]
    fn two_changes_of_the_umask_at_once_leave_the_umask_found() {
        let found = now();
        let mask = other_than(found);
        let (first_in_tx, first_in) = mpsc::channel();
        let (first_go, first_go_rx) = mpsc::channel::<()>();
        let first = std::thread::spawn(move || {
            with(mask, || {
                first_in_tx.send(()).expect("say the first change is in force");
                let _ = first_go_rx.recv();
            })
        });
        first_in.recv().expect("the first change began");
        let (second_in_tx, second_in) = mpsc::channel();
        let (second_go, second_go_rx) = mpsc::channel::<()>();
        let second = std::thread::spawn(move || {
            with(mask, || {
                let _ = second_in_tx.send(());
                let _ = second_go_rx.recv();
            })
        });
        let beside = second_in.recv_timeout(Duration::from_millis(300)).is_ok();
        first_go.send(()).expect("let the first end");
        first.join().expect("the first change");
        second_go.send(()).expect("let the second end");
        second.join().expect("the second change");
        let after = now();
        assert_eq!(after, found, "two changes of the umask left it at {after:o}, not the {found:o} found");
        assert!(!beside, "a second change of the umask began while the first was in force");
    }

    /// A panic while the umask is changed: the umask found is put back as it
    /// unwinds, and the lock it poisoned is taken as it is.
    #[test]
    fn a_panic_while_the_umask_is_changed_puts_it_back_and_the_lock_still_serves() {
        let found = now();
        let mask = other_than(found);
        let panicked = std::thread::spawn(move || with(mask, || panic!("a panic this test makes on purpose, with the umask changed"))).join();
        assert!(panicked.is_err(), "the change did not panic");
        let after = now();
        assert_eq!(after, found, "a panic left the umask at {after:o}, not the {found:o} found");
    }
}
