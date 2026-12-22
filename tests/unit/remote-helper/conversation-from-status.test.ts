/**
 * 2.1.3-beta.42 (PARI42 PR 4, D4): a tab's conversation has a second source,
 * its status line.
 *
 * A tab on another machine carries on by the id of its own conversation, never
 * by being the newest in the folder (conversation-never-newest.test.ts). Its id
 * came only from its hook events, so a tab whose hook events were never heard
 * (a CLI that sent none, a link that dropped them) carried on with nothing. Its
 * status line names the conversation too (`session_id`), and shows tokens only
 * once the conversation has a turn, hence a transcript `--resume <id>` finds:
 *
 * - a status that shows tokens (input or output above 0) keeps its
 *   conversation for the tab, as a turn's hook event does: a Restart carries
 *   on with it, and a save writes it, so the next run does too;
 * - a status with none keeps nothing (no transcript to find yet);
 * - a status naming the conversation a SessionStart began (a start's, a
 *   /clear's) with no turn since keeps nothing, however many tokens it still
 *   shows (a stale figure after a /clear must not name a conversation with no
 *   transcript);
 * - only an id of the CLI's own form, only for a tab still open, and an id
 *   learned on one machine is never put on another's launch line;
 * - Codex's package names no status source (its hook events carry the id on
 *   every event).
 *
 * Mutants this must catch: the status not read for an id; the token rule
 * dropped (any status names it); the empty-conversation guard dropped; the
 * machine of the id not checked; an id of another shape kept from the status.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch, claudeRemoteStatusLine } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, remoteHelperPty, remoteTabConversation, remoteTabResumeTarget, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const OTHER: RemoteMachineRecord = { ...MACHINE, did: 'fedcba9876543210fedcba9876543210', host: 'pi.lan', label: 'Pi' }
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
/** A start the user asks to carry on (a Re-attach): the saved id is what it carries on with. */
const CARRY_ON: SSHOptions = { ...SSH_TAB, reconnect: true }
const ONE = '0f8fad5b-d9cb-469f-a165-70867728950e'
const TWO = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

/** One status as the CLI hands it on, cut by the launch's keep-list. */
const statusOf = (session_id: unknown, tokens?: { input?: number; output?: number }): Record<string, unknown> => ({
  session_id,
  model: { id: 'claude-opus-4-5', display_name: 'Opus' },
  context_window: { used_percentage: 3, context_window_size: 200000, current_usage: tokens ? { input_tokens: tokens.input ?? 0, output_tokens: tokens.output ?? 0 } : null },
})

describe('the packages\' status source', () => {
  const line = (over: Record<string, unknown>) => ({ model: 'Opus', ...over }) as Parameters<NonNullable<typeof claudeRemoteLaunch.conversationOfStatus>>[0]
  it('Claude Code: the status line\'s conversation, once the line shows tokens (input or output above 0)', () => {
    const of = claudeRemoteLaunch.conversationOfStatus!
    expect(of(line({ conversationId: ONE, inputTokens: 1200 }))).toBe(ONE)
    expect(of(line({ conversationId: ONE, outputTokens: 1 }))).toBe(ONE)
    expect(of(line({ conversationId: ONE, inputTokens: 0, outputTokens: 0 }))).toBeNull()
    expect(of(line({ conversationId: ONE }))).toBeNull()
    expect(of(line({ inputTokens: 5000 }))).toBeNull()
  })
  it('Claude Code: an id of another shape is none, whatever the figures', () => {
    const of = claudeRemoteLaunch.conversationOfStatus!
    for (const bad of ['--continue', `${ONE} x`, `${ONE}\n`, '../x', '', 42, null, ONE.slice(1)]) {
      expect(of(line({ conversationId: bad, inputTokens: 5000 })), String(bad)).toBeNull()
    }
  })
  it('Claude Code: its own status line names the id, so a status with tokens reads through to it', () => {
    expect(claudeRemoteLaunch.conversationOfStatus!(claudeRemoteStatusLine(statusOf(ONE, { input: 900 }))!)).toBe(ONE)
    expect(claudeRemoteLaunch.conversationOfStatus!(claudeRemoteStatusLine(statusOf(ONE))!)).toBeNull()
  })
  it('Codex: no status source (its hook events carry the id on every event)', () => {
    expect(codexRemoteLaunch.conversationOfStatus).toBeUndefined()
  })
})

let store = ''
let ssh: FakeSsh
let machine: RemoteMachineRecord = MACHINE
const logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: () => {}, serve: () => false, ended: () => {} }

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    signals,
  })
}

function host(holder: FakeHolder): void {
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (holder.ended ? null : holder.connect()),
  }
}

/** Real time on purpose: the holder is a FakeHolder on real duplex streams and the helper's own framing, which run on I/O callbacks that
 *  fake timers would hold back. `until` polls a condition (10 ms apart, at most 5 s), so a pass waits for the event and does not sleep a
 *  fixed span. */
async function until(what: string, ok: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

const argv = (h: FakeHolder): string[] => (h.launch as { argv: string[] }).argv
const resumeOf = (a: string[]): string[] => {
  const i = a.findIndex((x) => x === '--resume' || x === '--continue')
  if (i < 0) return []
  return a[i] === '--continue' || a[i + 1] === undefined || a[i + 1].startsWith('--') ? [a[i]] : a.slice(i, i + 2)
}

/** A holder of this version: it offers `status` too. */
function holderFor(id: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  return h
}
let seq = 0
async function status(h: FakeHolder, payload: Record<string, unknown>): Promise<void> {
  await until('the status to be taken', () => h.attached !== null && h.attached.ackedCaps.includes('status'))
  h.attached!.sendJson({ t: 'status', seq: ++seq, payload })
  // A status the tab refuses changes nothing to wait on, so a short span lets the frame be read before the test looks.
  await new Promise((r) => setTimeout(r, 40))
}

type Tab = { holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }
async function started(id: string, ssh0: SSHOptions = SSH_TAB, extra: Record<string, unknown> = {}): Promise<Tab> {
  const holder = holderFor(id)
  host(holder)
  const pty = remoteHelperPty(win, id, { ssh: ssh0, ...extra }, 100, 30)
  expect(pty).not.toBeNull()
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  return { holder, pty: pty! }
}
async function restarted(id: string, t: Tab, ssh0: SSHOptions = SSH_TAB, extra: Record<string, unknown> = {}): Promise<Tab> {
  t.pty.kill()
  forgetRemoteHelperTab(id, true)
  await until('the holder ended', () => t.holder.ended)
  return started(id, ssh0, extra)
}
async function closed(id: string, t: Tab): Promise<void> {
  t.pty.kill()
  forgetRemoteHelperTab(id)
  await until('the holder ended', () => t.holder.ended)
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-conv-status-'))
  logs.length = 0
  seq = 0
  machine = MACHINE
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a tab whose hook events named no conversation', () => {
  it('a status that shows tokens keeps its conversation: the Restart resumes it by id, and a save writes it', async () => {
    const id = 'cs-tokens'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    await status(first.holder, statusOf(ONE, { input: 1200, output: 30 }))
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ONE, cwd: '/home/dev/work', did: MACHINE.did })
    const second = await restarted(id, first)
    expect(resumeOf(argv(second.holder))).toEqual(['--resume', ONE])
    await closed(id, second)
  })

  // The restored tab's launch is the same one a hook event's id takes (resumes by the saved id on the routes that carry on:
  // kept-sessions.test.ts, no-reattach-anchor.test.ts); what this proves is that the status's id is what a save writes and a restore keeps.
  it('also across an app restart: the save writes it, and the restored tab keeps it', async () => {
    const id = 'cs-across'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    await status(first.holder, statusOf(ONE, { input: 400 }))
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    const saved = remoteTabResumeTarget(id)
    expect(saved).toEqual({ uuid: ONE, cwd: '/home/dev/work', did: MACHINE.did })
    await closed(id, first)
    // The next run: the tab is restored with what the save wrote.
    noteRestoredRemoteTabs([{ id }])
    const next = await started(id, SSH_TAB, { resume: saved })
    expect(remoteTabConversation(id)).toBe(ONE)
    expect(remoteTabResumeTarget(id)).toEqual(saved)
    await closed(id, next)
  })

  it('a status that shows none (no turn yet) keeps nothing: the Restart begins a new conversation', async () => {
    const id = 'cs-none'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    await status(first.holder, statusOf(ONE))
    await status(first.holder, statusOf(ONE, { input: 0, output: 0 }))
    expect(remoteTabConversation(id)).toBeUndefined()
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    const second = await restarted(id, first)
    expect(resumeOf(argv(second.holder))).toEqual([])
    await closed(id, second)
  })

  it('a status naming the conversation a SessionStart began, with no turn since, keeps nothing however many tokens it shows (a stale figure after a /clear)', async () => {
    const id = 'cs-stale'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: TWO, source: 'clear' })
    await new Promise((r) => setTimeout(r, 40))
    await status(first.holder, statusOf(TWO, { input: 90000 }))
    expect(remoteTabConversation(id)).toBeUndefined()
    // A turn of it names it; a status after that keeps it too.
    first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: TWO })
    await until('its conversation', () => remoteTabConversation(id) === TWO)
    await status(first.holder, statusOf(ONE, { input: 10 }))
    await until('the status\' conversation', () => remoteTabConversation(id) === ONE)
    await closed(id, first)
  })

  it('an id of another shape in a status is never kept', async () => {
    const id = 'cs-odd'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    for (const bad of ['--dangerously-skip-permissions', `${ONE} x`, '../etc', '']) await status(first.holder, statusOf(bad, { input: 500 }))
    expect(remoteTabConversation(id)).toBeUndefined()
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    await closed(id, first)
  })

  // 2.1.3-beta.42 (CDXR42 PR 2): a machine removed and added again has a new id at the same address, and holds the same
  // conversations. A tab the next run restores carries its own on: its saved record names it by id and folder.
  it('a machine removed and added again (a new id at the same address) is handed the restored tab\'s saved conversation', async () => {
    const id = 'cs-added-again'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    await status(first.holder, statusOf(ONE, { input: 500 }))
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    const saved = remoteTabResumeTarget(id)
    await closed(id, first)
    machine = { ...MACHINE, did: '1'.repeat(32), addedAt: 2 }
    noteRestoredRemoteTabs([{ id }])
    const next = await started(id, { ...SSH_TAB, reconnect: true }, { resume: saved })
    expect(resumeOf(argv(next.holder))).toEqual(['--resume', ONE])
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ONE, cwd: '/home/dev/work' })
    await closed(id, next)
  })

  it('an id learned on one machine is never put on another machine\'s launch line, and the log says so', async () => {
    const id = 'cs-machine'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    await status(first.holder, statusOf(ONE, { input: 700 }))
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    // The config now names another machine: its Restart there begins a new conversation.
    machine = OTHER
    const second = await restarted(id, first, { ...SSH_TAB, host: 'pi.lan' })
    expect(resumeOf(argv(second.holder))).toEqual([])
    expect(argv(second.holder)).not.toContain(ONE)
    expect(logs).toContain(`[remote-helper] ${id}: its conversation was learned on another machine, so this start does not resume it by id`)
    await closed(id, second)
  })

  // 2.1.3-beta.42 (CDXR42 PR 2): the machine goes with the saved conversation, so the check above holds after the app starts again too.
  it('the same across an app restart: a saved id is not put on the launch line of a config that now names another machine', async () => {
    const id = 'cs-restored-elsewhere'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    await status(first.holder, statusOf(ONE, { input: 500 }))
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    const saved = remoteTabResumeTarget(id)
    await closed(id, first)
    machine = OTHER
    noteRestoredRemoteTabs([{ id }])
    const next = await started(id, { ...CARRY_ON, host: 'pi.lan' }, { resume: saved })
    expect(resumeOf(argv(next.holder))).toEqual([])
    expect(argv(next.holder)).not.toContain(ONE)
    expect(logs).toContain(`[remote-helper] ${id}: its conversation was learned on another machine, so this start does not resume it by id`)
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    await closed(id, next)
  })

  it('a saved record that names no machine (an earlier version) is still carried on where the tab was saved for', async () => {
    const id = 'cs-restored-old'
    forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs([{ id }])
    const next = await started(id, CARRY_ON, { resume: { uuid: ONE, cwd: '/home/dev/work' } })
    expect(resumeOf(argv(next.holder))).toEqual(['--resume', ONE])
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ONE, cwd: '/home/dev/work' })
    await closed(id, next)
  })

  it('a saved machine id of another shape counts as none', async () => {
    const id = 'cs-restored-odd'
    forgetRemoteHelperTab(id)
    noteRestoredRemoteTabs([{ id }])
    const next = await started(id, CARRY_ON, { resume: { uuid: ONE, cwd: '/home/dev/work', did: 'not-a-machine' } })
    expect(resumeOf(argv(next.holder))).toEqual(['--resume', ONE])
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ONE, cwd: '/home/dev/work' })
    await closed(id, next)
  })
})
