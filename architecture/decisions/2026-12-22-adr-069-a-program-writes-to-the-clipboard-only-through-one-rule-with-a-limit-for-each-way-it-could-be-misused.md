# ADR-069: A program writes to the clipboard only through one rule, with a limit for each way it could be misused

- Status: Accepted (2.1.3-beta.42, issue #854)
- Date: 2026-12-22
- Related: ADR-009 (adversarial review), ADR-032 (pictures reach a CLI by its own clipboard paste; this ADR replaces what
  it says of OSC 52), ADR-045 (the harness contract), ADR-050 (one session contract), ADR-067 (the list of differences
  between a session on another machine and a local one, entry N9), `docs/remote/helper-threat-model.md` (what a remote
  host can do to this computer)

## Context

A program in a terminal can ask the terminal to put text on the clipboard, by writing an escape sequence into its
output (OSC 52). On this computer a program has other ways to do that; on another machine this is the only way its
copy can reach the clipboard of the computer the user is at. The app took none of it, so what was copied there never
arrived, although the program could say it had copied.

Taking it opens a door from another machine to this computer's clipboard. Whatever can put bytes on a terminal can
send the sequence: the program, a file it prints, a server it talks to, a log it follows. A clipboard is read by the
next paste, wherever that paste goes, so a write nobody asked for can put a command where the user means to paste
something else.

## Decision

Every terminal takes OSC 52 through one rule (`src/shared/program-clipboard.ts`), for every assistant and for a plain
shell, on this computer and on another. The window applies it; main writes, through one channel
(`clipboard:writeProgramCopy`). Each limit is there for a reason, and each has a test that fails without it.

| Limit | Why |
|---|---|
| A write only; a query is answered with nothing | Answering one would hand whatever is on the clipboard to the program that asked. |
| The `c` selection alone | It is the clipboard the user's paste reads. The others are not asked for by any program this app runs. |
| Text only (valid UTF-8), at most 100,000 bytes | A clipboard write is something a person meant to paste. The bound is Codex's own, and keeps a flood of output from filling the clipboard. |
| Control characters other than tab and newline removed | A pasted escape sequence or carriage return can do something in the terminal or program it is pasted into, such as end a bracketed paste or submit a line. |
| From the tab in front of a focused window | A tab the user is not looking at has no copy of theirs to deliver. |
| Within 2 seconds of the user's own click, right press or copy key that the program in that tab is given | A program's copy follows its own input, so input it was not given can be followed by none of its copies: a click while it does not use the mouse, or with the key that selects in the app; a right press with Shift held or on a selection of the app, which the app keeps for its own menu or copy (any other right press counts, also where it opens the app's menu); a chord the terminal does not send on. Output alone can then write nothing: the input is read from the window's events and the terminal's own key event, which no output can make. A release that has not come is not waited for past a lost focus or a new press. |
| Main checks the sender and the text's shape again | The channel is the app's own window's, and what it accepts is what the rule gives. |
| Nothing copied is logged | It can be anything the user copies, secrets included. |

A write that is dropped from a tab on another machine says so there, `Copy not taken`, once in a tab, with the rule in
its hover. A tab on this computer drops it without a word: a program here has the clipboard itself, so nothing is lost
(a tab here that was connected elsewhere by hand, with a typed ssh, gets no word either).

The key that copies is Ctrl+C, plus those an assistant's package declares (`copyKeys`; Codex declares `o`, its Ctrl+O).
It is read from xterm's `onKey`, so a chord the app claims for itself (Ctrl+Shift+C) or one the terminal sends nothing
for (Ctrl+Insert, its own copy) is none. No assistant is named in the rule or in the view.

For Codex to send its copy from another machine it must know it is reached over the network. The session helper
starts it with no SSH variable on Linux and macOS, so its remote launch sets `SSH_TTY`, as OpenSSH does
(`src/main/providers/codex/over-ssh-env.ts`). Codex 0.179.0 then does the rest of what it does over SSH: it reads no
text clipboard there and links no local image, turns off primary selection and its local resume report, uses narrow
ambiguous width on Windows, asks the terminal's identity on Linux and macOS, no longer looks for the desktop session
through `XDG_SESSION_ID` when it watches for a screen lock, and prefers a sign-in by device code to opening a browser
on that machine (a company gateway's or configuration server's sign-in; the app's own sign-in tab there already asks
for a device code). Claude Code and plain shells are started as before.

A take-over's replay carries no OSC 52: the app that ran before took it or did not then.

## What the limits do not stop

Said plainly, so that the pass judges the real rule. A program in the tab in front that writes just after the user
clicks or presses a copy key that the program is given there is taken: the app cannot tell the user's copy from another
write in those 2 seconds. Ctrl+C is also how a program is interrupted, so it opens the same 2 seconds. The limits narrow the
door to the tab the user is working in and to moments they act in it; they do not make the program in that tab
trusted.

## ADR-009

This change takes a path ADR-009 names (IPC and preload) and lets a remote program act on this computer. The
adversarial pass is required. It is held to the one round before stable, by the main session's ruling for this
beta; it has not been run for this change.

## Not chosen

- Asking the user before each write: a copy is made to be pasted at once, and a prompt on every copy would be
  answered without reading.
- Taking it only from a session on another machine: two rules where one serves, and a program on this computer that
  has no other way to the clipboard would still not reach it.
- A setting to turn it off: none is asked for. It can be added without changing the rule.
- Setting the SSH variables for every session the helper starts: plain shells and Claude Code are left as they were.
