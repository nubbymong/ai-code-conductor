/**
 * [host] Copied files off the clipboard (Unit 5 W1, BUG-8): an image FILE
 * copied in Explorer or Finder is read as a path from `text/uri-list` on
 * Windows and macOS only, and a path that names a pipe, a mailslot or the IPC$
 * share is never offered. The clipboard is faked: nothing real is read.
 *
 * Electron 44: the clipboard is read with clipboard.read() (ClipboardItem[]); a
 * copied file arrives as `text/uri-list` (file:// URIs), the only format read
 * for it (Electron 44 does not offer Windows' FileNameW). The fake below has
 * that shape. (The copy of such a file into the screenshots folder, for the
 * old SSH path's fetch request, went in 2.1.3-beta.40; the paste module only
 * decodes the file where it is.)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { pathToFileURL } from 'url'

const PICKED = process.platform === 'win32' ? 'C:\\Users\\me\\Pictures\\shot.png' : '/Users/me/Pictures/shot.png'
/** A png copied in Explorer from \\localhost\c$ (Windows hands it over as file://localhost/c$/...). */
const ON_LOCALHOST_SHARE = '\\\\localhost\\c$\\Users\\me\\Pictures\\shot.png'

type FakeItem = { types: string[]; getType: (t: string) => Promise<Blob> }
const h = vi.hoisted(() => ({
  items: [] as unknown[],
  readError: null as Error | null,
  reads: 0,
}))

function item(payloads: Record<string, string | Buffer>): FakeItem {
  return {
    types: Object.keys(payloads),
    getType: async (t: string) => {
      if (!(t in payloads)) throw new Error(`type ${t} not present`)
      const v = payloads[t]
      return new Blob([typeof v === 'string' ? v : new Uint8Array(v)])
    },
  }
}

const URI_LIST = 'text/uri-list'
const FILENAMEW = 'electron application/osclipboard;format="FileNameW"'

vi.mock('electron', () => ({
  clipboard: {
    read: async () => {
      h.reads += 1
      if (h.readError) throw h.readError
      return h.items
    },
  },
}))

const { readClipboardFilePaths } = await import('../../../src/main/clipboard-file')
const realPlatform = process.platform
const onPlatform = (p: NodeJS.Platform) => Object.defineProperty(process, 'platform', { value: p, configurable: true })

beforeEach(() => {
  h.items = [item({ [URI_LIST]: `${pathToFileURL(PICKED).href}\r\n` })]
  h.readError = null
  h.reads = 0
})
afterEach(() => { onPlatform(realPlatform) })

// Copied files are read on Windows and macOS only, as before.
describe.runIf(process.platform === 'win32' || process.platform === 'darwin')('readClipboardFilePaths reads what text/uri-list names', () => {
  it('a file named by text/uri-list is its path', async () => {
    expect(await readClipboardFilePaths()).toEqual([PICKED])
  })

  it('a clipboard read that fails is no file, and never an error into the paste path', async () => {
    h.readError = new Error('clipboard busy')
    await expect(readClipboardFilePaths()).resolves.toEqual([])
  })

  it('a clipboard with no copied file (text only) is no file', async () => {
    h.items = [item({ 'text/plain': PICKED })]
    expect(await readClipboardFilePaths()).toEqual([])
  })
})

describe.runIf(process.platform === 'win32')('Windows: shares, pipes and the device namespaces', () => {
  it('a png copied from \\\\localhost\\c$ (file://localhost/c$/...) is that share path', async () => {
    h.items = [item({ [URI_LIST]: 'file://localhost/c$/Users/me/Pictures/shot.png\r\n' })]
    expect(await readClipboardFilePaths()).toEqual([ON_LOCALHOST_SHARE])
  })

  it('Windows FileNameW alone is not read: Electron 44 never offers it, and Explorer copies arrive as text/uri-list', async () => {
    h.items = [item({ [FILENAMEW]: Buffer.from(`${PICKED}\0`, 'ucs2') })]
    expect(await readClipboardFilePaths()).toEqual([])
  })

  it('a text/uri-list naming a pipe (file://./pipe/...) is never offered', async () => {
    h.items = [item({ [URI_LIST]: 'file://./pipe/shot.png\r\n' })]
    expect(await readClipboardFilePaths()).toEqual([])
  })

  it('a text/uri-list naming the pipe, mailslot or IPC$ share of this or any computer is never offered', async () => {
    for (const u of ['file://127.0.0.1/pipe/shot.png', 'file://localhost/pipe/shot.png', 'file://localhost/PIPE/shot.png',
      'file://server/mailslot/shot.png', 'file://localhost/IPC$/shot.png', 'file://127.0.0.1/pipe./shot.png',
      // PIPE and MAILSLOT once in upper case, as Windows compares share names: a dotless i, a long s
      'file://localhost/p%C4%B1pe/shot.png', 'file://127.0.0.1/ma%C4%B1lslot/shot.png', 'file://server/mail%C5%BFlot/shot.png', 'file://localhost/%C4%B1pc$/shot.png']) {
      h.items = [item({ [URI_LIST]: `${u}\r\n` })]
      expect(await readClipboardFilePaths(), u).toEqual([])
    }
  })
})

describe('copied files are read on Windows and macOS only, as before', () => {
  it('Linux: no clipboard read at all, and no file', async () => {
    onPlatform('linux')
    expect(await readClipboardFilePaths()).toEqual([])
    expect(h.reads).toBe(0)
  })
})
