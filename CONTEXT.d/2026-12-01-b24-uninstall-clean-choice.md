## 2026-12-01 -- 2.1.3-beta.24: the Windows uninstaller removes its caches, and the user's data when asked (aicc_planning#468)

**Problem.** A Windows uninstall removed the program files and nothing else.
It left `HKCU\Software\AI Code Conductor` (which decides first run), the
data and resources folders, Electron's `%APPDATA%\claude-conductor`, and about
860 MB of caches: Setup's own copy in
`%LOCALAPPDATA%\claude-conductor-updater\installer.exe` (electron-builder's
`APP_INSTALLER_STORE_FILE`, for electron-updater, which this app does not use),
the vision browser profile `%TEMP%\chrome-debug-9222` / `edge-debug-9222`, and
staged updates in `<data>\updates\ccc-upd-*`. The only data step was a CONFIG
yes/no box (`RMDir /r "$0\CONFIG"`), skipped on a silent run. A reinstall to get
out of a bad state got the same state back.

**Decision (owner-approved wording, 1 Dec 2026).** `build/installer.nsh`:

- Uninstaller page 1 (Welcome) and a new page 2, **Your data**, word for word
  as approved: the two folders in read-only fields, **Keep them** (default) or
  **Remove them**. Remove is pre-chosen only when the uninstaller was given
  `--delete-app-data`.
- Caches go on every uninstall that is not an update, silent included
  (`RemoveUserCaches`, run in the copy the user started, like the helper
  clean-up). Setup also deletes its installer copy right after each install
  (`CccRemoveInstallerCopy` in `customInstall`), which clears the copy every
  earlier install left at the next update.
- Data goes only on Remove them, or a silent run given `--delete-app-data`
  (`CccRemoveUserDataIfAsked`). Never on Setup's own run of the old uninstaller
  (`/KEEP_APP_DATA`, which electron-builder's `uninstallOldVersion` always
  passes), even with `--delete-app-data`: the new install has already written
  its folders by then. Remove deletes the app's names in the resources folder,
  the data folder's own `resources`, and the data folder, then
  `%APPDATA%\claude-conductor`, then the three brand registry keys.
- The uninstaller's own `%TEMP%\~nsu*.tmp\Un_A.exe` is left to NSIS: the
  running copy cannot delete itself; NSIS sets it for the next restart and the
  next uninstall deletes earlier copies. Nothing more is possible without
  starting another program, which this file never does. Documented only.

**Safety.** The resources folder holds junctions into `~\.claude`,
`~\.codex`, `~\.ssh` and hard links from them, and `RMDir /r` follows
junctions. So no new code uses `RMDir /r` or `/REBOOTOK`. `CccRemoveTree` walks
a tree on the NSIS stack, checks each folder is not a reparse point right
before reading it, removes a link only with plain `RMDir` (never what it leads
to), deletes files by the name found, and is bounded. Only names on the app's
own lists go (`CccDataName`, `CccResourcesName`, each with its source
inventory); a name another program could use (logs, config, scripts...) goes
only from a folder that is the app's own (named after the app, or holding
nothing but the app's names); the folder itself goes only when empty and named
after the app. `CccUserFolderUsable` refuses a folder that is not a whole path,
has a `.`/`..` step, is a drive or share root, is a link, holds the user
profile, is inside Windows, or overlaps `~\.claude`, `~\.codex`, `~\.ssh`,
`CLAUDE_CONFIG_DIR` or `CODEX_HOME`.

**Tests.** `installer-branding-guard.test.ts` (static, host-safe): the
approved wording, the gates, the walk's link checks, every delete line, the
name lists against the app's source. `installer-nsis-behaviour.test.ts` (real
makensis, CI and VM only): silent keep, silent remove, page keep and remove,
Setup's run, update, shared and dedicated folders, one folder for both,
nothing recorded, refusals, nested folders, the elevated copy, the browser
profile as a link; plus Setup's copy removed after install. The makensis cases
were not run on the owner's machine. `app-knowledge.test.ts` holds the Feature
Guide and user guide text.

**Docs.** `docs/USER_GUIDE.md` gains "Removing the app" with what stays on
each OS; `src/shared/app-knowledge.ts` updates the installer paragraph and adds
"What stays after removing the app". The WP1 legacy-Codex ledger re-dispositions
`build/installer.nsh` and the two installer tests for predicate P04 (the
uninstaller reads `.codex` and `CODEX_HOME` only to refuse them).

**Open.** ADR-009 adversarial pass on the delete code before merge. Mac and
Linux still have no uninstaller (an in-app reset would be a separate ticket).
