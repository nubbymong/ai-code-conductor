## 2026-12-01 -- 2.1.3-beta.24: the Claude CLI readiness check reads Claude Code's own state file

**Problem (aicc_planning#471).** At a start after a version change, with no
saved config or command button, the app shows the Claude CLI Setup screen
again unless `isCliReady()` (`src/main/ipc/setup-handlers.ts`) says the setup
was done. It looked only for the folder Claude Code makes under
`~/.claude/projects/` for the setup terminal's folder, which on macOS and Linux
is the home folder. The #467 follow-up check on Linux (Claude Code 2.1.332,
clean state, no message sent) showed Claude Code never makes that folder for a
trust-only setup in the home folder: it trusts the home folder for one session
only, and after Yes it records the home folder in `~/.claude.json` with
`hasTrustDialogAccepted: false`. So a user who finished setup without sending
a message was offered the screen again on every new version.

**Decision: three signals, any one is enough.**

- The project folder, as before (a used machine has it).
- Folder trust accepted for the setup folder in `~/.claude.json`
  (`projects[<folder>].hasTrustDialogAccepted === true`). Claude Code saves it
  when Yes is chosen in a folder other than the home folder, which is the
  Windows install folder. Keys are matched with forward slashes and no slash at
  the end, as given and by real path, and without letter case on Windows. The
  remote trust pre-seed (`ssh-shim.ts`) already relies on the same flag.
- The setup folder is the home folder, and `~/.claude.json` says Claude Code
  finished its own first-run steps (`hasCompletedOnboarding === true`, sign-in
  included). There trust cannot outlast the session, so nothing else can show
  the setup was done. This rule is for the home folder only: in the install
  folder trust lasts, so onboarding alone is not enough there.

The file read is the real home's (`homedir()`), as the setup terminal runs with
the app's own environment and no account profile; the same file the app's
other Claude identity reads use. It is capped at 16 MB, never throws, and a
file that is missing, not an object, or unreadable reads as no signal.

**Nothing to recover on disk.** The bug was a read: it left no state behind, so
an existing user whose Claude Code is set up is no longer offered the screen
from the first start of this version.

**Still open.** Whether a trust-only setup in the Windows install folder saves
the trust flag is inferred from Claude Code's behaviour in other folders, not
yet observed: the post-merge live check settles it. A user whose Claude
accounts are all the app's accounts still sees the screen (the real home's
Claude Code is never set up); whether CLI setup should run under the primary
account's profile is a separate decision. The Known issues entry in
`src/shared/app-knowledge.ts` now describes only that remaining case.

**Tests.** `tests/unit/main/setup-cli-ready.test.ts` gains the Linux-shaped
state file (home trust false, onboarding done: ready on macOS and Linux), the
Windows trust flag (ready; letter case and a slash at the end do not matter),
and guards: onboarding not done, values that are not exactly true, trust for
another folder, onboarding alone in the install folder, and a malformed,
list-shaped or folder-shaped `~/.claude.json`. Seen red with the fix reverted
(the four positive cases), and under two mutants: the home-only condition
dropped, and the trust flag read as any truthy value.
