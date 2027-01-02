/**
 * LEFT44 (c): what a start on another machine does with the app's skills. Core asks which skills the switches keep back
 * (RemoteSignalDeps.skillsOff), hands that to the provider's launch, writes the files the launch names, and then has the
 * machine's `plugin` script (Claude Code) or `homeskills` script (Codex, which lists skills only from its own folder) place
 * exactly those. A machine that does not take Codex's skills is logged and the tab still starts.
 *
 * Against remoteHelperPty with a fake ssh and a fake holder, as remote-codex-typing.test.ts: nothing starts a process.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const H = vi.hoisted(() => ({ logs: [] as string[] }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/debug-logger', () => ({
  logInfo: (m: string) => { H.logs.push(m) }, logWarn: (m: string) => { H.logs.push(m) }, logError: (m: string) => { H.logs.push(m) },
}))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { ProviderRemoteLaunch, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { HolderRecord } from '../../../src/main/session-helper/protocol'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import { FakeWindowsSsh } from './fake-ssh-windows'

const SHA = 'a'.repeat(64)
const MACHINE = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  codex: { path: '/home/dev/.local/bin/codex', version: '0.180.0' },
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
} as RemoteMachineRecord
const WINDOWS_MACHINE = {
  ...MACHINE, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false, path: '',
  claudePath: 'C:\\Users\\dev\\.local\\bin\\claude.exe', codex: { path: 'C:\\Users\\dev\\.local\\bin\\codex.exe', version: '0.180.0' },
  helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left', local: 'C:\\Users\\dev\\AppData\\Local',
} as RemoteMachineRecord
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

/** A provider whose launch is the real one's, without the accounts part (this is the start on the machine's own sign-in). */
function providerOf(id: string, via: ProviderRemoteLaunch): SessionProvider {
  return {
    id, displayName: 'The remote CLI', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
    detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
    resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
    remoteLaunch: { helperOnly: true, hostReads: () => [], launch: via.launch },
  } as unknown as SessionProvider
}

let n = 0
const stores: string[] = []
/** One start of a tab, to the holder's launch; the machine refuses `homeskills` with `refuse`. */
async function start(provider: SessionProvider, off: readonly string[], refuse?: string, machine: RemoteMachineRecord = MACHINE, said: Record<string, string> = {}): Promise<{ ssh: FakeSsh; holder: FakeHolder; stop: () => void }> {
  registerProvider(provider)
  const id = `tab-skills-${++n}`
  const store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-skills-'))
  stores.push(store)
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  const Ssh = machine.flavour === 'windows' ? FakeWindowsSsh : FakeSsh
  const ssh = new Ssh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  ssh.host = {
    answer: (c) => {
      const nonce = c.values[0]
      if (c.script === 'homeskills' && refuse) return { stdout: `AICC-RESULT ${nonce} end refused ${refuse}\n` }
      if (['reads', 'files', 'plugin', 'homeskills', 'unsession'].includes(c.script)) return { stdout: result(nonce, c.script === 'homeskills' ? said : {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${nonce} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${nonce} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: machine.flavour === 'windows' ? `\\\\.\\pipe\\aicc-helper-${holder.sid}-${'0123456789abcdef'.repeat(2)}` : `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` } satisfies HolderRecord)}\n` }
      return { code: 1 }
    },
    bridge: () => holder.connect(),
  }
  const signals: RemoteSignalDeps = { toolsServed: () => true, skillsOff: () => off, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => H.logs.push(m),
    signals,
  })
  const pty = remoteHelperPty(win, id, { provider: provider.id as never, ssh: SSH_TAB, codexOptions: { permissionsPreset: 'standard', model: 'gpt-5.5' } }, 100, 30) as RemoteHelperPty
  const deadline = Date.now() + 5000
  while (!holder.launch) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for the launch (${ssh.scripts().join(', ')})`)
    await new Promise((r) => setTimeout(r, 10))
  }
  return { ssh, holder, stop: () => { pty.kill(); forgetRemoteHelperTab(id) } }
}

const valuesOf = (ssh: FakeSsh, script: string): string[] | undefined => ssh.calls.find((c) => c.script === script)?.values.slice(4)

afterEach(() => {
  setRemoteHelperDeps(null)
  H.logs.length = 0
  for (const store of stores.splice(0)) fs.rmSync(store, { recursive: true, force: true })
})

describe('Codex on another machine', () => {
  it('writes the skills the switches allow with the session\'s files and places them in its own folder there', async () => {
    const t = await start(providerOf('codex', codexRemoteLaunch), ['conductor-vision'])
    const layout = valuesOf(t.ssh, 'files')![0]
    for (const name of ['codex-launch.json', 'sk-canvas.md', 'sk-plan.md', 'sk-mark']) expect(layout, name).toContain(name)
    expect(layout).not.toContain('sk-vision.md')
    expect(valuesOf(t.ssh, 'homeskills')).toEqual(['.codex', 'sk-canvas.md,sk-plan.md'])
    const order = t.ssh.scripts()
    expect(order.indexOf('homeskills')).toBeGreaterThan(order.indexOf('files'))
    expect(order).not.toContain('plugin')
    t.stop()
  })

  it('with Agent tools off the start takes the app\'s skills away there', async () => {
    const t = await start(providerOf('codex', { ...codexRemoteLaunch, launch: (o, m, h, r) => codexRemoteLaunch.launch({ ...o, tools: false }, m, h, r) }), ['agent-canvas', 'canvas-plan', 'conductor-vision'])
    expect(valuesOf(t.ssh, 'homeskills')).toEqual(['.codex', '-'])
    expect(valuesOf(t.ssh, 'files')![0]).not.toContain('sk-')
    t.stop()
  })

  it('a machine that does not take them is logged, and the tab still starts', async () => {
    const t = await start(providerOf('codex', codexRemoteLaunch), [], 'cannot-place')
    expect(t.holder.launch).toBeTruthy()
    expect(H.logs.some((l) => l.includes('the app\'s skills could not be brought in line there') && l.includes('the file could not be put in place'))).toBe(true)
    t.stop()
  })

  it('a step that cannot be run at all is logged in the same words, and the tab still starts', async () => {
    // A folder name no script takes: running the step throws here, before ssh.
    const launch: ProviderRemoteLaunch['launch'] = (o, m, h, r) => {
      const built = codexRemoteLaunch.launch(o, m, h, r)
      return 'homeSkills' in built && built.homeSkills ? { ...built, homeSkills: { ...built.homeSkills, home: 'no such name' } } : built
    }
    const t = await start(providerOf('codex', { ...codexRemoteLaunch, launch }), [])
    expect(t.holder.launch).toBeTruthy()
    expect(t.ssh.scripts()).not.toContain('homeskills')
    expect(H.logs.some((l) => l.includes('the app\'s skills could not be brought in line there'))).toBe(true)
    t.stop()
  })
})

describe('what a machine leaves as it was is said in one line, by kind', () => {
  const lines = (): string[] => H.logs.filter((l) => l.includes('the app\'s skills'))
  it.each([
    [{ own: 'skill' }, ['a skill of your own with the same name was left as it is']],
    [{ linked: 'skill' }, ['a linked skill folder was left as it is']],
    [{ skills: 'linked' }, ['the skills folder there is a link, so nothing was changed']],
    [{ own: 'skill', linked: 'skill' }, ['a linked skill folder was left as it is', 'a skill of your own with the same name was left as it is']],
  ])('%o', async (said, words) => {
    const t = await start(providerOf('codex', codexRemoteLaunch), [], undefined, MACHINE, said as unknown as Record<string, string>)
    expect(t.holder.launch).toBeTruthy()
    expect(lines()).toEqual([`[remote-helper] rocky.lan: the app's skills there: ${words.join('; ')}`])
    t.stop()
  })
})

describe('Codex on a Windows machine', () => {
  it('places the skills the switches allow by its own script', async () => {
    const t = await start(providerOf('codex', codexRemoteLaunch), [], undefined, WINDOWS_MACHINE)
    expect(valuesOf(t.ssh, 'homeskills')).toEqual(['.codex', 'sk-canvas.md,sk-plan.md,sk-vision.md'])
    expect(H.logs.filter((l) => l.includes('the app\'s skills'))).toEqual([])
    t.stop()
  })
})

describe('Claude Code on another machine', () => {
  it('sends and places the plugin without the browser skill while Vision is off', async () => {
    const t = await start(providerOf('claude', claudeRemoteLaunch), ['conductor-vision'])
    expect(valuesOf(t.ssh, 'files')![0]).not.toContain('sk-vision.md')
    expect(valuesOf(t.ssh, 'plugin')).toEqual(['plugin.json,sk-canvas.md,sk-plan.md'])
    expect(t.ssh.scripts()).not.toContain('homeskills')
    t.stop()
  })
})
