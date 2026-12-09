// Snap's token for its kept picture (ADR-032; plan 2.1.3-beta.21 phase 2,
// 2.1.5; src/main/screenshot-capture.ts keepSnapForPaste and
// takeSnapForPaste). The capture answers the renderer a token, never the
// picture's path; the renderer hands it back on the paste channel. The token
// is random and names no path; it names its picture once; an unknown or used
// token, or one past its time, names nothing; the picture is the bitmap the
// capture kept in memory (since 2.1.3-beta.32, planning #554, there is no
// file to read it back from: a picture no longer kept names nothing). The
// token is bound to the session its capture named (review round 1, R1-2):
// taken for another session it names nothing, and it is used up.
// Red on 0c54a1c6: no such token (the capture answered the path). Red on
// 0fce95b6 (R1-2): a token taken for another session named its picture.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ fromPath: [] as string[] }))
vi.mock('electron', () => ({
  BrowserWindow: class {},
  desktopCapturer: { getSources: async () => [] },
  dialog: { showMessageBox: async () => ({ response: 1 }) },
  ipcMain: { removeAllListeners: () => {} },
  nativeImage: {
    createFromBuffer: () => ({ isEmpty: () => true }),
    createFromPath: (p: string) => { h.fromPath.push(p); return { isEmpty: () => false, from: p } },
  },
  shell: { openExternal: async () => {} },
  systemPreferences: { getMediaAccessStatus: () => 'granted' },
}))
vi.mock('../../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { keepSnapForPaste, takeSnapForPaste, keepSnapPicture, takeSnapPicture, SNAP_TOKEN_MS } = await import('../../../../src/main/screenshot-capture')
const SESSION = 'tab-1'

/** A picture as Snap keeps it: a bitmap in memory. */
const picture = (name: string, empty = false) => ({ isEmpty: () => empty, name }) as unknown as Electron.NativeImage

beforeEach(() => { h.fromPath = [] })
afterEach(() => { vi.useRealTimers() })

describe('Snap\'s token for its kept picture', () => {
  it('is random, names no path, and names its picture once', () => {
    const pic = picture('one')
    const a = keepSnapForPaste(keepSnapPicture(pic), SESSION)
    const pic2 = picture('two')
    const b = keepSnapForPaste(keepSnapPicture(pic2), SESSION)
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(a).not.toBe(b)
    expect(a).not.toContain('screenshot')
    expect(takeSnapForPaste(a, SESSION)?.picture).toBe(pic)
    expect(takeSnapForPaste(a, SESSION)).toBeNull()
    expect(takeSnapForPaste(b, SESSION)?.picture).toBe(pic2)
    expect(h.fromPath).toEqual([])
  })

  it('an unknown token, or one that is not a string, names nothing', () => {
    expect(takeSnapForPaste('0'.repeat(32), SESSION)).toBeNull()
    expect(takeSnapForPaste(42 as never, SESSION)).toBeNull()
    expect(h.fromPath).toEqual([])
  })

  it('a token taken for another session names nothing, and is used up', () => {
    const t = keepSnapForPaste(keepSnapPicture(picture('x')), SESSION)
    expect(takeSnapForPaste(t, 'tab-2')).toBeNull()
    expect(takeSnapForPaste(t, SESSION)).toBeNull()
    expect(takeSnapForPaste(keepSnapForPaste(keepSnapPicture(picture('y')), SESSION), 42 as never)).toBeNull()
    expect(h.fromPath).toEqual([])
  })

  it('a token past its time names nothing', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000_000)
    const t = keepSnapForPaste(keepSnapPicture(picture('late')), SESSION)
    vi.setSystemTime(1_000_000 + SNAP_TOKEN_MS + 1)
    expect(takeSnapForPaste(t, SESSION)).toBeNull()
  })

  it('a picture no longer kept, an empty one, or a key that names none, names nothing: there is no file to read back', () => {
    const key = keepSnapPicture(picture('taken'))
    const t = keepSnapForPaste(key, SESSION)
    expect(takeSnapPicture(key)).not.toBeNull()
    expect(takeSnapForPaste(t, SESSION)).toBeNull()
    expect(takeSnapForPaste(keepSnapForPaste(keepSnapPicture(picture('empty', true)), SESSION), SESSION)).toBeNull()
    expect(takeSnapForPaste(keepSnapForPaste('C:/res/screenshots/screenshot-1.jpg', SESSION), SESSION)).toBeNull()
    expect(h.fromPath).toEqual([])
  })

  it('keeps the last four pictures only', () => {
    const keys = [1, 2, 3, 4, 5].map((n) => keepSnapPicture(picture(`p${n}`)))
    expect(takeSnapPicture(keys[0])).toBeNull()
    for (const k of keys.slice(1)) expect(takeSnapPicture(k)).not.toBeNull()
  })
})
