## 2026-12-05 -- beta.30 lane L7 part 2b: the Windows legs' rounds through the app's own code

Plan 2.1.3-beta.30 (approved v1), steps L7.4, L7.5.2, L7.5.3, L7.8 and L7.9 (aicc_planning#492,
#519, #530), and lane L8 part 1's share-path hand-off. Built in the order E, A, C, then (the fix
round of the independent review) B and D's E10. The second fix round (2026-12-06) answered the
recheck: E8's tool call, fact F10's product finding (two files under src/main/hooks; nothing
under helper/), fact F11, and the minor findings. The third fix round (2026-12-06) answered
the second recheck on the orchestrator's decisions: the second CLI's remote launch on a
Windows host, fixed as lane L6's step L6.3 (the MAJOR, fact F11), and F10's screen read once
its Stop hook has run (the NIT). L7.6 moved to its own part (below).

### What each leg runs

- `remote-helper-e2e-windows` (input `remote_helper_e2e`, dispatch-only), against the runner's
  own sshd on localhost, 60 minutes at most; its whole jobs took 8 to 16 minutes when this
  part was written, and up to 17 min 27 s once part 2e's app check joined windows-x64 (the
  runs are named beside `timeout-minutes` in ci.yml).
- tests/live/remote-windows-host.live.ts drives the app's own remote-helper code under Node
  (RemoteMachines prepare/add/check/remove, routeSshTab, RemoteHelperPty, listKept) over real
  ssh with the job's helper build. One round per outer ssh shell: the file switches
  HKLM\SOFTWARE\OpenSSH DefaultShell before each round and puts the value it found back.
  E8's tool call runs its exchange beside the app's side (onHostAsync), and the file records
  what each of the tab's connections to its holder acked and was sent, timed against the call.
- tests/live/remote-restart.live.ts in its Windows shape (step L7.5.2): its CLI is a .cmd
  wrapper of real Claude Code 2.1.332 that logs each start; the CLI is found under the holder
  by its parent process; the model stand-in's address is the account's own variable, which
  the check forwards to the stand-in's port. Then fact F11: the second real CLI's version,
  read before its launch, and its launch through the helper with its config's own options:
  on windows-x64 asserted (the launch made, its hook entry the helper's drive path from the
  drive letter, its first screen drawn and the CLI still running), on windows-arm64 the same
  as a reading.
- The same check again with Git for Windows hidden (fact F10, its own run, last, on
  windows-x64): a step renames the Git folder; real Claude Code starts once, takes a turn,
  and must show no "hook failed" and no ParserError once its Stop hook has run (its event
  at the app, else 15 s; then no longer shown running, at most 15 s), and a hook event must
  name its conversation; a step that always runs puts Git back.
- tests/live/remote-password.live.ts on windows-x64 (E10, step L7.9): the set-up's
  password-only port, the app's Windows helper as the askpass program, a key with a
  passphrase made by tests/live/windows-passphrase-key.mjs, and a saved password for the
  non-ASCII-name and the space-name accounts.
- On windows-arm64 also: the x64 helper built on Windows on Arm and its gate (PE machine
  0x8664, version and self-test exit 0 under emulation), and the live file's x64 Node round.
- The Windows unit parts (input `windows_tests`) run the share rows and the F10 real-shell
  rows of tests/unit/remote-helper/windows-scripts-real-ps.test.ts (HOST QUARANTINE).

### The matrix: leg x shell x account x scenario

The standard account, one round per outer shell. P: passed in run 47639921070 (head
3d87d9f60), the lane's final run, which set no fault; the code it ran is the lane's final
tip's. M: a fault set on purpose went red where it should, in a mutation run (named below).

| Scenario | x64 cmd.exe | x64 Windows PowerShell | x64 PowerShell 7 | x64 Git Bash | arm64 cmd.exe | arm64 Windows PowerShell |
|---|---|---|---|---|---|---|
| E1 Add and Check | P | P | P | P | P | P |
| E5 the post-connect wrapper, its control first | P, M | P, M | P, M | P, M | P, M | P, M |
| E6 a partner terminal | P | P | P | P | P | P |
| E2 and E3 a CLI tab, its link dropped and back | P | P | P | P | P | P |
| E4 and E12 kept through a quit, then ended there | P, M | P | P | P | P, M | P |
| E8 the status line | P | P | P, M | P | P | P |
| E8 the hook event | P | P | P | P, M | P | P |
| E8 plan C11's names | P | P, M | P | P | P | P, M |
| E8 a tool call | P | P | P | P | P | P |
| E11 scrollback, bundled console (200 of 200 lines) | P, M | P | P | P | P, M | P |
| a project folder: in the profile, at a drive root | P | P | P | P | P | P |
| E7 Remove | P | P | P | P | P | P |

Other accounts and checks, all in run 47639921070.

| Leg | Account or check | Scenarios | Result |
|---|---|---|---|
| windows-x64 | the runner's own administrator account, cmd.exe | E1 (its Check asserted), E2, E7 | P |
| windows-x64 | a name with a letter outside ASCII, cmd.exe | E1, E2, E7 | P |
| windows-x64 | a name with a space, cmd.exe | E1, E2, E7 | P |
| windows-x64 | an ASCII name, its profile folder outside ASCII, cmd.exe | E1, E2, E7 | P |
| windows-arm64 | x64 Node as the app side, the standard account | E1, E2, E7 | P (6 of 6) |
| windows-arm64 | the x64 helper under emulation | version, self-test | P (0x8664, both exit 0) |
| both | the restart check, the standard account, real Claude Code | E9: Add and Check; a kept tab whose turn reaches the model and whose hook events name its conversation; Restart resumed by id; a replaceKept start; End and Remove | P (6 of 6 on each leg; F11 among them, asserted on windows-x64, a reading on windows-arm64) |
| both | the same | F11: the second real CLI's version, 0.157.1, read before its launch | P |
| windows-x64 | the same | F11: its launch through the helper, its hook entry the helper's drive path from the drive letter, its first screen (the CLI's own sign-in choices) with the CLI still running | P; red first (below) |
| windows-arm64 | the same | F11: its launch, as on windows-x64 | a reading: the launch made, the same hook form, the same first screen, the CLI still running |
| windows-x64 | Git for Windows hidden, the standard account | F10: a turn, no hook failure once its Stop hook has run, its conversation named | P (3 of 3); red first, M (below) |
| windows-x64 | the password check: by password; a wrong password; a typed password; a key with a passphrase; a name whose host key is not known; the non-ASCII-name and space-name accounts by a saved password; Remove | E10 | P (11 of 11); the saved passwords M |
| windows-2025, windows-11-arm | the F10 real-shell rows: Windows PowerShell, PowerShell 7 and Git Bash each run the hook and status commands; the call operator's control | unit | P (4 of 4 on each); red first (below) |

### Runs

Each run dispatched ci.yml with `remote_helper_e2e` and `windows_tests` on the lane branch.

- 47613067048, head 6a2c16c63 (the builder's tip): windows-x64 31 of 31, windows-arm64 15 of
  15, the x64 Node round 6 of 6; the gate read PE machine 0x8664, and the x64 helper's version
  and self-test exited 0 under emulation. Jobs: 8 min 45 s (x64), 12 min 5 s (arm64).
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
  F10: 3 of 3 (a recorded screen then, which showed the ParserError); the password check:
  10 of 11; the x64 Node round 6 of 6.
  - E11: under the bundled console the holder's tree held aicc-helper.exe, openconsole.exe and
    the CLI; under the system console, conhost.exe in its place and no OpenConsole. Both kept
    200 of 200 lines.
  - Test faults it found, two fixed and pinned in the job test (each pin shown red without
    its fix): on a Windows leg the resumed launch's id is on the .cmd CLI's exact line, not
    in argv; `localhost` reaches ::1 first there, where the set-up's sshd does not listen,
    so the unknown-key case names an alias of the machine's address whose host key alias is
    on no known_hosts line. The third, F11's tab given none of its config's own options, was
    left open then and is answered in the second fix round.
- 47624484088, head 1798131f0: no fault set. The live file as in 47622189604; the restart
  check 5 of 6 on each leg (F11); F10 3 of 3; the x64 Node round 6 of 6; the password check
  10 of 11: the unknown-key case was refused by its host key as it should be, but the
  check's own password source did not take the alias's name, so the askpass observed
  nothing. That test fault is fixed after it and pinned in the job test.
- 47626235469, head bf07e0741: the first fix round's final run, no fault set. The live file:
  windows-x64 39 of 43, windows-arm64 19 of 21, each failure E8's tool call; the restart
  check 5 of 6 on each leg (F11); the password check 11 of 11, the unknown-key case among
  them; F10 3 of 3; the x64 Node round 6 of 6. Jobs: 15 min 42 s (x64), 15 min 28 s (arm64).
- 47631026768, head 787ab76f9: the second fix round's mutation run, which also carried the
  F10 red-first rows and E8's diagnosis. Every red was expected:
  - the live file: windows-x64 38 of 43 (the four faults there and E8's tool call on
    cmd.exe), windows-arm64 18 of 21 (the two faults there and E8's tool call on cmd.exe);
  - the restart check 5 of 6 on windows-x64: F11 thrown at its launch (below), with the
    version read first; on windows-arm64 6 of 6, F11 a reading;
  - the password check 10 of 11 (its fault); F10 2 of 3: its new assertion red on the
    screen's "SessionStart:startup hook failed", "UserPromptSubmit hook failed" and "Stop
    hook failed", each a ParserError, and no hook event named the conversation;
  - the Windows unit parts: the F10 pins, and on both images the real-shell rows, red under
    Windows PowerShell with "Unexpected token 'hook' in expression or statement" (and
    'status'); Git Bash and the call operator's control passed.
  Jobs: 15 min 31 s (x64), 15 min 38 s (arm64), E8's 40 s exchanges held in-line.
- 47633141639, head d98484ba3: the fixes, no fault set. Every Windows e2e count green: the
  live file 43 of 43 (x64) and 21 of 21 (arm64), the restart check 6 of 6 on each, F10 3 of
  3, the password check 11 of 11, the x64 Node round 6 of 6. Test part 4 of 4 on
  windows-2025 failed after its four F10 real-shell rows had passed: the file's own clean-up
  met EPERM on its temporary folder (the copy of Node the shells ran was not yet let go
  of). Fixed in the next commit (the clean-up tries again); no job was re-run.
- 47634549507, head f7d790bf9: the second fix round's final run, no fault set, every job
  green at its first attempt (23 of 23 that ran). The live file: windows-x64 43 of 43,
  windows-arm64 21 of 21, E8's tool call answered in all six rounds (mcp.open 335 to 756 ms
  into the call); the restart check 6 of 6 on each leg (F11 then passed on its launch's own
  refusal, a named reading the second recheck sent back as the MAJOR; the version 0.157.1
  read on both); F10 3 of 3 (a turn, no hook failure, its conversation named, though its
  screen was read while the Stop hook still ran: the NIT); the password check 11 of 11; the
  x64 Node round 6 of 6. The Windows unit parts: all four green on both images, the
  real-shell file 21 of 21 on each. Jobs: 12 min 32 s (x64), 14 min 25 s (arm64).
- 47638561347, head ee8bf1c5e: the third fix round's mutation run, its one fault
  `stop-hook-git-bash-form` set; 22 of 23 jobs green, the one red exactly where set: F10 on
  windows-x64, 2 of 3, its screen read after the Stop hook had run showing "Stop hook
  failed" and PowerShell's ParserError ("Unexpected token 'hook' in expression or
  statement"), the hook kinds at the app SessionStart and UserPromptSubmit only (no Stop
  event, as a failed Stop hook sends none). Everything else passed: the live file 43 of 43
  (x64) and 21 of 21 (arm64), the restart check 6 of 6 on each leg with F11's launch made on
  both (asserted on windows-x64), the password check 11 of 11, the x64 Node round 6 of 6,
  the Windows unit parts. Jobs: 13 min 22 s (x64), 11 min 50 s (arm64).
- 47639921070, head 3d87d9f60: the lane's final run, no fault set. Every job green at its
  first attempt (23 of 23 that ran). The live file: windows-x64 43 of 43, windows-arm64 21 of 21;
  the restart check 6 of 6 on each leg, F11 asserted on windows-x64 (the launch made, its
  hook entry `C:/Users/<account>/AppData/Local/aicc/<device>/helper/<folder>/aicc-helper.exe
  hook` from the drive letter, its first screen the CLI's own sign-in choices, the CLI still
  running) and the same as the reading on windows-arm64, the version 0.157.1 read on both;
  F10 3 of 3, its Stop hook's event at the app (the kinds SessionStart, UserPromptSubmit and
  Stop) and its screen read once that hook was no longer shown running, with no hook
  failure; the password check 11 of 11; the x64 Node round 6 of 6. The Windows unit parts:
  all four green on both images, the real-shell file's 21 rows among them. Jobs: 12 min 35 s
  (x64), 14 min 58 s (arm64). The commit after it changes this fragment only.

### The diagnosis of E8's tool call (the recheck's BLOCKER 0)

A test fault, not the product's. Run 47631026768, both legs, the cmd.exe round: the tab's
connection acked mcp (with hooks and status); the relay got no fixed "updating" answer, so
the holder had not kept the stream away; and mcp.open, the call and mcp.close reached the
app's side 1 to 2 ms after the 40 s exchange had ended, whose answer then met "not-found: no
tool stream of this connection has that number". The check ran the exchange with spawnSync,
which held its own process, where the app's side of the tab runs, for the whole exchange.
With the exchange beside it, run 47633141639 read mcp.open 310 to 751 ms into the call in
all six rounds and each call answered "served for <tab> as claude: first". No helper change.

### What is not proved, and why

Plan scope (the plan does not ask for it):

- E10 on windows-arm64: the plan runs it on windows-x64 only.
- E8 on real Windows CLI tabs: E8 runs on the fake CLI; E9 runs real Claude Code.

Moved by the orchestrator:

- L7.6 (tests/e2e/remote-app-machine.spec.ts ported to Windows, Playwright's Electron steps
  and `npm run build` in the Windows job) moved to its own part, L7 part 2e, by the
  orchestrator's decision. The reason this fragment first gave, "the job is at 120 minutes
  already", was false: 120 was the job's ceiling, not its run time, and no Windows job of this
  lane has taken more than 16 minutes (the runs above).

The runner cannot run it:

- The second CLI's hooks on a Windows host running live: its first screen is its own sign-in,
  before any conversation (its SessionStart comes with a conversation's first turn), and the
  runner has no account for it. What is proved: its launch through the helper with the hook
  entries (F11, both legs), the hook command's form running in Windows PowerShell,
  PowerShell 7 and Git Bash (the F10 real-shell unit rows), and that form's hooks running
  in PowerShell under real Claude Code (F10). That the CLI runs a hook command in PowerShell
  on Windows is the app's recorded finding (src/main/providers/codex/hooks.ts, its P3.10
  probe of 0.153.4 and 0.155.1), not re-measured for 0.157.1.

F11 on windows-arm64 is a reading by plan (fact F12), and in runs 47638561347 and 47639921070 it
read the launch made and its first screen drawn, as on windows-x64.

Open:

- The second CLI on a Windows host whose helper path holds a character outside letters,
  digits and `._/:-` (a space or a letter outside ASCII in the profile or local folder): the
  hook command single-quotes those runs, so its TOML value is a basic string with double
  quotes, and a launch through the npm shim (cmd.exe's exact line) is refused with that
  line's sentence; an .exe takes it. A quote mark or a bracket there: refused with its own
  sentence (PowerShell would not read the only form). Both pinned by unit rows. A TOML
  multi-line literal string would carry the first case through cmd.exe, but it changes the
  local launch's shared TOML writer (providers/codex/hooks.ts) and the runner's account path
  is plain, so nothing here could prove it: left for its owner.
- tests/unit/remote-helper/remote-codex-paste.test.ts still gives that CLI's Windows launch
  POSIX stand-ins for the helper's path and store, saying the launch there stops at its
  hook command; it no longer does. That file is lane L8's (step L8.3), left to it.
- F10 for a profile folder holding a quote mark (or U+2018 to U+201B) or a bracket: the hook
  and status commands keep their Git Bash form, which PowerShell cannot read; no form both
  shells read alike exists without a double quote. On a machine without Git for Windows such
  an account's hooks still fail. The unit pins name it.
- F10 with Git hidden runs on windows-x64 only (the job's choice; the plan names no leg).
- E11 under the system console: a reading (kept lines, the holder tree's console), not an
  assertion.
- A project at a drive root: read as `mode` (L8 part 1 NIT 1). Its `.claude/settings.json`
  and `.claude/settings.local.json` were skipped with that reason on every round, while the
  one in the profile was read.

### The mutation switches, and what each check was shown to do

`MUTANTS` in tests/live/remote-windows-host.live.ts and tests/live/remote-password.live.ts
names each fault as `<fault>@<round or account>`. Each is empty except in a mutation run's own
commit (f6c0e74b1, 788bfb1ce and 787ab76f9), each undone by the next commit (493a465e1 for
the last, whose tree is the one before 787ab76f9). The second fix round's faults (the
recheck's MINOR 5), all red in run 47631026768 exactly where set:

| Check | Fault | Where | Red with |
|---|---|---|---|
| E11 bundled console | bundled-as-system | cmd.exe, both legs | "OpenConsole runs there under the bundled console: expected 0 to be greater than 0" |
| E8 status line | status-keep-cut: the model's name cut from the keep-list | PowerShell 7, x64 | the line's model was its id, not "E2E Model 1" |
| E8 hook event | hook-keeps-prompt: the prompt kept | Git Bash, x64 | the event carried "prompt" |
| E8 plan C11's names | c11-name-emptied: TEMP set empty | Windows PowerShell, both legs | names unset or empty: ['TEMP'] |
| E10 saved passwords | other-account-password: the other account's password released | the non-ASCII-name account | Add refused: "it did not take the saved password of its config"; the space-name account passed |

The third fix round added `MUTANTS` to tests/live/remote-restart.live.ts, a fault by its
name, set only in ee8bf1c5e and undone by 3d87d9f60 (whose tree is the one before
ee8bf1c5e). Red in run 47638561347 exactly where set:

| Check | Fault | Where | Red with |
|---|---|---|---|
| F10 the Stop hook alone, read once it has run | stop-hook-git-bash-form: the session's Stop hook written in Git Bash's one-word form | F10's run, windows-x64 | "Stop hook failed", ParserError "Unexpected token 'hook' in expression or statement"; no Stop event at the app |

The new checks that are not mutation rows were shown red before their fix: the F10 unit
pins (8 of 41 on the writer before it), the real-shell rows and the live F10 assertion (run
47631026768), E8's tool call (every Windows run before 47633141639), and F11's launch on
windows-x64 (run 47631026768, thrown at the launch's refusal). The third fix round's: the
second CLI's Windows launch pins (commit ec4bf7eb3: 4 failed and 43 passed in its launch
test, each at the refusal, before the fix in 900fb25cc; 47 of 47 after), and the job
test's new pins (3 failed and 135 passed against the earlier live file; 138 of 138 with
it).

### Product findings

- F10, fixed in this lane (commit 2b90f10b6): with Git for Windows hidden, Claude Code runs
  hook and status commands in PowerShell, and the session's commands began with a quoted
  path, which PowerShell reads as an expression. src/main/hooks/helper-hook-commands.ts now
  writes each path for the Git Bash launcher from its drive letter, forward slashes, with
  only its runs of characters outside letters, digits and `._/:-` single-quoted where they
  are, so both shells read the same words; the start-up sweep (boot-cleanup.ts) takes both
  that form and the one earlier builds wrote. The local session's writer and a remote
  Windows session's settings share it. The /bin/sh form is unchanged.
- F11 (run 47631026768, both legs): the second real CLI's remote launch wrote its hook
  command for /bin/sh only, so a Windows host's drive path was refused: "the session
  helper's path on the host cannot be put in a hook command safely", before anything
  started there; its store variable took a POSIX path only. Fixed in this lane's third fix
  round as lane L6's step L6.3 (providers' remote launches: plan section 8, L1 then L6), on
  the orchestrator's decision, commit 900fb25cc. The launcher choice Claude Code's remote
  launch made (a drive path takes the `git-bash` form, which PowerShell reads alike) is now
  one rule in src/main/hooks/helper-hook-commands.ts (hostHookLauncher), which both remote
  launches ask: the second CLI's hook command is `<drive path> hook` from the drive letter
  there, and its store variable takes the drive path. That CLI runs a hook command in
  PowerShell on Windows (providers/codex/hooks.ts), so a helper path whose only form is Git
  Bash's (a quote mark or a bracket) is refused with a sentence saying so, never written to
  fail. POSIX launches are unchanged. Runs 47638561347 and 47639921070: the launch made and its
  first screen drawn on both legs.

### WP1

Giving F11's tab its config's options names a launch symbol (predicate P07), which moved
tests/live/remote-restart.live.ts and tests/unit/scripts/remote-helper-e2e-job.test.ts from
P13 to P07 and P13. With the orchestrator's word for this change only: the ledger's skeleton,
those two rows' evidence (disposition `added` kept: both files postdate the WP1 baseline),
the manifest written, and the check at the candidate phase passed; the gate and the
traceability tests passed 46 of 46.

The third fix round changed no ledger row and no manifest: every file it touched keeps its
predicates (the second CLI's launch test's new Windows record keeps its CLI's entry off a
line of its own, which predicate P08 would read; commit 83caaa05a). The gate and the
traceability tests: 46 of 46 first and last.

### ADR-009 notes for #320

- The hook and status commands' quoting (src/main/hooks/helper-hook-commands.ts) was the
  second fix round's one change outside tests and CI. Outside single quotes a word holds only `[A-Za-z0-9._/:-]`,
  and it starts with a drive letter; a quoted run holds no quote mark of either shell, so
  neither Git Bash nor PowerShell gives anything inside it a meaning; a path with a double
  quote or a control character is refused as before, and one with a quote mark or a bracket
  keeps the old Git Bash form. The start-up sweep's pattern takes the new form too, and
  removes a file only for one of the app's own session ids, as before.
- The third fix round (plan section 9, item 2: launch construction on a Windows host): the
  second CLI's remote launch now writes its hook command for a Windows host, and that
  command reaches PowerShell there through the CLI's own hook runner. It is the same
  writer and the same rule as Claude Code's remote hooks (hostHookLauncher,
  helperHookCommandFromEnv): the helper's own path from the machine's record, from its
  drive letter, its runs outside `[A-Za-z0-9._/:-]` single-quoted, no double quote and no
  control character; a path whose only form is Git Bash's is refused. It reaches the CLI as
  a `-c` TOML value through the unchanged writer (codexHookConfigArgs), and on a shim
  through core's unchanged cmd.exe line check, which still refuses `%`, `"` and control
  characters in any value. The store variable takes the record's drive path, refused when it
  is not one or holds a control character. No IPC, preload, MCP server, credential or
  updater code; the holder's argument list and exact line are built by core as before.
- No IPC, preload, MCP server, credential or updater code is touched. E8's connection
  readings add listeners in the test process only.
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
  - The accounts step gives the administrator account the fake CLI's folder and the model
    stand-in's variable, as it gives the throwaway accounts.
- The restart check's forwarder listens on loopback only and connects to the stand-in on
  loopback.
- Every live file refuses a host other than the runner's own (checkTarget).
- The share rows read only the test's own temporary folder through the runner's
  administrative share of its drive; the F10 real-shell rows run a copy of the job's Node
  in the test's own temporary folder.
