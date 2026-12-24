/**
 * The one line by which a machine renews the saved copy of its limits (PARI42 PR 9, scope 5.6 and 5.8, 2.1.3-beta.43;
 * docs/remote/helper-protocol.md section 15, "The limits reading"):
 *
 * - the provider package builds it (ProviderRemoteLaunch.limitsReading): the session's program, sign-in folder and
 *   variables, with fixed arguments; none for a sign-in tab, a provider that has no such run, or a plain terminal;
 * - remoteLaunchOf declares it with the launch, built as the line of a tab without a post-connect command;
 * - the session helper is told it in `term.launch` only when it offers `reading`;
 * - the connection asks `reading.run` and reads `reading.done`;
 * - the tab's signals keep what the reading's clocks need to know of the session.
 *
 * The clocks themselves are machine-limits-reading.test.ts's; what the holder does is helper/tests/reading.rs's.
 *
 * PURE: stand-ins only; no real host, sign-in or service.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { EventEmitter } from 'events'
import type { RemoteLaunchOptions, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch, CLAUDE_STATUS_KEEP } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { CLAUDE_MIN_MANAGED_CLI_VERSION } from '../../../src/main/providers/claude/managed-launch'
import { remoteHelperPty, remoteLaunchOf, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { PLAIN_WRAPPER, remoteHelperCommands, remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import { RemoteSignals, type RemoteSignalDeps } from '../../../src/main/remote-helper/signals'
import { _resetMachineLimitsForTest } from '../../../src/main/remote-helper/machine-limits'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { HolderConnection } from '../../../src/main/session-helper/connection'
import { FrameReader, encodeJsonFrame, type HolderRecord } from '../../../src/main/session-helper/protocol'
import { usageHostPauses, USAGE_HOST } from '../../../src/main/usage/usage-rate-limit'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder, duplexPair } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

type Json = Record<string, unknown>

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'linux-box.lan', port: 22, user: 'dev', label: 'Linux box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { version: '0.6.0', sha256: SHA, folder: `0.6.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const WINDOWS: RemoteMachineRecord = {
  ...MACHINE, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', lang: null, flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const SID = remoteSessionId('reading-tab')
const O: RemoteLaunchOptions = { reconnect: false, cwd: '/home/dev', settings: null, tools: false, configDir: '/home/dev/.aicc/accounts/p1' }
const SSH_TAB: SSHOptions = { host: 'linux-box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }

/** The arguments R0 settled: the usage command printed once, no hook, tool, MCP server or conversation, and no settings read, without
 *  which every run writes the synced skills and plugins again. */
const RUN_ARGS = ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--tools', '']

const VERSION_OF = (status: Readonly<Record<string, unknown>>): string | null =>
  claudeRemoteLaunch.limitsReading!(O, MACHINE, remoteHelperCommands(MACHINE, SID))!.versionOf(status)

describe('the provider package builds the reading\'s line: the session\'s program, sign-in folder and variables', () => {
  const helper = remoteHelperCommands(MACHINE, SID)

  it('compared name by name with the session\'s own launch', () => {
    const launch = claudeRemoteLaunch.launch(O, MACHINE, helper, [])
    const run = claudeRemoteLaunch.limitsReading!(O, MACHINE, helper)!
    expect(run.program).toBe(launch.program)
    expect(run.env).toEqual(launch.env)
    expect(Object.keys(run.env)).toContain('CLAUDE_CONFIG_DIR')
    expect(run.args).toEqual(RUN_ARGS)
    expect(run.minimumVersion).toBe(CLAUDE_MIN_MANAGED_CLI_VERSION)
  })

  it('it reads no settings (--setting-sources with an empty value) and never runs without the sign-in (--bare)', () => {
    const { args } = claudeRemoteLaunch.limitsReading!(O, MACHINE, helper)!
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).not.toContain('--bare')
  })

  it('the version is the status\'s own word: three short numbers, and nothing else is one', () => {
    expect(VERSION_OF({ version: '2.1.332' })).toBe('2.1.332')
    for (const version of [undefined, 2, '2.1', '2.1.332-beta', 'v2.1.332', '2.1.1234567', ' 2.1.332']) expect(VERSION_OF({ version })).toBeNull()
  })

  it('none for a sign-in tab; none for a provider with no such run', () => {
    expect(claudeRemoteLaunch.limitsReading!({ ...O, signIn: {} }, MACHINE, helper)).toBeNull()
    expect(codexRemoteLaunch.limitsReading).toBeUndefined()
  })

  it('paused while this computer\'s own usage reads are paused by a rate limit', async () => {
    const run = claudeRemoteLaunch.limitsReading!(O, MACHINE, helper)!
    usageHostPauses.reset()
    expect(await run.paused!()).toBe(false)
    usageHostPauses.rateLimited(USAGE_HOST, 60_000, 'test')
    expect(await run.paused!()).toBe(true)
    usageHostPauses.reset()
  })
})

describe('remoteLaunchOf declares it with the launch', () => {
  const planOf = (m: RemoteMachineRecord, ssh: Partial<SSHOptions> = {}, launchAs: { signIn?: Record<string, never>; configDir?: string } = {}) =>
    remoteLaunchOf(claudeRemoteLaunch, m, { ssh: { ...SSH_TAB, ...ssh } }, null, () => true, SID, 100, 30, false, false, launchAs)

  it('through the same login shell wrapper, with the session\'s variables', () => {
    const plan = planOf(MACHINE, {}, { configDir: '/home/dev/.aicc/accounts/p1' })
    expect(plan.spec.reading).toBeDefined()
    expect(plan.spec.reading!.argv).toEqual(['/bin/bash', '-il', '-c', PLAIN_WRAPPER, MACHINE.claudePath, ...RUN_ARGS])
    expect(plan.spec.reading!.env).toEqual(plan.spec.env)
    expect(plan.spec.reading!.line).toBeUndefined()
    expect(plan.limitsReading?.minimumVersion).toBe(CLAUDE_MIN_MANAGED_CLI_VERSION)
  })

  it('a tab with a post-connect command: the same line as without it, holding neither the command nor its variables nor the sudo ones', () => {
    const command = 'security unlock-keychain -p not-a-real-password ~/Library/Keychains/throwaway.keychain'
    const without = planOf(MACHINE)
    const withCommand = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: { ...SSH_TAB, postCommand: command } }, null, () => true, SID, 100, 30, false, false, {}, '0f'.repeat(32))
    expect(withCommand.spec.env.AICC_SUDO_TOKEN).toBeDefined()
    expect(withCommand.spec.reading).toEqual(without.spec.reading)
    const text = JSON.stringify(withCommand.spec.reading)
    expect(text).not.toContain('unlock-keychain')
    expect(text).not.toContain('AICC_SUDO')
  })

  it('a Windows machine\'s command file takes cmd.exe\'s own line, empty arguments kept', () => {
    const plan = planOf(WINDOWS)
    expect(plan.spec.reading).toBeDefined()
    expect(plan.spec.reading!.line).toContain('""')
    expect(plan.spec.reading!.line).toContain('/usage')
    expect(plan.spec.reading!.env).toEqual(plan.spec.env)
    expect(plan.spec.reading!.argv).toEqual([plan.spec.reading!.argv[0]])
  })

  it('none for a sign-in tab', () => {
    const plan = planOf(MACHINE, {}, { signIn: {}, configDir: '/home/dev/.aicc/accounts/p1' })
    expect(plan.spec.reading).toBeUndefined()
    expect(plan.limitsReading).toBeUndefined()
  })
})

describe('the session helper is told it only when it offers `reading`', () => {
  let store = ''
  const win = { webContents: { send: () => {} }, isDestroyed: () => false }

  afterEach(() => {
    setRemoteHelperDeps(null)
    // The clocks are kept by machine and folder, never by a tab, so a test starts them afresh.
    _resetMachineLimitsForTest()
    if (store) fs.rmSync(store, { recursive: true, force: true })
  })

  async function started(id: string, caps: string[], prepare: (h: FakeHolder) => void = () => {}) {
    store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-read-'))
    const ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
    registerProvider({
      id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
      detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
      resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
    } as unknown as SessionProvider)
    setRemoteHelperDeps({
      platform: 'win32', settings: () => ({}), machines: { findByTarget: () => MACHINE, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
      runner: ssh, bundledSha256: () => SHA, systemPrefersDark: () => true, log: () => {},
      signals: { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} },
    })
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = caps
    prepare(holder)
    const record = (): HolderRecord => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })
    ssh.host = {
      answer: (c: ExecCall) => {
        const n = c.values[0]
        if (c.script === 'reads') return { stdout: result(n, {}) }
        if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
        if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
        if (c.script === 'files') return { stdout: result(n, {}) }
        if (c.script === 'unsession') return { stdout: result(n, {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    expect(pty).not.toBeNull()
    const start = Date.now()
    while (holder.launch === null || holder.attached === null) {
      if (Date.now() - start > 5000) throw new Error('timed out waiting for the launch')
      await new Promise((r) => setTimeout(r, 10))
    }
    return holder
  }

  it('offered: the launch carries the line and the ack names `reading` last', async () => {
    const holder = await started('read-yes', ['core', 'local', 'hooks', 'mcp', 'health', 'usage', 'limits', 'reading'])
    const reading = (holder.launch as { reading?: { argv: string[]; env: Record<string, string> } }).reading
    expect(reading?.argv).toEqual(['/bin/bash', '-il', '-c', PLAIN_WRAPPER, MACHINE.claudePath, ...RUN_ARGS])
    expect(reading?.env.PATH).toBe(MACHINE.path)
    expect(holder.acks[0].at(-1)).toBe('reading')
  })

  it('a session that worked since an old copy was taken: the tab has its machine run the reading, once', async () => {
    const taken = Date.now() - 20 * 60_000
    const holder = await started('read-run', ['core', 'local', 'hooks', 'mcp', 'status', 'limits', 'reading'], (h) => {
      h.limitsAnswer = () => ({
        now: Date.now(),
        copy: { at: taken, accountUuid: 'u1', limits: [{ group: 'session', kind: 'session', percent: 40, resetsAt: null, severity: null, model: null }], extra: null },
        account: { uuid: 'u1', email: 'a@example.com' },
      })
    })
    await new Promise((r) => setTimeout(r, 50))
    expect(holder.readingRuns).toBe(0)
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      // Past the session's first 30 seconds, its status says its version and then that it worked.
      vi.setSystemTime(Date.now() + 31_000)
      const status = (output: number) => holder.statusEvent({ version: '2.1.332', context_window: { current_usage: { input_tokens: 10, output_tokens: output } } })
      status(0)
      status(25)
      const start = performance.now()
      while (holder.readingRuns === 0 && performance.now() - start < 5000) await new Promise((r) => setTimeout(r, 10))
      expect(holder.readingRuns).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('not offered: the launch is as it was', async () => {
    const holder = await started('read-no', ['core', 'local', 'hooks', 'mcp'])
    expect(holder.launch).not.toHaveProperty('reading')
  })
})

describe('the connection asks for one run and reads its end', () => {
  const RECORD: HolderRecord = {
    v: 1, session: SID, label: 'tab', pid: 4242, endpoint: `/tmp/aicc-1000/${SID}-0123456789abcdef.sock`, nonce: '0123456789abcdef0123456789abcdef',
    helper: '0.6.0', started: 1765190000000, away: 120, attached: false, child: 'waiting', code: null,
  }
  const OPEN: HolderConnection[] = []
  afterEach(() => { for (const c of OPEN.splice(0)) c.close() })

  async function connected(caps: string[], answer: (m: Json) => Json | null) {
    const [app, holder] = duplexPair()
    const sent: Json[] = []
    const reader = new FrameReader('app_to_helper')
    holder.on('data', (chunk: Buffer) => {
      for (const f of reader.push(chunk)) {
        if (f.kind !== 0) continue
        const m = f.json as Json
        sent.push(m)
        if (m.t === 'reading.run') { const reply = answer(m); if (reply) holder.write(encodeJsonFrame(reply as Json & { t: string })) }
      }
    })
    const hello = { proto: [1], helper: { version: '0.6.0' }, os: 'linux', arch: 'x86_64', caps, session: { sid: SID, state: 'live' } }
    holder.write(`AICC-HELLO ${RECORD.nonce} ${JSON.stringify(hello)}\n`)
    const conn = await HolderConnection.open({ record: RECORD, os: 'unix', checkEndpointFolder: () => null, openStream: async () => app, pingEveryMs: 600_000 })
    OPEN.push(conn)
    while (sent.length < 1) await new Promise((r) => setTimeout(r, 5))
    return { conn, sent }
  }

  it('sends exactly {t, id} and resolves the program\'s exit code, or null', async () => {
    let n = 0
    const c = await connected(['core', 'local', 'reading'], (m) => ({ t: 'reading.done', re: m.id, code: n++ === 0 ? 0 : null }))
    expect(c.conn.reading).toBe(true)
    expect(await c.conn.readingRun()).toEqual({ code: 0 })
    expect(await c.conn.readingRun()).toEqual({ code: null })
    expect(Object.keys(c.sent[1]).sort()).toEqual(['id', 't'])
  })

  it('one already runs: the holder\'s refusal rejects with its code', async () => {
    const c = await connected(['core', 'local', 'reading'], (m) => ({ t: 'error', re: m.id, code: 'busy', text: 'one runs' }))
    await expect(c.conn.readingRun()).rejects.toMatchObject({ code: 'busy' })
  })

  it('a holder that does not offer it is never asked', async () => {
    const c = await connected(['core', 'local'], () => null)
    expect(c.conn.reading).toBe(false)
    await expect(c.conn.readingRun()).rejects.toMatchObject({ code: 'unknown-type' })
    await new Promise((r) => setTimeout(r, 20))
    expect(c.sent).toHaveLength(1)
  })
})

describe('what the tab\'s signals know of the session, for the reading\'s clocks', () => {
  afterEach(() => vi.useRealTimers())

  const conn = () => Object.assign(new EventEmitter(), { isClosed: false }) as unknown as HolderConnection
  const signals = () => {
    const deps: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }
    return new RemoteSignals({ appPtyId: 'tab-1', provider: DEFAULT_PROVIDER_ID, via: claudeRemoteLaunch, launch: { statusKeep: CLAUDE_STATUS_KEEP, hookKeep: [] }, tools: false, deps, log: () => {} })
  }
  const status = (c: HolderConnection, seq: number, output: number, version = '2.1.332') =>
    (c as unknown as EventEmitter).emit('status', { seq, payload: { version, context_window: { current_usage: { input_tokens: 10, output_tokens: output } } } })

  it('the start\'s time, the version its status says, and when its figures last moved', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(5_000_000)
    const s = signals()
    expect(s.facts(VERSION_OF)).toEqual({ since: null, workedAt: null, apiKey: false })
    s.started('launch')
    const c = conn()
    s.connected(c)
    vi.setSystemTime(5_010_000)
    status(c, 1, 0)
    expect(s.facts(VERSION_OF)).toEqual({ since: 5_000_000, version: '2.1.332', workedAt: null, apiKey: false })
    vi.setSystemTime(5_020_000)
    status(c, 2, 0)
    expect(s.facts(VERSION_OF).workedAt).toBeNull()
    vi.setSystemTime(5_030_000)
    status(c, 3, 25)
    expect(s.facts(VERSION_OF).workedAt).toBe(5_030_000)
    s.stop()
    expect(s.facts(VERSION_OF)).toEqual({ since: null, workedAt: null, apiKey: false })
  })

  it('a tab signed in with an API key has no limits to read', () => {
    const s = signals()
    s.signInMethod('apiKey')
    expect(s.facts(VERSION_OF).apiKey).toBe(true)
    s.signInMethod('account')
    expect(s.facts(VERSION_OF).apiKey).toBe(false)
  })
})
