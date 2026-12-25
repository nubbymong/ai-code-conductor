// The paste route of a tab through the session helper on a Linux host (plan
// 2.1.3-beta.21, block 5.1, its App bullet; ADR-032 decisions 2, 3, 5 and 9):
// src/main/paste/helper-route.ts, registered into phase 2's paste module by
// its seam (setRemotePasteRoute), against a fake tab (the remote helper's
// remoteTabPaste), fake clipboard reads and writes, and a fake door (the
// session input module's pasteFromClipboard).
//  - Alt+V and Ctrl+V with only a picture: the picture to the tab's machine
//    by file.put (its PNG), then the tab's key through the door: from outside
//    the terminal with the sentence, in it with none. A copied image file
//    (Alt+V only): its picture sent the same way. The host account's rebound
//    key is the one sent; a binding the app cannot send: the picture is sent
//    and the hint asks for Claude Code's own key.
//  - Snap: the picture also stays on this computer's clipboard (Q1), then
//    the same route with Snap's sentence.
//  - The stand-in not ready on the host (the s5 fallback until probe PR1),
//    for a press and for Snap, and a helper tab of the second CLI (Q7: no
//    stand-in, no key): "not available yet", nothing sent, nothing typed,
//    never a path.
//  - An app on macOS or Linux (2.1.3-beta.30, plan step L2.3;
//    until then "not available yet" there, nothing sent): the route takes no
//    system of the app's, so a press and Snap go to the machine as from the
//    app on Windows, and a deps object that still names the app's system (as
//    the IPC layer gave one until beta.30) changes nothing. Red before the
//    change: each case answered "not available yet".
//  - file.put's refusals, each with its own hint; a picture over 20 MiB as a
//    PNG goes as a JPEG; over that too, "too large". The hints of a picture
//    already sent name the session's machine, not this computer's clipboard.
//  - Two pictures into one tab straight after each other: the second is sent
//    only once the first's key is through (the session keeps one current
//    picture); another tab is not held up.
//  - No path anywhere: what the door types is the key and the sentence only;
//    no answer names a file.
//  - Through the paste module: a helper tab's press and Snap reach the route;
//    a tab on the old SSH path is unchanged (Q9: today's fetch request by
//    file name), and the route is not asked.
// Red on e89996bb: no such route. Mutants this must catch: a path typed into
// a helper tab; the picture not sent before the key; Snap's picture not left
// on this computer's clipboard; a tab whose stand-in is not ready sent to, by
// a press or by Snap; an app-platform check put back; a second picture sent
// before the first's key is through.
// Red on 7e068f5e on macOS and Linux only: the saved pictures' paths here
// were Windows-shaped, which the module's basename there does not split, so
// the request named the whole path; they are now built in the shape of the
// OS the test runs on, as main's own saved paths are.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { join, parse } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/session-input', () => ({ pasteFromClipboard: vi.fn(), providerOfSession: () => null, isPasteKeyBytes: () => true }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined }))

const route = await import('../../../src/main/paste/helper-route')
const { PICTURE_ROWS } = await import('../../../src/shared/picture-words')
// The sentences of a tab on another machine (the table's).
const HELPER_TOO_LARGE_NOTE = PICTURE_ROWS['too-large-to-send'].note
const HELPER_NOT_CONNECTED_NOTE = PICTURE_ROWS['not-connected'].note
const HELPER_NOT_SENT_NOTE = PICTURE_ROWS['not-written'].noteThere!
const HELPER_NO_PLACEHOLDER_NOTE = PICTURE_ROWS['no-placeholder'].noteThere!
const HELPER_NO_KEY_NOTE = PICTURE_ROWS['no-key'].noteThere!
const HELPER_BUSY_NOTE = PICTURE_ROWS.busy.noteThere!
const paste = await import('../../../src/main/paste')
const { PASTE_SENTENCE, SNAP_RECTANGLE_SENTENCE, SNAP_WINDOW_SENTENCE } = await import('../../../src/shared/clipboard-paste')
const { HolderError } = await import('../../../src/main/session-helper/connection')
const { PASTE_PICTURE_MAX } = await import('../../../src/main/session-helper/protocol')
import type { NativeImage } from 'electron'
import type { PasteKey } from '../../../src/main/providers/types'

const CTRL_V = '\u0016'
const ESC_V = '\u001bv'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
const JPG = Buffer.from([0xff, 0xd8, 0xff, 9, 9])
const FILE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7])
const picture = (png = PNG, jpg = JPG) => ({ isEmpty: () => png.length === 0, toPNG: () => png, toJPEG: () => jpg }) as unknown as NativeImage
/**
 * The shared screenshots folder, in this OS's own shape (`<drive>\res\screenshots`
 * on Windows, `/res/screenshots` on macOS and Linux): main saves its pictures
 * at paths of the OS it runs on, so the module's basename meets that shape
 * here too.
 */
const SHOTS = join(parse(process.cwd()).root, 'res', 'screenshots')

let tab: { standIn: boolean; key: PasteKey | undefined; pngOnly?: boolean; notAvailable?: string; put: (b: Buffer, k: 'png' | 'jpg') => Promise<{ name: string; sha256: string }> } | null
let puts: Array<{ bytes: Buffer; kind: string }>
let putError: Error | null
let onClipboard: NativeImage | null
let copied: { picture: NativeImage } | { error: 'no-image' | 'too-large' }
let written: NativeImage[]
let door: Array<{ sessionId: string; key: string; sentence: string | null }>
let doorAnswer: { outcome: string }
let order: string[]

beforeEach(() => {
  puts = []
  putError = null
  order = []
  tab = {
    standIn: true,
    key: { bytes: CTRL_V, chord: 'ctrl+v', from: 'default' },
    put: async (bytes, kind) => { order.push('put'); if (putError) throw putError; puts.push({ bytes, kind }); return { name: `paste-${puts.length}.${kind}`, sha256: 'a'.repeat(64) } },
  }
  onClipboard = picture()
  copied = { error: 'no-image' }
  written = []
  door = []
  doorAnswer = { outcome: 'sent' }
})

const deps = (): Parameters<typeof route.helperPasteRoute>[0] => ({
  tab: () => tab,
  readPicture: async () => onClipboard,
  readCopiedImage: async () => copied,
  write: async (p) => { order.push('write'); written.push(p); return 'written' },
  door: async (sessionId, key, sentence) => { order.push('door'); door.push({ sessionId, key, sentence }); return doorAnswer as never },
})
const press = (chord: 'image' | 'text', focused: boolean) => route.helperPasteRoute(deps()).paste('h1', { press: { sessionId: 'h1', chord, focused } })
const snap = (sentence = SNAP_RECTANGLE_SENTENCE) => route.helperPasteRoute(deps()).paste('h1', { snap: { picture: picture(), sentence } })

/** Nothing the door typed is a path, a picture's name or anything but the key and a fixed sentence. */
function noPath(): void {
  for (const d of door) {
    expect([CTRL_V, ESC_V, '\u0007']).toContain(d.key)
    expect([null, PASTE_SENTENCE, SNAP_RECTANGLE_SENTENCE, SNAP_WINDOW_SENTENCE]).toContain(d.sentence)
  }
}

describe('Alt+V and Ctrl+V in a helper tab: the picture by file.put, then the key', () => {
  it('from outside the terminal: the picture\'s PNG sent first, then the tab\'s key with the sentence, and Enter by the door', async () => {
    expect(await press('image', false)).toEqual({ outcome: 'sent' })
    expect(puts).toEqual([{ bytes: PNG, kind: 'png' }])
    expect(door).toEqual([{ sessionId: 'h1', key: CTRL_V, sentence: PASTE_SENTENCE }])
    expect(order).toEqual(['put', 'door'])
    // Alt+V of a picture already on this computer's clipboard writes nothing there.
    expect(written).toEqual([])
    noPath()
  })

  it('in the terminal: the key and nothing more (the user is writing)', async () => {
    doorAnswer = { outcome: 'placeholder' }
    expect(await press('image', true)).toEqual({ outcome: 'pasted' })
    expect(door).toEqual([{ sessionId: 'h1', key: CTRL_V, sentence: null }])
    noPath()
  })

  it('Ctrl+V with only a picture (Q2) takes the same route; with a copied file or nothing, nothing to paste and nothing sent', async () => {
    expect(await press('text', true)).toEqual({ outcome: 'sent' })
    expect(puts).toHaveLength(1)
    onClipboard = null
    copied = { picture: picture(FILE_PNG) }
    expect(await press('text', true)).toEqual({ outcome: 'not-pasted', reason: 'no-picture', note: PICTURE_ROWS['no-picture'].note })
    copied = { error: 'no-image' }
    expect((await press('text', false)).outcome).toBe('not-pasted')
    expect(puts).toHaveLength(1)
    expect(door).toHaveLength(1)
  })

  it('Alt+V with a copied image file: its picture sent the same way; too large or none, the hint says so and nothing is sent', async () => {
    onClipboard = null
    copied = { picture: picture(FILE_PNG) }
    expect(await press('image', false)).toEqual({ outcome: 'sent' })
    expect(puts).toEqual([{ bytes: FILE_PNG, kind: 'png' }])
    copied = { error: 'too-large' }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'too-large', note: PICTURE_ROWS['too-large'].note })
    copied = { error: 'no-image' }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'no-picture', note: PICTURE_ROWS['no-picture'].note })
    expect(puts).toHaveLength(1)
  })

  it('the host account\'s rebound key is the one sent', async () => {
    tab!.key = { bytes: ESC_V, chord: 'alt+v', from: 'keybindings' }
    await press('image', false)
    expect(door[0].key).toBe(ESC_V)
  })

  it('a binding the app cannot send: the picture is sent, no key is typed, and the hint asks for Claude Code\'s own key', async () => {
    tab!.key = { bytes: null, chord: 'ctrl+x ctrl+v', why: 'unexpressible' }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'no-key', note: HELPER_NO_KEY_NOTE })
    expect(puts).toHaveLength(1)
    expect(door).toEqual([])
  })

  it('the door\'s answers: no placeholder in the wait, busy, the sentence not sent, the session gone', async () => {
    const cases = [
      ['no-placeholder', 'no-placeholder', HELPER_NO_PLACEHOLDER_NOTE],
      ['busy', 'busy', HELPER_BUSY_NOTE],
      ['refused-key', 'no-key', HELPER_NO_KEY_NOTE],
      ['sentence-not-sent', 'sentence-not-sent', PICTURE_ROWS['sentence-not-sent'].note],
      ['prompt-on-screen', 'prompt-on-screen', PICTURE_ROWS['prompt-on-screen'].note],
      ['session-gone', 'session-gone', PICTURE_ROWS['session-gone'].note],
    ] as const
    for (const [answer, reason, note] of cases) {
      doorAnswer = { outcome: answer }
      expect(await press('image', false), answer).toEqual({ outcome: 'not-pasted', reason, note })
    }
  })

  it('a hint after a picture was sent, or not sent, never says it is on this computer\'s clipboard (after Alt+V of a copied file it is not)', () => {
    for (const note of [HELPER_NO_PLACEHOLDER_NOTE, HELPER_NO_KEY_NOTE, HELPER_BUSY_NOTE, HELPER_NOT_CONNECTED_NOTE, HELPER_NOT_SENT_NOTE, HELPER_TOO_LARGE_NOTE]) {
      expect(note).not.toMatch(/on the clipboard/)
      expect(note).not.toMatch(/\u2014/)
    }
    expect(HELPER_NO_PLACEHOLDER_NOTE).toMatch(/session's machine/)
    expect(HELPER_NO_KEY_NOTE).toMatch(/session's machine/)
  })
})

describe('Snap into a helper tab', () => {
  it('the picture stays on this computer\'s clipboard (Q1), then goes by file.put, then the key and Snap\'s sentence', async () => {
    expect(await snap()).toEqual({ outcome: 'sent' })
    expect(written).toHaveLength(1)
    expect(puts).toEqual([{ bytes: PNG, kind: 'png' }])
    expect(door).toEqual([{ sessionId: 'h1', key: CTRL_V, sentence: SNAP_RECTANGLE_SENTENCE }])
    expect(order).toEqual(['write', 'put', 'door'])
    await snap(SNAP_WINDOW_SENTENCE)
    expect(door[1].sentence).toBe(SNAP_WINDOW_SENTENCE)
    noPath()
  })

  it('a picture this computer\'s clipboard did not take still goes to the tab', async () => {
    const r = route.helperPasteRoute({ ...deps(), write: async () => 'failed' })
    expect(await r.paste('h1', { snap: { picture: picture(), sentence: SNAP_RECTANGLE_SENTENCE } })).toEqual({ outcome: 'sent' })
    expect(puts).toHaveLength(1)
  })
})

describe('not available yet, never a path', () => {
  it('the stand-in not ready on the host (the s5 fallback until probe PR1): nothing sent, nothing typed, by a press or by Snap', async () => {
    tab!.standIn = false
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
    expect(await press('image', true)).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
    expect(await press('text', true)).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
    // Snap, with a key the tab could send: still nothing to the tab, and Q1 holds.
    expect(await snap()).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
    expect(written).toHaveLength(1)
    expect(puts).toEqual([])
    expect(door).toEqual([])
  })

  it('a helper tab of the second CLI (Q7): its launch has no stand-in and no key, so not available yet; Snap leaves the picture on this computer\'s clipboard only', async () => {
    tab = { standIn: false, key: undefined, put: async () => { throw new Error('nothing is sent to that tab') } }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
    expect(await snap()).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
    expect(written).toHaveLength(1)
    expect(door).toEqual([])
  })

  it('a launch that gave no key: not available yet, nothing sent', async () => {
    tab!.key = undefined
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
    expect(puts).toEqual([])
  })

  // 2.1.3-beta.30 (plan step L2.3): until then a macOS or
  // Linux app's press with a picture, and its Snap, answered "not available
  // yet" and sent nothing. The IPC layer gave the route the app's system for
  // that rule; a deps object that still names one changes nothing now.
  it('an app on macOS or Linux: Alt+V, Ctrl+V with a picture and Snap go to the machine as from the app on Windows, and Snap leaves its picture on this computer\'s clipboard (Q1)', async () => {
    type Deps = Parameters<typeof route.helperPasteRoute>[0]
    for (const p of ['darwin', 'linux'] as const) {
      puts = []
      door = []
      written = []
      onClipboard = picture()
      const r = route.helperPasteRoute({ ...deps(), platform: p } as Deps)
      expect(await r.paste('h1', { press: { sessionId: 'h1', chord: 'image', focused: false } }), p).toEqual({ outcome: 'sent' })
      expect(await r.paste('h1', { press: { sessionId: 'h1', chord: 'text', focused: true } }), p).toEqual({ outcome: 'sent' })
      expect(await r.paste('h1', { snap: { picture: picture(), sentence: SNAP_RECTANGLE_SENTENCE } }), p).toEqual({ outcome: 'sent' })
      expect(puts, p).toEqual([{ bytes: PNG, kind: 'png' }, { bytes: PNG, kind: 'png' }, { bytes: PNG, kind: 'png' }])
      expect(door, p).toEqual([
        { sessionId: 'h1', key: CTRL_V, sentence: PASTE_SENTENCE },
        { sessionId: 'h1', key: CTRL_V, sentence: null },
        { sessionId: 'h1', key: CTRL_V, sentence: SNAP_RECTANGLE_SENTENCE },
      ])
      expect(written, p).toHaveLength(1)
      noPath()
    }
  })

  it('no such tab, or a door that throws: the session is gone', async () => {
    tab = null
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'session-gone', note: PICTURE_ROWS['session-gone'].note })
    tab = { standIn: true, key: { bytes: CTRL_V, chord: 'ctrl+v', from: 'default' }, put: async () => ({ name: 'paste-1.png', sha256: 'a'.repeat(64) }) }
    const r = route.helperPasteRoute({ ...deps(), door: async () => { throw new Error('ports not registered') } })
    expect(await r.paste('h1', { press: { sessionId: 'h1', chord: 'image', focused: false } })).toEqual({ outcome: 'not-pasted', reason: 'session-gone', note: PICTURE_ROWS['session-gone'].note })
  })
})

describe('the picture to the machine: its size and file.put\'s refusals', () => {
  it('over 20 MiB as a PNG: sent as a JPEG; over that too: too large to send, nothing typed', async () => {
    const big = Buffer.alloc(PASTE_PICTURE_MAX + 1, 1)
    onClipboard = picture(big, JPG)
    expect(await press('image', false)).toEqual({ outcome: 'sent' })
    expect(puts).toEqual([{ bytes: JPG, kind: 'jpg' }])
    onClipboard = picture(big, Buffer.alloc(PASTE_PICTURE_MAX + 1, 2))
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'too-large-to-send', note: HELPER_TOO_LARGE_NOTE })
    expect(puts).toHaveLength(1)
    expect(door).toHaveLength(1)
  })

  it('each refusal (but the machine\'s turn taken, which waits: paste-helper-route-picture.test.ts) its own hint, nothing typed after it', async () => {
    const cases: Array<[string, { reason: string; note: string }]> = [
      ['not-connected', { reason: 'not-connected', note: HELPER_NOT_CONNECTED_NOTE }],
      ['unknown-type', { reason: 'not-available', note: PICTURE_ROWS['not-available'].note }],
      ['too-large', { reason: 'too-large-to-send', note: HELPER_TOO_LARGE_NOTE }],
      // `busy` at put is the machine's turn taken: asked again for 10 s, then said (paste-helper-route-picture.test.ts).
      ['io', { reason: 'not-written', note: HELPER_NOT_SENT_NOTE }],
      ['timeout', { reason: 'not-written', note: HELPER_NOT_SENT_NOTE }],
    ]
    for (const [code, want] of cases) {
      putError = new HolderError(code, 'refused')
      expect(await press('image', false), code).toEqual({ outcome: 'not-pasted', ...want })
    }
    putError = new Error('anything else')
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: HELPER_NOT_SENT_NOTE })
    expect(door).toEqual([])
  })

  it('no answer names a file or a path', async () => {
    for (const r of [await press('image', false), await snap()]) {
      expect(JSON.stringify(r)).not.toMatch(/paste-\d|\/|\\|filename/)
    }
  })
})

describe('two pictures into one tab, one straight after the other', () => {
  it('the second is sent only once the first\'s key is through (the session keeps one current picture), and another tab is not held up', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    const r = route.helperPasteRoute({
      ...deps(),
      door: async (sessionId, key, sentence) => {
        order.push(`door ${sessionId}`)
        door.push({ sessionId, key, sentence })
        // The first key's placeholder wait, still going.
        if (door.length === 1) await held
        return { outcome: 'sent' } as never
      },
    })
    const ask = (id: string) => r.paste(id, { press: { sessionId: id, chord: 'image', focused: false } })
    onClipboard = picture(PNG)
    const first = ask('h1')
    onClipboard = picture(FILE_PNG)
    const second = ask('h1')
    await new Promise((d) => setTimeout(d, 30))
    // The first picture's key is still waiting: the second picture is not sent over it.
    expect(puts.map((p) => p.bytes)).toEqual([PNG])
    // Another tab goes through meanwhile.
    expect(await ask('h2')).toEqual({ outcome: 'sent' })
    expect(puts.map((p) => p.bytes)).toEqual([PNG, FILE_PNG])
    release()
    expect(await first).toEqual({ outcome: 'sent' })
    expect(await second).toEqual({ outcome: 'sent' })
    expect(order).toEqual(['put', 'door h1', 'put', 'door h2', 'put', 'door h1'])
    expect(puts.map((p) => p.bytes)).toEqual([PNG, FILE_PNG, FILE_PNG])
    noPath()
  })

  it('a first send that fails, even by throwing out of the route\'s own log, does not stop the next', async () => {
    let fails = 1
    tab = { ...tab!, put: async (bytes, kind) => { order.push('put'); if (fails-- > 0) throw new Error('the link dropped'); puts.push({ bytes, kind }); return { name: 'paste-1.png', sha256: 'a'.repeat(64) } } }
    const r = route.helperPasteRoute({ ...deps(), log: () => { throw new Error('the log is gone') } })
    const ask = () => r.paste('h1', { press: { sessionId: 'h1', chord: 'image', focused: false } })
    const first = ask()
    const second = ask()
    expect((await first).outcome).toBe('not-pasted')
    expect(await second).toEqual({ outcome: 'sent' })
    expect(order).toEqual(['put', 'put', 'door'])
  })
})

describe('through the paste module\'s seam', () => {
  beforeEach(() => {
    paste._resetPasteForTest()
    // The Windows app, which the route serves in this beta: the module names
    // the paste key by its platform (Option+V on a Mac; final read, F-4), so
    // the hint lines below are the Windows ones on every runner.
    paste.setPasteDeps({ platform: 'win32' })
    paste.setRemotePasteRoute(route.helperPasteRoute(deps()))
  })

  it('a helper tab\'s press and Snap reach the route', async () => {
    paste.setPasteDeps({ where: () => 'helper', takeSnap: () => ({ file: join(SHOTS, 'snap-1.jpg'), picture: picture() }) } as never)
    expect(await paste.pasteImageKey({ sessionId: 'h1', chord: 'image', focused: false })).toEqual({ outcome: 'sent' })
    expect(await paste.pasteImageKey({ sessionId: 'h1', chord: 'snap', focused: false, snap: { token: '0123456789abcdef', item: 'window' } })).toEqual({ outcome: 'sent' })
    expect(door.map((d) => d.sentence)).toEqual([PASTE_SENTENCE, SNAP_WINDOW_SENTENCE])
    expect(puts).toHaveLength(2)
    noPath()
  })

})

// 2.1.3-beta.25 plan phase 5 (ADR-032 R4), as kept in 2.1.3-beta.42: a Codex tab on a Linux machine served by a holder kept from before,
// whose CLI reads the picture from the session's data-control socket (a PNG only). The
// chain through the real driver and Codex's composer rule is
// tests/unit/remote-helper/remote-codex-paste.test.ts's.
describe('a helper tab served by a kept holder\'s data-control socket (Codex; a PNG only)', () => {
  it('a picture whose PNG is over the cap is too large there: no JPEG is sent (the socket serves a PNG only), nothing typed', async () => {
    tab = { ...tab!, pngOnly: true }
    onClipboard = picture(Buffer.alloc(PASTE_PICTURE_MAX + 1, 1), JPG)
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'too-large-to-send', note: HELPER_TOO_LARGE_NOTE })
    expect(puts).toEqual([])
    expect(door).toEqual([])
    // One within the cap goes as its PNG, as any tab's.
    onClipboard = picture()
    expect(await press('image', false)).toEqual({ outcome: 'sent' })
    expect(puts).toEqual([{ bytes: PNG, kind: 'png' }])
  })

  it('no placeholder within the door\'s wait: the hint says Codex did not show it in time, plainly; any other tab\'s hint is as before', async () => {
    doorAnswer = { outcome: 'no-placeholder' }
    tab = { ...tab!, pngOnly: true }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: route.HELPER_CODEX_NO_PLACEHOLDER_NOTE })
    expect(route.HELPER_CODEX_NO_PLACEHOLDER_NOTE).toBe('The picture was sent to the session\'s machine, but Codex did not show it within 10 seconds, so nothing more was typed. A command Codex is running may be reading its clipboard there: press Alt+V again once it finishes.')
    tab = { ...tab!, pngOnly: false }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'no-placeholder', note: HELPER_NO_PLACEHOLDER_NOTE })
  })

  it('a paste the door cannot tell of: nothing said, on the data-control tab as on any other (#880)', async () => {
    doorAnswer = { outcome: 'placeholder' }
    tab = { ...tab!, pngOnly: true }
    expect(await press('image', false)).toEqual({ outcome: 'pasted' })
    tab = { ...tab!, pngOnly: false }
    expect(await press('image', false)).toEqual({ outcome: 'pasted' })
  })

  it('a tab that says why image paste is not available there: that line, by a press and by Snap, and nothing sent or typed; with no reason, the paste module\'s own', async () => {
    const why = 'Image paste is not available in this tab: something else is where the socket Codex reads pictures from goes on that machine.'
    tab = { ...tab!, standIn: false, notAvailable: why }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: why })
    expect(await snap()).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: why })
    expect(puts).toEqual([])
    expect(door).toEqual([])
    tab = { ...tab!, notAvailable: undefined }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: PICTURE_ROWS['not-available'].note })
  })
})
