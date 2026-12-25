## 2026-12-25 -- UNI44 PR 6: a setup token for your own machines, and a computer with no key store

**The setup token.** An account of an assistant whose package makes one (Claude
Code: `claude setup-token`) has a Setup token row on the Accounts page. Make runs
the program's own command in a hidden terminal; the token is read from its screen
in main, kept in the app's credential store, shown once by its start with Copy,
and handed to the unmodified program on each ticked machine, in the environment
it is started with. Through a login shell, an sh takes it out of its environment
first and hands it to the shell on a descriptor, so no start-up file of that
shell has it in its environment, and the shell names it just before the program.
It is asked for again right before the launch is sent, and the app lets the value
go once it is sent. The app sends no request with it. The variables that outrank
a sign-in are cleared for that start. A tab on the token names the token's
account and reads signed in, also after an attach. A new tab on a machine asks
which account when two or more are signed in or ticked there; with exactly one it
starts on it. A row whose token no start takes says why. A config with an After
connecting command or a container takes none, nor does a session an older version
left under tmux. On a Mac only the primary account can make one. A folder a token signs in on a machine is
marked past the first run when it has no settings file of the program yet. A
program's own words (the command, the variable, how its output reads, the first
run mark) are in its package; core keeps and hands on.

**A computer with no key store.** See ADR-072. A password, a GitHub sign-in or a
protected note saved there is asked about first.

**Also.** The Accounts page's repeated read of the held sessions starts no
program: it reads the holders' records. A sign-in under way shows its address and code once. An account on a Mac
you added that is signed in only through that Mac's keychain is said so. An
account of a Mac keeps the sign-in it has; no new way to sign in there.

### ADR-009 note: every place the token is in

| Where | How long |
| --- | --- |
| The app's credential store file, encrypted with this computer's key store | until Delete, Replace or the account's removal |
| The daily copies of that file (encrypted the same way) | up to 7 days after it changes |
| Main process memory: the hidden terminal while it is made, a start of a tab until its launch is sent, Copy | the step it serves |
| This computer's clipboard, after Copy (and its history, where the system keeps one) | until something else is copied or the history is cleared |
| The start request to a machine, over the app's ssh connection's input | the request |
| The session helper's memory on that machine | the start, at most as long as the session |
| Through a login shell: the environment of the sh that starts it, then a pipe to that shell | the sh as long as the session; the pipe until the shell reads it |
| The environment of the started program there, and of every program it starts | as long as they run |

Never in a file, an argument of a program here or on the machine, a log line, an
error or an answer to the window. The window holds only the first part every
token begins with.

A person with this computer, signed in as its user, can read it: the store opens
with that user's key store, and Copy puts it on the clipboard. A person with a
machine, signed in as the same account there or as an administrator, can read it
from the environment of the running program.

### Proof

Unit tests with a stand-in program (make, keep, refuse, launch, tick). Live cases
with a made-up value (`remote_helper_e2e`):

- the process list, the files and the app's lines: Linux x64 and arm64, macOS
  arm64 and x64; a Windows machine (command lines and files) x64, under cmd,
  Windows PowerShell, pwsh and Git Bash, and arm64, under cmd and Windows
  PowerShell;
- the login shell handoff (start-up files, the descriptor, Ctrl+C, Ctrl+Z, exit,
  a kill, a lost holder): the same Linux and macOS legs, bash everywhere, zsh on
  macOS, dash where the machine has one.

The real program with a made-up token (`claude_rc_version`): which credential it
sends on Windows, macOS and Linux; no first run question and what it runs as a
browser on Windows only.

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
- The Accounts page no longer starts the session helper's program again and again
  while it is open.

app-knowledge, tips, README, PRIVACY and the user guide are written in this pull
request (one new tip: `tip.setup-token`).
