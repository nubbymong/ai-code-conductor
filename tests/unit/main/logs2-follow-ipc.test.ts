/**
 * LG1 (2.1.3-beta.39): LOGS2_FOLLOW, the one word the renderer sends main to say a
 * Logs view is on screen (the Logs page, or a session's Logs pane) or none is.
 *
 * - It takes `{ on: boolean }` and nothing else, only from the app window's main
 *   frame, and hands the boolean to the log supervisor.
 * - A renderer that goes away (destroyed, crashed, its main frame sent to another
 *   document) sends follow off for itself: a page that cannot say it left never
 *   keeps the worker reading every second.
 * - With logging switched off (no supervisor) it is accepted and does nothing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EventEmitter } from 'node:events'

const handlers = new Map<string, (e: unknown, a?: unknown) => unknown>()
vi.mock('electron', () => ({ ipcMain: { handle: (ch: string, fn: (e: unknown, a?: unknown) => unknown) => handlers.set(ch, fn) } }))

const setFollow = vi.fn()
let supervisorPresent = true
vi.mock('../../../src/main/logging/logging-service', () => ({
  getLogSupervisor: () => (supervisorPresent ? { query: vi.fn(), onNewMessages: vi.fn(() => () => {}), renameRun: vi.fn(), setFollow } : null),
  getTranscriptBinder: () => null,
}))
vi.mock('../../../src/main/logging/session-name-sidecar', () => ({
  rememberSessionName: vi.fn(), forgetSessionName: vi.fn(), writeNameSidecar: vi.fn(), nodeNameSidecarDeps: {}, writeRealmNameSidecar: vi.fn(), nodeRealmNameFs: {},
}))
vi.mock('../../../src/main/logging/codex-log-binder', () => ({ getCodexLogBinder: () => null }))
vi.mock('../../../src/main/logging/logs-wipe', () => ({ detectOldLogArtifacts: vi.fn(), executeWipe: vi.fn() }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

import { registerLogs2Handlers } from '../../../src/main/ipc/logs2-handlers'
import { IPC } from '../../../src/shared/ipc-channels'

class FakeWc extends EventEmitter {
  id = 7
  mainFrame = { parent: null }
  send = vi.fn()
  count = (ev: string): number => this.listenerCount(ev)
}

describe('LOGS2_FOLLOW (LG1)', () => {
  let wc: FakeWc
  let win: { isDestroyed: () => boolean; webContents: FakeWc } | null
  const fromApp = () => ({ sender: wc, senderFrame: wc.mainFrame })
  const call = (args?: unknown, e: unknown = fromApp()): Promise<unknown> => Promise.resolve().then(() => handlers.get(IPC.LOGS2_FOLLOW)!(e, args))
  const follow = (on: boolean) => call({ on })
  const said = (): boolean[] => setFollow.mock.calls.map((c) => c[0] as boolean)

  beforeEach(() => {
    handlers.clear()
    setFollow.mockReset()
    supervisorPresent = true
    wc = new FakeWc()
    win = { isDestroyed: () => false, webContents: wc }
    registerLogs2Handlers(() => win as never, () => false)
  })

  it('takes { on: boolean } and nothing else', async () => {
    await expect(follow(true)).resolves.toBeUndefined() // the one good word is heard
    for (const bad of [undefined, null, {}, { on: 'true' }, { on: 1 }, { on: 0 }, { on: null }, { on: true, extra: 1 }, { On: true }, { onScreen: true }, true, 'yes', [true]]) {
      await expect(call(bad), JSON.stringify(bad)).rejects.toBeTruthy()
    }
    expect(said()).toEqual([true])
  })

  it('answers only the app window\'s main frame', async () => {
    await expect(follow(true)).resolves.toBeUndefined() // the app window's main frame is heard
    const other = new FakeWc()
    for (const e of [
      { sender: other, senderFrame: other.mainFrame },                  // another window or a webview
      { sender: wc, senderFrame: { parent: wc.mainFrame } },            // an embedded frame
      { sender: wc, senderFrame: null },                                // a frame that went away
      { sender: wc, senderFrame: { parent: null } },                    // a fenced frame's own root
    ]) {
      await expect(call({ on: true }, e)).rejects.toBeTruthy()
    }
    win = null
    await expect(follow(true)).rejects.toBeTruthy()
    win = { isDestroyed: () => true, webContents: wc }
    await expect(follow(true)).rejects.toBeTruthy()
    expect(said()).toEqual([true])
    expect(wc.count('destroyed')).toBe(1) // the one hold, and no listener for a refused sender
  })

  it('true and false reach the supervisor', async () => {
    await follow(true)
    await follow(false)
    expect(said()).toEqual([true, false])
  })

  it('a renderer that is destroyed sends off for itself, once', async () => {
    await follow(true)
    wc.emit('destroyed')
    expect(said()).toEqual([true, false])
    wc.emit('destroyed')
    expect(said()).toEqual([true, false])
  })

  it('a crashed or killed renderer sends off', async () => {
    await follow(true)
    wc.emit('render-process-gone', {}, { reason: 'crashed' })
    expect(said()).toEqual([true, false])
  })

  it('a main-frame navigation to another document sends off; a same-document one and a subframe\'s do not', async () => {
    await follow(true)
    wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
    wc.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
    expect(said()).toEqual([true])
    wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
    expect(said()).toEqual([true, false])
  })

  it('asked again it is one hold: one set of listeners, and one leave sends one off', async () => {
    await follow(true)
    await follow(true)
    expect(wc.count('destroyed')).toBe(1)
    expect(wc.count('render-process-gone')).toBe(1)
    expect(wc.count('did-start-navigation')).toBe(1)
    wc.emit('destroyed')
    expect(said().filter((v) => v === false)).toHaveLength(1)
  })

  it('off takes the listeners off, so a later leave sends nothing more', async () => {
    await follow(true)
    await follow(false)
    expect(wc.count('destroyed') + wc.count('render-process-gone') + wc.count('did-start-navigation')).toBe(0)
    wc.emit('destroyed')
    expect(said()).toEqual([true, false])
  })

  it('with logging off (no supervisor) it is accepted and nothing is held', async () => {
    supervisorPresent = false
    await expect(follow(true)).resolves.toBeUndefined()
    wc.emit('destroyed')
    expect(setFollow).not.toHaveBeenCalled()
  })
})
