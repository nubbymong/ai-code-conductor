## 2026-12-25 -- UNI44 PR 6: a setup token for your own machines, and a computer with no key store

**The setup token.** An account of an assistant whose package makes one (Claude
Code: `claude setup-token`) has a Setup token row on the Accounts page. Make
runs the program's own command in a hidden terminal; the token is read from its
screen in main, kept in the app's credential store, shown once by its start with
Copy, and handed to the unmodified program on each ticked machine. On a machine
the token is in the environment of the session it is used for, so the programs
that session starts can read it, those your login shell's start-up files start
among them; it is never written to a file there, never on a command line and
never in a log. Through a login shell it comes in under a name of the app's own,
and the shell names it just before the program; where it did not come in,
nothing is started and the tab says so. It is asked for again right before the
launch is sent (a token replaced for the same account meanwhile is the one
used), and the app lets the value go once the holder has answered the launch. A
start that ends before its launch goes out holds it until its tab is closed or
started again. The app sends no request with it. The variables that outrank a sign-in are
cleared for that start. A tab
on the token names the token's account and reads signed in, also after an
attach. A new tab on a machine asks which account when two or more are signed in
or ticked there, and starts on a ticked one when it is the only account there. A
row whose token no start takes says why. A config with an After connecting
command or a container takes none, nor does a session an older version left
under tmux. On a Mac only the primary account can make one. A folder a token
signs in on a machine is marked past the first run when it has no settings file
of the program yet. A program's own words (the command, the variable, how its
output reads, the first run mark) are in its package; core keeps and hands on.

**A computer with no key store.** See ADR-072. A password, a GitHub sign-in or a
protected note saved there is asked about first.

**Also.** The repeated reads of the held sessions (the Accounts page, the title
bar and the open Services page) start no program: they read the holders'
records. A sign-in under way shows its address and code once. An account on a
Mac you added that is signed in only through that Mac's keychain is said so. An
account of a Mac keeps the sign-in it has; no new way to sign in there.

### ADR-009 note: every place the token is in

| Where | How long |
| --- | --- |
| The app's credential store file, encrypted with this computer's key store | until Delete, Replace or the account's removal |
| The daily copies of that file (encrypted the same way) | up to 7 days after it changes |
| Main process memory: the hidden terminal while it is made, a start of a tab until its launch is answered (where it ends before its launch goes out, until its tab is closed or started again), Copy | the step it serves |
| This computer's clipboard, after Copy (and its history, where the system keeps one) | until something else is copied or the history is cleared |
| The start request to a machine, over the app's ssh connection's input | the request |
| The session helper's memory on that machine | the start, at most as long as the session |
| Through a login shell: the environment that shell starts with, so of every program its start-up files start | as long as they run |
| The environment of the started program there, and of every program it starts | as long as they run |

Never in a file, an argument of a program here or on the machine, a log line, an
error or an answer to the window. The window holds only the first part every
token begins with.

A person with this computer, signed in as its user, can read it: the store opens
with that user's key store, and Copy puts it on the clipboard. A person with a
machine, signed in as the same account there or as an administrator, can read it
from the environment of the session's programs.

### Proof

Unit tests with a stand-in program (make, keep, refuse, launch, tick). Live cases
with a made-up value, by name; which shells and machines passed them is written
at the merge, from the run on this branch.

- `remote_helper_e2e`: "a setup token reaches its program in its environment
  alone: no argument of a process there, no file and no log line holds it";
- `remote_helper_e2e`: "a setup token start through bash, zsh and dash: the
  program has the token and the terminal, and no token starts nothing";
- the Windows machine check: "a setup token under (each shell) is in its
  program's environment, on no command line and in no file of the helper's";
- the real program with a made-up token (`claude_rc_version`): "a setup token: with what outranks it
  cleared, as a start on a machine clears it, the CLI sends the token and nothing
  else".

Not proven: an approval in a real browser and a real account; a start against the
service with a real token; a Mac you added; a real Linux desktop with no key
store (the engine's behaviour there is from Electron's source).

Left for later: a private window for this sign-in and the others (the program
opens the browser itself, so the row names the account), a token for Codex, a
page that lists tokens.

## Lines for the beta.44 entry

What is new:

- An account can have a setup token, and a machine can use it.
- On a Linux computer with no key store, the app says how a password, a GitHub
  sign-in or a protected note is kept there before it saves one.
- The app no longer starts the session helper's program again and again while it
  is open.
- An empty tick box is dark in the dark theme.

app-knowledge, tips, README, PRIVACY and the user guide are written in this pull
request (one new tip: `tip.setup-token`).
