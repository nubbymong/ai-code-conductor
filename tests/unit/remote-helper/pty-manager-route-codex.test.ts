/**
 * 2.1.3-beta.25 plan phase 2 (aicc_planning#481): a Codex SSH tab through the
 * real spawnPty SSH branch, with node-pty's spawn captured (it throws once it
 * has the argv, as pty-manager-route.test.ts does).
 *
 * - The SSH branch no longer refuses a Codex tab: it goes through the session
 *   helper on its machine, its CLI Codex as the machine's Check found it,
 *   with the arguments and variables of the Codex package's remote launch.
 * - It never takes the usual SSH path (decided Q1): for every reason the
 *   helper cannot take it (the switch off, the machine not added or not
 *   checked, a password, a container, records that do not read, the helper
 *   not plugged in), node-pty is never reached, no ssh starts, and the tab
 *   says the step that mends it.
 * - Its conversation: the id its own hook events named is kept for the tab;
 *   a Restart launches `codex resume <id>`; a close forgets it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return { ...actual, platform: vi.fn(() => 'win32') }
})

let captured: { file: string; args: string[]; opts: Record<string, unknown> } | null = null
vi.mock('node-pty', () => ({
  spawn: (file: string, args: string[], opts: Record<string, unknown>) => {
    captured = { file, args, opts }
    throw new Error('__spawn_captured__')
  },
}))
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return {
    ...real,
    findOnWindowsPath: (...a: Parameters<typeof real.findOnWindowsPath>) => (a[0][0] === 'ssh.exe' ? 'C:\\Windows\\System32\\OpenSSH\\ssh.exe' : real.findOnWindowsPath(...a)),
  }
})

import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { spawnPty, killPty } from '../../../src/main/pty-manager'
import { registerProvider } from '../../../src/main/providers'
import { setRemoteHelperDeps, isRemoteHelperTab, forgetRemoteHelperTab, remoteTabConversation, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { remoteHelperCommands, remoteSessionId } from '../../../src/main/remote-helper/session'
import { FakeSsh, result } from './fake-ssh'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, MARKED_STEP, ROUTE_WHY } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { HOOK_MODE_ENV } from '../../../src/main/session-helper/protocol'

const base = {
  resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, getSshSettingsPath: () => '', getSshMcpConfigPath: () => '', configureRemoteSettings: () => '',
}
// Claude Code's, for the usual path's own case; Codex's with its package's remote launch.
const claudeProvider = { ...base, id: 'claude', displayName: 'Claude', remoteLaunch: claudeRemoteLaunch } as unknown as SessionProvider
const codexProvider = { ...base, id: 'codex', displayName: 'Codex', remoteLaunch: codexRemoteLaunch } as unknown as SessionProvider

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'ops', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/ops', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/home/ops/.local/bin/codex', version: '0.157.1' },
}
const SSH_TAB: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'ops', remotePath: '~', detachable: false }
const CODEX = { provider: 'codex' as const, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const } }
const ID = '019dd000-0001-7000-8000-0000000000c1'

let logs: string[] = []
let ssh: FakeSsh
const events: string[] = []
const signals: RemoteSignalDeps = {
  toolsServed: () => true,
  status: () => {},
  event: (id) => { events.push(id) },
  serve: () => false,
  ended: () => {},
}
function plugIn(switchOn: boolean, machine: RemoteMachineRecord | null = MACHINE, over: { findByTarget?: () => RemoteMachineRecord | undefined } = {}): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({ remoteSessionsThroughHelper: switchOn }),
    machines: { findByTarget: over.findByTarget ?? (() => machine ?? undefined), installId: () => 'f'.repeat(32) } as never,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    onOutput: () => {},
    log: (m) => logs.push(m),
    signals,
  })
}

/** What the tab was sent, and whether node-pty was reached. */
async function startCodex(id: string, tab: SSHOptions, extra: Record<string, unknown> = {}): Promise<{ shown: string; reachedNodePty: boolean }> {
  const sent: string[] = []
  const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) sent.push(String(d)) } }, isDestroyed: () => false } as never
  captured = null
  spawnPty(tabWin, id, { ssh: tab, cols: 100, rows: 30, ...CODEX, ...extra })
  await until(() => sent.length > 0)
  return { shown: sent.join(''), reachedNodePty: captured !== null }
}

async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

beforeEach(() => {
  logs = []
  events.length = 0
  registerProvider(claudeProvider)
  registerProvider(codexProvider)
})
afterEach(() => setRemoteHelperDeps(null))

describe('a Codex SSH tab never takes the usual SSH path: nothing starts and the tab says the step (decided Q1)', () => {
  const cases: Array<[string, SSHOptions, boolean, RemoteMachineRecord | null, keyof typeof ROUTE_WHY]> = [
    ['the switch off', SSH_TAB, false, MACHINE, 'off'],
    ['a machine not added', SSH_TAB, true, null, 'notAdded'],
    ['a machine not checked', SSH_TAB, true, { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } }, 'notChecked'],
    ['a password sign-in', { ...SSH_TAB, password: 'pw' }, true, MACHINE, 'password'],
    ['a container', { ...SSH_TAB, runtime: { type: 'container', container: 'dev' } }, true, MACHINE, 'container'],
    ['a post-connect command', { ...SSH_TAB, postCommand: 'cd /srv' }, true, MACHINE, 'postCommand'],
    ['a Windows host', { ...SSH_TAB, remoteOs: 'windows' }, true, MACHINE, 'windowsHost'],
    ['SSH Persistent on a machine whose logind ends your processes at logout', { ...SSH_TAB, detachable: true }, true, { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }, 'cleanUpOn'],
  ]
  for (const [name, tab, switchOn, machine, reason] of cases) {
    it(`${name}: node-pty is never reached, no ssh starts, and the note names the reason and the step`, async () => {
      forgetRemoteHelperTab('cx-route')
      plugIn(switchOn, machine)
      const { shown, reachedNodePty } = await startCodex('cx-route', tab)
      expect(reachedNodePty).toBe(false)
      expect(ssh.calls).toHaveLength(0)
      const why = HELPER_ONLY_WHY[reason] ?? ROUTE_WHY[reason]
      expect(shown).toContain(`This tab runs on its machine through the session helper only, and it cannot start now: ${why}. Next: ${HELPER_ONLY_STEP[reason]}.`)
      expect(logs.some((l) => l.includes('the usual SSH path'))).toBe(false)
      expect(logs).toContain(`[remote-helper] cx-route: nothing started, because its provider (Codex) runs on other machines through the session helper only and ${why}`)
      expect(isRemoteHelperTab('cx-route')).toBe(true)
    })
  }

  it('the session helper\'s records do not read: nothing starts, never the usual path', async () => {
    forgetRemoteHelperTab('cx-records')
    plugIn(true, MACHINE, { findByTarget: () => { throw new Error('EBUSY: resource busy or locked, open') } })
    const { shown, reachedNodePty } = await startCodex('cx-records', SSH_TAB)
    expect(reachedNodePty).toBe(false)
    expect(shown).toContain(`cannot start now: the session helper's records could not be read (EBUSY: resource busy or locked, open). Next: ${HELPER_ONLY_STEP.notChecked}.`)
  })

  it('its machine\'s Check found no Codex: the launch is refused, nothing starts, and the tab says so', async () => {
    forgetRemoteHelperTab('cx-nocodex')
    plugIn(true, { ...MACHINE, codex: undefined })
    const { shown, reachedNodePty } = await startCodex('cx-nocodex', SSH_TAB)
    expect(reachedNodePty).toBe(false)
    expect(ssh.calls).toHaveLength(0)
    expect(shown).toMatch(/cannot start now: Codex was not found on its machine at its last Check .*install Codex there\. Next: press Check on the Machines page, then Restart\./)
  })

  it('the helper not plugged in (no deps): nothing starts, never the usual path', async () => {
    forgetRemoteHelperTab('cx-nodeps')
    setRemoteHelperDeps(null)
    const { shown, reachedNodePty } = await startCodex('cx-nodeps', SSH_TAB)
    expect(reachedNodePty).toBe(false)
    expect(shown).toMatch(/This tab runs on its machine through the session helper only, and it cannot start now: /)
  })

  it('a marked (kept) Codex tab says the marked tab\'s step', async () => {
    forgetRemoteHelperTab('cx-marked')
    plugIn(false)
    const { shown } = await startCodex('cx-marked', { ...SSH_TAB, detachable: true }, { remoteVia: 'helper' })
    expect(shown).toContain(`This tab's session is kept by the session helper on its machine, and it cannot be opened now: ${ROUTE_WHY.off}. Next: ${MARKED_STEP.switchOff}.`)
  })

  it('a Claude Code tab in the same case still takes the usual path (its route is unchanged)', () => {
    forgetRemoteHelperTab('cl-route')
    plugIn(false)
    captured = null
    try { spawnPty({ webContents: { send() {} }, isDestroyed: () => false } as never, 'cl-route', { ssh: SSH_TAB, cols: 100, rows: 30 }) } catch (err) { if ((err as Error).message !== '__spawn_captured__') throw err }
    expect(captured).not.toBeNull()
  })
})

describe('a Codex SSH tab through the session helper', () => {
  let store = ''
  afterEach(() => { if (store) rmSync(store, { recursive: true, force: true }); store = '' })

  it('starts Codex as the machine\'s Check found it, with its package\'s arguments and variables; its hook events name its conversation, a Restart resumes it, a close forgets it', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-route-'))
    const id = 'cx-through'
    const sid = remoteSessionId(id)
    let holder = new FakeHolder(sid, id, store)
    plugIn(true)
    ssh.host = {
      answer: (c) => {
        if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    const tabWin = { webContents: { send() {} }, isDestroyed: () => false } as never
    captured = null
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    const launch = holder.launch as { argv: string[]; env: Record<string, string> }
    const helper = remoteHelperCommands(MACHINE, sid)
    // Through the login shell, the program the Check found, then the package's arguments.
    expect(launch.argv.slice(0, 2)).toEqual([MACHINE.shell, '-il'])
    expect(launch.argv.slice(4, 9)).toEqual([MACHINE.codex!.path, '-m', 'gpt-5.5', '--sandbox', 'workspace-write'])
    expect(launch.argv).toContain(`mcp_servers.conductor.command='${helper.helperPath}'`)
    expect(launch.env[HOOK_MODE_ENV.store]).toBe(helper.store)
    expect(launch.env[HOOK_MODE_ENV.session]).toBe(sid)
    expect(launch.argv.join(' ')).not.toMatch(/localhost|127\.0\.0\.1|CONDUCTOR_MCP_TOKEN|--settings|--mcp-config/)
    // No host file is read for a Codex tab; its one session file goes before the launch.
    expect(ssh.scripts()).toEqual(['hold', 'files', 'bridge'])
    expect(remoteTabConversation(id)).toBeUndefined()
    // Its hook event names its conversation: kept for the tab.
    holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: ID, transcript_path: '/home/ops/.codex/sessions/x.jsonl', prompt: 'never kept' })
    await until(() => events.includes(id))
    expect(remoteTabConversation(id)).toBe(ID)

    // A Restart (the kill door's restart keeps the tab's path and its conversation).
    killPty(id)
    forgetRemoteHelperTab(id, true)
    await until(() => holder.ended)
    holder = new FakeHolder(sid, id, store)
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect((holder.launch as { argv: string[] }).argv.slice(4, 7)).toEqual([MACHINE.codex!.path, 'resume', ID])

    // A close forgets it: the tab's next start is a new conversation.
    killPty(id)
    forgetRemoteHelperTab(id)
    await until(() => holder.ended)
    expect(remoteTabConversation(id)).toBeUndefined()
  })
})
