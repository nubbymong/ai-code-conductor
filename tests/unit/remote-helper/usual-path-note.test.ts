/**
 * 2.1.3-beta.30 (plan step L5.8; the tab half): an SSH tab whose route says
 * why (a start that started nothing, or a tab attached under tmux) says it on
 * the tab, not only in the log.
 *
 * The owner, 5 Dec 2026, on a Claude Code tab that quietly fell back to tmux
 * on a machine whose Check had found no Claude Code: "THe ux was prety bad
 * doesnt tell you what was happening". Main sends one line on the tab's own
 * pty:usualPathNote channel; the view shows it above its terminal (TerminalView,
 * terminalview-account-launch test). Cases: a machine not added; the #531 shape
 * (a checked machine with no Claude Code found, whose launch cannot be made); a
 * Terminal only tab; a tab through the helper (no line); a kept tab that cannot
 * be opened (its note, not this line). And the line's words: the reason as the
 * log says it, bounded, never cut inside a character.
 *
 * Mutants this must catch: the send removed; the reason left out; no bound.
 *
 * 2.1.3-beta.38 (the remote cutover, ADR-046): the note leads with the
 * reason's key (shared/remote-machines.ts routeNoteOf), which the window
 * reads the tab's state by; a tab that started nothing gets one too, and its
 * terminal says the state and the action (routeStateLine). 2.1.3-beta.40
 * (lane LEG39, PR 6): the usual SSH path is deleted, so no note says a tab took
 * it; the cases that drove it are gone with it.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { forgetRemoteHelperTab, remoteHelperPty, remoteTabResumeTarget, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { ROUTE_WHY } from '../../../src/main/remote-helper/route'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { PASSWORD_SIGN_IN_ABSENT } from '../../../src/main/remote-helper/askpass'
import { IPC, ptyUsualPathNoteChannel } from '../../../src/shared/ipc-channels'
import { REMOTE_ROUTE_NOTE_MAX, routeNoteOf, routeStateLine } from '../../../src/shared/remote-machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh } from './fake-ssh'
import { recordOutputReaders, entriesOf } from '../../helpers/session-output-readers'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
/** A config whose Connection is SSH (not kept by the helper). */
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
/** The message the Claude Code launch throws on a machine whose Check found none (remote-launch.ts claudeRemoteProgram). */
const NO_CLAUDE = 'Claude Code was not found on its machine at its last Check (not on the PATH of its login shell there); install Claude Code there'

const provider = {
  id: DEFAULT_PROVIDER_ID, displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: claudeRemoteLaunch,
} as unknown as SessionProvider

let sends: Array<[string, unknown]> = []
let logs: string[] = []
const win = { webContents: { send: (ch: string, payload: unknown) => { sends.push([ch, payload]) } }, isDestroyed: () => false } as never

// Its first argument is the remote sessions switch's old place: nothing reads it since 2.1.3-beta.38 (no switch).
function plugIn(_switchOn: boolean, machine: RemoteMachineRecord | undefined): FakeSsh {
  const ssh = new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: (m) => logs.push(m),
  })
  return ssh
}

/** The route notes this tab was sent. */
const notes = (id: string): unknown[] => sends.filter(([ch]) => ch === ptyUsualPathNoteChannel(id)).map(([, p]) => p)

beforeEach(() => {
  sends = []
  logs = []
  registerProvider(provider)
})
afterEach(() => {
  setRemoteHelperDeps(null)
})

describe('a tab whose route says why says it on the tab', () => {
  it('a checked machine whose Check found no Claude Code starts nothing and says so on the tab, as its card does', () => {
    const id = 'upn-no-claude'
    forgetRemoteHelperTab(id)
    const ssh = plugIn(true, { ...MACHINE, claudePath: null })
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)
    expect(pty).not.toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(logs).toContain(`[remote-helper] ${id}: nothing started, because ${NO_CLAUDE}`)
    // 2.1.3-beta.38: its note leads with its key (launch), the whole reason after it.
    expect(notes(id)).toEqual([routeNoteOf('launch', NO_CLAUDE)])
    pty?.kill()
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): a Terminal only tab that signs in with a password the app cannot run starts nothing, and says its state.
  it('a Terminal only tab that signs in with a password the app cannot run starts nothing and says its state, with the whole reason in the note', () => {
    const id = 'upn-shell'
    forgetRemoteHelperTab(id)
    plugIn(true, MACHINE)
    const why = `${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, password: 'pw' }, shellOnly: true }, 100, 30)
    expect(pty).not.toBeNull()
    expect(logs).toContain(`[remote-helper] ${id}: nothing started, because ${why}`)
    expect(notes(id)).toEqual([routeNoteOf('password', why)])
    expect(routeStateLine('password')).toBe('No password sign-in: Edit config')
    pty?.kill()
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.38 (the remote cutover): a machine not added starts nothing;
  // the terminal says the state and the action, the note leads with its key.
  it('a machine not added: nothing starts, the terminal says Not set up: Set up and start, and the note leads with notAdded', async () => {
    const id = 'upn-not-added-now'
    forgetRemoteHelperTab(id)
    const ssh = plugIn(true, undefined)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)
    expect(pty).not.toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(notes(id)).toEqual([routeNoteOf('notAdded', ROUTE_WHY.notAdded)])
    await new Promise((r) => setTimeout(r, 30))
    const shown = sends.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d)).join('')
    expect(shown).toContain(routeStateLine('notAdded'))
    expect(shown).toContain('Not set up: Set up and start')
    expect(shown).not.toContain(ROUTE_WHY.notAdded)
    pty?.kill()
    forgetRemoteHelperTab(id)
  })

  it('a tab that goes through the helper gets no such line', () => {
    const id = 'upn-through'
    forgetRemoteHelperTab(id)
    plugIn(true, MACHINE)
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)
    expect(pty).not.toBeNull()
    expect(notes(id)).toEqual([])
    pty?.kill()
    forgetRemoteHelperTab(id)
  })

  it('a kept tab whose session cannot be opened starts nothing and says so in its own note, not this line', () => {
    const id = 'upn-kept'
    forgetRemoteHelperTab(id)
    plugIn(true, undefined)
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, detachable: true }, remoteVia: 'helper' }, 100, 30)
    expect(pty).not.toBeNull()
    expect(notes(id)).toEqual([])
    pty?.kill()
    forgetRemoteHelperTab(id)
  })
})

describe('the line\'s words', () => {
  // 2.1.3-beta.38 (the remote cutover): the key, then the sentence of its
  // class (route-states.test.ts reads it back).
  it('the key, then the reason as the log says it, with one full stop; none given reads as the helper not taking it', () => {
    expect(routeNoteOf('password', 'it opens a shell')).toBe('password: This tab cannot start through the session helper now: it opens a shell.')
    expect(routeNoteOf('password', '  it failed.  ')).toBe('password: This tab cannot start through the session helper now: it failed.')
    expect(routeNoteOf('password', '')).toBe('password: This tab cannot start through the session helper now: the session helper could not take it.')
  })

  it('reads true for every reason: cannot start for any but a tab under tmux (part 1\'s recheck, NIT)', () => {
    for (const [k, why] of Object.entries(ROUTE_WHY) as Array<[keyof typeof ROUTE_WHY, string]>) {
      const line = routeNoteOf(k, why)
      expect(line.startsWith(`${k}: `), k).toBe(true)
      expect(line, k).not.toMatch(/\bStarted\b/)
    }
    expect(routeNoteOf('containerUnread', ROUTE_WHY.containerUnread)).toBe(`containerUnread: This tab cannot start through the session helper now: ${ROUTE_WHY.containerUnread}.`)
  })

  it('bounded to REMOTE_ROUTE_NOTE_MAX, never cut inside a character', () => {
    const long = routeNoteOf('password', 'x'.repeat(5000))
    expect(long.length).toBe(REMOTE_ROUTE_NOTE_MAX)
    expect(long.endsWith('...')).toBe(true)
    const lead = 'password: This tab cannot start through the session helper now: '.length
    for (let shift = 0; shift < 2; shift++) {
      const s = routeNoteOf('password', 'y'.repeat(shift) + '\u{1F600}'.repeat(2000))
      expect(s.length, String(shift)).toBeLessThanOrEqual(REMOTE_ROUTE_NOTE_MAX)
      const body = s.slice(0, -3)
      // No lone half of a surrogate pair is left at the cut.
      expect(/[\uD800-\uDBFF]$/.test(body), String(shift)).toBe(false)
      expect([...body.slice(lead + shift)].every((c) => c === '\u{1F600}'), String(shift)).toBe(true)
    }
  })
})

// beta.33 lane S1: a note that stands as the tab's terminal reaches the tab
// through the one output pipeline (src/main/session-output.ts), as every
// tab's output does: once to the window, counted once, fed to the Watchdog
// once. This note had been sent uncounted while the others were counted.
