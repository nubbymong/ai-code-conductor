## 2026-12-24 -- Every terminal on this computer is held by the session helper

HLPR44 (2.1.3-beta.44).

- Terminal only tabs, partner terminals and assistant sessions all start
  through the session helper. Both switches are gone from Settings. The saved
  values stay in the settings file and are neither read nor written, so an
  earlier version finds its own choice. The one-time step that moved the
  sessions switch to on is gone, and so is "Off" on Machines and Services.
- A terminal the helper cannot hold opens the usual way, with the same
  program, arguments, folder and environment, and its tab says so with the
  reason: in the start's note, or in the tab's toast when the hold fails after
  the terminal was taken. The note rides on the terminal it started (no list
  of tabs), and waits behind a notice that needs an answer, a canvas decision
  not delivered included.
- Nothing of the usual way is removed: it is what a tab falls back to.

### How a plain terminal ends

A plain terminal or partner terminal the helper holds ends what the usual way
ends and leaves running what the usual way leaves. A Claude Code or Codex
session keeps the whole-tree end it had. Read in the code of node-pty and the
app, and compared both ways on three systems by
`tests/live/plain-terminal-limits.live.ts`.

| | tab closed | shell exits | app quits | app killed |
| --- | --- | --- | --- | --- |
| Windows, usual | what is on its console ends; what has a window or console of its own runs on | all runs on, what is on its console until the app closes | as a tab closed | as a tab closed |
| Windows, held | as usual | what is still on its console ends (the one difference); the rest runs on | as usual | the terminal is kept for the next start; after 2 minutes, as a tab closed |
| macOS, Linux, usual | hangup to the shell, which passes it to its jobs; `nohup` and `setsid` run on | jobs run on | the system hangs the terminal up | as when the app quits |
| macOS, Linux, held | as usual | as usual | as usual | the terminal is kept for the next start; after 2 minutes, as a tab closed |

- The difference on Windows: a console lives only while something holds it
  open, and a finished held terminal leaves no console host and no process of
  the helper's behind, so the console closes with the shell.
- When the holder itself is ended: on Windows what is on its console ends and
  the rest runs on; on macOS and Linux the system hangs the terminal up, as
  when the app ends.
- The holder says it can do this with the capability `usual-end`, last in its
  list, and takes `usualEnd` in a launch. A holder that does not offer it (one
  of an earlier version still running) is given no plain terminal: it starts
  the usual way, with one line in the app log and no note in the tab.
- A finished terminal whose programs run on leaves no holder, no console host
  and no record, and neither the tray nor Services counts it.

### What was read

On the hosted runners, before the mends above. A plain terminal, usual way
then helper, median (min to max) in ms:

| item | Windows | Linux | macOS |
| --- | --- | --- | --- |
| typing | 0.3 (0.3-15.8) / 0.4 (0.3-15.9) | 0.2 (0.1-0.5) / 0.2 (0.2-0.6) | 0.3 (0.1-0.6) / 0.4 (0.2-2.6) |
| paste of 1 MiB, seconds | 62.4 (61.3-62.4) / 64.6 (61.9-64.6) | 50.0 (49.9-50.0) / 49.9 (49.9-49.9) | 57.6 (57.3-57.6) / 59.2 (56.9-59.2) |
| 20,000 lines | 139 (138-166) / 148 (147-149) | 116 (98-121) / 96 (93-102) | 213 (180-267) / 77 (67-78) |
| editor, start to first screen | 124 (115-545) / 157 (142-173) | 6 (6-526) / 37 (36-42) | 25 (24-57) / 118 (69-187) |
| editor, leaving | 1076 (1071-1101) / 107 (86-111) | 1.3 (1.3-2.3) / 1.8 (1.7-1.9) | 1.0 (0.9-1.4) / 1.4 (1.2-1.7) |
| Ctrl+C until a build is silent | 17.7 (15.6-56) / 19.4 (15.4-21) | 2.6 (2.5-3.3) / 2.6 (2.5-3.0) | 1.1 (1.0-1.3) / 1.1 (1.0-1.2) |
| program that ends at once | 1074 (1069-1081) / 106 (103-186) | 27 (25-29) / 60 (57-66) | 42 (39-109) / 181 (81-219) |

Samples each way: typing 100, paste 2 (its median is the higher of the two),
20,000 lines 3, editor 5, Ctrl+C 5, a program that ends at once 20.

Linux and macOS saw all 20,000 lines each way; on Windows one run of each way
has seen 19,999 (recorded, not asserted). No output of a program that ends at
once was lost either way.

### Why a held terminal started slower

Read with time stamps inside the holder on Linux and macOS. The start waited
for `hold --detach` to see the holder's record, which it looked for every
25 ms; on the macOS runner even a 2 ms sleep took 10 to 15 ms. The holder now
says when its record is written and the start waits for that word; the exit
waits for the output's end the same way. With the look every 2 ms, a program
that ends at once read (median, usual / helper) 28 / 37 ms on Linux, 44 / 71
on macOS and 1098 / 176 on Windows.

With every mend in, the last comparison in CI read, usual / helper, 29 / 37 ms
on Linux, 42 / 45 on macOS and 1098 / 126 on Windows (helper: 112 to 350). The
measure runs from the start to the exit, so the end counts in it, and the live
test now reads the start to the first bytes, the start to the output and the
output to the exit apart. Held on Windows, the end takes at most 13 ms: the
spread between runs and samples is all in the start, before the first bytes.
The held median of 264 ms that an earlier run read on Windows did not come
back. No sample came near the 2 s limit of the end's wait for the console's
last output, so the limit is as it was.

The quit question with the real Claude Code and the terminal memory test were
read the usual way only: neither job holds a terminal through the helper, so
they are no proof for held terminals.

### Left as it is

- A held terminal takes a little longer to bring a program up than the usual
  way. In the same comparison a full-screen editor's first screen came, at the
  median of five, 8 ms later on Linux, 13 ms on macOS and 18 ms on Windows. A
  program that ends at once was 8 ms later held on Linux and 3 ms on macOS, and
  sooner on Windows (126 ms against 1098).
- On Windows, a program left on a held terminal's console ends when its shell
  does, as in the table.

ADR-009 note: which program holds a terminal changes for every tab. A tab that
asks for administrator rights, and a start given as one line of arguments,
never go through the helper. The environment goes to the holder over its own
endpoint; the app writes it to no file and no log (a plain terminal has no
kept record, and a refusal names no variable and no value). A plain terminal's
programs can now outlive its holder where they outlive the app without the
helper. No new channel; the answer of `pty:spawn` gains one optional text
field (`notHeld`). For the pass before stable: can another program of the same
user put itself where the helper is looked for; does a plain terminal's
environment reach a file or a log; does an elevated tab ever go through the
helper; can anything but a plain terminal's launch ask for the usual end.

A helper that reads Failed, whatever it failed at, is tried again by Start on
This computer's card in Services or Run self-test on Machines.

### Lines for the beta.44 entry

- What is new: Every terminal is kept by the session helper, plain ones too.
  The two switches for it are gone.
- What is new, if a second line is wanted: A plain terminal still ends what it
  ended before: what you started from it in a window of its own, or kept from
  a hangup, runs on.
- App knowledge, Feature Guide, tips, README, user guide and helper/README are
  changed in this pull request. The pictures' seed no longer switches the
  helper on.
