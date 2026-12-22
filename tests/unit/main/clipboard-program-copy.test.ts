/**
 * 2.1.3-beta.42 (#854, ADR-069): main writes a program's copy to the clipboard
 * for the app's own window alone, and only text of the shape the rule gives
 * (src/shared/program-clipboard.ts). The text is logged nowhere.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: any[]) => unknown>(),
  written: [] as string[],
  logged: [] as unknown[][],
}))
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: any[]) => unknown) => { h.handlers.set(ch, fn) }, on: () => {} },
  clipboard: { writeText: (t: string) => { h.written.push(t) } },
}))
vi.mock('../../../src/main/clipboard-text', () => ({ readClipboardTextWithRetry: async () => '' }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (...a: unknown[]) => { h.logged.push(a) },
  logWarn: (...a: unknown[]) => { h.logged.push(a) },
  logError: (...a: unknown[]) => { h.logged.push(a) },
}))

const { registerClipboardHandlers } = await import('../../../src/main/ipc/clipboard-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

const frame = { name: 'the main frame' }
const contents = { mainFrame: frame }
const appWindow = { isDestroyed: () => false, webContents: contents } as any
const fromApp = { sender: contents, senderFrame: frame }

const write = (event: unknown, text: unknown): unknown => h.handlers.get(IPC.CLIPBOARD_WRITE_PROGRAM_COPY)!(event, text)

beforeEach(() => {
  h.handlers.clear()
  h.written.length = 0
  h.logged.length = 0
  registerClipboardHandlers(() => appWindow)
})

describe('the channel a program\'s copy is written through', () => {
  it('writes the text for the app\'s own window', async () => {
    expect(await write(fromApp, 'copied\ttext\nhere')).toBe(true)
    expect(h.written).toEqual(['copied\ttext\nhere'])
  })

  it.each([
    ['another web contents', { sender: {}, senderFrame: frame }],
    ['a frame that is not the window\'s main one', { sender: contents, senderFrame: {} }],
    ['no frame', { sender: contents, senderFrame: null }],
  ])('writes nothing for %s', async (_what, event) => {
    expect(await write(event, 'text')).toBe(false)
    expect(h.written).toEqual([])
  })

  it.each([
    ['not a string', { text: 'x' }],
    ['nothing', ''],
    ['a control character', 'ls\u001b[201~\n'],
    ['a carriage return', 'a\rb'],
    ['more than 100,000 bytes', '\u00e9'.repeat(50_001)],
  ])('writes nothing that is %s', async (_what, text) => {
    expect(await write(fromApp, text)).toBe(false)
    expect(h.written).toEqual([])
  })

  it('logs none of it', async () => {
    await write(fromApp, 'a secret of the program')
    await write(fromApp, 'a secret\u0000refused')
    expect(JSON.stringify(h.logged)).not.toContain('secret')
  })
})
