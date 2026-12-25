/**
 * Lane MACP41 (stage 2, issue 813): a picture pasted into a tab on a Mac you added (Alt+V, or Snap)
 * goes through the same one request as every machine's. It replaces beta.40's "the session helper does
 * not paste pictures into a Mac yet" refusal (HOST_CLIPBOARD_MAC, "Not on Macs yet"), which is gone.
 *
 * Through the real remote driver (src/main/remote-helper/session.ts) and the real paste route
 * (src/main/paste/helper-route.ts), against a fake holder and a fake ssh:
 *
 * - a Mac whose holder offers `picture` (helper 0.5.0), Claude Code: the launch names `pictures`
 *   ("programs"), so the tab's connection asks for the screen and the title (a launch decides, not a
 *   system); the tab is served; Alt+V and Snap send the picture by file.put and press the key through
 *   the one-use press of that picture; when the placeholder shows the app sends file.done, when it does
 *   not it sends none (the holder's 30 s ends the turn);
 * - an old Mac holder (offers neither `picture`, `clipboard` nor `wayland`): the launch names no
 *   `pictures` to it, the tab says why ("start this tab again", which the toast reads as "restart tab"),
 *   and nothing is sent or typed, for Alt+V and for Snap; no system is named and none is chosen;
 * - unchanged: a Linux tab (served, or one whose launch asks for no pictures), a tab no helper holds
 *   (this computer's own sessions never reach the route's helper path), and a Windows machine's old
 *   helper (windows-paste-tab.test.ts, its own reason).
 *
 * Mutants this must catch: `pictures` sent to a holder that does not offer `picture` (it would refuse
 * the launch); the old-holder reason given to a served tab, to a tab whose launch asks for no pictures,
 * or one that names a system; file.done sent for a picture the placeholder did not show; the key typed
 * through the write port instead of the press.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { helperPasteRoute, type RoutePicture } from '../../../src/main/paste/helper-route'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { notPasted } from '../../../src/shared/clipboard-paste'
import { setupModelOf, setupViewOf, type SetupInput } from '../../../src/shared/machine-setup-rows'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import type { NativeImage } from 'electron'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
const mac = (arch: 'arm64' | 'x86_64'): RemoteMachineRecord => ({
  ...LINUX, host: 'mac.lan', label: 'Mac', os: 'Darwin', arch, home: '/Users/dev', shell: '/bin/zsh', claudePath: '/opt/homebrew/bin/claude',
  path: '/opt/homebrew/bin:/usr/bin:/bin', helper: { path: arch === 'arm64' ? 'darwin-arm64/aicc-helper' : 'darwin-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` },
})
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste']
/** A holder from helper 0.5.0 on a Mac: it offers `picture`. */
const PICTURE_OFFERS = [...OFFERS, 'app', 'picture']
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const picture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.from('jpeg') }) as unknown as RoutePicture
const press = (sessionId: string) => ({ press: { sessionId, chord: 'image' as const, focused: false } })
const OLD_HOLDER_NOTE = 'Image paste is not available in this tab: the session helper holding this tab is from an earlier version of the app: start this tab again to paste pictures into it.'

let store = ''
let logs: string[] = []
/** What the tab's pastes told the machines store (2.1.3-beta.44). */
let noted: Array<[string, string]> = []
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function provider(asks: boolean): SessionProvider {
  const remoteLaunch = asks ? claudeRemoteLaunch : { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), pictures: undefined }) }
  return {
    id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
    detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
    resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch,
  } as unknown as SessionProvider
}

function plugIn(machine: RemoteMachineRecord, asks = true): void {
  registerProvider(provider(asks))
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32), notePictureShown: (did: string) => { noted.push([did, 'shown']) } } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
}

function host(holder: FakeHolder): void {
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })
  ssh.host = {
    answer: (c: ExecCall) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      if (c.script === 'files') return { stdout: result(n, { clip: 'ok' }) }
      if (c.script === 'unsession') return { stdout: result(n, {}) }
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

function holderFor(id: string, caps = OFFERS): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = caps
  return h
}

/** The route, with this computer's clipboard holding a picture, and a door that records each key it is asked to type
 *  and presses it through the picture's press, as the Claude Code package does, answering `outcome`. */
function route(outcome: 'sent' | 'placeholder' | 'no-placeholder' = 'sent') {
  const typed: Array<{ key: string; sentence: string | null }> = []
  const r = helperPasteRoute({
    tab: (sid) => remoteTabPaste(sid),
    readPicture: async () => picture(PNG),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: async (_sid, key, sentence, press) => { typed.push({ key, sentence }); await press?.press(key); return { outcome } as never },
    log: (l) => logs.push(l),
  })
  return { r, typed }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-mac-paste-'))
  logs = []
  noted = []
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a tab on a Mac takes pictures through the one request (issue 813)', () => {
  it.each(['arm64', 'x86_64'] as const)('a %s Mac, Claude Code: the launch names pictures, the connection asks for the screen, the tab is served', async (arch) => {
    plugIn(mac(arch))
    const id = `mac-paste-served-${arch}`
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, PICTURE_OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch!.pictures).toBe('programs')
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['paste', 'screen', 'title']))
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('notAvailable')
    pty.kill()
    await pty.ended
  })

  it('Alt+V and Snap: the picture goes by file.put, the key through the press, and file.done follows the placeholder', async () => {
    plugIn(mac('arm64'))
    const id = 'mac-paste-send'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, PICTURE_OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    // The key the tab's launch gave for the CLI's own image paste on that machine (a Mac's: Ctrl+V).
    const KEY = remoteTabPaste(id)!.key!.bytes!
    expect(KEY).toBe('\u0016')
    const { r, typed } = route('placeholder')
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'pasted' })
    await until('the key', () => holder.input.some((b) => b.toString('utf8') === KEY))
    await until('file.done', () => holder.pictureDone.length === 1)
    expect(holder.pictures).toHaveLength(1)
    expect(holder.pictures[0].bytes.equals(PNG)).toBe(true)
    expect(holder.pictureDone[0].put).toBe(holder.requests.find((m) => m.t === 'file.put')!.id)
    expect(typed).toEqual([{ key: KEY, sentence: expect.any(String) }])
    // Snap: the same, with its own sentence.
    const snapped = route('sent')
    expect(await snapped.r.paste(id, { snap: { picture: picture(PNG) as unknown as NativeImage, sentence: 'Look at this.' } })).toEqual({ outcome: 'sent' })
    await until('the second file.done', () => holder.pictureDone.length === 2)
    expect(holder.pictures).toHaveLength(2)
    expect(snapped.typed).toEqual([{ key: KEY, sentence: 'Look at this.' }])
    // Never typed through the tab's write port: the only bytes the holder read are the two keys.
    expect(holder.input.map((b) => b.toString('utf8')).filter((t) => t !== KEY)).toEqual([])
    pty.kill()
    await pty.ended
  })

  // 2.1.3-beta.44: what the machine's row says of macOS asking before a paste goes only once a picture has shown there.
  it('a Mac is noted once a picture has shown in a session there, never at the mere writing of it', async () => {
    plugIn({ ...mac('arm64'), release: { version: '26.1' } } as RemoteMachineRecord)
    const id = 'mac-paste-noted'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, PICTURE_OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(await route('no-placeholder').r.paste(id, press(id))).toMatchObject({ outcome: 'not-pasted', reason: 'no-placeholder' })
    expect(noted).toEqual([])
    holder.storedRefusal = { code: 'io', text: 'the pasteboard refused the picture' }
    expect(await route('placeholder').r.paste(id, press(id))).toMatchObject({ outcome: 'not-pasted', reason: 'not-written' })
    expect(noted).toEqual([])
    holder.storedRefusal = undefined
    expect(await route('placeholder').r.paste(id, press(id))).toEqual({ outcome: 'pasted' })
    expect(noted).toEqual([[LINUX.did, 'shown']])
    pty.kill()
    await pty.ended
  })

  // 2.1.3-beta.44: macOS asks from 26 on, so only a Mac that asks is noted: a picture that showed on it before its macOS came to
  // ask hides nothing afterwards. A version that did not read counts as one that does not ask.
  it.each(['15.6', undefined])('a picture shown on a Mac of macOS %s notes nothing, so once it reads as 26 the row is drawn', async (version) => {
    plugIn({ ...mac('arm64'), ...(version ? { release: { version } } : {}) } as RemoteMachineRecord)
    const id = `mac-paste-older-${version}`
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, PICTURE_OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(await route('placeholder').r.paste(id, press(id))).toEqual({ outcome: 'pasted' })
    expect(noted).toEqual([])
    const setup = setupViewOf('Darwin', { desktop: 'fine', sleep: 'fine' }, '26.1')
    const model = setupModelOf({ checked: true, reachable: true, setup, ...(noted.length > 0 ? { pictureShown: true } : {}) } as unknown as SetupInput)
    expect(model?.rows.map((r) => r.id)).toEqual(['mac.paste-asks'])
    pty.kill()
    await pty.ended
  })

  it.each([['Darwin', '26.1', true], ['Darwin', '15.5', false], ['Linux', '26.1', false]] as const)('a tab on %s %s: asked first only by a Mac whose macOS asks (%s)', async (os, version, asks) => {
    plugIn({ ...mac('arm64'), os, release: { version } } as RemoteMachineRecord)
    const id = `mac-paste-asks-${os}-${version}`
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, PICTURE_OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(remoteTabPaste(id)!.asksFirst === true).toBe(asks)
    pty.kill()
    await pty.ended
  })

  it('a placeholder that did not show: the key went, and no file.done is sent (the holder\'s 30 s ends the turn)', async () => {
    plugIn(mac('arm64'))
    const id = 'mac-paste-late'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, PICTURE_OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const KEY = remoteTabPaste(id)!.key!.bytes!
    const { r } = route('no-placeholder')
    expect(await r.paste(id, press(id))).toMatchObject({ outcome: 'not-pasted', reason: 'no-placeholder' })
    await until('the key', () => holder.input.some((b) => b.toString('utf8') === KEY))
    await new Promise((res) => setTimeout(res, 60))
    expect(holder.pictureDone).toEqual([])
    pty.kill()
    await pty.ended
  })
})

describe('an old holder on a Mac (it offers neither picture, clipboard nor wayland): the tab says why, nothing is sent or typed', () => {
  it.each(['arm64', 'x86_64'] as const)('a %s Mac: no pictures field sent to it, the tab says to start it again, and its paste and its Snap send and type nothing', async (arch) => {
    plugIn(mac(arch))
    const id = `mac-paste-old-${arch}`
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    // A holder from before it refuses the field: it is sent only to one that offers `picture`.
    expect(holder.launch).not.toHaveProperty('pictures')
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(false)
    expect(tab.notAvailable).toBe(OLD_HOLDER_NOTE)
    const { r, typed } = route()
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'not-pasted', reason: 'old-holder', note: OLD_HOLDER_NOTE })
    expect(await r.paste(id, { snap: { picture: picture(PNG) as unknown as NativeImage, sentence: 'Look at this.' } })).toEqual({ outcome: 'not-pasted', reason: 'old-holder', note: OLD_HOLDER_NOTE })
    expect(holder.pictures).toEqual([])
    expect(holder.requests.filter((m) => m.t === 'file.put' || m.t === 'file.done')).toEqual([])
    expect(typed).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('the reason names no system, no socket and no clipboard: a new system needs no new words', () => {
    expect(OLD_HOLDER_NOTE).not.toMatch(/Mac|Windows|Linux|socket|clipboard|Check/i)
  })
})

describe('what stays as it was', () => {
  it('a Linux tab whose holder offers picture (helper 0.5.0): served, no reason', async () => {
    plugIn(LINUX)
    const id = 'mac-paste-linux-served'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, PICTURE_OFFERS)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('notAvailable')
    pty.kill()
    await pty.ended
  })

  it('a Linux tab whose launch asks for no pictures: not served, and still no reason of its own (the route\'s plain line)', async () => {
    plugIn(LINUX, false)
    const id = 'mac-paste-linux-unserved'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(false)
    expect(tab).not.toHaveProperty('notAvailable')
    const { r, typed } = route()
    expect(await r.paste(id, press(id))).toEqual(notPasted('not-available'))
    expect(typed).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('a tab no helper holds (this computer\'s own session): the helper has no paste for it', () => {
    plugIn(LINUX)
    expect(remoteTabPaste('a-local-session')).toBeNull()
  })
})
