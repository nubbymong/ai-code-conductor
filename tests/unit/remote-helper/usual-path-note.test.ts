/**
 * 2.1.3-beta.30 (plan step L5.8; the tab half): an SSH tab
 * whose start takes the usual SSH path while "Remote sessions through the
 * session helper" is on says why on the tab, not only in the log.
 *
 * The owner, 5 Dec 2026, on a Claude Code tab that quietly fell back to tmux
 * on a machine whose Check had found no Claude Code: "THe ux was prety bad
 * doesnt tell you what was happening". Main sends one line on the tab's own
 * pty:usualPathNote channel, before the usual path starts (remoteHelperPty
 * answers null, which pty-manager.ts takes as that path, unchanged); the
 * view shows it above its terminal (TerminalView, terminalview-account-launch
 * test). Cases: a machine not added; the #531 shape (a checked machine with
 * no Claude Code found, whose launch cannot be made); a Terminal only tab; the
 * switch off (no line: the user's own choice); a tab through the helper (no
 * line); a kept tab that cannot be opened (its note, not this line). And the
 * line's words: the reason as the log says it, bounded, never cut inside a
 * character.
 *
 * Mutants this must catch: the send removed; sent with the switch off; the
 * reason left out; no bound.
 *
 * 2.1.3-beta.38 (the remote cutover, ADR-046): the note leads with the
 * reason's key (shared/remote-machines.ts routeNoteOf), which the window
 * reads the tab's state by; a tab that started nothing gets one too, and its
 * terminal says the state and the action (routeStateLine).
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
import { REMOTE_USUAL_PATH_NOTE_MAX, routeNoteOf, routeStateLine } from '../../../src/shared/remote-machines'
import { DEFAULT_PROVIDER_ID } from '../../../src/shared/providers/ids'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh } from './fake-ssh'
import { restoreUsualPaths, takeTheUsualPath } from './old-path-seam'
import { recordOutputReaders, entriesOf } from '../../helpers/session-output-readers'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
/** A config whose Connection is SSH (not kept by the helper). */
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
/** 2.1.3-beta.38 (the remote cutover): a shape on the NOT-YET list, which
 *  still starts on the usual path (a machine not added starts nothing now). */
// 2.1.3-beta.39: a container goes through the helper placed in it; (LEG39, PR 4) a command that opens a shell starts nothing now (Opens a shell); (LEG39,
// PR 5) a saved password the app cannot sign in with starts nothing too, the last shape to leave the list. The tests of the usual path's own note take
// that path for one start with it (old-path-seam.ts, via `onTheUsualPath`) until the deletion lane removes the path and them.
const NOT_YET_SHAPE: Partial<SSHOptions> = { password: 'pw' }
const NOT_YET_WHY = `${ROUTE_WHY.password}: ${PASSWORD_SIGN_IN_ABSENT}`
/** Count the saved password as a NOT-YET shape for the rest of the test (afterEach puts it back). */
const onTheUsualPath = (): void => takeTheUsualPath('password')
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

/** The usual-path lines this tab was sent. */
const notes = (id: string): unknown[] => sends.filter(([ch]) => ch === ptyUsualPathNoteChannel(id)).map(([, p]) => p)

beforeEach(() => {
  sends = []
  logs = []
  registerProvider(provider)
})
afterEach(() => {
  setRemoteHelperDeps(null)
  restoreUsualPaths()
})

describe('a tab that takes the usual SSH path while the switch is on says why on the tab', () => {
  // 2.1.3-beta.38 (the remote cutover): a machine not added took the usual
  // path until then; a saved password the app cannot sign in with (on the NOT-YET list) did, until 2.1.3-beta.39 (LEG39, PR 5): it starts nothing
  // now (the Terminal only test below), and this one takes the usual path for one start (old-path-seam.ts).
  it('a config with a saved password the app cannot sign in with, the usual path taken for one start: one line, the log\'s reason, on the tab\'s own channel, and the usual path', () => {
    const id = 'upn-not-added'
    forgetRemoteHelperTab(id)
    onTheUsualPath()
    const ssh = plugIn(true, MACHINE)
    expect(remoteHelperPty(win, id, { ssh: { ...SSH_TAB, ...NOT_YET_SHAPE } }, 100, 30)).toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(logs).toContain(`[remote-helper] ${id}: the usual SSH path, because ${NOT_YET_WHY}`)
    expect(notes(id)).toEqual([routeNoteOf('password', NOT_YET_WHY)])
    expect(notes(id)[0]).toBe(`password: This tab took the usual SSH path, not the session helper, because ${NOT_YET_WHY}.`)
    // Its own channel only: no other tab hears it.
    expect(ptyUsualPathNoteChannel(id)).toBe(`${IPC.PTY_USUAL_PATH_NOTE}:${id}`)
    expect(sends.filter(([ch]) => ch.startsWith(IPC.PTY_USUAL_PATH_NOTE)).every(([ch]) => ch === ptyUsualPathNoteChannel(id))).toBe(true)
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.38 (the remote cutover): it took the usual path, saying why,
  // until then; now nothing starts, and the tab says so in its own note.
  it('a checked machine whose Check found no Claude Code starts nothing and says so on the tab, as its card does', () => {
    const id = 'upn-no-claude'
    forgetRemoteHelperTab(id)
    const ssh = plugIn(true, { ...MACHINE, claudePath: null })
    const pty = remoteHelperPty(win, id, { ssh: SSH_TAB }, 100, 30)
    expect(pty).not.toBeNull()
    expect(ssh.calls).toHaveLength(0)
    expect(logs).toContain(`[remote-helper] ${id}: nothing started, because ${NO_CLAUDE}`)
    expect(logs.some((l) => l.includes('the usual SSH path'))).toBe(false)
    // 2.1.3-beta.38: its note leads with its key (launch), the whole reason after it.
    expect(notes(id)).toEqual([routeNoteOf('launch', NO_CLAUDE)])
    pty?.kill()
    forgetRemoteHelperTab(id)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): a Terminal only tab that signs in with a password the app cannot run took the usual path until then, saying why; it starts nothing, and says its state.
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
  it('a machine not added: nothing starts, the terminal says Needs helper: Install, and the note leads with notAdded', async () => {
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
    expect(shown).toContain('Needs helper: Install')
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

// Lane L7 part 2g's fix round (the independent review's MINOR 1): a tab the
// usual path cannot take, for its folder (part 2f) or for its login name (part
// 2g, item G), starts nothing there, so nothing of a start on that path is
// recorded for it: no usual-path line above the terminal (the tab says "cannot
// start" instead), and the conversation a restored tab was saved on is kept.
describe('a tab the usual SSH path cannot take records nothing of a start on that path', () => {
  const RESUME = { uuid: '0f8fad5b-d9cb-469f-a165-70867728950e', cwd: '/home/dev/work' }
  const cases: Array<[string, string, SSHOptions, string]> = [
    ['a login name ssh refuses', 'name', { ...SSH_TAB, username: "Sean O'Brien" }, 'cannot name its user to ssh'],
    ['a folder the rule refuses', 'folder', { ...SSH_TAB, remotePath: '~/a&b' }, 'does not take its folder'],
  ]
  // 2.1.3-beta.38 (the remote cutover): reached through a machine not added
  // until then (which starts nothing now); a saved password the app cannot sign in with (NOT YET) here.
  for (const [what, key, ssh, said] of cases) {
    it(`${what}, the switch on: no usual-path line is sent, the restored conversation is kept, and the tab says it cannot start`, () => {
      const id = `upn-refused-${key}`
      forgetRemoteHelperTab(id)
      onTheUsualPath()
      plugIn(true, MACHINE)
      const pty = remoteHelperPty(win, id, { ssh: { ...ssh, ...NOT_YET_SHAPE }, resume: RESUME }, 100, 30)
      expect(pty, 'a note, not node-pty').not.toBeNull()
      expect(logs, logs.join('\n')).toContain(`[remote-helper] ${id}: nothing started: the usual SSH path (because ${NOT_YET_WHY}) ${said}`)
      expect(notes(id), 'the usual-path line says a start happened').toEqual([])
      expect(remoteTabResumeTarget(id), 'the saved conversation was dropped').toEqual(RESUME)
      pty?.kill()
      forgetRemoteHelperTab(id)
    })
  }

  it('the control: a tab the usual path can take still sends its line and drops the conversation (the helper\'s hook events name none there)', () => {
    const id = 'upn-refused-control'
    forgetRemoteHelperTab(id)
    onTheUsualPath()
    plugIn(true, MACHINE)
    expect(remoteHelperPty(win, id, { ssh: { ...SSH_TAB, ...NOT_YET_SHAPE }, resume: RESUME }, 100, 30)).toBeNull()
    expect(notes(id)).toEqual([routeNoteOf('password', NOT_YET_WHY)])
    expect(remoteTabResumeTarget(id)).toBeUndefined()
    forgetRemoteHelperTab(id)
  })
})

describe('the line\'s words', () => {
  // 2.1.3-beta.38 (the remote cutover): the key, then the sentence of its
  // class (route-states.test.ts reads it back).
  it('the key, then the reason as the log says it, with one full stop; none given reads as the helper not taking it', () => {
    onTheUsualPath()
    expect(routeNoteOf('password', 'it opens a shell')).toBe('password: This tab took the usual SSH path, not the session helper, because it opens a shell.')
    expect(routeNoteOf('password', '  it failed.  ')).toBe('password: This tab took the usual SSH path, not the session helper, because it failed.')
    expect(routeNoteOf('password', '')).toBe('password: This tab took the usual SSH path, not the session helper, because the session helper could not take it.')
  })

  it('reads true for every reason: the usual path for a NOT-YET one only, cannot start for any other (part 1\'s recheck, NIT)', () => {
    for (const [k, why] of Object.entries(ROUTE_WHY) as Array<[keyof typeof ROUTE_WHY, string]>) {
      const line = routeNoteOf(k, why)
      expect(line.startsWith(`${k}: `), k).toBe(true)
      expect(line, k).not.toMatch(/\bStarted\b/)
    }
    expect(routeNoteOf('containerUnread', ROUTE_WHY.containerUnread)).toBe(`containerUnread: This tab cannot start through the session helper now: ${ROUTE_WHY.containerUnread}.`)
    expect(routeNoteOf('notAdded', ROUTE_WHY.notAdded).includes('usual SSH path')).toBe(false)
  })

  it('bounded to REMOTE_USUAL_PATH_NOTE_MAX, never cut inside a character', () => {
    onTheUsualPath()
    const long = routeNoteOf('password', 'x'.repeat(5000))
    expect(long.length).toBe(REMOTE_USUAL_PATH_NOTE_MAX)
    expect(long.endsWith('...')).toBe(true)
    const lead = 'password: This tab took the usual SSH path, not the session helper, because '.length
    for (let shift = 0; shift < 2; shift++) {
      const s = routeNoteOf('password', 'y'.repeat(shift) + '\u{1F600}'.repeat(2000))
      expect(s.length, String(shift)).toBeLessThanOrEqual(REMOTE_USUAL_PATH_NOTE_MAX)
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
describe('a note that stands as the tab\'s terminal: once to the window, counted once, fed once (one output pipeline)', () => {
  let readers: ReturnType<typeof recordOutputReaders> | null = null
  afterEach(() => { readers?.restore(); readers = null })

  it('a folder the usual path refuses: its note is counted and fed as every note is', async () => {
    const id = 'upn-note-counted'
    forgetRemoteHelperTab(id)
    onTheUsualPath()
    plugIn(true, MACHINE)
    readers = recordOutputReaders()
    const pty = remoteHelperPty(win, id, { ssh: { ...SSH_TAB, ...NOT_YET_SHAPE, remotePath: '~/a&b' } }, 100, 30)
    expect(pty, 'a note, not node-pty').not.toBeNull()
    await new Promise((r) => setTimeout(r, 30))
    const chunks = sends.filter(([ch]) => ch === `pty:data:${id}`).map(([, d]) => String(d))
    expect(chunks.join('')).toMatch(/\[This tab cannot start: /)
    expect(entriesOf(readers.counted, id)).toEqual(chunks.map((c) => c.length))
    expect(entriesOf(readers.fed, id)).toEqual(chunks)
    forgetRemoteHelperTab(id)
  })
})
