/**
 * 2.1.3-beta.30 (lane L8 part 2, step L8.3, the Windows part of #447 with
 * lane L4's step L4.6; ADR-032 R1 and probe PR4), moved onto the one request in
 * 2.1.3-beta.42 (lane MACP41, stage 4, issue 813): image paste and Snap into a
 * Claude Code tab on a Windows machine through the session helper, through
 * the real remote driver (src/main/remote-helper/session.ts) and the real
 * paste route (src/main/paste/helper-route.ts), against a fake holder and a
 * fake ssh speaking the Windows table:
 *
 * - a holder of this build offers `picture` (helper 0.5.0), as a Mac's does, and no longer `clipboard`: the
 *   launch names `pictures` ("programs"), the tab's connection still asks for the screen and the title (a
 *   launch decides, not a system: Snap needs the screen), the picture goes by file.put and the CLI's own
 *   key is typed, Alt+V, Claude Code's Windows default, never Ctrl+V and never a path, and `file.done`
 *   follows the placeholder. No clipboard stand-in is written or read there (it is Linux's). The app has
 *   no Windows branch of its own any more: nothing in it names the clipboard or the system;
 * - a holder kept from before it, that offers `clipboard` (2.1.3-beta.30 to beta.41) and not `picture`:
 *   still served as it was, through what it offers: no `pictures` is sent to it and no `file.done`;
 * - a holder that offers none of them (one from before beta.30): the tab starts, and a paste or a Snap says
 *   to start the tab again (the one reason of every system's old holder), sending and typing nothing;
 * - a picture the holder could not put (`io`): the plain "could not be sent" line, no key typed;
 * - an attach to a session kept for the tab reads the offer of the holder it attaches to, as a launch does.
 *
 * Red before stage 4: a `picture` holder's tab logged "does not offer clipboard", and an old holder with none
 * of the three was told to "press Check on the Machines page" (words of the Windows branch, now gone).
 *
 * Mutants this must catch: the `clipboard` offer no longer served (an old holder refused); `pictures` sent
 * to a holder that does not offer `picture`; the old-holder reason given to a served tab; a Windows tab that
 * stops asking for the screen; the Windows branch's names back in the app.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, remoteTabScreen, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { PICTURE_OLD_HOLDER, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { helperPasteRoute, type RoutePicture } from '../../../src/main/paste/helper-route'
import { PASTE_SENTENCE } from '../../../src/shared/clipboard-paste'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import type { NativeImage } from 'electron'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { result, type ExecCall, type FakeAnswer } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
/** A Windows record as lane L5's provision writes one (machines.ts). */
const WINDOWS: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'win.lan', port: 22, user: 'ops', label: 'Win', addedAt: 1,
  os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe', path: '', lang: null,
  helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  check: { at: 1, ok: true }, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', local: 'C:\\Users\\ops\\AppData\\Local', jobReading: 'left',
}
/** What a Windows holder of this build offers (helper 0.5.0: `picture` in the system's place, no `clipboard`). */
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'picture', 'sudo']
/** One from 2.1.3-beta.30 to beta.41: `clipboard` where `picture` is now. */
const KEPT = OFFERS.map((c) => (c === 'picture' ? 'clipboard' : c))
/** One from before beta.30: neither. */
const BEFORE = OFFERS.filter((c) => c !== 'picture')
const SSH_TAB: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: undefined }
const ESC_V = String.fromCharCode(0x1b) + 'v'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const picture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.from('jpeg') }) as unknown as RoutePicture
const press = (sessionId: string) => ({ press: { sessionId, chord: 'image' as const, focused: false } })
const NOT_AVAILABLE = `Image paste is not available in this tab: ${PICTURE_OLD_HOLDER}.`

let store = ''
let logs: string[] = []
let ssh: FakeWindowsSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

function plugIn(): void {
  registerProvider(provider)
  ssh = new FakeWindowsSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => WINDOWS, get: () => WINDOWS, list: () => [WINDOWS], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
}

/** The Windows host for `holder`: a hold once launched exits 3 and list mode
 *  lists it (kept until it is ended, for `kept`); every other exec answers
 *  with nothing to say. */
function host(holder: FakeHolder, kept = false): void {
  const pipe = `\\\\.\\pipe\\aicc-helper-${holder.sid}-${'0123456789abcdef'.repeat(2)}`
  const record = (): HolderRecord => ({ ...holder.record(), endpoint: pipe, ...(kept ? { away: null, lifetime: 'until-ended' as const, child: 'running' as const } : {}) }) as HolderRecord
  const hash = (c: ExecCall) => `AICC-HASH ${c.values[0]} ok ${SHA}\n`
  ssh.host = {
    answer: (c: ExecCall): FakeAnswer => {
      const n = c.values[0]
      if (c.script === 'hold') return holder.launch && !holder.ended ? { stdout: hash(c), code: 3 } : { stdout: `${hash(c)}${JSON.stringify(record())}\n` }
      if (c.script === 'list') return { stdout: `${hash(c)}${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      if (c.script === 'field') return { stdout: hash(c) }
      return { stdout: result(n, {}) }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

function holderFor(id: string, caps: string[]): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = caps
  return h
}

/** The route, with this computer's clipboard holding `onClipboard`, and a
 *  door that records each key it is asked to type and presses it through the
 *  picture's press (as the Claude Code package does), answering `outcome`. */
function route(onClipboard: Buffer, outcome: 'sent' | 'placeholder' = 'sent') {
  const typed: Array<{ key: string; sentence: string | null }> = []
  const r = helperPasteRoute({
    tab: (sid) => remoteTabPaste(sid),
    readPicture: async () => picture(onClipboard),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: async (_sid, key, sentence, press) => { typed.push({ key, sentence }); await press?.press(key); return { outcome } as never },
    log: (l) => logs.push(l),
  })
  return { r, typed }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-win-paste-'))
  logs = []
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Claude Code tab on a Windows machine takes pictures through the one request (issue 813, stage 4)', () => {
  it('a holder that offers picture: the launch names pictures, the connection reads the screen, the picture goes by file.put, only Alt+V is typed, and file.done follows the placeholder', async () => {
    const id = 'win-paste-ok'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch!.pictures).toBe('programs')
    // A Windows tab still asks for the screen and the title: Snap needs the screen, and a launch decides, not a system.
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title', 'paste']))
    expect(holder.attached!.ackedCaps).not.toContain('clipboard')
    expect(typeof remoteTabScreen(id)).toBe('function')
    const tab = remoteTabPaste(id)!
    expect(tab).toMatchObject({ standIn: true, key: { bytes: ESC_V, chord: 'alt+v', from: 'default' } })
    expect(tab).not.toHaveProperty('pngOnly')
    expect(tab.notAvailable).toBeUndefined()

    const { r, typed } = route(PNG, 'placeholder')
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'pasted' })
    expect(holder.pictures.map((p) => p.bytes.equals(PNG))).toEqual([true])
    expect(typed).toEqual([{ key: ESC_V, sentence: PASTE_SENTENCE }])
    await until('file.done', () => holder.pictureDone.length === 1)
    expect(holder.pictureDone[0].put).toBe(holder.requests.find((m) => m.t === 'file.put')!.id)
    // Snap: the same way, with its own sentence.
    const snapped = route(PNG, 'sent')
    expect(await snapped.r.paste(id, { snap: { picture: picture(PNG) as unknown as NativeImage, sentence: 'Look at this.' } })).toEqual({ outcome: 'sent' })
    expect(holder.pictures).toHaveLength(2)
    expect(snapped.typed).toEqual([{ key: ESC_V, sentence: 'Look at this.' }])
    await until('the second file.done', () => holder.pictureDone.length === 2)
    // Never typed through the tab's write port: the only bytes the holder read are the two keys.
    expect(holder.input.map((b) => b.toString('utf8')).filter((t) => t !== ESC_V)).toEqual([])
    expect(ssh.calls.map((c) => c.script)).not.toContain('standin')
    // The tab's holder offers what the tab takes: no word about a clipboard, a system or an old helper.
    expect(logs.join('\n')).not.toMatch(/stand-in|does not offer|offers no way/)
    pty.kill()
    await pty.ended
  })

  it('a holder kept from before (it offers clipboard, not picture): still served through what it offers, with no pictures field and no file.done', async () => {
    const id = 'win-paste-kept-clipboard'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, KEPT)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    // A holder from before it refuses the field: it is sent only to one that offers `picture`.
    expect(holder.launch).not.toHaveProperty('pictures')
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title', 'paste']))
    const tab = remoteTabPaste(id)!
    expect(tab).toMatchObject({ standIn: true, key: { bytes: ESC_V, chord: 'alt+v', from: 'default' } })
    expect(tab.notAvailable).toBeUndefined()
    const { r, typed } = route(PNG, 'placeholder')
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'pasted' })
    expect(holder.pictures.map((p) => p.bytes.equals(PNG))).toEqual([true])
    expect(typed).toEqual([{ key: ESC_V, sentence: PASTE_SENTENCE }])
    // A negative check: a holder that offers no `file.done` is sent none, and a short wait is the
    // only way to see that nothing arrives. It proves little alone; the `pictures` and `typed`
    // lines above are the positive ones.
    await new Promise((res) => setTimeout(res, 60))
    expect(holder.pictureDone).toEqual([])
    expect(logs.join('\n')).not.toMatch(/does not offer|offers no way/)
    pty.kill()
    await pty.ended
  })

  it('a holder that offers neither (one from before beta.30): the tab starts, a paste and a Snap say to start it again, nothing is sent or typed, and the log says why once', async () => {
    const id = 'win-paste-old'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, BEFORE)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).not.toHaveProperty('pictures')
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(false)
    expect(tab.notAvailable).toBe(NOT_AVAILABLE)
    const { r, typed } = route(PNG)
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'not-pasted', reason: 'old-holder', note: NOT_AVAILABLE })
    expect(await r.paste(id, { snap: { picture: picture(PNG) as unknown as NativeImage, sentence: 'Look at this.' } })).toEqual({ outcome: 'not-pasted', reason: 'old-holder', note: NOT_AVAILABLE })
    expect(holder.pictures).toEqual([])
    expect(holder.requests.filter((m) => m.t === 'file.put' || m.t === 'file.done')).toEqual([])
    expect(typed).toEqual([])
    // Lane MACP43: the code is set where the reason is picked, never read from the sentence: other words for it change nothing.
    const { driver } = pty as unknown as { driver: { pictureWhy: string } }
    driver.pictureWhy = 'other words for the same reason'
    expect(remoteTabPaste(id)!.oldHolder).toBe(true)
    expect(logs.filter((l) => l.includes('offers no way to paste a picture'))).toHaveLength(1)
    expect(logs.join('\n')).not.toMatch(/does not offer clipboard/)
    pty.kill()
    await pty.ended
  })

  it('a picture the holder could not put (io): the plain line, whatever the text says about a clipboard, and no key is typed', async () => {
    const id = 'win-paste-io'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, OFFERS)
    // The text of a holder of beta.30 to beta.41 (its stored-but-not-put refusal), and of one of this build: both read plain.
    holder.storedRefusal = { code: 'io', text: 'the picture is stored but could not be put on this machine\'s clipboard: the clipboard could not be opened or written' }
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const { r, typed } = route(PNG)
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: PICTURE_ROWS['not-written'].noteThere })
    expect(typed).toEqual([])
    expect(logs.join('\n')).toContain('the picture was not sent to the tab\'s machine (io)')
    expect(logs.join('\n')).not.toContain('io-clipboard')
    pty.kill()
    await pty.ended
  })

  it('an attach to a session kept for the tab reads the offer of the holder it attaches to: served by picture or by clipboard, to start again for neither', async () => {
    for (const [id, caps, served] of [['win-paste-kept', OFFERS, true], ['win-paste-kept-clip', KEPT, true], ['win-paste-kept-old', BEFORE, false]] as const) {
      forgetRemoteHelperTab(id)
      const holder = holderFor(id, [...caps])
      // A session kept from an earlier run: its CLI was launched then.
      holder.launch = { t: 'term.launch' }
      host(holder, true)
      const pty = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30) as unknown as RemoteHelperPty
      await until('attached', () => holder.attached !== null)
      expect(holder.requests.filter((q) => q.t === 'term.launch'), id).toEqual([])
      const tab = remoteTabPaste(id)!
      expect(tab.standIn, id).toBe(served)
      expect(tab.notAvailable, id).toBe(served ? undefined : NOT_AVAILABLE)
      pty.kill()
      await pty.ended
    }
  })
})

describe('the app has no Windows branch of its own for a picture any more', () => {
  const read = (rel: string): string => fs.readFileSync(path.join(__dirname, '..', '..', '..', rel), 'utf8')

  it('the names of the branch are gone from the remote driver, the paste route and the protocol', () => {
    const session = read('src/main/remote-helper/session.ts')
    const route = read('src/main/paste/helper-route.ts')
    for (const gone of ['hostClipboardPaste', 'HOST_CLIPBOARD_OLD_HELPER', 'hostClipboardReady', 'hostClipboardWhy', 'hostClipboardFrom']) {
      expect(session.includes(gone), gone).toBe(false)
    }
    for (const gone of ['HELPER_NO_CLIPBOARD_NOTE', 'NO_CLIPBOARD_RE', 'io-clipboard']) {
      expect(route.includes(gone), gone).toBe(false)
    }
  })
})
