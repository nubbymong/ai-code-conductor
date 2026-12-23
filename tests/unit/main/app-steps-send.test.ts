// The main side of the step channel (2.1.3-beta.42, WAIT42 PR 5, #823): a step goes to the app's own window and to no other
// window, and only a step that the window would read is sent.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { IPC } from '../../../src/shared/ipc-channels'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => { throw new Error('a step is never broadcast to every window') } } }))

import { sayStep, setStepWindow } from '../../../src/main/app-steps'

interface FakeWindow { isDestroyed: () => boolean; webContents: { isDestroyed: () => boolean; send: ReturnType<typeof vi.fn> } }
const makeWindow = (over: Partial<{ windowGone: boolean; contentsGone: boolean; sendThrows: boolean }> = {}): FakeWindow => ({
  isDestroyed: () => over.windowGone === true,
  webContents: {
    isDestroyed: () => over.contentsGone === true,
    send: vi.fn(() => { if (over.sendThrows) throw new Error('Object has been destroyed') }),
  },
})

let appWindow: FakeWindow | null
beforeEach(() => {
  appWindow = makeWindow()
  setStepWindow(() => appWindow as never)
})

describe('sayStep', () => {
  it('sends one step to the app window on app:step, once, with exactly what parsed', () => {
    expect(sayStep({ step: 'sessions', closed: 1, kept: 2, total: 3 })).toBe(true)
    expect(appWindow!.webContents.send).toHaveBeenCalledTimes(1)
    expect(appWindow!.webContents.send).toHaveBeenCalledWith(IPC.APP_STEP, { step: 'sessions', closed: 1, kept: 2, total: 3 })
  })

  it('reads the window each time it is asked: a window made again is the one that gets the step', () => {
    const first = appWindow!
    appWindow = makeWindow()
    sayStep({ step: 'saving' })
    expect(first.webContents.send).not.toHaveBeenCalled()
    expect(appWindow!.webContents.send).toHaveBeenCalledTimes(1)
  })

  it('sends nothing, and does not throw, with no window or a window that is gone', () => {
    appWindow = null
    expect(sayStep({ step: 'saving' })).toBe(false)
    for (const over of [{ windowGone: true }, { contentsGone: true }] as const) {
      appWindow = makeWindow(over)
      expect(sayStep({ step: 'saving' })).toBe(false)
      expect(appWindow.webContents.send).not.toHaveBeenCalled()
    }
  })

  it('a send that throws is answered false and goes no further (an update or a close never fails on a word)', () => {
    appWindow = makeWindow({ sendThrows: true })
    expect(sayStep({ step: 'checking-release' })).toBe(false)
  })

  it('never sends a step the window would drop', () => {
    for (const bad of [{ step: 'nonsense' }, { step: 'sessions', closed: 5, kept: 0, total: 1 }, { step: 'downloading', done: 1.5, total: null }, null, 'saving']) {
      expect(sayStep(bad as never), JSON.stringify(bad)).toBe(false)
    }
    expect(appWindow!.webContents.send).not.toHaveBeenCalled()
  })

  it('has no way to reach another window: the module never asks for every window or one by id', () => {
    const source = readFileSync(join(__dirname, '../../../src/main/app-steps.ts'), 'utf-8')
    expect(source).not.toMatch(/getAllWindows|fromId|fromWebContents|getFocusedWindow|webContents\.getAllWebContents/)
    expect(source).not.toMatch(/ipcMain\.(on|handle|once)/)
  })
})
