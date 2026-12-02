## 2026-12-01 -- On Linux, tips no longer show their Windows text

aicc_planning#477, for 2.1.3-beta.25. Found by the release copy recheck of 2.1.3-beta.24:
on Linux the Credential Storage tip said passwords are protected by Windows DPAPI, and the
Resources Folder tip gave a `%LOCALAPPDATA%` path.

- **Cause confirmed** on `origin/beta` 014b62af: `resolveBody` and `resolveFocusHint`
  (`src/renderer/tips-library.ts`) took only whether the app runs on a Mac and picked
  `bodyWin` / `focusHintWin` on every other system, and `TipCard` passed
  `window.electronPlatform === 'darwin'`. Linux read the Windows text of every tip that has
  one. Only two tips offered on Linux have one: `tip.transparency.credential-storage` and
  `tip.transparency.resources-folder`. No tip sets `focusHintWin` today.
- **Fix.** Both helpers take the platform (Electron's name) and pick the Windows text only
  on `win32` and the Mac text only on `darwin`; Linux, and a platform that is not known,
  read the plain `body` and `focusHint`. `TipCard` passes `window.electronPlatform`.
- **Linux text.** `body` is now the Linux text of both tips, written from the code:
  the default folders on Linux are `~/.ai-code-conductor/data` on a new install and
  `~/.claude-conductor/data` on an upgrade (`src/main/data-paths.ts`), with `resources`
  inside, and Electron's safeStorage there uses libsecret or KWallet. The Resources Folder
  list is the Mac variant's list with forward slashes. The Codex lines are unchanged in
  meaning; the WP1 manifest is regenerated because the text around them changed.
- **No recovery step.** Nothing is saved: the text is chosen each time a tip is shown.
- **Tests.** `tests/unit/renderer/tips-platform.test.ts`: every variant of every tip, as
  offered on linux, win32 and darwin, reads its own system's text (Linux the plain body,
  Windows `bodyWin`, a Mac `bodyMac`); no tip shows an environment variable such as
  `%LOCALAPPDATA%`, a drive letter or a backslash path on Linux or a Mac; the two tips name
  the Linux folders and keyring and never DPAPI or Keychain on Linux; and the rendered tip
  card shows each system its own text. Each new case was run red with the old helper rule
  put back, with TipCard passing a true or false again, and with the old `body` text.
- **Review round 1.** Older false claims in the two tips this touches are fixed too, on
  every system. Credential Storage no longer says the stored values carry an `enc:` prefix
  (`credential-store.ts` writes plain base64). It no longer says "OAuth account tokens" sit
  in `ssh-credentials.json`. It now names the file for each secret: SSH and sudo passwords
  and secret arguments in `CONFIG/ssh-credentials.json`, GitHub tokens in
  `CONFIG/github-config.json` (`auth-profile-store.ts`). The app encrypts no other account
  tokens. The Notes tip names the Linux keyring. It no longer says the renderer never sees
  a note's text, because the note dialog shows the decrypted text while the note is open.
  New tests: a made-up tip with text for every system, resolved on win32, darwin, linux,
  an unknown platform and none, so `resolveFocusHint` is tested even though no library tip
  sets `focusHintWin`; a self-test of the Windows-only check, which now flags a backslash
  between two parts of a path rather than any backslash; and checks of the new
  Credential Storage and Notes text. No Codex text changed.
- **Review round 2.** The Resources Folder tip, on every system, no longer lists a `logs`
  folder of per-session JSONL logs: nothing writes one under the resources folder. The old
  file logs were in the data folder and are deleted (`src/main/logging/logs-wipe.ts`), and
  the Logs page's index is `transcripts.db` in the data folder (`src/main/index.ts`), which
  holds `resources` by default (`src/main/data-paths.ts`). The tip now says so. It lists
  `secret_notes`, where the notes are kept (`src/main/ipc/notes-handlers.ts`): each note's
  text encrypted, its label in a plain index. The app makes more folders there than the tip
  lists (account homes, skills, canvas and others), so the list reads "Inside it, among
  others", and neither the summary line nor the body says "everything". New tests check
  each of these on every system, and each was run red with the old line put back. The WP1
  manifest is regenerated because the text around the Codex lines changed.
