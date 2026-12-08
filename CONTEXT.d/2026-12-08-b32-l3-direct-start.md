## 2026-12-08 -- beta.32 lane L3: a native Claude Code tab starts with no PowerShell under it

Planning #556, plan v3.3 section 3.3 (D23 to D30). Base c13fb10ef. The owner approved the
beta.32 scope on 2026-12-08 and said "Dont worry just get on with it i trust your
judgement" to the build. Claude Code only (D23); macOS and Linux unchanged (D29).

### What changed

- `src/main/login-env.ts` (new): what the user's Windows PowerShell profile changes in the
  environment, read once in the background at start (the one boot line in `src/main/index.ts`)
  and kept in memory. No profile file: nothing runs. Read again when a profile file's date or
  size changes, or in the background when the reading is older than ten minutes (D26). A run
  that does not answer in 10 seconds is stopped, and the starts go through PowerShell with
  the reason in the log only (D27). The log says the count of changed variables, never a
  name or a value.
- `src/main/claude-direct-launch.ts` (new): which way a start goes (`claudeStartWay`), the
  exact command line of a direct start (`buildClaudeDirectLaunch`, one quoting for node-pty and
  for the session helper's frame), the start pty-manager makes (`claudeDirectStart`), and the
  PowerShell line, unchanged (`claudeShellLine` around `buildClaudeLaunchCommand`).
- `src/main/pty-manager.ts`, the local Claude Code branch: a native `claude.exe` named by its
  full path starts itself (or the resume list's `node.exe`), in the session folder, with the
  profile's difference applied and the app's own names winning. Nothing is typed, so the
  launch hold is released at once. An npm install (`claude.cmd`, D24), the switch on, or no
  reading in hand keeps today's PowerShell start and line byte for byte. One log line per
  start says which way, and why. The file is 10 lines shorter than at the base: the launch
  building moved into `claude-direct-launch.ts`. Two import lines sit outside `:6300-6680`.
- Settings > General > Terminal, "Start in PowerShell" (D28): off by default, Windows only,
  `startClaudeInPowerShell` in `settingsStore.ts`, read by main at each start.
- `login-shell.ts` names Windows PowerShell's system path once (`WINDOWS_POWERSHELL`);
  `spawn-claude-command.ts` exports `pickerNodeFor` and `powerShellWords` for the builder
  (shared refusals only, no behaviour change).
- `tests/unit/main/spawn-site-inventory.json` reviews login-env.ts's two process starts
  (PowerShell and taskkill, both by their system paths); the session-helper spawn pin names
  the one Claude Code spawn both ways go through.

### Decisions taken inside the lane

- The app's own names win over the profile's on a direct start: CCC_ names,
  CLAUDE_CONFIG_DIR (an account's start removes it; a profile cannot add it back),
  NoDefaultCurrentDirectoryInExePath, and any name the launch set or removed, an account's
  home and realm names among them. Through PowerShell the profile ran after them and could
  change them. A name the app left as it found it is the user's, and the profile's value
  applies, as through PowerShell. The first CI run's managed-launch guard refused the home
  names spelled out in login-env.ts; they are the app's through the launch setting them, so
  the list no longer names them. PSModulePath and the processor architecture PowerShell is
  given (F8: an Arm runner gives it its own) are PowerShell's, never carried. PATH keeps the profile's folders around the start's own, then
  the fully qualified lookup rule is applied again. Ask Conductor's git rule is applied again
  after the difference.
- A Claude Code path holding `[` or `]` is still refused on the PowerShell route (the
  existing refusal, untouched); a direct start takes it.
- No Documents folder from Electron (it gives none for a folder that is not there; the CI
  app's home has none): the profile is read, since only PowerShell then knows which profile
  it runs. Every state of the reading says one `[login-env]` line.
- In the e2e rows a tab not held gets the hooks gateway's http hooks, which the fake CLI is
  given and does not send; its event reaching the app is checked where the hooks go through
  the session helper's holder.
- A tab restored at the app's start can come before the profile is read: it starts through
  PowerShell and the log says so; its next start is direct.
- The app's screens no longer give agent templates (#443), so the e2e rows cannot. The
  direct route's templates (one `--agents` argument) are proved by the unit tests and by
  the CI-only test with the real readers.
- `PTY_MANAGER_LINE_CAP` is not lowered here: `scripts/ci/pr-numbers.mjs` is not in this
  lane's files.

### Tests

Unit: the profile capture and difference (`login-env.test.ts`), the builder on every route
read back by both Windows splitting rules (`claude-direct-launch.test.ts`), the held path's
launch frame (`claude-direct-launch-held.test.ts`), the wiring through the real spawnPty on
Windows (`pty-claude-direct-start.test.ts`), the switch (`start-in-powershell-setting.test.ts`).
CI only (host quarantine): the real Windows PowerShell 5.1 capture, fact F8
(`login-env-powershell.test.ts`), and the real node.exe and CommandLineToArgvW reading the
line (`claude-direct-launch-windows.test.ts`). The app machine check on windows-x64 gains the
direct start rows, facts F4 to F6 (`tests/e2e/remote-app-machine.spec.ts`, DIRECT-START lines).
F7 is read on the owner's PC after the update: the `[login-env]` count line.

### ADR-009 note for #320 (the pre-stable adversarial round)

- A1, the PTY arguments: the quoting of the one command line (a value ending in a
  backslash, quotes and backslashes inside the agent templates, quotes and brackets in
  paths, the first word as node-pty writes it), the 32,766 limit and its refusals, the
  program by its full path only, no `cmd.exe` on the direct route, the resume list by
  `node.exe`, the bare text allowed in the app's own options, and the held path's frame
  (one program in argv, the exact line, `checkLaunch`).
- A2, the profile capture: Windows PowerShell started by its system path, non-interactive,
  with a fixed command of .NET calls only and a one-time number in its markers; the output
  parsed strictly; the 10 second bound and the stop of what the profile started; values kept
  in memory, never logged or sent to the window; what the difference may set (what a
  profile can set today through PowerShell, the app's own names excepted); and the switch
  turned on by an imported config, which only brings back the PowerShell start.
