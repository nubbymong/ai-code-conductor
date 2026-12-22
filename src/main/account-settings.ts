// The one way the user's own settings of a program reach an account the app added, on this computer (ADR-068). The
// program's package says which file it is and what the account's file shall hold (ProviderSettingsPart); this file is
// the only place that reads and writes it, with the guards the copy has needed. It names no program.
//
// 2.1.3-beta.42: moved out of account-profiles.ts, where it was written for one program. A part whose account file is
// the app's copy (`whole`) is written whole; one whose file is the program's own is read, composed with the user's and
// written back only while it is still what was read (#846). The part may name the user's instructions file too, which an
// added account takes whole (#866).
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { atomicWriteFileSync } from './atomic-write'
import { decodeSettingsText } from './settings-text'
import { recordSettingsSanitise, recordAccountSettingsFindings } from './managed-launch-state'
import { isSelfReferentialLink, resolvesInsideDir, isLink } from './path-checks'
import { logInfo, logWarn } from './debug-logger'
import type { ComposedSettings, ProviderSettingsPart } from './providers/core'
import type { PreflightFinding } from '../shared/providers'

/** The largest file of the user's own that is read, matching the cap the project-settings scan uses. It sits on the
 *  start's path, which is synchronous, so the bound is on blocked main-thread time rather than on disk. */
const MAX_SHARED_SETTINGS_BYTES = 128 * 1024
/** The largest account file that is read, for a file the program writes too. */
const MAX_ACCOUNT_SETTINGS_BYTES = 1024 * 1024

/** What the start of a session has to tell the user about their own settings; nothing: null. */
export interface AccountSettingsOutcome {
  /** Nothing was brought: which file it was about; `result`: neither, the two could not be combined. */
  readonly refused?: { readonly file: 'user' | 'account' | 'result'; readonly why: 'unreadable' | 'too-large'; readonly line?: number }
  /** Entries of the user's file the program can not load, by name. */
  readonly unloadable?: readonly string[]
}

/** The last refusal logged for each account file, so a file that stays unreadable is logged once. */
const loggedRefusals = new Map<string, string>()
/** What was last said to stay out of each account file, so a change is said once, written or not. */
const loggedKept = new Map<string, string>()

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
 *
 * A file that is the program's own (`whole` false) is never removed and never written unless it is still what the text
 * was composed from: on any refusal it stays as it is. `leftOut`: the choices the user turned off for this account.
 */
export function bringAccountSettings(part: ProviderSettingsPart | undefined, userDir: string, home: string,
  leftOut: readonly string[] = []): AccountSettingsOutcome | null {
  const account = path.basename(home)
  /** The record the launch report reads, and the line of the app's log that goes with it. */
  const note = (record: { removed: readonly string[]; refused?: string }, warning?: string): void => {
    recordSettingsSanitise(home, record)
    if (warning) logWarn(`[profiles] ${warning}`)
  }
  if (!part) {
    note({ removed: [], refused: "this account's program is not registered, so no settings copy was written" },
      `no settings part is registered, so nothing was written for profile ${account}`)
    return null
  }
  if (!part.whole) return keepAccountFile(part, userDir, home, leftOut)
  const src = path.join(userDir, part.file)
  const dest = path.join(home, part.accountFolder, part.file)
  const drop = (): void => { try { removeFile(dest) } catch { /* absent */ } }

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
    return null
  }

  // SELF-REFERENCE GUARD -- before the file is read, and before anything is written or removed because of what it
  // holds. A session started from inside another of this app's sessions can inherit that account's home as the user's,
  // so `src` and `dest` are ONE file: a readable one would be rewritten with what the account may not have, an
  // unreadable one deleted. The canonicalising check, so a short name, a `\\?\` prefix or a linked shared root cannot
  // spell its way around it.
  if (isSelfReferentialLink(src, dest)) {
    note({ removed: [], refused: 'the profile home resolves to the shared settings location, so no copy was written' },
      `shared ${part.file} and the profile copy for ${account} resolve to one file; leaving it untouched`)
    return null
  }
  // CONTAINMENT: the account's config folder redirected elsewhere would put this account's copy in another's.
  if (!resolvesInsideDir(home, dest)) {
    note({ removed: [], refused: 'the settings location for this account resolves outside its own home, so no copy was written' },
      `the settings copy path for ${account} resolves outside that profile home; refusing to write it`)
    return null
  }
  // ...and the LEAF, which neither check above canonicalises. The app never makes this file a link.
  if (isLink(dest)) {
    note({ removed: [], refused: 'the settings file for this account is a link to somewhere else, so no copy was written' },
      `the settings copy path for ${account} is a symbolic link; refusing to write through it`)
    return null
  }

  let raw: string
  try {
    const bytes = readUpTo(src, MAX_SHARED_SETTINGS_BYTES)
    if (bytes === 'too-large') {
      note({ removed: [], refused: `shared ${part.file} is larger than ${Math.floor(MAX_SHARED_SETTINGS_BYTES / 1024)} KB, so no copy was written` },
        `shared ${part.file} is over the ${MAX_SHARED_SETTINGS_BYTES}-byte cap; not copying it into profile ${account}`)
      drop()
      return null
    }
    // Gone between the check above and here: said as any read that failed.
    if (bytes === null) throw Object.assign(new Error('gone'), { code: 'ENOENT' })
    // Decoded as the program decodes it (a byte-order mark, UTF-16LE), so a file it applies is one the copy carries.
    raw = decodeSettingsText(bytes, bytes.length)
  } catch (e) {
    // The errno ONLY: a filesystem error's message holds the absolute path, and so the user's name, and this string
    // reaches the screen.
    const code = (e as NodeJS.ErrnoException)?.code ?? 'unknown error'
    note({ removed: [], refused: `shared ${part.file} could not be read (${code})` })
    drop()
    return null
  }
  let composed: ComposedSettings
  try {
    composed = part.compose(raw, null)
  } catch {
    // Never the message: a parser's message can hold text of the file.
    note({ removed: [], refused: `shared ${part.file} could not be read, so no copy was written` },
      `shared ${part.file} could not be taken into profile ${account}`)
    drop()
    return null
  }
  if (composed.text === null) {
    // A refusal IS a warning: the user's settings silently stop applying to this account until they fix the file.
    note({ removed: composed.leftOut, refused: composed.refused },
      `not copying shared ${part.file} into profile ${account}: ${composed.refused ?? 'sanitiser refused it'}`)
    drop()
    return null
  }
  // The record is written AFTER the write: a write that fails must not leave a report claiming removals that are not on
  // disk. 0600: the folder is owner-only already (0700), and the copy is too.
  atomicWriteFileSync(dest, composed.text, { mode: 0o600 })
  note({ removed: composed.leftOut, refused: composed.refused })
  // Routine, not a fault: it fires at every start for a user who keeps variables in their settings.
  if (composed.leftOut.length) logInfo(`[profiles] sanitised the settings copy for profile ${account}: removed ${composed.leftOut.join(', ')}`)
  return null
}

/** Removes a file; one that is not there is no fault. */
const removeFile = (file: string): void => fs.rmSync(file, { force: true })

/** The bytes of a file; null: no file. Throws for any other failure. The buffer is the bound, not a stat: one
 *  descriptor, one read of at most the cap and one byte more, so a file that grows between a stat and a read is never
 *  read whole. A byte past the cap is the refusal. Read only, and the open never waits: a named pipe at the file's
 *  place would hold it until something wrote there. */
function readUpTo(file: string, max: number): Buffer | 'too-large' | null {
  let fd: number
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
  try {
    const buf = Buffer.allocUnsafe(max + 1)
    const read = fs.readSync(fd, buf, 0, max + 1, 0)
    return read > max ? 'too-large' : buf.subarray(0, read)
  } finally {
    fs.closeSync(fd)
  }
}

/** The text of `bytes` when they are UTF-8, or the line of the first byte that is not. */
function utf8(bytes: Buffer, keepMark: boolean): { text: string } | { line: number } {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: keepMark })
  try {
    return { text: decoder.decode(bytes) }
  } catch {
    // A line end is never part of a longer character, so each line can be tried on its own.
    let line = 1
    for (let from = 0; ; line++) {
      const end = bytes.indexOf(10, from)
      try {
        decoder.decode(bytes.subarray(from, end < 0 ? bytes.length : end))
      } catch {
        return { line }
      }
      if (end < 0) return { line }
      from = end + 1
    }
  }
}

/** The settings of an account whose file the program writes too: composed with the user's, written back only while the
 *  account's file is still what was read. */
function keepAccountFile(part: ProviderSettingsPart, userDir: string, home: string, leftOut: readonly string[]): AccountSettingsOutcome | null {
  const src = path.join(userDir, part.file)
  const dest = path.join(home, part.accountFolder, part.file)
  const account = path.basename(home)
  const skip = (why: string): null => {
    recordSettingsSanitise(home, { removed: [], refused: why })
    if (loggedRefusals.get(dest) !== why) logWarn(`[profiles] ${account}: ${why}`)
    loggedRefusals.set(dest, why)
    return null
  }
  const refuse = (file: 'user' | 'account' | 'result', why: 'unreadable' | 'too-large', words: string, line?: number): AccountSettingsOutcome => {
    skip(words)
    return { refused: { file, why, ...(line !== undefined ? { line } : {}) } }
  }
  // The account's file is the user's own, or stands somewhere else than in the account: nothing to bring into it.
  if (isSelfReferentialLink(src, dest)) return skip(`this account's ${part.file} is your own file, so it was left as it is`)
  if (!resolvesInsideDir(home, dest)) return skip(`this account's ${part.file} resolves outside its own home, so it was left as it is`)
  if (isLink(dest)) return skip(`this account's ${part.file} is a link to somewhere else, so it was left as it is`)

  /** Read and decode one of the two files. A refusal in fixed words and the file's name: an error's message holds a path. */
  const read = (file: 'user' | 'account'): { bytes: Buffer | null; text: string | null } | AccountSettingsOutcome => {
    const whose = file === 'user' ? `your own ${part.file}` : `this account's ${part.file}`
    const max = file === 'user' ? MAX_SHARED_SETTINGS_BYTES : MAX_ACCOUNT_SETTINGS_BYTES
    let bytes: Buffer | 'too-large' | null
    try {
      bytes = readUpTo(file === 'user' ? src : dest, max)
    } catch (e) {
      return refuse(file, 'unreadable', `${whose} could not be read (${(e as NodeJS.ErrnoException).code ?? 'unknown error'}), so nothing was brought`)
    }
    if (bytes === 'too-large') return refuse(file, 'too-large', `${whose} is larger than ${max / 1024} KB, so nothing was brought`)
    if (bytes === null) return { bytes, text: null }
    // The account's byte-order mark stays in the text, so an unchanged file compares equal.
    const decoded = utf8(bytes, file === 'account')
    if ('line' in decoded) return refuse(file, 'unreadable', `${whose} could not be read at line ${decoded.line}, so nothing was brought`, decoded.line)
    return { bytes, text: decoded.text }
  }
  const user = read('user')
  if (!('text' in user)) return user
  const held = read('account')
  if (!('text' in held)) return held

  let composed: ComposedSettings
  try {
    composed = part.compose(user.text, held.text, leftOut)
  } catch {
    // Never the message: a parser's message can hold text of either file.
    return refuse('user', 'unreadable', `your own ${part.file} could not be read, so nothing was brought`)
  }
  if (composed.refused !== undefined) {
    return refuse(composed.refusedAt?.file ?? 'user', 'unreadable', composed.refused, composed.refusedAt?.line)
  }
  loggedRefusals.delete(dest)
  const outcome = composed.unloadable?.length ? { unloadable: composed.unloadable } : null
  let wrote = false
  if (composed.text !== null && composed.text !== held.text) {
    const unchanged = (): boolean => {
      try {
        const now = readUpTo(dest, MAX_ACCOUNT_SETTINGS_BYTES)
        return held.bytes === null ? now === null : now !== null && now !== 'too-large' && now.equals(held.bytes)
      } catch {
        return false
      }
    }
    if (!atomicWriteFileSync(dest, composed.text, { mode: 0o600, stillWanted: unchanged })) {
      logWarn(`[profiles] ${account}: ${part.file} changed while the app prepared it, so nothing was written`)
      return outcome
    }
    wrote = true
  }
  // By names only. What stays out, or stays the account's own, is said when it changes, also where nothing is written.
  const named = (lists: ReadonlyArray<readonly [string, readonly string[]]>): string =>
    lists.filter(([, names]) => names.length).map(([what, names]) => `${what} ${names.join(', ')}`).join('; ')
  const kept = named([['left out', composed.leftOut], ['could not be loaded:', composed.unloadable ?? []], ['kept the account\'s own', composed.own]])
  if (wrote) {
    const changed = named([['brought', composed.brought ?? []],
      ['went with this account\'s own settings (one switched off stays off when it returns):', composed.tookOwn ?? []]])
    logInfo(`[profiles] ${part.file} of ${account} updated: ${[changed, kept].filter(Boolean).join('; ') || 'keys taken out'}`)
  } else if (kept && kept !== loggedKept.get(dest)) logInfo(`[profiles] ${part.file} of ${account}: ${kept}`)
  loggedKept.set(dest, kept)
  // Recorded after the write, so a report never claims what is not on disk.
  recordSettingsSanitise(home, { removed: composed.leftOut })
  return outcome
}

/** The lines the Accounts page draws for what a start could not bring (ADR-068). Fixed words: nothing of either file is
 *  ever in one, only a line number, the name of a tool entry and the program's own name. An earlier start's keys may
 *  still be in the account's file, so the words say only that nothing was added. */
export function accountSettingsFindings(outcome: AccountSettingsOutcome | null, displayName: string): PreflightFinding[] {
  const out: PreflightFinding[] = []
  const r = outcome?.refused
  if (r?.file === 'result') {
    out.push({
      id: 'settings-copy-refused',
      severity: 'warning',
      title: 'Your own settings were not added',
      detail: `The app could not combine your own ${displayName} settings with this account's, so this account's file was left as it was.`,
      action: 'Your files need no change. Please report this fault.',
    })
  } else if (r) {
    const whose = r.file === 'user' ? `your own ${displayName} settings` : `this account's ${displayName} settings`
    const then = r.file === 'user' ? 'nothing from them was added at this start' : 'your own settings were not added'
    const max = r.file === 'user' ? MAX_SHARED_SETTINGS_BYTES : MAX_ACCOUNT_SETTINGS_BYTES
    const big = r.why === 'too-large'
    const subject = !big && r.line !== undefined ? `Line ${r.line} of ${whose}` : `${whose[0].toUpperCase()}${whose.slice(1)}`
    out.push({
      id: 'settings-copy-refused',
      severity: 'warning',
      title: 'Your own settings were not added',
      detail: big ? `${subject} are larger than ${max / 1024} KB, so ${then}.` : `${subject} could not be read, so ${then}.`,
      action: big ? 'Make the file smaller, then restart the session.' : `Check ${r.line !== undefined ? 'that line' : 'the file'}, then restart the session.`,
    })
  }
  const bad = outcome?.unloadable ?? []
  if (bad.length > 0) {
    const one = bad.length === 1
    out.push({
      id: 'settings-entry-left-out',
      severity: 'warning',
      title: `${one ? 'A tool' : 'Some tools'} in your own settings ${one ? 'was' : 'were'} left out`,
      detail: `${displayName} cannot load the tool ${one ? 'entry' : 'entries'} ${bad.map((n) => `"${n}"`).join(', ')} in your own settings: a tool needs a command or an address, and not both.`,
      action: `Give ${one ? 'it' : 'each'} one of the two, or take the ${one ? 'entry' : 'entries'} out, then restart the session.`,
    })
  }
  return out
}

/** The record of what the app put in an account's copy of the user's instructions: the SHA-256 of its bytes, in a file
 *  beside it named as a Windows machine's account names its own (ADR-030). Never a line inside: the program reads it all. */
const COPY_RECORD_PREFIX = '.aicc-copy.'
/** Nothing in it but white space, as the program counts it: it reads its next name then. */
const BLANK = /^\p{White_Space}*$/u
const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** Why the user's instructions did not reach an account at a start. */
export interface AccountInstructionsRefusal {
  readonly file: 'user' | 'account'
  readonly why: 'unreadable' | 'too-large' | 'not-written'
}

/**
 * Brings the user's own instructions file (`part.instructions`) from the user's folder of the program into the account
 * whose home is `home`, by the rule a Windows machine's account has (ADR-030): written while the account has no such
 * file or still holds what the app wrote there, and taken out again when the user's own is gone. A file the account
 * made its own is never touched, and the user's is only read. The bytes are copied as they are; no text of either file
 * is logged. Synchronous: it runs before the program starts, and never throws.
 */
export function bringAccountInstructions(part: ProviderSettingsPart, userDir: string, home: string): AccountInstructionsRefusal | null {
  const decl = part.instructions
  if (!decl) return null
  const account = path.basename(home)
  const dir = path.join(home, part.accountFolder)
  const dest = path.join(dir, decl.file)
  const record = path.join(dir, COPY_RECORD_PREFIX + decl.file)
  const skip = (why: string): null => {
    if (loggedRefusals.get(dest) !== why) logWarn(`[profiles] ${account}: ${why}`)
    loggedRefusals.set(dest, why)
    return null
  }
  const refuse = (file: AccountInstructionsRefusal['file'], why: AccountInstructionsRefusal['why'], words: string): AccountInstructionsRefusal => {
    skip(words)
    return { file, why }
  }
  const code = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? 'unknown error'

  // The settings file's guards: the account's file is the user's own, or stands somewhere else than in the account.
  if (isSelfReferentialLink(path.join(userDir, decl.file), dest)) return skip(`this account's ${decl.file} is your own file, so it was left as it is`)
  if (!resolvesInsideDir(home, dest)) return skip(`this account's ${decl.file} resolves outside its own home, so it was left as it is`)
  if (isLink(dest)) return skip(`this account's ${decl.file} is a link to somewhere else, so it was left as it is`)

  // The user's: the first of the program's names that is a file with text, as the program reads its own folder. One that
  // is there and cannot be taken stops here: another name does not stand in for it.
  let wanted: Buffer | null = null
  for (const name of [...(decl.readFirst ?? []), decl.file]) {
    const src = path.join(userDir, name)
    let bytes: Buffer | 'too-large' | null
    try {
      bytes = readUpTo(src, MAX_SHARED_SETTINGS_BYTES)
    } catch (e) {
      // None there, or a folder by that name: the program passes it by too.
      if (code(e) === 'ENOENT' || code(e) === 'EISDIR') continue
      return refuse('user', 'unreadable', `your own ${name} could not be read (${code(e)}), so it was not brought`)
    }
    if (bytes === 'too-large') return refuse('user', 'too-large', `your own ${name} is larger than ${MAX_SHARED_SETTINGS_BYTES / 1024} KB, so it was not brought`)
    if (bytes !== null && !BLANK.test(bytes.toString('utf8'))) { wanted = bytes; break }
  }

  let recorded = ''
  try {
    const bytes = isLink(record) ? null : readUpTo(record, 128)
    if (bytes !== null && bytes !== 'too-large') recorded = bytes.toString('latin1').trim()
  } catch { /* no record that reads is no record */ }

  // The account's (null: none). Its own without more: a file larger than the app ever writes, or a folder at its place.
  let held: Buffer | 'own' | null
  try {
    const read = readUpTo(dest, MAX_SHARED_SETTINGS_BYTES)
    held = read === 'too-large' ? 'own' : read
  } catch (e) {
    if (code(e) === 'EISDIR') held = 'own'
    else {
      const why = `this account's ${decl.file} could not be read (${code(e)}), so it was left as it is`
      return wanted ? refuse('account', 'unreadable', why) : skip(why)
    }
  }
  const wantedHash = wanted ? sha256(wanted) : null
  const heldHash = Buffer.isBuffer(held) ? sha256(held) : null
  if (held !== null && (held === 'own' || (heldHash !== recorded && heldHash !== wantedHash))) {
    if (wanted && loggedKept.get(dest) !== 'own') logInfo(`[profiles] ${account}: ${decl.file} is this account's own, so your own was not brought`)
    loggedKept.set(dest, 'own')
    loggedRefusals.delete(dest)
    return null
  }
  loggedKept.delete(dest)

  /** Whether the account's file is still what was read: asked right before it is replaced or removed. */
  const unchanged = (): boolean => {
    try {
      const now = isLink(dest) ? 'own' : readUpTo(dest, MAX_SHARED_SETTINGS_BYTES)
      return held === null ? now === null : Buffer.isBuffer(now) && Buffer.isBuffer(held) && now.equals(held)
    } catch {
      return false
    }
  }
  const changed = `${decl.file} changed while the app prepared it, so nothing was written`
  try {
    if (!wanted) {
      // The user's own is gone, or holds nothing: the copy the app made goes, and its record.
      if (held !== null) {
        if (!unchanged()) return skip(changed)
        removeFile(dest)
        logInfo(`[profiles] ${decl.file} of ${account} updated: taken out, as your own is gone`)
      }
    } else if (heldHash !== wantedHash) {
      if (!atomicWriteFileSync(dest, wanted, { mode: 0o600, stillWanted: unchanged })) return skip(changed)
      logInfo(`[profiles] ${decl.file} of ${account} updated: brought your own instructions`)
    }
  } catch (e) {
    return refuse('user', 'not-written', `your own ${decl.file} could not be written into this account (${code(e)})`)
  }
  // The record after the copy. One that cannot be written leaves a copy that equals the user's file, which the next start
  // records again.
  try {
    if (!wanted) { if (recorded) removeFile(record) }
    else if (recorded !== wantedHash) atomicWriteFileSync(record, wantedHash!, { mode: 0o600 })
  } catch (e) {
    logWarn(`[profiles] ${account}: the record of ${decl.file} could not be written (${code(e)})`)
  }
  loggedRefusals.delete(dest)
  return null
}

/** The line the Accounts page draws where the user's instructions did not reach the account, in the fixed words of the
 *  settings' lines and nothing of either file. */
export function accountInstructionsFindings(refused: AccountInstructionsRefusal | null, displayName: string): PreflightFinding[] {
  if (!refused) return []
  const whose = `${refused.file === 'user' ? 'Your own' : 'This account\'s'} ${displayName} instructions on this computer`
  const { why } = refused
  const detail = why === 'too-large' ? `${whose} are larger than ${MAX_SHARED_SETTINGS_BYTES / 1024} KB, so nothing from them was added at this start.`
    : why === 'not-written' ? `The app could not write your own ${displayName} instructions into this account on this computer.`
    : refused.file === 'user' ? `${whose} could not be read, so nothing from them was added at this start.`
    : `${whose} could not be read, so your own were not added.`
  return [{
    id: 'instructions-copy-refused',
    severity: 'warning',
    title: 'Your own instructions were not added',
    detail,
    action: why === 'too-large' ? 'Make the file smaller, then restart the session.'
      : why === 'not-written' ? 'Restart the session to try again.'
      : 'Check the file, then restart the session.',
  }]
}

/** The accounts service's writer: brings the user's own settings and instructions into an account before a program
 *  starts in it, and keeps what could not be done as that account's lines. */
export function bringSettingsAtStart(o: { part: ProviderSettingsPart; userHome: string; home: string; providerAccountId: string; displayName: string; leftOut: readonly string[] }): void {
  // The instructions first: they never throw, so a settings file that cannot be written does not stop them.
  const instructions = accountInstructionsFindings(bringAccountInstructions(o.part, o.userHome, o.home), o.displayName)
  const settings = accountSettingsFindings(bringAccountSettings(o.part, o.userHome, o.home, o.leftOut), o.displayName)
  recordAccountSettingsFindings(o.providerAccountId, [...settings, ...instructions])
}
