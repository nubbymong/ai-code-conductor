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
  - Linux, sleep: five reads, because logind's idle action alone says only what logind does (review rounds). The idle action
    (`loginctl show-session -p IdleAction -p IdleActionUSec`, the manager's own two properties), whether `sleep.target` and
    `suspend.target` are both masked (`systemctl is-enabled`), whether the machine is a container (the exit status of
    `systemd-detect-virt --container --quiet`) and the type of each session (`loginctl list-sessions`, then `show-session <ids> -p Type`).
    An idle action that ends the machine (`poweroff`, `halt`, `reboot`, `kexec`) is missing whatever the targets are. One that suspends or
    hibernates it (`suspend`, `hibernate`, `hybrid-sleep`, `suspend-then-hibernate`, and `sleep` of systemd 256) is missing, unless both
    targets are masked: then it cannot, and it is fine. `ignore` and `lock` are fine when the targets are masked or no session is x11,
    wayland or mir; with a desktop session there, or no answer about sessions, they are NOT READ (a desktop's own automatic suspend, GNOME's
    Power setting, is not seen, so fine would be a claim with no proof). Anything else is not read. A laptop's lid setting is NOT a reading.
    Rules from the second review round (the recheck of the first fix), one of them (infinity) re-ruled in the third:
    - A WSL distribution added through its own ssh server (the probe's word, `wslOwnServer`) and a machine whose detect read exits 0 (a
      container with a systemd of its own: LXC, nspawn, Docker with systemd) read sleep as NOT READ for every idle action: its logind says
      nothing of the machine it runs on (the PC that sleeps is the Windows host or the container's host). A detect read that exits 1 (no
      container), 127 (no `systemd-detect-virt`) or 124 (out of time), or none, changes nothing: the machine is read as before.
    - More than sixteen listed sessions, or one session id that is not letters and digits, make the script print no `ok`, so the sessions are
      not known and `ignore` reads NOT READ (before, the first sixteen ids were asked and "no desktop session" came from part of a list;
      every tab and every Check is its own logind session, so seventeen is ordinary). The app also reads more than sixteen `Type=` lines as
      not known. Such an id is still never handed to a command.
    - An idle action of any kind with an `IdleActionUSec` of `0` is never taken by logind (`manager_dispatch_idle_action`, in systemd's
      `src/login/logind.c`, returns at once for a value of 0 or less, as it does for `ignore`), so it is read as `ignore` is: fine with the
      targets masked or no desktop session, not read with one, and never missing. (Before, a suspend with a wait of 0 read missing, which
      would have told a person to change a machine that stays up.) Any other wait reads as before. The record keeps no number for it.
    - `IdleActionUSec=infinity` is NOT "never" (third review round; the second round had read it so). The same function adds the wait to the
      time the manager went idle with plain unsigned `+`, and `USEC_INFINITY` is nowhere in that file: infinity is the largest number, the
      sum wraps to one less than the idle time, and the action is taken AT ONCE when the manager is idle (an idle desktop session, on every
      version; nobody logged in, on systemd main), and it may be never, for example while a text-login session is active and
      `StopIdleSessionSec` is not set (systemd computes a tty session's idle wait as the smaller of `IdleActionUSec` and
      `StopIdleSessionSec` when the latter is set). The Check reads neither the systemd version nor a desktop's idle hint, so it cannot
      tell which. So: infinity with an action that sleeps (`suspend`,
      `hibernate`, `hybrid-sleep`, `suspend-then-hibernate`, `sleep`) is NOT READ, except with both sleep targets masked, which stays fine
      (nothing can sleep the machine); infinity with an action that ends the machine (`poweroff`, `halt`, `reboot`, `kexec`) is NOT READ
      always (masked sleep targets do not stop it). Never missing for infinity, and never fine but for the masked-sleep case. The record
      keeps no number for it.
    - A `systemctl` that is not there (exit 127, nothing printed: an elogind machine has loginctl and none) is told from one that is there
      and gave no answer. Not there: the targets cannot be masked, so a suspend is missing, as before. No answer (no words, one word, a cut
      word, an error, out of time, no exit line): the read failed, so a suspend or hibernate is NOT READ, never missing. The script prints
      the exit of that read as digits (`setup-maskexit`); its words are read as masked, open (two known unit states) or unknown.
    - Text a host printed (the sessions list, the types, the pmset block) goes on through `pt` (`printf "%s"` and a bare echo for the line end),
      never through `echo`: an echo that reads backslash escapes (dash's, macOS's sh) would read a user name such as `DOMAIN\carol` as an
      escape and cut the list there, so ids after it were never asked about. The script text may hold no backslash, hence the bare echo.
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
  the whole Check, where a hang in an exec of its own ends only that exec (bounded by `REMOTE_SETUP_TIMEOUT_MS`, 20 s; each POSIX read is
  bounded by `timeout 3` where there is a `timeout`, so the five reads of a Linux machine, 15 s at the most, end inside it with 5 s for the ssh connection). Cost: one more ssh exec per
  passed Check (about 0.1 to 0.7 s, measured below); about 20 pinned exec-order tests were updated to name it. The exec also runs in the
  Check that a tab's start makes after an app update (`updateHelper`, also when it only reads the ssh shell): that tab waits the same
  fraction of a second, and up to 20 s where a read on a Mac hangs, inside the 300 s that update is given; the next Check refreshes the
  reading anyway, so this is accepted and not skipped.
- What is logged: one line per Check, `[remote-helper] setup <first 8 characters of the machine id>: desktop fine, sleep missing`.
  States only: no user name, path, user id or host, and nothing the machine printed.

### What is NOT shown

Nothing. `RemoteMachineView` is unchanged: no screen reads the field. The five states exist so stage 8 (a row on the machine's
card) and stage 9 (what to do about each) have something true to show. The length of a sleep that reads missing is kept
(`sleepSeconds`: the mockup's "Sleeps after 10 min"). Not kept, and so not available to stage 8: powercfg's battery (DC) value,
whether a Windows start of 2 is delayed, a Linux desktop's own automatic suspend (a Linux machine with a desktop session reads as not
read, never as fine), and whether Windows hibernation is on. A suspend with an `IdleActionUSec` of `0` is not missing (logind never takes it): it reads as `ignore` does, with no number. With `infinity` it is not read (logind may take it at once or never), fine only with both sleep targets masked. A WSL distribution or a container reads sleep as not read.

A desktop started by `startx` from a text login keeps its logind session Type of `tty`, so it reads as no desktop session, and `ignore` with open sleep targets reads fine there while that desktop's own power manager can still suspend the machine.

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
  lines and 64 bytes; its exit status says nothing of the words (a masked unit exits 1) and is kept as digits only to tell a systemctl that is
  not there (127) from one that gave no answer.
- `systemd-detect-virt --container --quiet` (Linux): asks whether the machine is a container (a WSL distribution with systemd among them).
  Nothing is printed; only its exit status is kept, as digits. Under `timeout 3`, like the others; an absent program exits 127 and changes nothing.
- `loginctl list-sessions --no-legend`, then `loginctl show-session <ids> -p Type` (Linux): the ids are the host's own words, so one that
  is not letters and digits is never passed on: it is marked, and the script then prints no `ok` and asks for no type at all. The same
  for a list of more than sixteen ids (the list is read as far as a seventeenth line). Only a fixed `ok` line and the `Type=` lines of the
  answer are kept, as hex, at most 300 bytes.
- The registry value `HKLM\SYSTEM\CurrentControlSet\Services\sshd` `Start` (Windows): a read through .NET (`Registry.GetValue`),
  printed as hex, at most 16 bytes. And the number of processes named sshd (`Process.GetProcessesByName`), printed as a number.
- `powercfg.exe /query SCHEME_CURRENT <two fixed GUIDs>`, run twice, for the sleep timeout and the hibernate timeout (Windows):
  started by its full path in the system folder (not by a name on the Path), no shell, no input, ended after 3 s; only the matches of
  `0x` and eight hex digits at line ends are kept.

Every read is bounded (a script-level `timeout 3` where the system has one, the exec's 20 s everywhere), reads its standard input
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
  `setup-sh.test.ts` on a real sh with stand-in launchctl, pmset, loginctl, systemctl, systemd-detect-virt and uname, which runs on the Linux and macOS legs only).
- An old record reads as not read; a Check that fails keeps the earlier reading; the Windows record the same
  (`machines-windows-provision.test.ts`); nothing the reading prints is logged beyond the three states; nothing is on screen.
- The review round's tests, each written red first and its own commit: a laptop's adapter sleep (the stand-in `pmset` prints a battery
  block and an AC block; `setup-sh.test.ts`, which runs on the Linux and macOS legs only), the Linux targets and sessions (masked,
  desktop, no session, a hostile session id, a failing list), `sleep` as an idle action, `sleepSeconds` in every parser and in the
  record's reader, the Windows sshd count and hibernate timer, the Windows script's own text (the powercfg function, no variable named
  n, d or i: PowerShell names have no case, and the script's own N, D and I are uppercase), and the live fact's own checks (powercfg's
  AC index by its place, not by a match on any line that ends in zeros).
- The second review round's tests (the recheck of the first fix), each red first and its own commit: the log test's machine id (every id the
  test file draws now starts `600f312d`, so the old match failed on every run until the id was taken out; it no longer fails by chance),
  an idle wait of `0` or `infinity` (the `infinity` half was re-ruled in the third round, below), a systemctl that is not there against one that gave no answer (parser, record, the script's own text
  and, on a real sh, exits 127, 1 and a hang ended at `timeout 3`), seventeen and twenty-two sessions, exactly sixteen, and hostile ids
  (never handed to a command, and then no `ok`), and a WSL distribution and a container (the probe's word, and the detect read's exit
  of 0, 1, 127 and 124, through the parser, the record and the real sh). `setup-sh.test.ts` is HOST QUARANTINE: it was not run on the
  owner's machine; the script's text was checked with `sh -n` and `bash --posix -n`, and its session function with function stand-ins.
- The third review round's tests, red first and its own commit: an idle wait of `infinity` for every action that sleeps and every action that
  ends the machine, with the sleep targets masked, open, with no systemctl, with no answer and with no exit line, each with no session, a
  text login, a desktop and no answer about sessions (not read everywhere, fine only for a sleeping action with both targets masked, never
  missing), over the whole product as well; `0` keeps its own block. Two mutants, each red: no not-read for a sleeping action with
  infinity (2 failed), infinity with an ending action read as missing (3).
- Mutants, each red under the tests: an unknown launchctl exit read as missing (13 failed), a failed Check forgetting the earlier
  reading (1), the host in the log line (4), a failed exec read as missing (8).

### What each runner read (the dispatch-only remote host facts job, fact F25: runs 50741198477 on 8431cce5d, 50745296474 on 672f054c2 and 50758999467 on 0854cb9a5)

The job runs the app's own `setup` script on each runner twice: as a process of the job, and through the runner's own sshd the way
a Check runs it; it records the raw words of each tool beside the state read from them. A state may be fine only with the tool's
own words to show it.

- macOS 15 (arm64): desktop FINE (`launchctl print gui/<uid>` exit 0, `type = login`: the hosted runner signs a user in), sleep FINE
  (`pmset -g`: ` sleep 0 (sleep prevented by powerd, addonsd)`; `pmset -g custom` `sleep 0`). The first run read the sleep as NOT READ:
  the script's `head -n 1` keeps the line's own line end, which the reader took for more text. Mended in 672f054c2 (red test 38f065932);
  the second run read fine. No runner here has no desktop, so the missing case (125) is measured by the documented text only.
- Windows (Server 2025, x64, and Windows 11 on Arm): ssh start MISSING (`Start` 3: the runner's sshd is Manual and Running), sleep FINE
  (powercfg of the High performance scheme: five values `0x00000000 0xffffffff 0x00000001 0x00000000 0x00000000`, AC 0).
- Linux (Ubuntu): sleep FINE (IdleAction `ignore`; IdleActionUSec `30min`, which is kept only beside a sleep that reads missing).
- Time through the sshd (median of three, run 50745296474): the probe 222 ms on the Mac, 209 ms on Ubuntu, 333 ms on Windows x64 and
  640 ms on Windows on Arm; the setup exec 133, 124, 328 and 625 ms. A passed Check has one more exec. Run 50745296474 was green on all
  its jobs (the full suite on Ubuntu, macOS, Windows x64 and Arm, with the quarantined files).

The first fix round (review of stage 7, tip 0854cb9a5) was run twice, once for each kind of job, and both were green:

- Run 50758145485 (helper and remote helper e2e): 20 jobs green. They include the six remote-helper e2e jobs, which run real Checks over
  ssh, so the setup exec ran end to end on all six legs.
- Run 50758999467 (windows tests, posix tests, remote host facts): 23 jobs green. The full suite passed on Ubuntu and macOS (2562 files
  each; `setup-sh.test.ts` 18 tests on Ubuntu, and on macOS 16 with the 2 timeout hang cases skipped, as that runner has no `timeout`),
  on Windows (parts 1 to 4, x64 and Arm), Build, the four host-facts jobs and Codex.
- What fact F25 read, per runner (the direct and the sshd route agreed): macOS arm64, desktop fine (exit 0) and sleep fine (the AC block's
  `sleep 0`); Linux x64, sleep fine (IdleAction `ignore` with `30min`, both targets `static`, one session of Type `unspecified`, so no
  desktop); Windows x64 and Windows 11 Arm, ssh start MISSING (`Start` 3 with one sshd process, and 3 through the sshd) and sleep fine (the AC
  value 0x00000000 on both the sleep and the hibernate timers). The setup exec's median through the sshd: 113 ms (Linux), 296 (Mac), 495
  and 499 (Windows x64 and Arm).
- Not shown on any runner (all four are always on, with no desktop but the Mac's): the PowerShell outer shell, a Mac or Linux machine that
  reads missing, a Windows `Start` of 2, a hibernate timer above 0, a Linux desktop session, a container, and WSL. Those rest on the
  documented formats and the unit and real-sh tests.

The second fix round (tip 1ff0710e8) was run once, with every job kind selected: run 50770215556, completed, 36 jobs green and 22 skipped (the
kinds not selected), none red. The full suite passed on Ubuntu and macOS (2562 files each); `setup-sh.test.ts` ran 30 tests, all passed on
Ubuntu, and on macOS 26 passed and the 4 that need a `timeout` program (the hang cases) were skipped, as that runner has none. Windows (parts 1
to 4, x64 and Arm), the four host-facts jobs, the helper jobs and the six remote-helper e2e jobs (real Checks over ssh, so the setup exec with its
new Linux reads ran end to end) were green. Fact F25 read the same states as before on each runner (macOS: desktop fine, sleep fine; Ubuntu: sleep
fine; both Windows: ssh start missing, sleep fine), with the new Linux reads in the answer: `setup-container 1` (`systemd-detect-virt` says no
container on the hosted VM), `setup-maskexit 0` (both targets `static`), and one session listed (Type `unspecified`). The setup exec's median
through the sshd: 152 ms (Linux), 309 (Mac), 476 and 745 (Windows x64 and Arm). Not shown on any runner: a container (exit 0), WSL, a systemctl
that is not there (127), a wait of 0 or infinity, and more than sixteen sessions; those rest on the unit tests and on `setup-sh.test.ts`'s stand-ins.

The third fix round (the `infinity` re-ruling and the `startx` sentence; no reading, script or screen changed beyond the one rule) was run once
on its code tip 3a0592048, with every job kind selected: run 50803133892, completed, 36 jobs green and 22 skipped, none red. (Run 50783743034,
on b8124eaea, the commit before the test guard arrived on the branch, was green as well.) The full suite passed on Ubuntu and macOS (2563
files passed and 29 skipped each); `setup-sh.test.ts` ran 30 tests, all passed on Ubuntu, and on macOS 26 passed and the 4 hang cases that need
a `timeout` program were skipped. Windows (parts 1 to 4, x64 and Arm), the four host-facts jobs, the helper jobs and the six remote-helper e2e
jobs were green. Fact F25 read what it read in the second round on every runner (macOS: desktop fine, sleep fine; Ubuntu: sleep fine, with
`IdleAction=ignore`, `30min`, both targets `static`, container exit 1 and one session of Type `unspecified`; both Windows: ssh start missing,
sleep fine). The setup exec's median through the sshd: 175 ms (Linux), 211 (Mac), 539 and 765 (Windows x64 and Arm). A wait of `infinity` is
not shown on any runner (a runner's logind answers `30min`); it rests on the unit cases, each red under its mutant.

No user guide, tip or changelog line changes: a user can see nothing.
