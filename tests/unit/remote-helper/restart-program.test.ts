/**
 * Restart Claude Code (or Codex) on its machine, from a tab
 * that runs it there through the session helper, against a FAKE helper.
 *
 * An SSH Persistent tab's Restart attaches to the session its machine keeps,
 * so a CLI that installed an update of itself there ran on, the update never
 * applied. The new action (index.ts restartRemoteProgram, then the tab's
 * Restart: its kill, then its start) ends that session and launches the CLI
 * again on the tab's conversation:
 *
 * - the action alone ends nothing; its Restart's kill ends the session there
 *   (term.end over the tab's own link, never a let-go), and that Restart's
 *   start launches the CLI again (`--resume <id>` for the conversation the
 *   tab's hook events named), never attaching to the session that ran;
 * - it is taken once: the tab's next plain Restart attaches to its kept
 *   session again, as before;
 * - a tab with the away clock (whose Connection is SSH) takes it too;
 * - a start after it that still finds the ended session running (its end not
 *   done yet) ends it first and launches, never attaching (replaceKept);
 * - it is refused, with why, and nothing changes, for a tab not open through
 *   the helper, a plain terminal, a sign-in tab (an account's sign-in on its
 *   machine runs a CLI there, but is no session to restart), one whose CLI
 *   has not shown yet, and one that is ending or closing (End asked; or a
 *   kill still waiting for a write owed to its session: endAtRestart);
 * - a Codex tab takes it the same way: "Restarting Codex on its machine.",
 *   its Restart ends the session (no let-go), and its next launch resumes
 *   the conversation its hook events named (`resume <id>`), never attached;
 * - a start that is a Restart's of a tab on an account the machine refuses
 *   (prepare's account-refused branch) starts nothing and never attaches
 *   to the session kept for the tab (replaceKept).
 *
 * Mutants this must catch: a kill that ignores endAtRestart (the session is
 * let go of and the Restart attaches to it); a start that ignores
 * replaceKept (it attaches to the still-running session); a start that does
 * not take the mark (no replaceKept); a mark never taken (the next plain
 * Restart ends the session too); a door that does not refuse a plain
 * terminal or a tab whose CLI has not shown; a door that answers a Codex
 * tab with nothing, or one that gives a sign-in tab a program; an
 * endAtRestart taken by a tab already closing; a refused account that
 * attaches to the kept session after a Restart.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'
import { endRemoteTab, forgetRemoteHelperTab, remoteHelperPty, remoteLaunchOf, restartRemoteProgram, setRemoteHelperDeps, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { RemoteHelperPty, remoteLaunchSpec, remoteSessionId, type RemoteTabAccount } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import type { HostProfile } from '../../../src/main/remote-helper/host-accounts'
import type { HelperToolLink } from '../../../src/main/session-helper/manager'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result } from './fake-ssh'
import { testReach } from './reach-fixtures'

const SHA = 'a'.repeat(64)
/** A machine whose logind does not end a user's processes at logout: its
 *  SSH Persistent tabs are kept until they are ended. */
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'pi.lan', port: 22, user: 'dev', label: 'Pi', addedAt: 1,
  os: 'Linux', arch: 'aarch64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-arm64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: 'root', linger: 'no' },
}
/** The same machine with a Codex on it (and no Claude Code): where a Codex tab runs. */
const CODEX_MACHINE: RemoteMachineRecord = { ...MACHINE, claudePath: null, codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' } }
const CODEX_TAB = { provider: 'codex' as const, codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' as const } }
/** A config that never chose a Connection: SSH Persistent. */
const PERSISTENT: SSHOptions = { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' }
/** A config whose Connection is SSH: its holder has the away clock. */
const SSH_TAB: SSHOptions = { ...PERSISTENT, detachable: false }
const INSTALL = 'f'.repeat(32)
const CONVERSATION = '0f8fad5b-d9cb-469f-a165-70867728950e'

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'The default provider', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

/** Codex's remote launch under its own id and name (the tab's "Codex"). */
const codexProvider = { ...provider, id: 'codex', displayName: 'Codex', remoteLaunch: codexRemoteLaunch } as unknown as SessionProvider

let store = ''
let logs: string[] = []
let ssh: FakeSsh
const win = { webContents: { send: () => {} }, isDestroyed: () => false }

function signals(): RemoteSignalDeps & { events: string[] } {
  const events: string[] = []
  return {
    events,
    toolsServed: () => true,
    status: () => {},
    event: (id) => { events.push(id) },
    serve: (_id: string, _p: unknown, _link: HelperToolLink) => true,
    ended: () => {},
    account: () => {},
  }
}

function plugIn(deps: RemoteSignalDeps, machine: RemoteMachineRecord = MACHINE): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    signals: deps,
  })
}

function holderFor(id: string): FakeHolder {
  const h = new FakeHolder(remoteSessionId(id), id, store)
  h.caps = ['core', 'local', 'hooks', 'mcp', 'away', 'screen', 'title', 'status']
  return h
}

/** A record as a Linux helper prints it; an until-ended holder's carries its lifetime. */
function linuxRecord(h: FakeHolder, untilEnded: boolean): Record<string, unknown> {
  const r: Record<string, unknown> = { ...h.record(), endpoint: `/tmp/aicc-1000/${h.sid}-0123456789abcdef.sock` }
  if (untilEnded) { r.away = null; r.lifetime = 'until-ended' }
  return r
}

/**
 * The fake host for one tab's session: each hold, once the holder it last
 * started has ended, starts a new one (its record printed); while one is
 * launched and runs, a hold exits 3 and list mode lists it. `holders` are
 * every holder it started, in order.
 */
function host(id: string, untilEnded: boolean): { holders: FakeHolder[]; current: () => FakeHolder } {
  const holders: FakeHolder[] = [holderFor(id)]
  const current = (): FakeHolder => holders[holders.length - 1]
  ssh.host = {
    answer: (c) => {
      const n = c.values[0]
      if (c.script === 'reads') return { stdout: result(n, {}) }
      if (c.script === 'field') return { stdout: `AICC-HASH ${n} ok ${SHA}\ndev@example.com\n` }
      if (c.script === 'hold') {
        if (current().launch && !current().ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
        if (current().ended) holders.push(holderFor(id))
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(linuxRecord(current(), untilEnded))}\n` }
      }
      if (c.script === 'list') {
        const sessions = current().launch && !current().ended ? [linuxRecord(current(), untilEnded)] : []
        return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions, removed: 0, skipped: 0 })}\n` }
      }
      if (c.script === 'files' || c.script === 'plugin' || c.script === 'unsession' || c.script === 'standin' || c.script === 'account') return { stdout: result(n, {}) }
      return { code: 1 }
    },
    bridge: () => (current().ended ? null : current().connect()),
  }
  return { holders, current }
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
const asked = (h: FakeHolder): string[] => h.requests.map((r) => String(r.t))

/** The renderer's Restart: the PTY manager's kill, then the kill door's forget. */
function restart(id: string, pty: { kill: () => void }): void {
  pty.kill()
  forgetRemoteHelperTab(id, true)
}

beforeEach(() => {
  store = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-restart-program-'))
  logs = []
  registerProvider(provider)
  registerProvider(codexProvider)
})
afterEach(() => {
  setRemoteHelperDeps(null)
  fs.rmSync(store, { recursive: true, force: true })
})

describe('Restart Claude Code on its machine', () => {
  it('an SSH Persistent tab: its Restart ends the session there (term.end, no let-go) and launches the CLI again on its conversation (--resume <id>), never attaching to it', async () => {
    const id = 'restart-kept'
    forgetRemoteHelperTab(id)
    const s = signals()
    plugIn(s)
    const h = host(id, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30)!
    await until('attached', () => h.current().launch !== null && h.current().attached !== null)
    const old = h.current()
    expect(argv(old)).not.toContain('--resume')
    // A turn names the conversation (its hook event).
    old.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: CONVERSATION })
    await until('the hook event', () => s.events.length === 1)

    const r = restartRemoteProgram(id)
    expect(r).toEqual({ ok: true, message: 'Restarting The default provider on its machine.' })
    // The action alone ends nothing.
    await new Promise((res) => setTimeout(res, 30))
    expect(old.endsAsked).toBe(0)
    expect(old.attached).not.toBeNull()

    restart(id, first)
    await until('the session ended there', () => old.ended)
    expect(old.endsAsked).toBe(1)
    expect(asked(old)).not.toContain('term.detach')
    expect(logs.some((l) => l.includes('let go of; its session runs on until it is ended'))).toBe(false)

    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30)! as RemoteHelperPty
    await until('the new launch', () => h.holders.length === 2 && h.current().launch !== null && h.current().attached !== null)
    const now = h.current()
    expect(now).not.toBe(old)
    expect(second.attachedToKept).toBe(false)
    const args = argv(now)
    expect(args[args.indexOf('--resume') + 1]).toBe(CONVERSATION)
    expect(args).not.toContain('--continue')
    expect(logs.some((l) => l.includes(`${id}: through the session helper`) && l.includes('its CLI launched again after its Restart on the machine'))).toBe(true)

    // Taken once: the next plain Restart lets go of the kept session and attaches to it again.
    restart(id, second)
    await until('let go', () => now.attached === null)
    await new Promise((res) => setTimeout(res, 30))
    expect(now.ended).toBe(false)
    expect(now.endsAsked).toBe(0)
    const third = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30)! as RemoteHelperPty
    await until('attached again', () => now.attached !== null)
    expect(third.attachedToKept).toBe(true)
    expect(h.holders.length).toBe(2)
    expect(now.requests.filter((q) => q.t === 'term.launch').length).toBe(1)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.42 (PARI42 PR 4, D4): Pick one (the Conversation not found toast) and Restart and pick a conversation go through this door.
  it('an SSH Persistent tab\'s Restart and pick a conversation: the kept session is ended, and the new launch carries the CLI\'s own list (--resume alone, no id), never attaching to it', async () => {
    const id = 'restart-kept-pick'
    forgetRemoteHelperTab(id)
    const s = signals()
    plugIn(s)
    const h = host(id, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30)!
    await until('attached', () => h.current().launch !== null && h.current().attached !== null)
    const old = h.current()
    old.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: CONVERSATION })
    await until('the hook event', () => s.events.length === 1)
    expect(restartRemoteProgram(id).ok).toBe(true)
    restart(id, first)
    await until('the session ended there', () => old.ended)
    expect(old.endsAsked).toBe(1)
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', useResumePicker: true }, 100, 30)! as RemoteHelperPty
    await until('the new launch', () => h.holders.length === 2 && h.current().launch !== null && h.current().attached !== null)
    expect(second.attachedToKept).toBe(false)
    const args = argv(h.current())
    expect(args).toContain('--resume')
    expect(args).not.toContain(CONVERSATION)
    expect(args).not.toContain('--continue')
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a tab with the away clock (Connection SSH): its Restart ends the holder and launches the CLI again on its conversation', async () => {
    const id = 'restart-clock'
    forgetRemoteHelperTab(id)
    const s = signals()
    plugIn(s)
    const h = host(id, false)
    const first = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)!
    await until('attached', () => h.current().launch !== null && h.current().attached !== null)
    const old = h.current()
    old.hookEvent('Stop', { hook_event_name: 'Stop', session_id: CONVERSATION })
    await until('the hook event', () => s.events.length === 1)
    expect(restartRemoteProgram(id).ok).toBe(true)
    restart(id, first)
    await until('the holder ended', () => old.ended)
    remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)
    await until('the new launch', () => h.holders.length === 2 && h.current().launch !== null)
    const args = argv(h.current())
    expect(args[args.indexOf('--resume') + 1]).toBe(CONVERSATION)
    forgetRemoteHelperTab(id)
  })

  it('a close after the action forgets it: the tab opened again under the same id attaches to nothing it ended', async () => {
    const id = 'restart-closed'
    forgetRemoteHelperTab(id)
    plugIn(signals())
    const h = host(id, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30)!
    await until('attached', () => h.current().attached !== null)
    expect(restartRemoteProgram(id).ok).toBe(true)
    // A close (no Restart follows): the kill, then the close's forget.
    first.kill()
    forgetRemoteHelperTab(id)
    await until('ended', () => h.current().ended)
    const again = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30)!
    await until('a new launch', () => h.holders.length === 2 && h.current().launch !== null)
    expect(logs.filter((l) => l.includes('its CLI launched again after its Restart on the machine'))).toEqual([])
    expect(argv(h.current())).not.toContain('--continue')
    again.kill()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('is refused, with why, and nothing changes: a tab not open through the helper, a plain terminal, and a tab whose CLI has not shown yet', async () => {
    forgetRemoteHelperTab('restart-none')
    plugIn(signals())
    expect(restartRemoteProgram('restart-none')).toEqual({ ok: false, message: 'This tab is not running through the session helper now, so nothing on its machine can be restarted from it. Use Restart.' })

    // Before its CLI has shown: the start runs on, and its kill is a plain Restart's (a let-go).
    const id = 'restart-early'
    forgetRemoteHelperTab(id)
    const h = host(id, true)
    const early = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30)!
    const r = restartRemoteProgram(id)
    expect(r.ok).toBe(false)
    expect(r.message).toBe('The default provider has not started on its machine in this tab yet, or the tab is closing. Use Restart.')
    await until('attached', () => h.current().attached !== null)
    early.kill()
    await until('let go', () => h.current().attached === null)
    await new Promise((res) => setTimeout(res, 30))
    expect(h.current().endsAsked).toBe(0)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)

    // A plain terminal: its machine's login shell, no CLI.
    const plainId = 'restart-plain'
    forgetRemoteHelperTab(plainId)
    const p = host(plainId, false)
    const plain = remoteHelperPty(win, plainId, { ssh: SSH_TAB, shellOnly: true }, 100, 30)!
    await until('attached', () => p.current().attached !== null)
    expect(restartRemoteProgram(plainId)).toEqual({ ok: false, message: 'This tab runs no Claude Code or Codex on its machine. Use Restart.' })
    plain.kill()
    forgetRemoteHelperTab(plainId)
  })

  it('is refused for a sign-in tab (an account\'s sign-in on its machine runs a CLI there, but is not a session to restart), and nothing changes', async () => {
    // A provider whose accounts list this account, as the app's Claude Code package does.
    const via: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async (): Promise<HostProfile[]> => [{ id: 'profile-personal', accountEmail: 'personal@example.com', name: 'Personal' }] }
    registerProvider({ ...provider, remoteLaunch: { ...claudeRemoteLaunch, accounts: () => via } } as unknown as SessionProvider)
    const id = 'restart-signin'
    forgetRemoteHelperTab(id)
    plugIn(signals())
    const h = host(id, false)
    const tab = remoteHelperPty(win, id, { ssh: SSH_TAB, profileId: 'profile-personal', remoteAccountSignIn: true }, 100, 30)!
    await until('the sign-in attached', () => h.current().launch !== null && h.current().attached !== null)
    expect(argv(h.current())).toContain('login')
    expect(restartRemoteProgram(id)).toEqual({ ok: false, message: 'This tab runs no Claude Code or Codex on its machine. Use Restart.' })
    // Nothing was asked of the tab: its kill is a plain one's, and no restart mark is left for its next start.
    expect(logs.some((l) => l.includes('is restarted on its machine at the user\'s ask'))).toBe(false)
    tab.kill()
    await until('its holder ended', () => h.current().ended)
    // 2.1.3-beta.42 (D5): with no link now it is still a sign-in tab, so no mark is taken for it either.
    expect(restartRemoteProgram(id).ok).toBe(false)
    expect(logs.some((l) => l.includes('is restarted on its machine at the user\'s ask'))).toBe(false)
    forgetRemoteHelperTab(id)
  })

  it('is refused once the tab is ending or closing: End asked is refused at the door, and a kill that still waits for a write owed to its session (not exited yet) is refused by the tab itself, ending nothing', async () => {
    const id = 'restart-closing'
    forgetRemoteHelperTab(id)
    plugIn(signals())
    const h = host(id, true)
    const tab = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30)! as RemoteHelperPty
    await until('attached', () => h.current().launch !== null && h.current().attached !== null)
    const old = h.current()
    // A canvas note's Enter is owed to the session, and the tab's own kill (the class's: the app's wrapper
    // also takes the tab out of its open tabs, which the door then refuses first) waits to let go.
    let settle!: () => void
    const owed = tab.owedWrite('\r', new Promise<void>((r) => { settle = r }), () => true)
    RemoteHelperPty.prototype.kill.call(tab)
    expect(tab.lettingGo).toBe(true)
    expect(tab.endAtRestart()).toBe(false)
    settle()
    expect(await owed).toBe(true)
    // Nothing was marked: the close let go of the session as it would have, and ended nothing.
    await until('let go', () => old.attached === null)
    await new Promise((res) => setTimeout(res, 30))
    expect(old.ended).toBe(false)
    expect(old.endsAsked).toBe(0)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)

    // End asked, not answered yet: the tab's door refuses whichever way it reads the tab.
    const again = 'restart-ending'
    forgetRemoteHelperTab(again)
    const e = host(again, true)
    remoteHelperPty(win, again, { ssh: PERSISTENT }, 100, 30)
    await until('attached', () => e.current().launch !== null && e.current().attached !== null)
    const ending = endRemoteTab(again)
    expect(restartRemoteProgram(again).ok).toBe(false)
    expect((await ending).ok).toBe(true)
    expect(e.current().ended).toBe(true)
    expect(logs.some((l) => l.includes('is restarted on its machine at the user\'s ask'))).toBe(false)
    forgetRemoteHelperTab(again)
  })
})

describe('Restart Codex on its machine', () => {
  it('an SSH Persistent Codex tab: "Restarting Codex on its machine.", its Restart ends the session there (term.end, no let-go) and launches Codex again on its conversation (resume <id>), never attaching to it', async () => {
    const id = 'restart-codex'
    forgetRemoteHelperTab(id)
    const s = signals()
    plugIn(s, CODEX_MACHINE)
    const h = host(id, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT, ...CODEX_TAB }, 100, 30)!
    await until('attached', () => h.current().launch !== null && h.current().attached !== null)
    const old = h.current()
    // The first launch: a new conversation, nothing resumed.
    expect(argv(old)).not.toContain('resume')
    // A turn names the conversation (Codex's hook event).
    old.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: CONVERSATION })
    await until('the hook event', () => s.events.length === 1)

    expect(restartRemoteProgram(id)).toEqual({ ok: true, message: 'Restarting Codex on its machine.' })
    // The action alone ends nothing.
    await new Promise((res) => setTimeout(res, 30))
    expect(old.endsAsked).toBe(0)
    expect(old.attached).not.toBeNull()

    restart(id, first)
    await until('the session ended there', () => old.ended)
    expect(old.endsAsked).toBe(1)
    expect(asked(old)).not.toContain('term.detach')
    expect(logs.some((l) => l.includes('let go of; its session runs on until it is ended'))).toBe(false)

    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', ...CODEX_TAB }, 100, 30)! as RemoteHelperPty
    await until('the new launch', () => h.holders.length === 2 && h.current().launch !== null && h.current().attached !== null)
    const now = h.current()
    expect(now).not.toBe(old)
    expect(second.attachedToKept).toBe(false)
    const args = argv(now)
    expect(args[args.indexOf('resume') + 1]).toBe(CONVERSATION)
    expect(args).not.toContain('--last')
    expect(logs.some((l) => l.includes(`${id}: through the session helper`) && l.includes('its CLI launched again after its Restart on the machine'))).toBe(true)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })
})

// 2.1.3-beta.42 (PARI42 PR 4, D5): a tab whose link is gone while its holder still runs on the machine (its terminal ended: a link that
// stayed down) is restarted as a live one is: the action takes the tab's mark with no link to end anything through, and the tab's next
// start ends the CLI still kept for it first, then launches one, so one CLI runs at the end. A holder that cannot be ended starts nothing
// and the tab says so. Reconnect (a start that can only attach) ends nothing; a mark taken back leaves a live tab's session kept.
describe('Restart on a tab whose link is gone and whose holder runs (D5)', () => {
  /** A tab started and attached, its conversation named, then its link gone for good: its terminal let go, its holder running on. */
  async function linkGone(id: string, untilEnded = true): Promise<{ h: ReturnType<typeof host>; old: FakeHolder; shown: string[] }> {
    forgetRemoteHelperTab(id)
    const s = signals()
    plugIn(s)
    const h = host(id, untilEnded)
    const first = remoteHelperPty(win, id, { ssh: untilEnded ? PERSISTENT : SSH_TAB }, 100, 30)!
    await until('attached', () => h.current().launch !== null && h.current().attached !== null)
    const old = h.current()
    old.hookEvent('UserPromptSubmit', { hook_event_name: 'UserPromptSubmit', session_id: CONVERSATION })
    await until('the hook event', () => s.events.length === 1)
    first.kill()
    await until('its link let go', () => old.attached === null)
    expect(old.ended).toBe(false)
    return { h, old, shown: [] }
  }

  it('the action is taken with no link: its Restart then ends the CLI still kept there first, and one CLI runs at the end, on the tab\'s conversation', async () => {
    const id = 'gone-restart'
    const { h, old } = await linkGone(id)
    expect(restartRemoteProgram(id).ok).toBe(true)
    // The action alone ends nothing: there is no link to end it through.
    await new Promise((res) => setTimeout(res, 30))
    expect(old.endsAsked).toBe(0)
    forgetRemoteHelperTab(id, true)
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30)! as RemoteHelperPty
    await until('the new launch', () => h.holders.length === 2 && h.current().launch !== null && h.current().attached !== null)
    expect(old.ended).toBe(true)
    expect(old.endsAsked).toBe(1)
    expect(old.attaches).toBe(1)
    expect(second.attachedToKept).toBe(false)
    const now = h.current()
    expect(now).not.toBe(old)
    const args = argv(now)
    expect(args[args.indexOf('--resume') + 1]).toBe(CONVERSATION)
    expect(args).not.toContain('--continue')
    expect(h.holders.filter((x) => x.launch !== null && !x.ended).length).toBe(1)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a holder that cannot be ended: nothing is launched, the old one is not attached to, and the tab says so', async () => {
    const id = 'gone-unendable'
    const { h, old } = await linkGone(id)
    // Its holder cannot be reached to be ended (its list still shows it).
    const bridge = ssh.host!.bridge
    ssh.host!.bridge = () => null
    expect(restartRemoteProgram(id).ok).toBe(true)
    forgetRemoteHelperTab(id, true)
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30)! as RemoteHelperPty
    const shown: string[] = []
    second.onData((d) => shown.push(d))
    await until('the tab says so', () => shown.join('').includes('could not end'))
    expect(h.holders.length).toBe(1)
    expect(old.ended).toBe(false)
    expect(old.attached).toBeNull()
    expect(second.attachedToKept).toBe(false)
    expect(logs.some((l) => l.includes('attaching to it, nothing is launched'))).toBe(false)
    ssh.host!.bridge = bridge
    second.kill()
    forgetRemoteHelperTab(id)
  })

  it('Reconnect on the same tab ends nothing: it attaches to the kept session', async () => {
    const id = 'gone-reconnect'
    const { h, old } = await linkGone(id)
    forgetRemoteHelperTab(id, true)
    const again = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', attachOnly: true }, 100, 30)! as RemoteHelperPty
    await until('attached', () => old.attached !== null)
    expect(again.attachedToKept).toBe(true)
    expect(old.endsAsked).toBe(0)
    expect(old.ended).toBe(false)
    expect(h.holders.length).toBe(1)
    again.kill()
    await until('let go', () => old.attached === null)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  // Recheck of PARI42 PR 4. The plan said an attach-only start refuses a marked tab. It does not: the start takes the mark first
  // (`replacing = programRestarts.delete(...)`, before the attach-only check) and then attaches, because an attach-only start never launches
  // or replaces anything (session.ts: attachOnly wins over replaceKept). Safe, since nothing is ended; pinned here so it stays so, and so a
  // reader of the plan's sentence finds what the code does: it attaches, ends nothing and uses the mark up.
  //
  // Mutants this must catch: an attach-only start that ends the kept CLI because of the mark; one that refuses the tab; the mark left in
  // place by it (the next ordinary start would then end the CLI it did not ask to end).
  it('an attach-only start of a tab that carries the Restart mark attaches to the kept session, ends nothing, and uses the mark up', async () => {
    const id = 'gone-marked-attach-only'
    const { h, old } = await linkGone(id)
    expect(restartRemoteProgram(id).ok).toBe(true)
    forgetRemoteHelperTab(id, true)
    const waiting = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper', attachOnly: true }, 100, 30)! as RemoteHelperPty
    await until('attached', () => old.attached !== null)
    expect(waiting.attachedToKept).toBe(true)
    expect(old.endsAsked).toBe(0)
    expect(old.ended).toBe(false)
    expect(h.holders.length).toBe(1)
    // The mark went with that start: the tab's next start is an ordinary one, and it attaches to the kept session too, ending nothing.
    waiting.kill()
    await until('let go', () => old.attached === null)
    forgetRemoteHelperTab(id, true)
    const next = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30)! as RemoteHelperPty
    await until('attached again', () => old.attached !== null)
    expect(next.attachedToKept).toBe(true)
    expect(old.endsAsked).toBe(0)
    expect(old.ended).toBe(false)
    expect(h.holders.length).toBe(1)
    next.kill()
    await until('let go again', () => old.attached === null)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a mark taken back (the Restart was refused after main said ok, or never went): the next start attaches to the kept session, and ends nothing', async () => {
    const id = 'gone-takeback'
    const { h, old } = await linkGone(id)
    expect(restartRemoteProgram(id).ok).toBe(true)
    expect(restartRemoteProgram(id, false).ok).toBe(true)
    forgetRemoteHelperTab(id, true)
    const again = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30)! as RemoteHelperPty
    await until('attached', () => old.attached !== null)
    expect(again.attachedToKept).toBe(true)
    expect(old.endsAsked).toBe(0)
    expect(h.holders.length).toBe(1)
    again.kill()
    await until('let go', () => old.attached === null)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a live tab\'s mark taken back: its kill lets go of the session, as a plain Restart\'s does, and the next start attaches to it', async () => {
    const id = 'live-takeback'
    forgetRemoteHelperTab(id)
    plugIn(signals())
    const h = host(id, true)
    const first = remoteHelperPty(win, id, { ssh: PERSISTENT }, 100, 30)!
    await until('attached', () => h.current().launch !== null && h.current().attached !== null)
    const old = h.current()
    expect(restartRemoteProgram(id).ok).toBe(true)
    expect(restartRemoteProgram(id, false)).toEqual({ ok: true, message: 'Not restarting its CLI on its machine.' })
    restart(id, first)
    await until('let go', () => old.attached === null)
    await new Promise((res) => setTimeout(res, 30))
    expect(old.endsAsked).toBe(0)
    expect(old.ended).toBe(false)
    const second = remoteHelperPty(win, id, { ssh: PERSISTENT, remoteVia: 'helper' }, 100, 30)! as RemoteHelperPty
    await until('attached again', () => old.attached !== null)
    expect(second.attachedToKept).toBe(true)
    expect(h.holders.length).toBe(1)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a tab main has never started is still refused with the old words, and takes no mark', async () => {
    forgetRemoteHelperTab('never-started')
    plugIn(signals())
    expect(restartRemoteProgram('never-started')).toEqual({ ok: false, message: 'This tab is not running through the session helper now, so nothing on its machine can be restarted from it. Use Restart.' })
    expect(restartRemoteProgram('never-started', false).ok).toBe(true)
  })
})

describe('a start after the action that finds the ended session still running (replaceKept)', () => {
  /** One holder, launched and running, kept until it is ended. */
  function running(id: string): { old: FakeHolder; next: () => FakeHolder | null } {
    const holder = holderFor(id)
    ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
    let next: FakeHolder | null = null
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'hold') {
          if (!holder.ended) return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 3 }
          next ??= holderFor(id)
          return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(linuxRecord(next, true))}\n` }
        }
        if (c.script === 'list') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: holder.ended ? [] : [linuxRecord(holder, true)], removed: 0, skipped: 0 })}\n` }
        return { stdout: result(n, {}) }
      },
      bridge: () => (holder.ended ? (next ? next.connect() : null) : holder.connect()),
    }
    holder.launch = { t: 'term.launch', argv: ['claude'] }
    holder.child = 'running'
    return { old: holder, next: () => next }
  }

  function tab(id: string, replaceKept: boolean, account?: RemoteTabAccount): RemoteHelperPty {
    const spec = remoteLaunchSpec(MACHINE, { program: MACHINE.claudePath!, args: [], env: {} }, {}, '~', 100, 30)
    return new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: ssh, spec, kind: 'until-ended', ...(replaceKept ? { replaceKept: true } : {}), ...(account ? { account } : {}), log: (m) => logs.push(m), reach: testReach({ runner: ssh, machine: MACHINE, installId: INSTALL, quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 50))) })
  }

  /** The tab's account, which this computer stopped: its start is refused before the machine is read. */
  function stoppedAccount(): RemoteTabAccount {
    const via: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async (): Promise<HostProfile[]> => [{ id: 'profile-stopped', accountEmail: 'stopped@example.com', name: 'Stopped', stopped: true }] }
    return { profileId: 'profile-stopped', via, signIn: false }
  }

  it('it is ended first, and the CLI is launched in a new holder, never attached to', async () => {
    const id = 'replace-running'
    const { old, next } = running(id)
    const pty = tab(id, true)
    await until('the new launch', () => next()?.launch != null && next()?.attached != null)
    expect(old.endsAsked).toBe(1)
    expect(old.ended).toBe(true)
    expect(old.attaches).toBe(0)
    expect(pty.attachedToKept).toBe(false)
    expect(logs).toContain(`[remote-helper] ${remoteSessionId(id)}: the session its CLI's Restart ended still runs on pi.lan; it is ended first, and the CLI launched again`)
    pty.kill()
  })

  it('a refused account (this computer stopped it) after the Restart: nothing starts, and it never attaches to the session its end left running', async () => {
    const id = 'replace-refused'
    const { old, next } = running(id)
    const pty = tab(id, true, stoppedAccount())
    const shown: string[] = []
    pty.onData((d) => shown.push(d))
    await until('the refusal', () => logs.some((l) => l.includes('nothing started, because its account needs attention on this computer')))
    await new Promise((r) => setTimeout(r, 50))
    expect(old.attaches).toBe(0)
    expect(old.attached).toBeNull()
    expect(next()).toBeNull()
    expect(logs.some((l) => l.includes('attaching to it, nothing is launched'))).toBe(false)
    expect(shown.join('')).toContain('needs attention on this computer')
    pty.kill()
  })

  it('the same refusal on a plain Restart (no replaceKept) attaches to the session kept for the tab, as before', async () => {
    const id = 'replace-refused-plain'
    const { old, next } = running(id)
    const pty = tab(id, false, stoppedAccount())
    await until('attached', () => old.attached !== null)
    expect(pty.attachedToKept).toBe(true)
    expect(logs.some((l) => l.includes('attaching to it, nothing is launched (its account needs attention on this computer)'))).toBe(true)
    expect(next()).toBeNull()
    pty.kill()
    await until('let go', () => old.attached === null)
  })

  // Owner, 12 Dec 2026: that attach made no host read, so the tab is told
  // it attached (its usage is then filed under the account its launch was on).
  it('that attach is told to the tab\'s signals as an attach, on its machine', async () => {
    const id = 'replace-refused-told'
    const { old } = running(id)
    const starts: unknown[][] = []
    const deps: RemoteSignalDeps = { ...signals(), started: (...a) => { starts.push(a) } }
    const plan = remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: PERSISTENT }, null, () => true, remoteSessionId(id), 100, 30)
    const pty = new RemoteHelperPty({ appPtyId: id, machine: MACHINE, installId: INSTALL, runner: ssh, spec: plan.spec, plan, signals: deps, kind: 'until-ended', account: stoppedAccount(), log: (m) => logs.push(m), reach: testReach({ runner: ssh, machine: MACHINE, installId: INSTALL, quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 50))) })
    await until('attached', () => old.attached !== null)
    expect(pty.attachedToKept).toBe(true)
    expect(starts).toEqual([[id, 'attach', MACHINE.did]])
    pty.kill()
    await until('let go', () => old.attached === null)
  })

  it('without it (a plain Restart), the same start attaches to the running session and launches nothing', async () => {
    const id = 'replace-not'
    const { old, next } = running(id)
    const pty = tab(id, false)
    await until('attached', () => old.attached !== null)
    expect(pty.attachedToKept).toBe(true)
    expect(old.endsAsked).toBe(0)
    expect(next()).toBeNull()
    pty.kill()
    await until('let go', () => old.attached === null)
  })
})
