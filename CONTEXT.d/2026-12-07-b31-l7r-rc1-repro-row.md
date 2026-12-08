## 2026-12-07 -- beta.31 lane L7r: the RC1 reproduction row, and the fake CLI's Claude Code mode

Premise: plan v4, planning #536. Lane L7 could not build the plan's RC1 reproduction row: the
fake CLI drew no Claude Code prompt box and ran no Stop hook, so nothing on it could take a
canvas decision (the E15 entry in `tests/e2e/remote-app-machine.spec.ts` says so). The
orchestrator gave this lane the fake CLI's mode and the row. The owner approved the beta.31
scope on 2026-12-07 ("Yes") and plan v4 on the Agent Canvas the same day ("Approved").

### The fake CLI's Claude Code mode (`helper/src/bin/aicc-fake-cli.rs`, `mod claude`)

- Turned on by `AICC_FAKE_CLI_AS=claude` only. Without it (or with another value) the program is
  the line program it was, byte for byte: every existing row that puts it on a PATH as `claude`
  keeps what it reads. A variable, not the program's name or an argument, because those rows
  already run it as `claude`.
- Its screen: a first row naming the stand-in, the conversation, a busy row while a turn runs
  ("esc to interrupt", which the app reads as busy), the prompt box (a rule, the pointer and a
  no-break space, a rule) and the footer two columns in, as `src/shared/claude-screen.ts` reads
  Claude Code's.
- Its keys, in raw mode (Unix: `stty raw -echo -iexten`, so a BSD or macOS driver does not take
  Ctrl+V as its literal-next key; Windows: the console's VT input): typing, Enter, Backspace,
  Ctrl+U, Ctrl+C, Ctrl+D, Esc, bracketed paste, and Ctrl+V and Alt+V (`ESC v`), which put the
  next `[Image #N]` at the prompt. It reads no clipboard: a placeholder says the key arrived.
- Its hooks: SessionStart, UserPromptSubmit and Stop, from each `--settings` file or JSON (read
  once at its start, as Claude Code snapshots its hooks), run as Claude Code runs a command hook
  (`/bin/sh -c`; on Windows Git for Windows' bash, else PowerShell), the event's JSON on standard
  input. A Stop hook's `{"decision":"block","reason":...}` starts another turn with
  `stop_hook_active` true; a hook's added context goes into the conversation. An `http` hook is
  not run (it would be a network call); its record says so.
- `AICC_FAKE_CLI_LOG`: a record a line of what it was given (start with its command-hook counts,
  prompt, hook, context, stop-block, turn-end, paste-key, exit), which the row reads to say
  whether a decision reached it and how.
- Tests: `helper/tests/fake_cli_claude.rs` (fifteen after the second fix round, on pipes, every Helper
  job's OS); the existing fake CLI tests are unchanged.

### The row (`tests/e2e/remote-app-machine.spec.ts`, a describe of its own, last)

A LOCAL Claude Code tab on the runner, held by the session helper on the same machine
(`agentSessionsThroughHelper`; no SSH), the fake CLI first on the app's PATH as `claude`:
launched, restarted eight times inside two minutes with the status strip's Restart, then a
canvas decision at its idle prompt, a second while a turn runs (`busy 15` after the fix round,
`busy 8` before it), and a picture pasted with the image paste key (focused). It runs in the existing app machine check step of the
linux-x64, macos-arm64 and windows-x64 entries; no ci.yml change. Its readings
(`app-machine-rc1-readings.json` in the job's artifact, and one `RC1-ROW {...}` line in the
step's log): the route main logged, each restart's time, every why-not-ready word main logged for
the tab (a word and row counts, never a row's text), whether each decision reached the fake CLI
within its wait and by the row's end and by which way (typed at its prompt, a Stop hook's block,
a hook's added context), and whether the app saw the picture's placeholder. It records and does
not judge: a decision that never arrived is a reading, not a failure. On Linux the app sends the
paste key only with an xclip or wl-paste on its PATH, so the row puts stand-ins there that are
never asked for a picture.

### What a reading means, and what the row does not exercise

Planning #536 names RC1's trigger as unknown. The row records what happened; it does not name a
trigger unless a reading shows one, and then only for the fake CLI. It does NOT exercise:

- an account rotation (the eight restarts of 6 Dec 2026 came during one);
- a Restart pressed while a run is still starting (each press here waits for the last run's ready
  prompt, which shows its own run id on its first row);
- the tab hidden behind the canvas pane when a decision is filed (the terminal is in front);
- the real Claude Code (the fake CLI draws only what `src/shared/claude-screen.ts` reads).

A row that finds nothing therefore does not clear RC1.

**Result of the first build** (run 47887706146 on a55d0cd7c, attempt 1; linux-x64, macos-arm64 and
windows-x64): RC1 was not reproduced. After eight restarts (4.4 s, 6.9 s and 7.2 s in all) both
decisions reached the fake CLI (the idle one typed at its prompt, the one filed during the turn
through a Stop hook's block) and the picture's placeholder was seen; the only why-not-ready word
logged was `busy`, once, for the decision filed during the turn. RC1's trigger is still unnamed.

**Result after the fix round** (run 47907958036 on 908d7b1e1, attempt 1, dispatched with `helper`
and `remote_helper_e2e`; the row on linux-x64, macos-arm64 and windows-x64, every job the run
started green): RC1 was not reproduced. Each restart's own run's prompt showed again, the restarts
took 10.1 s, 14.4 s and 11.4 s in all, and the holder's size and the tab's were equal after all
eight restarts on every leg (`sizeMismatches` 0; at the end 207x42 on linux-x64, 125x24 on
macos-arm64 and windows-x64). The decision during the turn was filed 259 ms (linux-x64), 314 ms
(macos-arm64) and 270 ms (windows-x64) into the 15 s turn (`filedInTurn` true: it was a decision
during a turn). Both decisions reached the fake CLI on every leg (the idle one typed at its prompt,
the one filed during the turn through a Stop hook's block), and the picture's placeholder was
seen. The only why-not-ready word logged was `busy`, once, for the decision filed during the turn;
no marker was still held. The list above of what the row does not exercise stands: a row that finds
nothing does not clear RC1, and RC1's trigger is still unnamed.

### Fix round (review of lane L7r)

Every finding of the independent review, fixed in new commits:

- The fake CLI reads an escape sequence a read ends inside whole: `ESC` then `v` (the image
  paste key the app sends on Windows), a control sequence, a paste's markers. Before, a split
  Alt+V read as an Esc and a typed `v`, which the row would have recorded as a missing picture,
  an artefact of the stand-in that could pass for RC1. An `ESC` nothing follows for 300 ms is an
  Esc; a closed input settles it at once.
- A queued prompt a UserPromptSubmit hook blocks no longer strands the prompts after it (the
  program, its input ended, waited on them for ever).
- A hook that times out is ended with what it started (its process group on Unix, a job object on
  Windows), and its output is read for no longer than 2 s past its time; the hook's record says
  whether both pipes were read to their end (`pipesClosed`). The first attempt on Windows,
  `taskkill /T`, left the hook's background program running (run 47897102957 on 9022ff44c: the
  stand-in moved on, but the test run took 21.6 s, held by that program), so Windows now uses the
  job object, with `taskkill /T` only when the job cannot be made.
- The fake CLI's first row names its run (eight characters of its session id), so the row's
  ready check after each restart reads that run's screen and not the replaced run's; it records
  a `resize` when its terminal's size changes.
- The row records, after each restart and once at its end, the tab's size (rows its view shows,
  columns it last reported to main) beside the holder's (the fake CLI's own latest record) and
  the columns main applied (main keeps none for a held tab): RC1's candidate (b), numbers only.
  The tab's columns are the view's last report to main, which comes about a second after a new
  mount and which main does not keep before it: the first fix-round run read them as `?` right
  after every restart (rows and the holder's size were there; at the end they were equal on both
  legs read). So the reading after each restart waits up to 3 s for them, which spaces the
  restarts by that much (a person restarting eight times in two minutes is slower still), and the
  reading at the end is the settled one.
- The decision during a turn records when it was filed and whether the turn was still running
  then (`filedMs`, `filedInTurn`); the turn is 15 s; the row is not green if the turn had ended
  first. "Typed at its prompt" now counts a line typed with other text beside it (told apart in
  the reading). The paste's other not-seen line (the prompt read ready, no new picture) is read
  as `no-new-picture`.
- Wording: the row restarts eight times inside two minutes, "the count and the window of 6 Dec";
  it no longer calls itself the sequence of that day.
- The doc of the Stop-block cap says what the code does: three more turns, the fourth block ends
  the turn (a test pins it).

### Second fix round (independent recheck of lane L7r, tip 908d7b1e1)

- An Esc is joined only with a follower that makes a sequence: `v`, `[`, `O`, or a printable
  character (Alt and that key). A control character (below 0x20, so ESC, CR, Ctrl+C) or DEL after
  it settles the held Esc as an Esc first and is read as its own key. Before, the fix round's
  join swallowed the next character, control keys included: the app's quit keys for Claude Code
  (Esc at 0 ms, Ctrl+C at 100 ms, `/exit` at 300 ms; `CLAUDE_EXIT_KEYS`) read as one Alt+Ctrl+C,
  so the Esc did not interrupt a running turn and the Ctrl+C was lost. The row does not send those
  keys today (a held tab is closed through the helper); the stand-in must not add an artefact on a
  key sequence the app documents. A test pins it (`busy 30`, an Esc, a Ctrl+C 100 ms later: one
  `interrupted`, no `turn-end`, exit 0 well before the turn's 30 s).
- A second test holds the Esc while the input stays open past its wait (`busy 30`, an Esc, then
  `after` a second later): the wait's timer, not a closed input, settles the Esc, and `after` is a
  prompt of its own, not Alt+a and `fter`. A timer that never fired would have passed the old
  lone-Esc test, whose input closed at once.
- The row names the newest run: the ready wait after a restart resolves the newest `start`
  record's session on each poll (it took the first start record after the press), and the readings
  hold `runsStarted` for each restart (the runs the press started, counted once the sizes are
  read); the RC1-ROW line names a restart that started more than one (`restartsStartingManyRuns`,
  absent otherwise). A double start is a reading that RC1 may need, and it would not be blamed on
  the prompt.
- The comment on the Windows job object no longer claims a guarantee: the job is made right after
  the spawn, and a program the hook starts in the first instant would be outside it
  (`std::process` cannot spawn suspended); the shell's own start-up makes that practically
  impossible. The Unix group is made as the hook starts, so it has no such window.
- Not run on this PC (no Rust toolchain; the app is never launched here): the Rust tests and the
  row are checked in CI only. A Node model of the key reading (the Esc arm, the held-Esc timer,
  Ctrl+C, Enter, a busy turn) gave the red and the green of the two new tests before the build.

**Result after the second fix round** (run 47916351139 on 957c91e61, attempt 1, dispatched with
`helper` and `remote_helper_e2e` as run 47907958036 was; every job it started green): the fifteen
tests of `fake_cli_claude.rs` passed on the five Helper legs (windows-2025, windows-11-arm,
macos-latest, ubuntu-latest, ubuntu-24.04-arm), the two new ones among them. RC1 was not
reproduced on linux-x64, macos-arm64 or windows-x64: the eight restarts took 10.2 s, 13.3 s and
11.6 s in all, no restart started more than one run of the fake CLI (`restartsStartingManyRuns`
absent), the holder's size and the tab's were equal after every restart (`sizeMismatches` 0; 207x42
on linux-x64, 125x24 on the other two), the decision during the turn was filed 262, 269 and 264 ms
into the 15 s turn (`filedInTurn` true), both decisions reached the fake CLI (the idle one typed at
its prompt, the one in the turn through a Stop hook's block) and the picture's placeholder was
seen. The only why-not-ready word logged was `busy`, once on linux-x64 and on windows-x64 (the
decision filed during the turn), none on macos-arm64; no marker was still held. The list of what
the row does not exercise stands, and RC1's trigger is still unnamed.

### ADR-009 note for #320

Not security-sensitive: no IPC, preload, MCP, PTY argv, credential or updater code is touched,
and no `src/` file changes. The fake CLI is a test binary (built by the Helper and e2e jobs,
never in the app's package or the helper manifest); its mode runs only the hooks a settings file
it is given names, as the real CLI does, and makes no network call. The fix round adds, to that
binary alone, a process-group `kill` (Unix; one `unsafe` call with its SAFETY comment, on a group
the binary itself made) and a job object (Windows; the same crate's `windows-sys` calls the helper
already makes, each with its SAFETY comment, over a job holding only the hook it started) for a
hook that timed out. The second fix round adds no `unsafe`, no dependency and no file outside the
lane's four: it changes how a key is read, a comment and the row's readings. The row's readings hold why
words, counts, the fake CLI's own records of test data, and the main process's session helper, canvas, marker, decision record and paste lines (which
carry no screen row, A15). Only when a wait for the fake CLI's ready prompt fails do the readings
keep its last rows, as the file's other waits do: the stand-in's own test screen.
