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
- **Left as found (follow-up).** The Mac and Windows variants of Credential Storage say the
  stored values carry an `enc:` prefix; `credential-store.ts` stores plain base64 with no
  prefix. The Notes tip names DPAPI and Keychain but not Linux. Neither is in this ticket.
