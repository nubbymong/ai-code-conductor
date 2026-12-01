/**
 * 2.1.3-beta.24 (aicc_planning#473): every IPC call the main process begins is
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
 * Only the channel's name is kept, never an argument, and nothing is logged
 * here.
 */
import type { IpcMain, WebContents } from 'electron'
import { noteIpcCall } from './main-thread-ops'

const tracked = new WeakSet<object>()

/** Wrap `ipc.handle` once: each handler registered from now on notes its
 *  channel just before it runs, and answers what it answered before. */
export function trackIpcCalls(ipc: Pick<IpcMain, 'handle'>): void {
  if (tracked.has(ipc)) return
  tracked.add(ipc)
  const handle = ipc.handle.bind(ipc)
  ipc.handle = (channel, listener) => handle(channel, (event, ...args) => {
    noteIpcCall(channel)
    return listener(event, ...args)
  })
}

/** Note each message a web contents sends the main process, by channel. */
export function watchIpcMessages(contents: Pick<WebContents, 'on'>): void {
  contents.on('ipc-message', (_event, channel) => { noteIpcCall(channel) })
  contents.on('ipc-message-sync', (_event, channel) => { noteIpcCall(channel) })
}
