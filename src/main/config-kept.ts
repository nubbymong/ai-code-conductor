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
 *      by a read; when the time or the size moved, a read on a worker thread
 *      (never fs.promises.readFile, whose handle the main thread would hold
 *      between loop turns, and a Windows save cannot rename over it) replaces
 *      what is kept if it parses, and keeps the old text if it does not.
 *      THE BOUND, said as it is: a check starts only when something reads, at
 *      the first read at least KEPT_CHECK_EVERY_MS after the last one began, and
 *      that read is answered with the text from before. An outside change shows
 *      from the first read after a check that began after the change has ended.
 *      While something reads every few seconds (the watchdog's timer does, but
 *      only while the watchdog is on, and it is off by default) that is one
 *      interval and the check's own time. When nothing reads for a long time
 *      there is no bound: the first read after a quiet hour is answered with
 *      text as old as the last check, and one launch after a hand edit can use
 *      the setting from before it. A change made in this app is never behind:
 *      the save replaces what is kept (b).
 *      A file found gone (ENOENT) while its drive answers is dropped from memory,
 *      so the next read says absent as the file does; a file or drive that cannot
 *      be reached keeps the last copy, and says so once in the log.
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
  /** The file's time and size when `text` was last set against the file. Null
   *  until a stat has named them: right after a write or a first read an
   *  asynchronous stat does (adoptStamp), and the size must equal the text's, or
   *  the first check reads the file once and settles it. */
  stamp: string | null
  /** When the last check began (or, for a new entry, when it was kept). */
  checkedAt: number
  /** A check is running: no second one starts (d). */
  checking: boolean
  /** The time and size of a read that did not parse: not tried again until they move. */
  badStamp: string | null
  /** What the last failed check was (an errno name or an error name), while it
   *  has not been followed by a check that went well: said once, not at every check. */
  lastFailure: string | null
}

/** What the check asks of the file system, asynchronously. */
export interface KeptIo {
  stat(filePath: string): Promise<{ mtimeMs: number; size: number }>
  /** The file's text, read OFF the main thread and leaving the main thread no
   *  open handle between loop turns (config-read-offthread.ts says why). */
  readFile(filePath: string): Promise<string>
  /** Is the volume `filePath` is on there? Asked only after a stat said ENOENT,
   *  to tell a file that is gone from a drive that is not (a mapped network
   *  drive that has not reconnected answers ENOENT for every path on it). */
  volumeThere(filePath: string): Promise<boolean>
  /** A line for the app log; `warn` for a file that did not parse or cannot be reached. */
  note(message: string, level: 'info' | 'warn'): void
}

/** At most one check this often, per kept file (d). */
export const KEPT_CHECK_EVERY_MS = 5_000

const kept = new Map<string, Kept>()

const stampOf = (st: { mtimeMs: number; size: number }): string => `${st.mtimeMs}:${st.size}`
const codeOf = (err: unknown): string | undefined => {
  const c = (err as { code?: unknown } | null)?.code
  return typeof c === 'string' ? c : undefined
}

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

/** A check that went well, or found nothing to do: what failed before is over. */
function healthy(entry: Kept): void {
  entry.lastFailure = null
}

/** A check that could not finish: what is kept stays, and it is said ONCE, not at every check. */
function failed(key: string, entry: Kept, io: KeptIo, err: unknown): void {
  if (kept.get(key) !== entry) return // an own write or a folder change came first
  const label = codeOf(err) ?? (err as Error | null)?.name ?? 'error'
  if (entry.lastFailure === label) return
  entry.lastFailure = label
  io.note(`${key} could not be checked against its file (${label}); answering from the last copy`, 'warn')
}

async function check(key: string, entry: Kept, io: KeptIo): Promise<void> {
  try {
    // The stat first, then the read: a file that changes between the two is read
    // newer than its stamp says, so the next check reads it once more. Never the
    // other way round, which would take a change for the baseline.
    let st: { mtimeMs: number; size: number }
    try {
      st = await io.stat(entry.filePath)
    } catch (err) {
      await statFailed(key, entry, io, err)
      return
    }
    if (kept.get(key) !== entry) return // an own write or a folder change came first
    const stamp = stampOf(st)
    if (stamp === entry.stamp) { healthy(entry); return } // not moved
    if (stamp === entry.badStamp) { healthy(entry); return } // read, did not parse, not moved since
    const text = await io.readFile(entry.filePath)
    if (kept.get(key) !== entry) return
    try {
      JSON.parse(text)
    } catch (err) {
      entry.badStamp = stamp
      healthy(entry)
      io.note(`${key} changed outside this app and does not parse (${(err as Error)?.message ?? err}); keeping the last good copy`, 'warn')
      return
    }
    if (text !== entry.text) io.note(`${key} changed outside this app; read again`, 'info')
    entry.text = text
    entry.stamp = stamp
    entry.badStamp = null
    healthy(entry)
  } catch (err) {
    // The drive did not answer, or the read failed: what is kept stays, and the
    // next check (a few seconds on) asks again. Nothing was read, so nothing is replaced.
    failed(key, entry, io, err)
  }
}

/**
 * The stat failed. A file that is GONE (ENOENT, with its volume there) is not
 * served any longer: dropped, so the next read looks for the file as a first read
 * does and says absent, as it did before the text was kept. A volume that is not
 * there, or any other error (EIO, EACCES, a drive that blinked), is a drive that
 * cannot be asked, not a file that is gone: the last copy stays, said once.
 */
async function statFailed(key: string, entry: Kept, io: KeptIo, err: unknown): Promise<void> {
  if (codeOf(err) === 'ENOENT') {
    let there = false
    try { there = await io.volumeThere(entry.filePath) } catch { there = false }
    if (kept.get(key) !== entry) return
    if (there) {
      kept.delete(key)
      io.note(`${key} is gone from its folder; no longer answered from memory`, 'info')
      return
    }
  }
  failed(key, entry, io, err)
}

/**
 * Right after a read that parsed or a write that succeeded the file's time and
 * size are not known, and without them the first check would read the whole
 * file again to learn what the app itself just put there. An asynchronous stat
 * names them now; they are taken only when the size is the text's own size, so a
 * file that is not what was read or written is read at the first check instead.
 * The one gap: another program that replaces the file in the few milliseconds
 * between our read or write and this stat, with text of the very same size, has
 * its time and size taken for the baseline (two instances saving one file within
 * a tick, to equal lengths). A check compares time and size from then on, so the
 * change after that one is seen.
 */
function adoptStamp(key: string, entry: Kept, io: KeptIo): void {
  entry.checking = true
  void (async () => {
    try {
      const st = await io.stat(entry.filePath)
      if (kept.get(key) !== entry) return
      if (st.size === Buffer.byteLength(entry.text, 'utf8')) entry.stamp = stampOf(st)
    } catch {
      // Not named: the first check settles it.
    } finally {
      entry.checking = false
    }
  })()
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

/**
 * Keep `text` as `filePath`'s content: after a read that parsed, or a write that
 * succeeded. With `io`, the file's time and size are taken at once (adoptStamp),
 * so the first check is a stat and not a read.
 */
export function keepText(key: string, filePath: string, text: string, io?: KeptIo): void {
  const entry: Kept = { filePath, text, stamp: null, checkedAt: Date.now(), checking: false, badStamp: null, lastFailure: null }
  kept.set(key, entry)
  if (io) adoptStamp(key, entry, io)
}

/** Forget `key`: the file was moved aside, or removed. */
export function dropKept(key: string): void {
  kept.delete(key)
}

/** Forget everything kept. For tests (tests/unit/setup.ts calls it before each one). */
export function resetKeptConfig(): void {
  kept.clear()
}
