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
  saw Claude CLI Setup on every update. With no install folder saved, the check now answers
  ready on macOS and Linux (there is nothing to look for; the setup terminal runs in the home
  folder). Windows with no install folder saved still answers "not ready", as before.
  First-run setup still offers the Claude CLI step on every platform.
- **Not built here.** Reading the folder-trust flag in `~/.claude.json` instead of looking for
  the folder (Fix direction item 2) waits on the VM check in the ticket: whether accepting
  folder trust alone, with no message sent, makes Claude Code create the project folder.
- **No recovery needed.** The bug left nothing wrong on disk. The setup version is stamped only
  when the setup screen is completed, and the next start after an update asks the corrected
  check again.
- **Tests.** `tests/unit/main/setup-cli-ready.test.ts` (new) and a new case in
  `tests/unit/github/transcript-loader.test.ts`, with the expected folder names written out as
  literal strings. Both are red with the old helper put back (five assertions). The loader
  test's other cases and the C7 characterization in `tests/wp1/claude-characterization.test.ts`
  no longer build the folder name with the old helper.
