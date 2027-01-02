// The paste channel's handler registers the helper tab's route (plan
// 2.1.3-beta.21, block 5.1; src/main/ipc/paste-handlers.ts): a press for a
// tab through the session helper reaches the remote helper's open tab
// (remoteTabPaste) and the session input module's one door, with the
// picture this computer's clipboard holds, or a copied image file's. (The
// old SSH path's request by file name is deleted, 2.1.3-beta.40, lane LEG39,
// PR 6.) From
// 2.1.3-beta.30 (plan step L2.3) the same on an app on macOS
// or Linux (until then the route was told the app's platform, and there it
// said image paste was not available yet).
// Mutants this must catch: the route not registered (the helper tab then got
// a local paste); a rule by the app's system put back.
// Red on 7e068f5e on macOS and Linux only: the saved picture's path here was
// Windows-shaped, which the module's basename there does not split, so the
// request named the whole path; it is now built in the shape of the OS the
// test runs on, as main's own saved paths are.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, ...a: unknown[]) => unknown>(),
  helper: new Set<string>(),
  puts: [] as Array<{ id: string; bytes: Buffer; kind: string }>,
  door: [] as Array<{ id: string; key: string; sentence: string | null }>,
  /** The fourth argument the door was given each time (lane MACP41: the picture's one-use press). */
  doorPress: [] as unknown[],
  /** What the tab's put answers with besides the name and the hash: the picture's press, or none. */
  press: undefined as unknown,
  clipboard: null as unknown,
  files: [] as string[],
  fromFile: [] as string[],
}))
const pic = (bytes: number[]) => ({ isEmpty: () => false, toPNG: () => Buffer.from(bytes), toJPEG: () => Buffer.from([0xff, 0xd8, 0xff]) })

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) } },
  nativeImage: { createFromPath: (p: string) => { h.fromFile.push(p); return pic([0x89, 0x50, 0x4e, 0x47, 2]) } },
}))
vi.mock('../../../src/main/ipc/trusted-sender', () => ({ appWindowSender: () => () => true }))
vi.mock('../../../src/main/pty-manager', () => ({ isSessionLiveOrStarting: () => true }))
vi.mock('../../../src/main/remote-helper', () => ({
  isRemoteHelperTab: (id: string) => h.helper.has(id),
  remoteTabPaste: (id: string) => (h.helper.has(id)
    ? { standIn: true, key: { bytes: '\u0016', chord: 'ctrl+v', from: 'default' }, put: async (bytes: Buffer, kind: string) => { h.puts.push({ id, bytes, kind }); return { name: 'paste-1.png', sha256: 'a'.repeat(64), ...(h.press ? { press: h.press } : {}) } } }
    : null),
}))
vi.mock('../../../src/main/session-input', () => ({
  pasteFromClipboard: async (id: string, key: string, sentence: string | null, press?: unknown) => { h.door.push({ id, key, sentence }); h.doorPress.push(press); return { outcome: sentence === null ? 'placeholder' : 'sent' } },
  providerOfSession: () => null,
}))
vi.mock('../../../src/main/clipboard-image', () => ({ readClipboardImageWithRetry: async () => h.clipboard }))
vi.mock('../../../src/main/clipboard-file', async (orig) => ({ ...(await orig<typeof import('../../../src/main/clipboard-file')>()), readClipboardFilePaths: async () => h.files }))
vi.mock('../../../src/main/paste/clipboard-writer', () => ({ writeClipboardPicture: async () => 'written' }))
vi.mock('../../../src/main/claude-account-identity', () => ({ getClaudeProfileId: () => null }))
vi.mock('../../../src/main/account-profiles', () => ({ profileClaudeConfigDir: () => null }))
vi.mock('../../../src/main/screenshot-capture', () => ({ takeSnapForPaste: () => null }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { registerPasteHandlers } = await import('../../../src/main/ipc/paste-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')
const { PASTE_SENTENCE } = await import('../../../src/shared/clipboard-paste')

let dir = ''
const PLATFORM = Object.getOwnPropertyDescriptor(process, 'platform')!
const runsOn = (p: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: p, configurable: true })
beforeEach(() => {
  // The Windows app, whichever machine runs the suite.
  runsOn('win32')
  h.handlers.clear()
  h.helper = new Set(['h1'])
  h.puts = []
  h.door = []
  h.doorPress = []
  h.press = undefined
  h.clipboard = pic([0x89, 0x50, 0x4e, 0x47, 1])
  h.files = []
  h.fromFile = []
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paste-handlers-'))
  registerPasteHandlers(() => null)
})
afterEach(() => {
  Object.defineProperty(process, 'platform', PLATFORM)
  fs.rmSync(dir, { recursive: true, force: true })
})

const press = (sessionId: string, focused = false) => h.handlers.get(IPC.PASTE_IMAGE_KEY)!({}, { sessionId, chord: 'image', focused })

describe('the paste channel registers the helper tab\'s route', () => {
  it('a press in a helper tab: the clipboard\'s picture to its machine, then its key through the door', async () => {
    expect(await press('h1')).toEqual({ outcome: 'sent' })
    expect(h.puts).toEqual([{ id: 'h1', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]), kind: 'png' }])
    expect(h.door).toEqual([{ id: 'h1', key: '\u0016', sentence: PASTE_SENTENCE }])
  })

  it('a copied image file: read from the file the clipboard names, and sent the same way', async () => {
    h.clipboard = null
    const file = path.join(dir, 'shot.png')
    fs.writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    h.files = [file]
    expect(await press('h1', true)).toEqual({ outcome: 'pasted' })
    expect(h.fromFile).toEqual([file])
    expect(h.puts.map((p) => p.bytes)).toEqual([Buffer.from([0x89, 0x50, 0x4e, 0x47, 2])])
    expect(h.door).toEqual([{ id: 'h1', key: '\u0016', sentence: null }])
  })

  // Red before the change: each answered "not available yet" and sent nothing.
  it('on a macOS or Linux app, the same: the clipboard\'s picture to the machine, then the key through the door', async () => {
    for (const p of ['darwin', 'linux'] as const) {
      runsOn(p)
      h.puts = []
      h.door = []
      registerPasteHandlers(() => null)
      expect(await press('h1'), p).toEqual({ outcome: 'sent' })
      expect(h.puts, p).toEqual([{ id: 'h1', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]), kind: 'png' }])
      expect(h.door, p).toEqual([{ id: 'h1', key: '\u0016', sentence: PASTE_SENTENCE }])
    }
  })

  // Review of stage 2, finding 3: the built app hands the one-use press on here. A door that is not given the
  // press types its key through the tab's write port, which queues while the link is off and whose queue a
  // reconnect carries on: the fault the press exists to remove. Both ways in (a press, a copied image file)
  // carry it, and it is the very object the machine answered with.
  it('the picture\'s one-use press goes to the door as it is, for a press and for a copied image file', async () => {
    const used = { press: async () => 'sent' as const, settle: () => true, done: () => {} }
    h.press = used
    expect(await press('h1')).toEqual({ outcome: 'sent' })
    expect(h.doorPress).toHaveLength(1)
    expect(h.doorPress[0]).toBe(used)

    h.clipboard = null
    const file = path.join(dir, 'shot.png')
    fs.writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    h.files = [file]
    expect(await press('h1', true)).toEqual({ outcome: 'pasted' })
    expect(h.doorPress).toHaveLength(2)
    expect(h.doorPress[1]).toBe(used)
  })

  // Command buttons v1 (ADR-040): a session on another machine has two partner
  // terminals, and the image key reaches neither: a partner is a plain shell,
  // and the picture goes to the assistant's terminal only. Each id is one a
  // press would otherwise send, so a refusal that missed the second partner's
  // id would send the picture.
  it('a press in either partner terminal is refused, and nothing is sent', async () => {
    h.helper = new Set(['h1-partner', 'h1-partner-here'])
    for (const id of ['h1-partner', 'h1-partner-here']) {
      expect(await press(id, true), id).toMatchObject({ outcome: 'not-pasted', reason: 'not-available' })
    }
    expect(h.puts).toEqual([])
    expect(h.door).toEqual([])
  })
})
