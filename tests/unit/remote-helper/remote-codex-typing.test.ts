/**
 * 2.1.3-beta.25 plan phase 3 (aicc_planning#481): typing into a Codex tab
 * through the session helper on another machine. The remote helper module
 * (src/main/remote-helper/index.ts) opens the tab's provider's run screen at
 * its start, read from its holder there (`remote`), never a pane, so every
 * door that types into it (the Watchdog's retry, prompt buttons and
 * broadcast, canvas notes) has a screen to read; the footer check names the
 * tab's own model. A Plan mode launch's /plan (RemoteLaunch.firstCommand) is
 * typed at the CLI's first ready prompt as one of its commands (through the
 * session input module's door, session-input-first-command.test.ts), once, on a
 * launch only; never on an attach to a session kept for the tab, never once
 * the tab is closed.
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
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps, REMOTE_FIRST_COMMAND_WAIT_MS } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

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
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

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
    settings: () => ({ remoteSessionsThroughHelper: true }),
    machines: { findByTarget: () => MACHINE, installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    onOutput: () => {},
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
  registerProvider(provider)
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('typing into a Codex tab on another machine', () => {
  it('its run screen opens at its start, read from its holder there, the footer checked against its own model', async () => {
    const id = 'codex-typing-open'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    plugIn(holder)
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-5.5' } }, 100, 30)
    expect(pty).not.toBeNull()
    expect(opened.map(([sid]) => sid)).toEqual([id])
    const o = opened[0][1]
    expect(typeof o.remote?.read).toBe('function')
    expect(o.remote?.models()).toEqual(['gpt-5.5'])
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
    expect(submits.map(([sid, text, o]) => [sid, text, o.readyWaitMs])).toEqual([[id, '/plan', REMOTE_FIRST_COMMAND_WAIT_MS]])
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

  it("the model its status line reports joins the models the footer may name; one of another shape does not", async () => {
    const id = 'codex-typing-status-model'
    forgetRemoteHelperTab(id)
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'status']
    plugIn(holder, { signals: signals as never })
    const pty = remoteHelperPty(win, id, { provider: 'codex', ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-5.5' } }, 100, 30)
    await until('the attach', () => holder.attached !== null && holder.attached.ackedCaps.includes('status'))
    const o = opened.find(([sid]) => sid === id)![1]
    expect(o.remote?.models()).toEqual(['gpt-5.5'])
    holder.attached!.sendJson({ t: 'status', seq: 1, payload: { model: 'gpt-5.4-mini' } })
    await until('the status line', () => lines.length === 1)
    expect(o.remote?.models()).toEqual(['gpt-5.5', 'gpt-5.4-mini'])
    holder.attached!.sendJson({ t: 'status', seq: 2, payload: { model: '/home/dev/.codex/auth.json' } })
    await until('the second status line', () => lines.length === 2)
    expect(o.remote?.models()).toEqual(['gpt-5.5', 'gpt-5.4-mini'])
    pty!.kill()
    await until('the holder to end', () => holder.ended)
  })
})
