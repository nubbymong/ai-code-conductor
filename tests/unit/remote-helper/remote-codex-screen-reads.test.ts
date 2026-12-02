/**
 * 2.1.3-beta.25 plan phase 3, fix round 1 (aicc_planning#481): a Codex tab
 * through the session helper on another machine types by reading its
 * holder's screen there, through the real remote driver
 * (src/main/remote-helper/session.ts) and Codex's real run screen
 * (src/main/providers/codex/session-screen.ts), against a fake holder whose
 * screen a fake Codex draws and a fake ssh:
 *
 * - the tab's own connection acks `screen` and `title` (its launch's
 *   readsScreen), at a launch and at an attach to a session kept for the tab;
 * - the run screen's read goes to the holder there (screenReads counts it);
 * - a prompt button's text, typed by Codex's composer rule once the holder's
 *   screen shows the ready, empty composer and the tab's own model, reaches
 *   the holder as typed input, then its Enter.
 *
 * The defect this catches (the fix round's blocker): the connection asked for
 * the screen only for the clipboard stand-in, which a Codex launch never
 * asks, so every read was refused and every door ended busy-timeout.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {}, logDebug: () => {} }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { SessionProvider, SessionRunScreen } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { openCodexScreen, feedCodexScreen, resizeCodexScreen, closeCodexScreen, hasCodexScreen, submitCodexText, readCodexScreenOnce, _resetCodexScreensForTest } from '../../../src/main/providers/codex/session-screen'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: null,
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  // A host where logind keeps a user's processes after a sign-out, so an SSH Persistent tab is kept there.
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' },
}
const OFFERS = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste']
const SSH_TAB: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: true }
const CODEX = { provider: 'codex' as const, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const } }
const GLYPH = String.fromCharCode(0x203a)
const DOT = String.fromCharCode(0xb7)
const CTRL_U = String.fromCharCode(0x15)

/** Codex's real run screen, as its package hands it to core. */
const runScreen = {
  open: (sessionId, o) => openCodexScreen(sessionId, o),
  feed: (sessionId, data) => feedCodexScreen(sessionId, data),
  resize: (sessionId, cols, rows) => resizeCodexScreen(sessionId, cols, rows),
  close: (sessionId) => closeCodexScreen(sessionId),
  has: (sessionId) => hasCodexScreen(sessionId),
  submit: (sessionId, text, o) => submitCodexText(sessionId, text, o),
} as SessionRunScreen
const provider = {
  id: 'codex', displayName: 'Codex', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: codexRemoteLaunch, runScreen,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({ remoteSessionsThroughHelper: true }),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    onOutput: () => {},
    log: () => {},
  })
}

/** The host for `holder`: a hold once launched exits 3 and list mode lists
 *  it (kept until it is ended, for `kept`). */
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

/** A fake Codex in `holder`: its screen the holder's (the composer, its
 *  placeholder dim while it is empty, and the footer naming `model`); typed
 *  text goes into the composer, Enter submits it, Ctrl+U clears it. */
function drawCodex(holder: FakeHolder, model: string): { submitted: string[] } {
  const submitted: string[] = []
  let composer = ''
  holder.onTyped = (bytes) => {
    const s = bytes.toString('utf8')
    if (s === '\r') { if (composer) submitted.push(composer); composer = '' }
    else if (s === CTRL_U) composer = ''
    else composer += s
  }
  holder.screenDrawn = () => [
    { text: '  Tip: New Build faster with Codex.' },
    { text: '' },
    composer ? { text: `${GLYPH} ${composer}` } : { text: `${GLYPH} Ask Codex to do anything`, typed: GLYPH },
    { text: '' },
    { text: `  ${model} medium ${DOT} ~/work` },
  ]
  return { submitted }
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

const PROMPT = 'Run the tests and say what failed'

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-codex-screen-'))
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  _resetCodexScreensForTest()
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Codex tab on another machine reads its holder\'s screen there to type', () => {
  it('at a launch: its connection acks screen and title, the read goes to the holder, and a prompt button\'s text reaches it, then Enter', async () => {
    const id = 'codex-screen-launch'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const codex = drawCodex(holder, 'gpt-5.5')
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title']))
    // The run screen reads the holder's screen there.
    const reads = holder.screenReads
    const shot = await readCodexScreenOnce(id)
    expect(shot).not.toBeNull()
    expect(shot!.lines.some((l) => l.text.endsWith(`gpt-5.5 medium ${DOT} ~/work`))).toBe(true)
    expect(holder.screenReads).toBeGreaterThan(reads)
    // A prompt button's text: typed at the ready, empty composer, confirmed, then Enter.
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    await until('the Enter', () => codex.submitted.length > 0)
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual([PROMPT, '\r'])
    expect(codex.submitted).toEqual([PROMPT])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('at an attach to a session kept for the tab: its connection acks screen and title too, and a text reaches the session it kept', async () => {
    const id = 'codex-screen-kept'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder, true)
    const codex = drawCodex(holder, 'gpt-5.5')
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    first.kill()
    await until('let go', () => holder.attached === null)
    forgetRemoteHelperTab(id)
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('attached again', () => holder.attached !== null)
    expect(second.attachedToKept).toBe(true)
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title']))
    const reads = holder.screenReads
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(holder.screenReads).toBeGreaterThan(reads)
    await until('the Enter', () => codex.submitted.length > 0)
    expect(codex.submitted).toEqual([PROMPT])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('a footer that names another model than the tab\'s: nothing is typed (the stricter check, over the real driver)', async () => {
    const id = 'codex-screen-other-model'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    drawCodex(holder, 'gpt-4o-mini')
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 800 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    expect(holder.screenReads).toBeGreaterThan(0)
    expect(holder.input).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })
})
