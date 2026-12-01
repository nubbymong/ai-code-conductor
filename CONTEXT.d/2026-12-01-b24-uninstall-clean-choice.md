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
  `%APPDATA%\claude-conductor`, then the three brand registry keys (kept when
  a data or resources folder was left as it is). electron-builder's own step
  for `--delete-app-data`, which runs after this file's, finds no flag
  (`CccClearCommandLine` clears the command line before it), so the data goes
  only as decided here.
- On a run someone sees, when Remove them was chosen and anything of the
  app's was kept, one message names the kept folders before Finish:
  electron-builder never shows the uninstaller's details list.
- The uninstaller's own `%TEMP%\~nsu*.tmp\Un_A.exe` is left to NSIS: the
  running copy cannot delete itself; NSIS asks Windows to delete it at the
  next restart, which Windows grants only to an administrator
  (`MOVEFILE_DELAY_UNTIL_REBOOT`), so after the default per-user uninstall it
  stays in the temp folder; the next uninstall deletes earlier copies. Nothing
  more is possible without starting another program, which this file never
  does. Documented only (user guide and Feature Guide say exactly that).

**Safety.** The resources folder holds junctions into `~\.claude`,
`~\.codex`, `~\.ssh` and hard links from them. No new code uses `RMDir /r` or
`/REBOOTOK`. `CccRemoveTree` walks a tree on the NSIS stack, checks each
folder is not a reparse point right before reading it, in the same spelling
it reads it with, removes a link as a
link with plain `RMDir`, deletes files by the name found, leaves alone a name
ending in a space or a dot (the app never makes one), and is bounded. Only
names on the app's own lists go (`CccDataName`, `CccResourcesName`, each with
its source inventory, each asked only for its own kind of folder); a name
another program could use (logs, config, scripts...) goes only from a folder
named after the app, or the resources folder inside one; the folder itself
goes only when empty and named after the app. `CccUserFolderUsable` refuses a
folder that is not a whole path, has a `.`/`..` step, is a drive or share
root, is a link, holds the user profile, is inside Windows, or overlaps
`~\.claude`, `~\.codex`, `~\.ssh`, `CLAUDE_CONFIG_DIR` or `CODEX_HOME`; the
staged-updates clean-up runs it on the data folder's `updates` folder too.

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
- An all-users uninstall started without administrator rights and with no
  `/allusers` or `/currentuser` switch (the uninstaller run from its own
  folder), when the user also has a per-user install, shows both pages first
  and elevates from the install mode page after them; the elevated copy
  started its wizard again and asked a second time, dropping the first
  answer. `customUnInit` now asks the first copy for its answer
  (`UAC_AsUser_Call`, as the helper clean-up does) and both pages are
  skipped. Started with `/allusers` (as Windows' own uninstall entry starts
  an install for everyone), or with only the all-users install recorded, the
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
  test's name): the hand-over applies only to a start with no `/allusers` or
  `/currentuser` switch while a per-user install exists too. Corrected in
  round 3: `initMultiUser` lets either switch decide in place of the
  registry, and Windows' own uninstall entry always carries one
  (`registryAddInstallInfo` writes it into `UninstallString`), so from
  Settings, Apps an install for everyone elevates in `un.onInit` whatever
  else is installed. The template behaviour, both switches included, is
  pinned in the static test.
- The user guide and the Feature Guide said the default data folder is
  cleared "if you chose other folders at first-run setup". The code clears
  it whenever the data folder is another one, which can hold a whole earlier
  set of sessions and logs. Both now say so, and both describe the
  administrator prompt and the refusal.

**Review round 3: the ADR-009 adversarial pass (same day).** Changes:

- `CccHideDeleteAppData`, last in `customRemoveFiles` (after
  `CccReportLeftFiles` has read the flag), writes `$CMDLINE` again with each
  `delete-app-data`, in any case, as `kept-app-data`. electron-builder's own
  step for the flag reads it through `GetParameters` and `GetOptions` and so
  finds none; its flag tests built on StdUtils (`isUpdated` and the like)
  read the process's own command line and do not change. With the flag
  given, Keep them, Setup's own run and a refused hand-over keep
  everything, and Remove them removes what this file removes: on Remove
  them `claude-conductor` goes through `CccRemoveTree`, and the app never
  makes `AI Code Conductor` in the roaming folder.
- One message (`MessageBox`, `/SD IDOK`, only on a run someone sees) names
  the folders kept after Remove them: a folder `CccUserFolderUsable`
  refused, one where an entry of the app's stayed, Electron's folder when it
  stayed, or the two folders a refused hand-over's page named. A silent run
  keeps the details lines only. `CccUserFolderUsable` now answers 2 for a
  folder that is not there, so that is not counted, and takes the macro its
  lines go to (`CccDetail`, or `CccQuiet` in the caches clean-up, which adds
  notes of its own).
- The registry keys are deleted only when no data or resources folder was
  refused.
- The staged-updates clean-up runs `CccUserFolderUsable` on the data folder
  before its `ccc-upd-*` loop; its link checks are pinned in the static test.
- `CccIsOwnFolder` decides by name only: named after the app, or the
  resources folder inside such a folder (which the default data folder's
  always is). A folder the user chose keeps every name another program
  could use, whatever else is in it, so a tools folder of their own keeps
  its scripts and skills.
- `IsSameOrInside` counts every path on a drive as inside `X:\`.
- `CccRemoveTree` (and `CccRemoveAppNamesIn`) leave alone a name ending in a
  space or a dot.
- Tests: the static test sees every writer of `$cccUnRemove` and
  `$cccUnAsked`, not `StrCpy` alone; `CccAppName` is pinned, with a
  behaviour case for which list applies to which folder; the "another user"
  behaviour case no longer depends on how the tests are run (this copy's
  own user is made one no process runs as, and a process id no process has
  stands for "cannot tell"); electron-builder's step runs in the probe after
  `customUnInstall`.

**Review round 4 (same day).**
Changes:

- Every check for a link in this ticket's code now checks a folder in the
  same spelling it reads it with (`<folder>\`, as in `<folder>\*.*`): the
  walk's check of each entry and of each folder it takes off the stack,
  `CccUserFolderUsable`'s own check, the in-app browser's profile, Setup's
  installer copy, and the staged updates (the data folder, its `updates`
  folder and each `ccc-upd-*`). A folder the app's names go from passes
  through those checks first, so its entries do too. `CccUserFolderUsable`
  also leaves alone a recorded folder whose name ends in a space or a dot.
- `CccHideDeleteAppData` is replaced by `CccClearCommandLine`, last in
  `customRemoveFiles` once this file has read all it needs: it clears the
  command line, so electron-builder's step finds no parameters at all. The
  static test pins that, in every pinned template, nothing after
  `customRemoveFiles` but that step reads the command line.
- The staged-updates clean-up checks the `updates` folder, not the whole
  data folder, so an uninstall started from one of the app's own terminals
  (whose Claude Code folder is inside the data folder) removes them too. On a
  run someone sees, a downloaded update or an in-app browser profile still
  there at the end goes into the one message, whatever the data choice,
  rechecked after the data removal (`CccAddStillThere`).
- `CccUserFolderUsable` answers "not there" only when the nearest folder
  above it that can be read has no entry of its name. A recorded folder that
  is there but cannot be read (a drive or share not connected, a link to
  nothing, no rights) is kept, named in the message, and keeps the registry
  key.
- A name another program could use, kept in a folder not named after the
  app, now names that folder in the message after Remove them.
- A refused hand-over names only the folders its page named, or a plain line.
- New makensis cases: a link in a profile folder, in the browser profile and
  in a staged update, each to a folder that must stay; recorded folders that
  are a link or end in a space; folders that cannot be read; the generic names kept; the
  caches named in the message on Keep and on Remove; a staged update whose
  name ends in a space beside a real one; the flag in capitals and in another
  spelling with Keep.

**Review round 5 (same day).**

- The staged-updates clean-up checks the data folder and its `updates`
  folder for a link first, then runs `CccUserFolderUsable` on `updates`, so
  an `updates` folder that is a link keeps its own note.
- `CanonPathPair` copies the whole path, whatever characters it holds: the
  copy runs for the path's length, read once, with no other bound, so it
  never hands back part of a path. The same holds for every loop over a path,
  a name or the notes that the removal code reaches: `CccUserFolderUsable`'s
  checks for a `.` or `..` step and for a share's top folder, its climb to
  the folder above (no longer through FileFunc's `GetParent`), where
  `IsSameOrInside` finds the end of a path, and the notes printer. A static
  case pins the class.
- New makensis case: a data folder under a parent with a zero-width
  non-joiner in its name. Remove them removes it with its staged updates, and
  nothing above or beside it.

**Open.** The makensis behaviour cases (`installer-nsis-behaviour.test.ts`)
have not run on the owner's machine; CI and the VM run them. VM checks still
to do:

1. An all-users install only, `Uninstall.exe` started from its folder without
   elevation: expect the administrator prompt first, then Welcome and Your
   data once, no hang (the new UAC call in `customUnInit` runs from
   `un.onInit` here), and the answer honoured, for Remove and for Keep.
2. A per-user and an all-users install both present, the uninstaller exe
   started from its install folder with no switch, "for everyone" picked on
   the install mode page: expect Welcome, Your data, the install mode page,
   the administrator prompt, then straight to Uninstalling with the first
   answer. Once with the same user's consent (Remove honoured), once with
   another administrator's password (data kept, and the message naming the
   two folders shown before Finish). From Settings, Apps with both installs,
   the entry's `/allusers` brings the administrator prompt first, and the
   elevated copy asks once.
3. Whether a non-elevated per-user uninstall leaves `Un_A.exe`.
4. Remove them with a file of the data folder held open: the message names
   that folder before Finish. Keep them given `--delete-app-data`:
   `%APPDATA%\claude-conductor` stays.
5. Keep them with a staged update's file held open: the message names the
   `updates` folder before Finish. Uninstall from one of the app's own
   terminals: the staged updates go.

Mac and Linux still have no uninstaller (an in-app reset would be a separate
ticket).
