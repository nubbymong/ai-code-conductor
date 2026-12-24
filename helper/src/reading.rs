//! The limits reading (capability `reading`, from helper 0.6.0; PARI42 PR 9;
//! docs/remote/helper-protocol.md section 15, "The limits reading"): the one
//! line the app declared at the launch (`term.launch` `reading`), run on
//! `reading.run` with no terminal, its standard input, output and error the
//! null device, so the program renews its own saved copy of its limits. One at
//! a time; ended at `LIMIT`, when the session or its program is over and at the
//! holder's end, with everything it started (`run.rs`'s process bounds).
//! Nothing of it is read, kept or sent but its exit code. At the session's end
//! it is told to end first and waited for after the session's own program
//! (`close`, then `wait_over`), so the two ends run side by side.

use crate::frame;
use crate::request::{self, ReadingLine};
use crate::run::{self, ExitWait, Program};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

pub const CAP: &str = "reading";
pub const RUN: &str = "reading.run";
pub const DONE: &str = "reading.done";

/// The most a run may take.
pub const LIMIT_RELEASE: Duration = Duration::from_secs(60);
/// And in a build with debug assertions, the one `cargo test` runs.
pub const LIMIT_TEST: Duration = Duration::from_secs(10);
pub const LIMIT: Duration = if cfg!(debug_assertions) { LIMIT_TEST } else { LIMIT_RELEASE };
/// How long the holder's end waits for the run it ended: the hangup's grace and
/// the kill's wait are within it.
const END_WAIT: Duration = Duration::from_secs(8);

/// What the launch declared, with what its folder and environment are.
pub struct Declared {
    pub line: ReadingLine,
    /// The launch's folder.
    pub cwd: String,
    /// Windows only: the launch's `pathFirst` when its environment is the
    /// holder's own with `env` over it (`envBase`); else None.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub own_env: Option<Vec<String>>,
}

enum Event {
    Exited,
    Stop,
}

#[derive(Default)]
struct State {
    declared: Option<Arc<Declared>>,
    /// The run under way: how it is told to stop.
    running: Option<Sender<Event>>,
    /// The session is ending: no run starts.
    closed: bool,
}

#[derive(Default)]
pub struct Reading {
    state: Mutex<State>,
    /// Woken when a run is over.
    idle: Condvar,
}

fn lock(state: &Mutex<State>) -> MutexGuard<'_, State> {
    state.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Reading {
    /// The launch's declared line, kept in memory for the session's life.
    pub fn declare(&self, declared: Declared) {
        lock(&self.state).declared = Some(Arc::new(declared));
    }

    /// Start the declared line; `done` is called once, when it is over, with
    /// its exit code, or None when it was ended. Refused with a code and a
    /// sentence, and `done` is not called.
    pub fn start(self: &Arc<Self>, done: impl FnOnce(Option<i64>) + Send + 'static) -> Result<(), (&'static str, String)> {
        let mut st = lock(&self.state);
        if st.closed {
            return Err((request::CODE_NOT_FOUND, "the session is ending".to_string()));
        }
        if st.running.is_some() {
            return Err((request::CODE_BUSY, "a reading is under way".to_string()));
        }
        let Some(declared) = st.declared.clone() else {
            return Err((request::CODE_NOT_FOUND, "this session's launch declared no reading".to_string()));
        };
        let program = run::Request { argv: declared.line.argv.clone(), cwd: declared.cwd.clone(), env: environment(&declared), line: declared.line.line.clone() };
        let (tx, events) = mpsc::channel();
        let (started, start) = mpsc::channel::<Result<(), String>>();
        let me = Arc::clone(self);
        let watch = tx.clone();
        // One thread starts the program, waits and ends it, so a program that
        // started always has the thread that ends it.
        thread::Builder::new()
            .spawn(move || match run::start_quiet(&program) {
                Ok((program, exit)) => {
                    let _ = started.send(Ok(()));
                    let code = me.wait(program, exit, watch, events);
                    lock(&me.state).running = None;
                    me.idle.notify_all();
                    done(code);
                }
                Err(why) => {
                    let _ = started.send(Err(why));
                }
            })
            .map_err(|e| (frame::CODE_IO, format!("the reading could not be started: {e}")))?;
        match start.recv() {
            Ok(Ok(())) => {
                st.running = Some(tx);
                Ok(())
            }
            Ok(Err(why)) => Err((frame::CODE_IO, why)),
            Err(_) => Err((frame::CODE_IO, "the reading could not be started".to_string())),
        }
    }

    /// Wait for the program's exit, the limit or a stop, then end everything it
    /// started. Its exit code when it exited by itself, else None.
    fn wait(&self, mut program: Program, exit: ExitWait, watch: Sender<Event>, events: Receiver<Event>) -> Option<i64> {
        // A watch that cannot be made ends the program at once.
        let watched = thread::Builder::new()
            .spawn(move || {
                exit.wait();
                let _ = watch.send(Event::Exited);
            })
            .is_ok();
        let by_itself = watched && matches!(events.recv_timeout(LIMIT), Ok(Event::Exited));
        let (code, _) = program.end();
        code.filter(|_| by_itself)
    }

    /// End the run under way, if any.
    pub fn stop(&self) {
        if let Some(tx) = &lock(&self.state).running {
            let _ = tx.send(Event::Stop);
        }
    }

    /// The session is ending: no run starts again, and the one under way is
    /// told to end. It is not waited for here (`wait_over`).
    pub fn close(&self) {
        let mut st = lock(&self.state);
        st.closed = true;
        if let Some(tx) = &st.running {
            let _ = tx.send(Event::Stop);
        }
    }

    /// Wait until no run is under way, at most `END_WAIT`.
    pub fn wait_over(&self) {
        let st = lock(&self.state);
        let _ = self.idle.wait_timeout_while(st, END_WAIT, |st| st.running.is_some());
    }
}

/// The run's whole environment, made as the launch's is: on Windows with
/// `envBase`, the holder's own with the declared variables over it and the
/// `pathFirst` folders first; else the declared variables alone.
#[cfg(windows)]
fn environment(d: &Declared) -> Vec<(String, String)> {
    match &d.own_env {
        Some(first) => crate::pty::merge_env(&crate::pty::own_vars(), &d.line.env, first),
        None => d.line.env.clone(),
    }
}

#[cfg(not(windows))]
fn environment(d: &Declared) -> Vec<(String, String)> {
    d.line.env.clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn declared() -> Declared {
        // Never started by these tests: each is refused first.
        Declared { line: ReadingLine { argv: vec!["/nowhere".to_string()], env: Vec::new(), line: None }, cwd: "/nowhere".to_string(), own_env: None }
    }

    fn refused(reading: &Arc<Reading>) -> (&'static str, String) {
        reading.start(|_| panic!("done for a run that was refused")).expect_err("refused")
    }

    #[test]
    fn a_run_has_sixty_seconds_and_ten_in_a_build_the_tests_run() {
        assert_eq!(LIMIT_RELEASE, Duration::from_secs(60));
        assert_eq!(LIMIT, if cfg!(debug_assertions) { LIMIT_TEST } else { LIMIT_RELEASE });
    }

    #[test]
    fn none_starts_with_none_declared_once_closed_or_when_the_program_cannot_be_started() {
        let reading = Arc::new(Reading::default());
        assert_eq!(refused(&reading).0, request::CODE_NOT_FOUND);
        reading.declare(declared());
        assert_eq!(refused(&reading).0, frame::CODE_IO, "no program is there");
        // A failed start leaves none under way.
        assert_eq!(refused(&reading).0, frame::CODE_IO);
        reading.close();
        let (code, why) = refused(&reading);
        assert_eq!((code, why.as_str()), (request::CODE_NOT_FOUND, "the session is ending"));
    }
}
