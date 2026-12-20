## 2026-12-20 -- git is started on the file thread, never on the main thread (GITS42 pull request 1, 2.1.3-beta.42, #826)

**What was wrong.** A process is made on the thread that calls spawn, so even an asynchronous spawn holds the main
thread for as long as the system takes to start the program. The records of beta.41 hold two such starts of git.exe:
14.1 s and 22.5 s, on a PC 80 to 97 % busy, with the app's own processor time 141 and 31 ms. The window did not
move for that long. ADR-058 had said a timer never waits for a drive or for a program it starts and waits for; it
had left out a start nobody waits for, which holds the thread just the same, and a press.

**What changed.**
- The file thread (`src/main/file-thread.ts`, `file-thread-worker.cjs`) has a new job `git`, on a lane of its own
  per drive of the working folder (`git:<drive>`), so a held git never holds an access-list run or a file read of
  that drive, and they never hold it. The worker takes git by an absolute path only, named git (git.exe on Windows),
  with a list of arguments, no shell, no window, no input, a time limit of 1 to 120 s, output bounded to 16 MiB,
  and on Windows `NoDefaultCurrentDirectoryInExePath=1`. It answers with git's exit code, the output as bytes,
  the error text, and the error's own name (ENOENT told apart).
- `src/main/git-on-file-thread.ts` is the main side (`runGitOnFileThread`): it never rejects and never starts git.
  A thread that refuses (64 waiting, the quit, cannot start), fails or does not answer in time is an answer the
  caller reads as "git said nothing". The same question (program, folder, arguments, limits, environment) asked while
  it is out joins it. The Local Git section's look of five runs is joined whole, one look per working folder
  (`src/main/github/session/local-git-look.ts`, used by the handler): a poll that comes while the look's status is
  out sends no git, where the join of single runs alone let its first run queue behind that status.
- `defaultGitRun` (the GitHub address, the Local Git state, a session's branch) and the resume picker's worktree
  list (`pickerCandidateDirs`) use it. `defaultGitRun` now has a limit of 30 s from the start (it had none); the
  picker keeps its 5 s, now for the whole wait, queue included. Every platform takes the same path.
- When git said nothing: no address, the branch the session had, no picker candidates, and the Local Git section
  keeps the state it had (the handler answers `{ ok: false }`, which the section reads as no news).
- `tests/unit/architecture/git-off-main-thread.test.ts` fails when a file under `src/main` starts git; its one
  named exception is `review-diff.ts`. ADR-058 has an amendment.

**Left for later.** (1) A review's diff still starts git on the main thread: it is cancellable, and a thread blocked
in one synchronous start cannot be told to end it; it needs an asynchronous start in the worker and a message that
ends it. (2) Every other program the main thread still starts is as it was (an asynchronous start is made on the calling
thread too). Among them: the access-list program and `whoami` outside the off-thread proofs, `taskkill`, `reg.exe`,
Windows PowerShell, `ssh`, `ping`, `gh`, `npm`, the session helper, the Claude and Codex CLIs' version, sign-in and
headless runs, the browsers the app opens for sign-in and for Vision, the updater's installer, the login shells on
macOS and Linux, the Linux clipboard tools and the terminal starts of the setup. The list that counts is the
`src/main` entries of `tests/unit/main/spawn-site-inventory.json`, one per start. (3) The Git panel's own
redesign (beta.43), the number of polls (the Local Git section still asks five runs every 15 s) and anything shown
are not changed here.

**The quit.** A git, or an access-list run, that has been out for a quarter second or more at the quit counts as a held
file thread, as any lane does (`heldAtQuit`): the app then ends its own process after the line `[freeze] a drive is slow
to answer at the quit`. With the Local Git section open on a repository whose status takes seconds, that can happen on an
ordinary quit, and the line then blames a drive that is fine; it means a git that is running. The end is safe, because it
comes after the teardown. The line is not reworded here: the e2e hang record and its unit checks find it by its words.

**What a stalled git looks like now.** The window keeps answering. The Local Git section keeps its last state for as
long as git does not answer, and asks again at its next poll; a look still out is joined by the next poll. An address or a
branch asked for while git does not answer is none or the old one, as for a git that says no.
