/**
 * Lane MACP41, stage 6 (issue 813, 2.1.3-beta.42): a tab on a Linux machine takes pictures through the one request, by what its holder
 * offers, and the app writes no script and reads none. Through the real remote driver (session.ts) and the real paste route
 * (paste/helper-route.ts), against a fake holder and a fake ssh:
 *
 * - a Linux holder that offers `picture`: Claude Code's launch names `pictures` (`programs`; `programs-path` where the program starts
 *   itself), Codex's `clipboard`, and neither names `wayland`; the `files` exec takes the session's files and nothing of a stand-in;
 *   no `standin` and no `wlsock` read runs at a start or at an attach to a kept session; a Linux tab still asks for the screen and
 *   the title; the picture goes by file.put, the key through the press, and `file.done` follows the placeholder;
 * - a holder from before (offers `wayland`, not `picture`; only a session kept from before the update has one): no `pictures`, no
 *   `file.done`, no read of its scripts or its socket, and Codex's picture is the PNG only (one line of `pngOnly` stays, section 5);
 * - a holder from before pictures (offers neither): "start this tab again", nothing sent or typed;
 * - `no-reader` and not-available give their reasons in the one set of words, which names no system, no socket and no assistant;
 * - the scripts the app wrote for the stand-in are gone from the app's table (`files` takes two values, `standin` and `wlsock` are
 *   not scripts).
 *
 * Red on the base (f5c4aba5c): the `files` exec carries the helper's folder and `clip`, `standin` and `wlsock` run, and a Codex tab on a
 * holder that offers `picture` and not `wayland` is told its socket is not there.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { PICTURE_OLD_HOLDER, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { SCRIPT_NAMES, scriptText } from '../../../src/main/remote-helper/scripts'
import { HELPER_NO_READER_NOTES, helperPasteRoute, type RoutePicture } from '../../../src/main/paste/helper-route'
import { PASTE_PICTURE_MAX, PICTURE_NO_READER_WHYS } from '../../../src/main/session-helper/protocol'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' },
}
const FISH: RemoteMachineRecord = { ...LINUX, shell: '/usr/bin/fish', shellIsSh: false }
const BASE = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app']
/** A Linux holder of helper 0.5.0: it offers `picture`. */
const NEW = [...BASE, 'picture']
/** One kept from beta.25 to beta.41: it offers `wayland`. */
const WAYLAND = [...BASE, 'wayland']
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: true }
const CODEX = { provider: 'codex' as const, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const } }
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const picture = (png: Buffer, jpeg: Buffer = Buffer.from('jpeg')): RoutePicture => ({ isEmpty: () => false, toPNG: () => png, toJPEG: () => jpeg }) as unknown as RoutePicture
const press = (sessionId: string) => ({ press: { sessionId, chord: 'image' as const, focused: false } })
const OLD_HOLDER_NOTE = `Image paste is not available in this tab: ${PICTURE_OLD_HOLDER}.`

const claude: SessionProvider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider
const codex: SessionProvider = { ...claude, id: 'codex', displayName: 'Codex', remoteLaunch: codexRemoteLaunch } as unknown as SessionProvider

let store = ''
let logs: string[] = []
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function plugIn(machine: RemoteMachineRecord): void {
  registerProvider(claude)
  registerProvider(codex)
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
}

/** The host for `holder`: the files exec answers as it does (it writes the session's own files; no `clip` word is asked or said); a
 *  hold once launched exits 3 and list mode lists it (kept until it is ended, for `kept`). `standin` and `wlsock` are not scripts any more. */
function host(holder: FakeHolder, kept = false): void {
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(kept ? { away: null, lifetime: 'until-ended' } : {}) })
  ssh.host = {
    answer: (c: ExecCall) => {
      const n = c.values[0]
      if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      return { code: 1 }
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

/** The app's paste route for a press from outside the terminal: it types each key through the picture's press, as the door does, answering `outcome`. */
function route(outcome: 'sent' | 'placeholder' | 'no-placeholder' = 'sent', pic: RoutePicture = picture(PNG)) {
  const typed: string[] = []
  const r = helperPasteRoute({
    tab: (sid) => remoteTabPaste(sid),
    readPicture: async () => pic,
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: async (_sid, key, _sentence, pressed) => { typed.push(key); await pressed?.press(key); return { outcome } as never },
    log: (l) => logs.push(l),
  })
  return { r, typed }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-linux-picture-'))
  logs = []
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('the app writes and reads no script for pictures', () => {
  it('the files script takes the session\'s files alone (two values), and standin and wlsock are not scripts', () => {
    expect(SCRIPT_NAMES).not.toContain('standin')
    expect(SCRIPT_NAMES).not.toContain('wlsock')
    expect(scriptText('files')).not.toMatch(/xclip|wl-paste|stand-in|aicc-helper|\$C\b/)
  })
})

describe('a Linux holder that offers picture: the launch names pictures, and the app does no more', () => {
  it('Claude Code: `programs`, no wayland, the files exec without a stand-in, no read of one, the screen and the title asked for, the tab served', async () => {
    plugIn(LINUX)
    const id = 'linux-pic-claude'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch!.pictures).toBe('programs')
    expect(holder.launch).not.toHaveProperty('wayland')
    const files = ssh.calls.find((c) => c.script === 'files')!
    expect(files.values.slice(3)).toEqual([remoteSessionId(id), expect.stringMatching(/^settings\.json:\d+/)])
    expect(ssh.scripts()).not.toContain('standin')
    expect(ssh.scripts()).not.toContain('wlsock')
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['paste', 'screen', 'title']))
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('notAvailable')
    expect(tab).not.toHaveProperty('pngOnly')
    expect(logs.filter((l) => /stand-in|socket|data-control/.test(l))).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('Claude Code under a login shell where the program starts itself: `programs-path`, the holder puts the folder first', async () => {
    plugIn(FISH)
    const id = 'linux-pic-fish'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch!.pictures).toBe('programs-path')
    expect((holder.launch!.env as Record<string, string>).PATH).toBe(FISH.path)
    pty.kill()
    await pty.ended
  })

  it('Codex: `clipboard`, no wayland, no socket read, the tab is served and says nothing of a socket', async () => {
    plugIn(LINUX)
    const id = 'linux-pic-codex'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch!.pictures).toBe('clipboard')
    expect(holder.launch).not.toHaveProperty('wayland')
    expect(ssh.scripts()).not.toContain('wlsock')
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('notAvailable')
    expect(tab).not.toHaveProperty('pngOnly')
    expect(logs.filter((l) => /socket|data-control/.test(l))).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('Alt+V: the picture goes by file.put, the key through the press, and file.done follows the placeholder; with no placeholder no file.done', async () => {
    plugIn(LINUX)
    const id = 'linux-pic-send'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const KEY = remoteTabPaste(id)!.key!.bytes!
    const shown = route('placeholder')
    expect(await shown.r.paste(id, press(id))).toEqual({ outcome: 'pasted' })
    await until('file.done', () => holder.pictureDone.length === 1)
    expect(holder.pictures).toHaveLength(1)
    expect(holder.pictureDone[0].put).toBe(holder.requests.find((m) => m.t === 'file.put')!.id)
    expect(shown.typed).toEqual([KEY])
    expect(holder.input.map((b) => b.toString('utf8')).filter((t) => t !== KEY)).toEqual([])
    const late = route('no-placeholder')
    expect(await late.r.paste(id, press(id))).toMatchObject({ outcome: 'not-pasted', reason: 'no-placeholder' })
    await new Promise((r) => setTimeout(r, 60))
    expect(holder.pictureDone).toHaveLength(1)
    pty.kill()
    await pty.ended
  })

  it('an attach to a session kept for the tab: no read of a stand-in or a socket, the tab served at once', async () => {
    plugIn(LINUX)
    const id = 'linux-pic-kept'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    host(holder, true)
    forgetRemoteHelperTab(id)
    const before = ssh.calls.length
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30) as unknown as RemoteHelperPty
    await until('attached again', () => holder.attached !== null)
    expect(second.attachedToKept).toBe(true)
    // The host reads (`reads`, `field`) are the start's own and may be served from what an earlier start read; what this pins is
    // that nothing is read of a stand-in or a socket (the `standin` and `wlsock` execs of before) and nothing is written.
    expect(ssh.calls.slice(before).map((c) => c.script).filter((s) => s !== 'reads' && s !== 'field')).toEqual(['hold', 'list', 'bridge'])
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('notAvailable')
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['paste', 'screen', 'title']))
    second.kill()
    await until('let go again', () => holder.attached === null)
  })
})

describe('a holder from before (it offers wayland, not picture): its own scripts and socket serve it, and the app asks it for nothing new', () => {
  it('Claude Code: no pictures, no wayland, no read of its scripts, the tab served, and no file.done is sent to it', async () => {
    plugIn(LINUX)
    const id = 'linux-old-claude'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, WAYLAND)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).not.toHaveProperty('pictures')
    expect(holder.launch).not.toHaveProperty('wayland')
    expect(ssh.scripts()).not.toContain('standin')
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('notAvailable')
    expect(tab).not.toHaveProperty('pngOnly')
    const shown = route('placeholder')
    expect(await shown.r.paste(id, press(id))).toEqual({ outcome: 'pasted' })
    await new Promise((r) => setTimeout(r, 60))
    expect(holder.pictures).toHaveLength(1)
    expect(holder.pictureDone).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('Codex: no pictures, no wayland, no socket read, and its picture is the PNG only: one over the cap says "Image too large" and sends nothing', async () => {
    plugIn(LINUX)
    const id = 'linux-old-codex'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, WAYLAND)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).not.toHaveProperty('pictures')
    expect(holder.launch).not.toHaveProperty('wayland')
    expect(ssh.scripts()).not.toContain('wlsock')
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab.pngOnly).toBe(true)
    const big = route('sent', picture(Buffer.alloc(PASTE_PICTURE_MAX + 1), Buffer.from('jpeg')))
    expect(await big.r.paste(id, press(id))).toMatchObject({ outcome: 'not-pasted', reason: 'too-large' })
    expect(holder.pictures).toEqual([])
    expect(big.typed).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('a holder that offers picture is sent the JPEG of a PNG over the cap, and says wrong-type (the route\'s "Image too large") when it takes none', async () => {
    plugIn(LINUX)
    const id = 'linux-new-jpeg'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    holder.pasteRefusal = 'wrong-type'
    const big = route('sent', picture(Buffer.alloc(PASTE_PICTURE_MAX + 1), Buffer.from([0xff, 0xd8, 0xff, 0xe0])))
    expect(await big.r.paste(id, press(id))).toMatchObject({ outcome: 'not-pasted', reason: 'too-large' })
    expect(holder.requests.filter((m) => m.t === 'file.put')).toHaveLength(1)
    expect(big.typed).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('a kept session of that holder: no read of its scripts or its socket at the attach', async () => {
    plugIn(LINUX)
    const id = 'linux-old-kept'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, WAYLAND)
    host(holder, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    host(holder, true)
    forgetRemoteHelperTab(id)
    const before = ssh.calls.length
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('attached again', () => holder.attached !== null)
    expect(ssh.calls.slice(before).map((c) => c.script).filter((s) => s !== 'reads' && s !== 'field')).toEqual(['hold', 'list', 'bridge'])
    expect(remoteTabPaste(id)!.standIn).toBe(true)
    second.kill()
    await until('let go again', () => holder.attached === null)
  })
})

describe('a holder from before pictures (it offers neither): the tab says to start it again, and nothing is sent or typed', () => {
  it('Claude Code and Codex alike', async () => {
    for (const [id, extra] of [['linux-none-claude', {}], ['linux-none-codex', CODEX]] as const) {
      plugIn(LINUX)
      forgetRemoteHelperTab(id)
      const holder = holderFor(id, BASE)
      host(holder)
      const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra }, 100, 30) as unknown as RemoteHelperPty
      await until('the launch', () => holder.launch !== null && holder.attached !== null)
      expect(holder.launch).not.toHaveProperty('pictures')
      const tab = remoteTabPaste(id)!
      expect(tab.standIn).toBe(false)
      expect(tab.notAvailable).toBe(OLD_HOLDER_NOTE)
      const { r, typed } = route()
      expect(await r.paste(id, press(id))).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: OLD_HOLDER_NOTE })
      expect(holder.pictures).toEqual([])
      expect(typed).toEqual([])
      pty.kill()
      await pty.ended
    }
  })
})

describe('no-reader and not-available on Linux, in the one set of words', () => {
  it.each(PICTURE_NO_READER_WHYS)('a session that could not be given pictures (%s): the note names no system, no socket, no assistant and no stand-in', async (why) => {
    plugIn(LINUX)
    const id = `linux-noreader-${why}`
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    holder.pasteRefusal = 'no-reader'
    holder.pasteWhy = why
    const { r, typed } = route()
    const answer = await r.paste(id, press(id))
    expect(answer).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: `Image paste is not available in this tab: ${HELPER_NO_READER_NOTES[why]}.` })
    expect((answer as { note: string }).note).not.toMatch(/\b(socket|data-control|wayland|xclip|wl-paste|stand-in|Codex|Claude|Linux|Macs?|macOS|Windows)\b/i)
    expect(typed).toEqual([])
    expect(holder.pictures).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('a holder that says no-reader with no word of ours: the route\'s plain "not available"', async () => {
    plugIn(LINUX)
    const id = 'linux-noreader-odd'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, NEW)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    holder.pasteRefusal = 'no-reader'
    holder.pasteWhy = '/etc/passwd'
    const answer = await route().r.paste(id, press(id))
    expect(answer).toMatchObject({ outcome: 'not-pasted', reason: 'not-available' })
    expect(JSON.stringify(answer)).not.toContain('passwd')
    pty.kill()
    await pty.ended
  })

})
