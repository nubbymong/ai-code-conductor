## 2026-12-05 -- beta.30 lane L6: launches on a Windows machine through the session helper (steps L6.1 to L6.6 and L5's six hand-offs)

Premise: the beta.30 remote plan (planning #491, #492, #530, #519), approved v1 on the Agent
Canvas with every section 13 default standing. Lane L6 builds what a tab starts on a Windows
machine. Base: the beta.30 aggregate at 40ed31131 (beta.29 with L1, L7 part 1, L4, L2, L3, the
helper fix H1 and the whole of L5).

At the base, before any change: the typecheck, the WP1 legacy gate and the repo-wide guards
(337 files, 57 skipped as host-quarantined) were all green, so L5 and the helper fix H1 meet
cleanly.

L5's hand-off 6, its console-order mutant. L5 part 2's fragment says the mutant that swaps the
manifest's console-file order turns 4 tests red, with no run of it on record. Run again here on
the base: with `WINDOWS_CONSOLE_FILES` in `manifest.ts` swapped, 4 of the 34 tests of
`tests/unit/remote-helper/manifest.test.ts` fail (the rows in their fixed order, a Windows row
read with its two console files, each Windows row's files in WINDOWS_HELPER_FILES' order, and
the app's table against the packaging script's), and without it all 34 pass. The claim stands
as written; this is its run.

### What the lane built

- L6.1 A launch can ask for the holder's own environment on a Windows machine (`envBase: 'own'`,
  with up to 8 folders in front of Path, `pathFirst`), checked by the helper's rules. The tab
  starts in its folder by Windows' rules, names the helper, store and session folder in the
  Windows layout, sends no POSIX account names, no LANG and no Path, and refuses a variable
  with one of those names in any case.
- L6.2 An `.exe` starts by itself from its argument list; a `.cmd` or `.bat` (an npm shim)
  starts as cmd.exe from System32 under the record's SystemRoot, never ComSpec, with the exact
  line `"<cmd.exe>" /d /v:off /s /c ""<file>" "<arg>" ..."`. Characters cmd.exe would act on
  are refused with a sentence. Every Windows launch asks for the bundled ConPTY and, when the
  holder cannot use it, goes once more on the system one, saying so.
- L6.3 (with hand-off 2) Claude Code's status line and hook commands take a Windows helper path
  through Git for Windows' bash, as the local Windows launch writes them; its session files are
  named with `\`.
- L6.4 A Terminal only tab or a partner terminal starts the machine's ssh shell: cmd.exe, or
  the record's Windows PowerShell. Not built: PowerShell 7 and Git Bash as the ssh shell. A tab
  there is refused with a sentence (a post-connect command keeps the usual path,
  `windowsPostCommandShell`), because the record keeps no path for them, and no reader of a
  Git Bash shell's command is written. See the open points.
- L6.5 A post-connect command runs in the ssh shell's own wrapper and travels in
  `AICC_POST_CONNECT`, never on the line. New Windows readers decide whether a command opens a
  shell and whether cmd.exe would let it swallow the CLI's start. The route keeps the usual
  path for a Windows container entry (`windowsContainer`), for a saved sudo password with a
  command of its own (`windowsSudo`), for a command cmd.exe would let take the line
  (`windowsCmdLine`), and for a cmd.exe command that holds `%` (`windowsCmdPercent`). Plan
  screen S5 lists none of the four Windows reasons the fix round added or reworded: see the
  wording check under the fix round.
- L6.6 The route already keeps a session through a quit by the record's job reading (L5.6).
  The hold's own reading (`AICC-JOB inside|outside`) is now checked against the record. When
  they disagree, the holder is ended, nothing is launched, the tab says why and Press Check,
  and `RemoteSessionOptions.onJobReading` is told the reading. Not built: correcting the
  record from that reading. Nothing passes `onJobReading` yet; see the open points.
- Hand-off 1: every exec of a tab, the kept list and the host reads run from the machine's own
  table (`kept.ts scriptHostOf`) with `launchHash(m)`. The host reads and the account field
  are refused before any exec on a Windows machine until L8.2 adds their scripts.
- Hand-off 3: the "not found" note says "not on its Path or in the usual places there" on a
  Windows machine (`RemoteLaunchMachine.flavour`, `remoteCliNotFoundWhere`). The second
  provider found at a drive path is the path found; its version is not read there yet, so it
  is still refused, for that reason.
- Hand-off 4: `session.ts localEndWords` reads an exec's whole end, so a Windows end with no
  status line is named as either side's at the bridge and at the anchored hold's exec.
- Hand-off 5: the Windows SSH Persistent cases of `persistent-spawn-route.test.ts` now require
  the helper. Two mutants that refuse the Windows launch again turn both red; the old check
  stayed green under both.
- The profile-home guard (`tests/wp1/managed-launch.test.ts`) lists `WINDOWS_REQUIRED_NAMES`'
  USERPROFILE line, anchored to its frozen array. `session.ts`'s listed line is unchanged.

### Proof

Every new test was red without its change: 101 mutants, all red (L6.1 11, L6.2 16, L6.3 3, L6.4
4, L6.5 36, L6.6 11, hand-off 1 8, hand-off 3 6, hand-off 4 4, hand-off 5 2). Two survivors were
found and closed on the way (a `-File:` form of PowerShell, a POSIX record with an `outside`
line). Nine mutants did not apply as first written (3 of L6.1's, 5 of L6.2's, 1 of L6.5's,
where the builder's report said 2); each was written again and run again, and each went red.
The wrappers were also run on this computer's real cmd.exe and Windows PowerShell 5.1
from a bundled copy of `session.ts`. The run showed:

- cmd.exe expands `%AICC_POST_CONNECT%` once, so a `%NAME%` inside the command is not expanded
  again (`call` does it);
- `rem`, `if`, `for` and an open quote swallow the rest of the line (hence `windowsCmdLine`);
- `(call )` resets the status and `exit` passes the CLI's status on;
- PowerShell's own `$?` after Invoke-Expression misses a failed last step, so the wrapper reads
  `$?` on an appended line.

The profile-home guard's functions, run over `src/` outside the quarantined test file, went
from 2 offenders to 1.

The builder's `final-tests.log` counts 104 files for its 103-name list: the same 103 names ran as
103 files on the second fix round's tree, with no test file added, renamed or removed since, so
the extra file was named on that run's command line outside the list, which was not kept.

### Fix round (the independent Opus review: 5 MAJOR, 6 MINOR, 2 NIT)

What changed in code:

- A Windows tab whose launch reads host files or writes the session's own files keeps the
  usual path, with a sentence that names what is missing (`session.ts windowsStartGap`, read
  from the Windows table so it goes when L8.2's `reads` and `files` scripts come). Before, such
  a start failed at its first exec with no CLI. Every Claude Code launch and every second-
  provider launch there (a sign-in aside) does one or both, so on a Windows machine a CLI tab
  keeps the usual path in this build, and a plain terminal (Terminal only or partner) still
  goes through the helper. A marked or helper-only CLI tab starts nothing and says why. The
  Windows SSH Persistent cases of
  `persistent-spawn-route.test.ts` now pin that usual path and its sentence.
- A shim under the PowerShell wrapper starts through cmd.exe's exact line (the one the plain
  launch uses), by .NET's Process start with that line as its argument text. Windows PowerShell
  5.1 used to hand a shim's values to cmd.exe unquoted, so `&`, `^` or `|` in a value split it.
- A Windows machine's post-connect shell and container entry have words of their own
  (`windowsPostCommandShell`, `windowsContainer`). The sh-family reason's words are the base's
  again.
- A cmd.exe post-connect command that holds `%` keeps the usual path (`windowsCmdPercent`),
  because the wrapper expands the variable that carries it once and a `%NAME%` inside stays as
  typed.
- `cmdCommandTakesTheLine` also reads a label line, a closing bracket with none open, an empty
  command between separators and a redirection with no file (cmd.exe refuses such a line
  whole), and `windowsCmdLine`'s words and step name all of it. An escaped `&` at the end no
  longer counts as an open line.
- The Windows opens-a-shell reader reads a quoted or glued command after `cmd /c`, every short
  form of PowerShell's value-taking parameters (5.1's and 7's), a value that is itself
  `-NoExit`, and `Enter-PSSession` / `etsn`.
- `host-accounts.ts` runs the accounts read, the account folder's write and both sign-outs
  from the machine's own table (`scriptHostOf`), so a Windows machine is refused before any
  exec until L8.1, and the accounts read names `launchHash(m)`.
- `remoteHelperCommands`' comment no longer says Windows never moves the local folder. It can,
  and why it cannot misfire now is written there.

Not changed, being other lanes' files: the guard's offender (`scripts-windows.ts:554`), the
record correction and the PowerShell 7 / Git Bash shells, the execs in `review.ts` and
`machines.ts:1594`, the record's `local` folder, and the duplicate `scriptHost` in
`machines.ts:501`. Each is an open point below.

Proof of the fix round: 36 mutants, each red (windowsStartGap 5, the PowerShell shim start 5,
the Windows words 4, the `%` rule 4, the cmd.exe line reader 8, the opens-a-shell reader 6,
host-accounts 4). One of them, `f9-no-reread`, did not apply as first written; it was written
again and went red. Two survivors were closed on the way (a redirection straight after `rem` or
`if`; `-in` as 5.1's two-letter InputFormat). On this computer, from a bundled copy of the
source:

- Windows PowerShell 5.1 started a shim with 11 hostile values. The new start passed each one
  whole, in the session folder, and passed the exit status on. The old one cut the first value
  at its `&` and exited 255.
- cmd.exe ran the helper's line with `%TEMP%` in the command: the variable stayed as typed.
- cmd.exe ran each of the reader's 16 "takes the line" and 11 "keeps it" commands through the
  CLI line, with no mismatch with the reader.

Wording check for plan screen S5 (new sentences, none in the approved mockup):

- `windowsPostCommandShell` (reworded in the second fix round): "its Windows machine's record
  does not keep where its ssh shell (its OpenSSH DefaultShell) is, and the session helper runs a
  post-connect command there only in that shell"
- `windowsContainer`: "it enters a container, and the session helper enters none on a Windows
  machine in this preview"
- `windowsCmdPercent`: "its post-connect command holds %, and on a Windows machine whose ssh
  shell is cmd.exe the session helper runs it without expanding a %NAME% in it in this preview"
- `windowsCmdLine` (reworded): "its post-connect command holds rem, if, for, a label or a line
  end, leaves a quote, a bracket or the line open, closes a bracket it did not open, or has an
  empty command or a redirection with no file, which on a Windows machine whose ssh shell is
  cmd.exe keeps the session helper from starting the CLI after it in this preview"
- `windowsStartGap`: "<CLI>'s launch needs the session helper to read its settings files on the
  machine and write the session's own files there, which it does not do on a Windows machine
  in this preview"

### ADR-009 notes for #320 (plan section 9, items 2 and 3)

- Item 2, launch construction on a Windows host. What to attack:
  - the shim line and its refused characters (file: `" % & ^` and control characters;
    argument: `% "` and control characters; trailing backslashes doubled);
  - cmd.exe taken from the record's SystemRoot;
  - the cmd.exe CLI wrapper's fixed line, whose folder, program, values and name are checked
    by the same rule;
  - the PowerShell wrapper's single-quoted literals (`'` and the four curly single quotes
    doubled; empty values and a trailing `\` refused);
  - the two readers that send a command to the usual path (`windowsCommandOpensShell`,
    `cmdCommandTakesTheLine`), and the `%` rule (`windowsCmdPercent`);
  - the PowerShell wrapper's start of a shim (fix round): .NET's Process start of cmd.exe from
    the record's SystemRoot, its argument text the same exact line as the plain launch's, given
    as a single-quoted literal, with no shell in between;
  - Claude Code's status line and hook commands on a Windows machine (L6.3, hand-off 2):
    `claudeRemoteHookLauncher` picks Git for Windows' bash for a drive path, and
    `hooks/helper-hook-commands.ts` builds the command text the session's settings carry;
  - the record's `local` folder (fix round, F10): a value the host reported, now the prefix of
    the helper, store and session paths in `--settings`, `--mcp-config`, the MCP command and
    the status line and hook commands. It is read back from the record only as an absolute
    Windows path (`machines.ts hostPath`), and a path that `helperStatusCommand` cannot give
    its launcher safely is still refused there (null, so the session keeps the hooks gateway).
  The post-connect command is the user's own and runs by design; what must hold is that
  nothing else on the line is read as a command.
- Item 1, which table builds an exec's command (hand-off 1): every exec of a tab, the kept
  list, the host reads and (fix round) the accounts read, the account folder's write, the
  sign-outs and the Check's model read of the second CLI (`cliread`, refused before any exec on
  a Windows machine until L8.2) now take the machine's script host (`kept.ts scriptHostOf`)
  and `launchHash(m)`.
  What must hold: a Windows record never runs the sh text, a script the Windows table lacks is
  refused before any exec, and a POSIX record runs as before. A Windows CLI launch is refused
  before it starts (`windowsStartGap`) while the table lacks `reads` or `files`.
- Item 3, the launch environment. What to attack:
  - `envBase: 'own'` and `pathFirst`, checked in `protocol.ts` and by the helper (Windows only;
    1 to 8 absolute folders with no `;`, `"` or NUL);
  - the refused names (USER, LOGNAME, HOME, SHELL, LANG, Path, in any case), so a provider or
    terminal variable cannot replace the host's own;
  - the host's own variables now reaching the started program.
- The guard: `tests/wp1/managed-launch.test.ts` gained one allow-list entry (10992e7ca),
  `WINDOWS_REQUIRED_NAMES`' USERPROFILE line, anchored to its frozen array. It lets that one
  line name the host variable; check that the anchor cannot cover another line.

### Open points

The second fix round (below) closed five of the first list: the record correction (L6.6),
PowerShell 7 and Git Bash, the record's local folder, `cliread`'s script host and the second
`scriptHost`, and the guard's offender. What is left:

- A Windows CLI tab keeps the usual path until L8.2 adds the `reads` and `files` scripts to the
  Windows table. The record now keeps the local folder; until L8.2, the Windows legs of the
  end-to-end cases that start a CLI there cannot pass.
- Execs that still name no script host, in L8.2's file: `review.ts:153` (`reviewread`) and
  `review.ts:284` (`run`, which also passes the helper's SHA-256, not `launchHash(m)`). On a
  Windows machine each sends the sh text.
- A Git Bash CLI tab with a post-connect command keeps the usual path (`windowsGitBashCli`).
  Lifting it needs a CLI start from Git Bash that MSYS does not rewrite, and a command file
  started with its exact line. The Git Bash reader of a command is built and tested for that
  day; the route does not reach it for a CLI tab while the refusal stands.
- The S5 wording check, for the sentences new in both fix rounds (listed above and below).
- Not tested here, for want of a console in the probe: Ctrl-C in the Windows wrappers, and a
  real-shell run of each wrapper (cmd.exe, Windows PowerShell, PowerShell 7, Git Bash). These
  belong to L7's Windows legs.
- An anchored hold's reading is read only when it arrives with its record. The one way it can
  then disagree (`outside`) still holds the session.
- A cmd.exe command with `%` keeps the usual path. Putting the command on the line instead
  would let it through, but the plan names a variable, so that choice needs the owner.
- The second provider on a Windows machine stays refused until the Windows probe reads CLI
  versions. Its launch there has not been reviewed.
- In this build every Windows CLI launch the gate refuses lacks a script first, so its
  `WindowsStartRefused.later` is always true through `index.ts`. The record's own gap (no
  local folder) reaches the tab only once L8.2 adds the scripts; its words are tested directly.

### Second fix round (the recheck: F4 MAJOR, F5 MAJOR, F6, F10, F12 and three NITs)

- F4: the Windows probe reads the profile folder by `[Environment+SpecialFolder]::UserProfile`,
  never by a quoted name, so the profile-home guard's functions find no offender in `src/`
  (598 files, 0 offenders; a planted line still caught). The allow-list is not widened. Under
  Windows PowerShell 5.1 both forms read the same folder. The probe's pinned hash and its
  budget (2833 of 2900 characters) are updated.
- F10: the record keeps the probe's local application data folder (`local`), read back as a
  Windows path. `remoteHelperCommands` names the helper, its store and the session's folder
  under it, so a moved folder is named correctly, and `windowsStartGap` refuses a launch that
  names those files on a record with no `local` (press Check), after the scripts' own gap.
- F12 and the rest of F6: `machines.ts` holds the one `scriptHostOf` (`kept.ts` re-exports it),
  and the Check's model read of the second CLI (`cliread`) runs from the record's own table:
  refused on a Windows machine before any exec until L8.2.
- F5(a), plan step L6.6: every tab's start through the helper passes `onJobReading` to
  `RemoteMachines.noteJobReading`, which writes a Windows record's reading when the hold's own
  word differs. The start still ends with Press Check; the next start and the card read the
  corrected record.
- F5(b), plan steps L6.4 and L6.5: the probe gives the DefaultShell it read, and the record
  keeps it (`outerShellPath`) for PowerShell 7 and Git Bash, only when it names that shell. A
  terminal there starts that program, as ssh does.
  - PowerShell 7: read by the PowerShell reader, and run in Windows PowerShell's wrappers,
    which use nothing that differs between the two (`-NoExit -EncodedCommand`, `&` for an
    .exe, .NET's Process start for a shim), with the same refusals.
  - Git Bash: read by the sh reader with the Windows programs' names (cmd, powershell, pwsh,
    wsl, through every program the reader looks past) and their words as Git Bash passes them
    (`cmd //c`). A Terminal only tab's command runs in the sh wrapper, carried in a variable,
    not on the command line, which Git Bash reads by its own rules (a single quote quotes, and
    a doubled backslash in double quotes is one); the shell after it starts as `$BASH`.
  - Kept refused, with a sentence (`windowsGitBashCli`): a Git Bash CLI tab's command. Git Bash
    rewrites a value that looks like a folder and starts a command file through cmd.exe by its
    own quoting, so the CLI's start after the command would not be the CLI's own.
  - A record of an earlier build keeps no program: its terminal and its command say Press Check.
  - `postCommandOpensShell` no longer passes `opensShell` to `some()`, whose index the reader
    would now take as its Windows flag.
- 6a: on a Windows machine, while its table has no account scripts (L8.1), a sign-in tab and the
  Accounts read say "signing in on a Windows machine is not available yet in this build" before
  any exec, never the table's own sentence. The gate's refusal of a marked or helper-only tab
  names a step that mends it: End it (marked), or a Linux or macOS machine (helper-only). Press
  Check stays for the record's own gap.
- 6c: the gate test's folder is written with doubled backslashes. Nothing asserts that folder,
  so no mutant can be red for it.

Proof: 50 mutants, each red (F4 1, F10 7, F12 and F6 3, F5(a) 6, F5(b) 24, 6a 9), logged with
the scratch files of the round. One F5(b) mutant did not compile as first written (no test
ran); it was written again and went red. The guard's functions found 1 offender with F4
reverted and 0 with it. The WP1 legacy gate went red once in the round, when a new test named
the legacy provider in a file outside its ledger; that test was reworded, and the gate is green.

New sentences for the S5 wording check:

- `windowsGitBashCli`: "its post-connect command would run in Git Bash, its Windows machine's
  ssh shell, which rewrites a value that looks like a folder and starts a command file through
  cmd.exe by its own rules, so the session helper does not start the CLI after it there in this
  preview"; its step: "remove its config's post-connect command, or set that machine's OpenSSH
  DefaultShell to cmd.exe or PowerShell and press Check on the Machines page, then Restart"
- `windowsPostCommandShell`'s step: "press Check on the Machines page, then Restart"
- a terminal whose record keeps no program: "the record of <host> does not keep where its ssh
  shell (<shell>) is, so a terminal there does not start through the session helper; press
  Check on its card"
- a launch with a post-connect command on such a record: "its Windows machine's record does
  not keep where its ssh shell is, so its post-connect command cannot run through the session
  helper; press Check on its card"
- `windowsStartGap`, no local folder: "<CLI>'s launch names files in the session helper's
  folder on <host>, and its record does not keep where that folder is (its local application
  data folder); press Check on its card"
- the sign-in tab and the Accounts read: "signing in on a Windows machine is not available yet
  in this build"; a helper-only tab's step for a launch this build does not do there: "set its
  config to a Linux or macOS machine, then Restart"
- the PowerShell CLI wrapper's refusal of an empty value or one ending in a backslash, now
  naming the shell the record keeps: "a value for <program> on <host> is empty or ends in a
  backslash, which <Windows PowerShell or PowerShell 7> can pass on wrongly, so it is not
  started through the session helper"
- a sign-out and an Adopt on a Windows machine, while its table has no account scripts: "Nothing
  was signed out: signing in on a Windows machine is not available yet in this build." and
  "Nothing was adopted: signing in on a Windows machine is not available yet in this build."

ADR-009 notes for #320, this round:

- (1) The probe line is the same read by another name; what must hold is that no script
  composes a profile home from a quoted variable name, which the guard's functions check.
- (4) `noteJobReading` writes one field of a Windows record, only to one of the two readings,
  only when it differs, from a hold's own stderr word (`holdJobReading`). Attack: a hostile
  host that answers `inside` or `outside` at will can flip how the next start is held (kept or
  not), which a Check could also do; it cannot write any other field or another machine's.
- (5) Item 2, launch construction: the kept shell program is argv[0] (a Windows path that
  names that shell, read back strictly), the PowerShell 7 wrappers are Windows PowerShell's
  encoded scripts, and Git Bash's argv after the program holds no backslash or single quote
  (its wrapper travels in `AICC_POST_CONNECT_WRAPPER`). Attack: the Git Bash reader that keeps
  a command off the helper, MSYS's `//` and `/` rewriting it models, and whether any value
  reaches Git Bash's command line.
- (6) Items 1 and 2 of the list above each gained one entry for this round's changes: the
  record's `local` prefix (item 2: a host-reported value, read back strictly with `hostPath`,
  `helperStatusCommand`'s refusal still applying) and the Check's `cliread` exec (item 1: it
  takes `scriptHostOf`).
- (7) Sign-out and Adopt on a Windows machine (third round): each gained one refusal in front
  of its first exec while the Windows table has no account scripts. Nothing reaches an exec
  that did not before, and no request field is read differently; a POSIX machine takes the
  same path as before.

### Third round: the recheck's four NITs and one open point

Each is its own commit, with no other change:

- The comments of `windowsStartGap` and `WindowsStartRefused` each sit on their own symbol (the
  class and its comment moved below the function).
- `tests/unit/remote-helper/helper-pty-construction.test.ts` reads `index.ts` as esbuild prints
  it and requires that `RemoteHelperPty` is named as a value only inside `helperPtyOf`, which
  passes `onJobReading`. The recheck's two mutants (a direct construction at the CLI start and at
  the sign-in start) were green before it; with it they are red, as are the same at the
  plain-terminal start and a helper built without `onJobReading`.
- The ADR-009 lines for the record's `local` prefix and `cliread` (above).
- The empty-value and trailing-backslash refusal names the shell the record keeps (Windows
  PowerShell or PowerShell 7) and says it "can pass on wrongly", true of 7 before 7.3 and of
  Windows PowerShell; the refusal stays as strict as before, because the record does not say
  which 7 it keeps. Its two pins went red with the old text and with a hard-coded shell name.
- Sign-out and Adopt on a Windows machine say the sign-in tab's sentence and run no exec (a
  sign-out listed the machine's kept sessions first). Five mutants (each guard removed, each
  made unconditional, the wrong state) went red; a POSIX machine is as before.

Still open from the recheck: `review.ts` (`reviewread` and `run`) name no script host (L8.2);
the Git Bash CLI tab with a post-connect command stays refused (`windowsGitBashCli`);
`WindowsStartRefused.later` is always true through `index.ts` in this build; and L7's Windows
legs, which must run each wrapper in its real shell.
