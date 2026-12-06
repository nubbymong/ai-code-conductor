## 2026-12-05 -- beta.30 lane L8 part 1: CLI tabs, reviews and CLI reads on a Windows machine through the session helper

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas with every section 13 default standing. Lane L8 part 1 carries step L8.2 (the run, CLI
read and session-files scripts of the Windows table) with the helper steps it needs (L4.9 and
L4.10, the helper being L4's), the helper docs' two corrections, and a decision on the Git Bash
refusal L6 left. Base: the beta.30 aggregate at 9425ec125 (L1 to L6, L7 part 1 and the helper
fix H1). Each item has a test that is red without it; every mutant below was run and the file
restored byte for byte.

### What the lane built

- A (L4.10). The helper's run mode takes an exact command line on Windows: the request may
  carry `line` only when `argv` is exactly `<SystemRoot>\System32\cmd.exe`, SystemRoot read
  from the helper's own environment there (the app builds that path from the record's
  SystemRoot, so a record whose SystemRoot is not the machine's is refused); any other program,
  a line on macOS or Linux, or a `line` that is not a string is refused and starts nothing
  (`helper/src/run.rs`, `parse_request_on` and `parse_line`). The protocol doc says so.
  Helper CI proof: the base's three-field request (mutant M1, run 47563917605) failed all six
  Helper entries; the parse unit test held back under the base rule (M2, run 47564218066)
  failed all six at the POSIX test `a_line_is_for_windows_only_and_starts_nothing` and both
  Windows entries at the exact-line tests; a Windows start that ignores `line` (M3, run
  47564244224) failed both Windows entries at
  `a_command_file_starts_through_cmd_exe_from_the_system_folder_on_its_exact_line`. Restored,
  runs 47563961894 and 47564295374 were green on all six entries at attempt 1.
- F. Helper docs: the clipboard mode's process also loads gdi32 (protocol doc, threat model,
  helper README, `capture.rs` comment), and the import check takes `--machine arm64` for the
  arm64 Windows helper (`--machine x64` the default), as the README now says.
- E (L4.9, app side). The Windows anchor waits with the helper's own wait mode
  (`$g='wait'`, `scripts-windows.ts:738`) instead of a stand-in; its two texts are pinned
  again. Mutant: the stand-in back turns 2 of 40 tests red.
- B (L8.2). The Windows table gets `run` and `cliread` (`scripts-windows.ts:805`, `:823`),
  within the 2,900-character budget in both launch forms with the longest values (run 2,356 and
  2,586; cliread 2,667 and 2,897). The run timeout is `$M`, since PowerShell names are
  case-insensitive and the launcher's own loop uses `$t`. `cliread` makes a private home under
  the helper's folder (`cli-<nonce>\home`, checked by owner and access list), sets the CLI's
  config variable to it for the helper it starts, runs the read through the run mode with a
  30 s timeout (`WINDOWS_CLI_READ_SECS`, the run mode's floor) and removes the folder.
  `review.ts`: the read and the run go to the machine's own table (`scriptHostOf`), the run
  checks the launcher's hash of its three files (`launchHash`), a Windows request is built by
  `hostRunRequest` (`:301`, an `.exe` by its argument list, a command file by cmd.exe's exact
  line through `windowsProgramStart`), and the run mode's words are found anywhere in a line
  on Windows, at the start of one elsewhere (`runModeSaid`, `:284`; plan F2). `session.ts`
  `hostRunEnv` sends no POSIX account names or LANG to a Windows run (the helper lays the
  request over its own environment there). `machines.ts`: the model-list read takes the
  Windows path through `readWindowsCliOutput` (`:1709`). Mutants B1a to B2g (nine) each turn
  1 to 3 tests red.
- C (L8.2). The Windows table gets `files` (`scripts-windows.ts:847`, 2,845 characters with its
  longest values): this install's device folder checked, `sessions\` and `sessions\<X>\` made
  when missing and checked private, then the bytes read whole as base64 lines (the upload's
  reader, plan C1), their length checked against the layout before anything is written, each
  file written to a staging name and moved over its own. Its layout is the sh pattern in at
  most 160 characters (`WINDOWS_FILES_LAYOUT_RE`), for the budget; it takes no clipboard
  stand-in (step L8.3). `session.ts` `sessionFilesExec` (`:351`) gives the exec its values and
  input by flavour, so `windowsStartGap` now lets a Windows tab through the helper when its
  launch writes the session's files and reads no settings file there, and its record keeps
  its local folder. The route test shows such a tab going through the helper; the pin that
  its `RemoteHelperPty` is built with `onJobReading` is `helper-pty-construction.test.ts`'s
  (the earlier builder's, which this lane's header now names). Mutants C1 to C4 turn 1, 1, 1
  and 7 tests red.
- D. The Git Bash refusal for a CLI tab with a post-connect command is kept, for exactly that
  case (`route.ts:513`, its reason written above it). It cannot be made safe for that start
  alone: Git Bash starts the CLI after the command through its own runtime, whose switches
  that stop the path rewrite (`MSYS_NO_PATHCONV`, `MSYS2_ARG_CONV_EXCL`) are read from the
  environment the CLI then inherits with everything it starts, and a command file's exact
  cmd.exe line cannot pass through bash, which quotes each argument again. A new route test
  pins the scope: no command or a blank one, a Terminal only tab, and a cmd.exe or PowerShell
  machine all go through the helper. Mutants D1 (every Git Bash CLI tab refused) and D2 (a
  blank command refused) are red.
- A helper test race the lane's first final dispatch found (run 47567342220 on f215e72a9,
  Helper (macos-latest, macOS builds), step "Test the helper on x86-64 macOS, under Rosetta"):
  `a_connection_that_lets_go_mid_picture_leaves_nothing_and_the_folder_goes_at_the_end`
  took `busy` for a put right after the replaced connection's partial file had gone. An ended
  upload removes its partial file in its Drop body and gives the session's slot back when its
  fields drop after it, so the empty folder can be seen a moment before the slot is free. The
  helper's order is the safe one (a new upload clears every partial file and may take the
  same partial name); the test now puts again while answered `busy`, until its wait
  (`put_once_free`, `helper/tests/paste.rs`). Mutant M4, a 400 ms gap in that Drop: the old
  test red on all six Helper entries (run 47568485130), the new one green on all six with
  the gap (run 47568550767). Not re-run: fixed in new commits, then dispatched again.

### The fix round (independent review: 2 MAJOR, 4 MINOR, 6 NIT)

- MAJOR 1. The Windows table gets `reads`, its first LOADED script (plan C3): over the budget
  and starting no program on the exec's standard input, so the command is a fixed loader
  within the budget whose values line holds the nonce, the device id, the install id and `J`,
  the SHA-256 of the script's text. The text comes on standard input as base64 lines with its
  own input (`Q`, the sh table's standard input as base64url, at most 640 KiB) on its first
  line, so `J` binds the input too; a text that does not decode or hash to `J` is refused
  (`bad-text`) before any of it runs, then the text runs in the loader's scope. The session
  folder counts only as a drive path to a folder no link or junction leads to and not the
  profile folder or above; the checkout root only when a read asks for it. The app refuses a
  session folder that is neither a drive path nor a share path, or a read name Windows reads as
  another one, before any exec (`session-files.ts` `hostReadsInput`; the second fix round
  below drops trailing backslashes and lets a share path through). A Claude Code tab on a Windows record that
  keeps its local folder now goes through the helper, its first exec the Windows host reads
  (`persistent-spawn-route.test.ts`). Mutants R1 to R4 turn 9, 2, 4 and 1 tests red. A
  follow-up casts every file attribute kept or compared with -1 to a number first, so a
  missing path never rests on how PowerShell converts -1 to the enum (I1, 2 red).
- MAJOR 2. The Windows table gets `reviewread`, loaded the same way, its one value the sh
  table's request. It keeps the sh table's rules: the project folder a drive path to a real
  folder no link leads to, not the profile folder or above; named files inside it, no link on
  the way, one name per file (counted by `fsutil hardlink list` from the system folder), no
  device name; git by the absolute path the Path finds, the sh table's switches and diff
  words, every program started by `ProcessStartInfo` with no shell; the working tree's diff
  through a private git folder in its own folder, `rv-<N>`, removed on every path once made.
  Mutants V1 to V5 turn 3, 3, 2, 1 and 2 tests red.
- MINOR 3. `windows-scripts-real-ps.test.ts` (HOST QUARANTINE) runs `files`, `cliread`,
  `reads` and `reviewread` as the app sends them under the real powershell.exe, on the
  windows-2025 and windows-11-arm Test legs; skipped elsewhere and never run on this computer.
- MINOR 4. A Windows Check reads the reviewing CLI's version (by the words its package names,
  `versionWords`) and then its model list, through `cliread`.
- MINOR 5. The Windows CLI read's own refusal is read after its hash line.
- MINOR 6. `cliread` removes `cli-<N>` on every path once it is made (a finally).
- NIT 7. `files` replaces a file in one step (`File.Replace`) and leaves no staging file.
- NIT 8. `helper/tests/paste.rs` is carried L4 work, accepted as such; open point 9 is an L4
  step.
- NIT 9. Stale comments at `session.ts` (`windowsStartGap`) and the header of
  `helper-pty-construction.test.ts` reworded; the `onJobReading` credit above corrected.
- NIT 10. `files`' longest layout in its budget test is exactly 160 characters.
- NIT 11. The SystemRoot wording above, and open point 4 no longer names F12.
- NIT 12. Commits b7cfb73a8, 7f3c12df5, 327b7f6b7 and 42644befa are the intentional red
  mutant commits of the helper proofs; a squash merge keeps them out of `beta`'s history.

### The second fix round (recheck 1: 1 MINOR, 3 NIT)

- MINOR 0. The settings files' read, now the first exec of every Claude Code tab on a Windows
  record that keeps its local folder, refused two session folders that the rest of a start
  accepts: one with a trailing backslash (the config keeps a folder as typed) and a share path
  (the helper launches in both). `hostReadsInput` (`session-files.ts`) now drops a Windows
  folder's trailing backslashes, a drive root kept as `C:\`, as the script's own
  `TrimEnd('\')` does, and lets a share path through as it is (the helper's own test of one,
  `isAbsoluteFor`). The script reads no cwd or checkout file for a folder that is not a drive
  path (`$c -like '?:\*'` fails, so `$w` stays empty), so none is read for a share path;
  the home reads still are. The input still lists the cwd and checkout reads: the answers are
  matched to them by position, and the script simply gives none. No new refusal, no new
  sentence. Three rows in `windows-script-host.test.ts`, each red under its own mutant: N0a
  (the drop taken out: 3 red), N0b (the drive root's backslash not kept: 1), N0c (the share
  clause taken out: 1).
- NIT 1. A project under a drive root inherits Authenticated Users Modify (a default drive
  root has it inherit-only, a data drive often outright), so a project folder made there
  (`C:\work\proj`) has an inherited Modify entry for another account, and `AiccOw` returns
  2. Every cwd or checkout read of it is `skip mode` ("was not read (mode), so nothing it sets
  is in the session's settings"). That is the faithful port of the sh `ow`: another local
  account can really rewrite such hooks. But it means project hooks are carried only for
  projects under the profile folder, while a local Windows session applies no ownership rule at all (session-hooks-writer.ts), so it carries them for any project.
  No code change. Handed on: lane L7 part 2b (an E-scenario's project under the runner's work
  folder may read as `mode`) and lane L9 (a known-issues entry if it ships this way). Open
  point 12.
- NIT 2. Both loaded parts that set `$a` at script scope (the checkout root loop and the
  worktree gitdir check in `reads`, the paths read in `reviewread`) now set `$at`:
  PowerShell names ignore case, so `$a` was the device folder `$A`. Nothing read `$A`
  afterwards, so it was harmless. The loaded-text rules test now looks at every script-scope
  statement (a function's own names are left alone): none may set A, B, u, h, w, o or tf
  under another spelling, and no foreach may take one. It cannot be a plain "set once" rule:
  the preamble sets each of A, u, h, o and tf by its own statement, and B and w by two. A row
  shows the rule can fail. The loader is unchanged at 1,670 characters in both forms (budget
  2,900); the loaded texts are 6 characters longer (`reads` 5,941, `reviewread` 9,857); both
  pins moved. Mutants N2a, N2b and N2c (one statement each back to `$a`): each turns the
  rules row and the pin row red.
- NIT 3. `field`'s table entry said L8.2, the step part 1 delivers. What it waits for is the
  helper's field mode reading HOME, and no plan step names that (L4's steps and L8.1 to L8.3
  were read), so it now says "L8 part 2" and open point 3 hands it there. The label test takes
  that shape beside the plan steps. Mutant N3 (the old label): the log line's pin and the
  label test turn red.

### Notes for #320 (plan section 9; no attack pass at beta time)

- Item 1, Windows command construction: three new PowerShell texts (`run`, `cliread`,
  `files`), each pinned by SHA-256 in both forms, with values held to `RUN_TIMEOUT_RE`,
  `CONFIG_VAR_RE` and `WINDOWS_FILES_LAYOUT_RE`. `files` writes inside `sessions\<X>\` only:
  the names come from the layout pattern (no separator, no leading dot), a folder with a
  file's name stops it, and each file goes to a staging name first. Its two folder words are
  the session folder's for both levels (see open points).
- Item 1, the fix round's loaded scripts (`reads`, `reviewread`): the command is one fixed
  loader text (pinned in both forms); what runs is the text on standard input, run only when
  its SHA-256 is the `J` the command carries, and that text holds its input on its first line,
  so neither the script nor its input can be swapped in transit without `bad-text`. What the
  pass should look at: the loader dot-sources the text into its own scope, so the trap and the
  closing step hold for it; the input is base64url (no quote can reach the text); `reads`
  writes nothing; `reviewread` writes only inside `rv-<N>` and starts git.exe (found on the
  Path, every `GIT_` variable removed, the sh table's switches) and `fsutil.exe` (from the
  system folder) through `ProcessStartInfo` with no shell, each word quoted by the launcher's
  quoting rule; an exec killed from outside runs no finally, so `cli-<N>` or `rv-<N>` can be
  left (see open points).
- Item 2, launch construction: the app builds the run mode's cmd.exe path from the record's
  SystemRoot and builds `line` only through `windowsProgramStart`, whose refused characters
  stand; the helper takes `line` only when `argv` is cmd.exe under its own SystemRoot. The Git
  Bash CLI refusal is unchanged.
- Item 3, the launch environment: a Windows run sends an empty `env`, so the host account's
  own variables reach the started program. `cliread` sets one variable, whose name is held to
  `CONFIG_VAR_RE`, to a private folder of its own for the helper it starts, and removes it.
- Item 7, streams through an outer shell: `files` reads standard input only as base64 lines
  and checks the decoded length before writing; `run` and `cliread` send their request line
  through the launcher's form table. What the pass should look at: on Windows the run mode's
  words are taken anywhere in a line of its standard error, and the started program's own
  standard error is copied there (at most 64 KiB), so a program that prints the marker can
  make a run read as "the session helper started nothing there: <its words, at most 300
  characters>". On macOS and Linux the same holds at the start of a line. It can end a run as
  failed and put its words in that message; it starts nothing.
- Item 1, the second fix round: the session folder given to `reads` is the config's, with its
  trailing backslashes dropped; a share path goes to the script as typed, and the script
  treats any folder that is not a drive path as no folder (`$w` empty), so a share project
  gets no cwd or checkout read and its project hooks are not carried. A project under a drive
  root reads as `mode` (it inherits Authenticated Users Modify), which is the sh table's rule
  ported, and fails closed: a hook is skipped, never trusted. Open point 12.

### Sentences added or reworded (S5)

- Reworded by the table, for a Windows tab whose launch reads settings files there (Claude
  Code's), was "<name>'s launch needs the session helper to read its settings files on the
  machine and write the session's own files there, which it does not do on a Windows machine
  in this preview", now: "<name>'s launch needs the session helper to read its settings files
  on the machine, which it does not do on a Windows machine in this preview".
- Now reached by a launch that only writes the session's files, on a record with no local
  folder (the sentence itself is L6's): "<name>'s launch names files in the session helper's
  folder on <host>, and its record does not keep where that folder is (its local application
  data folder); press Check on its card".
- New in a review's read: "the change was not read on <machine>: <reason>".
- New in a review's run: "nothing was started on <machine>: <reason>".
- In the log only, a Windows model-list read that failed: "the session helper's run mode gave
  no result line (exit <code>)", "it did not answer in time", "it exited <code>".
- Unchanged: the Git Bash refusal's two sentences (`ROUTE_WHY.windowsGitBashCli`,
  `HELPER_ONLY_STEP.windowsGitBashCli`).
- Fix round. No longer reached in this build (the table has both scripts): the two "needs the
  session helper to read its settings files" sentences above. A Claude Code tab on a Windows
  record with no local folder now says the local-folder sentence above, with "press Check on
  the Machines page, then Restart" as its step for a marked or helper-only tab.
- Fix round, new refusal words: "the script did not arrive whole there" (`bad-text`); in a
  review's read, "the session's folder on <machine> is reached through a link or a junction;
  set the folder it leads to in the session config", "how many names <file> has could not be
  read, so it is not sent", "<file> could not be opened"; in a host read, "the session folder
  is not an absolute path the host can be given" now also for a folder that is neither a drive
  path nor a share path, and "its path names a file Windows reads as another" for a read's name.
- Fix round, in the log only: "the reviewing CLI's version there was not read (<why>); a
  review there is refused until a Check reads it", and "another read of it there is under
  way" as a CLI read's reason.
- Second fix round: no new sentence and no new refusal. The log line of a refused `field`
  now ends "(L8 part 2)" where it ended "(L8.2)".

### Open points

1. Fix round: `reviewread` is built, but reviews on Windows stay refused by the proof record
   (`REMOTE_REVIEW_PROVEN` has no Windows row) until lane L7's probes prove one there; and a
   Windows record keeps no `git`, so the review tool refuses a working-tree or range review
   before any read until the Windows probe reads git's path (L5's, new entries only).
2. Fix round: `reads` is built. An exec killed from outside runs no finally, so `cli-<N>`
   or `rv-<N>` can be left in the device folder; no Windows sweep removes them yet.
3. `field` waits for a helper step: the helper's field mode reads HOME, which a Windows logon
   may not set. No plan step names it, so its table entry says "L8 part 2" and part 2 picks
   it up (second fix round, NIT 3).
4. The Windows Check reads the reviewing CLI's version and model list (fix round, MINOR 4),
   but not Claude Code's version.
5. The Windows CLI read waits up to 30 s, the run mode's floor; the sh read's `timeout 15`
   has no equal there.
6. The Windows `files` script reports `sessions\` failures with the session folder's words
   ("the session's folder could not be made there", "the session's folder there is not a
   private folder of yours"), not the sh table's sessions-folder words, for the budget.
7. Lifting the Git Bash CLI refusal needs the helper to run the post-connect command and then
   start the CLI itself: a helper step of its own.
8. Step L8.2's check on the windows-x64 leg is lane L7's (`tests/live/**`, steps L7.4 and
   L7.8); none is added here.
9. The app can meet the same moment the paste test met: a picture pasted right after a
   re-attach that ended one mid-way can be answered `busy` once. Giving the slot back in the
   same step as the partial file's removal needs partial names no later upload can take, a
   helper (L4) step.
10. `fsutil hardlink list` is proven on the CI legs, whose account is an administrator; a
   standard account's run of it is not proven there (a count that does not read refuses the
   file, `file-links-unread`).
11. The real-PowerShell test makes its device folder in the runner's local application data
   folder and checks nothing about a folder that is not private (no access list is changed).
12. Second fix round (NIT 1): project hooks on Windows are carried only for a project the
    account alone can write. A project under a drive root (`C:\work\proj`) inherits
    Authenticated Users Modify and reads as `mode`, so its hooks are skipped; a share path
    reads no cwd or checkout file at all. Handed to lane L7 part 2b (an E-scenario's project
    under the runner's work folder may read as `mode`) and to lane L9 (a known-issues entry
    if it ships this way).
