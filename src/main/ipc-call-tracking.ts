/**
 * 2.1.3-beta.24: every IPC call the main process begins is
 * noted by its channel's name (main-thread-ops.ts noteIpcCall), so the jank
 * detector's line for a stall over 5 s names what the app last started
 * (jank-detector.ts). The owner's app logged nothing for seven minutes while
 * its main process was stalled, and nothing after it said why.
 *
 * Two ways in, both set up once by index.ts before any handler or window:
 *  - trackIpcCalls wraps ipcMain.handle, so each invoke handler registered
 *    from then on notes its channel just before it runs. A handler is removed
 *    by its channel (removeHandler), so the wrapping changes nothing else.
 *  - watchIpcMessages listens, beside the app's own listeners, to a web
 *    contents' `ipc-message` and `ipc-message-sync` (ipcRenderer.send and
 *    sendSync), so a send such as `pty:spawn` is noted too. Nothing is
 *    wrapped there: ipcMain.on listeners keep their identity, which
 *    removeListener needs.
 * Only the channel's name is kept, never an argument.
 *
 * 2.1.3-beta.34 (freeze tracking): the synchronous part of each handler is
 * timed as a main-thread operation ("ipc <channel>"), so a stall a handler
 * held is named by it (main-thread-ops.ts stallReport), and one over
 * SLOW_HANDLER_MS is logged by its channel's name. An invoke handler is timed
 * inside its wrapper, up to the moment it returns (an async one: up to its
 * first wait). The ipcMain.on listeners are timed through one wrapper on
 * ipcMain.emit, which Electron calls for each message a renderer sends; the
 * listeners themselves are untouched. Nothing a handler answers changes.
 */
import type { IpcMain, WebContents } from 'electron'
import { logInfo } from './debug-logger'
import { forTab } from './log-scope'
import { ipcChannelName, mainThreadClock, noteIpcCall, noteMainThreadOp } from './main-thread-ops'

/** A handler whose synchronous part held the main thread longer than this is logged. */
export const SLOW_HANDLER_MS = 250

/** EventEmitter's own events, never an IPC message. */
const EMITTER_EVENTS = new Set(['newListener', 'removeListener', 'error'])

const tracked = new WeakSet<object>()

/** Runs `run` (a handler's synchronous part) as the operation "ipc <channel>". */
function timedHandler<T>(channel: unknown, run: () => T): T {
  const name = ipcChannelName(channel)
  const end = noteMainThreadOp(`ipc ${name}`)
  const t0 = mainThreadClock()
  try {
    return run()
  } finally {
    const ms = mainThreadClock() - t0
    end()
    if (ms > SLOW_HANDLER_MS) {
      try { logInfo(`[ipc] ${name} held the main thread ${Math.round(ms)} ms`) } catch { /* logging never breaks a handler */ }
    }
  }
}

/** Wrap `ipc.handle` once: each handler registered from now on notes its
 *  channel just before it runs, is timed while it runs, and answers what it
 *  answered before. With `emit` (ipcMain is an EventEmitter), every message
 *  emitted to the ipcMain.on listeners is timed the same way. */
export function trackIpcCalls(ipc: Pick<IpcMain, 'handle'> & Partial<Pick<IpcMain, 'emit'>>): void {
  if (tracked.has(ipc)) return
  tracked.add(ipc)
  const handle = ipc.handle.bind(ipc)
  ipc.handle = (channel, listener) => handle(channel, (event, ...args) => {
    noteIpcCall(channel)
    // #849: a handler for one tab writes its lines as that tab's.
    const first = args[0] as { sessionId?: unknown } | string | undefined
    const tab = typeof first === 'string' ? first : first?.sessionId
    return timedHandler(channel, () => forTab(tab, () => listener(event, ...args)))
  })
  if (typeof ipc.emit === 'function') {
    const emit = ipc.emit.bind(ipc) as (event: string | symbol, ...args: unknown[]) => boolean
    ipc.emit = ((event: string | symbol, ...args: unknown[]) => {
      if (typeof event !== 'string' || EMITTER_EVENTS.has(event)) return emit(event, ...args)
      return timedHandler(event, () => emit(event, ...args))
    }) as IpcMain['emit']
  }
}

/** Note each message a web contents sends the main process, by channel. */
export function watchIpcMessages(contents: Pick<WebContents, 'on'>): void {
  contents.on('ipc-message', (_event, channel) => { noteIpcCall(channel) })
  contents.on('ipc-message-sync', (_event, channel) => { noteIpcCall(channel) })
}
