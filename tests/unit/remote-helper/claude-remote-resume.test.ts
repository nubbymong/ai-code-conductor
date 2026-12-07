/**
 * planning #489's review (MINOR): a Claude Code tab through the session
 * helper resumes its own conversation by id.
 *
 * Its reconnect used to launch `claude --continue`, the newest conversation
 * in its folder on the machine: with two tabs of one config in one folder
 * (or a Claude Code run there outside the app), a tab could come back on
 * another tab's conversation. Now, as a Codex tab does and a local tab does:
 *
 * - its hook events name its conversation (`session_id`, a UUID), kept for
 *   the tab while it is open (ProviderRemoteLaunch.conversationOf);
 * - a reconnect launches `--resume <id>` with it, only in the folder it ran
 *   in (resumesInItsFolder: Claude Code finds a conversation by its folder);
 *   `--continue` only when no id is known, or the folder is another;
 * - Restart and pick a conversation launches `--resume` alone, its own list;
 * - a save writes it to the tab's record, so the next run's restore resumes
 *   it by id too (session-resume-enrich.ts getRemoteResumeTarget);
 * - a tab that takes the usual SSH path keeps none (no hook event of the
 *   helper's names what it is on there).
 *
 * planning #489's recheck (F4): an id is kept only from an event that shows
 * its transcript is on the host: an event of a turn, or a SessionStart that
 * resumed one. Claude Code's SessionStart at its start and after a /clear
 * names a conversation with no transcript yet, and `--resume <id>` for it
 * makes the CLI exit, Restart after Restart. So a tab nothing was typed in
 * restarts with `--continue` and is saved with none, and a /clear keeps the
 * earlier id until the first message names the new one.
 *
 * Mutants this must catch: conversationOf not given to Claude Code; the id
 * not checked for its shape; --continue whatever the id; the folder check
 * dropped; the usual path keeping a saved id; the save not reading it; an id
 * kept from any event (a start's or a /clear's SessionStart, a
 * Notification); a resumed SessionStart's id not kept.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteLaunchOptions, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { CLAUDE_HOOK_KEEP, claudeRemoteConversation, claudeRemoteLaunch, claudeRemoteResume } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteLaunchOf, remoteTabConversation, remoteTabResumeTarget, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { enrichSessionStateWithResumeTargets, type ResumeEnrichDeps } from '../../../src/main/session-resume-enrich'
import type { SessionState } from '../../../src/main/session-state'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { dropResumeAtFreshStart } from '../../../src/main/fresh-conversation'
import { dropResumeAtFreshStart } from '../../../src/main/fresh-conversation'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
/** A config whose Connection is SSH: the holder has the away clock. */
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const ONE = '0f8fad5b-d9cb-469f-a165-70867728950e'
const TWO = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

describe('Claude Code\'s conversation, as its hook events name it', () => {
  const turn = (session_id: unknown) => ({ hook_event_name: 'UserPromptSubmit', session_id })
  it('a UUID session_id is its conversation; anything else is none', () => {
    expect(claudeRemoteConversation(turn(ONE))).toBe(ONE)
    expect(claudeRemoteConversation(turn(ONE.toUpperCase()))).toBe(ONE.toUpperCase())
    for (const odd of [undefined, null, 42, '', '--continue', `${ONE} --dangerously-skip-permissions`, `${ONE}\n`, ONE.slice(1), 'abc']) {
      expect(claudeRemoteConversation(turn(odd))).toBeNull()
    }
    expect(claudeRemoteConversation({})).toBeNull()
    // It reads the fields the launch's keep-list keeps.
    for (const k of ['session_id', 'hook_event_name', 'source']) expect(CLAUDE_HOOK_KEEP).toContain(k)
  })

  // planning #489's recheck (F4): only an event that shows its transcript is there.
  it('an event of a turn names it; a SessionStart only when it resumed one; any other event, or none named, names none', () => {
    for (const kind of ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'Stop', 'StopFailure']) {
      expect(claudeRemoteConversation({ hook_event_name: kind, session_id: ONE }), kind).toBe(ONE)
    }
    expect(claudeRemoteConversation({ hook_event_name: 'SessionStart', session_id: ONE, source: 'resume' })).toBe(ONE)
    for (const source of ['startup', 'clear', 'compact', undefined, 'Resume']) {
      expect(claudeRemoteConversation({ hook_event_name: 'SessionStart', session_id: ONE, source }), String(source)).toBeNull()
    }
    for (const kind of ['Notification', 'SessionEnd', 'PreCompact', undefined, 42, 'userpromptsubmit']) {
      expect(claudeRemoteConversation({ hook_event_name: kind, session_id: ONE, source: 'resume' }), String(kind)).toBeNull()
    }
    expect(claudeRemoteConversation({ session_id: ONE })).toBeNull()
  })

  it('the package resumes by it, in the folder it ran in', () => {
    expect(claudeRemoteLaunch.conversationOf).toBe(claudeRemoteConversation)
    expect(claudeRemoteLaunch.resumesInItsFolder).toBe(true)
  })
})

describe('where a launch starts in the conversation', () => {
  const at = (o: Partial<Pick<RemoteLaunchOptions, 'conversation' | 'reconnect' | 'pickConversation'>>): string[] => claudeRemoteResume({ reconnect: false, ...o })
  it('a reconnect with an id: --resume <id>; with none, or one of another shape: --continue', () => {
    expect(at({ reconnect: true, conversation: ONE })).toEqual(['--resume', ONE])
    expect(at({ reconnect: true })).toEqual(['--continue'])
    expect(at({ reconnect: true, conversation: '--continue' })).toEqual(['--continue'])
    expect(at({ reconnect: true, conversation: `${ONE} x` })).toEqual(['--continue'])
  })
  it('no reconnect: a new conversation, whatever id is known', () => {
    expect(at({})).toEqual([])
    expect(at({ conversation: ONE })).toEqual([])
  })
  it('Restart and pick a conversation: Claude Code\'s own list, never the id', () => {
    expect(at({ pickConversation: true, reconnect: true, conversation: ONE })).toEqual(['--resume'])
    expect(at({ pickConversation: true })).toEqual(['--resume'])
  })
  it('core\'s launch carries it after the config\'s own arguments, never --continue with it', () => {
    const spec = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: SSH_TAB, model: 'opus' }, null, () => true, remoteSessionId('t'), 100, 30, false, true, { conversation: ONE }).spec
    const i = spec.argv.indexOf('--resume')
    expect(spec.argv.slice(i, i + 2)).toEqual(['--resume', ONE])
    expect(i).toBeGreaterThan(spec.argv.indexOf('opus'))
    expect(spec.argv).not.toContain('--continue')
  })
})

let store = ''
let ssh: FakeSsh
let switchOn = true
const logs: string[] = []
const win = { webContents: { send: () => {} }, isDestroyed: () => false }
/** Each hook event the tab's signals passed on, by kind: core has read it for the conversation by then. */
const seen: string[] = []
const signals: RemoteSignalDeps = { toolsServed: () => false, status: () => {}, event: (_id, e) => { seen.push(e.kind) }, serve: () => false, ended: () => {} }

function plugIn(): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({ remoteSessionsThroughHelper: switchOn }),
    machines: { findByTarget: () => MACHINE, get: () => MACHINE, list: () => [MACHINE], installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    onOutput: () => {},
    log: (m) => logs.push(m),
    signals,
  })
}

/** The host for one holder with the away clock: a hold starts it (its record printed). */
function host(holder: FakeHolder): void {
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\n` }
      if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
      if (c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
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

const argv = (h: FakeHolder): string[] => (h.launch as { argv: string[] }).argv
/** What follows the program on the launch line's tail: from --resume or --continue on. */
const resumeOf = (a: string[]): string[] => {
  const i = a.findIndex((x) => x === '--resume' || x === '--continue')
  if (i < 0) return []
  return a[i] === '--continue' || a[i + 1] === undefined || a[i + 1].startsWith('--') ? [a[i]] : a.slice(i, i + 2)
}

type Tab = { holder: FakeHolder; pty: NonNullable<ReturnType<typeof remoteHelperPty>> }
async function started(id: string, ssh0: SSHOptions = SSH_TAB, extra: Record<string, unknown> = {}): Promise<Tab> {
  const holder = new FakeHolder(remoteSessionId(id), id, store)
  host(holder)
  const pty = remoteHelperPty(win, id, { ssh: ssh0, ...extra }, 100, 30)
  expect(pty).not.toBeNull()
  await until('the launch', () => holder.launch !== null && holder.attached !== null)
  return { holder, pty: pty! }
}
/** The Restart: the renderer's kill, the kill door's forget, then a new start. */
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
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-claude-resume-'))
  switchOn = true
  logs.length = 0
  seen.length = 0
  registerProvider(provider)
  plugIn()
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('a Claude Code tab through the session helper on its machine', () => {
  it('its Restart resumes the conversation its hook events named, by id, never the newest in the folder', async () => {
    const id = 'cl-resume-id'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    expect(resumeOf(argv(first.holder))).toEqual([])
    first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ONE, cwd: '/home/dev/work' })
    const second = await restarted(id, first)
    expect(resumeOf(argv(second.holder))).toEqual(['--resume', ONE])
    expect(argv(second.holder)).not.toContain('--continue')
    // planning #489's recheck (F4): a /clear there names the new one before
    // any transcript of it, so the tab keeps ONE, and a Restart then resumes ONE.
    second.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: TWO, source: 'clear' })
    await until('the /clear\'s SessionStart read', () => seen.filter((k) => k === 'SessionStart').length === 1)
    expect(remoteTabConversation(id)).toBe(ONE)
    const third = await restarted(id, second)
    expect(resumeOf(argv(third.holder))).toEqual(['--resume', ONE])
    // Resumed there, a /clear again, and its first message: that names the new one, which the next Restart takes.
    third.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: ONE, source: 'resume' })
    third.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: TWO, source: 'clear' })
    third.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: TWO })
    await until('its new conversation', () => remoteTabConversation(id) === TWO)
    const fourth = await restarted(id, third)
    expect(resumeOf(argv(fourth.holder))).toEqual(['--resume', TWO])
    await closed(id, fourth)
    expect(remoteTabResumeTarget(id)).toBeUndefined()
  })

  // planning #489's recheck (F4): a tab nothing was typed in. Its
  // SessionStart names a conversation with no transcript yet, which
  // `--resume <id>` would not find: its Restart carries on with --continue,
  // as before, and a save writes none.
  it('a tab whose only hook event is its start\'s SessionStart keeps none: its Restart carries on with --continue', async () => {
    const id = 'cl-resume-untyped'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: ONE, source: 'startup' })
    first.holder.hookEvent('Notification', { hook_event_name: 'Notification', session_id: ONE, notification_type: 'idle_prompt' })
    await until('both events read', () => seen.length === 2)
    expect(remoteTabConversation(id)).toBeUndefined()
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    const second = await restarted(id, first)
    expect(resumeOf(argv(second.holder))).toEqual(['--continue'])
    expect(argv(second.holder)).not.toContain(ONE)
    // A later prompt's event names it, and the next Restart resumes it by id.
    second.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: TWO })
    await until('a turn\'s event to name it', () => remoteTabConversation(id) === TWO)
    const third = await restarted(id, second)
    expect(resumeOf(argv(third.holder))).toEqual(['--resume', TWO])
    await closed(id, third)
  })

  it('a hook event naming no id of Claude Code\'s shape keeps none: its Restart carries on with --continue', async () => {
    const id = 'cl-resume-odd'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: '--dangerously-skip-permissions' })
    first.holder.hookEvent('Stop', { hook_event_name: 'Stop' })
    await new Promise((r) => setTimeout(r, 50))
    expect(remoteTabConversation(id)).toBeUndefined()
    const second = await restarted(id, first)
    expect(resumeOf(argv(second.holder))).toEqual(['--continue'])
    expect(argv(second.holder)).not.toContain('--dangerously-skip-permissions')
    await closed(id, second)
  })

  it('its Restart in another folder there does not resume it by id (Claude Code would not find it): --continue, and the log says why', async () => {
    const id = 'cl-resume-moved'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('PostToolUse', { hook_event_name: 'PostToolUse', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    const second = await restarted(id, first, { ...SSH_TAB, remotePath: '~/other' })
    expect(resumeOf(argv(second.holder))).toEqual(['--continue'])
    expect(argv(second.holder)).not.toContain(ONE)
    expect(logs).toContain(`[remote-helper] ${id}: its conversation ran in another folder on its machine, so this start does not resume it by id`)
    await closed(id, second)
  })

  it('Restart and pick a conversation opens Claude Code\'s own list (--resume alone); the next Restart takes the one picked', async () => {
    const id = 'cl-resume-pick'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    const picked = await restarted(id, first, SSH_TAB, { useResumePicker: true })
    expect(resumeOf(argv(picked.holder))).toEqual(['--resume'])
    expect(argv(picked.holder)).not.toContain(ONE)
    picked.holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: TWO, source: 'resume' })
    await until('the one picked', () => remoteTabConversation(id) === TWO)
    const after = await restarted(id, picked)
    expect(resumeOf(argv(after.holder))).toEqual(['--resume', TWO])
    await closed(id, after)
  })

  it('a restored tab is saved on its conversation and, through the helper, keeps it; on the usual SSH path it keeps none', async () => {
    const helperId = 'cl-resume-restored'
    forgetRemoteHelperTab(helperId)
    const t = await started(helperId, SSH_TAB, { resume: { uuid: ONE, cwd: '/home/dev/work' } })
    expect(remoteTabResumeTarget(helperId)).toEqual({ uuid: ONE, cwd: '/home/dev/work' })
    await closed(helperId, t)
    // The switch off: the usual SSH path, where no hook event of the helper's names what it is on.
    switchOn = false
    const usualId = 'cl-resume-usual'
    forgetRemoteHelperTab(usualId)
    expect(remoteHelperPty(win, usualId, { ssh: SSH_TAB, resume: { uuid: ONE, cwd: '/home/dev/work' } }, 100, 30)).toBeNull()
    expect(remoteTabResumeTarget(usualId)).toBeUndefined()
    forgetRemoteHelperTab(usualId)
  })

  // planning #533 (plan 3.3, L5.2; plan D32): a Switch Account's "Start a new
  // conversation" on a tab that showed its conversation this run. Its start
  // resumes none there (no --resume, no --continue) and keeps none for the
  // next save. Only `true` counts: anything else carries on as before.
  it('a start that begins a new conversation resumes none there and keeps none for the save; only true counts', async () => {
    const id = 'cl-resume-fresh'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    const fresh = await restarted(id, first, SSH_TAB, { freshConversation: true })
    expect(resumeOf(argv(fresh.holder))).toEqual([])
    expect(argv(fresh.holder)).not.toContain(ONE)
    expect(remoteTabConversation(id)).toBeUndefined()
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    fresh.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: TWO })
    await until('the new one', () => remoteTabConversation(id) === TWO)
    const after = await restarted(id, fresh, SSH_TAB, { freshConversation: 'true' })
    expect(resumeOf(argv(after.holder))).toEqual(['--resume', TWO])
    await closed(id, after)
  })

  // planning #533 (L5.2, the review's open point 3): a start that asks for a
  // new conversation but main refuses at its door (its provider is off, another
  // copy of its config runs) never reaches this launch. The door lets go of the
  // conversation first (dropResumeAtFreshStart, run before any refusal), and
  // the starts after it begin a new conversation until the tab has one of its
  // own: a plain Restart would otherwise launch --continue, the newest in its
  // folder, which is the conversation the user chose not to carry on.
  it('a start that asks for a new conversation and is refused at the door: the conversation is let go of there, and the Restarts after it resume none until the tab has its own', async () => {
    const id = 'cl-resume-fresh-refused'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    // The Restart's kill, then the spawn's door: the start is refused after this step.
    first.pty.kill()
    forgetRemoteHelperTab(id, true)
    await until('the holder ended', () => first.holder.ended)
    dropResumeAtFreshStart(id, { freshConversation: true, ssh: SSH_TAB })
    expect(remoteTabConversation(id)).toBeUndefined()
    // What a save would write for the tab: none, so the next run resumes none either.
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    // A plain Restart (no freshConversation of its own): no --resume, and no --continue.
    const plain = await started(id)
    expect(resumeOf(argv(plain.holder))).toEqual([])
    expect(argv(plain.holder)).not.toContain(ONE)
    // Nothing typed there yet: the Restart after that begins a new conversation too.
    const again = await restarted(id, plain)
    expect(resumeOf(argv(again.holder))).toEqual([])
    // Its own conversation named: from then on a Restart carries on with it.
    again.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: TWO })
    await until('the new one', () => remoteTabConversation(id) === TWO)
    const later = await restarted(id, again)
    expect(resumeOf(argv(later.holder))).toEqual(['--resume', TWO])
    await closed(id, later)
  })

  it('the door lets go only for freshConversation === true, and only a tab on another machine waits for its own conversation', async () => {
    const id = 'cl-resume-fresh-door-strict'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    for (const v of [false, 'true', 1, undefined, null]) dropResumeAtFreshStart(id, { freshConversation: v, ssh: SSH_TAB })
    dropResumeAtFreshStart(id, undefined)
    dropResumeAtFreshStart(id, null)
    expect(remoteTabConversation(id)).toBe(ONE)
    const second = await restarted(id, first)
    expect(resumeOf(argv(second.holder))).toEqual(['--resume', ONE])
    // A local tab (no ssh) lets go of nothing here and leaves no mark to take later.
    dropResumeAtFreshStart(id, { freshConversation: true })
    expect(remoteTabConversation(id)).toBeUndefined()
    const third = await restarted(id, second)
    // The conversation was let go of, and no mark waits: the start after it is a reconnect with none known.
    expect(resumeOf(argv(third.holder))).toEqual(['--continue'])
    await closed(id, third)
  })

  it('a closed tab forgets that it asked: the next tab of that id resumes as any does', async () => {
    const id = 'cl-resume-fresh-closed'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    dropResumeAtFreshStart(id, { freshConversation: true, ssh: SSH_TAB })
    await closed(id, first)
    const reopened = await started(id)
    reopened.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    const restartedAgain = await restarted(id, reopened)
    expect(resumeOf(argv(restartedAgain.holder))).toEqual(['--resume', ONE])
    await closed(id, restartedAgain)
  })

  // planning #533 (L5.2, the review's open point 3): a start that asks for a
  // new conversation but main refuses at its door (its provider is off, another
  // copy of its config runs) never reaches this launch. The door lets go of the
  // conversation first (dropResumeAtFreshStart, run before any refusal), and
  // the starts after it begin a new conversation until the tab has one of its
  // own: a plain Restart would otherwise launch --continue, the newest in its
  // folder, which is the conversation the user chose not to carry on.
  it('a start that asks for a new conversation and is refused at the door: the conversation is let go of there, and the Restarts after it resume none until the tab has its own', async () => {
    const id = 'cl-resume-fresh-refused'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    // The Restart's kill, then the spawn's door: the start is refused after this step.
    first.pty.kill()
    forgetRemoteHelperTab(id, true)
    await until('the holder ended', () => first.holder.ended)
    dropResumeAtFreshStart(id, { freshConversation: true, ssh: SSH_TAB })
    expect(remoteTabConversation(id)).toBeUndefined()
    // What a save would write for the tab: none, so the next run resumes none either.
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    // A plain Restart (no freshConversation of its own): no --resume, and no --continue.
    const plain = await started(id)
    expect(resumeOf(argv(plain.holder))).toEqual([])
    expect(argv(plain.holder)).not.toContain(ONE)
    // Nothing typed there yet: the Restart after that begins a new conversation too.
    const again = await restarted(id, plain)
    expect(resumeOf(argv(again.holder))).toEqual([])
    // Its own conversation named: from then on a Restart carries on with it.
    again.holder.hookEvent('Stop', { hook_event_name: 'Stop', session_id: TWO })
    await until('the new one', () => remoteTabConversation(id) === TWO)
    const later = await restarted(id, again)
    expect(resumeOf(argv(later.holder))).toEqual(['--resume', TWO])
    await closed(id, later)
  })

  it('the door lets go only for freshConversation === true, and only a tab on another machine waits for its own conversation', async () => {
    const id = 'cl-resume-fresh-door-strict'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    first.holder.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: ONE })
    await until('its conversation', () => remoteTabConversation(id) === ONE)
    for (const v of [false, 'true', 1, undefined, null]) dropResumeAtFreshStart(id, { freshConversation: v, ssh: SSH_TAB })
    dropResumeAtFreshStart(id, undefined)
    dropResumeAtFreshStart(id, null)
    expect(remoteTabConversation(id)).toBe(ONE)
    const second = await restarted(id, first)
    expect(resumeOf(argv(second.holder))).toEqual(['--resume', ONE])
    // A local tab (no ssh) lets go of nothing here and leaves no mark to take later.
    dropResumeAtFreshStart(id, { freshConversation: true })
    expect(remoteTabConversation(id)).toBeUndefined()
    const third = await restarted(id, second)
    // The conversation was let go of, and no mark waits: the start after it is a reconnect with none known.
    expect(resumeOf(argv(third.holder))).toEqual(['--continue'])
    await closed(id, third)
  })

  it('a closed tab forgets that it asked: the next tab of that id resumes as any does', async () => {
    const id = 'cl-resume-fresh-closed'
    forgetRemoteHelperTab(id)
    const first = await started(id)
    dropResumeAtFreshStart(id, { freshConversation: true, ssh: SSH_TAB })
    await closed(id, first)
    const reopened = await started(id)
    const restartedAgain = await restarted(id, reopened)
    // Nothing asked there: a reconnect with no conversation known carries on (--continue), as before.
    expect(resumeOf(argv(restartedAgain.holder))).toEqual(['--continue'])
    await closed(id, restartedAgain)
  })

  it('a restored tab whose start begins a new conversation: the one it was saved on is neither resumed nor kept', async () => {
    const id = 'cl-resume-fresh-restored'
    forgetRemoteHelperTab(id)
    const t = await started(id, SSH_TAB, { resume: { uuid: ONE, cwd: '/home/dev/work' }, freshConversation: true })
    expect(resumeOf(argv(t.holder))).toEqual([])
    expect(argv(t.holder)).not.toContain(ONE)
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    await closed(id, t)
  })
})

describe('a save writes a Claude Code tab\'s conversation on its machine', () => {
  const state = (sessions: unknown[]): SessionState => ({ sessions, activeSessionId: 's1', savedAt: 1 } as unknown as SessionState)
  const deps = (over: Partial<ResumeEnrichDeps> = {}): ResumeEnrichDeps => ({
    getExactResumeTarget: () => null,
    getLatestTranscriptPath: () => null,
    isExactBindSourceActive: () => true,
    resolveResumeTargetFromTranscript: () => null,
    ...over,
  })
  it('an SSH tab: the one its hook events there named, with its folder there', () => {
    const s = state([{ id: 's1', provider: 'claude', sessionType: 'ssh', pendingResumeUuid: TWO }])
    enrichSessionStateWithResumeTargets(s, deps({ getRemoteResumeTarget: () => ({ uuid: ONE, cwd: '/home/dev/work' }) }))
    expect(s.sessions[0]).toMatchObject({ resumeUuid: ONE, resumeCwd: '/home/dev/work' })
    expect(s.sessions[0].pendingResumeUuid).toBeUndefined()
  })
  it('never a local tab, and never an id of another shape or one with no folder', () => {
    const asked: string[] = []
    const s = state([
      { id: 's1', provider: 'claude', sessionType: 'local' },
      { id: 's2', provider: 'claude', sessionType: 'ssh' },
      { id: 's3', provider: 'claude', sessionType: 'ssh' },
    ])
    enrichSessionStateWithResumeTargets(s, deps({
      getRemoteResumeTarget: (sid) => { asked.push(sid); return sid === 's2' ? { uuid: '--continue', cwd: '/home/dev/work' } : { uuid: ONE, cwd: '' } },
    }))
    expect(asked).toEqual(['s2', 's3'])
    for (const r of s.sessions) expect(r.resumeUuid).toBeUndefined()
  })
  it('two tabs on one conversation: one keeps it', () => {
    const s = state([
      { id: 's1', provider: 'claude', sessionType: 'ssh' },
      { id: 's2', provider: 'claude', sessionType: 'ssh' },
    ])
    enrichSessionStateWithResumeTargets(s, deps({ getRemoteResumeTarget: () => ({ uuid: ONE, cwd: '/home/dev/work' }) }))
    expect(s.sessions.filter((r) => r.resumeUuid === ONE)).toHaveLength(1)
  })
})
