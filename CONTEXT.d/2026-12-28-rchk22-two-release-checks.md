## 2026-12-28 -- Two checks added before 2.2.0-rc.1: a quit with held tabs, and a setup token start under fish or tcsh (RCHK22)

Tests, the workflow and this note, and the one fault the second check found (#911, at the end).

**A quit with background work in tabs the session helper holds.** Every local tab of the app is held by the helper;
the quit check there was ends its tab through node-pty. New: tests/integration/claude-quit-held.test.ts, a second step
of the quit-exit-real-cli job, with the helper built from the commit. Three tabs started by the app's own launch and
held by its own helper manager, each with the real Claude Code against the loopback model stand-in: one idle, two with
a background shell. It runs the app's own close and quit functions; not the window, its close dialog or the app's other
services. It reads: the three keys and no other input; the idle tab ends by itself; the others keep their question and
are ended at the cap; no process of a tab is left (holder, CLI, shell, by process id and start time); each conversation
file is whole; the whole quit is at most the sessions' cap plus the app's own wait for the holders; the next start
holds a tab again. There is no helper process of the app besides the holders, one per tab. Background tasks are off by
default, so the case turns them on. Both quit checks now read the screen through claude-quit-screen.ts, and the model
stand-in can start a background shell.

**A setup token start under a login shell outside the sh family.** A live case beside the bash, zsh and dash one: fish
on Linux (the leg installed it already), tcsh on a Mac. The runner's login shell is changed for the case and put back.
The machine record is what the app's own Check reads there. The shell's start-up file exports the variable the start
clears and puts the stand-in CLI's folder on PATH. The token helpers of the live file are now one set for all three
token cases, and the text guard in remote-helper-e2e-job.test.ts follows them.

Each new case was run with its cause put back, on a branch that is not kept: run 52188423179 (a held terminal lets go
of its holder where it would end it: the quit case is red on what is left running) and run 52190753566 (the token left
out of that start's environment: the new live case is red on the Linux leg, token missing).

**A machine whose login shell is tcsh (#911).** The second check was red on both Mac legs: tcsh reads a `!` inside
single quotes as history, unless a blank, a `=` or a `(` follows, and every fixed script held `[!0123...]`. So it
stopped with "Event not found" before `/bin/sh` ran, and the app's Check had no answer. The scripts now say that `!`
by a variable set at their head (scripts.ts `NEGATE`), and a script that holds any other is refused as the app loads
(`scriptTextProblem`). A backslash would not do: every other login shell hands it on. scripts-csh-history.test.ts
hands every script to the real csh and tcsh where the system has them. Not tried: a whole session on such a machine
beyond what the live case does.

**Lines for the 2.2.0-rc.1 entry:** Fixed: A machine whose login shell is tcsh can be set up for remote sessions (#911).

Left for a later pull request: nothing.
