## 2026-11-30 -- Alt+V reads a managed Claude account's keybindings from the folder Claude Code reads

aicc_planning#465, from probe PK1 of ADR-032 on the 2.1.3-beta.22 VM smoke.

- **The bug.** For an app-managed Claude account, the paste handler gave the
  Claude Code rule the profile home (`getProfileConfigDir`), and the rule read
  `<profile home>/keybindings.json`. A managed launch removes
  CLAUDE_CONFIG_DIR and makes the profile Claude Code's home (USERPROFILE on
  Windows, HOME on Linux), so Claude Code reads
  `<profile home>/.claude/keybindings.json`. A user who rebound
  `chat:imagePaste` got ESC v, which Claude Code no longer took, and a paste
  that failed with `no-placeholder`. The table test passed a folder straight
  through, so it was green; ADR-032 stated the same wrong premise.
- **The fix.** `profileClaudeConfigDir` (account-profiles.ts) works the
  folder out from the realm selector the launch itself applies
  (`profileRealmSet`), read as Claude Code reads it (`claudeConfigDirOfLaunch`:
  CLAUDE_CONFIG_DIR when the launch sets one, else `.claude` in USERPROFILE on
  Windows and HOME elsewhere). That gives `<profile home>/.claude` on Windows
  and Linux and the real `~/.claude` on macOS, where HOME is not redirected.
  `sessionAccountDir` (ipc/paste-handlers.ts) uses it. A test holds that it
  matches the folder the real launch environment (`withProfileHome`) names.
- **No recovery needed.** The bug only read from the wrong place; the app
  wrote nothing there, so nothing on disk is left to put right.
- **The log lines.** The paste module's line now says what the clipboard
  held (a picture, or a copied image file). The Codex screen's line no longer
  says a picture was pasted: it says what came of "the clipboard's image",
  since it cannot tell a copied file, which Codex reads itself, from a
  picture.
- **ADR-032.** The premise is corrected, and PK1 (failed on 2.1.3-beta.22,
  the wrong folder) and PW3 (passed as decided) are recorded. PK1 runs again
  on the VM with the fix.
