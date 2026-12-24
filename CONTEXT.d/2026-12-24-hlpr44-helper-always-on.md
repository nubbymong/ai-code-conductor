## 2026-12-24 -- Every terminal on this computer is held by the session helper

HLPR44 (2.1.3-beta.44).

- Terminal only tabs, partner terminals and assistant sessions all start
  through the session helper. Both switches are gone from Settings. The saved
  values stay in the settings file and are neither read nor written, so an
  earlier version finds its own choice. The one-time step that moved the
  sessions switch to on is gone, and so is "Off" on Machines and Services.
- A terminal the helper cannot hold opens the usual way, with the same
  program, arguments, folder and environment, and its tab says so in the
  start's note, with the reason. It is not written into the terminal, where a
  new terminal's first screen or a shell's first command would erase it. The
  note rides on the terminal it started (no list of tabs), and waits behind a
  notice already on show.
- Nothing of the usual way is removed: it is what a tab falls back to.

Known limits, read on the hosted runners before the switches went. A plain
terminal, usual way then helper, median (min to max) in ms:

| item | Windows | Linux | macOS |
| --- | --- | --- | --- |
| typing | 0.3 (0.3-15.8) / 0.4 (0.3-15.9) | 0.2 (0.1-0.5) / 0.2 (0.2-0.6) | 0.3 (0.1-0.6) / 0.4 (0.2-2.6) |
| paste of 1 MiB, seconds | 62.4 (61.3-62.4) / 64.6 (61.9-64.6) | 50.0 (49.9-50.0) / 49.9 (49.9-49.9) | 57.6 (57.3-57.6) / 59.2 (56.9-59.2) |
| 20,000 lines | 139 (138-166) / 148 (147-149) | 116 (98-121) / 96 (93-102) | 213 (180-267) / 77 (67-78) |
| editor, start to first screen | 124 (115-545) / 157 (142-173) | 6 (6-526) / 37 (36-42) | 25 (24-57) / 118 (69-187) |
| editor, leaving | 1076 (1071-1101) / 107 (86-111) | 1.3 (1.3-2.3) / 1.8 (1.7-1.9) | 1.0 (0.9-1.4) / 1.4 (1.2-1.7) |
| Ctrl+C until a build is silent | 17.7 (15.6-56) / 19.4 (15.4-21) | 2.6 (2.5-3.3) / 2.6 (2.5-3.0) | 1.1 (1.0-1.3) / 1.1 (1.0-1.2) |
| program that ends at once | 1074 (1069-1081) / 106 (103-186) | 27 (25-29) / 60 (57-66) | 42 (39-109) / 181 (81-219) |

All 20,000 lines arrived through the helper on each system (one usual-way run
on Windows saw 19,999), and no output of a program that ends at once was lost
either way.

Left as it is, because only a change in the helper's own code mends it:

- A held terminal ends every program it started when its tab closes, at
  `exit` and at a quit. The usual way can leave one running that has a window
  of its own or is kept from a hangup. `tests/live/plain-terminal-limits.live.ts`
  reads it on each system; Known issues says it.
- A held terminal takes longer to start where the table says so.
- An environment with two names that differ only in capitals is refused, so on
  macOS and Linux every tab then starts the usual way, and says so.

Also open:

- A helper that did not say its version is not tried again until the app
  starts again. A copy that failed is retried, and a failed self-test can be
  run again from Machines.
- Where a holder is taken and the hold then fails, the line is still written
  into the terminal.

ADR-009 note: which program holds a terminal changes for every tab. A tab that
asks for administrator rights, and a start given as one line of arguments,
never go through the helper. The environment goes to the holder over its own
endpoint; the app writes it to no file and no log (a plain terminal has no
kept record, and a refusal's reason names no variable and no value). No new
channel; the answer of `pty:spawn` gains one optional text field (`notHeld`).
For the pass before stable: can another program of the same user put itself
where the helper is looked for; does a plain terminal's environment reach a
file or a log; does an elevated tab ever go through the helper.

### Lines for the beta.44 entry

- What is new: Every terminal is kept by the session helper, plain ones too.
  The two switches for it are gone.
- What is new, if a second line is wanted: Closing a terminal, or quitting,
  now ends everything a plain terminal started, programs in their own windows
  included.
- App knowledge, Feature Guide, tips, README, user guide and helper/README are
  changed in this pull request. The pictures' seed no longer switches the
  helper on.
