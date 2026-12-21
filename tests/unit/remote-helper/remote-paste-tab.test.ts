/**
 * What a helper tab gives the paste route (plan 2.1.3-beta.21, block 5.1, its
 * App bullet; ADR-032), with a fake holder and a fake ssh:
 *
 * - a tab whose CLI reads its pictures through the clipboard stand-in (its
 *   launch asks, on a Linux host) reads its holder's screen for the paste's
 *   placeholder: its own connection acks `screen` and `title` when the holder
 *   offers them, and the read goes on that connection (remoteTabScreen);
 *   a tab whose launch does not ask reads none, as before;
 * - its paste (remoteTabPaste): whether the stand-in serves its CLI, the key
 *   its launch gave from the host's own keybindings file (a rebound chord
 *   included), and its picture sent by file.put;
 * - an attach to a session kept for the tab (an SSH Persistent tab after the
 *   app restarts): no files exec runs at an attach, so (2.1.3-beta.25 plan
 *   phase 6) the start reads whether the stand-in that
 *   session's own launch wrote is still there (the `standin` exec, after
 *   list mode, before the bridge). There: its image paste works, the picture
 *   sent by file.put and the key typed; not there, or no answer: not
 *   available, the paste route sends nothing and types nothing, never a
 *   path, and the log says why once. A host that holds that read holds the
 *   attach no longer than STANDIN_READ_MS. The key is read again at this start,
 *   and the holder's size is NOT read before the attach (a helper tab on
 *   another machine shows its replay as before: the screen read is for the
 *   paste only); a kept session whose launch does not ask runs no `standin`;
 * - no such tab: nothing.
 * Red on e89996bb: no screen read on a helper tab's connection, no key, no
 * route port. Mutants this must catch: the holder's size read before a kept
 * attach; the stand-in taken as there for a launch that does not ask; the
 * stand-in taken as there at an attach whose `standin` did not say `clip
 * ok`; (the 2.1.3-beta.25 defect) an attach that reads no stand-in; and a
 * stand-in read held to the 60 s of any other exec.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, remoteTabScreen, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { STANDIN_READ_MS, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { helperPasteRoute } from '../../../src/main/paste/helper-route'
import { notPasted } from '../../../src/shared/clipboard-paste'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { PASTE_NAME_RE } from '../../../src/main/session-helper/protocol'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  // A host where logind keeps a user's processes after a sign-out, so an SSH Persistent tab goes through the helper.
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
/** What a Linux holder from 2.1.3-beta.25 on offers: it offers `wayland`, so no holder here is "from before pictures" (lane MACP41's old-holder rule is by what a holder offers). */
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'wayland']
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: true }
const CTRL_V = '\u0016'
const ESC_V = '\u001bv'
const hex = (s: string) => Buffer.from(s, 'utf8').toString('hex')
/** The keybindings read's answer: it is the launch's fifth host read (f4). */
const rebound = { f4: `ok ${hex(JSON.stringify({ bindings: [{ context: 'Chat', bindings: { 'alt+v': 'chat:imagePaste' } }] }))}` }

let store = ''
let logs: string[] = []
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function provider(asks: boolean): SessionProvider {
  const remoteLaunch = asks ? claudeRemoteLaunch : { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), clipStandIn: false, pictures: undefined }) }
  return {
    id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
    detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
    resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch,
  } as unknown as SessionProvider
}

function plugIn(asks = true): void {
  registerProvider(provider(asks))
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
}

/** The host for `holder`: the reads answer `reads`; the files exec writes the
 *  stand-in (`clip ok`); a hold once launched exits 3 and list mode lists it
 *  (kept until it is ended, for `kept`); the `standin` read answers
 *  `clip <standin>`, or nothing for null. */
function host(holder: FakeHolder, reads: Record<string, string>, kept = false, standin: string | null = 'ok'): void {
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(kept ? { away: null, lifetime: 'until-ended' } : {}) })
  ssh.host = {
    answer: (c: ExecCall) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, reads) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') {
        if (holder.launch && !holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      }
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.launch && !holder.ended ? [record()] : [], removed: 0, skipped: 0 })}\n` }
      if (c.script === 'files') return { stdout: result(n, { clip: 'ok' }) }
      if (c.script === 'standin') return standin === null ? { code: 1 } : { stdout: result(n, { clip: standin }) }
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

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-paste-tab-'))
  logs = []
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a helper tab whose CLI reads pictures through the stand-in', () => {
  it('its own connection acks screen and title, and its screen read goes on it', async () => {
    plugIn()
    const id = 'paste-tab-screen'
    const holder = holderFor(id)
    host(holder, {})
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title', 'paste']))
    const read = remoteTabScreen(id)
    expect(typeof read).toBe('function')
    const rows = await read!()
    expect(rows.cols).toBe(100)
    expect(rows.lines.length).toBe(rows.rows)
    expect(holder.screenReads).toBe(1)
    pty.kill()
    await pty.ended
  })

  it('its paste: the stand-in serves its CLI, Ctrl+V with no keybindings file there, and its picture by file.put', async () => {
    plugIn()
    const id = 'paste-tab-default'
    const holder = holderFor(id)
    host(holder, {})
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab.key).toEqual({ bytes: CTRL_V, chord: 'ctrl+v', from: 'default' })
    const stored = await tab.put(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'png')
    expect(stored.name).toMatch(PASTE_NAME_RE)
    expect(holder.pictures.map((p) => p.name)).toEqual([stored.name])
    pty.kill()
    await pty.ended
  })

  // 2.1.3-beta.25 plan phase 5: the data-control socket is Codex's; a
  // Claude Code tab's paste is the stand-in's, exactly as before.
  it('a holder that offers the data-control socket: a Claude Code launch never asks for it, and its paste is the stand-in\'s alone', async () => {
    plugIn()
    const id = 'paste-tab-no-socket'
    const holder = holderFor(id)
    holder.caps = [...OFFERS, 'wayland']
    host(holder, {})
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).not.toHaveProperty('wayland')
    expect(ssh.scripts()).not.toContain('wlsock')
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('dataControl')
    expect(tab).not.toHaveProperty('notAvailable')
    expect(pty.pasteByDataControl).toBe(false)
    expect(logs.filter((l) => l.includes('data-control'))).toEqual([])
    pty.kill()
    await pty.ended
  })

  // Lane MACP41 stage 5: a Linux holder has its picture part (it reads `pictures` and writes the stand-in's scripts itself) but does not
  // offer `picture` yet, so a launch from the app carries nothing about pictures and the app's own `files` exec still writes the
  // scripts: a Linux tab is as it was. (The same rule is the old-holder rule for a holder from before: by what a holder offers.)
  it('a Linux holder that offers wayland and not picture: the launch carries no pictures, and the files exec still writes the stand-in', async () => {
    plugIn()
    const id = 'paste-tab-no-pictures'
    const holder = holderFor(id)
    holder.caps = [...OFFERS]
    expect(holder.caps).toContain('wayland')
    expect(holder.caps).not.toContain('picture')
    host(holder, {})
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).not.toHaveProperty('pictures')
    expect(holder.launch).not.toHaveProperty('wayland')
    expect(ssh.scripts()).toContain('files')
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    const stored = await tab.put(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'png')
    expect(stored.name).toMatch(PASTE_NAME_RE)
    pty.kill()
    await pty.ended
  })

  it('the host account\'s rebound key: the chord its keybindings file binds, read at the tab\'s start', async () => {
    plugIn()
    const id = 'paste-tab-rebound'
    const holder = holderFor(id)
    host(holder, rebound)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(ssh.calls[0].stdin.toString().split('\n')).toContain('home .claude/keybindings.json')
    expect(remoteTabPaste(id)!.key).toEqual({ bytes: ESC_V, chord: 'alt+v', from: 'keybindings' })
    pty.kill()
    await pty.ended
  })
})

describe('a helper tab whose launch does not ask for the stand-in', () => {
  it('reads no screen, as before, and its paste is not served there', async () => {
    plugIn(false)
    const id = 'paste-tab-none'
    const holder = holderFor(id)
    host(holder, {})
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.attached!.ackedCaps).not.toContain('screen')
    expect(holder.attached!.ackedCaps).not.toContain('title')
    expect(remoteTabScreen(id)).toBeUndefined()
    expect(remoteTabPaste(id)!.standIn).toBe(false)
    pty.kill()
    await pty.ended
  })
})

describe('an attach to a session kept for the tab', () => {
  /** The tab's first start launches and is let go of (a quit); its next
   *  start (the app restarted) attaches, with the host's keybindings file now
   *  rebinding the key and the `standin` read answering `standin`. */
  async function reattached(id: string, standin: string | null) {
    plugIn()
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder, {}, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    host(holder, rebound, true, standin)
    forgetRemoteHelperTab(id)
    const reads = holder.screenReads
    const before = ssh.calls.length
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30) as unknown as RemoteHelperPty
    await until('attached again', () => holder.attached !== null)
    expect(second.attachedToKept).toBe(true)
    return { holder, second, reads, execs: ssh.calls.slice(before).map((c) => c.script) }
  }

  /** The app's paste route for the tab, a press from outside the terminal: its answer, and what it typed. */
  async function press(id: string): Promise<{ answer: unknown; typed: string[] }> {
    const typed: string[] = []
    const answer = await helperPasteRoute({
      tab: (sid) => remoteTabPaste(sid),
      readPicture: async () => ({ isEmpty: () => false, toPNG: () => Buffer.from([0x89, 0x50, 0x4e, 0x47]), toJPEG: () => Buffer.alloc(0) }),
      readCopiedImage: async () => ({ error: 'no-image' }),
      write: async () => 'written',
      door: async (_sid, key) => { typed.push(key); return { outcome: 'sent' } },
    }).paste(id, { press: { sessionId: id, chord: 'image', focused: false } })
    return { answer, typed }
  }

  it('reads the stand-in its session\'s own launch wrote: still there, its image paste works (the picture sent, the key read again typed), and no holder size is read before the attach', async () => {
    const id = 'paste-tab-kept'
    const { holder, second, reads, execs } = await reattached(id, 'ok')
    expect(execs).toEqual(['reads', 'field', 'hold', 'list', 'standin', 'bridge'])
    const read = ssh.calls.find((c) => c.script === 'standin')!
    expect(read.values.slice(3)).toEqual([remoteSessionId(id)])
    // A helper tab on another machine shows its replay as before: no size read first.
    await new Promise((r) => setTimeout(r, 50))
    expect(holder.screenReads).toBe(reads)
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title', 'paste']))
    const tab = remoteTabPaste(id)!
    expect(second.clipStandInReady).toBe(true)
    expect(tab.standIn).toBe(true)
    expect(tab.key).toEqual({ bytes: ESC_V, chord: 'alt+v', from: 'keybindings' })
    expect(logs.filter((l) => l.includes('clipboard stand-in'))).toEqual([])
    // The app's paste route for the tab: the picture to the session's folder there, then the key.
    const { answer, typed } = await press(id)
    expect(answer).toEqual({ outcome: 'sent' })
    expect(holder.pictures.map((p) => p.name)).toEqual([expect.stringMatching(PASTE_NAME_RE)])
    expect(typed).toEqual([ESC_V])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a kept session whose stand-in is not there (bin/ gone): image paste is not available, nothing sent or typed, and the log says why once', async () => {
    const id = 'paste-tab-kept-gone'
    const { holder, second, execs } = await reattached(id, 'no-bin')
    expect(execs).toEqual(['reads', 'field', 'hold', 'list', 'standin', 'bridge'])
    expect(second.clipStandInReady).toBe(false)
    expect(remoteTabPaste(id)!.standIn).toBe(false)
    expect(logs.filter((l) => l.includes('clipboard stand-in'))).toEqual([`[remote-helper] ${remoteSessionId(id)}: the clipboard stand-in of the session kept for this tab is not there on rocky.lan (no-bin); image paste in this tab is not available`])
    const { answer, typed } = await press(id)
    expect(answer).toEqual(notPasted('not-available'))
    expect(holder.pictures).toEqual([])
    expect(typed).toEqual([])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a host that does not answer the stand-in read: not available, said as no answer, and the attach goes on', async () => {
    const id = 'paste-tab-kept-silent'
    const { holder, second } = await reattached(id, null)
    expect(holder.attached).not.toBeNull()
    expect(second.clipStandInReady).toBe(false)
    expect(remoteTabPaste(id)!.standIn).toBe(false)
    expect(logs.filter((l) => l.includes('clipboard stand-in'))).toEqual([`[remote-helper] ${remoteSessionId(id)}: the clipboard stand-in of the session kept for this tab is not there on rocky.lan (no answer); image paste in this tab is not available`])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a host that holds the stand-in read: the attach waits for it no longer than its bound, then goes on, its image paste not available, said as no answer', async () => {
    expect(STANDIN_READ_MS).toBe(10_000)
    plugIn()
    const id = 'paste-tab-kept-stalled'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder, {}, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    host(holder, rebound, true)
    ssh.host.hang = (c) => c.script === 'standin'
    forgetRemoteHelperTab(id)
    // Only the timers are faked, and they run on with the clock, so the
    // start's own steps go as usual; the test moves the clock past the read's bound.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    try {
      const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30) as unknown as RemoteHelperPty
      await until('the stand-in read', () => ssh.calls.some((c) => c.script === 'standin'))
      const read = ssh.children[ssh.calls.findIndex((c) => c.script === 'standin')]
      // Short of its bound, the attach still waits for the read.
      await vi.advanceTimersByTimeAsync(STANDIN_READ_MS - 2_000)
      expect(read.killed).toBe(false)
      expect(holder.attached).toBeNull()
      // At its bound the read is ended and the attach goes on, long before
      // the 60 s any other exec may take.
      await vi.advanceTimersByTimeAsync(3_000)
      await until('attached again', () => holder.attached !== null)
      expect(read.killed).toBe(true)
      expect(second.attachedToKept).toBe(true)
      expect(second.clipStandInReady).toBe(false)
      expect(remoteTabPaste(id)!.standIn).toBe(false)
      expect(logs.filter((l) => l.includes('clipboard stand-in'))).toEqual([`[remote-helper] ${remoteSessionId(id)}: the clipboard stand-in of the session kept for this tab is not there on rocky.lan (no answer); image paste in this tab is not available`])
      second.kill()
      await until('let go again', () => holder.attached === null)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a kept session whose launch does not ask: no stand-in read or taken as there, and no screen read', async () => {
    plugIn(false)
    const id = 'paste-tab-kept-none'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder, {}, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    forgetRemoteHelperTab(id)
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30) as unknown as RemoteHelperPty
    await until('attached again', () => holder.attached !== null)
    expect(second.attachedToKept).toBe(true)
    expect(ssh.calls.map((c) => c.script)).not.toContain('standin')
    expect(remoteTabPaste(id)!.standIn).toBe(false)
    expect(holder.attached!.ackedCaps).not.toContain('screen')
    second.kill()
    await until('let go again', () => holder.attached === null)
  })
})

describe('no such tab', () => {
  it('nothing to paste through and no screen to read', () => {
    expect(remoteTabPaste('no-such-tab')).toBeNull()
    expect(remoteTabScreen('no-such-tab')).toBeUndefined()
  })
})
