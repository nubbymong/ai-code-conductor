/**
 * Centralized config/registry helper with cross-platform support.
 *
 * On Windows: Uses the Windows Registry with dual-key fallback.
 * During the rename from "Claude Conductor" → "Claude Command Center",
 * existing installations still have values under the old key. This module
 * reads from the new key first, falls back to the old key, and auto-migrates
 * values it finds in the old key to the new key.
 *
 * On macOS/Linux: a JSON file under the home folder, platform-config.json in
 * ~/.ai-code-conductor (or ~/.claude-conductor on an older install), read and
 * written by platform-config-store.ts: a file that is there but did not read
 * is refused and kept, never replaced by an empty one.
 *
 * A key is read from the file `reg.exe export` writes (readKey), so a folder
 * name comes back as it was saved; what reg.exe prints comes in the console's
 * code page. One export answers every value of its key for the rest of the run
 * (readKeys): a write here updates what was read, and only this app writes its
 * keys while it runs.
 *
 * The startup function `migrateRegistryKeys()` copies ALL values from the
 * old key to the new key (if the old key still exists) and then deletes it,
 * unless a value could not be copied, in which case the old key is kept.
 * On non-Windows platforms it is a no-op.
 *
 * Every reg.exe call has a time limit (REG_LIMIT_MS). One that did not
 * answer in it throws a RegistryTimeoutError. A value that could not be read
 * exactly (the export failed, and what reg.exe prints may not be what was
 * saved) is not known either. Both are a RegistryUnreadableError, which is
 * never read as "not there": no caller starts first-run setup, writes over a
 * value or deletes on it.
 */
import { execFileSync } from 'child_process'
import { randomBytes } from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { logInfo, logWarn } from './debug-logger'
import { readPlatformConfigValue, writePlatformConfigValue } from './platform-config-store'
import { systemTool } from './windows-programs'

// Read order: current brand first, then each legacy key in reverse age. Writes
// always go to BRAND_KEY, so a FRESH install only ever creates the new-brand key
// and leaves no legacy name in the registry. An upgraded install keeps its
// existing key (harmless, and it is what a downgrade would still read) while the
// new key becomes authoritative from the first write.
const BRAND_KEY = 'Software\\AI Code Conductor'
const LEGACY_KEYS = ['Software\\Claude Command Center', 'Software\\Claude Conductor']
// The oldest key is the only one migrateRegistryKeys() deletes (unchanged
// behaviour); the intermediate key is deliberately left in place so a downgrade
// to a build that does not know BRAND_KEY still resolves the user's data dir.
const OLD_KEY = 'Software\\Claude Conductor'
const NEW_KEY = BRAND_KEY

// --- Public API ---

/**
 * Read a registry value (Windows) or JSON config value (macOS/Linux).
 * On Windows, tries the new key first then falls back to the old key.
 * If found under the old key, auto-migrates the value to the new key.
 * On macOS and Linux a config file that is there but did not read answers
 * the value last read or written in this run, or null when there is none
 * (platform-config-store.ts).
 *
 * On Windows, a value that is not known (a reg.exe that did not answer in its
 * limit, or a value that could not be read exactly) is never "not set". By
 * default (`onTimeout` 'throw') the read is made once more with a longer
 * limit (REG_RETRY_LIMIT_MS), and a second failure throws its
 * RegistryUnreadableError: for a value whose "not set" would start first-run
 * setup, move the data to another folder or lead to a write (the data and
 * resources folders, the updater's repository setting). 'absent' is for a
 * value whose "not set" does none of these (the update watcher's source and
 * install folders): one try, and a value not known reads as not set, logged.
 * Either way it never goes on to the legacy keys, so a legacy value is never
 * copied over a current one that is not known.
 */
export function readRegistry(valueName: string, onTimeout: 'throw' | 'absent' = 'throw'): string | null {
  if (process.platform !== 'win32') {
    // macOS and Linux: the config file under the home folder.
    return readPlatformConfigValue(valueName)
  }

  try {
    return readRegistryOnce(valueName, REG_LIMIT_MS)
  } catch (err) {
    if (!(err instanceof RegistryUnreadableError)) throw err
    if (onTimeout === 'absent') {
      note('warn', `[registry] ${valueName} reads as not set for now: ${failureOf(err)}`)
      return null
    }
    note('warn', `[registry] ${failureOf(err)}; reading ${valueName} once more, with ${REG_RETRY_LIMIT_MS} ms`)
  }
  try {
    return readRegistryOnce(valueName, REG_RETRY_LIMIT_MS)
  } catch (err) {
    if (err instanceof RegistryUnreadableError) note('warn', `[registry] ${valueName} could not be read: ${failureOf(err)}${err instanceof RegistryTimeoutError ? ' either' : ''}`)
    throw err
  }
}

/** Why a value is not known, in a log line's words. */
function failureOf(err: RegistryUnreadableError): string {
  return err instanceof RegistryTimeoutError
    ? `reg.exe ${err.call} did not answer in ${err.limitMs} ms`
    : `reg.exe ${err.call} failed, and what reg.exe prints for it cannot be read exactly`
}

/** One try of readRegistry on Windows, each reg.exe call with `limitMs`. A
 *  timeout throws from whichever call it stops, before anything is written. */
function readRegistryOnce(valueName: string, limitMs: number): string | null {
  // Current brand key wins.
  const newVal = readRegValue(BRAND_KEY, valueName, limitMs)
  if (newVal !== null) return newVal

  // Then each legacy key, newest first. A hit is copied forward so the brand key
  // becomes authoritative, but the legacy key itself is left alone. A copy that
  // is not saved (refused, failed, or reg.exe did not answer) leaves the value
  // where it is, and the read still answers it.
  for (const legacy of LEGACY_KEYS) {
    const oldVal = readRegValue(legacy, valueName, limitMs)
    if (oldVal !== null) {
      let saved = false
      try {
        saved = writeRegValue(BRAND_KEY, valueName, oldVal, limitMs)
      } catch (err) {
        if (!(err instanceof RegistryTimeoutError)) throw err
      }
      if (saved) note('info', `[registry] Adopted ${valueName} from "${legacy}" into the current key`)
      else note('warn', `[registry] ${valueName} was read from "${legacy}" but not copied into the current key; it is read from there`)
      return oldVal
    }
  }

  return null
}

/**
 * Write a registry value (Windows) or JSON config value (macOS/Linux).
 * True only once the value is saved: on macOS and Linux a config file that
 * could not be written answers false, as a value reg.exe did not save does
 * on Windows. So does a config file that is there but did not read: nothing
 * is saved over it, and it is left as it is (platform-config-store.ts).
 * A reg.exe that did not answer in its limit answers false too, logged:
 * every caller then says the value was not saved.
 */
export function writeRegistry(valueName: string, value: string): boolean {
  if (process.platform !== 'win32') {
    // macOS and Linux: the config file under the home folder.
    try {
      return writePlatformConfigValue(valueName, value)
    } catch {
      return false
    }
  }
  try {
    return writeRegValue(NEW_KEY, valueName, value)
  } catch (err) {
    if (!(err instanceof RegistryTimeoutError)) throw err
    note('warn', `[registry] ${valueName} was not saved: reg.exe ${err.call} did not answer in ${err.limitMs} ms`)
    return false
  }
}

/**
 * Startup migration: copy all values from old key to new key, then delete old key.
 * The old key is kept while any of the copies was not saved.
 * Safe to call multiple times — no-ops if old key doesn't exist.
 * No-op on non-Windows platforms.
 *
 * Runs at module scope, before app ready (index.ts). A reg.exe that did not
 * answer in its limit stops the migration where it is, for this start: no
 * further copy, no delete, and the original key is kept, as when a copy is
 * not saved; one log line says so, and the start goes on. The one call that
 * may have finished before it was stopped is the delete of the original key,
 * and its line says it is not known whether the key was deleted (every value
 * had been copied by then). Read as "not there", the current key's answer
 * would have had the legacy value copied over it. The next start runs the
 * migration again.
 */
export function migrateRegistryKeys(): void {
  if (process.platform !== 'win32') return
  try {
    migrateRegistryKeysOnce()
  } catch (err) {
    if (!(err instanceof RegistryTimeoutError)) throw err
    // A delete stopped at its limit may have finished first (every value was
    // copied before it was asked), so for it the original key is not said to
    // be kept.
    const outcome = err.call.startsWith('delete ')
      ? 'nothing more was copied, and whether the original key was deleted is not known'
      : 'nothing more was copied, and the original key is kept'
    note('warn', `[registry] Key migration skipped for this start: reg.exe ${err.call} did not answer in ${err.limitMs} ms; ${outcome}`)
  }
}

/** migrateRegistryKeys on Windows; a RegistryTimeoutError from any of its
 *  reg.exe calls is thrown on at once. */
function migrateRegistryKeysOnce(): void {
  // Copy anything the brand key is missing forward from the legacy keys, newest
  // first so a newer value is never overwritten by an older one. A copy that
  // was not saved (writeRegValue refused the value before reg.exe started, or
  // reg.exe failed) is noted, by the value's name only, and that name is not
  // copied from an older key either: the current key would then hold the
  // older value, which wins over the newer one on every read. Left out of the
  // current key, the name is read from the legacy keys, newest first.
  // Each key is read once: the current one when an earlier key first holds a
  // value, so an install with no earlier key never reads it.
  let notCopied = false
  const refused = new Set<string>()
  let current: KeyValues | null = null
  let originalHolds = false
  for (const legacy of LEGACY_KEYS) {
    const values = readKey(legacy)
    if (values === null) continue
    if (legacy === OLD_KEY) originalHolds = values.size > 0
    for (const [at, { name, value }] of values) {
      if (refused.has(at)) continue
      current ??= readKey(BRAND_KEY) ?? new Map()
      // A current value that is not known is there: nothing is written over it.
      if (current.has(at)) continue
      if (value !== null && writeRegValue(BRAND_KEY, name, value)) {
        current.set(at, { name, value })
        note('info', `[registry] Adopted from "${legacy}": ${name} = ${value}`)
      } else {
        notCopied = true
        refused.add(at)
        const why = value === null ? ': the export failed and it cannot be read exactly' : ''
        note('warn', `[registry] Could not copy ${name} forward from "${legacy}"${why}; it is left where it is and the original key is kept`)
      }
    }
  }

  // Only the ORIGINAL key is deleted (unchanged from before). The intermediate
  // "Claude Command Center" key stays: an upgraded install may be rolled back to
  // a build that only knows that key, and deleting it would strand that build's
  // data-directory pointer. Fresh installs never create it in the first place.
  // The original is kept while any value, from either legacy key, was not
  // copied forward. For one of its own values, deleting it would lose that
  // value from every key (for the data directory, the next start would show
  // first-run setup as if the data were gone). For a value of the
  // intermediate key, keeping it is only more cautious than needed.
  if (notCopied) return
  if (originalHolds) {
    try {
      runReg(['delete', `HKCU\\${OLD_KEY}`, '/f'])
      note('info', '[registry] Deleted the original (pre-rename) registry key')
    } catch (err) {
      // May fail if key is already gone. A delete that did not answer is
      // thrown on: migrateRegistryKeys logs it.
      if (err instanceof RegistryTimeoutError) throw err
    } finally {
      // Deleted or not known: the key is asked for again.
      readKeys.delete(OLD_KEY)
    }
  }
}

/** For tests/live/registry-names.live.ts, which GitHub's Windows machines run:
 *  the app's own reader and writer, on a key the check names and removes. */
export const _registryKeyForTest = {
  /** For a unit test that puts an earlier key back, or sets a value, between cases: forgets what this run has read. */
  forgetMissing: (): void => { missingKeys.clear(); readKeys.clear() },
  read: (key: string, valueName: string): string | null => readRegValue(key, valueName),
  write: (key: string, valueName: string, value: string): boolean => writeRegValue(key, valueName, value),
}

// --- Internal helpers ---

/** How long one reg.exe call may take before it is stopped, in ms. reg.exe
 *  answers in tens of milliseconds (38 to 40 ms a query, of a value that is
 *  there and of one that is not, measured on a Windows 11 PC); 5 s is over a
 *  hundred times that, and the time after which Windows itself takes a
 *  window that has not answered to be not responding. With no limit, a
 *  reg.exe that never answers (an antivirus scan, a locked hive) held the
 *  app's start for good: the start-up migration runs at module scope, before
 *  app ready and before any window. */
const REG_LIMIT_MS = 5_000

/** The limit of a read's second try, once its first did not answer
 *  (readRegistry): three times the first, for a registry that is slow
 *  rather than stalled. A data folder read that meets both has waited 20 s,
 *  and the start then stops with a short error (data-paths.ts). */
const REG_RETRY_LIMIT_MS = 15_000

/** A reg.exe call that answers after more than this, in ms, is logged with
 *  its time (runReg): 25 times a normal answer. */
const REG_SLOW_MS = 1_000

/** What a key or value holds is not known: its export failed and what
 *  reg.exe prints for it may not be what was saved (this class), or reg.exe
 *  did not answer (RegistryTimeoutError). Never "not there", so a caller that
 *  would write, delete or start first-run setup on "not there" does none of
 *  them on this. `call` names the call (its verb, key and value name), never
 *  a value. */
export class RegistryUnreadableError extends Error {
  readonly call: string
  constructor(call: string, message = `The Windows registry value could not be read exactly (reg.exe ${call})`) {
    super(message)
    this.name = 'RegistryUnreadableError'
    this.call = call
  }
}

/** reg.exe did not answer within its limit and was stopped. */
export class RegistryTimeoutError extends RegistryUnreadableError {
  readonly limitMs: number
  constructor(call: string, limitMs: number) {
    super(call, `The Windows registry did not answer in ${limitMs} ms (reg.exe ${call})`)
    this.name = 'RegistryTimeoutError'
    this.limitMs = limitMs
  }
}

/** A reg.exe call as it may be named in a log line or an error: its verb,
 *  its key and the value's name, never a value it writes (`/d` and what
 *  follows are left out). */
function regCall(args: string[]): string {
  const at = args.indexOf('/v')
  return [args[0], args[1], ...(at >= 0 ? ['/v', args[at + 1]] : [])].join(' ')
}

/** Run reg.exe by its full path in the system folder, with its arguments as
 *  an argument list (no shell), and answer what it printed. Its error output
 *  is captured and dropped. reg.exe is stopped once it has run `limitMs`
 *  (REG_LIMIT_MS unless the caller gives a longer one), and that throws a
 *  RegistryTimeoutError, which no caller reads as "not there". Any other
 *  failure throws as it is: reg.exe failed (the key or value is not there)
 *  or the system folder cannot be named (systemTool), which the callers read
 *  as "not there". With no shell in between, each key, name and value
 *  reaches reg.exe as one argument exactly as given: a drive root (D:\) or a
 *  folder name holding %, !, a quote or a backtick is saved as it is, and
 *  nothing is taken out of it first (S6). */
function runReg(args: string[], limitMs: number = REG_LIMIT_MS): string {
  const started = performance.now()
  let timedOut = false
  try {
    return execFileSync(systemTool('reg.exe'), args, {
      encoding: 'utf-8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: limitMs,
    })
  } catch (err) {
    // At the limit execFileSync stops reg.exe and throws spawnSync's error,
    // whose code is ETIMEDOUT; reg.exe's own failures have none.
    if ((err as NodeJS.ErrnoException | null)?.code === 'ETIMEDOUT') {
      timedOut = true
      throw new RegistryTimeoutError(regCall(args), limitMs)
    }
    throw err
  } finally {
    // A call that answered, value or "not there", after more than REG_SLOW_MS
    // is logged with its time, so a slow registry shows in the app log. A
    // call that did not answer is logged by its caller, with the limit.
    const took = Math.round(performance.now() - started)
    if (!timedOut && took > REG_SLOW_MS) note('warn', `[registry] reg.exe ${regCall(args)} took ${took} ms`)
  }
}

/** Set while note() writes a line. The app log finds its own folder through
 *  this module (debug-logger.ts asks data-paths.ts getDataDirectory, which
 *  reads DataDirectory here) until that folder is known, so a line written
 *  from here can start another registry read. That read writes no line of
 *  its own: with a registry slow on every call, each line would start
 *  another read and another line, with no end. */
let noting = false

/** Every log line of this module. A line asked for while another is being
 *  written is left out (`noting`), and a log that fails never stops a
 *  registry call. */
function note(level: 'info' | 'warn', line: string): void {
  if (noting) return
  noting = true
  try {
    if (level === 'warn') logWarn(line)
    else logInfo(line)
  } catch {
    // The log is not this module's to fail on.
  } finally {
    noting = false
  }
}

/** A value's text in reg.exe's answer: everything after REG_SZ up to the end
 *  of its line, which ends only at a carriage return or a line feed. Not
 *  `.`, which also stops at U+2028 and U+2029, so a value holding either
 *  would be read back cut short. */
const REG_SZ_VALUE = '([^\\r\\n]+)'

/** A key's REG_SZ values, each by its lower-cased name (the registry's names
 *  are not case-sensitive). A value of null is there, and not known. */
type KeyValues = Map<string, { name: string; value: string | null }>

/** A value as the app takes it: without spaces or tabs at its ends; an empty
 *  one, and a key's default value, are not values. */
function addValue(values: KeyValues, name: string, raw: string, exact = true): void {
  const value = raw.replace(/^[ \t]+|[ \t]+$/g, '')
  if (name && value) values.set(name.toLowerCase(), { name, value: exact ? value : null })
}

/** Earlier keys found not there in this run, and not asked for again: the app
 *  never makes one. */
const missingKeys = new Set<string>()

/** The keys read in this run from their export, so one reg.exe answers every value of a key, a value that is not there
 *  too. Only an export is kept: a key that is not there, what reg.exe printed, and a read that did not answer are asked
 *  again. A write that was saved updates its key; one that was not, and a delete, drop it. */
const readKeys = new Map<string, KeyValues>()

/** A key's values, or null when the key is not there. Read from the file
 *  `reg.exe export` writes: UTF-16, so every name comes as it was saved. The
 *  file is in the temp folder, under a name of its own, and is removed on
 *  every path. An export that fails (the key is not there, no temp folder, a
 *  full disk, a file that does not read as an export) is followed by a query
 *  of the key. A reg.exe that did not answer throws its
 *  RegistryTimeoutError: it is not "not there". */
function readKey(key: string, limitMs: number = REG_LIMIT_MS): KeyValues | null {
  if (missingKeys.has(key)) return null
  const kept = readKeys.get(key)
  if (kept) return kept
  const file = path.join(os.tmpdir(), `aicc-reg-${process.pid}-${randomBytes(8).toString('hex')}.reg`)
  try {
    runReg(['export', `HKCU\\${key}`, file, '/y'], limitMs)
    const values = exportedValues(fs.readFileSync(file), key)
    if (values) {
      readKeys.set(key, values)
      return values
    }
  } catch (err) {
    if (err instanceof RegistryTimeoutError) throw err
  } finally {
    try {
      fs.rmSync(file, { force: true })
    } catch {
      // Left in the temp folder.
    }
  }
  const printed = queryKey(key, limitMs)
  if (printed === null && LEGACY_KEYS.includes(key)) missingKeys.add(key)
  return printed
}

/** The quoted text that starts at `at`, its escapes (\\ and \") undone, and
 *  where it ends; null when none starts and ends there. */
function quotedText(text: string, at: number): { text: string; end: number } | null {
  if (text[at] !== '"') return null
  let out = ''
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '"') return { text: out, end: i + 1 }
    if (text[i] === '\\' && (text[i + 1] === '\\' || text[i + 1] === '"')) i++
    out += text[i]
  }
  return null
}

/** The key's own REG_SZ values in an export, or null when the bytes do not
 *  read as one: UTF-16 with its mark, the header, this key's section first,
 *  each of its lines a value, and the empty line at its end (a file cut short
 *  has none). Subkeys' sections follow and are not read. A REG_SZ holding a
 *  line break is written as hex(1), UTF-16 too; other types are not the app's
 *  and are passed over. */
function exportedValues(bytes: Buffer, key: string): KeyValues | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xfe) return null
  const text = bytes.toString('utf16le', 2)
  if (!text.startsWith('Windows Registry Editor Version 5.00\r\n')) return null
  const open = text.indexOf('\r\n[')
  const close = text.indexOf(']\r\n', open)
  if (open < 0 || close < 0 || text.slice(open + 3, close).toLowerCase() !== `HKEY_CURRENT_USER\\${key}`.toLowerCase()) return null
  const values: KeyValues = new Map()
  // The end of a line that the next one does not continue.
  const lineEnd = /[^\\]\r\n/g
  let at = close + 3
  while (at < text.length) {
    if (text.startsWith('\r\n', at)) return values
    const name = text[at] === '@' ? { text: '', end: at + 1 } : quotedText(text, at)
    if (!name || text[name.end] !== '=') return null
    const from = name.end + 1
    if (text[from] === '"') {
      const value = quotedText(text, from)
      if (!value || !text.startsWith('\r\n', value.end)) return null
      addValue(values, name.text, value.text)
      at = value.end + 2
      continue
    }
    lineEnd.lastIndex = from
    const found = lineEnd.exec(text)
    if (!found) return null
    const data = text.slice(from, found.index + 1)
    if (data.startsWith('hex(1):')) addValue(values, name.text, Buffer.from(data.slice(7).replace(/[^0-9a-f]/gi, ''), 'hex').toString('utf16le').replace(/\0+$/, ''))
    at = found.index + 3
  }
  return null
}

/** A printed value the console cannot have changed: plain ASCII, and no `?`,
 *  which stands for a letter it could not print. */
const PRINTED_EXACTLY_RE = /^[\x20-\x3e\x40-\x7e]*$/

/** A key's values as reg.exe prints them, or null when the key is not there.
 *  reg.exe prints in the console's code page, so a value is taken only where
 *  that cannot have changed it (PRINTED_EXACTLY_RE), and is otherwise not
 *  known. A reg.exe that did not answer throws its RegistryTimeoutError. */
function queryKey(key: string, limitMs: number): KeyValues | null {
  let result: string
  try {
    result = runReg(['query', `HKCU\\${key}`], limitMs)
  } catch (err) {
    if (err instanceof RegistryTimeoutError) throw err
    return null // Key doesn't exist
  }
  const values: KeyValues = new Map()
  for (const line of result.split('\n')) {
    const match = line.match(new RegExp(`^\\s+(\\S+)\\s+REG_SZ\\s+${REG_SZ_VALUE}`))
    if (match) addValue(values, match[1], match[2].trim(), PRINTED_EXACTLY_RE.test(match[2].trim()))
  }
  return values
}

/** A value's text, or null when the key or value is not there (readKey). A
 *  value that is not known throws its RegistryUnreadableError. */
function readRegValue(key: string, valueName: string, limitMs: number = REG_LIMIT_MS): string | null {
  const entry = readKey(key, limitMs)?.get(valueName.toLowerCase())
  if (!entry) return null
  if (entry.value === null) throw new RegistryUnreadableError(`export HKCU\\${key} /v ${valueName}`)
  return entry.value
}

/** What a value saved through reg.exe may not hold: a control character
 *  (a carriage return, a line feed, a tab, a NUL, and the rest of \p{Cc}),
 *  or a line or paragraph separator (U+2028, U+2029). reg.exe would take a
 *  line break, and a read from what it prints (queryKey, line by line) would
 *  return only the part before it; a NUL cannot be
 *  handed to a program at all; and no folder or setting the app saves holds
 *  any of them. */
const REG_VALUE_UNSAFE_RE = /[\p{Cc}\u2028\u2029]/u

/** Save one value under `key`, or refuse it before reg.exe starts: a value
 *  holding a control character or a line or paragraph separator
 *  (REG_VALUE_UNSAFE_RE), or starting with `/`, which reg.exe reads as one of
 *  its own options wherever it stands (`/?` shows its help and saves
 *  nothing), is not saved (false), and the log says which value and why,
 *  never the value itself. A share is saved by its backslash spelling
 *  (\\server\share). A reg.exe that did not answer throws its
 *  RegistryTimeoutError, for the caller to read: whether the value was
 *  saved is not known. */
function writeRegValue(key: string, valueName: string, value: string, limitMs: number = REG_LIMIT_MS): boolean {
  if (REG_VALUE_UNSAFE_RE.test(value)) {
    note('warn', `[registry] Not saving ${valueName}: the value holds a control character or a line or paragraph separator, which the registry would not give back whole`)
    return false
  }
  if (value.startsWith('/')) {
    note('warn', `[registry] Not saving ${valueName}: the value starts with /, which reg.exe would read as one of its own options`)
    return false
  }
  try {
    runReg(['add', `HKCU\\${key}`, '/v', valueName, '/t', 'REG_SZ', '/d', value, '/f'], limitMs)
  } catch (err) {
    // What the key holds now is not known: the next read asks.
    readKeys.delete(key)
    if (err instanceof RegistryTimeoutError) throw err
    return false
  }
  const kept = readKeys.get(key)
  if (kept) {
    kept.delete(valueName.toLowerCase())
    addValue(kept, valueName, value)
  }
  return true
}
