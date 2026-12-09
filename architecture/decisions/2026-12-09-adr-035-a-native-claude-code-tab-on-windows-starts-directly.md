# ADR-035: A native Claude Code tab on Windows starts directly, with the profile's environment

- Status: Accepted (owner approval of the 2.1.3-beta.32 scope and of the
  build, "Dont worry just get on with it i trust your judgement", both
  2026-12-08; planning #556, plan v3.3 decisions D23 to D30). Built by lanes
  L3 (the start) and L3b (a restored tab waits for the first reading);
  recorded by lane L10.
- Date: 2026-12-09
- Related: ADR-009 (adversarial review; the pass for this change is tabled to
  the round before stable, #320), ADR-030 (one session helper on every
  machine: a held tab's launch frame carries the same command line)

## Context

Up to 2.1.3-beta.31 every local Claude Code tab on Windows started inside
Windows PowerShell: the app started `powershell.exe`, waited for its prompt
and typed the launch line into it. Each start paid for PowerShell loading and
running the user's profile before Claude Code itself began, and the launch
hold stayed on until the typed line had been taken. Users rely on what their
profile puts in the environment (PATH entries, a proxy, a version manager's
variables), so starting Claude Code with none of it would break their tabs.

## Decision

1. **Claude Code only, Windows only** (D23, D29). The other assistant, plain
   terminals and every start on macOS and Linux are unchanged.
2. **A native install starts itself** (D24). When Claude Code is the native
   `claude.exe`, named by its full path, the tab starts it directly through
   node-pty (or the resume list's `node.exe`), in the session folder, with
   nothing typed; the launch hold is released at once. One builder makes the
   command line for node-pty and for the session helper's launch frame
   (`src/main/claude-direct-launch.ts`). An npm install (`claude.cmd`) keeps
   the PowerShell start and its line byte for byte.
3. **The profile's environment, read once** (D26, D27). At app start, in the
   background, the app runs Windows PowerShell by its system path once to
   learn what the user's profile changes in the environment, and keeps that
   difference in memory (`src/main/login-env.ts`). No profile file means
   nothing runs. It is read again when a profile file's date or size changes,
   or in the background once the reading is older than ten minutes. A reading
   that does not answer in 10 seconds is stopped, and starts go through
   PowerShell until a reading is in hand. The log says how many variables
   changed, never a name or a value.
4. **The app's own names win** (taken in lane L3). On a direct start the profile's
   difference is applied first and the app's names over it: its `CCC_`
   names, `CLAUDE_CONFIG_DIR` (an account's start removes it, and a profile
   cannot add it back), `NoDefaultCurrentDirectoryInExePath`, and any name
   the launch set or removed. A name the app left as it found it is the
   user's, and the profile's value applies, as it did through PowerShell.
   PATH keeps the profile's folders around the start's own; `PSModulePath`
   and the processor architecture PowerShell is given are PowerShell's and
   are never carried.
5. **Start in PowerShell** (D28). Settings, General, Terminal, *Start in
   PowerShell*, off by default and shown on Windows only, brings back the
   PowerShell start for everything else a profile sets up (functions,
   aliases, modules).
6. **A tab restored at start waits for the first reading** (L3b). The first
   start of a tab the app restored, asked while the first reading runs, is
   held until it ends (at most 12 seconds) when that start would go direct,
   so it does not keep PowerShell for its whole life. A new tab, a Restart,
   a Terminal only tab, a sign-in tab and a tab taking over a kept session
   are never held.

## Consequences

- A native Claude Code tab opens faster and nothing is typed into it.
- What a profile does beyond the environment does not apply to a direct
  start; the setting is the way back, and the Feature Guide and a tip say so.
- The profile runs once in the background at each app start on Windows
  (and again when it changes), whether or not a Claude Code tab opens.
- Starting Claude Code by its own path changes the PTY argv construction for
  the local Claude Code branch of `src/main/pty-manager.ts`. This is a
  security-sensitive path under ADR-009; in this beta line the passes are
  tabled to the round before stable (#320), which should look at the
  builder's quoting for both Windows splitting rules and at the order in
  which the profile's difference and the app's names are applied.
- Unit tests cover the capture and the difference, the builder on every
  route, the held launch frame and the wiring through `spawnPty`; CI-only
  tests run the real Windows PowerShell 5.1 capture and the real `node.exe`
  and `CommandLineToArgvW` reading the line; the Windows app machine check
  carries the direct-start rows.
