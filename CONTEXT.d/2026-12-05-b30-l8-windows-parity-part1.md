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
  carry `line` only when `argv` is exactly `<SystemRoot>\System32\cmd.exe`; any other program,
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
  its local folder. The route test shows such a tab built through `helperPtyOf`, which wires
  `onJobReading`. Mutants C1 to C4 turn 1, 1, 1 and 7 tests red.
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

### Notes for #320 (plan section 9; no attack pass at beta time)

- Item 1, Windows command construction: three new PowerShell texts (`run`, `cliread`,
  `files`), each pinned by SHA-256 in both forms, with values held to `RUN_TIMEOUT_RE`,
  `CONFIG_VAR_RE` and `WINDOWS_FILES_LAYOUT_RE`. `files` writes inside `sessions\<X>\` only:
  the names come from the layout pattern (no separator, no leading dot), a folder with a
  file's name stops it, and each file goes to a staging name first. Its two folder words are
  the session folder's for both levels (see open points).
- Item 2, launch construction: the run mode's `line` is taken only with cmd.exe from the
  record's SystemRoot, and the app builds it only through `windowsProgramStart`, whose
  refused characters stand. The Git Bash CLI refusal is unchanged.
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

### Open points

1. `reviewread` has no Windows script: the hardened working-tree read with a private git
   folder does not fit the 2,900-character budget, and a loader for a script that reads
   standard input is a plan change. Reviews on Windows stay refused, first by the proof
   record (`REMOTE_REVIEW_PROVEN` has no Windows row), then before ssh by the dispatcher.
2. `reads` has no Windows script (at least about 3,300 characters even simplified), so a
   Claude Code tab on a Windows machine keeps the usual path with the reworded sentence above.
3. `field` waits for a helper step: the helper's field mode reads HOME, which a Windows logon
   may not set.
4. The Windows Check reads CLI paths, never versions (plan line 1127), so the Windows
   model-list read is built and unit-tested but not reached until the probe reads a version
   (F12).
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
