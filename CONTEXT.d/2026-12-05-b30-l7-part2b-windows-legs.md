## 2026-12-05 -- beta.30 lane L7 part 2b: the Windows legs' rounds through the app's own code

Plan 2.1.3-beta.30 (approved v1), steps L7.4, L7.5.2, L7.5.3, L7.8 and L7.9 (aicc_planning#492,
#519, #530), and lane L8 part 1's share-path hand-off. Tests and CI only: no file under src/ or
helper/ changed. Built in the order E, A, C, then (the fix round of the independent review)
B and D's E10; L7.6 is not built (below).

### What each leg runs

- `remote-helper-e2e-windows` (input `remote_helper_e2e`, dispatch-only), against the runner's
  own sshd on localhost, 120 minutes at most (the reason is beside `timeout-minutes` in ci.yml).
- tests/live/remote-windows-host.live.ts drives the app's own remote-helper code under Node
  (RemoteMachines prepare/add/check/remove, routeSshTab, RemoteHelperPty, listKept) over real
  ssh with the job's helper build. One round per outer ssh shell: the file switches
  HKLM\SOFTWARE\OpenSSH DefaultShell before each round and puts the value it found back.
- tests/live/remote-restart.live.ts in its Windows shape (step L7.5.2): its CLI is a .cmd
  wrapper of real Claude Code 2.1.332 that logs each start; the CLI is found under the holder
  by its parent process; the model stand-in's address is the account's own variable, which
  the check forwards to the stand-in's port. Then fact F11: the second real CLI's version and
  first screen through the helper, by its absolute path.
- The same check again with Git for Windows hidden (fact F10, its own run, last): a step
  renames the Git folder, the check starts real Claude Code once and records what it does,
  and a step that always runs puts Git back.
- tests/live/remote-password.live.ts on windows-x64 (E10, step L7.9): the set-up's
  password-only port, the app's Windows helper as the askpass program, a key with a
  passphrase made by tests/live/windows-passphrase-key.mjs, and a saved password for the
  non-ASCII-name and the space-name accounts.
- On windows-arm64 also: the x64 helper built on Windows on Arm and its gate (PE machine
  0x8664, version and self-test exit 0 under emulation), and the live file's x64 Node round.
- The Windows unit parts (input `windows_tests`) run the share rows of
  tests/unit/remote-helper/windows-scripts-real-ps.test.ts (HOST QUARANTINE).

### The matrix: leg x shell x account x scenario

The standard account, one round per outer shell. P: passed in run 47622189604 (head
b7d1ef0de), which set no fault; the live file is the same at the lane's final tip. M: a fault
set on purpose went red where it should, in a mutation run (named below). O: open (below).

| Scenario | x64 cmd.exe | x64 Windows PowerShell | x64 PowerShell 7 | x64 Git Bash | arm64 cmd.exe | arm64 Windows PowerShell |
|---|---|---|---|---|---|---|
| E1 Add and Check | P | P | P | P | P | P |
| E5 the post-connect wrapper, its control first | P, M | P, M | P, M | P, M | P, M | P, M |
| E6 a partner terminal | P | P | P | P | P | P |
| E2 and E3 a CLI tab, its link dropped and back | P | P | P | P | P | P |
| E4 and E12 kept through a quit, then ended there | P, M | P | P | P | P, M | P |
| E8 status line and hook event | P | P | P | P | P | P |
| E8 plan C11's names | P | P | P | P | P | P |
| E8 a tool call | O | O | O | O | O | O |
| E11 scrollback, bundled console (200 of 200 lines) | P | P | P | P | P | P |
| a project folder: in the profile, at a drive root | P | P | P | P | P | P |
| E7 Remove | P | P | P | P | P | P |

Other accounts and checks. P: passed in run 47622189604. P2: passed in run 47624484088 (head
1798131f0), after the fix it names. F: the run on the lane's final tip, whose result is in
the lane's return. O: open (below).

| Leg | Account or check | Scenarios | Result |
|---|---|---|---|
| windows-x64 | the runner's own administrator account, cmd.exe | E1 (its Check now asserted), E2, E7 | P |
| windows-x64 | a name with a letter outside ASCII, cmd.exe | E1, E2, E7 | P |
| windows-x64 | a name with a space, cmd.exe | E1, E2, E7 | P |
| windows-x64 | an ASCII name, its profile folder outside ASCII, cmd.exe | E1, E2, E7 | P |
| windows-arm64 | x64 Node as the app side, the standard account | E1, E2, E7 | P (6 of 6) |
| windows-arm64 | the x64 helper under emulation | version, self-test | P (0x8664, both exit 0) |
| both | the restart check, the standard account, real Claude Code | E9: Add and Check; a kept tab whose turn reaches the model and whose hook events name its conversation; End and Remove | P |
| both | the same | E9: Restart resumed by id; a replaceKept start | P2 (5 of 6 on each leg; the sixth is F11) |
| windows-x64 | the same | F11: the second real CLI's version | P |
| both | the same | F11: its first screen (on windows-arm64 a reading, fact F12) | O |
| windows-x64 | Git for Windows hidden, the standard account | F10 | P (3 of 3); a product finding below |
| windows-x64 | the password check: by password; a wrong password; a typed password; a key with a passphrase; the non-ASCII-name and space-name accounts by a saved password; Remove | E10 | P (10 of 11) |
| windows-x64 | the same | E10: a name whose host key is not known | F (in 47624484088 refused with "Host key verification failed", exit 255, but the check's own password source refused the alias, so nothing was observed; fixed after it) |

The administrator account's Check was not proved before this fix round: the builder's accounts
step skipped that account, so its Check found no CLI and the test did not assert it.

### Runs

- 47613067048, head 6a2c16c63 (the builder's tip): windows-x64 31 of 31, windows-arm64 15 of
  15, the x64 Node round 6 of 6; the gate read PE machine 0x8664, and the x64 helper's version
  and self-test exited 0 under emulation.
- 47617824338, head f6c0e74b1: the fix round's first mutation run, red on purpose.
  - child-not-holder (E12, cmd.exe, both legs) went red at the tab-ended text: the tab never
    read "is over" while the holder ran on.
  - link-tried (E12) passed and was taken out: killing the tab's link as the holder goes is
    not a fault. The first try reads the holder gone, a final error, and breaks before the
    retry's log line (src/main/remote-helper/session.ts:1210 and 2177-2182).
  - bundled-as-system (E11) passed: a machine-wide OpenConsole count found one under the
    system console too. E11 now reads OpenConsole in the tree of the tab's own holder.
  - Test faults it found, each fixed with a unit row shown red without its fix: E5's control
    ran `rem` first, which comments out the rest of the line, so its cmd.exe had ended
    before the read; the restart and password checks asked a Windows leg for an rc file; a
    `#!` line in windows-passphrase-key.mjs did not load under the Windows runners' CRLF
    checkout; the password check imported machines.ts twice; the tool relay's line went
    through the text writer, which puts a byte order mark first under a UTF-8 console.
- 47619818077, head 788bfb1ce: the second mutation run, red on purpose.
  - wrapper-keeps-variable went red in every round at E5's read-back of the shell after
    the command, after E5's control found its cmd.exe by the word (windows-x64: all four
    shells; windows-arm64: cmd.exe and Windows PowerShell).
  - Test faults it found: the restart and password checks' configs named no remote OS, so
    Add offered them the POSIX helpers only (plan C12); E11's record path had lost its
    backslashes. Both fixed; the first is pinned in the job test.
- 47622189604, head b7d1ef0de: no fault set. The live file: windows-x64 39 of 43,
  windows-arm64 19 of 21, each failure E8's tool call. The restart check: 3 of 6 on each leg;
  F10: 3 of 3; the password check: 10 of 11; the x64 Node round 6 of 6.
  - E11: under the bundled console the holder's tree held aicc-helper.exe, openconsole.exe and
    the CLI; under the system console, conhost.exe in its place and no OpenConsole. Both kept
    200 of 200 lines. The bundled-as-system fault runs the bundled case as the system case
    does, so it meets the system case's count, 0, and E11's assertion of more than 0.
  - Test faults it found, two fixed and pinned in the job test (each pin shown red without
    its fix): on a Windows leg the resumed launch's id is on the .cmd CLI's exact line, not
    in argv; `localhost` reaches ::1 first there, where the set-up's sshd does not listen,
    so the unknown-key case names an alias of the machine's address whose host key alias is
    on no known_hosts line. The replaceKept test failed after the first, with no CLI under
    the new holder yet. The third, F11's tab given none of its config's own options, is
    open (below).
- 47624484088, head 1798131f0: no fault set. The live file as in 47622189604 (windows-x64
  39 of 43, windows-arm64 19 of 21, each failure E8's tool call); the restart check 5 of 6
  on each leg (F11 open); F10 3 of 3; the x64 Node round 6 of 6; the password check 10 of
  11, the unknown-key case now refused by its host key as it should be, but the check's
  own password source did not take the alias's name, so the askpass observed nothing. That
  test fault is fixed after it and pinned in the job test, the pin shown red without it.
- The run on the lane's final tip: its result is in the lane's return.

### What is not proved, and why

The runner cannot run it:

- F11 on windows-arm64. Part 1's F12 (2026-12-05-b30-l7-ci-legs.md) shows that Claude Code
  2.1.332 installs and answers on both images, and says nothing of the second real CLI on
  Windows on Arm. Its version and first screen there are readings, not assertions.
- E10 on windows-arm64: the plan runs it on windows-x64 only.

Not built:

- L7.6: tests/e2e/remote-app-machine.spec.ts ported to Windows (its process and folder reads
  are ps and sudo based), Playwright's Electron steps and `npm run build` in the Windows job.
  Left for size and run time: the job is at 120 minutes already.
- E8 for real Windows CLI tabs after L8.2: E8 runs on the fake CLI only. (E9 runs with real
  Claude Code in the restart check.)

Open:

- E8's tool call: in runs 47617824338, 47619818077 and 47622189604 the relay started as
  Claude Code starts it (the session's mcp.json, no shell) got no answer within 30 s, in
  every round of both legs, and exited 0 when its input ended. In 47622189604 the app's side
  was never handed the stream (none served for the tab, and no tool-stream log line), while
  the status line, the hook event and plan C11's names of the same tab all reached it. The
  Linux and macOS legs pass the same call. Not yet shown to be a product fault or a test
  fault; the reading is kept for the lane that owns the helper.
- F11's first screen on windows-x64: the launch refuses a tab given none of its config's own
  options, and giving them in the restart check names a launch symbol that moves that file's
  WP1 predicates (P13 to P07 and P13). The WP1 manifest and ledger are not this lane's to
  change, so the fix waits for their owner; until then the test fails on that leg.
- E11 under the system console: a reading (kept lines, the holder tree's console), not an
  assertion.
- A project at a drive root: read as `mode` (L8 part 1 NIT 1). Its `.claude/settings.json`
  and `.claude/settings.local.json` were skipped with that reason on every round, while the
  one in the profile was read.

### The mutation switch

`MUTANTS` in tests/live/remote-windows-host.live.ts names each fault as `<fault>@<round>`. It is
empty except in a mutation run's own commit (f6c0e74b1 and 788bfb1ce here), each undone by
the next commit.

### Product findings

- F10 (run 47622189604, Git for Windows hidden): real Claude Code 2.1.332 starts through the
  helper and a turn reaches the model, but its screen reads "SessionStart:startup hook failed"
  and "UserPromptSubmit hook failed", each with "ParserError". The session's hook commands are
  written as a quoted program path followed by its arguments, which bash runs and which
  PowerShell does not parse as a command. Reported, not fixed here.

### ADR-009 notes for #320

- Tests and CI only. No IPC, preload, MCP, PTY argv, credential or updater code is touched.
- What the job changes on the runner, and how it is put back:
  - The live file switches OpenSSH's DefaultShell (HKLM) and puts the value it found back.
  - The live file, the restart check and the password check's unknown-key case write the
    runner account's own ssh config (one throwaway key, or one alias), and put back what was
    there.
  - The passphrase step adds one public key to the standard throwaway account's key file in
    the machine's ssh data folder, and an alias to the runner account's ssh config. Its
    passphrase is random for the run, masked in the log, kept in the set-up's secrets
    folder (the runner account and SYSTEM only), and never in an argument.
  - The password check hands each password to the app's askpass server, never in an
    argument, a log or a reading.
  - The F10 steps rename the Git for Windows folder and a step that always runs puts it back.
  - The accounts step now gives the administrator account the fake CLI's folder and the model
    stand-in's variable, as it gives the throwaway accounts.
- The restart check's forwarder listens on loopback only and connects to the stand-in on
  loopback.
- Every live file refuses a host other than the runner's own (checkTarget).
- The share rows read only the test's own temporary folder through the runner's
  administrative share of its drive.
