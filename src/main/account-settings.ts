// The one way the user's own settings of a program reach an account the app added (ADR-068). The program's package says
// which file it is and what the account's file shall hold (ProviderSettingsPart). On this computer, this file is the
// only place that reads and writes it, with the guards the copy has needed; on another machine the session helper's
// scripts do that (remote-helper/host-accounts.ts), and the merge and its words are this file's there too. It names no
// program.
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
  /** Nothing was brought: which file it was about; `result`: neither, the two could not be combined. `max`: the bound a
   *  file is over, where that is not this computer's own (a machine's read takes less). */
  readonly refused?: { readonly file: 'user' | 'account' | 'result'; readonly why: 'unreadable' | 'too-large'; readonly line?: number; readonly max?: number }
  /** Entries of the user's file the program can not load, by name. */
  readonly unloadable?: readonly string[]
}

/** The last refusal logged for each account file, so a file that stays unreadable is logged once. */
const loggedRefusals = new Map<string, string>()
/** Whether `words` are to be logged for the account's file `key` (as accountSettingsLine's): a refusal is said once,
 *  until its words change or a start takes the files (`words`: null). */
export function accountSettingsRefusalNews(key: string, words: string | null): boolean {
  const said = loggedRefusals.get(key)
  if (words === null) loggedRefusals.delete(key)
  else loggedRefusals.set(key, words)
  return words !== null && words !== said
}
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

/** The text of the user's own settings file as an account's copy takes it (bringAccountSettings): read to the same bound
 *  and decoded as the program decodes it. Null where there is none, it does not read, or it is over the bound. */
export function readUserSettingsText(file: string): string | null {
  try {
    const bytes = readUpTo(file, MAX_SHARED_SETTINGS_BYTES)
    return bytes === null || bytes === 'too-large' ? null : decodeSettingsText(bytes, bytes.length)
  } catch {
    return null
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

/** One of the two files of such an account as a start read it: its bytes (null: there is none), the bound it is over,
 *  or why it could not be taken (an error's code, or the word a machine's read gave; never a path). */
export type SettingsFileRead = { readonly bytes: Buffer | null } | { readonly tooLarge: number } | { readonly failed: string }

/** What the merge gives: nothing to bring, with the words for the log, or the composition: `text`, what the account's
 *  file is to hold (null: it stays as it is), and `held`, the bytes of it that were read (null: there was none). */
export type SettingsMerge =
  | { readonly refused: NonNullable<AccountSettingsOutcome['refused']>; readonly words: string }
  | { readonly composed: ComposedSettings; readonly text: string | null; readonly held: Buffer | null; readonly outcome: AccountSettingsOutcome | null }

/** The one rule for a file the program writes too, here and on another machine: the two files as `read` gives them, the
 *  user's first, decoded and composed. A file that could not be taken, or a part that refuses or throws, brings nothing:
 *  fixed words, the file's name and a line number, never anything of either file. */
export function mergeAccountSettings(part: ProviderSettingsPart, read: (file: 'user' | 'account') => SettingsFileRead, leftOut: readonly string[]): SettingsMerge {
  const taken: Array<{ bytes: Buffer | null; text: string | null }> = []
  for (const file of ['user', 'account'] as const) {
    const whose = file === 'user' ? `your own ${part.file}` : `this account's ${part.file}`
    const bound = file === 'user' ? MAX_SHARED_SETTINGS_BYTES : MAX_ACCOUNT_SETTINGS_BYTES
    const r = read(file)
    if ('failed' in r) return { refused: { file, why: 'unreadable' }, words: `${whose} could not be read (${r.failed}), so nothing was brought` }
    const max = 'tooLarge' in r ? Math.min(bound, r.tooLarge) : bound
    if ('tooLarge' in r || (r.bytes !== null && r.bytes.length > max)) {
      return { refused: { file, why: 'too-large', ...(max < bound ? { max } : {}) }, words: `${whose} is larger than ${max / 1024} KB, so nothing was brought` }
    }
    // The account's byte-order mark stays in the text, so an unchanged file compares equal.
    const decoded = r.bytes === null ? { text: null } : utf8(r.bytes, file === 'account')
    if ('line' in decoded) return { refused: { file, why: 'unreadable', line: decoded.line }, words: `${whose} could not be read at line ${decoded.line}, so nothing was brought` }
    taken.push({ bytes: r.bytes, text: decoded.text })
  }
  const [user, account] = taken
  let composed: ComposedSettings
  try {
    composed = part.compose(user.text, account.text, leftOut)
  } catch {
    // Never the message: a parser's message can hold text of either file.
    return { refused: { file: 'user', why: 'unreadable' }, words: `your own ${part.file} could not be read, so nothing was brought` }
  }
  if (composed.refused !== undefined) {
    const line = composed.refusedAt?.line
    return { refused: { file: composed.refusedAt?.file ?? 'user', why: 'unreadable', ...(line !== undefined ? { line } : {}) }, words: composed.refused }
  }
  return {
    composed,
    text: composed.text !== null && composed.text !== account.text ? composed.text : null,
    held: account.bytes,
    outcome: composed.unloadable?.length ? { unloadable: composed.unloadable } : null,
  }
}

/** What a composition is logged with, by names only: what was brought and what went, where it was written (`wrote`), and
 *  what stays out or stays the account's own, said when that changes. Null: nothing new to say. `key`: the account's
 *  file, as this run remembers it; `of`: the file and whose it is, as the line names it. */
export function accountSettingsLine(key: string, of: string, composed: ComposedSettings, wrote: boolean): string | null {
  const named = (lists: ReadonlyArray<readonly [string, readonly string[]]>): string =>
    lists.filter(([, names]) => names.length).map(([what, names]) => `${what} ${names.join(', ')}`).join('; ')
  const kept = named([['left out', composed.leftOut], ['could not be loaded:', composed.unloadable ?? []], ['kept the account\'s own', composed.own]])
  const said = loggedKept.get(key)
  loggedKept.set(key, kept)
  if (!wrote) return kept && kept !== said ? `${of}: ${kept}` : null
  const changed = named([['brought', composed.brought ?? []],
    ['went with this account\'s own settings (one switched off stays off when it returns):', composed.tookOwn ?? []]])
  return `${of} updated: ${[changed, kept].filter(Boolean).join('; ') || 'keys taken out'}`
}

/** The settings of an account whose file the program writes too: composed with the user's, written back only while the
 *  account's file is still what was read. */
function keepAccountFile(part: ProviderSettingsPart, userDir: string, home: string, leftOut: readonly string[]): AccountSettingsOutcome | null {
  const src = path.join(userDir, part.file)
  const dest = path.join(home, part.accountFolder, part.file)
  const account = path.basename(home)
  const skip = (why: string): null => {
    recordSettingsSanitise(home, { removed: [], refused: why })
    if (accountSettingsRefusalNews(dest, why)) logWarn(`[profiles] ${account}: ${why}`)
    return null
  }
  // The account's file is the user's own, or stands somewhere else than in the account: nothing to bring into it.
  if (isSelfReferentialLink(src, dest)) return skip(`this account's ${part.file} is your own file, so it was left as it is`)
  if (!resolvesInsideDir(home, dest)) return skip(`this account's ${part.file} resolves outside its own home, so it was left as it is`)
  if (isLink(dest)) return skip(`this account's ${part.file} is a link to somewhere else, so it was left as it is`)

  /** One of the two files here. An error's code only: its message holds a path. */
  const read = (file: 'user' | 'account'): SettingsFileRead => {
    const max = file === 'user' ? MAX_SHARED_SETTINGS_BYTES : MAX_ACCOUNT_SETTINGS_BYTES
    try {
      const bytes = readUpTo(file === 'user' ? src : dest, max)
      return bytes === 'too-large' ? { tooLarge: max } : { bytes }
    } catch (e) {
      return { failed: (e as NodeJS.ErrnoException).code ?? 'unknown error' }
    }
  }
  const merge = mergeAccountSettings(part, read, leftOut)
  if ('refused' in merge) {
    skip(merge.words)
    return { refused: merge.refused }
  }
  accountSettingsRefusalNews(dest, null)
  const { composed, text, held, outcome } = merge
  if (text !== null) {
    const unchanged = (): boolean => {
      try {
        const now = readUpTo(dest, MAX_ACCOUNT_SETTINGS_BYTES)
        return held === null ? now === null : now !== null && now !== 'too-large' && now.equals(held)
      } catch {
        return false
      }
    }
    if (!atomicWriteFileSync(dest, text, { mode: 0o600, stillWanted: unchanged })) {
      logWarn(`[profiles] ${account}: ${part.file} changed while the app prepared it, so nothing was written`)
      return outcome
    }
  }
  const line = accountSettingsLine(dest, `${part.file} of ${account}`, composed, text !== null)
  if (line) logInfo(`[profiles] ${line}`)
  // Recorded after the write, so a report never claims what is not on disk.
  recordSettingsSanitise(home, { removed: composed.leftOut })
  return outcome
}

/** The lines the Accounts page draws for what a start could not bring (ADR-068). Fixed words: nothing of either file is
 *  ever in one, only a line number, the name of a tool entry and the program's own name. An earlier start's keys may
 *  still be in the account's file, so the words say only that nothing was added. */
export function accountSettingsFindings(outcome: AccountSettingsOutcome | null, displayName: string, machine?: string): PreflightFinding[] {
  const out: PreflightFinding[] = []
  const r = outcome?.refused
  // Where the files are: a line for this computer may stand beside a machine's, so each names its place.
  const there = ` on ${machine ?? 'this computer'}`
  if (r?.file === 'result') {
    out.push({
      id: 'settings-copy-refused',
      severity: 'warning',
      title: 'Your own settings were not added',
      detail: `The app could not combine your own ${displayName} settings${there} with this account's, so this account's file was left as it was.`,
      action: 'Your files need no change. Please report this fault.',
    })
  } else if (r) {
    const whose = `${r.file === 'user' ? 'your own' : 'this account\'s'} ${displayName} settings${there}`
    const then = r.file === 'user' ? 'nothing from them was added at this start' : 'your own settings were not added'
    const max = r.max ?? (r.file === 'user' ? MAX_SHARED_SETTINGS_BYTES : MAX_ACCOUNT_SETTINGS_BYTES)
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
      detail: `${displayName} cannot load the tool ${one ? 'entry' : 'entries'} ${bad.map((n) => `"${n}"`).join(', ')} in your own settings${there}: a tool needs a command or an address, and not both.`,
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

/** The ids of the Accounts page's lines about the instructions. */
const INSTRUCTIONS_LINES: readonly string[] = ['instructions-copy-refused', 'instructions-copy-left', 'instructions-copy-unchecked']

/** Why the user's instructions did not reach an account at a start, or why the app's copy stayed (`not-removed`), or
 *  why the app could not tell whether it did (`not-checked`). */
export interface AccountInstructionsRefusal {
  readonly file: 'user' | 'account'
  readonly why: 'unreadable' | 'too-large' | 'not-written' | 'not-removed' | 'not-checked'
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
  const skip = (why: string, of = dest): null => {
    if (loggedRefusals.get(of) !== why) logWarn(`[profiles] ${account}: ${why}`)
    loggedRefusals.set(of, why)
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

  // The user's: the first of the program's names that is a file with text, as the program reads its own folder. A name
  // before the last that cannot be read is passed by, as the program passes it by; one over the bound stops here.
  let wanted: Buffer | null = null
  for (const name of [...(decl.readFirst ?? []), decl.file]) {
    const src = path.join(userDir, name)
    let bytes: Buffer | 'too-large' | null
    try {
      bytes = readUpTo(src, MAX_SHARED_SETTINGS_BYTES)
    } catch (e) {
      // A folder by that name is no file.
      if (code(e) === 'EISDIR') continue
      const why = `your own ${name} could not be read (${code(e)})`
      if (name === decl.file) return refuse('user', 'unreadable', `${why}, so it was not brought`)
      skip(`${why}, so it was passed by`, src)
      continue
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
      // With nothing to bring, a copy the app has a record of may still be there, or be the account's own by now.
      return wanted ? refuse('account', 'unreadable', why) : recorded ? refuse('account', 'not-checked', why) : skip(why)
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

  /** Whether the account's file holds `bytes` (null: there is none): asked right before it is replaced or removed. */
  const stillHolds = (bytes: Buffer | null): boolean => {
    try {
      const now = isLink(dest) ? 'own' : readUpTo(dest, MAX_SHARED_SETTINGS_BYTES)
      return bytes === null ? now === null : Buffer.isBuffer(now) && now.equals(bytes)
    } catch {
      return false
    }
  }
  const changed = `${decl.file} changed while the app prepared it, so nothing was written`
  const unchanged = (): boolean => stillHolds(Buffer.isBuffer(held) ? held : null)
  let wrote = false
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
      wrote = true
      logInfo(`[profiles] ${decl.file} of ${account} updated: brought your own instructions`)
    }
  } catch (e) {
    return wanted ? refuse('user', 'not-written', `your own ${decl.file} could not be written into this account (${code(e)})`)
      : refuse('account', 'not-removed', `your own ${decl.file} is gone, but its copy could not be taken out of this account (${code(e)}), so it still applies there`)
  }
  // The record after the copy. A copy with no record stops following as soon as the user's file changes, so one written
  // just now whose record cannot be written is taken out again, and the next start begins clean. One that was there
  // already and says the same stays: a later start records it, unless the user's file has changed by then.
  try {
    if (!wanted) { if (recorded) removeFile(record) }
    else if (recorded !== wantedHash) atomicWriteFileSync(record, wantedHash!, { mode: 0o600 })
  } catch (e) {
    const why = `the record of ${decl.file} could not be written (${code(e)})`
    if (!wrote) logWarn(`[profiles] ${account}: ${why}`)
    else {
      // Only while it is what was written: what the program put there meanwhile is the account's.
      try { if (stillHolds(wanted)) removeFile(dest) } catch { /* it stays, and the line says it was not added */ }
      return refuse('user', 'not-written', why)
    }
  }
  loggedRefusals.delete(dest)
  return null
}

/** The line the Accounts page draws where the user's instructions did not reach the account, in the fixed words of the
 *  settings' lines and nothing of either file. */
export function accountInstructionsFindings(refused: AccountInstructionsRefusal | null, displayName: string): PreflightFinding[] {
  if (!refused) return []
  const { why } = refused
  const line = (id: string, title: string, detail: string, action: string): PreflightFinding[] => [{ id, severity: 'warning', title, detail, action }]
  if (why === 'not-removed') {
    return line('instructions-copy-left', 'Old instructions were not removed',
      `Your own ${displayName} instructions are gone. The app could not take its copy out of this account on this computer. ${displayName} still follows it there.`,
      'Restart the session to try again.')
  }
  if (why === 'not-checked') {
    return line('instructions-copy-unchecked', 'Old instructions could not be checked',
      `Your own ${displayName} instructions are gone. This account's ${displayName} instructions on this computer could not be read, so the app could not tell whether its copy is still there. If it is, ${displayName} still follows it.`,
      'Restart the session to try again.')
  }
  const whose = `${refused.file === 'user' ? 'Your own' : 'This account\'s'} ${displayName} instructions on this computer`
  const detail = why === 'too-large' ? `${whose} are larger than ${MAX_SHARED_SETTINGS_BYTES / 1024} KB, so nothing from them was added at this start.`
    : why === 'not-written' ? `The app could not write your own ${displayName} instructions into this account on this computer.`
    : refused.file === 'user' ? `${whose} could not be read, so nothing from them was added at this start.`
    : `${whose} could not be read, so your own were not added.`
  return line('instructions-copy-refused', 'Your own instructions were not added', detail,
    why === 'too-large' ? 'Make the file smaller, then restart the session.'
      : why === 'not-written' ? 'Restart the session to try again.'
      : 'Check the file, then restart the session.')
}

/** The accounts service's writer: brings the user's own instructions, and with `settings` the user's own settings, into
 *  an account before a program starts in it, and keeps what could not be done as that account's lines. */
export function bringSettingsAtStart(o: { part: ProviderSettingsPart; userHome: string; home: string; providerAccountId: string; displayName: string; leftOut: readonly string[]; settings: boolean }): void {
  // The instructions first, and their line kept before the settings are tried: they never throw, and the settings' write can.
  const instructions = accountInstructionsFindings(bringAccountInstructions(o.part, o.userHome, o.home), o.displayName)
  recordAccountSettingsFindings(o.providerAccountId, instructions, '', INSTRUCTIONS_LINES)
  // A run that takes no settings speaks of the instructions only: the settings' lines stay as the last start left them.
  if (!o.settings) return
  const settings = accountSettingsFindings(bringAccountSettings(o.part, o.userHome, o.home, o.leftOut), o.displayName)
  recordAccountSettingsFindings(o.providerAccountId, [...settings, ...instructions])
}
