/**
 * Settings from memory: the text a config file last read well, or was last
 * written as, kept by the main process so a read of it makes no file call.
 *
 * Why (FRZ39, 2.1.3-beta.39): the main thread read settings.json about 1,300
 * times an hour, from timers as well as from launches. On 17 Dec 2026 drive F:
 * did not answer for 11 s and the main thread stood 11.5 s inside one
 * `fs.existsSync` of settings.json, called by the watchdog's timer: 29 of the 44
 * main-thread freezes since beta.34 are that call. A drive that stalls is not
 * this app's doing; freezing with it is.
 *
 * The rules, each one a case in tests/unit/config-kept.test.ts:
 *  (a) The first read in a run reads the file (config-manager.ts readConfig).
 *  (b) The app's own write replaces what is kept, in the same step, and only
 *      after the write succeeded (writeConfig).
 *  (c) A changed resources folder drops it: what is kept names the file it came
 *      from, and a read for another file never answers from it (keptText).
 *      getConfigDir's comment says why: the first-run bug must not come back.
 *  (d) A change made outside this process (another instance, a hand edit, a
 *      restore) is noticed without holding the main thread: an ASYNCHRONOUS stat,
 *      one in flight at most and one every KEPT_CHECK_EVERY_MS at most, started
 *      by a read; when the time or the size moved, an asynchronous read replaces
 *      what is kept if it parses, and keeps the old text if it does not.
 *  (e) A read that failed, found no file or did not parse is never kept.
 *  (f) What a caller gets is a fresh parse of the kept TEXT, never the kept
 *      value itself: a caller that changes what it got changes nothing else.
 *
 * This module imports nothing on purpose. tests/unit/setup.ts calls
 * resetKeptConfig before each test, and it must do that without loading
 * config-manager (and, through it, `fs`) ahead of a test file's own mocks.
 */

/** What one kept file is. */
interface Kept {
  /** The file the text came from: a read for any other file drops it (c). */
  filePath: string
  /** The file's text, as it last read well or was last written (parsed once, good). */
  text: string
  /** The file's time and size when `text` was last set against the file; null
   *  until the first check (an own write has no time to name without a stat,
   *  and a stat taken after the read could name a change the read missed). */
  stamp: string | null
  /** When the last check began (or, for a new entry, when it was kept). */
  checkedAt: number
  /** A check is running: no second one starts (d). */
  checking: boolean
  /** The time and size of a read that did not parse: not tried again until they move. */
  badStamp: string | null
}

/** What the check asks of the file system, asynchronously. */
export interface KeptIo {
  stat(filePath: string): Promise<{ mtimeMs: number; size: number }>
  readFile(filePath: string): Promise<string>
  /** A line for the app log; `warn` for a file that did not parse. */
  note(message: string, level: 'info' | 'warn'): void
}

/** At most one check this often, per kept file (d). */
export const KEPT_CHECK_EVERY_MS = 5_000

const kept = new Map<string, Kept>()

/** The next check, when one is due: asynchronous, and the only thing here that
 *  touches the file system. Never throws and never waits. */
function checkWhenDue(key: string, entry: Kept, io: KeptIo): void {
  if (entry.checking) return
  const now = Date.now()
  const since = now - entry.checkedAt
  // A clock set back makes `since` negative: the check is then due, not never.
  if (since >= 0 && since < KEPT_CHECK_EVERY_MS) return
  entry.checking = true
  entry.checkedAt = now
  void check(key, entry, io).finally(() => { entry.checking = false })
}

async function check(key: string, entry: Kept, io: KeptIo): Promise<void> {
  try {
    // The stat first, then the read: a file that changes between the two is read
    // newer than its stamp says, so the next check reads it once more. Never the
    // other way round, which would take a change for the baseline.
    const st = await io.stat(entry.filePath)
    const stamp = `${st.mtimeMs}:${st.size}`
    if (kept.get(key) !== entry) return // an own write or a folder change came first
    if (stamp === entry.stamp) return // not moved
    if (stamp === entry.badStamp) return // read, did not parse, not moved since
    const text = await io.readFile(entry.filePath)
    if (kept.get(key) !== entry) return
    try {
      JSON.parse(text)
    } catch (err) {
      entry.badStamp = stamp
      io.note(`${key} changed outside this app and does not parse (${(err as Error)?.message ?? err}); keeping the last good copy`, 'warn')
      return
    }
    if (text !== entry.text) io.note(`${key} changed outside this app; read again`, 'info')
    entry.text = text
    entry.stamp = stamp
    entry.badStamp = null
  } catch {
    // The drive did not answer, or the file is gone: what is kept stays, and the
    // next check (a few seconds on) asks again. Nothing was read, so nothing is replaced.
  }
}

/**
 * The text kept for `key` from `filePath`, or null when there is none (a first
 * read, or a read for another folder's file, which also drops what was kept).
 * Starts a check when one is due; the answer does not wait for it.
 */
export function keptText(key: string, filePath: string, io: KeptIo): string | null {
  const entry = kept.get(key)
  if (!entry) return null
  if (entry.filePath !== filePath) {
    kept.delete(key)
    return null
  }
  checkWhenDue(key, entry, io)
  return entry.text
}

/** Keep `text` as `filePath`'s content: after a read that parsed, or a write that succeeded. */
export function keepText(key: string, filePath: string, text: string): void {
  kept.set(key, { filePath, text, stamp: null, checkedAt: Date.now(), checking: false, badStamp: null })
}

/** Forget `key`: the file was moved aside, or removed. */
export function dropKept(key: string): void {
  kept.delete(key)
}

/** Forget everything kept. For tests (tests/unit/setup.ts calls it before each one). */
export function resetKeptConfig(): void {
  kept.clear()
}
