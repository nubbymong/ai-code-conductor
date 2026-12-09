// The paste module (ADR-032, row 8; plan 2.1.3-beta.21 phase 2, 2.1.1):
// src/main/paste pasteImageKey and pasteSnapPicture, against fake reads,
// writes and a fake door.
//  - A picture already on the clipboard: nothing written; the CLI's key from
//    its table, to the door; a press from outside the terminal with the
//    sentence, one in the terminal with none.
//  - A copied image file: written as a picture for Claude Code, never for
//    Codex on Windows (it reads copied files itself); too large, or one that
//    does not decode: nothing, and the hint says so. One this computer's
//    clipboard did not take: no key, and the hint says it was not written.
//  - The text chord (Ctrl+V with no text): only a picture pastes; a copied
//    file or nothing answers no picture.
//  - A tab on the old SSH path: a press from outside the terminal saves the
//    picture and answers the fetch request by its file name, never its path;
//    a press in the terminal takes nothing.
//  - A helper tab before phase 5's route: the same request from outside the
//    terminal, "not available yet" in it, nothing to paste for the text
//    chord; with the route registered, the route.
//  - Snap: the picture onto the clipboard for every kind of session (Q1),
//    then the key and the sentence on this computer, the request by file
//    name elsewhere; a picture the clipboard did not take, nothing pasted.
//    No path in any answer or door call, on Rectangle's and Window's
//    sentences alike. Since 2.1.3-beta.32 (planning #554, plan L2.1, L2.2)
//    the picture comes from memory: a Snap to a tab on this computer, or to
//    a helper tab through its route, writes no file; one to a tab on the old
//    SSH path writes the one fetch file it asks for (saveFetchPicture), and
//    a fetch file that cannot be written pastes nothing.
//  - Snap's token is taken for the press's own session (review round 1,
//    R1-2).
//  - The session's account config folder (its profile's `.claude` folder,
//    as the IPC layer works it out: paste-keybindings-folder.test.ts)
//    reaches the table. With none, this computer's own config folder is read, and
//    here that is a scratch folder of this file's own (CLAUDE_CONFIG_DIR
//    pointed at it before every test), never the real one: red with that
//    line removed (the default ESC v, not the scratch folder's Ctrl+G).
//  - The log line says what the clipboard held, a picture or a copied image
//    file (aicc_planning#465: the Codex line said a picture for a copied
//    file; red on 82c146fd, whose line named neither).
//  (The path route behind the test switch, and its cases here, went in
//  2.1.3-beta.22: ADR-032, aicc_planning#459; path-route-deleted.test.ts
//  holds that it stays gone.)
// Red on 0c54a1c6: no such module. Mutants this must catch: a write when the
// clipboard already holds a picture; the copied-file rule ignored; the path
// fallback restored (a path handed to the door). Red on 0fce95b6: the token
// was taken for no session (R1-2). (R1-3's line for a copied file on a
// machine whose writer was not yet built went, with Snap's, once phase 3
// gave every OS its writer: review round 1, N4.) Red on 713c585f: the door's
// `prompt-on-screen` (a prompt up before the sentence was sent) had no hint
// line of its own, so it was told to press Enter (review round 2, R2-1).
// Red on e89996bb on macOS and Linux only: the saved files' paths here were
// Windows-shaped, and the module's basename there does not split a
// backslash, so the request named the whole path; they are now built in the
// shape of the OS the test runs on, as main's own saved paths are. The
// session's account folder is built the same way since the audit after
// 7e068f5e: the table joins it to its keybindings file, and on macOS and
// Linux a joined Windows-shaped folder is a relative path, not the folder.
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/session-input', () => ({ pasteFromClipboard: vi.fn(), providerOfSession: () => null }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => undefined }))

const paste = await import('../../../src/main/paste')
const { CLAUDE_CLIPBOARD_PASTE } = await import('../../../src/main/providers/claude/clipboard-paste')
const { CODEX_CLIPBOARD_PASTE } = await import('../../../src/main/providers/codex/clipboard-paste')
const { PASTE_SENTENCE, PASTE_NOTES, SNAP_RECTANGLE_SENTENCE, SNAP_WINDOW_SENTENCE, imagePasteKeyName } = await import('../../../src/shared/clipboard-paste')
const { logInfo } = await import('../../../src/main/debug-logger')
import type { NativeImage } from 'electron'
import type { PasteSessionWhere } from '../../../src/main/paste'

const picture = (empty = false) => ({ isEmpty: () => empty, toPNG: () => Buffer.from([0x89, 0x50]) }) as unknown as NativeImage
const FILE = 'C:\\Users\\me\\Pictures\\shot.png'
/**
 * The shared screenshots folder, in this OS's own shape (`<drive>\res\screenshots`
 * on Windows, `/res/screenshots` on macOS and Linux): main saves its pictures
 * at paths of the OS it runs on, so the module's basename meets that shape
 * here too.
 */
const SHOTS = join(parse(process.cwd()).root, 'res', 'screenshots')
/** A session's account config folder, in this OS's own shape, as main's profile folders are. */
const ACCOUNT_DIR = join(parse(process.cwd()).root, 'acct', 'one', '.claude')
/**
 * This computer's own Claude Code config folder, for a session with no
 * account folder (accountDir null: claudeConfigDirOf reads CLAUDE_CONFIG_DIR,
 * else ~/.claude): a scratch folder of this file's own in the worker's temp
 * folder, which CLAUDE_CONFIG_DIR names before every test and which holds no
 * keybindings file unless a test writes one. So those tests never read this
 * computer's real config folder, nor a keybindings file another test file
 * left in the worker's shared home.
 */
const OWN_CONFIG = mkdtempSync(join(tmpdir(), 'paste-module-claude-'))
let configBefore: string | undefined
const ESC_V = '\u001bv'

let where: PasteSessionWhere | null
let provider: 'claude' | 'codex' | null
let onClipboard: NativeImage | null
let files: string[]
let sizes: Record<string, number>
let decoded: NativeImage | null
let written: NativeImage[]
let writeResult: 'written' | 'failed'
let door: Array<{ sessionId: string; key: string; sentence: string | null }>
let doorAnswer: { outcome: string }
let saves: number
let saved: { path: string } | { error: 'no-image' | 'too-large' }
/** The fetch files a Snap asked main to write (2.1.3-beta.32), and whether the write fails. */
let fetchSaves: NativeImage[]
let fetchThrows: boolean
const FETCH_FILE = () => join(SHOTS, 'screenshot-1700000000000-abcd1234-temp.jpg')
/** The OS the module reads (a spread copies values, so it is set through setPasteDeps). */
const setPlatform = (p: NodeJS.Platform) => { paste.setPasteDeps({ platform: p }) }
let keyCtx: Array<{ platform: NodeJS.Platform; accountDir: string | null }>
let accountDir: string | null

beforeEach(() => {
  paste._resetPasteForTest()
  where = 'local'
  provider = 'claude'
  onClipboard = picture()
  files = []
  sizes = {}
  decoded = picture()
  written = []
  writeResult = 'written'
  door = []
  doorAnswer = { outcome: 'sent' }
  saves = 0
  saved = { path: join(SHOTS, 'clipboard-1-abcd.jpg') }
  keyCtx = []
  accountDir = null
  configBefore = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = OWN_CONFIG
  rmSync(join(OWN_CONFIG, 'keybindings.json'), { force: true })
  snaps.clear()
  snapTakes = []
  fetchSaves = []
  fetchThrows = false
  // The Linux clipboard tool check reads this computer's PATH; it has its
  // own test (paste-linux-clipboard-tool.test.ts), so it is answered here.
  const spy = (rule: typeof CLAUDE_CLIPBOARD_PASTE) => ({ ...rule, clipboardToolMissing: () => false, key: (ctx: { platform: NodeJS.Platform; accountDir: string | null }) => { keyCtx.push(ctx); return rule.key(ctx) } })
  paste.setPasteDeps({
    platform: 'win32',
    where: () => where,
    provider: () => provider,
    rule: (id) => (id === 'claude' ? spy(CLAUDE_CLIPBOARD_PASTE) : id === 'codex' ? spy(CODEX_CLIPBOARD_PASTE) : undefined),
    accountDir: () => accountDir,
    readPicture: async () => onClipboard,
    readFiles: async () => files,
    fileSize: (p) => sizes[p] ?? null,
    decodeFile: () => decoded,
    write: async (pic) => { written.push(pic); return writeResult },
    savePicture: async () => { saves++; return saved },
    door: async (sessionId, key, sentence) => { door.push({ sessionId, key, sentence }); return doorAnswer as never },
    takeSnap: (token: string, sessionId: string) => { snapTakes.push(sessionId); const k = snaps.get(token) ?? null; snaps.delete(token); return k },
    saveFetchPicture: (pic: NativeImage) => { if (fetchThrows) throw new Error('ENOSPC'); fetchSaves.push(pic); return FETCH_FILE() },
  } as never)
})

afterEach(() => {
  if (configBefore === undefined) delete process.env.CLAUDE_CONFIG_DIR
  else process.env.CLAUDE_CONFIG_DIR = configBefore
})

afterAll(() => {
  rmSync(OWN_CONFIG, { recursive: true, force: true })
})

/** Snap tokens main keeps (screenshot-capture's, faked): one-shot. */
const snaps = new Map<string, { picture: NativeImage }>()
/** The session each token was taken for (R1-2: the token is bound to it). */
let snapTakes: string[] = []
const SNAP_TOKEN = '0123456789abcdef0123456789abcdef'

const press = (chord: 'image' | 'text', focused: boolean) => paste.pasteImageKey({ sessionId: 's1', chord, focused })

describe('a Claude Code or Codex session on this computer', () => {
  it('a picture already on the clipboard: nothing written, the CLI\'s own key to the door; from outside the terminal with the sentence', async () => {
    expect(await press('image', false)).toEqual({ outcome: 'sent' })
    expect(written).toEqual([])
    expect(door).toEqual([{ sessionId: 's1', key: ESC_V, sentence: PASTE_SENTENCE }])
  })

  it('a press in the terminal: the key with no sentence, and the door\'s placeholder answer is "pasted"', async () => {
    doorAnswer = { outcome: 'placeholder' }
    expect(await press('image', true)).toEqual({ outcome: 'pasted' })
    expect(door).toEqual([{ sessionId: 's1', key: ESC_V, sentence: null }])
  })

  it('the key is each CLI\'s own, per OS', async () => {
    setPlatform('linux')
    await press('image', true)
    provider = 'codex'
    setPlatform('win32')
    await press('image', true)
    expect(door.map((d) => d.key)).toEqual(['\u0016', ESC_V])
  })

  it('a copied image file for Claude Code: its picture written, then the key', async () => {
    onClipboard = null
    files = [FILE]
    sizes = { [FILE]: 1000 }
    expect(await press('image', false)).toEqual({ outcome: 'sent' })
    expect(written).toEqual([decoded])
    expect(door).toHaveLength(1)
  })

  it('a copied image file for Codex on Windows and macOS: nothing written, Codex reads it itself', async () => {
    for (const p of ['win32', 'darwin'] as const) {
      setPlatform(p)
      provider = 'codex'
      onClipboard = null
      files = [FILE]
      sizes = { [FILE]: 1000 }
      written = []
      door = []
      await press('image', false)
      expect(written, p).toEqual([])
      expect(door, p).toHaveLength(1)
    }
  })

  it('the log line says what the clipboard held: a picture, or a copied image file that Codex reads as it is (aicc_planning#465)', async () => {
    vi.mocked(logInfo).mockClear()
    await press('image', false)
    provider = 'codex'
    onClipboard = null
    files = [FILE]
    sizes = { [FILE]: 1000 }
    await press('image', true)
    const lines = vi.mocked(logInfo).mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith('[paste] s1:'))
    expect(lines).toEqual([
      '[paste] s1: the image paste key from outside the terminal, with a picture on the clipboard: sent',
      '[paste] s1: the image paste key in the terminal, with a copied image file on the clipboard: sent',
    ])
  })

  it('a copied image file for Claude Code that this computer\'s clipboard did not take: no key, and the hint says it was not written', async () => {
    setPlatform('darwin')
    onClipboard = null
    files = [FILE]
    sizes = { [FILE]: 1000 }
    writeResult = 'failed'
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: PASTE_NOTES['not-written'] })
    expect(door).toEqual([])
  })

  it('a copied file too large, one that does not decode, or nothing: no key, and the hint', async () => {
    onClipboard = null
    files = [FILE]
    sizes = { [FILE]: 11 * 1024 * 1024 }
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'too-large', note: PASTE_NOTES['too-large'] })
    sizes = { [FILE]: 1000 }
    decoded = null
    expect(await press('image', false)).toMatchObject({ outcome: 'not-pasted', reason: 'no-picture' })
    files = []
    expect(await press('image', false)).toMatchObject({ outcome: 'not-pasted', reason: 'no-picture' })
    expect(door).toEqual([])
    expect(written).toEqual([])
  })

  it('the text chord: a picture pastes; a copied file or nothing is no picture (the renderer says nothing to paste)', async () => {
    doorAnswer = { outcome: 'placeholder' }
    expect(await press('text', true)).toEqual({ outcome: 'pasted' })
    onClipboard = null
    files = [FILE]
    sizes = { [FILE]: 1000 }
    expect(await press('text', true)).toMatchObject({ outcome: 'not-pasted', reason: 'no-picture' })
    expect(door).toHaveLength(1)
    expect(written).toEqual([])
  })

  it('the door\'s answers as the hint\'s words', async () => {
    for (const [outcome, reason] of [['no-placeholder', 'no-placeholder'], ['busy', 'busy'], ['sentence-not-sent', 'sentence-not-sent'], ['prompt-on-screen', 'prompt-on-screen'], ['session-gone', 'session-gone'], ['refused-key', 'no-key'], ['not-taken', 'not-available'], ['no-screen', 'not-available']] as const) {
      doorAnswer = { outcome }
      expect(await press('image', false), outcome).toEqual({ outcome: 'not-pasted', reason, note: PASTE_NOTES[reason] })
    }
  })

  it('review round 2 (R2-1): a prompt up before the sentence was sent asks for no Enter (it would answer the prompt) and no second paste', () => {
    expect(PASTE_NOTES['prompt-on-screen']).toBeTruthy()
    expect(PASTE_NOTES['prompt-on-screen']).not.toMatch(/enter/i)
    expect(PASTE_NOTES['prompt-on-screen']).not.toMatch(/Alt\+V/)
  })

  it('an account binding the table cannot send: no key, nothing typed, the hint for Claude Code\'s own key', async () => {
    const rule = { ...CLAUDE_CLIPBOARD_PASTE, key: () => ({ bytes: null, chord: 'cmd+i', why: 'unexpressible' as const }) }
    paste.setPasteDeps({ rule: () => rule })
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'no-key', note: PASTE_NOTES['no-key'] })
    expect(door).toEqual([])
  })

  it('the session\'s account folder (the profile it spawned under) reaches the table; none is this computer\'s own sign-in', async () => {
    await press('image', true)
    accountDir = ACCOUNT_DIR
    await press('image', true)
    expect(keyCtx).toEqual([{ platform: 'win32', accountDir: null }, { platform: 'win32', accountDir: ACCOUNT_DIR }])
  })

  it('no account folder: this computer\'s own config folder (CLAUDE_CONFIG_DIR) is read, here the test\'s scratch one, and its rebinding is the key sent', async () => {
    writeFileSync(join(OWN_CONFIG, 'keybindings.json'), JSON.stringify({ bindings: [{ context: 'Chat', bindings: { 'ctrl+g': 'chat:imagePaste' } }] }))
    await press('image', true)
    expect(door).toEqual([{ sessionId: 's1', key: '\u0007', sentence: null }])
  })

  it('a plain shell (no provider) or a provider with no table: not available, nothing read or typed', async () => {
    provider = null
    expect(await press('image', false)).toMatchObject({ outcome: 'not-pasted', reason: 'not-available' })
    expect(door).toEqual([])
  })

  it('a malformed press, or no session: nothing', async () => {
    expect(await paste.pasteImageKey({ sessionId: '', chord: 'image', focused: false })).toMatchObject({ reason: 'session-gone' })
    expect(await paste.pasteImageKey({ sessionId: 's1', chord: 'other', focused: false } as never)).toMatchObject({ reason: 'session-gone' })
    expect(await paste.pasteImageKey({ sessionId: 's1', chord: 'image' } as never)).toMatchObject({ reason: 'session-gone' })
    where = null
    expect(await press('image', false)).toMatchObject({ reason: 'session-gone' })
    expect(door).toEqual([])
  })
})

describe('a tab on the old SSH path (Q9), and a helper tab before phase 5\'s route', () => {
  it('old SSH path, from outside the terminal: the picture saved and the request by file name, never its path', async () => {
    where = 'ssh'
    const r = await press('image', false)
    expect(r).toEqual({ outcome: 'fetch', filename: 'clipboard-1-abcd.jpg' })
    expect(saves).toBe(1)
    expect(JSON.stringify(r)).not.toMatch(/\\\\|res/)
    expect(door).toEqual([])
  })

  it('old SSH path, a press in the terminal, or the text chord: nothing taken, nothing saved', async () => {
    where = 'ssh'
    expect(await press('image', true)).toMatchObject({ reason: 'no-picture' })
    expect(await press('text', true)).toMatchObject({ reason: 'no-picture' })
    expect(saves).toBe(0)
  })

  it('old SSH path, nothing to save: the hint', async () => {
    where = 'ssh'
    saved = { error: 'too-large' }
    expect(await press('image', false)).toMatchObject({ outcome: 'not-pasted', reason: 'too-large' })
  })

  it('a helper tab with no remote route: the request from outside the terminal, "not available yet" in it, nothing to paste for the text chord', async () => {
    where = 'helper'
    expect(await press('image', false)).toEqual({ outcome: 'fetch', filename: 'clipboard-1-abcd.jpg' })
    expect(await press('image', true)).toMatchObject({ reason: 'not-available' })
    expect(await press('text', true)).toMatchObject({ reason: 'no-picture' })
    expect(door).toEqual([])
  })

  it('a helper tab with the remote route registered (phase 5): the route takes the press, and Snap', async () => {
    where = 'helper'
    const route = { paste: vi.fn(async () => ({ outcome: 'sent' as const })) }
    paste.setRemotePasteRoute(route)
    expect(await press('image', true)).toEqual({ outcome: 'sent' })
    expect(route.paste).toHaveBeenCalledWith('s1', { press: { sessionId: 's1', chord: 'image', focused: true } })
    const pic = picture()
    await paste.pasteSnapPicture('s1', pic, SNAP_RECTANGLE_SENTENCE)
    expect(route.paste).toHaveBeenLastCalledWith('s1', { snap: { picture: pic, sentence: SNAP_RECTANGLE_SENTENCE } })
    expect(saves).toBe(0)
    // 2.1.3-beta.32 (L2.1): a Snap to a helper tab writes no file.
    expect(fetchSaves).toEqual([])
  })
})

describe('Snap\'s picture (2.1.5)', () => {
  it('on this computer: the picture onto the clipboard, then the key and the sentence, on Rectangle and Window alike; no path anywhere', async () => {
    for (const sentence of [SNAP_RECTANGLE_SENTENCE, SNAP_WINDOW_SENTENCE]) {
      door = []
      written = []
      const pic = picture()
      const r = await paste.pasteSnapPicture('s1', pic, sentence)
      expect(r).toEqual({ outcome: 'sent' })
      expect(written).toEqual([pic])
      // 2.1.3-beta.32 (L2.1): a Snap to a tab on this computer writes no file.
      expect(fetchSaves).toEqual([])
      expect(door).toEqual([{ sessionId: 's1', key: ESC_V, sentence }])
      expect(JSON.stringify({ r, door })).not.toContain('screenshot-2026')
    }
  })

  it('a tab on the old SSH path or a helper tab with no route: the picture still onto this computer\'s clipboard (Q1), one fetch file written, and the request by its name', async () => {
    for (const w of ['ssh', 'helper'] as const) {
      where = w
      written = []
      fetchSaves = []
      const pic = picture()
      expect(await paste.pasteSnapPicture('s1', pic, SNAP_RECTANGLE_SENTENCE), w).toEqual({ outcome: 'fetch', filename: 'screenshot-1700000000000-abcd1234-temp.jpg' })
      expect(written, w).toHaveLength(1)
      expect(fetchSaves, w).toEqual([pic])
    }
    expect(door).toEqual([])
  })

  it('a fetch file that cannot be written: nothing to paste, and no request', async () => {
    where = 'ssh'
    fetchThrows = true
    expect(await paste.pasteSnapPicture('s1', picture(), SNAP_RECTANGLE_SENTENCE)).toMatchObject({ outcome: 'not-pasted', reason: 'no-picture' })
    expect(door).toEqual([])
  })

  it('a picture this computer\'s clipboard did not take: nothing pasted, and the hint says it was not written', async () => {
    writeResult = 'failed'
    expect(await paste.pasteSnapPicture('s1', picture(), SNAP_RECTANGLE_SENTENCE)).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: PASTE_NOTES['not-written'] })
    expect(door).toEqual([])
  })
})

describe('Snap\'s press on the paste channel, by the token its capture answered (2.1.5)', () => {
  it('the token\'s picture onto the clipboard, then the key and the item\'s own sentence; the token is one-shot', async () => {
    const pic = picture()
    snaps.set(SNAP_TOKEN, { picture: pic })
    const r = await paste.pasteImageKey({ sessionId: 's1', chord: 'snap', focused: false, snap: { token: SNAP_TOKEN, item: 'window' } })
    expect(r).toEqual({ outcome: 'sent' })
    expect(written).toEqual([pic])
    expect(door).toEqual([{ sessionId: 's1', key: ESC_V, sentence: SNAP_WINDOW_SENTENCE }])
    expect(await paste.pasteImageKey({ sessionId: 's1', chord: 'snap', focused: false, snap: { token: SNAP_TOKEN, item: 'window' } })).toMatchObject({ reason: 'no-picture' })
    expect(door).toHaveLength(1)
    // Review round 1 (R1-2): the token is taken for the press's own session.
    expect(snapTakes).toEqual(['s1', 's1'])
  })

  it('Rectangle\'s sentence for a rectangle; an unknown token pastes nothing', async () => {
    snaps.set(SNAP_TOKEN, { picture: picture() })
    await paste.pasteImageKey({ sessionId: 's1', chord: 'snap', focused: false, snap: { token: SNAP_TOKEN, item: 'rectangle' } })
    expect(door[0].sentence).toBe(SNAP_RECTANGLE_SENTENCE)
    expect(await paste.pasteImageKey({ sessionId: 's1', chord: 'snap', focused: false, snap: { token: 'f'.repeat(32), item: 'rectangle' } })).toMatchObject({ reason: 'no-picture' })
    expect(door).toHaveLength(1)
  })

  it('a malformed Snap press (no token, a token that is not one, another item, focused, or a token on another chord) is refused', async () => {
    snaps.set(SNAP_TOKEN, { picture: picture() })
    for (const bad of [
      { sessionId: 's1', chord: 'snap', focused: false },
      { sessionId: 's1', chord: 'snap', focused: false, snap: { token: 'C:\\res\\x.jpg', item: 'rectangle' } },
      { sessionId: 's1', chord: 'snap', focused: false, snap: { token: SNAP_TOKEN, item: 'screen' } },
      { sessionId: 's1', chord: 'snap', focused: true, snap: { token: SNAP_TOKEN, item: 'rectangle' } },
      { sessionId: 's1', chord: 'image', focused: false, snap: { token: SNAP_TOKEN, item: 'rectangle' } },
    ]) {
      expect(await paste.pasteImageKey(bad as never), JSON.stringify(bad)).toMatchObject({ reason: 'session-gone' })
    }
    expect(door).toEqual([])
    expect(snaps.has(SNAP_TOKEN)).toBe(true)
  })
})

// 2.1.3-beta.21 final read (F-4): on a Mac, which phase 3 serves, the image
// paste key is Option+V, as the changelog and the Feature Guide say; the
// paste hint named Alt+V there. The paste module now names the key as this
// computer's keyboard does, for its own lines and for the helper route's,
// which reach the renderer through it. Red on da020bd2: every line said
// Alt+V on macOS. Mutants this must catch: the darwin spelling dropped; it
// given to Windows or Linux; the helper route's lines left out.
describe('the paste hint names the image paste key by platform (final read, F-4)', () => {
  const ALT = {
    'no-picture': 'No image in clipboard: copy an image or an image file, then press Alt+V.',
    'no-placeholder': 'The picture is on the clipboard, but the session did not show it. Press Alt+V in the session to paste it.',
    busy: 'The session was busy, so nothing was pasted. The picture is on the clipboard: press Alt+V in the session.',
    'no-clipboard-tool': 'The picture is on the clipboard, but Claude Code cannot read it here: on Linux it reads the clipboard with xclip (X11) or wl-paste (Wayland), and the one this desktop needs is not installed. Install xclip (on Wayland, wl-clipboard), then press Alt+V in the session.',
  } as const
  const OPTION = {
    'no-picture': 'No image in clipboard: copy an image or an image file, then press Option+V.',
    'no-placeholder': 'The picture is on the clipboard, but the session did not show it. Press Option+V in the session to paste it.',
    busy: 'The session was busy, so nothing was pasted. The picture is on the clipboard: press Option+V in the session.',
    'no-clipboard-tool': 'The picture is on the clipboard, but Claude Code cannot read it here: on Linux it reads the clipboard with xclip (X11) or wl-paste (Wayland), and the one this desktop needs is not installed. Install xclip (on Wayland, wl-clipboard), then press Option+V in the session.',
  } as const

  /** The module's answer for each of the four lines that name the key. */
  async function linesOn(p: NodeJS.Platform): Promise<Record<keyof typeof ALT, unknown>> {
    setPlatform(p)
    paste.setPasteDeps({ rule: () => ({ ...CLAUDE_CLIPBOARD_PASTE, clipboardToolMissing: () => false }) })
    onClipboard = null
    files = []
    const noPicture = await press('image', false)
    onClipboard = picture()
    doorAnswer = { outcome: 'no-placeholder' }
    const noPlaceholder = await press('image', false)
    doorAnswer = { outcome: 'busy' }
    const busy = await press('image', false)
    paste.setPasteDeps({ rule: () => ({ ...CLAUDE_CLIPBOARD_PASTE, clipboardToolMissing: () => true }) })
    const noTool = await press('image', false)
    return { 'no-picture': noPicture, 'no-placeholder': noPlaceholder, busy, 'no-clipboard-tool': noTool }
  }

  it('PASTE_NOTES is the Windows and Linux spelling, and only these four lines name the key', () => {
    for (const [reason, line] of Object.entries(ALT)) expect(PASTE_NOTES[reason as keyof typeof ALT], reason).toBe(line)
    expect(Object.keys(PASTE_NOTES).filter((r) => /Alt\+V/.test(PASTE_NOTES[r as keyof typeof PASTE_NOTES])).sort()).toEqual(Object.keys(ALT).sort())
  })

  it('macOS: Option+V, never Alt+V', async () => {
    const got = await linesOn('darwin')
    for (const [reason, line] of Object.entries(OPTION)) expect(got[reason as keyof typeof OPTION], reason).toEqual({ outcome: 'not-pasted', reason, note: line })
    expect(JSON.stringify(got)).not.toContain('Alt+V')
  })

  it('Windows and Linux: Alt+V, as before', async () => {
    for (const p of ['win32', 'linux'] as const) {
      const got = await linesOn(p)
      for (const [reason, line] of Object.entries(ALT)) expect(got[reason as keyof typeof ALT], `${p} ${reason}`).toEqual({ outcome: 'not-pasted', reason, note: line })
      expect(JSON.stringify(got), p).not.toContain('Option+V')
    }
  })

  it('a helper tab\'s lines, from the route, the same way', async () => {
    where = 'helper'
    const routeNote = 'The session was busy, so nothing was pasted. Press Alt+V in the session to try again.'
    paste.setRemotePasteRoute({ paste: vi.fn(async () => ({ outcome: 'not-pasted' as const, reason: 'busy' as const, note: routeNote })) })
    setPlatform('darwin')
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'busy', note: 'The session was busy, so nothing was pasted. Press Option+V in the session to try again.' })
    setPlatform('win32')
    expect(await press('image', false)).toEqual({ outcome: 'not-pasted', reason: 'busy', note: routeNote })
  })

  it('the key\'s name by platform', () => {
    expect(imagePasteKeyName('darwin')).toBe('Option+V')
    for (const p of ['win32', 'linux', undefined]) expect(imagePasteKeyName(p), String(p)).toBe('Alt+V')
  })
})
