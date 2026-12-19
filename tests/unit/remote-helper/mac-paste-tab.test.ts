/**
 * 2.1.3-beta.40 (owner report 19 Dec, issue 813; the route itself is beta.41's): a picture pasted
 * into a tab on a Mac you added (Alt+V, or Snap) is refused, as it was, but the refusal now says
 * why, the way a Windows tab's old helper does (HOST_CLIPBOARD_OLD_HELPER, read by the paste route
 * as the tab's `notAvailable`). Before, the tab gave no reason, the route fell back to its own
 * plain line, and the toast read "Image paste not available here" with no way to tell a Mac's gap
 * (nothing to do but paste another way) from a tab that needs a Restart.
 *
 * Through the real remote driver (src/main/remote-helper/session.ts) and the real paste route
 * (src/main/paste/helper-route.ts), against a fake holder and a fake ssh:
 *
 * - a Darwin machine's tab, Apple silicon or Intel: the tab starts, its paste says it is not
 *   available in this tab, and why (the session helper does not paste pictures into a Mac yet);
 *   nothing is sent and nothing typed, for Alt+V and for Snap;
 * - unchanged: a Linux tab (served, or one whose launch asks for no stand-in), a tab no helper
 *   holds (this computer's own sessions never reach the route's helper path), and a Windows
 *   machine's old helper (windows-paste-tab.test.ts, its own reason).
 *
 * Mutants this must catch: the reason given to a Linux tab whose launch asks for no stand-in; the
 * reason given to every tab; a reason that names the socket or the clipboard (session.ts's own
 * socket line is the only string with "socket"); nothing sent and typed broken by the reason.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { HOST_CLIPBOARD_MAC, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { helperPasteRoute, type RoutePicture } from '../../../src/main/paste/helper-route'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { notPasted } from '../../../src/shared/clipboard-paste'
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
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const picture = (bytes: Buffer): RoutePicture => ({ isEmpty: () => false, toPNG: () => bytes, toJPEG: () => Buffer.from('jpeg') }) as unknown as RoutePicture
const press = (sessionId: string) => ({ press: { sessionId, chord: 'image' as const, focused: false } })
const MAC_SENTENCE = `Image paste is not available in this tab: ${HOST_CLIPBOARD_MAC}.`

let store = ''
let logs: string[] = []
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function provider(asks: boolean): SessionProvider {
  const remoteLaunch = asks ? claudeRemoteLaunch : { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), clipStandIn: false }) }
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
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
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

function holderFor(id: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = OFFERS
  return h
}

/** The route, with this computer's clipboard holding a picture, and a door that records each key it is asked to type. */
function route() {
  const typed: Array<{ key: string; sentence: string | null }> = []
  const r = helperPasteRoute({
    tab: (sid) => remoteTabPaste(sid),
    readPicture: async () => picture(PNG),
    readCopiedImage: async () => ({ error: 'no-image' }),
    write: async () => 'written',
    door: async (_sid, key, sentence) => { typed.push({ key, sentence }); return { outcome: 'sent' } as never },
    log: (l) => logs.push(l),
  })
  return { r, typed }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-mac-paste-'))
  logs = []
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a tab on a Mac says why image paste is not available in it (issue 813)', () => {
  it.each(['arm64', 'x86_64'] as const)('a %s Mac: the tab starts, its paste and its Snap say why, and nothing is sent or typed', async (arch) => {
    plugIn(mac(arch))
    const id = `mac-paste-${arch}`
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(false)
    expect(tab.notAvailable).toBe(MAC_SENTENCE)
    const { r, typed } = route()
    expect(await r.paste(id, press(id))).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: MAC_SENTENCE })
    expect(await r.paste(id, { snap: { picture: picture(PNG) as unknown as NativeImage, sentence: 'Look at this.' } })).toEqual({ outcome: 'not-pasted', reason: 'not-available', note: MAC_SENTENCE })
    expect(holder.pictures).toEqual([])
    expect(typed).toEqual([])
    pty.kill()
    await pty.ended
  })

  it('the reason is short and plain: no socket, no clipboard, no Windows', () => {
    expect(HOST_CLIPBOARD_MAC).toMatch(/does not paste pictures into a Mac/)
    expect(HOST_CLIPBOARD_MAC).not.toMatch(/socket|clipboard|Windows|Check|Restart/i)
  })
})

describe('what stays as it was', () => {
  it('a Linux tab the stand-in serves: served, no reason', async () => {
    plugIn(LINUX)
    const id = 'mac-paste-linux-served'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('notAvailable')
    pty.kill()
    await pty.ended
  })

  it('a Linux tab whose launch asks for no stand-in: not served, and still no reason of its own (the route\'s plain line)', async () => {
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
