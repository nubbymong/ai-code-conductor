## 2026-12-06 -- beta.30 lane L7 part 2f: any legal Windows account name and folder, through the session helper; apostrophe-class login names pending an owner decision

The owner's rule of 6 Dec 2026 ("ok we would need to suport that"): every launch, hook, helper
path and session field works with any legal Windows account name and folder: spaces, letters
outside ASCII, an apostrophe (Sean O'Brien). Windows forbids only `" / \ [ ] : ; | = , + * ? <
> @` and names of dots or spaces alone. The rule wins over plan section 9 item 15: the door
gates are WIDENED, no hold rule. Branch feat/b30-l7d-windows-real-app, lane base aa3621dfa.

Scope of the headline, stated whole: it holds through the session helper, for the account names
and folders listed below. Not covered: a LOGIN name holding an apostrophe, a backtick or `& ( )
{ }`, which ssh itself refuses on its command line (open point 1, an owner decision); the usual
SSH path's folders outside `[~A-Za-z0-9_./-]` (open point 8); the usual SSH path with a
space-name user (open point 9, unproven).

### What changed at each gate (user name, item A)

- One shared rule: src/shared/remote-names.ts:61 `remoteUserNameProblem`. Taken: letters of
  any script, digits, inner spaces, an apostrophe, the rest Windows allows, `DOMAIN\user` (one
  backslash) and `user@domain`. Refused: empty, over 64 characters, control/format/direction
  characters (`\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}`), leading or trailing white space, a leading `-`,
  white space then `-` (OpenSSH 9.6's own rule), the Windows-forbidden set, a leading `@`, dots
  alone.
- The usual SSH path (fix round, the review's MINOR 4: the door had narrowed without saying so,
  refusing the Windows-forbidden set for every host): remote-names.ts:93
  `usualPathUserNameProblem`. For a config whose `remoteOs` is `windows`, the shared rule; for
  any other, what that door took before this lane, widened by inner white space: only empty,
  control/format/direction characters, white space at either end, a leading `-` and white space
  then `-` are refused (a winbind `CORP+jdoe` is taken again). The IPC door asks it at
  src/main/ipc/pty-handlers.ts:163; the argv builder src/main/ssh-args.ts:50 asks it as a
  backstop with the non-Windows rule.
- How each path names the user to ssh (fix round, the review's MINOR 2; the first version of
  this fragment had it wrong, and so did the builder's report): the usual path's argv makes the
  destination ONE argv entry `<user>@<host>` (ssh-args.ts:93, :173), which ssh splits at its LAST
  `@`. The session helper gives the user as one argument after `-l`, with `--` before the host
  (src/main/remote-helper/ssh-exec.ts:261). No shell reads either.
- The session helper: ssh-exec.ts:111 `userNameFits` (the shared rule) and :166
  `sshUserProblem`. FACT, read on the build PC without a connection (`ssh -G`): Windows' own
  OpenSSH_for_Windows 9.5p2 carries the 9.6 `valid_ruser` check and refuses on its command line
  a user name holding an apostrophe, a backtick, `&`, `(`, `)`, `{`, `;`, `|`, `<` or a double
  quote ("remote username contains invalid characters"); it takes a space, `$`, a backslash, `!`,
  `%`, `^`, `#`, `~` and letters outside ASCII. Git's OpenSSH 10.0p2 refuses the apostrophe too.
  So `sshUserProblem` refuses an apostrophe, a backtick, `& ( ) { }` for EVERY version with one
  sentence (`USER_SSH_REFUSED`, :155), before any ssh starts; Add and Check say it (machines.ts).
- The host gate is unchanged.

### What changed at each gate and sink (folder, item B)

- One rule: remote-names.ts:114 `remoteFolderProblem`: any host refuses only control characters
  and lone surrogates; a Windows host also `< > " | ? *`, a colon other than the drive's, and
  (fix round, the review's NIT 12) a drive with no `\` or `/` after its colon (`C:`, `C:work`),
  which named no folder from the drive's root. `C:/...` and `C:\...` are taken.
- The door: pty-handlers.ts:165 (superRefine, asked with `remoteOs`); the New Session dialog:
  src/renderer/components/SessionDialog.tsx:440 (the same rule, so it never offers what the door
  refuses).
- The session helper asks again by the machine RECORD's flavour, whatever the config says:
  src/main/remote-helper/session.ts:526 `sessionFolderOn`, before every sink (:427, :1155).
- The usual SSH path keeps its narrow rule (ssh-shim.ts, blast radius, untouched): a folder
  outside `USUAL_PATH_FOLDER_RE` (remote-names.ts:134) never starts there; the tab says why
  (src/main/remote-helper/index.ts:1233 `usualPathRefusal`, asked at :640).
- Sinks, each quoted for its reader:
  - sh family: the wrapper's own argument, `cd -- "$aicc_dir" ||` (unchanged).
  - cmd.exe (a CLI tab with a post-connect command): session.ts:976 `windowsCmdCliLine`. The
    folder is NEVER on the line; it rides in `AICC_SESSION_FOLDER` (`CMD_FOLDER_ENV`, :542),
    which cmd.exe expands once inside double quotes under `/v:off`, and the line clears it before
    the command runs. Fix round (the review's MINOR 6, pre-existing): `cd /d "<folder>\" &&
    ("<cli>" ... & exit) || (<the folder's line>)`. Before, `cd /d ... &` started the CLI in the
    home folder, unsaid, when the folder was there but could not be entered.
  - PowerShell: session.ts:1049 `powershellCliScript`, a single-quoted literal
    (`powershellLiteral`, an apostrophe doubled). Fix round: the folder is made the process's
    current one first (`[IO.Directory]::SetCurrentDirectory`); one that cannot be entered gets
    the folder's line. Before, Set-Location took it and the CLI started with a working folder the
    account cannot enter (seen in the mutation run below; the fix commit 42967df6e had said the
    start failed, corrected by 6ddd6fb65).
- Part 2e's TRIPWIRE pin went red by design and is replaced by pins of the new behaviour
  (tests/unit/scripts/remote-helper-e2e-job.test.ts).

### Hook command with an apostrophe (item C)

- Claude Code's Windows hook and status line command: src/main/hooks/helper-hook-commands.ts:99
  `bothShellsWord`: each mark PowerShell reads as a single quote (`'` and U+2018 to U+201B, :67)
  in double quotes (`"'"`), which Git Bash and PowerShell 5.1 and 7 each read as that one
  character inside the word. Brackets keep the Git Bash form alone (a Windows user name cannot
  hold one). Fix round (the review's MAJOR): real Claude Code 2.1.332 ran this form through Git
  Bash, Git for Windows there, as the apostrophe-profile account (run 47684267626 below); the
  comments of `bothShellsWord` and `launcherPath` (:128, which refuses a double quote because a
  Windows path cannot hold one) say only what the runs proved (934f40803).
- The second CLI (PowerShell only; its command rides on an npm shim's cmd.exe line and in TOML,
  neither takes `"`): helper-hook-commands.ts:195 `helperHookCommandForPowerShell` escapes the
  mark with a backtick; the second CLI's remote-launch.ts (its folder under src/main/providers)
  uses it on a Windows host; its session-flags.ts gives the value as a TOML multi-line literal;
  its held-tool-launch.ts carries the relay's path the same way.
- Dead code removed (the review's NIT 9): `hookCommandReadsInPowerShell` had no caller.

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
- tests/live/remote-restart.live.ts and ci.yml, fact F10's one start of real Claude Code, three
  runs on windows-x64: as the standard account with Git for Windows hidden; as apostrophe-profile
  with Git hidden (PowerShell runs the commands); and (fix round) as apostrophe-profile with Git
  THERE (`REMOTE_RESTART_ONE_START=1`, before the hiding step; Git Bash runs them). Each asserts a
  turn, SessionStart, UserPromptSubmit and Stop at the app, no hook shown failed, and as
  apostrophe-profile that every command gives the apostrophe in double quotes; each counts the
  status lines that reach the app. L6.3 runs the second CLI through its npm shim as
  apostrophe-profile (backtick form, TOML multi-line literal).
- tests/e2e/remote-app-machine.spec.ts: the real app signs in AS the space-name account (`aicc
  sp`), by key and on the password-only port by its saved password, its tabs in
  `C:/Users/aicc sp/My Work aicc-app-e2e-<run>` named by drive path. The Linux and macOS app
  checks are as before.
- tests/unit/remote-helper/session-folder-real-shell.test.ts (host quarantine, CI only): the
  folder sinks on real shells. Fix round: each system's block is registered on that system only
  (a skipped row would count as not passed), the Linux and Mac legs of the remote helper e2e jobs
  run it (the review's MINOR 5: the sh rows had run in no run of this lane), the sh rows start a
  copy of Node in the test's folder (the macOS runners keep Node in the account's home, which the
  test home guard keeps out of a spawned program's arguments), and a folder that is there but
  cannot be entered (icacls denies everyone `X`) gets rows on cmd.exe, Windows PowerShell and
  PowerShell 7, with a fixture row (cmd.exe sees it and cannot enter it).

### Item E

Part 2e's fragment: the PowerShell-shell and other-account bullet moved from "What the runner
cannot run" to "Not run here (the runner could)"; the other account is run here (above).

### Found by the runs and fixed (new commits)

- tests/unit/remote-helper/windows-provider-launch.test.ts still pinned the Git Bash form alone
  for a quote mark (6af2d8cb9).
- The second CLI's hooks test (hooks.test.ts in its folder under tests/unit/providers) starts
  python with tomllib and had no quarantine header (e7a47f999).
- The real-shell folder rows had vitest's default 30 s; Windows rows now have 120 s, the sh rows
  60 s (1af87f53d).
- Fix round, run 47684267626: the sh rows went red on both Mac entries (16 of 17: the home guard
  refused the runner's Node path in the wrapper's arguments); fixed by 21c6c13c9 and green on
  both in the next run.

### Runs (ci.yml dispatch, `remote_helper_e2e=true windows_tests=true`, never re-run)

1. 47675119948, head 27c49b4f7, the lane's first mutation run (red by design), attempt 1:
   https://github.com/nubbymong/ai-code-conductor/actions/runs/47675119948
   - Switches: live file `wrong-key@apostrophe-name`, `mark-bare@apostrophe-profile`; restart
     check `mark-bare@apostrophe-profile`, `toml-unreadable@apostrophe-profile`; app check
     `folder-elsewhere`. Source faults: cmd.exe line `/v:on`; PowerShell folder literal without
     doubling; the mark set cut to the ASCII apostrophe. Each new check went red where meant
     (live file 3 failed / 42; restart E9 1 failed / 8; F10 as apostrophe-profile 1 failed / 2;
     app check E2-folder; real-shell rows 16 on each Windows image; the pins). windows-arm64 E5
     failed outside the mutation (open point 3).
2. 47677618519, head 1af87f53d, the build's final tip, SUCCESS, attempt 1, every job green
   (windows-x64: live file 45/45, restart E9 9/9, password 11/11, F10 3/3, F10 as
   apostrophe-profile 3/3, app check 8/8; windows-arm64 21/21, 6/6, 6/6; Windows test parts
   8789, 8648, 8804, 8317 passed per image; build and native 274/274 each).
3. Fix round, 47684267626, head c17d6e4ec, attempt 1, FAILURE (both Mac entries only):
   https://github.com/nubbymong/ai-code-conductor/actions/runs/47684267626
   - windows-x64 green: live file 45/45; restart E9 9/9; password 11/11; F10 hidden 3/3; F10
     hidden as apostrophe-profile 3/3; NEW F10 with Git for Windows there as apostrophe-profile
     3/3 (ready, a turn reached the model, Stop reached the app, kinds SessionStart,
     UserPromptSubmit, Stop, 1 status line); app check 8/8. windows-arm64 green.
   - linux-x64 and linux-arm64 green; real-shell rows 13/13 on each: /bin/sh 4, /bin/bash 4,
     /bin/dash 4, plus the has-a-shell row (no zsh on those runners).
   - macos-arm64 and macos-x64: the real-shell rows 1 passed / 16 failed (fixed above).
   - Windows test parts, both images, all green, the unenterable-folder rows included (cmd.exe,
     Windows PowerShell, PowerShell 7); build and native, conformance and changelog green.
4. Fix round's mutation run, 47686520175, head 55dd8b5b5 (red by design), attempt 1:
   https://github.com/nubbymong/ai-code-conductor/actions/runs/47686520175
   - Switch: restart check `mark-bare@apostrophe-profile`. Source faults: cmd.exe's line back to
     `cd /d ... &`; PowerShell's script without its probe.
   - Test part 1, windows-2025 and windows-11-arm: 3 failed each, the unenterable-folder rows:
     cmd.exe started the CLI in the home folder ("Access is denied."), Windows PowerShell and
     PowerShell 7 started it with the unenterable folder as its own. Part 2 on each: 3 failed
     (windows-post-connect.test.ts 2 pins, the job test's switch pin). Parts 3 and 4 green.
   - windows-x64, failure as meant: F10 with Git for Windows there as apostrophe-profile 1
     failed / 2 passed (SessionStart, UserPromptSubmit and Stop shown as "hook failed", no event
     at the app, 0 status lines: the bare apostrophe ended Git Bash's quoting, so the helper's
     path lost it); F10 hidden as apostrophe-profile 1 failed / 2 passed (no event). The rest
     green: live file 45/45, restart E9 9/9, password 11/11, F10 3/3, app check 8/8.
     windows-arm64 green.
   - macos-arm64 and macos-x64 green (the real-shell rows 17/17 each: /bin/sh, /bin/bash,
     /bin/dash and /bin/zsh 4 each, plus the has-a-shell row); linux-x64 and linux-arm64 green
     (13/13 each, as in run 3). 18 jobs green, the 5 above red. The next commit (570dfcf2a)
     undoes the switch and both faults; its tree equals the one before the mutation commit.
5. The final run is dispatched on this fragment's own commit, the lane's tip; its id and
   result are in the lane's report, since writing them here would need a later commit.

### Attack list for #320 (no adversarial pass here: betas skip, one round before stable)

- User name, every gate: an argument that ssh reads as an option (leading `-`, white space then
  `-`); `<user>@<host>` split at its last `@` on the usual path; `%r`/`%u` in a user's own
  ssh_config (ProxyCommand, LocalCommand) now meeting a space or `$`; a name with `$` or `\`
  against OpenSSH 10.6's refusals (`sshUserProblem`); Unicode look-alikes (format characters are
  refused; homoglyphs are not); `DOMAIN\user` with two backslashes; the dialog and the door
  disagreeing; the usual path's wider rule for a config not named Windows.
- Fix round (the review's MINOR 3), four more: the askpass prompt match
  (src/main/remote-helper/askpass.ts `passwordPromptHost`, `startsWith(`${user}@`)`) with the
  widened names; the `ssh -G -l <user>` read (askpass.ts) with them; a server-sent
  keyboard-interactive prompt shaped as `<user>@<host>'s password:`; the usual path's argv
  through node-pty's Windows command line.
- Folder, every sink: cmd.exe `%`, `!`, `^`, `&`, `(`, `"` (`"` refused on Windows), a folder
  ending in `\` before the closing quote (trimmed), `AICC_SESSION_FOLDER` inherited or set by the
  post-connect command (the line clears it after the one expansion), the `&&`/`||` grouping;
  PowerShell `'` and the curly marks in the literal, `$`, backtick, the SetCurrentDirectory
  probe; sh `-` first (`cd --`), `$(...)`; a config claiming Linux for a Windows record (the
  record's flavour decides); a long path; the old path's narrow rule (does any route reach
  ssh-shim with a widened folder).
- Hook command: `"'"` through Claude Code's start of bash.exe (run 3 above); a curly mark;
  brackets (refused, Git Bash form); the backtick form on cmd.exe's shim line and in TOML (`'''`
  inside the path, or a mark at either end, falls back to a TOML basic string); PowerShell's
  wildcard reading of a path.

### What the runner cannot run

- A real Windows account whose ssh LOGIN name holds an apostrophe through the app: Windows' own
  ssh (and Git's) refuses it on the command line, so the app refuses it with a sentence; the
  account is proved to exist and sign in only by an ssh config file's `User` (row 1b).
- The second CLI's hooks firing (no account for it on the runner, as part 2e).

### Not run here (the runner could)

- The app check under a PowerShell DefaultShell (as part 2e).
- The usual SSH path as the space-name account (open point 9).

### Outside plan scope

- An app machine on Windows on Arm (the app check is the windows-x64 entry's only).

### Open points

1. The product cannot reach a login name with an apostrophe (or a backtick, `& ( ) { }`): ssh
   9.6+ and Windows' 9.5p2 refuse it on the command line. The route that works is an ssh config
   file naming `User` (proved by row 1b). Not built: it changes ssh's argv (ADR-009) and brings
   `%` tokens and `Include` semantics; needs an owner decision.
2. The usual SSH path shows ssh's own refusal for such a name (no app sentence there; ssh-shim.ts
   is in the statusline blast radius).
3. windows-arm64 E5 under Windows PowerShell, the first mutation run only: after Ctrl-C the
   shell said `T6:True` (POWERSHELL_PLAIN_SCRIPT, untouched here). Green in every other run.
   Intermittent; not diagnosed further.
4. Plan section 8 ownership: the items' explicit scope ("every place a remote user name is
   validated", "every sink") crossed files plan section 8 gives to other lanes (ssh-exec.ts,
   session.ts, index.ts, SessionDialog.tsx, the second CLI's remote-launch, session-flags and
   held-tool-launch). The orchestrator records the hand-over (the review's MINOR 8); this lane
   does not.
5. Format characters (`\p{Cf}`) are refused in user names though Windows may allow some
   (spoofing); `remoteCwd` trims a folder's trailing white space; the read and review scripts take
   the folder on stdin, with no real-shell row of their own.
6. The accounts step warns for apostrophe-name (its key sign-in refused by ssh on `-l`): a reading
   of open point 1, not a failure.
7. That hooks test ran once on the build PC (its python with tomllib) before the meta test
   flagged it; it is quarantined now.
8. The usual SSH path's folder limit (the review's MINOR 7): a folder outside `[~A-Za-z0-9_./-]`
   never starts on that path, and the New Session dialog now SAVES such a folder (it asks the
   shared rule), so a config can hold a folder only the session helper can start; the tab says
   why and names the step (index.ts `usualPathRefusal`, `USUAL_PATH_FOLDER_STEP`).
9. The usual SSH path with a space-name user is unproven: its door and argv take the name, and
   no run has signed in that way (the app check signs in through the session helper).
10. machines.ts comments (the review's NIT 13, around its user name checks for Add and Check)
   still describe the earlier rule; plan section 8 gives machines.ts to lanes L1 and L5, so they
   are left for the next lane that edits it.

### ADR-009 notes for #320 (plan section 9)

- Widened: the IPC door's user name and folder rules (pty-handlers.ts), the usual path's user
  argv (ssh-args.ts), the session helper's user rule, the cmd.exe and PowerShell launch lines,
  and the hook commands (argv and settings content of a launch). The fix round narrowed the
  usual path's Windows-config rule back to the shared one only for a config named Windows,
  refused a drive with no root, and changed the cmd.exe and PowerShell lines (`&&`/`||`, the
  SetCurrentDirectory probe). No preload, credential, webPreferences or updater code changed.
  The attack list above is the pre-stable round's.
- Sink-side proofs: real cmd.exe, Windows PowerShell and PowerShell 7 rows, each shown red once
  on CI under a source fault (runs 47675119948 and 47686520175) and green after (47677618519,
  47684267626 and the final run). The sh family's rows ran green on real /bin/sh, bash, dash
  and (Mac) zsh from the fix round on; no source fault was aimed at them (their sink, `cd --
  "$aicc_dir"`, did not change in this lane).
