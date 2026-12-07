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
- Tests: `helper/tests/fake_cli_claude.rs` (seven, on pipes, every Helper job's OS); the
  existing fake CLI tests are unchanged.

### The row (`tests/e2e/remote-app-machine.spec.ts`, a describe of its own, last)

A LOCAL Claude Code tab on the runner, held by the session helper on the same machine
(`agentSessionsThroughHelper`; no SSH), the fake CLI first on the app's PATH as `claude`:
launched, restarted eight times inside two minutes with the status strip's Restart, then a
canvas decision at its idle prompt, a second while a turn runs (`busy 8`), and a picture pasted
with the image paste key (focused). It runs in the existing app machine check step of the
linux-x64, macos-arm64 and windows-x64 entries; no ci.yml change. Its readings
(`app-machine-rc1-readings.json` in the job's artifact, and one `RC1-ROW {...}` line in the
step's log): the route main logged, each restart's time, every why-not-ready word main logged for
the tab (a word and row counts, never a row's text), whether each decision reached the fake CLI
within its wait and by the row's end and by which way (typed at its prompt, a Stop hook's block,
a hook's added context), and whether the app saw the picture's placeholder. It records and does
not judge: a decision that never arrived is a reading, not a failure. On Linux the app sends the
paste key only with an xclip or wl-paste on its PATH, so the row puts stand-ins there that are
never asked for a picture.

### ADR-009 note for #320

Not security-sensitive: no IPC, preload, MCP, PTY argv, credential or updater code is touched,
and no `src/` file changes. The fake CLI is a test binary (built by the Helper and e2e jobs,
never in the app's package or the helper manifest); its mode runs only the hooks a settings file
it is given names, as the real CLI does, and makes no network call. The row's readings hold why
words, counts, the fake CLI's own records of test data, and the main process's session helper, canvas, marker, decision record and paste lines (which
carry no screen row, A15). Only when a wait for the fake CLI's ready prompt fails do the readings
keep its last rows, as the file's other waits do: the stand-in's own test screen.
