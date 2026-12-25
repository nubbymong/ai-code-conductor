## 2026-12-23 -- FLT43: the first contact with a Windows machine, and a lost Ctrl-C on zsh

The fifth pull request of the small faults lane.

First contact. Add and Check ask the Linux question first unless the machine is
known to be Windows, and its script was in the command line. On a Windows
machine whose ssh shell is cmd.exe, cmd.exe split that line at its own
operators and ran pieces of the script as commands, and ssh ended with 255.
Adding worked all the same, as the Windows question followed.

The mend. The probe alone is now `/bin/sh -s` and its three values, and its
script is the first line of the exec's input. Each value is 32 hex characters,
checked before ssh starts, so the command holds nothing cmd.exe reads as its
own. In a container reached with the saved sudo password, the password's line
goes first and the script's after it: one function joins them (execInputHead),
used at both places that write an exec's input. The other order would hand the
password's line to the container's shell, so tests hold the order. Every other
script's command is as it was.

The script begins `exec </dev/null`, so nothing it starts reads or waits on the
input its text came on. The programs it starts, by line of
src/main/remote-helper/scripts.ts. These had no closed input of their own
before: id (227, 557, 850, 851), ls (230, 237, 238), dirname (238), cat (240,
of a file), uname (622, 634, 636, 655, 843, 844), sw_vers (622), getent (851); wc,
head, od, tr and cut read a pipe or a named file. Already closed with
`</dev/null`: scutil (634), hostname (635), loginctl (555 to 557), codex and git (the
review reads, from 703), claude (866) and the login shell (869).

What a Windows machine answers the probe (the live reading `<row>-sh-probe`),
before (run 51432994118) and after (run 51451635731), both Windows runners:

- cmd.exe: before, exit 255, "The system cannot find the path specified." and
  "'return' is not recognized ..."; after, exit 1 and the first line alone.
- PowerShell: exit 1 both times, and the one thing not recognized is /bin/sh.

That one line is now read as cmd.exe's (shellNamedBy), as the pieces' "is not
recognized" words were before: the sentence about a machine where neither
question was answered still names cmd.exe, and a link lost just after the line
still goes on to the Windows question. Only as the whole line; a Windows in
another language says it in its own words, and none is read there.

Time of the probe's exec alone, both ways in turn on each runner, three each,
in ms, before / after (run 51451635731):

- Linux x64 232 235 228 / 231 230 228; arm64 253 253 254 / 255 254 257.
- macOS arm64 405 330 390 / 357 335 391; x64 1128 1035 993 / 1009 1013 960.
- Windows x64, cmd.exe 164 167 165 / 169 167 167; PowerShell 831 835 822 /
  814 819 828.
- Windows arm64, cmd.exe 246 229 231 / 228 232 226; PowerShell 1570 1506 1543 /
  1550 1504 1530.

A whole Add in the same checks, run 51432994118 / run 51451635731, in ms: Linux
x64 3984 / 3269, arm64 1637 / 1669; macOS arm64 2586 / 2565, x64 5644 / 6576;
Windows x64 cmd.exe 11151 / 11909, PowerShell 14853 / 14246; arm64 cmd.exe
15458 / 14778, PowerShell 20875 / 20291. These move more from run to run than
the probe's whole time differs.

Second, the lost Ctrl-C. A reading only, on both macOS runners (zsh, run
51451635731): SIGINT sent to the login shell alone while the After connecting
command's program runs, which is what a Ctrl-C pressed before the program has
the terminal does.

- As it is: the stop waits for the program, which runs on. A Ctrl-C typed then
  reaches it: a program that asks "really quit?" asked, and got its answer.
- With zsh's TRAPS_ASYNC set around the command: the stop runs at once, and the
  new shell takes the terminal from the running program. It is left out of the
  foreground, and the asking program saw neither the next Ctrl-C nor its answer.

So the guard stays as it is, and the fault is closed as zsh's own; zsh does the
same with a command typed at its prompt. The reading was made
once and then removed from the live checks; what it said is above.

Third, what a red run of the remote app check leaves. Run 51451635731 ended
red once on Windows x64: a click the app's window did not answer just after a
restart. The cause is not known; the job kept nothing that could say it. Now,
when a test of tests/e2e/remote-app-machine.spec.ts ends red, and only then,
the folder the job uploads gets the end of the app's log and of its freeze
record, the test's error context and one picture of the window (bounded to
5 s), the texts scrubbed, and nothing of it where a text holds the run's
password (tests/e2e/helpers/red-evidence.ts). No retry and no longer wait.

Not checked: the app was not run by hand on a developer computer; no Windows
machine where `/bin/sh` is a path cmd.exe finds; no login shell whose start-up
file reads its input (there the helper's upload, which has always gone on the
input, would fail too).

ADR-009 note, for the one pass over the release candidate: this changes how the
first contact's ssh command is built and what is written on its input, the
saved sudo password's order included. What to try: get a character cmd.exe
reads into that command; get the script's line in front of the password's line;
get the password into a command line, a log line or an error.

Left: the lane's last pull request writes the line below into the app.

Surface lines:

- Known issues: none goes, none comes. The entry for a Ctrl-C missed just as an
  After connecting command starts a program stands as it is ("press Ctrl-C
  again").
- Tips: none.
- Changelog, 2.1.3-beta.43:
  - "Adding a Windows machine whose ssh shell is cmd.exe no longer runs pieces
    of the app's Linux question there as commands."
