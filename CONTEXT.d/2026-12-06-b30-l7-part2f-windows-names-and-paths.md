## 2026-12-06 -- beta.30 lane L7 part 2f: any legal Windows account name and folder, end to end

The owner's rule of 6 Dec 2026 ("ok we would need to suport that"): every launch, hook, helper
path and session field works with any legal Windows account name and folder: spaces, letters
outside ASCII, an apostrophe (Sean O'Brien). Windows forbids only `" / \ [ ] : ; | = , + * ? < >
@` and names of dots or spaces alone. The rule wins over plan section 9 item 15: the two door
gates are WIDENED, no hold rule. Branch feat/b30-l7d-windows-real-app, lane base aa3621dfa.

### What changed at each gate (user name, item A)

- One rule for every gate: src/shared/remote-names.ts:45 `remoteUserNameProblem`. Taken: letters
  of any script, digits, inner spaces, an apostrophe, the rest Windows allows, `DOMAIN\user` (one
  backslash) and `user@domain`. Refused: empty, over 64 characters, control/format/direction
  characters (`\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}`), leading or trailing white space, a leading `-`,
  white space then `-` (OpenSSH 9.6's own rule), the Windows-forbidden set, a leading `@`, dots
  alone.
- The spawn's IPC door: src/main/ipc/pty-handlers.ts:111 (zod superRefine on `username`).
- The usual path's argv: src/main/ssh-args.ts:46 (same rule; the name stays one argument after
  `-l`, never `user@host`).
- The session helper: src/main/remote-helper/ssh-exec.ts:111 `userNameFits` (same rule) and :166
  `sshUserProblem`. NEW FACT, read on this PC without a connection (`ssh -G`): Windows' own
  OpenSSH_for_Windows 9.5p2 carries the 9.6 `valid_ruser` check and refuses on its command line a
  user name holding an apostrophe, a backtick, `&`, `(`, `)`, `{`, `;`, `|`, `<` or a double
  quote (each probed: "remote username contains invalid characters"); it takes a space, `$`, a
  backslash, `!`, `%`, `^`, `#`, `~` and letters outside ASCII. Git's OpenSSH 10.0p2 refuses the
  apostrophe too. So `sshUserProblem` refuses an apostrophe, a backtick, `& ( ) { }` for EVERY
  version with one sentence (ssh-exec.ts:152-155, `USER_SSH_REFUSED`), before any ssh starts; Add
  and Check say it (machines.ts:1191, :1405).
- The host gate is unchanged.

### What changed at each gate and sink (folder, item B)

- One rule: src/shared/remote-names.ts:79 `remoteFolderProblem`: any host refuses only control
  characters and lone surrogates; a Windows host also `< > " | ? *` and a colon other than the
  drive's. A drive path (`C:/...` and `C:\...`) is taken on a Windows host.
- The door: pty-handlers.ts:160 (superRefine, asked with `remoteOs`); the New Session dialog:
  src/renderer/components/SessionDialog.tsx:440 (the same rule, so it never offers what the door
  refuses).
- The session helper asks again by the machine RECORD's flavour, whatever the config says:
  src/main/remote-helper/session.ts:526 `sessionFolderOn`, before every sink (:427, :1142).
- The old SSH path keeps its narrow rule (ssh-shim.ts, blast radius, untouched): a folder outside
  `USUAL_PATH_FOLDER_RE` (remote-names.ts:93) never starts there; the tab says why
  (src/main/remote-helper/index.ts:1236 `usualPathRefusal`, asked at :640).
- Sinks, each quoted for its reader:
  - sh family: the wrapper's own argument, `cd -- "$aicc_dir"` (unchanged).
  - cmd.exe (a CLI tab with a post-connect command): session.ts:970-980 `windowsCmdCliLine`. The
    folder is NEVER on the line (the line refused `%` before); it rides in `AICC_SESSION_FOLDER`
    (`CMD_FOLDER_ENV`, :542), which cmd.exe expands once inside double quotes under `/v:off`, and
    the line clears it before the command runs.
  - PowerShell: session.ts:1036 `powershellCliScript`, a single-quoted literal (`powershellLiteral`,
    an apostrophe doubled).
- Part 2e's TRIPWIRE pin went red by design and is replaced by pins of the new behaviour
  (tests/unit/scripts/remote-helper-e2e-job.test.ts).

### Hook command with an apostrophe (item C)

- Claude Code's Windows hook and status line command: src/main/hooks/helper-hook-commands.ts:101
  `bothShellsWord`: each mark PowerShell reads as a single quote (`'` and U+2018 to U+201B, :74)
  in double quotes (`"'"`), which Git Bash and PowerShell 5.1 and 7 each read as that one
  character inside the word. Brackets keep the Git Bash form alone (a Windows user name cannot
  hold one).
- The second CLI (PowerShell only; its command rides on an npm shim's cmd.exe line and in TOML,
  neither takes `"`): helper-hook-commands.ts:198 `helperHookCommandForPowerShell` escapes the mark
  with a backtick; the second CLI's remote-launch.ts:188 (its folder under src/main/providers)
  uses it on a Windows host; its session-flags.ts:154 gives the value as a TOML multi-line
  literal; its held-tool-launch.ts carries the relay's path the same way. Part 2e's TOML forms
  keep working (the L6.3 rows below).

### Live proofs (item D, windows-x64)

- tests/live/windows-host-setup.ps1 makes two more throwaway accounts: `aicc O'Brien`
  (apostrophe-name) and `aicc D'Arcy` (apostrophe-profile: its profile made, then the account
  renamed to `aicc darcy`, so its profile folder keeps the apostrophe under a name ssh's command
  line takes). Keys go into each profile, as space-name's; cleanup as part 2b/2e.
- tests/live/remote-windows-host.live.ts: row 1 signs both in (apostrophe-name by an ssh config
  file's `User`); row 1b reads the inbox ssh refusing the name (`ssh -G`), the app's Add refusing
  in its own words before ssh starts, and the account signing in by the config file; the
  apostrophe-profile round runs E1, E2, E8 and E7 under cmd.exe (helper path and commands hold the
  apostrophe; E8 posts the status line and Stop hook through Git Bash).
- tests/live/remote-restart.live.ts and ci.yml: fact F10's run again as apostrophe-profile, Git
  for Windows hidden: real Claude Code takes a turn, its hooks run in PowerShell, every command
  gives the apostrophe in double quotes; L6.3 runs the second CLI through its npm shim as
  apostrophe-profile (backtick form, TOML multi-line literal).
- tests/e2e/remote-app-machine.spec.ts: the real app signs in AS the space-name account (`aicc
  sp`), by key and on the password-only port by its saved password, its tabs in
  `C:/Users/aicc sp/My Work aicc-app-e2e-<run>` named by drive path (E2's cwd, E6's partner, E5 on
  cmd.exe's line). The Linux and macOS app checks are as before.

### Item E

Part 2e's fragment: the PowerShell-shell and other-account bullet moved from "What the runner
cannot run" to "Not run here (the runner could)"; the other account is run here (above).

### Found by the runs and fixed (new commits)

- tests/unit/remote-helper/windows-provider-launch.test.ts still pinned the Git Bash form alone
  for a quote mark; item C's importer run missed it, the lane's full importer run found it
  (6af2d8cb9).
- The second CLI's hooks test (hooks.test.ts in its folder under tests/unit/providers; part 2e's
  row) starts python with tomllib and had no quarantine header;
  tests/unit/meta/host-quarantine-headers.test.ts went red on both Windows part 1 jobs of the
  mutation run. Header added (e7a47f999).
- The new real-shell folder rows had vitest's default 30 s; three plain-name rows under Windows
  PowerShell ran past it on windows-2025 in the mutation run. Each Windows row now has 120 s
  (its shell's spawn waits 90 s), the sh rows 60 s (1af87f53d).

### Runs (ci.yml dispatch, `remote_helper_e2e=true windows_tests=true`, never re-run)

1. 47675119948, head 27c49b4f7, the mutation run (red by design), attempt 1:
   https://github.com/nubbymong/ai-code-conductor/actions/runs/47675119948
   - Switches: live file `wrong-key@apostrophe-name`, `mark-bare@apostrophe-profile`; restart
     check `mark-bare@apostrophe-profile`, `toml-unreadable@apostrophe-profile`; app check
     `folder-elsewhere`. Source faults: cmd.exe line `/v:on`; PowerShell folder literal without
     doubling; the mark set cut to the ASCII apostrophe.
   - Remote helper e2e windows-x64: failure, each red where meant: live file 3 failed / 42 passed
     (row 1 and 1b "Permission denied (publickey)"; apostrophe-profile E8 Git Bash exit 127);
     restart E9 1 failed / 8 passed (L6.3 apostrophe-profile, the CLI refused its value); password
     11/11; F10 3/3; F10 as apostrophe-profile 1 failed / 2 passed (no hook event: "hook
     failed|ParserError"); app check 1 passed, 1 failed (E2-folder: the tab did not show `cwd:
     C:\Users\aicc sp\My Work aicc-app-e2e-...`), 6 did not run.
   - Test parts, windows-2025 / windows-11-arm: part 1 20 failed / 17 failed
     (session-folder-real-shell.test.ts 16 by the faults on each, the cmd rows of the two names
     with `!` and the PowerShell and pwsh rows of the three with an apostrophe, plus 3 timeouts on
     windows-2025; the quarantine meta test 1 on each); part 2 6 failed on each
     (windows-post-connect.test.ts 3, the job test's switch pins 3); part 3 green (8804); part 4 5
     failed on each (windows-scripts-real-ps.test.ts 3, powershell.exe exit 1 on the bare curly
     mark; session-hooks-helper-block.test.ts 2).
   - Remote helper e2e windows-arm64: failure OUTSIDE the mutation (see open points): live file 1
     failed / 20 passed, E5 under Windows PowerShell, "no answer: a shell after Ctrl-C"
     (remote-windows-host.live.ts:681); restart 6/6; x64 Node round 6/6.
   - Green: linux-x64, linux-arm64, macos-arm64, macos-x64, both build-and-native jobs (274
     each), six conformance jobs, changelog.
2. 47677618519, head 1af87f53d, the final tip, SUCCESS, attempt 1, every job green:
   https://github.com/nubbymong/ai-code-conductor/actions/runs/47677618519
   - windows-x64: live file 45/45 (1, 1b and the apostrophe-profile round included); restart E9
     9/9 (L6.3 as space-name, non-ascii-profile and apostrophe-profile); password 11/11; F10 3/3;
     F10 as apostrophe-profile 3/3 (hook kinds SessionStart, UserPromptSubmit, Stop); app check
     8/8 as `aicc sp`.
   - windows-arm64: live file 21/21, restart 6/6, x64 Node round 6/6.
   - linux-x64: 4, 32, 7, 6, 5, 9, 8, 8 passed and the app check 8/8; linux-arm64: the same
     vitest files; macos-arm64: 7, 32, 5, 5, 9 and the app check 8/8; macos-x64: 32, 5.
   - Windows test parts, both images: part 1 8789 passed (4 expected fail, 19 skipped), part 2
     8648 (1 expected fail, 52 skipped), part 3 8804 (48 skipped), part 4 8317 (55 skipped, 2
     todo). Build and native tests 274/274 on each. Conformance 10+1 skipped and 5 on each of six.
   - The fragment commit after it is the only later commit.

### Attack list for #320 (no adversarial pass here: betas skip, one round before stable)

- User name, every gate: an argument that ssh reads as an option (leading `-`, white space then
  `-`); `user@host` re-split; `%r`/`%u` in a user's own ssh_config (ProxyCommand, LocalCommand)
  now meeting a space or `$`; a name with `$` or `\` against OpenSSH 10.6's refusals
  (`sshUserProblem`); Unicode look-alikes (format characters are refused; homoglyphs are not);
  `DOMAIN\user` with two backslashes; the dialog and the door disagreeing.
- Folder, every sink: cmd.exe `%`, `!`, `^`, `&`, `(`, `"` (`"` refused on Windows), a folder
  ending in `\` before the closing quote (trimmed), `AICC_SESSION_FOLDER` inherited or set by the
  post-connect command (the line clears it after the one expansion); PowerShell `'` and the curly
  marks in the literal, `$`, backtick; sh `-` first (`cd --`), `$(...)`; a config claiming Linux
  for a Windows record (the record's flavour decides); a long path; the old path's narrow rule
  (does any route reach ssh-shim with a widened folder).
- Hook command: `"'"` through Node's quoting of bash.exe's argument; a curly mark; brackets
  (refused, Git Bash form); the backtick form on cmd.exe's shim line and in TOML (`'''` inside
  the path, or a mark at either end, falls back to a TOML basic string); PowerShell's wildcard
  reading of a path.

### What the runner cannot run

- A real Windows account whose ssh LOGIN name holds an apostrophe through the app: Windows' own
  ssh (and Git's) refuses it on the command line, so the app refuses it with a sentence; the
  account is proved to exist and sign in only by an ssh config file's `User` (row 1b).
- The second CLI's hooks firing (no account for it on the runner, as part 2e).

### Not run here (the runner could)

- The POSIX rows of session-folder-real-shell.test.ts (/bin/sh, bash, dash, zsh): they run in
  the `test` job, which a dispatch does not start; they ran in NO run of this lane.
- The app check under a PowerShell DefaultShell (as part 2e).

### Outside plan scope

- An app machine on Windows on Arm (the app check is the windows-x64 entry's only).

### Open points

1. The product cannot reach a login name with an apostrophe (or a backtick, `& ( ) { }`): ssh
   9.6+ and Windows' 9.5p2 refuse it on the command line. The route that works is an ssh config
   file naming `User` (proved by row 1b). Not built: it changes ssh's argv (ADR-009) and brings
   `%` tokens and `Include` semantics; needs an owner decision.
2. The usual SSH path shows ssh's own refusal for such a name (no app sentence there; ssh-shim.ts
   is in the statusline blast radius).
3. windows-arm64 E5 under Windows PowerShell, the mutation run only: after Ctrl-C the shell said
   `T6:True` (the plain wrapper's `finally` had not cleared `aicc_post_connect`;
   POWERSHELL_PLAIN_SCRIPT, untouched here). Green in the final run and in 47663608242.
   Intermittent; not diagnosed further.
4. Plan section 8 ownership: the items' explicit scope ("every place a remote user name is
   validated", "every sink") crossed files plan section 8 gives to other lanes (ssh-exec.ts,
   session.ts, index.ts, SessionDialog.tsx, the second CLI's remote-launch, session-flags and
   held-tool-launch). For the orchestrator to reconcile.
5. Format characters (`\p{Cf}`) are refused in user names though Windows may allow some
   (spoofing); `remoteCwd` trims a folder's trailing white space; the read and review scripts take
   the folder on stdin, with no real-shell row of their own.
6. The accounts step warns for apostrophe-name (its key sign-in refused by ssh on `-l`): a reading
   of open point 1, not a failure.
7. That hooks test ran once on the PC this lane was built on (its python with tomllib), in the
   importer run, before the meta test flagged it; it is quarantined now.

### ADR-009 notes for #320 (plan section 9)

- Widened: the IPC door's user name and folder rules (pty-handlers.ts), the usual path's user
  argv (ssh-args.ts), the session helper's user rule, the cmd.exe and PowerShell launch lines,
  and the hook commands (argv and settings content of a launch). No preload, credential,
  webPreferences or updater code changed. The attack list above is the pre-stable round's.
- Sink-side proofs: real cmd.exe, Windows PowerShell and PowerShell 7 rows, each shown red once
  on CI under a source fault (run 47675119948) and green after (47677618519).
