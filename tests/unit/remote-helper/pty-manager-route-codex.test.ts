/**
 * 2.1.3-beta.25 plan phase 2: a Codex SSH tab through the
 * real spawnPty SSH branch, with node-pty's spawn captured (it throws once it
 * has the argv, as pty-manager-route.test.ts does).
 *
 * - The SSH branch no longer refuses a Codex tab: it goes through the session
 *   helper on its machine, its CLI Codex as the machine's Check found it,
 *   with the arguments and variables of the Codex package's remote launch.
 * - It never takes the usual SSH path (decided Q1): for every reason the
 *   helper cannot take it (the machine not added or not checked, a password,
 *   a container, records that do not read, the helper not plugged in),
 *   node-pty is never reached, no ssh starts, and the tab says the state that
 *   one map gives the reason, with its action, as a Claude Code tab does
 *   (2.1.3-beta.38 fix round: a machine or refused reason), or the step that
 *   mends it (a NOT-YET reason, and a launch no Check mends).
 * - Its conversation: the id its own hook events named is kept for the tab;
 *   a Restart launches `codex resume <id>`; a close forgets it. Fix round 1:
 *   a tab the next run restores carries on with the one it was saved on, and
 *   the launch names Codex's own hook kinds, so its PermissionRequest reaches
 *   the app; a launch its holder refuses names Codex and no usual SSH path.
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
import { setRemoteHelperDeps, isRemoteHelperTab, forgetRemoteHelperTab, remoteTabConversation, remoteTabResumeTarget, noteRestoredRemoteTabs, endRemoteTab, remoteHelperFlowState, remoteHelperPty, CLI_NOT_FOUND_RE, type RemoteSignalDeps } from '../../../src/main/remote-helper'
import { REMOTE_ROUTE_REASONS, SSH_THROUGH_HELPER, routeNoteOf, routeStateLine } from '../../../src/shared/remote-machines'
import { ptyUsualPathNoteChannel } from '../../../src/shared/ipc-channels'
import { CODEX_HOOK_EVENTS } from '../../../src/main/providers/codex/hooks'
import { claudeRemoteLaunch, claudeRemoteProgram } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch, codexRemoteProgram } from '../../../src/main/providers/codex/remote-launch'
import { POST_CONNECT_CLI_WRAPPER, POST_CONNECT_ENV, remoteHelperCommands, remoteSessionId } from '../../../src/main/remote-helper/session'
import { ANCHOR_HELD } from '../../../src/main/remote-helper/scripts'
import { FakeSsh, result } from './fake-ssh'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { HELPER_ONLY_STEP, HELPER_ONLY_WHY, MARKED_STEP, PASSWORD_SIGN_IN_ABSENT, ROUTE_WHY } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { HOOK_MODE_ENV } from '../../../src/main/session-helper/protocol'
import { recordOutputReaders, entriesOf } from '../../helpers/session-output-readers'

const base = {
  resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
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
/** Each hook event the app was given, as `<tab id> <kind>`. */
const kinds: string[] = []
const signals: RemoteSignalDeps = {
  toolsServed: () => true,
  status: () => {},
  event: (id, e) => { events.push(id); kinds.push(`${id} ${e.kind}`) },
  serve: () => false,
  ended: () => {},
}
// Its first argument is the remote sessions switch's old place: nothing reads it since 2.1.3-beta.38 (no switch).
function plugIn(_switchOn: boolean, machine: RemoteMachineRecord | null = MACHINE, over: { findByTarget?: () => RemoteMachineRecord | undefined } = {}): void {
  ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: over.findByTarget ?? (() => machine ?? undefined), installId: () => 'f'.repeat(32) } as never,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
    signals,
  })
}

/** What the tab was sent, its route notes (its toast's: pty:usualPathNote),
 *  and whether node-pty was reached. */
async function startCodex(id: string, tab: SSHOptions, extra: Record<string, unknown> = {}): Promise<{ shown: string; reachedNodePty: boolean; notes: string[] }> {
  const sent: string[] = []
  const notes: string[] = []
  const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) sent.push(String(d)); if (ch === ptyUsualPathNoteChannel(id)) notes.push(String(d)) } }, isDestroyed: () => false } as never
  captured = null
  spawnPty(tabWin, id, { ssh: tab, cols: 100, rows: 30, ...CODEX, ...extra })
  await until(() => sent.length > 0)
  return { shown: sent.join(''), reachedNodePty: captured !== null, notes }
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
  kinds.length = 0
  registerProvider(claudeProvider)
  registerProvider(codexProvider)
})
afterEach(() => setRemoteHelperDeps(null))

describe('a Codex SSH tab never takes the usual SSH path: nothing starts and the tab says the step (decided Q1)', () => {
  const cases: Array<[string, SSHOptions, boolean, RemoteMachineRecord | null, keyof typeof ROUTE_WHY]> = [
    ['a machine not added', SSH_TAB, true, null, 'notAdded'],
    ['a machine not checked', SSH_TAB, true, { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } }, 'notChecked'],
    ['a password sign-in', { ...SSH_TAB, password: 'pw' }, true, MACHINE, 'password'],
    // 2.1.3-beta.39: a container goes through the helper placed in it (pty-manager-route.test.ts); a command that opens a shell of its own is what stays on the list.
    ['a post-connect command that opens a shell', { ...SSH_TAB, postCommand: 'su -' }, true, MACHINE, 'postCommandOpens'],
    // 2.1.3-beta.26: Runtime settings the app does not compose.
    ['Runtime settings the app does not compose', { ...SSH_TAB, runtime: { type: 'container', container: 'bad name' } }, true, MACHINE, 'containerUnread'],
    // 2.1.3-beta.26 (ADR-030 D8): a post-connect command goes
    // through (and with a sudo password saved for it too); from 2.1.3-beta.39 (lane LEG39, PR 2) on a login shell outside the sh family too (route-login-shells.test.ts).
    // SSH Persistent on a machine whose logind ends your processes
    // at logout goes through the helper, not kept (route-helper-only.test.ts), where it started nothing.
  ]
  for (const [name, tab, on, machine, reason] of cases) {
    it(`${name}: node-pty is never reached, no ssh starts, and the tab says the reason's state (a machine or refused reason) or the reason and the step (a NOT-YET one)`, async () => {
      forgetRemoteHelperTab('cx-route')
      plugIn(on, machine)
      const { shown, reachedNodePty, notes } = await startCodex('cx-route', tab)
      expect(reachedNodePty).toBe(false)
      expect(ssh.calls).toHaveLength(0)
      // 2.1.3-beta.26: a password's reason names why its sign-in cannot run (here: none plugged in).
      const why = `${HELPER_ONLY_WHY[reason] ?? ROUTE_WHY[reason]}${reason === 'password' ? `: ${PASSWORD_SIGN_IN_ABSENT}` : ''}`
      // 2.1.3-beta.38 fix round (the remote cutover): a machine or refused
      // reason says the one map's state and action, in the terminal and the
      // toast (its note, led by the reason's key), as a Claude Code tab does;
      // a NOT-YET one, whose state (Usual SSH path) is false for a tab with
      // no usual path, says the reason and the step, with no toast.
      if (REMOTE_ROUTE_REASONS[reason].class === 'notYet') {
        expect(shown).toContain(`This tab runs on its machine through the session helper only, and it cannot start now: ${why}. Next: ${HELPER_ONLY_STEP[reason]}.`)
        expect(notes).toEqual([])
      } else {
        expect(shown).toContain(routeStateLine(reason))
        expect(shown).not.toContain('cannot start now')
        expect(notes).toEqual([routeNoteOf(reason, why)])
      }
      expect(logs).toContain(`[remote-helper] cx-route: nothing started, because its provider (Codex) runs on other machines through the session helper only and ${why}`)
      expect(isRemoteHelperTab('cx-route')).toBe(true)
    })
  }

  it('the session helper\'s records do not read: nothing starts, never the usual path', async () => {
    forgetRemoteHelperTab('cx-records')
    plugIn(true, MACHINE, { findByTarget: () => { throw new Error('EBUSY: resource busy or locked, open') } })
    const { shown, reachedNodePty, notes } = await startCodex('cx-records', SSH_TAB)
    expect(reachedNodePty).toBe(false)
    // 2.1.3-beta.38 fix round: its state (Launch not made, Check), with the whole reason on its toast's title.
    expect(shown).toContain(routeStateLine('launch'))
    expect(notes).toEqual([routeNoteOf('launch', 'the session helper\'s records could not be read (EBUSY: resource busy or locked, open)')])
    expect(HELPER_ONLY_STEP.launch).toBe(HELPER_ONLY_STEP.notChecked)
  })

  it('its machine\'s Check found no Codex: the launch is refused, nothing starts, and the tab says so', async () => {
    forgetRemoteHelperTab('cx-nocodex')
    plugIn(true, { ...MACHINE, codex: undefined })
    const { shown, reachedNodePty, notes } = await startCodex('cx-nocodex', SSH_TAB)
    expect(reachedNodePty).toBe(false)
    expect(ssh.calls).toHaveLength(0)
    // 2.1.3-beta.38 fix round: its state (Launch not made, Check: the step
    // that mends it), the whole reason on its toast's title.
    expect(shown).toContain(routeStateLine('launch'))
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatch(/^launch: This tab cannot start through the session helper now: .*Codex was not found on its machine at its last Check .*install Codex there\.$/)
  })

  it('a container tab\'s refusal reads each provider\'s own missing-CLI sentence, thrown by its real launch: a provider that words it otherwise fails here, not in a tab', () => {
    const said = (f: () => unknown): string => {
      try { f() } catch (err) { return (err as Error).message }
      return ''
    }
    const none = { flavour: 'linux', claudePath: null, codex: undefined } as never
    const noneWindows = { flavour: 'windows', claudePath: null, codex: undefined } as never
    for (const [name, make] of [['Claude Code', claudeRemoteProgram], ['Codex', codexRemoteProgram]] as const) {
      for (const m of [none, noneWindows]) {
        const message = said(() => make(m))
        expect(message, name).toMatch(/was not found on its machine at its last Check/)
        expect(CLI_NOT_FOUND_RE.exec(message)?.[1], `${name}: ${message}`).toBe(name)
      }
    }
    // The sentences that say something else about a provider's program are never read as a missing one.
    expect(CLI_NOT_FOUND_RE.test('the version of Codex on its machine did not read at its last Check')).toBe(false)
  })

  it('the helper not plugged in (no deps): nothing starts, never the usual path', async () => {
    forgetRemoteHelperTab('cx-nodeps')
    setRemoteHelperDeps(null)
    // beta.33 lane S1: its note is counted and fed through the one output
    // pipeline as every note is (it had been sent uncounted).
    const readers = recordOutputReaders()
    try {
      const { shown, reachedNodePty } = await startCodex('cx-nodeps', SSH_TAB)
      expect(reachedNodePty).toBe(false)
      expect(shown).toMatch(/This tab runs on its machine through the session helper only, and it cannot start now: /)
      expect(entriesOf(readers.counted, 'cx-nodeps').reduce((n, b) => n + b, 0)).toBe(shown.length)
      expect(entriesOf(readers.fed, 'cx-nodeps').join('')).toBe(shown)
    } finally {
      readers.restore()
    }
  })

  // 2.1.3-beta.30 (plan step L2.1): the deps are plugged in on
  // every system, so a start before they are in says the same on each: not
  // ready yet, Restart in a moment. Until beta.29 the app on macOS or Linux
  // said the preview ran from Windows only (red there before the change).
  it('the helper not plugged in, from the app on Windows, macOS or Linux: the same not-ready note and step, for a Codex tab and a sign-in tab', async () => {
    const real = Object.getOwnPropertyDescriptor(process, 'platform')!
    setRemoteHelperDeps(null)
    try {
      for (const p of ['win32', 'darwin', 'linux'] as const) {
        Object.defineProperty(process, 'platform', { value: p, configurable: true })
        const shown: string[] = []
        const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch.startsWith('pty:data:')) shown.push(String(d)) } }, isDestroyed: () => false } as never
        forgetRemoteHelperTab(`cx-ready-${p}`)
        forgetRemoteHelperTab(`cx-ready-signin-${p}`)
        expect(remoteHelperPty(tabWin, `cx-ready-${p}`, { ssh: SSH_TAB, ...CODEX }, 80, 24), p).not.toBeNull()
        expect(remoteHelperPty(tabWin, `cx-ready-signin-${p}`, { ssh: SSH_TAB, profileId: 'profile-x', remoteAccountSignIn: true }, 80, 24), p).not.toBeNull()
        await until(() => shown.join('').includes('cannot start now') && shown.join('').includes('did not start'))
        const text = shown.join('')
        expect(text, p).toContain('This tab runs on its machine through the session helper only, and it cannot start now: the session helper is not ready on this computer yet. Next: Restart in a moment.')
        expect(text, p).toContain('Sign in on this machine did not start: the session helper is not ready on this computer yet.')
        expect(text, p).not.toMatch(/Windows/)
        forgetRemoteHelperTab(`cx-ready-${p}`)
        forgetRemoteHelperTab(`cx-ready-signin-${p}`)
      }
    } finally {
      Object.defineProperty(process, 'platform', real)
    }
  })

  // 2.1.3-beta.38 (the remote cutover): met with the switch off until then.
  it('a marked (kept) Codex tab says the marked tab\'s step', async () => {
    forgetRemoteHelperTab('cx-marked')
    plugIn(true, { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } })
    const { shown } = await startCodex('cx-marked', { ...SSH_TAB, detachable: true }, { remoteVia: 'helper' })
    expect(shown).toContain(`This tab's session is kept by the session helper on its machine, and it cannot be opened now: ${ROUTE_WHY.notChecked}. Next: ${MARKED_STEP.check}.`)
  })

  // 2.1.3-beta.26: a start that starts
  // nothing tells the renderer so (`nothing`), pushed and caught up, so the
  // command bar never counts such a partner terminal as at its shell and types
  // into its note; a start through the helper that starts its terminal does not.
  it('a start that starts nothing says so in its flow state (`nothing`), pushed and caught up: a Codex config\'s partner on password sign-in, the helper not plugged in, a sign-in tab that cannot start', async () => {
    const flowsOf = (id: string) => {
      const flows: unknown[] = []
      const shown: string[] = []
      const tabWin = { webContents: { send: (ch: string, d: unknown) => { if (ch === `ssh:flowState:${id}`) flows.push(d); if (ch === `pty:data:${id}`) shown.push(String(d)) } }, isDestroyed: () => false } as never
      return { flows, shown, tabWin }
    }
    const NOTHING = { state: SSH_THROUGH_HELPER, nothing: true }
    // The route's own (startsNothing).
    const partner = flowsOf('cx-nothing-s1-partner')
    forgetRemoteHelperTab('cx-nothing-s1-partner')
    plugIn(true)
    captured = null
    spawnPty(partner.tabWin, 'cx-nothing-s1-partner', { ssh: { ...SSH_TAB, password: 'pw' }, cols: 100, rows: 30, ...CODEX, shellOnly: true })
    await until(() => partner.shown.length > 0)
    expect(captured).toBeNull()
    // 2.1.3-beta.39 (lane LEG39, PR 5): the password shape has its own state (a machine reason, with its step), so the terminal says it.
    expect(partner.shown.join('')).toContain(routeStateLine('password'))
    expect(partner.flows).toEqual([NOTHING])
    expect(remoteHelperFlowState('cx-nothing-s1-partner')).toEqual(NOTHING)
    // The helper not plugged in (helperOnlyNotStarted), and a sign-in tab (signInNotStarted).
    setRemoteHelperDeps(null)
    const nodeps = flowsOf('cx-nothing-nodeps')
    forgetRemoteHelperTab('cx-nothing-nodeps')
    expect(remoteHelperPty(nodeps.tabWin, 'cx-nothing-nodeps', { ssh: SSH_TAB, ...CODEX }, 80, 24)).not.toBeNull()
    expect(nodeps.flows).toEqual([NOTHING])
    expect(remoteHelperFlowState('cx-nothing-nodeps')).toEqual(NOTHING)
    const signIn = flowsOf('cx-nothing-signin')
    forgetRemoteHelperTab('cx-nothing-signin')
    expect(remoteHelperPty(signIn.tabWin, 'cx-nothing-signin', { ssh: SSH_TAB, profileId: 'profile-x', remoteAccountSignIn: true }, 80, 24)).not.toBeNull()
    expect(signIn.flows).toEqual([NOTHING])
    expect(remoteHelperFlowState('cx-nothing-signin')).toEqual(NOTHING)
    // A Codex config's partner the helper takes: through the helper, with no `nothing`.
    const through = flowsOf('cx-through-s1-partner')
    forgetRemoteHelperTab('cx-through-s1-partner')
    plugIn(true)
    spawnPty(through.tabWin, 'cx-through-s1-partner', { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX, shellOnly: true })
    expect(through.flows).toEqual([{ state: SSH_THROUGH_HELPER }])
    expect(remoteHelperFlowState('cx-through-s1-partner')).toEqual({ state: SSH_THROUGH_HELPER })
    killPty('cx-through-s1-partner')
    for (const id of ['cx-nothing-s1-partner', 'cx-nothing-nodeps', 'cx-nothing-signin', 'cx-through-s1-partner']) forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): a saved password the app cannot sign in with starts nothing, for Claude Code as for the other assistant.
  it('a Claude Code tab with a saved password the app cannot sign in with starts nothing: node-pty is not called', () => {
    forgetRemoteHelperTab('cl-route')
    plugIn(true)
    captured = null
    try { spawnPty({ webContents: { send() {} }, isDestroyed: () => false } as never, 'cl-route', { ssh: { ...SSH_TAB, password: 'pw' }, cols: 100, rows: 30 }) } catch (err) { if ((err as Error).message !== '__spawn_captured__') throw err }
    expect(captured).toBeNull()
    forgetRemoteHelperTab('cl-route')
  })

  // 2.1.3-beta.39 (lane LEG39, PR 4): a command that opens a shell the table does not take starts nothing, for Claude Code as for Codex.
  it('a Claude Code tab whose command opens a shell the table does not take starts nothing: node-pty is not called', () => {
    forgetRemoteHelperTab('cl-opens')
    plugIn(true)
    captured = null
    try { spawnPty({ webContents: { send() {} }, isDestroyed: () => false } as never, 'cl-opens', { ssh: { ...SSH_TAB, postCommand: 'su -' }, cols: 100, rows: 30 }) } catch (err) { if ((err as Error).message !== '__spawn_captured__') throw err }
    expect(captured).toBeNull()
    forgetRemoteHelperTab('cl-opens')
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
        if (c.script === 'reads' || c.script === 'files' || c.script === 'homeskills') return { stdout: result(c.values[0], {}) }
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
    // No host file is read for a Codex tab; its one session file goes before
    // the launch. Plan phase 5: the account it is signed in as is read for its
    // label, by the helper's field mode: the email claim of the machine's own
    // Codex sign-in, the tab having no account of its own.
    // 2.1.3-beta.42 (PARI42 PR 5, D16): this computer holds no Codex account here, which start-up and a Check do not read, so the tab's
    // own start reads its machine once for the header's Codex part (the one exec of the accounts script; the launch is as it was).
    // LEFT44 (c): the app's skills are placed in Codex's own folder there, after the session's files.
    expect(ssh.scripts().filter((x) => x !== 'accounts')).toEqual(['field', 'hold', 'files', 'homeskills', 'bridge'])
    expect(ssh.scripts().filter((x) => x === 'accounts')).toHaveLength(1)
    expect(ssh.calls.find((c) => c.script === 'field')!.values.slice(5)).toEqual(['.codex/auth.json', 'tokens.id_token.email'])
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

  /** The fake host for one holder: its hold prints its record (kept until
   *  ended when `kept`), the session's files and an End are answered. */
  function hostFor(holder: FakeHolder, kept: boolean, bridge: () => ReturnType<FakeHolder['connect']> | null = () => (holder.ended ? null : holder.connect())): void {
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'hold') {
          const record: Record<string, unknown> = { ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` }
          if (kept) { record.away = null; record.lifetime = 'until-ended' }
          return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify(record)}\n` }
        }
        if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
        return { code: 1 }
      },
      bridge,
    }
  }
  const tabWin = { webContents: { send() {} }, isDestroyed: () => false } as never

  // 2.1.3-beta.26 (ADR-030 D8): its config's post-connect
  // command runs first, in its login shell, where it started nothing before.
  it('a Codex tab whose config has a post-connect command: through the helper, the CLI wrapper first, the command in a variable only, then Codex as without it', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-d8-'))
    const id = 'cx-d8'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    forgetRemoteHelperTab(id)
    plugIn(true)
    hostFor(holder, false)
    spawnPty(tabWin, id, { ssh: { ...SSH_TAB, postCommand: 'export CX_D8_MARK=1' }, cols: 100, rows: 30, ...CODEX })
    await until(() => holder.attached !== null && holder.launch !== null)
    const launch = holder.launch as { argv: string[]; cwd: string; env: Record<string, string> }
    expect(launch.argv.slice(0, 5)).toEqual([MACHINE.shell, '-il', '-c', POST_CONNECT_CLI_WRAPPER, MACHINE.shell])
    expect(launch.argv.slice(7, 13)).toEqual(['Codex', MACHINE.codex!.path, '-m', 'gpt-5.5', '--sandbox', 'workspace-write'])
    expect(launch.env[POST_CONNECT_ENV]).toBe('export CX_D8_MARK=1')
    expect(launch.cwd).toBe(MACHINE.home)
    expect(launch.argv.join(' ')).not.toContain('CX_D8_MARK')
    expect(logs.join('\n')).not.toContain('CX_D8_MARK')
    killPty(id)
    forgetRemoteHelperTab(id)
    await until(() => holder.ended)
  })

  // Fix round 1 (finding 3): Codex's events are named by its own six kinds,
  // PermissionRequest among them, which the nine Claude Code kinds a holder
  // takes by default do not hold: without them an approval never reached the app.
  it('the launch names Codex\'s six hook kinds to a holder that takes them, and the tab\'s PermissionRequest reaches the app', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-kinds-'))
    const id = 'cx-kinds'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'status']
    forgetRemoteHelperTab(id)
    plugIn(true)
    hostFor(holder, false)
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect((holder.launch as { hookKinds?: string[] }).hookKinds).toEqual([...CODEX_HOOK_EVENTS])
    holder.hookEvent('PermissionRequest', { hook_event_name: 'PermissionRequest', session_id: ID, tool_name: 'never kept' })
    await until(() => kinds.includes(`${id} PermissionRequest`))
    killPty(id)
    forgetRemoteHelperTab(id)
    await until(() => holder.ended)
  })

  it('a holder that does not take a launch\'s hook kinds (no `status` offer) is launched as before, with none named', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-nokinds-'))
    const id = 'cx-nokinds'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    forgetRemoteHelperTab(id)
    plugIn(true)
    hostFor(holder, false)
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(holder.launch).not.toHaveProperty('hookKinds')
    expect(logs).toContain(`[remote-helper] ${id}: its holder on ${MACHINE.host} does not take the hook kinds a launch names; only the nine reach the app`)
    killPty(id)
    forgetRemoteHelperTab(id)
    await until(() => holder.ended)
  })

  // Fix round 1 (finding 6): the conversation outlives the app's run. A save
  // writes it to the tab's record (remoteTabResumeTarget, read by the save:
  // app-session-durability.test.ts), and the restored tab's spawn hands it back.
  it('a restored kept tab whose session is gone on its machine launches `codex resume <id>` on the conversation it was saved on, and keeps it for the next save', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-restored-'))
    const id = 'cx-restored'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.caps = [...holder.caps, 'status']
    forgetRemoteHelperTab(id)
    plugIn(true)
    hostFor(holder, true)
    noteRestoredRemoteTabs([{ id }])
    spawnPty(tabWin, id, { ssh: { ...SSH_TAB, detachable: true }, cols: 100, rows: 30, ...CODEX, remoteVia: 'helper', resume: { uuid: ID, cwd: '/home/ops' } })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect((holder.launch as { argv: string[] }).argv.slice(4, 7)).toEqual([MACHINE.codex!.path, 'resume', ID])
    // Saved again as it is until a hook event names another.
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ID, cwd: '/home/ops' })
    const NEXT = '019dd000-0001-7000-8000-0000000000c2'
    holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: NEXT })
    await until(() => remoteTabConversation(id) === NEXT)
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: NEXT, cwd: '/home/ops' })
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
    expect(remoteTabResumeTarget(id)).toBeUndefined()
  })

  // ADR-030 P3 on a clean-up host, its fallback: where logind
  // ends your processes at logout, an SSH Persistent Codex tab goes through
  // the helper not kept, its holder from the anchored hold, and a restored one
  // (no mark) carries on with the conversation it was saved on, by its id.
  it('SSH Persistent on a machine whose logind ends your processes at logout: through the helper, not kept, anchored; restored, it launches `codex resume <id>`', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-anchored-'))
    const id = 'cx-anchored'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    forgetRemoteHelperTab(id)
    plugIn(true, { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } })
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'anchor') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\nAICC-RESULT ${n} ${ANCHOR_HELD}\n` }
        if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
        return { code: 1 }
      },
      bridge: () => (holder.ended ? null : holder.connect()),
    }
    noteRestoredRemoteTabs([{ id }])
    captured = null
    spawnPty(tabWin, id, { ssh: { ...SSH_TAB, detachable: true }, cols: 100, rows: 30, ...CODEX, configId: 'cfg-codex', resume: { uuid: ID, cwd: '/home/ops' } })
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(ssh.scripts()).toContain('anchor')
    expect(ssh.scripts()).not.toContain('hold')
    expect((holder.launch as { argv: string[] }).argv.slice(4, 7)).toEqual([MACHINE.codex!.path, 'resume', ID])
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: through the session helper`) && l.includes('not kept (no re-attach'))).toBe(true)
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
    // One restored with no conversation saved begins a new one (2.1.3-beta.42: never the newest there).
    const id2 = 'cx-anchored-2'
    const second = new FakeHolder(remoteSessionId(id2), id2, store)
    forgetRemoteHelperTab(id2)
    const answer = ssh.host.answer
    ssh.host = {
      answer: (c) => (c.script === 'anchor' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...second.record(), endpoint: `/tmp/aicc-1000/${second.sid}-0123456789abcdef.sock` })}\nAICC-RESULT ${c.values[0]} ${ANCHOR_HELD}\n` } : answer(c)),
      bridge: () => (second.ended ? null : second.connect()),
    }
    noteRestoredRemoteTabs([{ id: id2 }])
    spawnPty(tabWin, id2, { ssh: { ...SSH_TAB, detachable: true }, cols: 100, rows: 30, ...CODEX, configId: 'cfg-codex' })
    await until(() => second.attached !== null && second.launch !== null)
    expect((second.launch as { argv: string[] }).argv[4]).toBe(MACHINE.codex!.path)
    expect((second.launch as { argv: string[] }).argv).not.toContain('--last')
    expect((second.launch as { argv: string[] }).argv).not.toContain('resume')
    await endRemoteTab(id2)
    forgetRemoteHelperTab(id2)
  })

  // Where logind gave the Check no answer, a
  // Claude Code SSH Persistent tab keeps the usual path, as before; a Codex
  // one has none (it used to start nothing there), so it goes through the
  // helper not kept, on the one-shot hold (no anchor: nothing measured that
  // a holder there ends with its exec), and the log says why it is not kept.
  it('SSH Persistent on a machine whose logind gave the Check no answer: through the helper, not kept, on the one-shot hold; restored, it launches `codex resume <id>`', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-unread-'))
    const id = 'cx-unread'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    forgetRemoteHelperTab(id)
    plugIn(true, { ...MACHINE, logind: { kill: '', exclude: '', linger: '' } })
    ssh.host = {
      answer: (c) => {
        const n = c.values[0]
        if (c.script === 'hold') return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files' || c.script === 'unsession') return { stdout: result(n, {}) }
        return { code: 1 }
      },
      bridge: () => (holder.ended ? null : holder.connect()),
    }
    noteRestoredRemoteTabs([{ id }])
    captured = null
    spawnPty(tabWin, id, { ssh: { ...SSH_TAB, detachable: true }, cols: 100, rows: 30, ...CODEX, configId: 'cfg-codex', resume: { uuid: ID, cwd: '/home/ops' } })
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    expect(ssh.scripts()).toContain('hold')
    expect(ssh.scripts()).not.toContain('anchor')
    // The away kind (the hold's last value), never until-ended.
    expect(ssh.calls.find((c) => c.script === 'hold')!.values.at(-1)).toBe('away')
    expect((holder.launch as { argv: string[] }).argv.slice(4, 7)).toEqual([MACHINE.codex!.path, 'resume', ID])
    expect(logs.some((l) => l.startsWith(`[remote-helper] ${id}: through the session helper`) && l.includes(', not kept (no re-attach: its machine\'s last check got no answer from logind)'))).toBe(true)
    // Not kept, and not held by a connection kept open for it.
    expect(remoteHelperFlowState(id)).toEqual({ state: SSH_THROUGH_HELPER, noReattach: true })
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  it('a restored tab\'s saved conversation of another shape is never put on the line: a new conversation, never --last', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-restored-bad-'))
    const id = 'cx-restored-bad'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    forgetRemoteHelperTab(id)
    plugIn(true)
    hostFor(holder, true)
    noteRestoredRemoteTabs([{ id }])
    spawnPty(tabWin, id, { ssh: { ...SSH_TAB, detachable: true }, cols: 100, rows: 30, ...CODEX, remoteVia: 'helper', resume: { uuid: '--last; rm -rf ~', cwd: '/home/ops' } })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect((holder.launch as { argv: string[] }).argv[4]).toBe(MACHINE.codex!.path)
    expect((holder.launch as { argv: string[] }).argv).not.toContain('--last')
    expect((holder.launch as { argv: string[] }).argv).not.toContain('resume')
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    await endRemoteTab(id)
    forgetRemoteHelperTab(id)
  })

  // Review round 2 (finding 2): the renderer hands the saved conversation on
  // once, with the first start; a start that starts nothing still keeps it,
  // so the next save writes it again and the Restart that follows a fix
  // carries on with it.
  // 2.1.3-beta.38 (the remote cutover): its first start met the switch off
  // until then; now a machine whose Check failed.
  it('a restored tab whose first start starts nothing (a failed Check) keeps its saved conversation for the next save, and its Restart once checked launches `codex resume <id>`', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-restored-off-'))
    const id = 'cx-restored-off'
    const sid = remoteSessionId(id)
    forgetRemoteHelperTab(id)
    plugIn(true, { ...MACHINE, check: { at: 1, ok: false, detail: 'x' } })
    noteRestoredRemoteTabs([{ id }])
    const first = await startCodex(id, SSH_TAB, { resume: { uuid: ID, cwd: '/home/ops' } })
    expect(first.reachedNodePty).toBe(false)
    expect(first.shown).toContain(routeStateLine('notChecked'))
    expect(first.notes).toEqual([routeNoteOf('notChecked', HELPER_ONLY_WHY.notChecked ?? ROUTE_WHY.notChecked)])
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ID, cwd: '/home/ops' })
    // Restart once the machine is checked: the spawn carries no `resume` now.
    killPty(id)
    forgetRemoteHelperTab(id, true)
    plugIn(true)
    const holder = new FakeHolder(sid, id, store)
    hostFor(holder, false)
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    await until(() => holder.attached !== null && holder.launch !== null)
    expect((holder.launch as { argv: string[] }).argv.slice(4, 7)).toEqual([MACHINE.codex!.path, 'resume', ID])
    killPty(id)
    forgetRemoteHelperTab(id)
    await until(() => holder.ended)
    expect(remoteTabResumeTarget(id)).toBeUndefined()
  })

  it('a restored tab whose first start finds the session helper not plugged in keeps its saved conversation too', async () => {
    const id = 'cx-restored-nodeps'
    forgetRemoteHelperTab(id)
    setRemoteHelperDeps(null)
    const first = await startCodex(id, SSH_TAB, { resume: { uuid: ID, cwd: '/home/ops' } })
    expect(first.reachedNodePty).toBe(false)
    expect(remoteTabResumeTarget(id)).toEqual({ uuid: ID, cwd: '/home/ops' })
    killPty(id)
    forgetRemoteHelperTab(id)
    expect(remoteTabResumeTarget(id)).toBeUndefined()
  })

  // Review round 2 (finding 1): Restart and pick a conversation opens Codex's
  // own list there, never the conversation the tab was on; the one picked is
  // the tab's once its hook event names it.
  it('a Restart that asks to pick launches `codex resume` alone; a plain Restart after it carries on with the one picked there', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-pick-'))
    const id = 'cx-pick'
    const sid = remoteSessionId(id)
    let holder = new FakeHolder(sid, id, store)
    forgetRemoteHelperTab(id)
    plugIn(true)
    hostFor(holder, false)
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    await until(() => holder.attached !== null && holder.launch !== null)
    holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: ID })
    await until(() => remoteTabConversation(id) === ID)
    // Restart and pick a conversation (the renderer marks the resume picker for it).
    const restartWith = async (extra: Record<string, unknown>): Promise<string[]> => {
      killPty(id)
      forgetRemoteHelperTab(id, true)
      await until(() => holder.ended)
      holder = new FakeHolder(sid, id, store)
      hostFor(holder, false)
      spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX, ...extra })
      await until(() => holder.attached !== null && holder.launch !== null)
      return (holder.launch as { argv: string[] }).argv
    }
    const picked = await restartWith({ useResumePicker: true })
    expect(picked.slice(4, 7)).toEqual([MACHINE.codex!.path, 'resume', '-m'])
    expect(picked).not.toContain(ID)
    const PICKED = '019dd000-0001-7000-8000-0000000000c3'
    holder.hookEvent('SessionStart', { hook_event_name: 'SessionStart', session_id: PICKED })
    await until(() => remoteTabConversation(id) === PICKED)
    expect((await restartWith({})).slice(4, 7)).toEqual([MACHINE.codex!.path, 'resume', PICKED])
    killPty(id)
    forgetRemoteHelperTab(id)
    await until(() => holder.ended)
  })

  // Fix round 1: a Codex tab reaches the driver's own note (a launch its
  // holder refuses), which used to name Claude Code and the usual SSH path.
  it('a launch its holder refuses: the note names Codex and its folder there, and no usual SSH path', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-refused-'))
    const id = 'cx-refused'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    forgetRemoteHelperTab(id)
    plugIn(true)
    // Its hello says the session is new; then it refuses the launch.
    hostFor(holder, false, () => { const end = holder.connect(); holder.launch = { t: 'term.launch' }; return end })
    const sent: string[] = []
    const win = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) sent.push(String(d)) } }, isDestroyed: () => false } as never
    captured = null
    spawnPty(win, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    await until(() => sent.join('').includes('could not start through the session helper'))
    const shown = sent.join('')
    expect(captured).toBeNull()
    expect(shown).toContain(`Codex could not be started in /home/ops on ${MACHINE.host}: this holder has launched its session already`)
    expect(shown).toContain('Press Check on the Machines page, then Restart.')
    expect(shown).not.toContain('usual SSH path')
    killPty(id)
    forgetRemoteHelperTab(id)
  })

  // #925: the folder's note names the assistant the tab runs.
  it('the note says the folder is missing, that Codex was not started, and what helps', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-folder-'))
    const id = 'cx-folder'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    holder.launchRefusals.push({ code: 'io', text: 'could not start the program: the folder is not there: No such file or directory (os error 2)' })
    forgetRemoteHelperTab(id)
    plugIn(true)
    hostFor(holder, false)
    const sent: string[] = []
    const win = { webContents: { send: (ch: string, d: unknown) => { if (ch === `pty:data:${id}`) sent.push(String(d)) } }, isDestroyed: () => false } as never
    captured = null
    spawnPty(win, id, { ssh: { ...SSH_TAB, remotePath: '/srv/gone' }, cols: 100, rows: 30, ...CODEX })
    await until(() => sent.join('').includes('was not started'))
    expect(sent.join('')).toContain(`[The folder /srv/gone is not on ${MACHINE.label}, so Codex was not started. Make the folder there, then press Restart. Or close this tab, choose another folder under Folder in the config, and start it again.]`)
    killPty(id)
    forgetRemoteHelperTab(id)
  })
})

// beta.33 lane S1: a Codex tab through the session helper is one of the tab
// kinds whose output goes through the one output pipeline
// (src/main/session-output.ts): each chunk reaches the window once, is counted
// once, fed to the Watchdog once and fed to its package's run screen once (the
// screen opened as its holder's, which parses no byte of it), as a local
// Codex tab's is.
describe('a Codex tab through the session helper: each chunk reaches the window once, counted once, fed once (one output pipeline)', () => {
  let store = ''
  let readers: ReturnType<typeof recordOutputReaders> | null = null
  // A failed assertion must not leave the tab open for the tests after it.
  afterEach(() => {
    try { killPty('cx-output-once') } catch { /* already ended */ }
    forgetRemoteHelperTab('cx-output-once')
    readers?.restore()
    readers = null
    if (store) rmSync(store, { recursive: true, force: true })
    store = ''
  })

  it('the window, the integrity count, the Watchdog and its run screen each get every chunk once, in order', async () => {
    store = mkdtempSync(join(tmpdir(), 'rh-codex-output-'))
    const id = 'cx-output-once'
    const holder = new FakeHolder(remoteSessionId(id), id, store)
    readers = recordOutputReaders()
    const screen: Array<[string, string]> = []
    const opened: string[] = []
    registerProvider({ ...codexProvider, runScreen: { open: (sid: string) => { opened.push(sid) }, feed: (sid: string, d: string) => { screen.push([sid, d]) }, resize: () => {}, close: () => {} } } as unknown as SessionProvider)
    plugIn(true)
    ssh.host = {
      answer: (c) => {
        if (c.script === 'hold') return { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock` })}\n` }
        if (c.script === 'reads' || c.script === 'files') return { stdout: result(c.values[0], {}) }
        return { code: 1 }
      },
      bridge: () => holder.connect(),
    }
    const sent: Array<[string, unknown]> = []
    const tabWin = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false } as never
    const chunks = () => sent.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d))
    captured = null
    spawnPty(tabWin, id, { ssh: SSH_TAB, cols: 100, rows: 30, ...CODEX })
    expect(captured).toBeNull()
    await until(() => holder.attached !== null && holder.launch !== null)
    holder.output('first line\r\n')
    await until(() => chunks().join('').includes('first line'))
    holder.output('second line\r\n')
    await until(() => chunks().join('').includes('second line'))
    expect(chunks().join('')).toBe('first line\r\nsecond line\r\n')
    expect(entriesOf(readers.counted, id)).toEqual(chunks().map((c) => c.length))
    expect(entriesOf(readers.fed, id)).toEqual(chunks())
    expect(entriesOf(screen, id)).toEqual(chunks())
    expect(opened).toEqual([id])
    killPty(id)
    await until(() => holder.ended)
  })
})
