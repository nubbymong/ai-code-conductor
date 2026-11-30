## 2026-11-30 -- One project folder rule: the Claude CLI setup check and the GitHub Session Context

aicc_planning#467, for 2.1.3-beta.23. Two places worked out the name of a Claude Code project
folder (`~/.claude/projects/<name>`) with an older helper, `pathToClaudeProjectFolder`
(`src/main/utils/claude-project-path.ts`), that kept spaces, underscores and dots. Claude Code
turns every character that is not a letter or a digit into `-`, one each. So for any folder
with such a character both places looked for a folder that never exists: the Claude CLI
readiness check (`isCliReady`, which decides whether a new version shows the Claude CLI Setup
screen again) could never pass on the default Windows install folder, which has spaces, and
the GitHub panel's Session Context found no transcript for a Claude session in such a folder.

- **The fix.** The old helper is gone. `isCliReady` (`src/main/ipc/setup-handlers.ts`) and
  `loadTranscriptEvents` (`src/main/github/session/transcript-loader.ts`) name the folder with
  `claudeProjectDirName` (`src/main/logging/transcript-discovery.ts`): the real path of the
  folder, the shared rule in `src/shared/project-key.ts`, and its 200-character cut. No IPC
  channel changed. The four notes that called the old helper a separate, intended rule now say
  there is one rule (`project-key.ts`, `transcript-discovery.ts`, its test, and the decode
  note in `providers/claude/telemetry.ts`, whose example was also wrong).
- **macOS and Linux.** Only the Windows installer saves the install folder, so there the check
  had no folder and always answered "not ready": a user with no configs and no command buttons
  saw Claude CLI Setup on every update. The check now looks for the folder Claude Code makes
  for the folder the setup terminal really runs in, worked out by one helper that
  `setup:spawnCliSetup` uses too (`cliSetupFolder`): the install folder when one is saved and
  is there, else the home folder. So on macOS and Linux it looks for the home folder's.
- **Why not simply answer "ready" there.** A first build of this fix answered "ready" whenever
  no install folder was saved off Windows. Review found that the same answer is what brings a
  user back to an unfinished first run: the folder step marks setup as done, so a user who
  left at the Claude CLI step, or at its full stop for a computer with no Claude Code (Exit),
  would on the next start have been taken into the app with Claude Code on and not installed.
  Looking for the home folder's project folder keeps that: a computer with no Claude Code has
  no such folder, so the step comes back.
- **Never throws.** The check is now one existence test for the expected folder, not a listing
  of `~/.claude/projects`. A listing threw when that path was a file or could not be read, and
  the start-up step that asks the check (`App.tsx`, `postConfigInit`) has no catch, so the rest
  of start-up did not run. It also compared names exactly, so on Windows a name that differed
  only in letter case was missed.
- **Not built here.** Reading the folder-trust flag in `~/.claude.json` instead of looking for
  the folder (Fix direction item 2) waits on the VM check in the ticket: whether accepting
  folder trust alone, with no message sent, makes Claude Code create the project folder. The
  same unknown decides whether the repeat ends on macOS and Linux (with the home folder), so
  that check needs a macOS or Linux leg as well as the Windows one.
- **No recovery needed.** The bug left nothing wrong on disk. The setup version is stamped only
  when the setup screen is completed, and the next start after an update asks the corrected
  check again.
- **Tests.** `tests/unit/main/setup-cli-ready.test.ts` (new) and a new case in
  `tests/unit/github/transcript-loader.test.ts`, with the expected Windows folder names written
  out as literal strings; the temporary home and install folders are named by the rule written
  out by hand in the test, from their real paths. Every new case is red with the beta code put
  back, and the macOS and Linux cases are red with the first build's "ready" answer. The loader
  test's other cases and the C7 characterization in `tests/wp1/claude-characterization.test.ts`
  no longer build the folder name with the old helper.
