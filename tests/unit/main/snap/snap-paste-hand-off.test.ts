import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Snap's picture goes to the paste module in main, never as a path to the
 * renderer (ADR-032; plan 2.1.3-beta.21 phase 2, 2.1.5). Both of Snap's
 * items, Rectangle and Window, answer a one-shot token for the picture main
 * keeps (`snapToken`) and no path, as soon as the capture ends: the renderer
 * hands the token to the paste on the paste channel, so the Snap button is
 * usable again while the paste runs. The picture is kept in memory (since
 * 2.1.3-beta.32, planning #554; before, a file), and no answer names it: the path route behind the test
 * switch, which answered it with the session's image line, went in
 * 2.1.3-beta.22 (aicc_planning#459). A capture that names no session is not
 * made. The token itself (keepSnapForPaste, takeSnapForPaste) is one-shot,
 * names no path, and is kept for the session the capture named (review round
 * 1, R1-2), so it is taken only for that session.
 *
 * Red on 0c54a1c6: both items answered the saved file's path to the
 * renderer, and named no session. Mutant this must catch: Window still sends
 * its path. Red on 0fce95b6 (R1-2): the token was kept with no session.
 */

const handlers = new Map<string, (...args: unknown[]) => unknown>()
// Since 2.1.3-beta.32 (planning #554) a capture answers the key of the
// picture it kept in memory, not a file.
const FILE = 'snap-0123abcd4567ef89'
const TOKEN = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6'
const captureRectangle = vi.fn(async (..._args: unknown[]): Promise<unknown> => FILE)
const captureWindow = vi.fn(async (..._args: unknown[]): Promise<unknown> => FILE)

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (...args: unknown[]) => unknown) => { handlers.set(channel, fn) } },
  BrowserWindow: class {},
}))
vi.mock('../../../../src/main/screenshot-capture', () => ({
  captureRectangle: (...args: unknown[]) => captureRectangle(...args),
  captureWindow: (...args: unknown[]) => captureWindow(...args),
  listWindows: vi.fn(),
  keepNewSnapPicture: vi.fn(),
  keepSnapForPaste: vi.fn(() => TOKEN),
}))
vi.mock('../../../../src/main/config-manager', () => ({ readConfig: () => ({ snapEngineWindows: 'new' }) }))
vi.mock('../../../../src/main/snap/windows-engine', () => ({ snapOnWindows: vi.fn(async () => ({ kind: 'cancelled' as const })) }))

const { registerScreenshotHandlers } = await import('../../../../src/main/ipc/screenshot-handlers')

const win = { isDestroyed: () => false }
const snapPaste = {
  keep: vi.fn((_file: string, _sessionId: string) => TOKEN),
}

beforeEach(() => {
  handlers.clear()
  captureRectangle.mockClear()
  captureWindow.mockClear()
  captureRectangle.mockImplementation(async () => FILE)
  captureWindow.mockImplementation(async () => FILE)
  snapPaste.keep.mockClear()
  registerScreenshotHandlers(() => win as never, 'win32', snapPaste)
})

const rectangle = (sessionId?: unknown) => handlers.get('screenshot:captureRectangle')!({}, sessionId)
const windowItem = (sessionId?: unknown) => handlers.get('screenshot:captureWindow')!({}, 'window:42:0', sessionId)

describe('Snap keeps its picture for the paste module: no path reaches the renderer', () => {
  it('Rectangle: the saved picture is kept for the paste, and the answer is its token, with no path', async () => {
    const answer = await rectangle('tab-1')
    expect(snapPaste.keep).toHaveBeenCalledWith(FILE, 'tab-1')
    expect(answer).toEqual({ snapToken: TOKEN })
    expect(JSON.stringify(answer)).not.toContain('screenshot-2026')
  })

  it('Window: the same, with no path', async () => {
    const answer = await windowItem('tab-1')
    expect(captureWindow).toHaveBeenCalledWith('window:42:0')
    expect(snapPaste.keep).toHaveBeenCalledWith(FILE, 'tab-1')
    expect(answer).toEqual({ snapToken: TOKEN })
    expect(JSON.stringify(answer)).not.toContain('screenshot-2026')
  })

  it('a capture that names no session (or a bad one) is not made', async () => {
    for (const bad of [undefined, '', 42, 'x'.repeat(201)]) {
      expect(await rectangle(bad)).toBeNull()
    }
    expect(captureRectangle).not.toHaveBeenCalled()
    await expect(windowItem(undefined)).rejects.toThrow(/Invalid parameters/)
    expect(captureWindow).not.toHaveBeenCalled()
    expect(snapPaste.keep).not.toHaveBeenCalled()
  })

  it('a press that captured nothing keeps nothing, and a press with no desktop says so', async () => {
    captureRectangle.mockImplementation(async () => null)
    expect(await rectangle('tab-1')).toBeNull()
    captureRectangle.mockImplementation(async () => ({ notCaptured: 'no-desktop' }))
    expect(await rectangle('tab-1')).toEqual({ notCaptured: 'no-desktop' })
    captureWindow.mockImplementation(async () => null)
    expect(await windowItem('tab-1')).toBeNull()
    expect(snapPaste.keep).not.toHaveBeenCalled()
  })
})
