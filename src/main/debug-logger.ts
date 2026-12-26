import * as fs from 'fs'
import * as path from 'path'
import { getDataDirectory } from './data-paths'
import { LOG_RECORD_MAX, cleanLogText, cleanLogValue } from './log-clean'
import { lineFacts, type AboutLine } from './log-facts'
import { currentLineScope } from './log-scope'
import { featureOfTag } from '../shared/feature-map/writers'

// Lazy-initialized: can't call getDataDirectory() at module load time
let LOG_DIR: string | null = null
let LOG_FILE: string | null = null

function getLogDirPath(): string {
  if (!LOG_DIR) {
    LOG_DIR = path.join(getDataDirectory(), 'debug')
  }
  return LOG_DIR
}

function getLogFilePath(): string {
  if (!LOG_FILE) {
    LOG_FILE = path.join(getLogDirPath(), 'app.log')
  }
  return LOG_FILE
}
const MAX_LOG_SIZE = 10 * 1024 * 1024 // 10MB

let logStream: fs.WriteStream | null = null
// Bytes written to `logStream` since it was opened, seeded from the on-disk
// size of any pre-existing file at open time. Checked on every write (#487-B):
// a long-lived stream that only rotated at CREATION time never re-checked size,
// so a hot logger grew app.log without bound (observed: a 68GB app.log.1).
// Tracked in-process rather than via WriteStream.bytesWritten, which only
// counts bytes the OS has actually flushed and can lag a burst of writes.
let streamBytes = 0
// Set synchronously by writeToLog the instant `streamBytes` crosses the cap.
// openStream() honours this UNCONDITIONALLY on the next reopen (round-1
// adversarial finding, BLOCKER): re-deriving the rotate decision from
// fs.statSync() races the prior stream's async flush -- a synchronous write
// burst (no await) could cross the cap, end() the stream, and have the very
// next write's statSync() still see the pre-flush (smaller) on-disk size, so
// it skipped rotation AND reseeded `streamBytes` from that stale, too-small
// number -- the counter then never reached the cap again. This flag makes the
// in-process byte counter authoritative: rotation is a deterministic
// consequence of OUR OWN decision, never a re-read of a racing stat.
let mustRotate = false
// While the data folder is moved at a start (first-setup-move.ts) no file is written: the records wait here.
let held: string[] | null = null
/** How long the hold waits for the log file to be let go. */
const HOLD_CLOSE_MS = 2000
function ensureLogDir() {
  fs.mkdirSync(getLogDirPath(), { recursive: true })
}

// Renames logFile -> .1, cascading any existing .1/.2 up to .3 (oldest
// dropped). Renaming does not disturb a still-open WriteStream fd pointed at
// that inode (true on POSIX always, and on Windows because Node opens files
// with FILE_SHARE_DELETE) -- so this is safe to call even while a just-ended
// stream is still flushing its last buffered bytes to the now-renamed file.
function rotateLogFiles(logFile: string) {
  const rot3 = `${logFile}.3`
  const rot2 = `${logFile}.2`
  const rot1 = `${logFile}.1`
  try { if (fs.existsSync(rot3)) fs.unlinkSync(rot3) } catch { /* ignore */ }
  try { if (fs.existsSync(rot2)) fs.renameSync(rot2, rot3) } catch { /* ignore */ }
  try { if (fs.existsSync(rot1)) fs.renameSync(rot1, rot2) } catch { /* ignore */ }
  try { if (fs.existsSync(logFile)) fs.renameSync(logFile, rot1) } catch { /* ignore */ }
}

/** Cold-start-only stat-based rotation: used ONLY when this process has no
 *  in-process byte-count history to trust (the very first stream this process
 *  opens), to catch a file a PRIOR process left oversized. Never used to
 *  decide rotation for a stream WE ourselves just closed -- see `mustRotate`. */
function rotateIfNeeded() {
  try {
    const logFile = getLogFilePath()
    if (fs.existsSync(logFile)) {
      const stat = fs.statSync(logFile)
      if (stat.size > MAX_LOG_SIZE) {
        if (logStream) {
          logStream.end()
          logStream = null
        }
        rotateLogFiles(logFile)
      }
    }
  } catch { /* ignore */ }
}

/** Opens a fresh log stream. Rotation is decided ONE OF TWO ways, never both:
 *
 *  - `mustRotate` set (writeToLog crossed MAX_LOG_SIZE on the PRIOR stream):
 *    rotate UNCONDITIONALLY and reset `streamBytes` to 0. Deliberately does
 *    NOT re-derive this decision from fs.statSync() -- that stat can lag the
 *    prior stream's async flush (a synchronous write burst crosses the cap
 *    well before the OS has written it out), which used to both skip
 *    rotation and reseed `streamBytes` from the stale, too-small on-disk
 *    size, so the counter never reached the cap again (#487 round-1 BLOCKER).
 *
 *  - Cold start (no `mustRotate`, i.e. the first stream this process opens):
 *    no in-process history exists yet, so fall back to a stat-based check for
 *    a file a prior process left oversized, and seed `streamBytes` from disk
 *    -- there is nothing else to seed it from at this point. */
function openStream(): fs.WriteStream {
  ensureLogDir()
  const filePath = getLogFilePath()
  if (mustRotate) {
    rotateLogFiles(filePath)
    mustRotate = false
    streamBytes = 0
  } else {
    rotateIfNeeded()
    let existingSize = 0
    try { existingSize = fs.statSync(filePath).size } catch { /* file doesn't exist yet */ }
    streamBytes = existingSize
  }
  // Open the fd SYNCHRONOUSLY and hand it to createWriteStream, instead of
  // letting the stream open it internally (which is asynchronous -- Node
  // schedules the actual open() syscall on the libuv threadpool and only
  // creates the on-disk file once that completes). In a genuinely synchronous
  // write burst (no await, no setImmediate) the event loop never turns, so an
  // async-opened file may not exist on disk yet even after many writes have
  // been queued into the stream's internal buffer -- which made the
  // rotateLogFiles() rename above a silent no-op the first time this ran
  // (fs.existsSync(filePath) was false), and every subsequent "rotated"
  // stream kept opening the SAME still-nonexistent path, so all of them
  // converged on one growing file once the opens finally settled (#487
  // round-1 BLOCKER, synchronous-burst case). Opening the fd here makes file
  // existence unconditional and immediate, so the NEXT crossing's
  // rotateLogFiles() can always find and rename the real file.
  const fd = fs.openSync(filePath, 'a')
  const stream = fs.createWriteStream(filePath, { fd })
  // A stream-level write failure (ENOSPC, EBADF, permission loss) must never be
  // left as an unhandled 'error' event -- that becomes an uncaughtException,
  // which (before this fix) re-entered logError -> getStream -> another failing
  // write, a second crash-loop entry point distinct from #487-A (audit, high).
  // Deliberately does NOT call logError: logging the failure is exactly the
  // write that just failed.
  stream.on('error', () => {
    if (logStream === stream) logStream = null
  })
  return stream
}

function getStream(): fs.WriteStream | null {
  if (logStream && !logStream.destroyed) return logStream
  try {
    logStream = openStream()
    return logStream
  } catch {
    // If data directory resolution fails, fall back to console-only logging
    return null
  }
}

/**
 * One log record is one physical line, `[<iso>] [<LEVEL>] <message>`, with a
 * stack indented under it. A CR or LF anywhere inside the message is written as
 * the two characters \r or \n: a value that could end the record early could
 * write the next line itself, with a time, a level and a tag of its choosing. A
 * stack's own breaks are kept and every line of it is indented, so none of them
 * can pass for a record.
 *
 * Every record is cleaned here (log-clean.ts) before it is written or printed:
 * one that cannot be cleaned is not written, only that there was one.
 */
function stripRecordBreaks(s: string): string {
  return s.includes('\n') || s.includes('\r')
    ? s.replace(/\r/g, '\\r').replace(/\n/g, '\\n')
    : s
}

function objectText(value: object | null): string {
  try { return JSON.stringify(value, cleanLogValue) ?? String(value) } catch { return String(value) }
}

/** What a line is about (log-facts.ts), read from its text once the secrets are out of it. A fact that cannot be
 *  read is left out, and the line is written as it stands. */
function aboutLine(said: string): AboutLine {
  try {
    const tag = /^\[([^\]\r\n]{1,40})\]/.exec(said)?.[1]
    const about = lineFacts(said, { tag, scope: currentLineScope(), clean: cleanLogText })
    // The last field: the feature whose tag the line begins with.
    const feature = tag === undefined ? undefined : featureOfTag(tag)
    return feature ? { ...about, fields: about.fields ? `${about.fields} feature=${feature}` : `feature=${feature}` } : about
  } catch {
    return { text: said, fields: '', rename: (under) => under }
  }
}

function formatMessage(level: string, ...args: unknown[]): string {
  const head = `[${new Date().toISOString()}] [${level}] `
  try {
    const stacks: string[] = []
    const said = args.map((arg) => {
      if (arg instanceof Error) {
        if (arg.stack) stacks.push(arg.stack)
        return arg.message
      }
      return typeof arg === 'object' ? objectText(arg) : String(arg)
    }).join(' ')
    let about: AboutLine = { text: '', fields: '', rename: (under) => under }
    const cleaned = cleanLogText(said, LOG_RECORD_MAX, (text) => (about = aboutLine(text)).text)
    // " | " is where the fields begin, so a text holds none of its own.
    const message = stripRecordBreaks(cleaned).replace(/ \|(?= )/g, ' /')
    // What stands under the line is cut, cleaned and named as the line is.
    const stack = stacks.length ? cleanLogText(stacks.join('\n'), Math.max(1024, LOG_RECORD_MAX - message.length), about.rename) : ''
    const under = stack ? stack.split(/\r\n|\r|\n/).map((line) => `    ${line}\n`).join('') : ''
    return `${head}${message}${about.fields ? ` | ${about.fields}` : ''}\n${under}`
  } catch {
    const tag = typeof args[0] === 'string' ? /^\[[\w:.-]{1,40}\]/.exec(args[0])?.[0] : undefined
    return `${head}${tag ? `${tag} ` : ''}[line not written: could not be cleaned]\n`
  }
}

/**
 * Single write sink for every log level. Tracks bytes written to the CURRENT
 * stream instance and rotates the instant the running total crosses
 * MAX_LOG_SIZE (#487-B), instead of only re-checking size when a new stream
 * happens to get created. Ending the stream here, nulling it out, and setting
 * `mustRotate` means the very next call reopens via getStream() ->
 * openStream(), which rotates the now-oversized file UNCONDITIONALLY (not via
 * a racing statSync) before appending further.
 */
function writeToLog(formatted: string): void {
  if (held) { held.push(formatted); return }
  const stream = getStream()
  if (!stream) return
  stream.write(formatted)
  streamBytes += Buffer.byteLength(formatted)
  if (streamBytes >= MAX_LOG_SIZE) {
    mustRotate = true
    stream.end()
    if (logStream === stream) logStream = null
  }
}

/** Prints a record's own cleaned text, without the time and level the console never carried. A broken
 *  stdout pipe must never escape as a thrown exception from inside a logging call (#487 audit): the file
 *  line has landed by then. */
function printRecord(print: (line: string) => void, level: string, record: string): void {
  try { print(record.slice(record.indexOf(`[${level}] `) + level.length + 3, -1)) } catch { /* stdout gone */ }
}

function say(level: string, print: (line: string) => void, args: unknown[]): void {
  const record = formatMessage(level, ...args)
  writeToLog(record)
  printRecord(print, level, record)
}

export function logInfo(...args: unknown[]): void {
  say('INFO', console.log, args)
}

export function logWarn(...args: unknown[]): void {
  say('WARN', console.warn, args)
}

export function logError(...args: unknown[]): void {
  say('ERROR', console.error, args)
}

/** A record appended to app.log at once, for the two lines after which the stream never drains: a fatal
 *  error, and the quit. Returns the record. */
export function writeLogNow(level: 'INFO' | 'ERROR', ...args: unknown[]): string {
  const record = formatMessage(level, ...args)
  try {
    ensureLogDir()
    fs.appendFileSync(getLogFilePath(), record)
  } catch { /* the line never stops the end */ }
  return record
}

export function getLogDir(): string {
  return getLogDirPath()
}

/** Lets the log file go and writes nothing to it until releaseLogFile: the folder it is in is about to be moved. The
 *  two lines after which the stream never drains (writeLogNow) are still written at once. */
export async function holdLogFile(): Promise<void> {
  held ??= []
  const stream = logStream
  logStream = null
  if (!stream) return
  await new Promise<void>((resolve) => {
    const done = setTimeout(resolve, HOLD_CLOSE_MS)
    stream.once('close', () => { clearTimeout(done); resolve() })
    stream.end()
  })
}

/** The log is written again, in the data folder there is now, what waited first. */
export function releaseLogFile(): void {
  const waited = held ?? []
  held = null
  LOG_DIR = null
  LOG_FILE = null
  mustRotate = false
  for (const record of waited) writeToLog(record)
}

export function closeDebugLogger(): void {
  if (logStream) {
    logStream.end()
    logStream = null
  }
}

// Re-entrancy guard for the uncaughtException handler below (#487-A). Scoped to
// the synchronous body of ONE invocation: if handling the current exception
// somehow re-triggers the same handler before it returns (the historical bug --
// logError -> console.error -> throws EPIPE -> Node re-emits uncaughtException
// -> handler runs again -> repeat), the re-entrant call returns immediately
// instead of logging and rethrowing again. Reset in `finally` so a LATER,
// unrelated exception is still handled normally.
let inUncaughtExceptionHandler = false

// node-pty on Windows queues a resize() made before a terminal is ready and
// runs the queue from its data socket's first 'data' event. When the
// session's process has already exited by then (an SSH session whose
// connection is refused straight away), the queued resize throws there,
// outside every caller's try/catch (resizePty's included), and the rethrow
// below ended the whole app. node-pty marks the terminal ready before it runs
// the queue, so dropping the error only skips the rest of that exited
// terminal's queued calls; later calls run at once. A queued kill skipped
// this way leaves the terminal as it is after any exit on its own (the app
// never kills a PTY once it has exited). Matched exactly: this message,
// thrown from node-pty's own code (a stack frame under node-pty); anything
// else with the same text still rethrows.
const EXITED_PTY_RESIZE = 'Cannot resize a pty that has already exited'
function isExitedPtyResize(err: unknown): boolean {
  if (!(err instanceof Error) || err.message !== EXITED_PTY_RESIZE) return false
  return typeof err.stack === 'string' && /[\\/]node-pty[\\/]/.test(err.stack)
}

// Capture unhandled errors
export function installGlobalErrorHandlers(): void {
  // A handled stream 'error' event never becomes an uncaughtException, so
  // console.* on a broken pipe degrades to a silent no-op instead of feeding
  // the exception machinery below at all (#487 audit, medium). Belt-and-
  // suspenders with the try/catch around each console.* call above.
  process.stdout.on('error', () => { /* broken pipe: drop it, file logging continues */ })
  process.stderr.on('error', () => { /* same */ })

  process.on('uncaughtException', (err: NodeJS.ErrnoException) => {
    if (inUncaughtExceptionHandler) return
    inUncaughtExceptionHandler = true
    try {
      // EPIPE/EIO from a dead PTY/stdout pipe FIRST, and BEFORE any console
      // write -- logging through logError (which calls console.error) on a
      // broken pipe was exactly what re-emitted the next EPIPE as a fresh
      // uncaughtException (#487-A). Write straight to the file stream instead.
      if (err.code === 'EPIPE' || err.code === 'EIO') {
        try {
          writeToLog(formatMessage('ERROR', 'Uncaught exception (suppressed):', err))
        } catch { /* never let the handler throw */ }
        return
      }
      // A resize node-pty queued for a terminal whose process exited before it
      // was ready (see isExitedPtyResize): not fatal, logged to the file only.
      if (isExitedPtyResize(err)) {
        try {
          writeToLog(formatMessage('ERROR', 'Uncaught exception (suppressed, resize of an exited pty):', err))
        } catch { /* never let the handler throw */ }
        return
      }
      // Fatal: the stream writes when the event loop turns, and after this throw it never does.
      const record = writeLogNow('ERROR', 'Uncaught exception:', err)
      printRecord(console.error, 'ERROR', record)
      // For other errors, still throw to crash properly
      throw err
    } finally {
      inUncaughtExceptionHandler = false
    }
  })

  process.on('unhandledRejection', (reason) => {
    // Second broken-pipe entry point (#487 audit, high): an unhandled rejection
    // occurring while stdout/stderr is broken hit the same unguarded
    // logError -> console.error path with no suppression at all.
    const code = (reason as NodeJS.ErrnoException | null | undefined)?.code
    if (code === 'EPIPE' || code === 'EIO') {
      try {
        writeToLog(formatMessage('ERROR', 'Unhandled rejection (suppressed):', reason))
      } catch { /* never let the handler throw */ }
      return
    }
    logError('Unhandled rejection:', reason)
  })
}
