## 2026-12-21 -- MACP41 stage 7: the Check reads what a machine needs (a Mac's desktop sign-in and sleep, a Windows PC's ssh start and sleep, a Linux machine's idle suspend), kept in the record and shown nowhere (2.1.3-beta.42, #814, #813)

Built on feat/b42-machine-readings (from ef5da07e5, the beta.42 aggregate). Stage 7 of 10 of "image paste and Snap into a tab on
any added machine", and the first of the three stages of #814 ("guide the user through what a remote machine needs"). Stage 7 is the
readings only: the Check learns five facts and keeps them. NOTHING is on screen (no row, word, hint or button: stages 8 and 9).
Pictures, Linux paste and the other stages are not touched. The helper's version is not changed.

### What was built

- Five readings, each kept in the machine's record as one of three states: fine, missing, or not read.
  - Mac, desktop: `launchctl print gui/<uid>` for the account's own user id. Exit 0 is fine (a desktop is signed in), exit 125
    ("Could not print domain: 125: Domain does not support specified action") is missing, any other exit is not read.
  - Mac, sleep: the `sleep` line of `pmset -g`. 0 is fine (never), above 0 is missing, a line that is not that shape is not read.
    The note after the number ("sleep prevented by powerd, ...") is not read. One line end at the end of the line is the line's own.
  - Linux, idle suspend: the first line of `loginctl show-session -p IdleAction --value`. `ignore` and `lock` are fine,
    `suspend`, `hibernate`, `hybrid-sleep`, `suspend-then-hibernate`, `poweroff`, `halt`, `reboot` and `kexec` are missing, anything
    else is not read. A laptop's lid setting is NOT a reading.
  - Windows, ssh start: the `Start` value of the sshd service in the registry. 2 (automatic, delayed included) is fine, 3 (manual)
    and 4 (disabled) are missing, anything else is not read.
  - Windows, sleep: `powercfg /query SCHEME_CURRENT <SUB_SLEEP> <STANDBYIDLE>`. Exactly five 8-digit hex values at line ends
    (minimum, maximum, increment, AC, DC) are read; the AC value 0 is fine, above 0 is missing; anything else is not read.
- A read that fails, runs out of time, or prints something of another shape is NOT READ, never missing. An old record without the
  field reads as not read (`setupStateOf` of an absent value). A Check that does not pass its self-test runs no setup exec and keeps
  the earlier reading; a passed Check whose setup exec fails overwrites it with not read.
- Where it lives. `src/shared/machine-setup.ts` (the pure parts: states, the five parsers, `readSetup` for the record, the log text),
  `src/main/remote-helper/setup-reads.ts` (the answer of the script to the record, with the byte limits: 200, 64 and 16),
  `RemoteMachineRecord.setup` in `machines.ts`. The POSIX script is `SPECS.setup` (`SETUP_READS` in `scripts.ts`), the Windows one
  `WINDOWS_SPECS.setup`; both tables have it, so the parity test between them holds.
- Done otherwise than the plan, and why: the readings are in their own `setup` script, run as ONE extra exec after the self-test
  has passed, not inside the two probe scripts. Reasons: the Windows probe is 2881 characters of the 2900 the command line takes,
  and powercfg needs a process start; a Mac has no `timeout`, so a read that hangs inside the probe would end the probe and with it
  the whole Check, where a hang in an exec of its own ends only that exec (bounded by `REMOTE_SETUP_TIMEOUT_MS`, 15 s). Cost: one
  more ssh exec per passed Check (about 0.1 to 0.7 s, measured below); about 20 pinned exec-order tests were updated to name it.
- What is logged: one line per Check, `[remote-helper] setup <first 8 characters of the machine id>: desktop fine, sleep missing`.
  States only: no user name, path, user id or host, and nothing the machine printed.

### What is NOT shown

Nothing. `RemoteMachineView` is unchanged: no screen reads the field. The five states exist so stage 8 (a row on the machine's
card) and stage 9 (what to do about each) have something true to show. Not kept, and so not available to stage 8: the minutes of a
sleep (the mockup's "sleeps after 10 min" needs them; stage 7 keeps only fine/missing/not read), the Linux IdleActionUSec (a
suspend with an infinite timeout reads missing), powercfg's battery (DC) value, and whether a Windows start of 2 is delayed.

### ADR-009 note (the adversarial pass is held for the release candidate; this lists what it must attack)

The probe scripts run commands on the user's machine, so this is a path ADR-009 names. Each command added is a READ; none changes
the machine, and none is given anything a machine printed. In order:

- `launchctl print gui/<uid>` (Mac): prints the account's own GUI domain; the uid is the script's own `id -u`, a number.
- `pmset -g` (Mac): prints the current power settings. Only the `sleep` line is kept, as hex, at most 200 bytes.
- `loginctl show-session -p IdleAction --value` (Linux): prints one property of the caller's own session. First line, as hex, at most 64 bytes.
- The registry value `HKLM\SYSTEM\CurrentControlSet\Services\sshd` `Start` (Windows): a read through .NET (`Registry.GetValue`),
  printed as hex, at most 16 bytes.
- `powercfg.exe /query SCHEME_CURRENT <two fixed GUIDs>` (Windows): started by its full path in the system folder (not by a name on
  the Path), no shell, no input, ended after 5 s; only the matches of `0x` and eight hex digits at line ends are kept.

Every read is bounded (a script-level `timeout 5` where the system has one, the exec's 15 s everywhere), reads its standard input
from nothing, and has its standard error discarded. The app takes only hex it decodes itself and accepts only the exact shapes above.
A machine can make its own reading say fine or missing; nothing in this stage acts on a reading.

### Tests, red first

Five commits of tests alone (5d43f115f, 92f6ab73f, e7d110980, 31f684dbe, 9394d28df) before the code (01c2107a6, 3a89d10c2):

- Each answer is parsed from its measured text (`tests/unit/shared/machine-setup.test.ts`). Measured on runners: the Mac's launchctl
  exit 0 and 125 with its words, `pmset -g custom` and the sleep line of `pmset -g` (the live job, below), the Windows 2025 and
  Windows 11 Arm runners' `Start` of 3 and powercfg's text, the Ubuntu runner's IdleAction `ignore`. The documented format was used
  for: a Mac with a sleep above 0 and one with no desktop (launchctl 125), a Linux `suspend`, a Windows start of 2 and a sleep above 0.
- A failing or hanging read is not read (`machine-setup-check.test.ts`, a fake clock for the hang; `scripts-windows-setup.test.ts`;
  `setup-sh.test.ts` on a real sh with stand-in launchctl, pmset, loginctl and uname, which runs on the Linux and macOS legs only).
- An old record reads as not read; a Check that fails keeps the earlier reading; the Windows record the same
  (`machines-windows-provision.test.ts`); nothing the reading prints is logged beyond the three states; nothing is on screen.
- Mutants, each red under the tests: an unknown launchctl exit read as missing (13 failed), a failed Check forgetting the earlier
  reading (1), the host in the log line (4), a failed exec read as missing (8).

### What each runner read (the dispatch-only remote host facts job, fact F25, run 50741198477 on 8431cce5d and run 50745296474 on 672f054c2)

The job runs the app's own `setup` script on each runner twice: as a process of the job, and through the runner's own sshd the way
a Check runs it; it records the raw words of each tool beside the state read from them. A state may be fine only with the tool's
own words to show it.

- macOS 15 (arm64): desktop FINE (`launchctl print gui/<uid>` exit 0, `type = login`: the hosted runner signs a user in), sleep FINE
  (`pmset -g`: ` sleep 0 (sleep prevented by powerd, addonsd)`; `pmset -g custom` `sleep 0`). The first run read the sleep as NOT READ:
  the script's `head -n 1` keeps the line's own line end, which the reader took for more text. Mended in 672f054c2 (red test 38f065932);
  the second run read fine. No runner here has no desktop, so the missing case (125) is measured by the documented text only.
- Windows (Server 2025, x64, and Windows 11 on Arm): ssh start MISSING (`Start` 3: the runner's sshd is Manual and Running), sleep FINE
  (powercfg of the High performance scheme: five values `0x00000000 0xffffffff 0x00000001 0x00000000 0x00000000`, AC 0).
- Linux (Ubuntu): sleep FINE (IdleAction `ignore`; IdleActionUSec `30min` is not read).
- Time through the sshd (median of three, run 50745296474): the probe 222 ms on the Mac, 209 ms on Ubuntu, 333 ms on Windows x64 and
  640 ms on Windows on Arm; the setup exec 133, 124, 328 and 625 ms. A passed Check has one more exec. Run 50745296474 was green on all
  its jobs (the full suite on Ubuntu, macOS, Windows x64 and Arm, with the quarantined files).

No user guide, tip or changelog line changes: a user can see nothing.
