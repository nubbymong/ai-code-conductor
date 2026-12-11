# ADR-037: The app chooses Codex's Windows sandbox for each launch

- Status: Accepted (2.1.3-beta.35 lane CXSB; owner defaults Q1 yes, Q2 yes,
  Q3 no, as recorded in the lane's CONTEXT.d entry)
- Date: 2026-12-11
- Related: ADR-009 (adversarial review; the pass for this change is tabled
  to the round before stable, #320), ADR-030 (one session helper on every
  machine: another machine's launch frame carries the same words)

## Context

On Windows, Codex runs a session's commands in a sandbox of its own: MXC
(from Codex 0.156.0, where Windows supports it), an administrator sandbox
(a one-time setup that asks Windows for administrator permission and adds
Windows accounts and network rules), or a non-admin sandbox (no setup).
Up to 2.1.3-beta.34 the app gave none of these. A Codex account with no
choice saved stopped at Codex's question about how to set one up; an
account set to the administrator sandbox could sit on Codex's setup screen,
input disabled, while the setup ran or after it failed. The tab showed
nothing. Every surface that mentioned it told the user to answer Codex.

Codex reads its sandbox from `windows.sandbox` (`mxc`, `elevated`,
`unelevated`), which a launch can give with `-c`. Its own config file is
the user's: Codex writes it when the user answers its question.

## Decision

1. **The app chooses, per launch, and says so on the command line.** Every
   Codex launch the app starts on Windows (here, on another machine, the
   cloud agent run, and the no-command runs) carries
   `-c windows.sandbox=<choice>`. The app never writes a Codex config file
   and never starts a sandbox setup.
2. **The order** (`codexWindowsSandboxChoice`, one pure rule):
   1. MXC, where Codex is 0.162.0 or later and the app's own background
      check of MXC on this computer passed;
   2. else the administrator sandbox, only where it is already set up for
      that Codex account (its setup marker at the setup version and its
      users file present), the account's own config does not choose the
      non-admin sandbox, and no session failed in it since the marker last
      changed;
   3. else the non-admin sandbox.

   Unrestricted gives no entry; nothing is given on macOS or Linux.
3. **Facts the app can read decide, facts it cannot do not.** Another
   Windows machine gets the non-admin sandbox: its launch is asked twice
   and must give the same words, so its folder's state cannot drive them.
   Review, analysis and Insights run no command and get the non-admin
   sandbox by their mode alone.
4. **A sandbox screen is a tab state, never typed into.** Codex's setup
   running, its failure and its question are read from the screen and shown
   as a held toast on the tab (Stop, or Restart). A session that shows the
   setup after a launch given MXC or the administrator sandbox is noted,
   and its next start takes the next rule.
5. **An administrator sandbox already set up is left alone.** The app does
   not remove it; Codex's own `codex sandbox uninstall` (0.162.0 or later,
   run as administrator) is the way, and the Feature Guide gives it.
6. **No deny entries until a real CLI proves one holds.** Keeping other
   tools' sign-in folders unreadable to Codex's commands needs a permission
   profile, which only MXC and the administrator sandbox can enforce. None
   is given until a real Codex is shown to enforce it.

## Consequences

- No Codex session on Windows waits on Codex's sandbox question; the
  non-admin sandbox is the floor, and on Codex 0.153.4 and 0.155.1 it
  cannot write to the project on its own and does not start PowerShell, so
  edits ask (Standard) or fail (Auto). The Feature Guide says so.
- Codex marks `-c` deprecated from 0.175.0. A Codex that drops it needs the
  key moved; the real-CLI conformance job reads that every entry loads.
- The choice uses PTY argv on every Codex route and reads files beside
  Codex's credentials (the marker's version and the users file's presence
  only); both are ADR-009 surfaces, listed for #320.
- GitHub's runners have shown neither MXC working nor Codex's setup
  screens. The setup screens in the unit tests are built from Codex's
  source, not recorded; the words the reader keys on (and Codex's MXC
  refusal) are pinned in each tested Codex's own native program by the
  conformance job, with a prove-red word, and the entries by load checks.
  No run exercises the screens' layout or a command under MXC.
- An administrator sandbox removed with `codex sandbox uninstall` leaves
  the account folder's marker, so the rule keeps giving it until the
  account's own config chooses the non-admin sandbox; the Feature Guide
  says so. A Codex whose sandbox accounts no longer sign in sets itself up
  again at a command (a Windows administrator prompt the TUI does not
  show), read from Codex's source and not run.
- Another Windows machine gets the non-admin sandbox until its Check
  carries its sandbox facts; a known issue says so.
