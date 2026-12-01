## 2026-12-01 -- 2.1.3-beta.25: what the #468 re-attack left in the Windows uninstaller (aicc_planning#476)

**Problem.** The final re-attack on the uninstaller's Keep / Remove your data
work (aicc_planning#468) passed with nothing at MAJOR or above, and listed
eleven smaller leftovers in `build/installer.nsh` and its two tests. One
broke a promise #468 makes: a data or resources folder whose path is 260
characters or more (the app can make one, since Node reaches it through
`\\?\`) read as "not there", because the uninstaller is not long-path aware.
After Remove them the details then said "Nothing to remove", no message
named the folder, and the registry key went while the data stayed.

**Changes** (`build/installer.nsh`):

1. `CccUserFolderUsable`: a folder that cannot be listed and whose
   `"<folder>\*.*"` is 260 characters or more answers 0 ("Left ... because
   its path is too long for the uninstaller to read."), before the climb, so
   it is kept, named in the message, and keeps the registry key. The same
   class one level down: `CccRemoveAppNamesIn` keeps, says and names (KEPT)
   an entry of the app's whose own path is 260 or more, which every test
   after it would have found not there.
2. The two name lists (`CccDataName`, `CccResourcesName`, prefixes included)
   compare through a LogicLib test of this file's own, `CccNameIs`
   (`_CccNameIs`: CompareStringOrdinal with case ignored, equal on 2; the
   names go on the stack, never into the call's text). LogicLib's `==` is
   lstrcmpi, which took a name with a zero-width non-joiner in it, or the
   sharp s for ss, for one of the app's.
3. The climb's test for an entry in the folder above is now two looks:
   `"$1"` as a name, then `${GetFileAttributes} "$1\"` (no error means it is
   there), so an entry whose name Windows reads otherwise as a last name
   (`x ` or `nul`) is not taken for one that is not there.
4. The five searches the removal reaches (`CccRemoveTree`,
   `CccRemoveAppNamesIn`, both staged-updates loops, `CccReportLeftFiles`)
   end on a name of no length (`StrLen`), not on a compare with "", which a
   name made only of characters lstrcmpi counts as nothing would pass.
5. Electron's folder (`%APPDATA%\claude-conductor`) goes through
   `CccUserFolderUsable` whether or not it can be listed, so one that is
   there but cannot be read is kept and named; one that is not there is
   nothing to remove.
6. `CccReportLeftFiles` checks an entry for a link in the spelling it reads it
   with (`"$3\$5\"`).

Item 11 (the Keep message's lead line over a list that holds only a cache
path) is the owner's call and is not changed: the approved wording stays as
it is, byte for byte.

**Tests.** `installer-branding-guard.test.ts` (static): the new and moved
lines pinned; `_CccNameIs` line for line and no other compare left in the two
lists; the loop scanner (item 7) now reads a search's name as a moving value
and catches a compare with "" either way round, quoted, with `S==`, `!=` or
any LogicLib test (`${Unless}`, `${IfNot}`, the loop tests), by the last
write above it, with self-tests; the link-spelling class covers the
leftovers report and the climb's second look; Electron's check has no
"can be listed" gate around it. Each pin was red with its line reverted.
`installer-nsis-behaviour.test.ts` (makensis, CI and VM only, not run on the
owner's machine): a 262-character data folder and a 263-character entry
(item 1); a recorded folder under a link to nothing named `x ` or `nul`
(item 3); look-alike names kept beside the app's own in capitals (item 2);
Electron's folder as a link to nothing (item 5); directory symbolic links
beside the junctions in the read-spelling case (item 8); and (item 9) the
command line a step after `customRemoveFiles` reads is empty while the
report still read `--delete-app-data`, a data folder recorded as a link
named `nul` or ending in a space beside a real folder of that name, an
updates folder that is a directory symbolic link, a Claude Code folder at
`ab` beside a data folder under `ab` + zero-width non-joiner, and, on a run
someone sees, the updates folder named in the message when it was refused or
is a link.

**Open.**

- The makensis cases run in CI and on the VM only.
- VM check still to do (item 10): an all-users uninstall with an outer copy
  (the uninstaller started from its own folder, no switch, a per-user install
  present too, "for everyone" picked), with a staged update held open: the
  message before Finish names the `updates` folder, proving LEFT ($R9)
  reaches the elevated copy through `UAC_SYNCREGISTERS`.
- Not changed here, same class, outside this ticket: `CccIsOwnFolder` and
  `IsLegacyBrandFolder` still compare with lstrcmpi (whether a folder is
  named after the app); the helper, Codex pick folder and legacy-install
  searches still end on `== ""`; the staged-updates step skips a data
  folder whose `updates` path is too long to read without a note.
