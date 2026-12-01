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
   `"<folder>\*.*"` is 260 characters or more is kept ("Left ... because its
   path is too long for the uninstaller to read."), named in the message,
   and keeps the registry key, unless the nearest folder above it that can
   be read has no entry of its name. The climb finds that entry by listing
   that folder (item 3), since neither `"$1"` nor `"$1\"` reads a path that
   long. The same class one level down: `CccRemoveAppNamesIn` keeps, says
   and names (KEPT) an entry of the app's whose own path is 260 or more,
   which every test after it would have found not there. An entry of 256 to
   259 that stays gets its true reason too: a folder whose own `"\*.*"`
   reaches 260 is "too long for the uninstaller to read"; a file of that
   length was read and deleted, so one still there is in use.
2. The two name lists (`CccDataName`, `CccResourcesName`, prefixes included)
   compare through a LogicLib test of this file's own, `CccNameIs`
   (`_CccNameIs`: CompareStringOrdinal with case ignored, equal on 2; the
   names go on the stack, never into the call's text). LogicLib's `==` is
   lstrcmpi, which took a name with a zero-width non-joiner in it, or the
   sharp s for ss, for one of the app's.
3. The climb's test for an entry in the folder above is now three looks:
   `"$1"` as a name, then `${GetFileAttributes} "$1\"` (no error means it is
   there), then a listing of that folder, name by name with `CccNameIs`,
   read to its end. An entry whose name Windows reads otherwise as a last
   name (`x ` or `nul`) is not taken for one that is not there, and nor is
   one whose path is too long for the first two.
4. Every search in the file ends on a name of no length (`StrLen`), not on a
   compare with "", which a name made only of characters lstrcmpi counts as
   nothing would pass: the five the removal reaches (`CccRemoveTree`,
   `CccRemoveAppNamesIn`, both staged-updates loops, `CccReportLeftFiles`),
   the climb's listing, the helper clean-up and its half-made ConPTY copies,
   the three Codex pick folder searches, and Setup's two searches proving an
   old install (`CccProveInstallRoot`).
5. Every folder the data removal checks goes through `CccUserFolderUsable`
   whether or not it can be listed: Electron's folder
   (`%APPDATA%\claude-conductor`), the data folder's own resources folder,
   the app's default data folder and the resources folder in it. One that is
   there but cannot be read (no access, a link to nothing, a path too long to
   read) is kept and named, and the registry key stays; one that is not there
   is nothing to remove.
6. Every link test of a folder in the uninstall checks it in the spelling it
   is read with (`"<folder>\"`): the leftovers report (`"$3\$5\"`), the helper
   clean-up (the helper folder, its parent, each folder of its own, conpty and
   each half-made copy), the Codex pick folders (twice each), and Setup's
   descent into a chain folder. A link named `x ` beside a real `x` is checked
   as itself, never as the real folder.
7. The staged-updates step no longer skips a staged update whose path is too
   long to read without a word. It decides by the path it actually reads,
   not by the updates folder's own length: for a data folder of D
   characters, the updates folder's `"\*.*"` is D + 12 (260 from D = 248),
   the search `"<data>\updates\ccc-upd-*"` D + 18 (from 242), and a staged
   update's own `"\*.*"` D + 27 (from 233, for the app's 14-character
   names). The removal walks a staged update only when its own `"\*.*"` is
   under 260. The look that puts the updates folder on LEFT runs at every
   length, outside the link and usable checks, and reads the search and each
   staged update in the plain spelling while that path is under 260, and
   otherwise, read-only, through the `\\?\` spelling Windows reads at any
   length (`\\?\UNC\` for a network path), with a note saying the path is too
   long. Nothing is removed through that spelling. `CccAddStillThere` keeps a
   LEFT line whose path is too long to check, since nothing could have
   removed it.
8. Folder names that decide whose folder it is compare with `CccNameIs` too:
   `CccIsOwnFolder`, the names the app had before (`IsLegacyBrandFolder`,
   shared with Setup's search for an old install), and the app's install
   folder name in `IsChainFolder` and `FindLegacyRoot`. In `CccIsOwnFolder`
   this is defence in depth: FileFunc's `GetFileName` stops at the first
   character lstrcmpi counts as nothing, so the old `==` never matched there.
   In Setup's descent it is a fix: a folder named like a chain folder with a
   zero-width non-joiner inside was stepped into, and an uninstaller in it
   proved the folder above an install.
9. Setup's `CccGetInQuotes` (installer pass) reads an `UninstallString` for
   its string's length, read once with `StrLen`, not to a character that
   compares equal to "". A recorded install path holding a character
   lstrcmpi counts as nothing read as naming no uninstaller: the record was
   judged unparseable and the replaced install's folder went unchecked for a
   running copy and unproved for the sweep.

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

After review (changes 4 to 8 widened): the loop scanner checks every search
in the file, the link-spelling class covers the helper clean-up and the Codex
pick folders, `CccRemoveUserData` has no "can be listed" gate around any
check, and the staged-updates step's look through `\\?\` is pinned line for
line, with nothing that removes naming `$R1`. New makensis cases: a staged
update under a 250-character data folder, named on Keep and on Remove them,
and an updates folder with none in it giving "Found no downloaded updates";
the data folder's own resources folder, the default data folder and its
resources folder each a link to nothing, kept and named with the key kept; a
250-character data folder with no resources folder of its own, nothing to
remove and the key gone; a Codex pick folder link named with a trailing
space beside a real one; a pick folder holding a file named only a
zero-width non-joiner, kept whole; and Setup's descent never stepping into a
chain folder's look-alike.

After the recheck: two makensis cases expected `sessions\tabs.json` under a
250-character data folder to go, though `"<data>\sessions\*.*"` is 263 and
cannot be listed; they now use entries the uninstaller can read at that
length (`logs.db` at 258, `logs\a` at 257 in a folder whose `"\*.*"` is
259), and every long-path case writes out its sums against one rule (a
folder it lists has `"<folder>\*.*"` under 260, a file it deletes a path
under 260). New makensis cases: a staged update under a data folder of 240
characters (searched as usual, not readable) and of 245 (not even
searchable), each named on Keep; the 250-character updates entry kept with
"too long" in the details; and a recorded uninstaller whose path holds a
zero-width non-joiner, read whole and carried as proof. Static: the
staged-updates look pinned line for line outside every check, with the
band sums; the kept entry's reason pinned; `CccGetInQuotes` line for line,
and the loop scanner run over every macro and Function in the file, where
the only loops that read one character at a time and end on "" are
`CccCharIn` (a set of characters written out in each call) and
`CccNextPair` (the pid lists the app-running check builds), neither a path.

**Open.**

- The makensis cases run in CI and on the VM only.
- VM check still to do (item 10): an all-users uninstall with an outer copy
  (the uninstaller started from its own folder, no switch, a per-user install
  present too, "for everyone" picked), with a staged update held open: the
  message before Finish names the `updates` folder, proving LEFT ($R9)
  reaches the elevated copy through `UAC_SYNCREGISTERS`.
