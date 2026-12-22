// The one way the user's own settings of a program reach an account the app added, on this computer (ADR-068). The
// program's package says which file it is and what the account's file shall hold (ProviderSettingsPart); this file is
// the only place that reads and writes it, with the guards the copy has needed. It names no program.
//
// 2.1.3-beta.42: moved out of account-profiles.ts, where it was written for one program. A part whose account file is
// the app's copy (`whole`) is written here; one whose file is the program's own is not written yet.
import fs from 'node:fs'
import path from 'node:path'
import { atomicWriteFileSync } from './atomic-write'
import { decodeSettingsText } from './settings-text'
import { recordSettingsSanitise } from './managed-launch-state'
import { isSelfReferentialLink, resolvesInsideDir, isLink } from './path-checks'
import { logInfo, logWarn } from './debug-logger'
import type { ProviderSettingsPart } from './providers/core'

/** The largest file of the user's own that is read, matching the cap the project-settings scan uses. It sits on the
 *  start's path, which is synchronous, so the bound is on blocked main-thread time rather than on disk. */
const MAX_SHARED_SETTINGS_BYTES = 128 * 1024

/**
 * Brings the user's own settings (`<userDir>/<part.file>`) into the account whose home is `home`
 * (`<home>/<part.accountFolder>/<part.file>`) and records what happened for the launch report. Synchronous: it runs
 * before the terminal exists. The user's own file is only ever read.
 *
 * Fail closed: a source that cannot be read or taken writes nothing and leaves no stale copy behind. A session then
 * starts without the settings, which is visible and recoverable; copying a file that could not be inspected is neither.
 * The write is staged under a random name and RENAMED over the destination, which replaces the directory entry, not the
 * inode, so a hard link from the copy back to the user's file is broken and never written through; and there is no
 * moment without a copy for a second session of the same account to start in. That is why an equal copy is written too.
 */
export function bringAccountSettings(part: ProviderSettingsPart | undefined, userDir: string, home: string): void {
  const account = path.basename(home)
  /** The record the launch report reads, and the line of the app's log that goes with it. */
  const note = (record: { removed: readonly string[]; refused?: string }, warning?: string): void => {
    recordSettingsSanitise(home, record)
    if (warning) logWarn(`[profiles] ${warning}`)
  }
  if (!part) {
    note({ removed: [], refused: "this account's program is not registered, so no settings copy was written" },
      `no settings part is registered, so nothing was written for profile ${account}`)
    return
  }
  // A file the program owns is not written here yet.
  if (!part.whole) return
  const src = path.join(userDir, part.file)
  const dest = path.join(home, part.accountFolder, part.file)
  const drop = (): void => { try { fs.rmSync(dest, { force: true }) } catch { /* absent */ } }

  if (!fs.existsSync(src)) {
    // The source is GONE, so the app's copy goes too: a user who deletes their file does not keep the last copy
    // applying to the account. Delete is the more destructive operation, so it takes the same two guards as a write:
    // a config folder redirected into another account would make this delete THAT account's copy, and a link at the
    // copy's place was planted by something else.
    if (!resolvesInsideDir(home, dest)) {
      note({ removed: [], refused: 'the settings location for this account resolves outside its own home, so the stale copy was left in place' },
        `the settings copy path for ${account} resolves outside that profile home; refusing to remove it`)
    } else if (isLink(dest)) {
      note({ removed: [], refused: 'the settings file for this account is a link to somewhere else, so it was left in place' },
        `the settings copy path for ${account} is a symbolic link; refusing to remove it`)
    } else {
      drop()
      // NOTHING TO COPY is a RESULT, not the absence of one: with no record the launch report would say the launch
      // did not check the copy, which the user could not act on.
      note({ removed: [] })
    }
    return
  }

  // SELF-REFERENCE GUARD -- before the file is read, and before anything is written or removed because of what it
  // holds. A session started from inside another of this app's sessions can inherit that account's home as the user's,
  // so `src` and `dest` are ONE file: a readable one would be rewritten with what the account may not have, an
  // unreadable one deleted. The canonicalising check, so a short name, a `\\?\` prefix or a linked shared root cannot
  // spell its way around it.
  if (isSelfReferentialLink(src, dest)) {
    note({ removed: [], refused: 'the profile home resolves to the shared settings location, so no copy was written' },
      `shared ${part.file} and the profile copy for ${account} resolve to one file; leaving it untouched`)
    return
  }
  // CONTAINMENT: the account's config folder redirected elsewhere would put this account's copy in another's.
  if (!resolvesInsideDir(home, dest)) {
    note({ removed: [], refused: 'the settings location for this account resolves outside its own home, so no copy was written' },
      `the settings copy path for ${account} resolves outside that profile home; refusing to write it`)
    return
  }
  // ...and the LEAF, which neither check above canonicalises. The app never makes this file a link.
  if (isLink(dest)) {
    note({ removed: [], refused: 'the settings file for this account is a link to somewhere else, so no copy was written' },
      `the settings copy path for ${account} is a symbolic link; refusing to write through it`)
    return
  }

  let raw: string
  try {
    // The buffer is the bound, not a stat: one descriptor, one read of at most the cap and one byte more, so a file that
    // grows between a stat and a read is never read whole. A byte past the cap is the refusal. Read only.
    const fd = fs.openSync(src, 'r')
    let bytesRead: number
    const buf = Buffer.allocUnsafe(MAX_SHARED_SETTINGS_BYTES + 1)
    try {
      bytesRead = fs.readSync(fd, buf, 0, MAX_SHARED_SETTINGS_BYTES + 1, 0)
    } finally {
      fs.closeSync(fd)
    }
    if (bytesRead > MAX_SHARED_SETTINGS_BYTES) {
      note({ removed: [], refused: `shared ${part.file} is larger than ${Math.floor(MAX_SHARED_SETTINGS_BYTES / 1024)} KB, so no copy was written` },
        `shared ${part.file} is over the ${MAX_SHARED_SETTINGS_BYTES}-byte cap; not copying it into profile ${account}`)
      drop()
      return
    }
    // Decoded as the program decodes it (a byte-order mark, UTF-16LE), so a file it applies is one the copy carries.
    raw = decodeSettingsText(buf, bytesRead)
  } catch (e) {
    // The errno ONLY: a filesystem error's message holds the absolute path, and so the user's name, and this string
    // reaches the screen.
    const code = (e as NodeJS.ErrnoException)?.code ?? 'unknown error'
    note({ removed: [], refused: `shared ${part.file} could not be read (${code})` })
    drop()
    return
  }
  const composed = part.compose(raw, null)
  if (composed.text === null) {
    // A refusal IS a warning: the user's settings silently stop applying to this account until they fix the file.
    note({ removed: composed.leftOut, refused: composed.refused },
      `not copying shared ${part.file} into profile ${account}: ${composed.refused ?? 'sanitiser refused it'}`)
    drop()
    return
  }
  // The record is written AFTER the write: a write that fails must not leave a report claiming removals that are not on
  // disk. 0600: the folder is owner-only already (0700), and the copy is too.
  atomicWriteFileSync(dest, composed.text, { mode: 0o600 })
  note({ removed: composed.leftOut, refused: composed.refused })
  // Routine, not a fault: it fires at every start for a user who keeps variables in their settings.
  if (composed.leftOut.length) logInfo(`[profiles] sanitised the settings copy for profile ${account}: removed ${composed.leftOut.join(', ')}`)
}
