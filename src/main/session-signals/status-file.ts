// src/main/session-signals/status-file.ts
// The per-session status file: the local fallback for a session's status line
// (2.1.3-beta.40, lane LEG39, PR 6: moved here from statusline-watcher.ts as it
// was).
//
// The Claude statusline bridge script (deployed by providers/claude/statusline.ts
// deployClaudeStatuslineScript) writes one JSON file per session to
// <resourcesDir>/status/<sessionId>.json when the MCP server's /status
// endpoint is not reachable (status-post.ts is the primary delivery).
// startStatuslineWatcher() runs an fs.watch + poll-fallback over that
// directory and on each change sends the payload through the same shape
// filter and the same fan-out as every other delivery (status.ts
// deliverStatus: `statusline:update` to the renderer, then the per-session
// subscribers registered through the Claude provider's ingestSessionTelemetry()).
//
// Provider-specific deploy/configure logic lives in providers/claude/statusline.ts
// and is reached through the registered packages only: the start's deploys call
// deployStatuslineScript on each registered provider that offers it
// (providerMembers, index.ts).
import type { BrowserWindow } from 'electron'
import * as fs from 'fs'
import * as path from 'path'

import { getResourcesDirectory } from '../ipc/setup-handlers'
import { providerMembers } from '../providers'
import { logWarn } from '../debug-logger'
import { keptForItsTab, launchKeptForUpdate } from '../sessions/kept-launches'
import { deliverStatus, showStatusAgain, takeLastStatus } from './status'
import { isOwnSession, sanitiseStatusPayload, setStatusWindow } from './status-post'

/** The boot heal of a legacy global statusLine stanza, kept here for its boot
 *  caller and done by each package that has one to heal. A package that throws
 *  never stops the others; the first error is thrown to the caller, which says
 *  it. */
export function healGlobalStatusline(): void {
  let failed: { error: unknown } | undefined
  for (const { call } of providerMembers(['healGlobalStatusline'])) {
    try { call() } catch (error) { failed ??= { error } }
  }
  if (failed) throw failed.error
}

// Lazy-initialized: can't call getResourcesDirectory() at module load time
let STATUS_DIR: string | null = null
function getStatusDir(): string {
  if (!STATUS_DIR) {
    STATUS_DIR = path.join(getResourcesDirectory(), 'status')
  }
  return STATUS_DIR
}

/** A session id as a session is started with one (the pty:spawn rule,
 *  ipc/pty-handlers.ts sessionIdSchema): a status file's name is read as a
 *  session only when it is one. */
const STATUS_FILE_SESSION_ID_RE = /^[A-Za-z0-9_-]{1,200}$/

/** How long after an event the file is read: the two events of one write are within a millisecond of each other. */
const EVENT_SETTLE_MS = 10

const statusFileOf = (sessionId: string): string => path.join(getStatusDir(), `${sessionId}.json`)

/**
 * Watch the status directory for updates and send to the renderer.
 * Uses fs.watch for instant local notifications, plus a polling fallback
 * for remote/SMB writes that don't trigger ReadDirectoryChangesW on Windows.
 */
export function startStatuslineWatcher(getWindow: () => BrowserWindow | null): () => void {
  // The same window getter serves the /status post and the helper tabs' status lines
  setStatusWindow(getWindow)

  const statusDir = getStatusDir()
  if (!fs.existsSync(statusDir)) {
    fs.mkdirSync(statusDir, { recursive: true })
  }

  // What was last taken from each file: the same text is not delivered twice (an event and then the poll).
  const lastText = new Map<string, string>()
  // The time of each file as the poll last saw it.
  const lastMtime = new Map<string, number>()
  // A write raises two events that name the file, under a millisecond apart: one read answers both (due). One read of
  // a file runs at a time (reading), and an event meanwhile reads it once more (again), so no write goes unread.
  const due = new Map<string, ReturnType<typeof setTimeout>>()
  const reading = new Set<string>()
  const again = new Set<string>()

  // A status file is `<session id>.json`. A name that is not a session id
  // is no session's file: it is not read, and nothing is logged for it.
  const namesSession = (filename: string): boolean => STATUS_FILE_SESSION_ID_RE.test(filename.slice(0, -'.json'.length))

  // Async so the read never blocks the main thread. The statusline bridge
  // rewrites these files frequently (≈1-3/s per session) where its post to the
  // app fails, times N sessions.
  async function readAndDeliver(filename: string): Promise<void> {
    const win = getWindow()
    if (!win || win.isDestroyed()) { lastMtime.delete(filename); return }
    try {
      const content = await fs.promises.readFile(path.join(statusDir, filename), 'utf-8')
      if (lastText.get(filename) === content) return
      // The same shape filter every other delivery passes (the /status
      // ingest, deliverStatusPost): a status file is read from the resources
      // folder, so what it holds is checked field by field before anything
      // reads it.
      const read = JSON.parse(content)
      lastText.set(filename, content)
      // #877: written by the app as an update let go of the session, for its take-over (cleanupStatusFile): nothing is delivered or filed from it here.
      if (read?.forTakeOver === true) return
      const data = sanitiseStatusPayload(read)
      if (!data) return
      // A status file is `<session id>.json`, written for that session alone:
      // a payload naming another session is not taken.
      if (!isOwnSession(data.sessionId, filename.slice(0, -'.json'.length), 'status file')) return
      deliverStatus(data, getWindow)
    } catch (err) {
      // Half written, or gone: the next event or poll reads it.
      lastMtime.delete(filename)
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') lastText.delete(filename)
    }
  }

  async function take(filename: string): Promise<void> {
    if (reading.has(filename)) { again.add(filename); return }
    reading.add(filename)
    try {
      do {
        again.delete(filename)
        await readAndDeliver(filename)
      } while (again.has(filename))
    } finally { reading.delete(filename) }
  }

  // The poll's: a look first, so an unchanged file costs no read.
  async function processFile(filename: string): Promise<void> {
    const win = getWindow()
    if (!win || win.isDestroyed()) return
    if (!namesSession(filename)) return
    try {
      const mtime = (await fs.promises.stat(path.join(statusDir, filename))).mtimeMs
      if (lastMtime.get(filename) === mtime) return
      lastMtime.set(filename, mtime)
      await take(filename)
    } catch { /* gone between the listing and the look */ }
  }

  // The watcher's: the event says the file changed, so it is read, once for the events of one write.
  function onEvent(filename: string): void {
    if (due.has(filename) || !namesSession(filename)) return
    due.set(filename, setTimeout(() => { due.delete(filename); void take(filename) }, EVENT_SETTLE_MS))
  }

  // Boot-time reaper: drop status files from sessions that ended long ago so the
  // poll fan-out (a readdir + per-file stat every 5s) and the lastMtime map can't
  // grow unbounded for the life of the install. Session ids are unique per run and
  // the resources dir survives reinstalls, so without this they accumulate forever.
  sweepStaleStatusFiles()

  // fs.watch: instant for local writes. Must attach an 'error' listener -- without
  // one, an FSWatcher 'error' (EPERM/UNKNOWN on a network-drive disconnect, the dir
  // being deleted, or a ReadDirectoryChangesW failure) is an uncaughtException, and
  // the global handler re-throws everything except EPIPE/EIO -> whole-app crash with
  // all live PTYs lost. On error we close the broken watcher and lean on the 5s poll
  // fallback below, which already covers exactly this (remote/SMB/missed-event) case.
  let watcher: fs.FSWatcher | null = null
  function startWatcher(): void {
    try {
      const w = fs.watch(statusDir, (_eventType, filename) => {
        if (!filename || !filename.endsWith('.json')) return
        onEvent(filename)
      })
      w.on('error', (err) => {
        logWarn('[status-file] fs.watch error; falling back to polling:', err)
        try { w.close() } catch { /* already closed */ }
        if (watcher === w) watcher = null
      })
      watcher = w
    } catch (err) {
      // fs.watch itself can throw synchronously (e.g. dir vanished). Poll covers it.
      logWarn('[status-file] fs.watch could not start; relying on polling:', err)
      watcher = null
    }
  }
  startWatcher()

  // Polling fallback: catches remote/SMB writes that fs.watch misses, AND is the
  // sole notification path after a watcher error closes the FSWatcher. Local writes
  // are caught instantly by fs.watch above, so this only needs to be a slow safety
  // net -- 5s (was 3s) cuts the periodic readdir + stat fan-out.
  const POLL_INTERVAL = 5000
  const pollTimer = setInterval(() => {
    void (async () => {
      try {
        const present = new Set<string>()
        const files = (await fs.promises.readdir(statusDir)).filter(f => f.endsWith('.json'))
        for (const f of files) present.add(f)
        await Promise.all(files.map(f => processFile(f)))
        // Evict what is kept of files that have gone (cleaned-up sessions),
        // so the maps track only live status files rather than every file ever seen.
        for (const known of lastMtime.keys()) if (!present.has(known)) lastMtime.delete(known)
        for (const known of lastText.keys()) if (!present.has(known)) lastText.delete(known)
      } catch { /* ignore */ }
    })()
  }, POLL_INTERVAL)

  return () => {
    if (watcher) { try { watcher.close() } catch { /* ignore */ } watcher = null }
    clearInterval(pollTimer)
    for (const timer of due.values()) clearTimeout(timer)
    due.clear()
  }
}

/**
 * Clean up the status file for a given session. Intended to be wired into the
 * per-session PTY exit teardown so the poll fan-out doesn't grow for the life of
 * the install. Safe to call when the file is already gone.
 *
 * #877: a session an update keeps is not over. Its file stays, holding the last status the app was given (the status line writes it only when its
 * post fails), and the kill before its take-over leaves it: showKeptStatus reads it then. A status the CLI writes while the app is away replaces it.
 */
export function cleanupStatusFile(sessionId: string): void {
  const last = takeLastStatus(sessionId)
  if (launchKeptForUpdate(sessionId)) {
    if (!last) return
    try { fs.writeFileSync(statusFileOf(sessionId), JSON.stringify({ ...last, sessionId, forTakeOver: true })) } catch { /* its card starts empty */ }
  } else if (!keptForItsTab(sessionId)) removeStatusFile(sessionId)
}

/** The session's status file goes; nothing when it has none. */
export function removeStatusFile(sessionId: string): void {
  try { fs.unlinkSync(statusFileOf(sessionId)) } catch { /* none */ }
}

/** A kept session's status, as its tab takes it over (#877): what its card showed, or what the CLI wrote since. Nothing when its file holds none.
 *  The file is read once: after a run that did not quit, a take-over must not show again what an update before it wrote. `stillTheirs`: whether the
 *  process taken over is still the tab's own when the file is read: a Restart meanwhile is a new run, whose card starts empty. */
export async function showKeptStatus(sessionId: string, win: BrowserWindow, stillTheirs: () => boolean): Promise<void> {
  // Moved aside before it is read, so a status the CLI writes meanwhile is a new file, never one removed unread. The new name is no session's,
  // so the watcher leaves it, and the boot sweep reaps one a run left behind.
  const taken = path.join(getStatusDir(), `${sessionId}.taken.json`)
  try {
    await fs.promises.rename(statusFileOf(sessionId), taken)
    const text = await fs.promises.readFile(taken, 'utf-8')
    await fs.promises.unlink(taken).catch(() => {})
    const read = JSON.parse(text) as Record<string, unknown>
    const data = sanitiseStatusPayload(read)
    if (data && stillTheirs() && isOwnSession(data.sessionId, sessionId, 'status file')) showStatusAgain(data, read, win)
  } catch { /* none to show */ }
}

const STALE_STATUS_MS = 1000 * 60 * 60 * 24 * 3 // 3 days

/**
 * Boot-time reaper: unlink status files whose mtime is older than `maxAgeMs`.
 * Session ids are unique per run and the resources dir survives reinstalls, so
 * without this each session ever run leaves a status JSON behind forever and the
 * 5s poll degrades into a readdir + thousands of stats. Returns the count removed.
 */
export function sweepStaleStatusFiles(maxAgeMs: number = STALE_STATUS_MS): number {
  const dir = getStatusDir()
  const cutoff = Date.now() - maxAgeMs
  let removed = 0
  let files: string[]
  try {
    files = fs.readdirSync(dir).filter(f => f.endsWith('.json'))
  } catch { return 0 } // dir missing -> nothing to sweep
  for (const f of files) {
    const filePath = path.join(dir, f)
    try {
      if (fs.statSync(filePath).mtimeMs < cutoff) { fs.unlinkSync(filePath); removed++ }
    } catch { /* concurrent write/remove; ignore */ }
  }
  return removed
}
