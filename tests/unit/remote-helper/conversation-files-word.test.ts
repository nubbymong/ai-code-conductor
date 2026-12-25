/**
 * 2.1.3-beta.44: a tab on another machine asks its holder for the session's own conversation files. Through the real remote driver
 * against a fake holder and a fake ssh:
 *
 * - each provider's session launch says which hook members name the files and what else is one, only to a holder that offers
 *   `conversation`; a sign-in launch says nothing;
 * - the app reads them over the tab's own connection, while it is attached to a holder that gives them.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => ({}) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
vi.mock('../../../src/main/hooks/index', () => ({ getGateway: () => null }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ onHookEvent: () => () => {} }))

import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { createMachineConversations } from '../../../src/main/logging/machine-conversations'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, pressRemoteTab, remoteHelperFlowState, remoteHelperPty, remoteTabConversationFiles, setRemoteHelperDeps, type RemoteHelperDeps } from '../../../src/main/remote-helper'
import { IPC } from '../../../src/shared/ipc-channels'
import { remoteSessionId, type RemoteHelperPty } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall } from './fake-ssh'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.7.0', sha256: SHA, folder: `0.7.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
  codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' },
}
const BASE = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status', 'paste', 'app']
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const CODEX = { provider: 'codex' as const, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const } }
const CLAUDE_FILES = { named: ['transcript_path', 'agent_transcript_path'], beside: true }
const CODEX_FILES = { named: ['transcript_path', 'agent_transcript_path'], firstLine: { type: 'session_meta', id: 'payload.parent_thread_id' } }

const claude: SessionProvider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider
const codex: SessionProvider = { ...claude, id: 'codex', displayName: 'Codex', remoteLaunch: codexRemoteLaunch } as unknown as SessionProvider

let store = ''
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-convo-word-'))
  registerProvider(claude)
  registerProvider(codex)
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  // The app's copies of machines' conversations: every tab here is one it watches.
  setRemoteHelperDeps(helperDeps({ watch: (signals) => signals, attached: () => {}, full: () => false, reads: () => true }))
})

function helperDeps(conversations: NonNullable<RemoteHelperDeps['conversations']>): RemoteHelperDeps {
  return {
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => LINUX, get: () => LINUX, list: () => [LINUX], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    conversations,
  }
}
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

/** The machine answers, with a holder of these abilities for tab `id`; `kept`, one whose program already runs there. */
function answering(id: string, caps: string[], kept = false): FakeHolder {
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  holder.caps = caps
  if (kept) Object.assign(holder, { launch: { t: 'term.launch' }, child: 'running' })
  const record = (): Record<string, unknown> => ({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })
  ssh.host = {
    answer: (c: ExecCall) => {
      const n = c.values[0]
      if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record())}\n` }
      if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: kept ? [{ ...record(), away: null, lifetime: 'until-ended' }] : [], removed: 0, skipped: 0 })}\n` }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
  return holder
}

function start(id: string, caps: string[], extra: Record<string, unknown> = {}): { holder: FakeHolder; pty: RemoteHelperPty } {
  forgetRemoteHelperTab(id)
  const holder = answering(id, caps)
  return { holder, pty: remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra }, 100, 30) as unknown as RemoteHelperPty }
}

async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const from = Date.now()
  while (!ok()) {
    if (Date.now() - from > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('the launch names the session\'s conversation files, to a holder that gives them', () => {
  for (const [name, extra, word] of [['Claude Code', {}, CLAUDE_FILES], ['Codex', CODEX, CODEX_FILES]] as const) {
    it(`${name}: its word, and the tab reads them over its connection`, async () => {
      const id = `convo-${name.replace(/\W/g, '')}`
      const { holder, pty } = start(id, [...BASE, 'conversation'], extra)
      await until('the launch', () => holder.launch !== null && holder.attached !== null && remoteTabConversationFiles(id) !== undefined)
      expect(holder.launch!.conversation).toEqual(word)
      expect(holder.attached!.ackedCaps).toContain('conversation')
      pty.kill()
      await pty.ended
      expect(remoteTabConversationFiles(id)).toBeUndefined()
    })
  }

  it('a holder from before is told nothing, and nothing is read', async () => {
    const { holder, pty } = start('convo-older', BASE)
    await until('the launch', () => holder.launch !== null && holder.attached !== null)
    expect(holder.launch).not.toHaveProperty('conversation')
    expect(remoteTabConversationFiles('convo-older')).toBeUndefined()
    // Attached and giving none: the window is told it is not copied, not left with what it knew.
    await until('the word', () => remoteHelperFlowState('convo-older')?.conversations === false)
    pty.kill()
    await pty.ended
  })

  it('a restored tab that waited for its machine, answered by a holder from before, is told in its window that it is not copied', async () => {
    const id = 'convo-waited'
    forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs([{ id }])
    const words: Array<Record<string, unknown>> = []
    const shown = { webContents: { send: (channel: string, word: unknown) => { if (channel === `${IPC.SSH_FLOW_STATE}:${id}`) words.push(word as Record<string, unknown>) } }, isDestroyed: () => false }
    const timedOut = { code: 255, stderr: 'ssh: connect to host rocky.lan port 22: Connection timed out' }
    ssh.host = { answer: (c: ExecCall) => (c.script === 'reads' ? { stdout: result(c.values[0], {}) } : timedOut), bridgeCut: () => timedOut }
    const { detachable: _off, ...kept } = SSH_TAB
    const pty = remoteHelperPty(shown, id, { ssh: kept, remoteVia: 'helper' }, 100, 30) as unknown as RemoteHelperPty
    await until('it waits', () => pressRemoteTab(id) === 'started')
    const holder = answering(id, BASE, true)
    await until('its machine is asked again and answers', () => { if (!holder.attached) pressRemoteTab(id); return holder.attached !== null })
    await until('the window is told', () => words.at(-1)?.conversations === false)
    pty.kill()
    await pty.ended
    forgetRemoteHelperTab(id)
  })
})

describe('what a tab\'s conversation holds when its connection comes is taken then', () => {
  const SAID = 'the stork weighs nine apples'
  const line = JSON.stringify({ type: 'user', timestamp: '2026-03-01T10:00:00.000Z', message: { role: 'user', content: SAID } }) + '\n'
  const held = (dir: string): boolean => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).some((e) => e.isFile() && fs.readFileSync(path.join(e.parentPath, e.name), 'utf8').includes(SAID))

  it.each(['a launch', 'an attach to a program already running there'])('%s, with no turn, over a link that takes time', async (how) => {
    const data = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'convo-data-'))
    const mc = createMachineConversations({
      dataDir: () => data, files: remoteTabConversationFiles, settings: () => ({}), configOff: () => false, configIds: () => [], machines: () => [], usageOn: () => true,
      transcripts: () => ({ runStart() {}, runEnd() {}, bindTranscript() {}, query: async () => [] }),
      account: () => ({ at: 0, id: null }), changed() {}, log() {}, now: Date.now,
    })
    setRemoteHelperDeps({
      ...helperDeps({ watch: (signals, tab) => mc.watch(signals, tab), attached: (id) => mc.attached(id), full: () => false, reads: () => true }),
      signals: { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} } as unknown as NonNullable<RemoteHelperDeps['signals']>,
    })
    const kept = how !== 'a launch'
    const id = kept ? 'convo-late-attach' : 'convo-late-launch'
    forgetRemoteHelperTab(id)
    if (kept) noteRestoredRemoteTabs([{ id }])
    const holder = answering(id, [...BASE, 'conversation'], kept)
    holder.conversationFiles = [{ n: 1, kind: 'conversation', time: 1, bytes: Buffer.from(line), id: '00000000-0000-4000-8000-000000000001' }]
    let open!: () => void
    const link = new Promise<void>((r) => { open = r })
    ssh.host!.bridgeSignIn = () => link.then(() => null)
    const { detachable: _off, ...restored } = SSH_TAB
    const pty = remoteHelperPty(win, id, kept ? { ssh: restored, remoteVia: 'helper' } : { ssh: SSH_TAB }, 100, 30) as unknown as RemoteHelperPty
    // The bridge is on its way: nothing can have been read.
    await until('the bridge', () => ssh.calls.some((c) => c.script === 'bridge'))
    await mc.settle()
    expect(held(data)).toBe(false)
    open()
    await until('the copy', () => held(data))
    pty.kill()
    await pty.ended
    forgetRemoteHelperTab(id)
    fs.rmSync(data, { recursive: true, force: true })
  })
})
