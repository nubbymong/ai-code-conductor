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
- Folder trust accepted in `~/.claude.json`
  (`projects[<folder>].hasTrustDialogAccepted === true`) for the setup folder
  or for any folder above it. Claude Code saves the flag when Yes is chosen in
  a folder other than the home folder, which is the Windows install folder.
  Its own trust check walks up from the folder it starts in (read in Claude
  Code's code, not run), so when a folder above the install folder is already
  trusted it asks nothing and saves nothing for the install folder: matching
  only the folder's own key would bring the screen back there. Keys are
  matched with forward slashes and no slash at the end, as given and by real
  path, without letter case on Windows, and each walked up to its root with
  the platform's own path rules (a folder beside it, below it, or whose name
  only starts like it does not count). The remote trust pre-seed
  (`ssh-shim.ts`) already relies on the same flag.
- The setup folder is the home folder, and `~/.claude.json` says Claude Code
  finished its own first-run steps (`hasCompletedOnboarding === true`, sign-in
  included). There trust cannot outlast the session, so nothing else can show
  the setup was done. This rule is for the home folder only: in the install
  folder trust lasts, so onboarding alone is not enough there.

The file read is the real home's (`homedir()`), as the setup terminal runs with
the app's own environment and no account profile. It goes through the one
reader of that file in `src/main/account-identity.ts` (`readHomeClaudeJson`),
which the account e-mail read now uses too, so both share one 5 MB cap. It
never throws, and a file that is missing, not an object, or unreadable reads as
no signal.

**Nothing to recover on disk.** The bug was a read: it left no state behind, so
an existing user whose Claude Code is set up is no longer offered the screen
from the first start of this version.

**Still open.** Whether a Yes in the Windows install folder saves the trust
flag with no message sent is inferred from Claude Code's code and its
behaviour in other folders, not yet observed: the post-merge live check
settles it, and should also see a folder above the install folder trusted
(no question asked, and the screen not offered again). A user whose Claude
accounts are all the app's accounts still sees the screen (the real home's
Claude Code is never set up); whether CLI setup should run under the primary
account's profile is a separate decision. Every signal is read in Claude
Code's default places, so where CLAUDE_CONFIG_DIR is set for the setup
terminal the check does not see what Claude Code saves there; the app's other reads of `~/.claude.json`
ignore that variable too, so it wants one change for all of them rather than
a patch here. The Known issues entry in `src/shared/app-knowledge.ts`
describes both remaining cases and the Windows trust question.

**Tests.** `tests/unit/main/setup-cli-ready.test.ts` gains the Linux-shaped
state file (home trust false, onboarding done: ready on macOS, Linux, and
Windows with no install folder), the Windows trust flag (ready; letter case and
a slash at the end do not matter), trust for a folder above the install folder
(ready, both with fixed Windows folders and in a temporary folder), the real
path match (a saved path with a step back up), and guards: onboarding not
done, values that are not exactly true, trust for a folder beside, below, or
named like the install folder, onboarding alone in the install folder, and a
malformed, list-shaped or folder-shaped `~/.claude.json`. The same real path
match through a junction or symbolic link is in
`tests/unit/main/setup-cli-ready-links.test.ts`, which plants a link and so
runs in CI and on the VM only. Seen red with the fix reverted and under
mutants: the home-only condition dropped, the trust flag read as any truthy
value, the walk up removed, a folder above matched by the start of its name,
and the real path match removed.
