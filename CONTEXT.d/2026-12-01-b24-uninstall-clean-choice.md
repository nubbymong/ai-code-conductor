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
  running copy cannot delete itself; NSIS asks Windows to delete it at the
  next restart, which Windows grants only to an administrator
  (`MOVEFILE_DELAY_UNTIL_REBOOT`), so after the default per-user uninstall it
  stays in the temp folder; the next uninstall deletes earlier copies. Nothing
  more is possible without starting another program, which this file never
  does. Documented only (user guide and Feature Guide say exactly that).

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
nothing recorded, refusals, nested folders, the elevated copy (asked once, and
its refusal of a Remove them it cannot prove is about its own user's
folders), the browser profile as a link; plus Setup's copy removed after
install. The makensis cases
were not run on the owner's machine. `app-knowledge.test.ts` holds the Feature
Guide and user guide text.

**Docs.** `docs/USER_GUIDE.md` gains "Removing the app" with what stays on
each OS; `src/shared/app-knowledge.ts` updates the installer paragraph and adds
"What stays after removing the app". The WP1 legacy-Codex ledger re-dispositions
`build/installer.nsh` and the two installer tests for predicate P04 (the
uninstaller reads `.codex` and `CODEX_HOME` only to refuse them).

**Review round 1 (same day).** An independent review found:

- BLOCKER: `CccRemoveAppNamesIn` asked `CccIsOwnFolder` for its answer in
  `$3`, a register that macro saves and restores, so the answer never
  arrived: names another program could use (logs, config, scripts...) went
  from a shared folder too, and a folder named after the app was never
  removed. Fixed (answer in `$6`, kept in `$3`). The line-for-line pins had
  copied the defect, so `installer-branding-guard.test.ts` now also scans
  every `!insertmacro` for an answer register the inserted macro holds saved
  while it writes the answer (through nested macros), with a self-test.
- An all-users uninstall started without administrator rights, when the user
  also has a per-user install, shows both pages first and elevates from the
  install mode page after them; the elevated copy started its wizard again
  and asked a second time, dropping the first answer. `customUnInit` now asks
  the first copy for its answer (`UAC_AsUser_Call`, as the helper clean-up
  does) and both pages are skipped. With only the all-users install, the
  uninstaller elevates in `un.onInit` before any page (`initMultiUser`,
  `setInstallModePerAllUsers` in electron-builder's `multiUser.nsh`), so the
  first copy shows nothing and the elevated copy asks once.
- The walk's cap of 1024 waiting folders left the rest of a wider folder
  (one folder per canvas) behind. It now runs again from the root while a
  round both hit the cap and removed a folder (at most 64 rounds, 200000
  folders read).
- With both folders chosen at first-run setup, what that first start wrote in
  the default data folder (its debug log, and the CONFIG `config-dir-follow.ts`
  copies but never deletes) stayed and a reinstall that keeps the default
  folders found it again. Remove now clears the app's names from the default
  data folder and its resources folder too, through the same checks.
- The temp-copy wording above was corrected.

**Review round 2 (same day).** A recheck found:

- The elevated copy took the first copy's Remove them without checking that
  both run as the same Windows user. An administrator's password typed at the
  prompt makes the elevated copy that administrator, so Remove would have
  deleted the administrator's data, which no page named, and kept the
  standard user's, which the page did name. Fixed, failing closed: the first
  copy also hands back its process id and the two folders its page named.
  The elevated copy takes Keep as it is, and takes Remove only when
  `CccRunsAsThisUser` proves that process runs as its own user (the SID in
  each token, compared by the existing `CccProcessIsMine`) and its own
  `CccUserFolders` gives the same two folders. Anything else keeps the data,
  skips the pages (`$cccUnAsked` 3) and says why in the details list.
- The route was described wrongly (here, in the installer comment and in a
  test's name): the hand-over applies only when a per-user install exists
  too. Corrected, and the template behaviour is now pinned in the static
  test.
- The user guide and the Feature Guide said the default data folder is
  cleared "if you chose other folders at first-run setup". The code clears
  it whenever the data folder is another one, which can hold a whole earlier
  set of sessions and logs. Both now say so, and both describe the
  administrator prompt and the refusal.

**Open.** ADR-009 adversarial pass on the delete code before merge. The
makensis behaviour cases (`installer-nsis-behaviour.test.ts`) have not run on
the owner's machine; CI and the VM run them. VM checks still to do:

1. An all-users install only, `Uninstall.exe` started from its folder without
   elevation: expect the administrator prompt first, then Welcome and Your
   data once, no hang (the new UAC call in `customUnInit` runs from
   `un.onInit` here), and the answer honoured, for Remove and for Keep.
2. A per-user and an all-users install both present, "for everyone" picked on
   the install mode page: expect Welcome, Your data, the install mode page,
   the administrator prompt, then straight to Uninstalling with the first
   answer. Once with the same user's consent (Remove honoured), once with
   another administrator's password (data kept, the refusal line shown).
3. Whether a non-elevated per-user uninstall leaves `Un_A.exe`.

Mac and Linux still have no uninstaller (an in-app reset would be a separate
ticket).
