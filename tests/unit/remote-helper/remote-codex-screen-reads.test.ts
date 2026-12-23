/**
 * 2.1.3-beta.25 plan phase 3, fix round 1: a Codex tab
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
/** The version each open of the screen was told its run started with, read when asked. */
const started: Array<() => string | null | undefined> = []
const runScreen = {
  open: (sessionId, o) => { started.push(() => o.startedVersion?.()); openCodexScreen(sessionId, o) },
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

function plugIn(extra: Partial<Parameters<typeof setRemoteHelperDeps>[0] & object> = {}): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    ...extra,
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
/** The tab's signals (index.ts notingTyping reads its status lines and hook
 *  events), inert. */
const SIGNALS = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }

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
    // The version of the Codex this launch started, as the machine's Check read it.
    await until('the version', () => started.at(-1)?.() === MACHINE.codex!.version)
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
    // What a kept session was started as is not known to this attach.
    expect(started.at(-1)?.() ?? null).toBeNull()
    expect(holder.attached!.ackedCaps).toEqual(expect.arrayContaining(['screen', 'title']))
    const reads = holder.screenReads
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(holder.screenReads).toBeGreaterThan(reads)
    await until('the Enter', () => codex.submitted.length > 0)
    expect(codex.submitted).toEqual([PROMPT])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })

  it('once its status line has reported the run\'s model, a footer that names another model than the tab\'s is no reason: the composer is typed into (#880, over the real driver)', async () => {
    const id = 'codex-screen-other-model'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    const statuses: unknown[] = []
    plugIn({ signals: { ...SIGNALS, status: (_sid: string, line: unknown) => { statuses.push(line) } } as never })
    host(holder)
    const codex = drawCodex(holder, 'gpt-4o-mini')
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null && holder.attached.ackedCaps.includes('status'))
    holder.attached!.sendJson({ t: 'status', seq: 1, payload: { model: 'gpt-5.5' } })
    await until('the status line', () => statuses.length === 1)
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    expect(holder.screenReads).toBeGreaterThan(0)
    await until('the Enter', () => codex.submitted.length > 0)
    expect(codex.submitted).toEqual([PROMPT])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })
})

/**
 * Codex's offer of a newer model in an account's first
 * session ("Meet <model>": 1. Try new model, 2. Use existing model), and its
 * screens after "Try new model": the footer names the offered model (by its
 * display name, as Codex 0.157.1 names a model its catalogue knows), one the
 * tab was not told about, and Codex reports the run's model only after the
 * first turn. The offer's rows are the ones the remote paste check's CI run
 * drew (codex-screen-p41.test.ts); the model's names are that fixture's.
 */
describe('a Codex tab whose run took the offer of a newer model (#506)', () => {
  const OFFERED = 'GPT-6 Sol'
  const BULLET = String.fromCharCode(0x2022)
  const OFFER = [
    '',
    `  Meet ${OFFERED}`,
    '',
    '  Our latest Sol is more intelligent and more efficient so your usage limits go further. This model is a great daily',
    '  driver for complex tasks, especially coding.',
    '',
    `${GLYPH} 1. Try new model`,
    '  2. Use existing model',
    '',
    `  enter/esc confirm ${DOT} ctrl+c quit`,
  ]
  type Shown = 'offer' | 'composer' | 'busy' | 'blocked'
  /** A fake Codex in `holder` on the offered model: `shown` says which
   *  screen it draws; typed text goes in the composer, Enter submits it. */
  function drawOffered(holder: FakeHolder): { submitted: string[]; shown: Shown } {
    const codex = { submitted: [] as string[], shown: 'offer' as Shown }
    let composer = ''
    holder.onTyped = (bytes) => {
      const s = bytes.toString('utf8')
      if (codex.shown !== 'composer') return
      if (s === '\r') { if (composer) codex.submitted.push(composer); composer = '' }
      else if (s === CTRL_U) composer = ''
      else composer += s
    }
    holder.screenDrawn = () => {
      if (codex.shown === 'offer') return OFFER.map((text) => ({ text }))
      const footer = { text: `  ${OFFERED} medium ${DOT} ~/work` }
      const input = composer ? { text: `${GLYPH} ${composer}` } : { text: `${GLYPH} Ask Codex to do anything`, typed: GLYPH }
      // A turn running: its status row above the composer.
      if (codex.shown === 'busy') return [{ text: `${BULLET} Working (2s ${BULLET} esc to interrupt)` }, { text: '' }, input, { text: '' }, footer]
      // A question of Codex's on screen over its composer and footer.
      if (codex.shown === 'blocked') return [...OFFER.slice(6, 8).map((text) => ({ text })), { text: '' }, input, { text: '' }, footer]
      return [{ text: '  Tip: New Build faster with Codex.' }, { text: '' }, input, { text: '' }, footer]
    }
    return codex
  }

  it('a prompt button\'s text reaches its ready composer before Codex has reported a model, then Enter', async () => {
    const id = 'codex-screen-offered'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const codex = drawOffered(holder)
    codex.shown = 'composer'
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    await until('the Enter', () => codex.submitted.length > 0)
    expect(holder.input.map((b) => b.toString('utf8'))).toEqual([PROMPT, '\r'])
    expect(codex.submitted).toEqual([PROMPT])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a turn running, or a question of Codex\'s on screen, over a footer naming that model: nothing is typed', async () => {
    const id = 'codex-screen-offered-not-ready'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    host(holder)
    const codex = drawOffered(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    codex.shown = 'busy'
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 800 })).toEqual({ delivered: false, reason: 'busy-timeout' })
    codex.shown = 'blocked'
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 800 })).toEqual({ delivered: false, reason: 'prompt-on-screen' })
    codex.shown = 'offer'
    expect((await submitCodexText(id, PROMPT, { readyWaitMs: 800 })).delivered).toBe(false)
    expect(holder.screenReads).toBeGreaterThan(0)
    expect(holder.input).toEqual([])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a Plan mode launch\'s /plan waits through the offer and is typed once Try new model is answered', async () => {
    const id = 'codex-screen-offered-plan'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    const firsts: Array<{ delivered: boolean }> = []
    // The session input module's door, here Codex's own submit primitive: what
    // is under test is the ready check it waits on (the door's command
    // confirmation is session-input-first-command.test.ts's).
    plugIn({
      typeFirstCommand: (sid: string, text: string, o: { readyWaitMs: number; stillWanted: () => boolean }) =>
        submitCodexText(sid, text, { readyWaitMs: o.readyWaitMs, stillWanted: o.stillWanted }).then((r) => { firsts.push(r); return r }),
    })
    host(holder)
    const codex = drawOffered(holder)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, provider: 'codex', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'plan' } }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    await until('a read of the offer', () => holder.screenReads > 1)
    expect(holder.input).toEqual([])
    // The user answers Try new model: Codex's composer, its footer on the offered model.
    codex.shown = 'composer'
    await until('the /plan', () => firsts.length > 0, 8_000)
    expect(firsts).toEqual([{ delivered: true }])
    await until('the Enter', () => codex.submitted.length > 0)
    expect(codex.submitted).toEqual(['/plan'])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('once Codex reports the run\'s model, the footer naming it reads ready, and another model is no reason either (#880)', async () => {
    const id = 'codex-screen-offered-reported'
    forgetRemoteHelperTab(id)
    const holder = holderFor(id)
    const statuses: unknown[] = []
    plugIn({ signals: { ...SIGNALS, status: (_sid: string, line: unknown) => { statuses.push(line) } } as never })
    host(holder)
    const codex = drawOffered(holder)
    codex.shown = 'composer'
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null && holder.attached.ackedCaps.includes('status'))
    // The status line names the run's model by its id.
    holder.attached!.sendJson({ t: 'status', seq: 1, payload: { model: 'gpt-6-sol' } })
    await until('the status line', () => statuses.length === 1)
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    await until('the Enter', () => codex.submitted.length > 0)
    expect(codex.submitted).toEqual([PROMPT])
    // A footer on a model neither the config nor the status line names.
    const drawn = holder.screenDrawn!
    holder.screenDrawn = () => drawn().map((l) => (l.text.includes(OFFERED) ? { ...l, text: l.text.replace(OFFERED, 'gpt-4o-mini') } : l))
    expect(await submitCodexText(id, PROMPT, { readyWaitMs: 5_000 })).toEqual({ delivered: true })
    await until('the second Enter', () => codex.submitted.length > 1)
    expect(codex.submitted).toEqual([PROMPT, PROMPT])
    pty.kill()
    await until('the holder to end', () => holder.ended)
  })
})

/**
 * 2.1.3-beta.35 lane CXSB, review round 2: the run screen's sandbox port,
 * as the remote helper hands it to Codex's run screen
 * (src/main/remote-helper/index.ts openRemoteRunScreen). A state goes to the
 * window that started the tab, on its status message, while the tab's
 * terminal is this run; once it is not (its terminal ended), a state is not
 * sent and the state's end still is; a window that is gone gets nothing.
 */
describe('a Codex tab on another machine: its run\'s sandbox port', () => {
  it('a state to the tab\'s own window while its terminal is this run; after that only the end', async () => {
    const id = 'codex-screen-sandbox-port'
    forgetRemoteHelperTab(id)
    const opened: Array<Parameters<SessionRunScreen['open']>[1]> = []
    registerProvider({ ...provider, runScreen: { ...runScreen, open: (sid, o) => { opened.push(o); return openCodexScreen(sid, o) } } } as SessionProvider)
    const holder = holderFor(id)
    host(holder)
    drawCodex(holder, 'gpt-5.5')
    const sends: Array<[string, unknown]> = []
    let destroyed = false
    const tabWin = { webContents: { send: (ch: string, payload: unknown) => { sends.push([ch, payload]) } }, isDestroyed: () => destroyed }
    const sandboxSends = () => sends.filter(([, p]) => typeof p === 'object' && p !== null && 'sandboxState' in p)
    const pty = remoteHelperPty(tabWin, id, { ssh: SSH_TAB, ...CODEX }, 100, 30) as unknown as RemoteHelperPty
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(opened).toHaveLength(1)
    const port = opened[0].remote?.sandbox
    expect(typeof port).toBe('function')
    port!({ kind: 'setup-menu', since: 7 })
    expect(sandboxSends()).toEqual([['statusline:update', { sessionId: id, sandboxState: { kind: 'setup-menu', since: 7 } }]])
    pty.kill()
    await until('the holder to end', () => holder.ended)
    // The tab's terminal is no longer this run: a state is not sent, its end is.
    port!({ kind: 'setup-failed', since: 8 })
    expect(sandboxSends()).toHaveLength(1)
    port!(null)
    expect(sandboxSends()).toEqual([
      ['statusline:update', { sessionId: id, sandboxState: { kind: 'setup-menu', since: 7 } }],
      ['statusline:update', { sessionId: id, sandboxState: null }],
    ])
    destroyed = true
    port!(null)
    expect(sandboxSends()).toHaveLength(2)
  })
})
