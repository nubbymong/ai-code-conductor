//! The wait mode, `aicc-helper wait` (2.1.3-beta.30, plan step L4.9;
//! protocol section 4): it reads its standard input to the end, keeps none
//! of it, prints nothing and exits 0. A script that must hold its exec open
//! for a tab's life, and has no reader of its own, runs it last: the app
//! keeps that exec's standard input open while the tab is open and ends it
//! with the tab. The Windows anchor's second start is that script (it ran
//! the self-test's line echo, `__echo`, before; `main.rs` keeps that as the
//! self-test's child).
//!
//! It reads with Rust's own standard input, as the bridge does
//! (`bridge.rs`), so a handle opened for overlapped reads is read as there.
//! It takes no argument: any is a usage error (2). Standard input that
//! cannot be read ends it with 1 and one line on standard error; on Windows
//! a pipe whose writer has gone reads as its end.

use std::io::{self, Read};

/// Read `input` to its end, keeping none of it: how many bytes it brought.
/// A read cut short by a signal is tried again; any other error is the
/// answer.
pub fn drain(mut input: impl Read) -> io::Result<u64> {
    let mut buf = [0u8; 4096];
    let mut total = 0u64;
    loop {
        match input.read(&mut buf) {
            Ok(0) => return Ok(total),
            Ok(n) => total += n as u64,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A reader of `parts`, each either some bytes or an error of a kind.
    struct Parts(Vec<Result<Vec<u8>, io::ErrorKind>>);

    impl Read for Parts {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            if self.0.is_empty() {
                return Ok(0);
            }
            match self.0.remove(0) {
                Ok(bytes) => {
                    let n = bytes.len().min(buf.len());
                    buf[..n].copy_from_slice(&bytes[..n]);
                    if n < bytes.len() {
                        self.0.insert(0, Ok(bytes[n..].to_vec()));
                    }
                    Ok(n)
                }
                Err(kind) => Err(io::Error::new(kind, "a test error")),
            }
        }
    }

    #[test]
    fn it_reads_to_the_end_keeping_nothing() {
        assert_eq!(drain(io::empty()).unwrap(), 0);
        assert_eq!(drain(&b"one line\n"[..]).unwrap(), 9);
        // More than one buffer's worth, in pieces; a read of 0 is the end.
        let parts = Parts(vec![Ok(vec![1; 10_000]), Ok(vec![2; 3]), Ok(Vec::new())]);
        assert_eq!(drain(parts).unwrap(), 10_003);
    }

    #[test]
    fn a_signal_is_read_past_and_any_other_error_is_the_answer() {
        let parts = Parts(vec![Ok(vec![1; 5]), Err(io::ErrorKind::Interrupted), Ok(vec![2; 5])]);
        assert_eq!(drain(parts).unwrap(), 10);
        let parts = Parts(vec![Ok(vec![1; 5]), Err(io::ErrorKind::PermissionDenied), Ok(vec![2; 5])]);
        assert_eq!(drain(parts).unwrap_err().kind(), io::ErrorKind::PermissionDenied);
    }
}
