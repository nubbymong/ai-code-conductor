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
  the record's Windows PowerShell. PowerShell 7 and Git Bash as the ssh shell are refused with
  a sentence (the record keeps no path for them).
- L6.5 A post-connect command runs in the ssh shell's own wrapper and travels in
  `AICC_POST_CONNECT`, never on the line. New Windows readers decide whether a command opens a
  shell and whether cmd.exe would let it swallow the CLI's start. The route keeps the usual
  path for a Windows container entry, for a saved sudo password with a command of its own
  (`windowsSudo`), and for a command cmd.exe would let take the line (`windowsCmdLine`, a new
  reason plan screen S5 did not list).
- L6.6 The route already keeps a session through a quit by the record's job reading (L5.6).
  The hold's own reading (`AICC-JOB inside|outside`) is now checked against the record. When
  they disagree, the holder is ended, nothing is launched, the tab says why and Press Check,
  and `RemoteSessionOptions.onJobReading` is told the reading.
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
line). The wrappers were also run on this computer's real cmd.exe and Windows PowerShell 5.1
from a bundled copy of `session.ts`. The run showed:

- cmd.exe expands `%AICC_POST_CONNECT%` once, so a `%NAME%` inside the command is not expanded
  again (`call` does it);
- `rem`, `if`, `for` and an open quote swallow the rest of the line (hence `windowsCmdLine`);
- `(call )` resets the status and `exit` passes the CLI's status on;
- PowerShell's own `$?` after Invoke-Expression misses a failed last step, so the wrapper reads
  `$?` on an appended line.

The profile-home guard's functions, run over `src/` outside the quarantined test file, went
from 2 offenders to 1.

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
    `cmdCommandTakesTheLine`).
  The post-connect command is the user's own and runs by design; what must hold is that
  nothing else on the line is read as a command.
- Item 3, the launch environment. What to attack:
  - `envBase: 'own'` and `pathFirst`, checked in `protocol.ts` and by the helper (Windows only;
    1 to 8 absolute folders with no `;`, `"` or NUL);
  - the refused names (USER, LOGNAME, HOME, SHELL, LANG, Path, in any case), so a provider or
    terminal variable cannot replace the host's own;
  - the host's own variables now reaching the started program.

### Open points

- Correcting the record: `onJobReading` is not wired. That needs `index.ts` (L2's) and a store
  method in `machines.ts` (L5's). Until then the tab says Press Check, and the next Check
  rewrites the reading.
- An anchored hold's reading is read only when it arrives with its record. The one way it can
  then disagree (`outside`) still holds the session.
- The cmd.exe wrapper expands the command once. Putting the command on the line instead is the
  alternative, but the plan names a variable, so that choice needs the owner.
- PowerShell 7 and Git Bash as a Windows ssh shell are refused until the record keeps their
  path (`machines.ts`, L5).
- Not tested here, for want of a console in the probe: Ctrl-C in the Windows wrappers and a
  real-shell test of the wrappers on CI.
- The second provider on a Windows machine stays refused until the Windows probe reads CLI
  versions. Its launch there has not been reviewed.
- The guard still flags one line: the Windows probe's read of the host's home
  (`scripts-windows.ts`, the `GetFolderPath('UserProfile')` step). It is not a list element the
  guard's table can anchor, and that file is L5's and L8's, so `managed-launch.test.ts` stays
  red on CI until that step names the folder another way (for example
  `[Environment+SpecialFolder]::UserProfile`).
