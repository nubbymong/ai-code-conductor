/**
 * 2.1.3-beta.30 (lane L8 part 2, step L8.3, the Windows part of #447 with
 * lane L4's step L4.6; ADR-032 R1 and probe PR4): image paste and Snap into a
 * Claude Code tab on a Windows machine through the session helper, through
 * the real remote driver (src/main/remote-helper/session.ts) and the real
 * paste route (src/main/paste/helper-route.ts), against a fake holder and a
 * fake ssh speaking the Windows table:
 *
 * - the CLI reads a pasted picture from that machine's own clipboard, where
 *   the holder puts each picture `file.put` stores (helper/src/hostclip.rs),
 *   and the holder says so by offering `clipboard` in its hello. With it the
 *   tab's paste is served: its connection reads the holder's screen for the
 *   paste's placeholder, the picture goes by file.put and the CLI's own key
 *   is typed, Alt+V, Claude Code's Windows default, never Ctrl+V and never a
 *   path. No clipboard stand-in is written or read there (it is Linux's);
 * - a holder that does not offer `clipboard` (one from before it): the tab
 *   starts, and a paste or a Snap says why image paste is not available in
 *   the tab, sending and typing nothing; the log says why once;
 * - a holder that stored the picture but could not put it on the clipboard:
 *   the hint says so, and no key is typed;
 * - an attach to a session kept for the tab reads the offer of the holder
 *   it attaches to, as a launch does.
 * Red before step L8.3: a Windows tab's paste was "not available yet" (no
 * stand-in, no socket), its key Ctrl+V (read as Linux's), and its connection
 * read no screen.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, remoteTabScreen, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { HOST_CLIPBOARD_OLD_HELPER, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { HELPER_NO_CLIPBOARD_NOTE, helperPasteRoute, type RoutePicture } from '../../../src/main/paste/helper-route'
import { PASTE_SENTENCE } from '../../../src/shared/clipboard-paste'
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
/** What a Windows holder of this build offers; BEFORE is one from before `clipboard`. */
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'clipboard', 'sudo']
const BEFORE = OFFERS.filter((c) => c !== 'clipboard')
const SSH_TAB: SSHOptions = { host: 'win.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: undefined }
const ESC_V = String.fromCharCode(0x1b) + 'v'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const picture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.from('jpeg') }) as unknown as RoutePicture
const press = (sessionId: string) => ({ press: { sessionId, chord: 'image' as const, focused: false } })
const NOT_AVAILABLE = `Image paste is not available in this tab: ${HOST_CLIPBOARD_OLD_HELPER}.`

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
    settings: () => ({ remoteSessionsThroughHelper: true }),
    machines: { findByTarget: () => WINDOWS, get: () => WINDOWS, list: () => [WINDOWS], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    onOutput: () => {},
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
 *  door that records each key it is asked to type (the session input
 *  module's, which would type it). */
function route(onClipboard: Buffer) {
  const typed: Array<{ key: string; sentence: string | null }> = []
  const r = helperPasteRoute({
    tab: (sid) => remoteTabPaste(sid),
    readPicture: async () => picture(onClipboard),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: async (_sid, key, sentence) => { typed.push({ key, sentence }); return { outcome: 'sent' } as never },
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

describe('a Claude Code tab on a Windows machine reads its pictures from that machine\'s clipboard', () => {
  it('a holder that offers clipboard: its connection reads the screen, the picture goes by file.put, and only Alt+V is typed; no stand-in is written or read', async () => {
    const id = 'win-paste-ok'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title', 'paste']))
    expect(holder.attached!.ackedCaps).not.toContain('clipboard')
    expect(typeof remoteTabScreen(id)).toBe('function')
    const tab = remoteTabPaste(id)!
    expect(tab).toMatchObject({ standIn: true, key: { bytes: ESC_V, chord: 'alt+v', from: 'default' } })
    expect(tab.dataControl).toBeUndefined()
    expect(tab.notAvailable).toBeUndefined()

    const { r, typed } = route(PNG)
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'sent' })
    expect(holder.pictures.map((p) => p.bytes.equals(PNG))).toEqual([true])
    expect(typed).toEqual([{ key: ESC_V, sentence: PASTE_SENTENCE }])
    // Snap: the same way, with its own sentence.
    expect(await r.paste(id, { snap: { picture: picture(PNG) as unknown as NativeImage, sentence: 'Look at this.' } })).toEqual({ outcome: 'sent' })
    expect(holder.pictures).toHaveLength(2)
    expect(typed.map((t) => t.key)).toEqual([ESC_V, ESC_V])
    expect(ssh.calls.map((c) => c.script)).not.toContain('standin')
    expect(logs.join('\n')).not.toMatch(/stand-in|does not offer clipboard/)
    pty.kill()
    await pty.ended
  })

  it('a holder that does not offer clipboard (one from before it): the tab starts, a paste and a Snap say why it is not available, nothing is sent or typed, and the log says why once', async () => {
    const id = 'win-paste-old'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, BEFORE)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(false)
    expect(tab.notAvailable).toBe(NOT_AVAILABLE)
    const { r, typed } = route(PNG)
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: NOT_AVAILABLE })
    expect(await r.paste(id, { snap: { picture: picture(PNG) as unknown as NativeImage, sentence: 'Look at this.' } })).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: NOT_AVAILABLE })
    expect(holder.pictures).toEqual([])
    expect(typed).toEqual([])
    expect(logs.filter((l) => l.includes('does not offer clipboard'))).toHaveLength(1)
    pty.kill()
    await pty.ended
  })

  it('a holder that stored the picture but could not put it on the clipboard: the hint says so, and no key is typed', async () => {
    const id = 'win-paste-no-clipboard'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, OFFERS)
    holder.storedRefusal = { code: 'io', text: 'the picture is stored but could not be put on this machine\'s clipboard: the clipboard could not be opened' }
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const { r, typed } = route(PNG)
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'not-pasted', reason: 'not-written', note: HELPER_NO_CLIPBOARD_NOTE })
    expect(typed).toEqual([])
    expect(logs.join('\n')).toContain('the picture was not sent to the tab\'s machine (io-clipboard)')
    pty.kill()
    await pty.ended
  })

  it('an attach to a session kept for the tab reads the offer of the holder it attaches to: served from one that offers clipboard, not available from one that does not', async () => {
    for (const [id, caps, served] of [['win-paste-kept', OFFERS, true], ['win-paste-kept-old', BEFORE, false]] as const) {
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
