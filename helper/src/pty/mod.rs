//! One pseudo-terminal with one child on it, the same shape on every OS:
//! `openpty` and a child on the slave on Unix, ConPTY on Windows. The helper
//! uses it to hold the CLI's terminal (protocol sections 5 and 15).
//!
//! `spawn_with` returns the terminal and a reader for what the child writes.
//! On Unix the reader ends when the child and everything it started have
//! closed the terminal. On Windows it ends only when the pseudoconsole is
//! closed (`close_output`), so callers do not rely on the reader's end.
//!
//! A caller learns of the child's exit through an exit watch (`exit_watch`):
//! `ExitWatch::wait` blocks a thread of the caller's until the child has
//! exited, without the terminal and with no clock waking it meanwhile. The
//! caller then reads the exit code with `try_wait`. On Windows the watch
//! waits on a handle of its own that may only wait. On Unix it leaves the
//! child unreaped (`WNOWAIT`): `try_wait` is the one place the child is
//! reaped, so its id is freed only through the terminal, as every decision
//! to signal its session is made; each start sets SIGCHLD back to its
//! default, so the system never reaps the child itself.
//!
//! The child is started in a unit that can be ended whole: a job object owned
//! by the holder on Windows (the holder itself is in none, probe P7), its own
//! session and process group on Unix. `end_tree` ends everything in it.

use std::io;

#[cfg(unix)]
mod unix;
#[cfg(unix)]
pub use unix::{ExitWatch, Pty};
#[cfg(unix)]
pub(crate) use unix::{session_left, signal_session};

#[cfg(windows)]
mod windows;
#[cfg(windows)]
pub use windows::{end_children_with_this_process, ExitWatch, Pty};
/// What the run mode starts its program with on Windows (`run.rs`): the
/// environment block, this process's own variables, and a job that ends its
/// processes when its last handle closes.
#[cfg(windows)]
pub(crate) use windows::{env_block, new_job, own_vars};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PtySize {
    pub cols: u16,
    pub rows: u16,
}

impl Default for PtySize {
    fn default() -> PtySize {
        PtySize { cols: 80, rows: 24 }
    }
}

/// Which ConPTY a Windows terminal runs on (the launch field `conpty`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Conpty {
    /// The one built into Windows; on macOS and Linux, the only choice.
    System,
    /// The `conpty.dll` in a `conpty` folder beside the helper's own program
    /// file, with the `OpenConsole.exe` it starts. Windows only.
    Bundled,
}

/// What to start on the terminal.
///
/// `cwd: None` and `env: None` keep the holder's own folder and environment:
/// the self-test and the in-process tests use that. A launch frame always
/// gives both, and `env` is then the child's WHOLE environment: nothing of the
/// holder's own is added, except `TERM` on Unix when `env` has none, and
/// unless `own_env` is given.
///
/// `line`, `conpty` and `own_env` are for Windows only. `line` is the exact
/// command line the program reads; the program started is `argv[0]`, which
/// then holds it alone and is never a batch file, nor a name Windows opens
/// as another (one ending in `\` or `/`, or with a part made only of dots
/// and spaces, such as `.` or `..`). `own_env` (from 2.1.3-beta.30, plan step
/// L4.7, ADR-030 D10) makes the child's environment the holder's own with
/// `env` laid over it and these folders in front of its Path (`merge_env`):
/// a Windows host has no login shell to build one.
pub struct SpawnOptions<'a> {
    pub argv: &'a [String],
    pub cwd: Option<&'a str>,
    pub env: Option<&'a [(String, String)]>,
    pub size: PtySize,
    pub line: Option<&'a str>,
    pub conpty: Conpty,
    pub own_env: Option<&'a [String]>,
    /// The end a plain terminal asks for (launch field `usualEnd`, from
    /// 2.1.3-beta.44): it ends as a closed terminal ends without the helper,
    /// and what that leaves running runs on (`Pty::end_tree`). False: the
    /// whole tree is ended, as for an assistant's session.
    pub usual_end: bool,
}

/// The environment of a launch on the holder's own (`own_env`, the launch
/// fields `envBase` and `pathFirst`, from 2.1.3-beta.30, plan step L4.7):
/// `base`, the holder's own environment, with each of `launch`'s variables
/// over it, then the folders of `path_first`, in their order, in front of
/// Path. Names are compared without case, as Windows compares them: a
/// launch's variable takes the place of the base's of the same name, under
/// the launch's spelling. Path keeps the name it has, `Path` when there was
/// none. A base variable that cannot be in an environment block is left out:
/// an empty name, one with `=` (such as the `=C:` folders cmd.exe keeps) or
/// NUL, a value with NUL; and of two base names that differ only in case,
/// the first. Pure: the caller reads the base, and it runs on every system.
pub fn merge_env(base: &[(String, String)], launch: &[(String, String)], path_first: &[String]) -> Vec<(String, String)> {
    // Each variable with its name folded once, so names are compared by it.
    let mut env: Vec<(String, String, String)> = Vec::with_capacity(base.len() + launch.len() + 1);
    for (name, value) in base {
        let fits = !name.is_empty() && !name.contains(['=', '\0']) && !value.contains('\0');
        let key = name.to_uppercase();
        if fits && !env.iter().any(|(k, _, _)| *k == key) {
            env.push((key, name.clone(), value.clone()));
        }
    }
    for (name, value) in launch {
        let key = name.to_uppercase();
        match env.iter().position(|(k, _, _)| *k == key) {
            Some(at) => env[at] = (key, name.clone(), value.clone()),
            None => env.push((key, name.clone(), value.clone())),
        }
    }
    if !path_first.is_empty() {
        let front = path_first.join(";");
        match env.iter().position(|(k, _, _)| k.as_str() == "PATH") {
            Some(at) if env[at].2.is_empty() => env[at].2 = front,
            Some(at) => env[at].2 = format!("{front};{}", env[at].2),
            None => env.push(("PATH".to_string(), "Path".to_string(), front)),
        }
    }
    env.into_iter().map(|(_, name, value)| (name, value)).collect()
}

pub(crate) fn check_argv(argv: &[String]) -> io::Result<()> {
    if argv.is_empty() || argv[0].is_empty() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "no program to run"));
    }
    if argv.iter().any(|a| a.contains('\0')) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "an argument holds a NUL character"));
    }
    Ok(())
}

/// True when `program` names a batch file: a name ending in `.bat` or
/// `.cmd`, in any case, once the trailing dots and spaces Windows drops from
/// a name are dropped. Windows starts a batch file through cmd.exe, which
/// would then read every word of an exact command line as commands.
pub fn is_batch_file(program: &str) -> bool {
    let name = program.trim_end_matches(|c: char| c == '.' || c == ' ').to_ascii_lowercase();
    name.ends_with(".bat") || name.ends_with(".cmd")
}

/// True when Windows would open `program` by another name than it says: a
/// name that ends in `\` or `/`, or has a part made only of dots and spaces,
/// such as `.` or `..`. Windows resolves those parts, and reads `/` as `\`,
/// before it opens the file, so `C:\x\tool.cmd\.` and `C:\x\tool.cmd\sub\..`
/// open `C:\x\tool.cmd`. With an exact command line such a name is refused,
/// so `is_batch_file` reads the name Windows opens. A `\\.\` device path
/// has a `.` part, so it is refused with a line too.
pub fn is_renamed_by_windows(program: &str) -> bool {
    let separator = |c: char| c == '\\' || c == '/';
    program.ends_with(separator) || program.split(separator).any(|part| !part.is_empty() && part.chars().all(|c| c == '.' || c == ' '))
}

/// The Windows fields, checked again here as the last line: refused on
/// macOS and Linux, and on Windows a line is never empty or split by a NUL,
/// never comes with arguments that would say something else, and is never
/// given to a program whose name Windows changes or to a batch file; a
/// folder for the front of Path is never empty and holds no `;`, `"` or NUL.
pub(crate) fn check_windows_fields(opts: &SpawnOptions) -> io::Result<()> {
    let invalid = |what: &str| Err(io::Error::new(io::ErrorKind::InvalidInput, what.to_string()));
    if cfg!(not(windows)) && (opts.line.is_some() || opts.conpty != Conpty::System) {
        return invalid("an exact command line and the bundled ConPTY are for Windows only");
    }
    if cfg!(not(windows)) && opts.own_env.is_some() {
        return invalid("the holder's own environment as a launch's base is for Windows only");
    }
    if opts.own_env.is_some_and(|folders| folders.iter().any(|f| f.is_empty() || f.contains(['\0', ';', '"']))) {
        return invalid("a folder for the front of Path is empty or holds a ; \" or NUL character");
    }
    if let Some(line) = opts.line {
        if line.is_empty() || line.contains('\0') {
            return invalid("the command line is empty or holds a NUL character");
        }
        if opts.argv.len() != 1 {
            return invalid("with a command line, argv holds the program alone");
        }
        if is_renamed_by_windows(&opts.argv[0]) {
            return invalid("a command line is never given to a program named with a part of dots alone or a trailing separator, which Windows opens by another name");
        }
        if is_batch_file(&opts.argv[0]) {
            return invalid("a command line is never given to a batch file, which Windows runs through cmd.exe");
        }
    }
    Ok(())
}

/// The launch frame is checked before it gets here (`request.rs`); this is the
/// last line, so a bad name can never split or end an environment block.
pub(crate) fn check_env(env: &[(String, String)]) -> io::Result<()> {
    for (name, value) in env {
        if name.is_empty() || name.contains('=') || name.contains('\0') || value.contains('\0') {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "an environment name is empty or holds = or NUL, or a value holds NUL"));
        }
    }
    Ok(())
}

pub(crate) fn check_cwd(cwd: &str) -> io::Result<()> {
    if cwd.is_empty() || cwd.contains('\0') {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "the folder is empty or holds a NUL character"));
    }
    Ok(())
}

/// The fixed words put in front of the system's own where a start failed and
/// the reason can be told (`start_failure`). The app reads them
/// (src/main/remote-helper/session.ts), so a change here is a change there.
const FOLDER_MISSING: &str = "the folder is not there";
const FOLDER_IS_FILE: &str = "the folder is a file";
const FOLDER_CLOSED: &str = "the folder cannot be opened";
const PROGRAM_MISSING: &str = "the program is not there";

/// `e`, the system's error of a start that failed, with what the folder says
/// in front of it. The folder is entered as part of the start, so the system
/// gives the same words for a missing folder and a missing program: the folder
/// is looked at after the failure. `e` itself where nothing can be told: no
/// folder was given, the folder is fine and the error names no missing file,
/// or the folder could not be read for another reason. The words never hold
/// the folder's path (the app logs them), and `e`'s kind is kept.
pub(crate) fn start_failure(cwd: Option<&str>, e: io::Error) -> io::Error {
    let Some(cwd) = cwd else { return e };
    let words = match std::fs::metadata(cwd) {
        Err(m) if says_not_there(&m) => FOLDER_MISSING,
        // Windows lets a program start in a folder its user may not read, so
        // there only the system's own word for the folder says it is closed.
        Err(m) if m.kind() == io::ErrorKind::PermissionDenied && (cfg!(unix) || e.kind() == io::ErrorKind::NotADirectory) => FOLDER_CLOSED,
        Err(_) => return e,
        Ok(m) if !m.is_dir() => FOLDER_IS_FILE,
        Ok(_) if refuses_entry(cwd) => FOLDER_CLOSED,
        Ok(_) if e.kind() == io::ErrorKind::NotFound => PROGRAM_MISSING,
        Ok(_) => return e,
    };
    io::Error::new(e.kind(), format!("{words}: {e}"))
}

/// Whether the failed look at a folder says it is not there. Windows also calls
/// a server or a share that cannot be reached "not found" (errors 53 and 67),
/// so there only errors 2 (no such file) and 3 (no such path) say it.
fn says_not_there(m: &io::Error) -> bool {
    if cfg!(windows) {
        matches!(m.raw_os_error(), Some(2 | 3))
    } else {
        matches!(m.kind(), io::ErrorKind::NotFound | io::ErrorKind::NotADirectory)
    }
}

/// Whether the folder, which is there, cannot be entered. On macOS and Linux
/// `<folder>/.` asks for the right to search it, as the start's change into it
/// does. Never said on Windows: a folder its user may not read takes a start
/// all the same, and error 267 of a folder that is there is also what a path too
/// long for a start gives, so no cause can be told.
fn refuses_entry(cwd: &str) -> bool {
    cfg!(unix) && matches!(std::fs::metadata(format!("{cwd}/.")), Err(m) if m.kind() == io::ErrorKind::PermissionDenied)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_environment_that_could_break_a_block_is_refused() {
        let ok = vec![("A".to_string(), "x=y".to_string())];
        assert!(check_env(&ok).is_ok(), "an = in a value is fine");
        for bad in [("", "x"), ("A=B", "x"), ("A\0", "x"), ("A", "x\0y")] {
            assert!(check_env(&[(bad.0.to_string(), bad.1.to_string())]).is_err(), "{bad:?}");
        }
        assert!(check_argv(&["/bin/sh".to_string(), "a\0b".to_string()]).is_err());
        assert!(check_cwd("").is_err() && check_cwd("/a\0").is_err() && check_cwd("/tmp").is_ok());
    }

    /// A folder of a test's own, empty, under the temp folder.
    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("aicc-start-failure-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("a folder");
        dir
    }

    /// What `start_failure` says of a start in `cwd` that failed with `kind`.
    fn said(cwd: Option<&std::path::Path>, kind: io::ErrorKind) -> String {
        let cwd = cwd.map(|p| p.to_str().expect("a Unicode path"));
        let e = start_failure(cwd, io::Error::new(kind, "the system's words"));
        assert_eq!(e.kind(), kind, "the kind is kept");
        e.to_string()
    }

    #[test]
    fn a_failed_start_says_what_can_be_told_of_its_folder() {
        use std::io::ErrorKind::{InvalidInput, NotADirectory, NotFound, PermissionDenied};
        let dir = scratch("folder");
        let file = dir.join("a-file");
        std::fs::write(&file, b"x").expect("a file");
        let missing = "the folder is not there: the system's words";
        assert_eq!(said(Some(&dir.join("gone")), NotFound), missing);
        assert_eq!(said(Some(&file.join("below")), NotADirectory), missing, "a path below a file");
        assert_eq!(said(Some(&file), NotADirectory), "the folder is a file: the system's words");
        assert_eq!(said(Some(&dir), NotFound), "the program is not there: the system's words");
        // A good folder and another error, and no folder at all: the system's words
        // alone. On Windows a folder that is there with error 267 (NotADirectory)
        // is one of them: a path too long for a start gives that too, so no cause
        // can be told.
        for kind in [InvalidInput, PermissionDenied, NotADirectory] {
            assert_eq!(said(Some(&dir), kind), "the system's words", "{kind:?}");
        }
        assert_eq!(said(None, NotFound), "the system's words");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A server or a share that cannot be reached is "not found" to Windows too
    /// (errors 53 and 67): nothing says the folder is missing.
    #[cfg(windows)]
    #[test]
    fn a_share_that_cannot_be_reached_is_not_said_to_be_missing() {
        let share = std::path::Path::new(r"\\localhost\aicc-no-such-share\work");
        assert_eq!(std::fs::metadata(share).expect_err("no share").kind(), io::ErrorKind::NotFound);
        assert_eq!(said(Some(share), io::ErrorKind::NotFound), "the system's words");
    }

    /// What `start_failure` reads on Windows where the look at the folder is
    /// denied: the standard library's kind for error 267, which is all `os_error` keeps of it.
    #[cfg(windows)]
    #[test]
    fn error_267_is_read_as_not_a_folder() {
        assert_eq!(io::Error::from_raw_os_error(267).kind(), io::ErrorKind::NotADirectory);
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_that_may_not_be_entered_is_said_to_be_closed() {
        use std::os::unix::fs::PermissionsExt;
        let set = |p: &std::path::Path, mode: u32| std::fs::set_permissions(p, std::fs::Permissions::from_mode(mode)).expect("the folder's mode");
        let dir = scratch("closed");
        let closed = dir.join("closed");
        std::fs::create_dir_all(closed.join("inside")).expect("folders");
        set(&closed, 0);
        // Root enters any folder: nothing to see then.
        if std::fs::read_dir(&closed).is_err() {
            let want = "the folder cannot be opened: the system's words";
            let itself = said(Some(&closed), io::ErrorKind::PermissionDenied);
            let below = said(Some(&closed.join("inside")), io::ErrorKind::PermissionDenied);
            set(&closed, 0o700);
            assert_eq!(itself, want, "the folder itself");
            assert_eq!(below, want, "a folder below a closed one");
        } else {
            set(&closed, 0o700);
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_windows_fields_are_checked_again_before_a_start() {
        fn passes(argv: &[String], line: Option<&str>, conpty: Conpty) -> bool {
            check_windows_fields(&SpawnOptions { argv, cwd: None, env: None, size: PtySize::default(), line, conpty, own_env: None, usual_end: false }).is_ok()
        }
        let one = vec!["C:\\Windows\\System32\\cmd.exe".to_string()];
        let two = vec![one[0].clone(), "/c".to_string()];
        assert!(passes(&two, None, Conpty::System), "an argument list as before");
        // The holder's own environment as the base (step L4.7), with these
        // folders in front of Path.
        let on_own = |folders: &[&str]| {
            let folders: Vec<String> = folders.iter().map(|f| f.to_string()).collect();
            check_windows_fields(&SpawnOptions { argv: &two, cwd: None, env: None, size: PtySize::default(), line: None, conpty: Conpty::System, own_env: Some(folders.as_slice()), usual_end: false }).is_ok()
        };
        if cfg!(windows) {
            assert!(passes(&one, Some("cmd /c ver"), Conpty::Bundled));
            assert!(!passes(&two, Some("cmd /c ver"), Conpty::System), "a line with arguments");
            assert!(!passes(&one, Some(""), Conpty::System), "an empty line");
            assert!(!passes(&one, Some("a\0b"), Conpty::System), "a NUL in the line");
            // Windows starts a batch file through cmd.exe, which would read
            // the line as commands: a line is never given to one.
            let batch = vec!["C:\\Users\\u\\AppData\\Roaming\\npm\\tool.cmd".to_string()];
            assert!(!passes(&batch, Some("tool.cmd resume"), Conpty::System), "a line for a batch file");
            assert!(passes(&batch, None, Conpty::System), "a batch file with an argument list, as before");
            assert!(on_own(&[]) && on_own(&["C:\\a", "C:\\b c"]));
            for bad in ["", "C:\\a;C:\\b", "C:\\a\"", "C:\\a\0"] {
                assert!(!on_own(&["C:\\x", bad]), "{bad:?} in front of Path");
            }
        } else {
            assert!(!passes(&one, Some("/bin/sh -c true"), Conpty::System));
            assert!(!passes(&one, None, Conpty::Bundled));
            assert!(!on_own(&[]), "the holder's own environment as a base off Windows");
        }
    }

    fn vars(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs.iter().map(|(n, v)| (n.to_string(), v.to_string())).collect()
    }

    /// The merge of step L4.7 (`merge_env`), on every system: the base, the
    /// launch's variables over it by name without case, then the folders in
    /// front of Path.
    #[test]
    fn a_launch_on_the_holders_own_environment_lays_its_variables_over_it_and_its_folders_before_path() {
        let base = vars(&[("Path", "C:\\Windows;C:\\tools"), ("SystemRoot", "C:\\Windows"), ("ComSpec", "C:\\Windows\\system32\\cmd.exe"), ("HOLDER", "kept")]);
        let launch = vars(&[("comspec", "C:\\other\\cmd.exe"), ("AICC_X", "1")]);
        let folders = vec!["C:\\first".to_string(), "C:\\second".to_string()];
        let mut got = merge_env(&base, &launch, &folders);
        got.sort();
        let mut want = vars(&[("Path", "C:\\first;C:\\second;C:\\Windows;C:\\tools"), ("SystemRoot", "C:\\Windows"), ("comspec", "C:\\other\\cmd.exe"), ("HOLDER", "kept"), ("AICC_X", "1")]);
        want.sort();
        assert_eq!(got, want);
        // No folders: the base with the launch over it, Path as it was.
        let mut got = merge_env(&base, &launch, &[]);
        got.sort();
        let mut want = vars(&[("Path", "C:\\Windows;C:\\tools"), ("SystemRoot", "C:\\Windows"), ("comspec", "C:\\other\\cmd.exe"), ("HOLDER", "kept"), ("AICC_X", "1")]);
        want.sort();
        assert_eq!(got, want);
        // The launch's own Path takes the base's place, and the folders go in
        // front of it; its spelling stays.
        let got = merge_env(&base, &vars(&[("PATH", "C:\\mine")]), &folders);
        assert!(got.contains(&("PATH".to_string(), "C:\\first;C:\\second;C:\\mine".to_string())), "{got:?}");
        assert_eq!(got.iter().filter(|(n, _)| n.eq_ignore_ascii_case("path")).count(), 1, "{got:?}");
        // No Path at all, or an empty one: the folders alone, as Path.
        assert_eq!(merge_env(&[], &[], &folders), vars(&[("Path", "C:\\first;C:\\second")]));
        assert_eq!(merge_env(&vars(&[("path", "")]), &[], &folders), vars(&[("path", "C:\\first;C:\\second")]));
        // Nothing at all.
        assert!(merge_env(&[], &[], &[]).is_empty());
    }

    /// A base variable that cannot be in a block is left out, so the merged
    /// environment always passes `check_env`: Windows keeps each drive's
    /// folder for cmd.exe in names such as `=C:`, which `std::env::vars_os`
    /// gives. Of two base names that differ only in case, the first is kept.
    #[test]
    fn a_base_variable_no_block_can_hold_is_left_out_and_a_repeated_name_kept_once() {
        let base = vars(&[("=C:", "C:\\work"), ("", "x"), ("A=B", "x"), ("N\0", "x"), ("V", "a\0b"), ("Kept", "first"), ("KEPT", "second")]);
        let got = merge_env(&base, &vars(&[("L", "1")]), &[]);
        assert_eq!(got, vars(&[("Kept", "first"), ("L", "1")]));
        assert!(check_env(&got).is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn a_batch_file_is_known_by_its_name_as_windows_reads_it() {
        let with_line = |program: &str| {
            let argv = vec![program.to_string()];
            check_windows_fields(&SpawnOptions { argv: &argv, cwd: None, env: None, size: PtySize::default(), line: Some("x"), conpty: Conpty::System, own_env: None, usual_end: false }).is_ok()
        };
        // Any case, and the trailing dots and spaces Windows drops from a name.
        for name in ["C:\\x\\a.bat", "C:\\x\\a.CMD", "C:\\x\\a.Bat", "C:\\x\\a.cmd.", "C:\\x\\a.bat . .", "\\\\?\\C:\\x\\a.cmd"] {
            assert!(!with_line(name), "{name} was not taken for a batch file");
        }
        for name in ["C:\\Windows\\System32\\cmd.exe", "C:\\x\\a.bat.exe", "C:\\x\\bat", "C:\\x\\a.cmdx", "C:\\x.bat\\a.exe"] {
            assert!(with_line(name), "{name} was taken for a batch file");
        }
        // The name checked is the one Windows opens: it resolves a part of
        // dots alone (with any trailing spaces) and reads `/` as `\` first,
        // so a.cmd\. and a.cmd\sub\.. are a.cmd. With a line, such a name is
        // refused, as is one ending in a separator, and a `\\.\` device path.
        for name in [
            "C:\\x\\a.cmd\\.",
            "C:\\x\\a.cmd\\sub\\..",
            "C:/x/a.cmd/sub/..",
            "C:\\x\\a.cmd\\. ",
            "C:\\x\\a.cmd\\.. \\.",
            "C:\\x\\a.cmd\\",
            "C:\\x\\a.cmd/",
            "C:\\x\\sub\\..\\a.exe",
            "\\\\.\\C:\\x\\a.exe",
        ] {
            assert!(!with_line(name), "{name} was not refused");
        }
        for name in ["C:\\x\\.tools\\a.exe", "C:\\x\\...a.exe", "\\\\?\\C:\\x\\a.exe", "\\\\server\\share\\a.exe"] {
            assert!(with_line(name), "{name} was refused");
        }
    }
}
