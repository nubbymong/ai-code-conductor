## 2026-12-21 -- MACP41 stage 7: the Check reads what a machine needs (a Mac's desktop sign-in and sleep, a Windows PC's ssh start and sleep, a Linux machine's idle suspend), kept in the record and shown nowhere (2.1.3-beta.42, #814, #813)

Built on feat/b42-machine-readings (from ef5da07e5, the beta.42 aggregate). Stage 7 of 10 of "image paste and Snap into a tab on
any added machine", and the first of the three stages of #814 ("guide the user through what a remote machine needs"). Stage 7 is the
readings only: the Check learns five facts and keeps them. NOTHING is on screen (no row, word, hint or button: stages 8 and 9).
Pictures, Linux paste and the other stages are not touched. The helper's version is not changed.

### What was built

- Five readings, each kept in the machine's record as one of three states: fine, missing, or not read.
  - Mac, desktop: `launchctl print gui/<uid>` for the account's own user id. Exit 0 is fine (a desktop is signed in), exit 125
    ("Could not print domain: 125: Domain does not support specified action") is missing, any other exit is not read.
  - Mac, sleep: the `sleep` line of the AC Power block of `pmset -g custom` (the adapter's setting, which is the one the row's place
    names; `pmset -g` alone gives the power source in use now, so a laptop checked on its battery read the battery's time: review
    round). 0 is fine (never), above 0 is missing, a line that is not that shape, or a Mac with no AC Power block, is not read.
    The note after the number ("sleep prevented by powerd, ...") is not read. One line end at the end of the line is the line's own.
  - Linux, sleep: three reads, because logind's idle action alone says only what logind does (review round). The idle action
    (`loginctl show-session -p IdleAction -p IdleActionUSec`, the manager's own two properties), whether `sleep.target` and
    `suspend.target` are both masked (`systemctl is-enabled`), and the type of each session (`loginctl list-sessions`, then
    `show-session <ids> -p Type`). An idle action that ends the machine (`poweroff`, `halt`, `reboot`, `kexec`) is missing whatever the
    targets are. One that suspends or hibernates it (`suspend`, `hibernate`, `hybrid-sleep`, `suspend-then-hibernate`, and `sleep` of
    systemd 256) is missing, unless both targets are masked: then it cannot, and it is fine. `ignore` and `lock` are fine when the
    targets are masked or no session is x11, wayland or mir; with a desktop session there, or no answer about sessions, they are NOT
    READ (a desktop's own automatic suspend, GNOME's Power setting, is not seen, so fine would be a claim with no proof). Anything
    else is not read. A laptop's lid setting is NOT a reading.
  - Windows, ssh start: the `Start` value of the sshd service in the registry, counted only when a process named sshd is running (the
    value is the service's whichever ssh server answered: review round). 2 (automatic, delayed included) is fine, 3 (manual) and 4
    (disabled) are missing, anything else, or no sshd process, is not read.
  - Windows, sleep: `powercfg /query SCHEME_CURRENT <SUB_SLEEP> <STANDBYIDLE>`, and the same for HIBERNATEIDLE (review round). Exactly
    five 8-digit hex values at line ends (minimum, maximum, increment, AC, DC) are read; a sleep timer AC value above 0 is missing; 0
    with a hibernate AC value of 0 is fine; 0 with a hibernate timer above 0 on the cable, or none read, is not read (whether hibernation
    is on is not read, so the timer may be inert); anything else is not read.
  - The time (review round): beside a sleep that reads missing the record keeps `sleepSeconds`, a whole number of seconds from one to a
    year: a Mac's minutes times sixty, a Windows PC's sleep timer AC value, a Linux machine's `IdleActionUSec` (a systemd timespan such as
    `30min` or `1h 30min`, read strictly; `infinity` or any other form keeps no number). The log line and the view hold no number.
- A read that fails, runs out of time, or prints something of another shape is NOT READ, never missing. An old record without the
  field reads as not read (`setupStateOf` of an absent value). A Check that does not pass its self-test runs no setup exec and keeps
  the earlier reading; a passed Check whose setup exec fails overwrites it with not read.
- Where it lives. `src/shared/machine-setup.ts` (the pure parts: states, the five parsers, `readSetup` for the record, the log text),
  `src/main/remote-helper/setup-reads.ts` (the answer of the script to the record, with the byte limits: 200, 128, 64, 300 and 16),
  `RemoteMachineRecord.setup` in `machines.ts`. The POSIX script is `SPECS.setup` (`SETUP_READS` in `scripts.ts`), the Windows one
  `WINDOWS_SPECS.setup`; both tables have it, so the parity test between them holds.
- Done otherwise than the plan, and why: the readings are in their own `setup` script, run as ONE extra exec after the self-test
  has passed, not inside the two probe scripts. Reasons: the Windows probe is 2881 characters of the 2900 the command line takes,
  and powercfg needs a process start; a Mac has no `timeout`, so a read that hangs inside the probe would end the probe and with it
  the whole Check, where a hang in an exec of its own ends only that exec (bounded by `REMOTE_SETUP_TIMEOUT_MS`, 15 s; each POSIX read is
  bounded by `timeout 3` where there is a `timeout`, so the four reads of a Linux machine end inside it). Cost: one more ssh exec per
  passed Check (about 0.1 to 0.7 s, measured below); about 20 pinned exec-order tests were updated to name it. The exec also runs in the
  Check that a tab's start makes after an app update (`updateHelper`, also when it only reads the ssh shell): that tab waits the same
  fraction of a second, and up to 15 s where a read on a Mac hangs, inside the 300 s that update is given; the next Check refreshes the
  reading anyway, so this is accepted and not skipped.
- What is logged: one line per Check, `[remote-helper] setup <first 8 characters of the machine id>: desktop fine, sleep missing`.
  States only: no user name, path, user id or host, and nothing the machine printed.

### What is NOT shown

Nothing. `RemoteMachineView` is unchanged: no screen reads the field. The five states exist so stage 8 (a row on the machine's
card) and stage 9 (what to do about each) have something true to show. The length of a sleep that reads missing is kept
(`sleepSeconds`: the mockup's "Sleeps after 10 min"). Not kept, and so not available to stage 8: powercfg's battery (DC) value,
whether a Windows start of 2 is delayed, a Linux desktop's own automatic suspend (a Linux machine with a desktop session reads as not
read, never as fine), and whether Windows hibernation is on. A suspend with an infinite `IdleActionUSec` reads missing, with no number.

### ADR-009 note (the adversarial pass is held for the release candidate; this lists what it must attack)

The probe scripts run commands on the user's machine, so this is a path ADR-009 names. Each command added is a READ; none changes
the machine, and none is given anything a machine printed. In order:

- `launchctl print gui/<uid>` (Mac): prints the account's own GUI domain; the uid is the script's own `id -u`, a number. Its exit
  status alone is kept, as digits.
- `pmset -g custom` (Mac): prints the saved power settings of each power source. Only the `sleep` line of the AC Power block is
  kept (`sed` takes the block, `grep` the line), as hex, at most 200 bytes.
- `loginctl show-session -p IdleAction -p IdleActionUSec` (Linux): with no session named, it prints the login manager's two properties
  (this is why it works with no session of its own). As hex, at most two lines and 128 bytes.
- `systemctl is-enabled sleep.target suspend.target` (Linux): prints one word for each unit and changes nothing. As hex, at most two
  lines and 64 bytes; its exit status is not used (a masked unit exits 1).
- `loginctl list-sessions --no-legend`, then `loginctl show-session <ids> -p Type` (Linux): the ids are the host's own words, so each is
  kept only if it is letters and digits (a word of anything else is dropped, never passed on), at most sixteen of them; only a fixed
  `ok` line and the `Type=` lines of the answer are kept, as hex, at most 300 bytes.
- The registry value `HKLM\SYSTEM\CurrentControlSet\Services\sshd` `Start` (Windows): a read through .NET (`Registry.GetValue`),
  printed as hex, at most 16 bytes. And the number of processes named sshd (`Process.GetProcessesByName`), printed as a number.
- `powercfg.exe /query SCHEME_CURRENT <two fixed GUIDs>`, run twice, for the sleep timeout and the hibernate timeout (Windows):
  started by its full path in the system folder (not by a name on the Path), no shell, no input, ended after 3 s; only the matches of
  `0x` and eight hex digits at line ends are kept.

Every read is bounded (a script-level `timeout 3` where the system has one, the exec's 15 s everywhere), reads its standard input
from nothing, and has its standard error discarded. The app takes only hex it decodes itself and accepts only the exact shapes above.
A machine can make its own reading say fine or missing; nothing in this stage acts on a reading.

### Tests, red first

Five commits of tests alone (5d43f115f, 92f6ab73f, e7d110980, 31f684dbe, 9394d28df) before the code (01c2107a6, 3a89d10c2):

- Each answer is parsed from its measured text (`tests/unit/shared/machine-setup.test.ts`). Measured on runners: the Mac's launchctl
  exit 0 (the live job) and 125 with its words (finding.md section 3, earlier runs), `pmset -g custom` (an AC block alone, with
  `sleep 0`) and the sleep line of `pmset -g` (the live job, below), the Windows 2025 and Windows 11 Arm runners' `Start` of 3 and
  powercfg's text, the Ubuntu runner's IdleAction `ignore`. The documented format was used for: a Mac with a sleep above 0, a laptop's
  Battery Power block beside its AC block, a Linux `suspend`, the sleep targets' words, the sessions' types, a Windows start of 2, a sleep
  above 0, and the hibernate timer.
- A failing or hanging read is not read (`machine-setup-check.test.ts`, a fake clock for the hang; `scripts-windows-setup.test.ts`;
  `setup-sh.test.ts` on a real sh with stand-in launchctl, pmset, loginctl and uname, which runs on the Linux and macOS legs only).
- An old record reads as not read; a Check that fails keeps the earlier reading; the Windows record the same
  (`machines-windows-provision.test.ts`); nothing the reading prints is logged beyond the three states; nothing is on screen.
- The review round's tests, each written red first and its own commit: a laptop's adapter sleep (the stand-in `pmset` prints a battery
  block and an AC block; `setup-sh.test.ts`, which runs on the Linux and macOS legs only), the Linux targets and sessions (masked,
  desktop, no session, a hostile session id, a failing list), `sleep` as an idle action, `sleepSeconds` in every parser and in the
  record's reader, the Windows sshd count and hibernate timer, the Windows script's own text (the powercfg function, no variable named
  n, d or i: PowerShell names have no case, and the script's own N, D and I are uppercase), and the live fact's own checks (powercfg's
  AC index by its place, not by a match on any line that ends in zeros).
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
