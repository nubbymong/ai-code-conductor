/**
 * 2.1.3-beta.25 plan phase 3: typing into a Codex tab
 * through the session helper on another machine. The remote helper module
 * (src/main/remote-helper/index.ts) opens the tab's provider's run screen at
 * its start, read from its holder there (`remote`), never a pane, so every
 * door that types into it (the Watchdog's retry, prompt buttons and
 * broadcast, canvas notes) has a screen to read; the footer check names the
 * tab's own model. A Plan mode launch's /plan (RemoteLaunch.firstCommand) is
 * typed at the CLI's first ready prompt as one of its commands (through the
 * session input module's door, session-input-first-command.test.ts), once, on a
 * launch only; never on an attach to a session kept for the tab, never once
 * the tab is closed. Fix round 1: when it was not sent while the tab is still
 * the same one, the tab is told why (pty:planModeNote), in the words of the
 * Plan mode note a launch on this computer shows.
 *
 * Against section 3.1's helper contract with a fake holder and a fake ssh,
 * as remote-watchdog.test.ts.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const H = vi.hoisted(() => ({ logs: [] as string[] }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { H.logs.push(m) }, logWarn: (m: string) => { H.logs.push(m) }, logError: (m: string) => { H.logs.push(m) }, logDebug: () => {},
}))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { ProviderRemoteLaunch, SessionProvider, SessionRunScreen } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { FIRST_COMMAND_WAIT_MS } from '../../../src/main/session-input/first-command'
import { remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'
import { readCodexScreen, codexCommandTyped, codexFooterModels, type ScreenLine, codexFooterReading } from '../../../src/shared/codex-screen'
import { codexModelNames } from '../../../src/shared/model-registry'
import { getRegistry } from '../../../src/main/model-registry-service'

/** CXF38: the stricter check's models once a model is reported: the tab's
 *  own, then every name the registry's Codex models go by. */
const tabModelsOf = (own: readonly string[]) => codexFooterModels([...own, ...codexModelNames(getRegistry())], { unlisted: false })

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const INSTALL = 'f'.repeat(32)

type OpenOpts = Parameters<SessionRunScreen['open']>[1]
type FirstOpts = { readyWaitMs: number; stillWanted: () => boolean }

const opened: Array<[string, OpenOpts]> = []
const submits: Array<[string, string, FirstOpts]> = []

/** The tab's provider: a remote launch that names a first command for a Plan
 *  mode launch, and a run screen that records what core asks of it. */
const remoteLaunch: ProviderRemoteLaunch = {
  helperOnly: true,
  hostReads: () => [],
  // A status line of the model alone (the tab's signals, when given, ask for it).
  statusLine: (p) => (typeof p.model === 'string' ? { model: p.model } : null),
  launch: (o) => ({
    program: '/usr/bin/fake-cli', args: [], env: {}, files: [], statusKeep: ['model'], hookKeep: ['hook_event_name'],
    ...(o.codexOptions?.permissionsPreset === 'plan' ? { firstCommand: '/plan' } : {}),
  }),
}
const runScreen = {
  open: (sessionId: string, o: OpenOpts) => { opened.push([sessionId, o]) },
  feed: () => {}, resize: () => {}, close: () => {}, has: () => true,
} as unknown as SessionRunScreen
const provider = {
  id: 'codex', displayName: 'The remote CLI', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch, runScreen,
} as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
/** What main sent the window, by channel (fix round 1: the Plan mode note). */
const sent: Array<[string, unknown]> = []
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false }

function plugIn(holder: FakeHolder, extra: Partial<Parameters<typeof setRemoteHelperDeps>[0] & object> = {}): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` } satisfies HolderRecord)}\n` }
      return { code: 1 }
    },
    bridge: () => holder.connect(),
  }
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => MACHINE, installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => H.logs.push(m),
    // The session input module's door (session-input submitFirstCommand), recorded.
    typeFirstCommand: (sessionId, text, o) => { submits.push([sessionId, text, o]); return Promise.resolve({ delivered: true }) },
    ...extra,
  })
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-codex-typing-'))
  H.logs.length = 0
  opened.length = 0
  submits.length = 0
  sent.length = 0
  registerProvider(provider)
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('typing into a Codex tab on another machine', () => {
  it('its run screen opens at its start, read from its holder there, the footer read for any model until Codex reports the model of the run (#506)', async () => {
    const id = 'codex-typing-open'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(holder)
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-5.5' } }, 100, 30)
    expect(pty).not.toBeNull()
    expect(opened.map(([sid]) => sid)).toEqual([id])
    const o = opened[0][1]
    expect(typeof o.remote?.read).toBe('function')
    // The config's model is not yet known to be the run's
    // (Codex's first-session offer can start it on a newer one), so none is
    // named until the status line reports one.
    expect(o.remote?.models()).toBeNull()
    expect(o.held).toBeUndefined()
    // It writes into the tab's terminal, and is current while that is the tab's.
    await until('the attach', () => holder.attached !== null)
    expect(o.current()).toBe(true)
    // A standard launch types no first command.
    await new Promise((r) => setTimeout(r, 100))
    expect(submits).toEqual([])
    pty!.kill()
    expect(o.current()).toBe(false)
    await until('the holder to end', () => holder.ended)
  })

  it('a Plan mode launch has /plan typed at the first ready prompt, once, as a command, while the tab is open', async () => {
    const id = 'codex-typing-plan'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(holder)
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'plan' } }, 100, 30)
    expect(submits).toEqual([])
    await until('the first command', () => submits.length > 0)
    expect(submits.map(([sid, text, o]) => [sid, text, o.readyWaitMs])).toEqual([[id, '/plan', FIRST_COMMAND_WAIT_MS]])
    const wanted = submits[0][2].stillWanted
    expect(wanted()).toBe(true)
    holder.output('more output')
    await new Promise((r) => setTimeout(r, 100))
    expect(submits).toHaveLength(1)
    pty!.kill()
    expect(wanted()).toBe(false)
    await until('the holder to end', () => holder.ended)
  })
})

// The tab's signals: what its hook events and status lines say, noted by the
// remote helper module for the typing doors (index.ts notingTyping).
describe("what the tab's signals tell the typing doors", () => {
  const events: string[] = []
  const lines: Array<Record<string, unknown>> = []
  const signals = {
    toolsServed: () => false,
    status: (_id: string, line: Record<string, unknown>) => { lines.push(line) },
    event: (_id: string, e: { kind: string }) => { events.push(e.kind) },
    serve: () => false,
    ended: () => {},
  }
  beforeEach(() => { events.length = 0; lines.length = 0 })

  it('a prompt sent before the first ready prompt (its UserPromptSubmit event) leaves /plan untyped', async () => {
    const id = 'codex-typing-prompt-first'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(holder, { signals: signals as never })
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'plan' } }, 100, 30)
    await until('the first command', () => submits.length > 0)
    const wanted = submits[0][2].stillWanted
    expect(wanted()).toBe(true)
    holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit' })
    await until('the event', () => events.includes('UserPromptSubmit'))
    expect(wanted()).toBe(false)
    pty!.kill()
    await until('the holder to end', () => holder.ended)
  })

  it("the model its status line reports turns the footer check on, with the config's; one of another shape does not (#506)", async () => {
    const id = 'codex-typing-status-model'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'status']
    plugIn(holder, { signals: signals as never })
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-5.5' } }, 100, 30)
    await until('the attach', () => holder.attached !== null && holder.attached.ackedCaps.includes('status'))
    const o = opened.find(([sid]) => sid === id)![1]
    expect(o.remote?.models()).toBeNull()
    // A model of another shape is no report: the footer is still read for any model.
    holder.attached!.sendJson({ t: 'status', seq: 1, payload: { model: '/home/dev/.codex/auth.json' } })
    await until('the first status line', () => lines.length === 1)
    expect(o.remote?.models()).toBeNull()
    holder.attached!.sendJson({ t: 'status', seq: 2, payload: { model: 'gpt-5.4-mini' } })
    await until('the status line', () => lines.length === 2)
    expect(o.remote?.models()).toEqual(tabModelsOf(['gpt-5.5', 'gpt-5.4-mini']))
    holder.attached!.sendJson({ t: 'status', seq: 3, payload: { model: '/home/dev/.codex/auth.json' } })
    await until('the third status line', () => lines.length === 3)
    expect(o.remote?.models()).toEqual(tabModelsOf(['gpt-5.5', 'gpt-5.4-mini']))
    pty!.kill()
    await until('the holder to end', () => holder.ended)
  })

  // CXF38 (2.1.3-beta.38) step 1.1: the stricter check, after a report, reads
  // every name of the registry's Codex models as the tab's own, so a model
  // picked in Codex's own picker since the last report (here: reported
  // gpt-6-astra, the footer now on GPT-6.2-Sol, a model the registry lists) is
  // typed into; a name on no list is still refused until Codex reports it.
  it('after a report, a footer naming another model the registry lists is typed into; a name on no list is read by no footer', async () => {
    const id = 'codex-typing-picked-since'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'status']
    plugIn(holder, { signals: signals as never })
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-6-astra' } }, 100, 30)
    await until('the attach', () => holder.attached !== null && holder.attached.ackedCaps.includes('status'))
    const o = opened.find(([sid]) => sid === id)![1]
    holder.attached!.sendJson({ t: 'status', seq: 1, payload: { model: 'gpt-6-astra' } })
    await until('the status line', () => lines.length === 1)
    const screenOf = (footer: string): ScreenLine[] => [{ text: '\u203a Ask Codex to do anything', typed: '\u203a' }, { text: footer, typed: footer }]
    const picked = screenOf('  GPT-6.2-Sol xhigh \u00b7 ~/work')
    expect(readCodexScreen(picked, o.remote!.models()).screen).toBe('ready')
    const typed: ScreenLine[] = [{ text: '\u203a /compact', typed: '\u203a /compact' }, picked[1]]
    expect(codexCommandTyped(typed, '/compact', o.remote!.models())).toBe(true)
    expect(codexFooterReading(screenOf('  Unlisted-Model xhigh \u00b7 ~/work'), o.remote!.models())).toBeNull()
    pty!.kill()
    await until('the holder to end', () => holder.ended)
  })

  it('a start again (a Restart) forgets the model the earlier run reported: its footer is read for any model until this run reports its own (#506)', async () => {
    const id = 'codex-typing-status-restart'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'status']
    plugIn(holder, { signals: signals as never })
    const first = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-5.5' } }, 100, 30)
    await until('the attach', () => holder.attached !== null && holder.attached.ackedCaps.includes('status'))
    holder.attached!.sendJson({ t: 'status', seq: 1, payload: { model: 'gpt-5.4-mini' } })
    await until('the status line', () => lines.length === 1)
    expect(opened.filter(([sid]) => sid === id)[0][1].remote?.models()).toEqual(tabModelsOf(['gpt-5.5', 'gpt-5.4-mini']))
    first!.kill()
    await until('the holder to end', () => holder.ended)
    // The tab is not closed (no forget): its next start is a Restart.
    const again = new FakeHolder(remoteSessionId(id), id, store)
    again.caps = [...again.caps, 'status']
    plugIn(again, { signals: signals as never })
    const second = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-5.5' } }, 100, 30)
    await until('the second attach', () => again.attached !== null)
    const runs = opened.filter(([sid]) => sid === id)
    expect(runs).toHaveLength(2)
    expect(runs[1][1].remote?.models()).toBeNull()
    second!.kill()
    await until('the second holder to end', () => again.ended)
  })
})

// Fix round 1: a /plan not sent is told to the tab (pty:planModeNote), so the
// note above its terminal says Plan mode is not on, as a launch here says it.
describe('a Plan mode /plan that was not sent', () => {
  type Answer = (o: FirstOpts & { interrupted?: () => void }) => Promise<{ delivered: true } | { delivered: false; reason: 'busy-timeout' | 'prompt-on-screen' | 'session-gone' | 'not-drawn'; why?: 'starting' }>
  async function planLaunch(id: string, answer: Answer) {
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    let release: () => void = () => {}
    const asked = new Promise<void>((r) => { release = r })
    plugIn(holder, {
      typeFirstCommand: (sessionId, text, o) => { submits.push([sessionId, text, o]); return asked.then(() => answer(o)) },
    })
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'plan' } }, 100, 30)!
    await until('the first command', () => submits.length > 0)
    return { holder, pty, answer: release }
  }
  const notes = (id: string) => sent.filter(([ch]) => ch === `pty:planModeNote:${id}`).map(([, d]) => d)

  const cases: Array<[string, Answer, string]> = [
    ['its prompt did not come in time', async () => ({ delivered: false, reason: 'busy-timeout' }), 'timeout'],
    ["a question of the CLI's was up", async () => ({ delivered: false, reason: 'prompt-on-screen' }), 'blocked'],
    ["the prompt was taken first (the user's typing, or a turn on screen)", async (o) => { o.interrupted?.(); return { delivered: false, reason: 'session-gone' } }, 'interrupted'],
    ['it could not be confirmed', async () => ({ delivered: false, reason: 'not-drawn' }), 'unreadable'],
    ['the CLI was still starting each time', async () => ({ delivered: false, reason: 'not-drawn', why: 'starting' }), 'starting'],
    ['the typing itself failed', async () => { throw new Error('the run screen went away') }, 'not-sent'],
  ]
  for (const [n, [what, answer, why]] of cases.entries()) {
    it(`${what}: the tab is told "${why}"`, async () => {
      const id = `codex-plan-note-${n}-${why}`
      const t = await planLaunch(id, answer)
      t.answer()
      await until('the note', () => notes(id).length > 0)
      expect(notes(id)).toEqual([why])
      t.pty.kill()
      await until('the holder to end', () => t.holder.ended)
    })
  }

  it('sent: nothing is told; and a tab closed before the answer is told nothing', async () => {
    const id = 'codex-plan-note-sent'
    const ok = await planLaunch(id, async () => ({ delivered: true }))
    ok.answer()
    await new Promise((r) => setTimeout(r, 100))
    expect(notes(id)).toEqual([])
    ok.pty.kill()
    await until('the holder to end', () => ok.holder.ended)
    const gone = 'codex-plan-note-gone'
    const late = await planLaunch(gone, async () => ({ delivered: false, reason: 'busy-timeout' }))
    await new Promise((r) => setTimeout(r, 100))
    late.pty.kill()
    late.answer()
    await new Promise((r) => setTimeout(r, 100))
    expect(notes(gone)).toEqual([])
    await until('the holder to end', () => late.holder.ended)
  })
})

// Fix round 2: an SSH Persistent tab attached again to the session kept for
// it (a restored tab, or a Re-attach) launched nothing, so its running
// conversation never has the Plan mode launch's /plan typed into it.
describe('a Plan mode tab attached to the session kept for it', () => {
  /** A machine that keeps a user's processes past a sign-out, so an SSH Persistent tab is kept there. */
  const KEEPS: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: 'root', linger: 'no' } }
  const PERSISTENT: SSHOptions = { ...SSH_TAB, detachable: true }
  const PLAN = { provider: 'codex' as const, codexOptions: { permissionsPreset: 'plan' as const } }

  /** The host for `holder`: a hold once launched exits 3 and list mode lists it, kept until it is ended. */
  function keptHost(holder: FakeHolder): void {
    const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' })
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

  it('its launch has /plan typed once; its attach again types nothing into the session it kept', async () => {
    const id = 'codex-typing-plan-kept'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'away']
    // The Watchdog's arming marks each attach's start (the same moment a first command is typed at).
    const armed: string[] = []
    plugIn(holder, {
      machines: { findByTarget: () => KEEPS, get: () => KEEPS, list: () => [KEEPS], installId: () => INSTALL } as unknown as RemoteMachines,
      watchdog: { arm: (sessionId) => { armed.push(sessionId) } },
    })
    keptHost(holder)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT, ...PLAN }, 100, 30) as unknown as RemoteHelperPty
    await until('the first command', () => submits.length > 0)
    expect(first.attachedToKept).toBe(false)
    expect(submits.map(([sid, text]) => [sid, text])).toEqual([[id, '/plan']])
    first.kill()
    await until('let go', () => holder.attached === null)
    forgetRemoteHelperTab(id)
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', ...PLAN }, 100, 30) as unknown as RemoteHelperPty
    await until('attached again', () => holder.attached !== null)
    expect(second.attachedToKept).toBe(true)
    await until('its attach to start', () => armed.length === 2)
    await new Promise((r) => setTimeout(r, 100))
    expect(submits.map(([sid, text]) => [sid, text])).toEqual([[id, '/plan']])
    second.kill()
    await until('let go again', () => holder.attached === null)
  })
})
