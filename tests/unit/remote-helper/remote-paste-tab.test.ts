/**
 * What a helper tab gives the paste route (plan 2.1.3-beta.21, block 5.1, its
 * App bullet; ADR-032), with a fake holder and a fake ssh:
 *
 * - a tab whose CLI reads its pictures through the clipboard stand-in (its
 *   launch names how it reads one, on a Linux host) reads its holder's screen for the paste's
 *   placeholder: its own connection acks `screen` and `title` when the holder
 *   offers them, and the read goes on that connection (remoteTabScreen);
 *   a tab whose launch does not ask reads none, as before;
 * - its paste (remoteTabPaste): whether the stand-in serves its CLI, the key
 *   its launch gave from the host's own keybindings file (a rebound chord
 *   included), and its picture sent by file.put;
 * - an attach to a session kept for the tab (an SSH Persistent tab after the
 *   app restarts): no files exec runs at an attach, and (lane MACP41, stage 6)
 *   nothing is read of a stand-in or a socket either: the holder says in its
 *   hello what it takes (`picture`, or from before `clipboard` or `wayland`),
 *   and the tab is served by that alone. Its image paste works, the picture
 *   sent by file.put and the key typed; a holder that offers none: not
 *   available, the paste route sends nothing and types nothing, never a path.
 *   The key is read again at this start, and the holder's size is read
 *   before the attach, as a tab on this computer reads it (2.1.3-beta.43,
 *   #877); a kept session whose launch does not ask reads the screen for
 *   that size alone, with no title;
 * - no such tab: nothing.
 * Red on e89996bb: no screen read on a helper tab's connection, no key, no
 * route port. Mutants this must catch: no size read before a kept attach;
 * the tab taken as served for a launch that does not ask; a kept attach
 * that runs an exec of the app's own stand-in (`standin`).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabPaste, remoteTabScreen, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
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
/** What a Linux holder of 2.1.3-beta.42 offers: `picture` (lane MACP41's rule is by what a holder offers, never by its system). */
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'picture']
/** What a Linux holder kept from 2.1.3-beta.25 to beta.41 offers: its own stand-in and socket serve the tab, a PNG only for Codex. */
const KEPT_OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app', 'wayland']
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
  const remoteLaunch = asks ? claudeRemoteLaunch : { ...claudeRemoteLaunch, launch: (...a: Parameters<typeof claudeRemoteLaunch.launch>) => ({ ...claudeRemoteLaunch.launch(...a), pictures: undefined }) }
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

/** The host for `holder`: the reads answer `reads`; a hold once launched exits 3 and list mode lists it
 *  (kept until it is ended, for `kept`). There is no `standin` answer: the app reads none. */
function host(holder: FakeHolder, reads: Record<string, string>, kept = false): void {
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
      if (c.script === 'files') return { stdout: result(n, {}) }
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

function holderFor(id: string, caps: readonly string[] = OFFERS): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = [...caps]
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

  // 2.1.3-beta.25 plan phase 5: the data-control socket is Codex's; a Claude Code tab's paste is the stand-in's. Lane MACP41, stage 6:
  // the holder makes both from what the launch says, so a Claude Code launch says `programs` and never asks for a socket.
  it('a holder that offers picture: a Claude Code launch says programs, never asks for a socket, and the app writes no stand-in', async () => {
    plugIn()
    const id = 'paste-tab-no-socket'
    const holder = holderFor(id)
    host(holder, {})
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).toMatchObject({ pictures: 'programs' })
    expect(holder.launch).not.toHaveProperty('wayland')
    expect(ssh.scripts()).not.toContain('wlsock')
    expect(ssh.scripts()).not.toContain('standin')
    expect(ssh.calls.find((c) => c.script === 'files')!.values.slice(3)).toHaveLength(2)
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab).not.toHaveProperty('pngOnly')
    expect(tab).not.toHaveProperty('notAvailable')
    expect(pty.pasteByPngOnly).toBe(false)
    pty.kill()
    await pty.ended
  })

  // Lane MACP41 stage 6: a Linux holder kept from beta.25 to beta.41 offers `wayland` and not `picture`: it is sent no `pictures`
  // (it would refuse the field) and the app writes it nothing; its own scripts serve the tab. (The rule is by what a holder offers.)
  it('a Linux holder that offers wayland and not picture: the launch carries no pictures, and the tab is served by that holder\'s own scripts', async () => {
    plugIn()
    const id = 'paste-tab-no-pictures'
    const holder = holderFor(id, KEPT_OFFERS)
    expect(holder.caps).toContain('wayland')
    expect(holder.caps).not.toContain('picture')
    host(holder, {})
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).not.toHaveProperty('pictures')
    expect(holder.launch).not.toHaveProperty('wayland')
    expect(ssh.calls.find((c) => c.script === 'files')!.values.slice(3)).toHaveLength(2)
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
   *  rebinding the key. */
  async function reattached(id: string, caps: readonly string[] = OFFERS) {
    plugIn()
    forgetRemoteHelperTab(id)
    const holder = holderFor(id, caps)
    host(holder, {}, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    host(holder, rebound, true)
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

  it('a holder that offers picture: nothing is read of a stand-in, its image paste works (the picture sent, the key read again typed), and no holder size is read before the attach', async () => {
    const id = 'paste-tab-kept'
    const { holder, second, reads, execs } = await reattached(id)
    expect(execs).toEqual(['reads', 'field', 'hold', 'list', 'bridge'])
    // A helper tab on another machine shows its replay as before: no size read first.
    await new Promise((r) => setTimeout(r, 50))
    expect(holder.screenReads).toBe(reads)
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title', 'paste']))
    const tab = remoteTabPaste(id)!
    expect(tab.standIn).toBe(true)
    expect(tab.key).toEqual({ bytes: ESC_V, chord: 'alt+v', from: 'keybindings' })
    expect(logs.filter((l) => l.includes('stand-in'))).toEqual([])
    // The app's paste route for the tab: the picture to the session's folder there, then the key.
    const { answer, typed } = await press(id)
    expect(answer).toEqual({ outcome: 'sent' })
    expect(holder.pictures.map((p) => p.name)).toEqual([expect.stringMatching(PASTE_NAME_RE)])
    expect(typed).toEqual([ESC_V])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a holder kept from before (it offers wayland): the same, served by its own scripts, and nothing is read of them', async () => {
    const id = 'paste-tab-kept-old'
    const { holder, second, execs } = await reattached(id, KEPT_OFFERS)
    expect(execs).toEqual(['reads', 'field', 'hold', 'list', 'bridge'])
    expect(remoteTabPaste(id)!.standIn).toBe(true)
    const { answer } = await press(id)
    expect(answer).toEqual({ outcome: 'sent' })
    expect(holder.pictures).toHaveLength(1)
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a holder that offers none of them: not available, saying to start the tab again, nothing sent or typed, and the log says why once at each start', async () => {
    const id = 'paste-tab-kept-none-offered'
    const { holder, second, execs } = await reattached(id, OFFERS.filter((c) => c !== 'picture'))
    expect(execs).toEqual(['reads', 'field', 'hold', 'list', 'bridge'])
    expect(remoteTabPaste(id)!.standIn).toBe(false)
    expect(remoteTabPaste(id)!.notAvailable).toMatch(/^Image paste is not available in this tab: the session helper holding this tab is from an earlier version/)
    // One line for the launch and one for the attach (each start reads its holder's hello again).
    expect(logs.filter((l) => l.includes('offers no way to paste a picture'))).toHaveLength(2)
    const { answer, typed } = await press(id)
    expect(answer).toEqual({ ...notPasted('not-available'), note: remoteTabPaste(id)!.notAvailable })
    expect(holder.pictures).toEqual([])
    expect(typed).toEqual([])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a kept session whose launch does not ask: no stand-in taken as there, and no screen read', async () => {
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
    // The screen is asked for the holder's size alone (#877): no title, so nothing else reads it.
    expect(holder.attached!.ackedCaps).toContain('screen')
    expect(holder.attached!.ackedCaps).not.toContain('title')
    expect(holder.screenReads).toBe(1)
    expect(remoteTabScreen(id)).toBeUndefined()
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
