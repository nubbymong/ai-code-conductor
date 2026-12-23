/**
 * 2.1.3-beta.40 (lane STAT40, the approved "Title bar statuses" v1), third review round: the word a tab says when it is
 * RESTARTED while its retry is still open (its link dropped, the bar says Reconnecting, and the user presses Restart).
 * The start ends with nothing started, and the retry closes with one of two words (helper-pty.ts fallBack):
 *
 *   back    the machine ANSWERED the start (a refusal of its own: an account signed out there, a launcher that refuses,
 *           a holder that could not start, a folder that is gone): no link is lost, the bar's incident closes;
 *   gaveup  nothing answered it (no route, no read, no step): the machine is still lost, the bar reads Unreachable
 *           with Reconnect.
 *
 * The earlier round read the flag `answered` off whatever error the start threw, and the errors did not agree: an
 * account refusal said it always (a machine that never answered looked answered: a false all-clear), a launcher
 * refusal never. This file goes through the REAL RemoteHelperPty against a fake host and a fake holder, so each case
 * is the word the bar would hear, not a word a test made up. Sentences in the title bar are the renderer's (the
 * statuses-* tests); this is main's.
 *
 * Mutants this must catch (each red): FinalError that always says answered (a tab on an account, its machine down,
 * says back); a start error that never says answered (a launcher or hash refusal, a holder that could not start, a
 * refused write of the session's files, an account folder that is gone, a refused read of the host's files each say
 * gaveup); a container step that was lost with the link (LOST_EXIT_CODE) read as answered; a step that never ran
 * saying nothing while the retry is open; an unreadable launcher answer read as answered.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { IPty } from 'node-pty'
import type { RemoteAccounts, SessionProvider } from '../../../src/main/providers/types'
import { registerProvider } from '../../../src/main/providers'
import { forgetRemoteHelperTab, noteRestoredRemoteTabs, pressRemoteTab, remoteHelperPty as remoteHelperDoor, setRemoteHelperDeps } from '../../../src/main/remote-helper'
import { CLAUDE_REMOTE_ACCOUNTS, claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CLAUDE_RUN_SCREEN } from '../../../src/main/providers/claude/run-screen'
import { RemoteHelperPty, machineStepLaunchSpec, remoteSessionId, stepPtyId, type ContainerStart } from '../../../src/main/remote-helper/session'
import { _resetHostAccountsForTest, type HostProfile } from '../../../src/main/remote-helper/host-accounts'
import { setLinkRetryNotice } from '../../../src/main/session-helper/helper-pty'
import type { RemoteMachines, RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeHolder } from '../main/session-helper-fake-holder'
import { FakeSsh, result, type ExecCall, type FakeAnswer, type FakeHost } from './fake-ssh'
import { testReach } from './reach-fixtures'
import { adoptRun } from '../../../src/main/sessions/session-directory'

/** pty-manager.ts's door: the terminal remoteHelperPty returns is adopted at once as its session's run. */
const remoteHelperPty = (...a: Parameters<typeof remoteHelperDoor>): ReturnType<typeof remoteHelperDoor> => {
  const pty = remoteHelperDoor(...a)
  if (pty) adoptRun(a[1], { ptyProcess: pty, window: a[0], agent: null, appStartedCli: false })
  return pty
}

const SHA = 'a'.repeat(64)
const INSTALL = 'f'.repeat(32)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/usr/local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~', detachable: false }
/** The same machine once a Check read that it keeps a session past a logout, and an SSH Persistent tab on it: one the
 *  machine keeps until it is ended, whose Restart is held back once its link is off. */
const KEEPS: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'no', exclude: 'root', linger: 'no' } }
const KEPT_TAB: SSHOptions = { ...SSH_TAB, detachable: true }
const PROFILES: HostProfile[] = [
  { id: 'profile-work', accountEmail: 'work@example.com', name: 'Work' },
  { id: 'profile-personal', accountEmail: 'personal@example.com', name: 'Personal' },
]
let profiles: HostProfile[]
const VIA: RemoteAccounts = { ...CLAUDE_REMOTE_ACCOUNTS, profiles: async () => profiles }
const K = CLAUDE_REMOTE_ACCOUNTS.keys
const provider = {
  id: 'claude', displayName: 'Claude', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
  detectUiRunning: () => false, ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
  resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {},
  remoteLaunch: { ...claudeRemoteLaunch, accounts: () => VIA },
  runScreen: CLAUDE_RUN_SCREEN,
} as unknown as SessionProvider

type SignIn = { id?: Record<string, unknown>; cr?: Record<string, unknown> }
const signedIn = (email: string): SignIn => ({ id: { [K.identity]: email }, cr: { [K.plan]: 'max', [K.expiresAt]: 1_764_000_000_000 } })

let machine: RemoteMachineRecord
let folders: Map<string, SignIn>
let holder: FakeHolder
let ssh: FakeSsh
let store = ''
let sent: Array<[string, unknown]>
let said: Array<{ id: string; word: string; n: number }>
const win = { webContents: { send: (ch: string, d: unknown) => { sent.push([ch, d]) } }, isDestroyed: () => false }

function accountsOut(n: string): string {
  const lines = [`AICC-HASH ${n} ok ${SHA}`]
  const field = (slot: string, part: string, obj?: Record<string, unknown>) => { lines.push(`AICC-FIELD ${n} ${slot} ${part}`); if (obj) lines.push(JSON.stringify(obj)) }
  field('own', 'id', signedIn('work@example.com').id)
  field('own', 'cr', signedIn('work@example.com').cr)
  for (const [id, f] of folders) { field(id, 'id', f.id); field(id, 'cr', f.cr) }
  return `${lines.join('\n')}\nAICC-RESULT ${n} end ok\n`
}

/** The host as it is when it is well: the account scripts, one holder. */
function answer(c: ExecCall): FakeAnswer {
  const n = c.values[0]
  switch (c.script) {
    case 'accounts': return { stdout: accountsOut(n) }
    case 'account': return { stdout: result(n, {}) }
    case 'hold': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ ...holder.record(), endpoint: `/tmp/aicc-1000/${holder.sid}-0123456789abcdef.sock`, ...(machine === KEEPS ? { away: null, lifetime: 'until-ended' } : {}) })}\n` }
    case 'field': return { stdout: `AICC-HASH ${n} ok ${SHA}\n`, code: 0 }
    case 'reads': return { stdout: result(n, { f0: `ok ${Buffer.from(JSON.stringify({ theme: 'dark' })).toString('hex')}` }) }
    case 'files': case 'unsession': return { stdout: result(n, {}) }
    case 'list': return { stdout: `AICC-HASH ${n} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [], removed: 0, skipped: 0 })}\n` }
    default: return { code: 1 }
  }
}

/** Every ssh to the machine fails: no route to it. */
const DOWN: FakeAnswer = { code: 255, stderr: 'ssh: connect to host rocky.lan port 22: No route to host' }
const down = (): FakeHost => ({ answer: () => DOWN, bridgeCut: () => ({ code: 255 }) }) as never
/** The machine is back, except where `over` answers a script itself. */
const up = (over: (c: ExecCall) => FakeAnswer | undefined = () => undefined): FakeHost => ({ answer: (c) => over(c) ?? answer(c), bridge: () => holder.connect() })

async function until(ok: () => boolean, ms = 8000, what = 'the condition'): Promise<void> {
  const start = Date.now()
  while (!ok()) {
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const launchOf = () => holder.launch as { argv?: string[]; env?: Record<string, string> } | null
const wordsOf = (id: string): string[] => said.filter((s) => s.id === id).map((s) => s.word)

function start(id: string, extra: Record<string, unknown> = {}): IPty {
  holder = new FakeHolder(remoteSessionId(id), id, store)
  const pty = remoteHelperPty(win, id, { ssh: SSH_TAB, ...extra }, 100, 30)
  expect(pty, 'a tab through the helper, never the usual path').not.toBeNull()
  return pty as IPty
}

/** A tab runs, its machine goes down and its link drops (the bar says Reconnecting), and the tab is closed with its retry
 *  still open: the state a Restart starts from. */
async function lose(id: string, extra: Record<string, unknown> = {}): Promise<void> {
  const first = start(id, extra)
  await until(() => launchOf() !== null, 8000, 'the first launch')
  ssh.host = down()
  holder.vanish()
  await until(() => wordsOf(id).includes('retrying'), 8000, 'retrying')
  first.kill()
  await pause(1500)
}

/** The tab is started again (Restart, or its Reconnect) and says one word about it, and the note its terminal ends on. */
async function startAgain(id: string, extra: Record<string, unknown> = {}): Promise<{ words: string[]; note: string }> {
  const second = start(id, extra)
  let note = ''
  second.onData((d) => { note += d })
  await until(() => wordsOf(id).length >= 2, 20_000, 'the second word')
  await pause(250)
  const words = wordsOf(id)
  second.kill()
  forgetRemoteHelperTab(id)
  return { words, note }
}
const restartWord = async (id: string, extra: Record<string, unknown> = {}): Promise<string[]> => (await startAgain(id, extra)).words

beforeEach(() => {
  registerProvider(provider)
  _resetHostAccountsForTest()
  machine = MACHINE
  store = mkdtempSync(join(tmpdir(), 'rh-retry-words-'))
  profiles = PROFILES.map((p) => ({ ...p }))
  folders = new Map([['profile-personal', signedIn('personal@example.com')]])
  sent = []
  said = []
  setLinkRetryNotice((id, word, n) => { said.push({ id, word, n }) })
  ssh = new FakeSsh({ answer, bridge: () => holder.connect() })
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: { findByTarget: () => machine, get: () => machine, list: () => [machine], installId: () => INSTALL } as unknown as RemoteMachines,
    runner: ssh,
    bundledSha256: () => SHA,
    systemPrefersDark: () => true,
    log: () => {},
    profileSignIn: (id) => ({ email: PROFILES.find((p) => p.id === id)?.accountEmail }),
  })
})
afterEach(() => {
  setLinkRetryNotice(undefined)
  setRemoteHelperDeps(null)
  if (store) rmSync(store, { recursive: true, force: true })
  store = ''
})

describe('a tab on an account, restarted while its machine is down, is still lost', () => {
  // The second review's MAJOR: refuseForAccount threw a FinalError, which always said the machine answered, so the tab
  // closed its retry with `back` and the bar dropped the incident while the machine was still down.
  it('its accounts could not be read (no route to the machine): gaveup, so the bar reads Unreachable with Reconnect', async () => {
    const id = 'words-acct-down'
    await lose(id, { profileId: 'profile-personal' })
    expect(await restartWord(id, { profileId: 'profile-personal' })).toEqual(['retrying', 'gaveup'])
  }, 40_000)

  it('its account is stopped on this computer (the machine is not read at all): gaveup, nothing reached the machine', async () => {
    const id = 'words-acct-stopped'
    await lose(id, { profileId: 'profile-personal' })
    profiles = profiles.map((p) => (p.id === 'profile-personal' ? { ...p, stopped: true } : p))
    expect(await restartWord(id, { profileId: 'profile-personal' })).toEqual(['retrying', 'gaveup'])
  }, 40_000)

  it('control: the machine is back and its account is signed out there (the accounts read answered): back', async () => {
    const id = 'words-acct-signed-out'
    await lose(id, { profileId: 'profile-personal' })
    ssh.host = up()
    folders.delete('profile-personal')
    expect(await restartWord(id, { profileId: 'profile-personal' })).toEqual(['retrying', 'back'])
  }, 40_000)

  it('the machine is back and its account folder is gone at the refresh: the machine answered, back', async () => {
    const id = 'words-acct-gone'
    await lose(id, { profileId: 'profile-personal' })
    ssh.host = up((c) => (c.script === 'account' ? { stdout: result(c.values[0], { gone: 'yes' }) } : undefined))
    expect(await restartWord(id, { profileId: 'profile-personal' })).toEqual(['retrying', 'back'])
  }, 40_000)

  // The other half of what refreshAccountFolder reads as an answer: the account script itself refused the refresh (a
  // refusal of its own, not a folder that is gone), so the machine answered; with no route to it at the refresh it did not.
  it('the machine is back and its account script refuses the refresh (a refusal of its own): the machine answered, back', async () => {
    const id = 'words-acct-refresh-refused'
    await lose(id, { profileId: 'profile-personal' })
    ssh.host = up((c) => (c.script === 'account' ? { stdout: result(c.values[0], {}, 'refused no-space-left') } : undefined))
    expect(await restartWord(id, { profileId: 'profile-personal' })).toEqual(['retrying', 'back'])
  }, 40_000)

  it('control: the machine answered the accounts read and no route reaches it at the refresh: gaveup', async () => {
    const id = 'words-acct-refresh-down'
    await lose(id, { profileId: 'profile-personal' })
    ssh.host = up((c) => (c.script === 'account' ? DOWN : undefined))
    expect(await restartWord(id, { profileId: 'profile-personal' })).toEqual(['retrying', 'gaveup'])
  }, 40_000)
})

describe('a start the machine refused after it answered (failWith): back; one it never answered: gaveup', () => {
  // The second review's MINOR: a start's own failures went through failWith, a plain Error, so none of them said it had been
  // answered. Each case below is a script of the start answering, and the word the bar hears.
  const cases: Array<[string, (c: ExecCall) => FakeAnswer | undefined, 'back' | 'gaveup']> = [
    ['the launcher refuses the hold (the device folder is not private)', (c) => (c.script === 'hold' ? { stdout: result(c.values[0], {}, 'refused device-folder-not-private') } : undefined), 'back'],
    ['the helper file there fails its hash check', (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} mismatch ${SHA}\n` } : undefined), 'back'],
    ['the hold ran and its holder could not start (exit 1 with its own reason)', (c) => (c.script === 'hold' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n`, stderr: 'holder: could not bind its socket', code: 1 } : undefined), 'back'],
    ['the holder started and the write of the session\'s files was refused', (c) => (c.script === 'files' ? { stdout: result(c.values[0], {}, 'refused no-space-left') } : undefined), 'back'],
    ['the host\'s files could not be read: the read was refused', (c) => (c.script === 'reads' ? { stdout: result(c.values[0], {}, 'refused unreadable') } : undefined), 'back'],
    ['control: the hold printed nothing the app can read (no answer of the helper)', (c) => (c.script === 'hold' ? { stdout: '', code: 0 } : undefined), 'gaveup'],
    ['control: the write of the session\'s files could not reach the machine', (c) => (c.script === 'files' ? DOWN : undefined), 'gaveup'],
    ['control: the read of the host\'s files could not reach the machine', (c) => (c.script === 'reads' ? DOWN : undefined), 'gaveup'],
    ['control: the hold could not reach the machine', (c) => (c.script === 'hold' ? DOWN : undefined), 'gaveup'],
  ]
  cases.forEach(([name, over, word], i) => {
    it(name, async () => {
      const id = `words-start-${i}`
      await lose(id)
      ssh.host = up(over)
      expect(await restartWord(id)).toEqual(['retrying', word])
    }, 40_000)
  })
})

describe('a container tab whose step is the start: the step\'s own end says what the machine did', () => {
  const COMMAND = 'cd /srv && docker compose up -d'
  const ID = 'words-step'
  interface StepRig { pty: RemoteHelperPty; step: FakeHolder; shown: () => string }

  /** The machine is back and starts the step's holder (`holds: false`: its hold is refused, so the step never runs). */
  function stepRig(id: string, holds: boolean): StepRig {
    const step = new FakeHolder(remoteSessionId(stepPtyId(id)), stepPtyId(id), store)
    ssh.host = {
      answer: (c) => (c.script === 'hold'
        ? (holds ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ ...step.record(), endpoint: `/tmp/aicc-0/${step.sid}-0123456789abcdef.sock` })}\n` } : { stdout: result(c.values[0], {}, 'refused no-helper') })
        : answer(c)),
      bridge: () => (step.gone ? null : step.connect()),
    }
    const open = vi.fn(async () => ({ ok: false as const, reason: 'containerStopped' as const, why: 'its container is stopped (a stand-in)' }))
    const container: ContainerStart = { open, rebuild: () => { throw new Error('not reached') }, refused: vi.fn() }
    const made = machineStepLaunchSpec(MACHINE, COMMAND, 'sh', {}, 80, 24)
    const outer = machineStepLaunchSpec(MACHINE, 'true', 'sh', {}, 80, 24).spec
    const pty = new RemoteHelperPty({
      appPtyId: id, machine: MACHINE, installId: INSTALL, runner: ssh, spec: outer, log: () => {}, container,
      step: { spec: made.spec, machine: MACHINE }, reach: testReach({ runner: ssh, machine: MACHINE, installId: INSTALL, quickMs: [10, 10] }), sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    })
    let text = ''
    pty.onData((d) => { text += d })
    return { pty, step, shown: () => text }
  }

  it('the step was lost with its link (no status): the machine did not answer it, so the retry closes with gaveup', async () => {
    const id = `${ID}-lost`
    await lose(id)
    const r = stepRig(id, true)
    await until(() => r.step.attached !== null && r.step.launch !== null, 8000, 'the step to run')
    r.step.vanish()
    await until(() => wordsOf(id).length >= 2, 20_000, 'the second word')
    await pause(250)
    expect(wordsOf(id)).toEqual(['retrying', 'gaveup'])
    r.pty.kill()
    await r.pty.ended
  }, 40_000)

  it('control: the step ended with an exit status of its own (3): the machine answered, back', async () => {
    const id = `${ID}-three`
    await lose(id)
    const r = stepRig(id, true)
    await until(() => r.step.attached !== null && r.step.launch !== null, 8000, 'the step to run')
    r.step.exitChild(3)
    await until(() => wordsOf(id).length >= 2, 20_000, 'the second word')
    await pause(250)
    expect(wordsOf(id)).toEqual(['retrying', 'back'])
    r.pty.kill()
    await r.pty.ended
  }, 40_000)

  it('the step never ran (its own start was refused): the retry still open for the tab says gaveup, not nothing', async () => {
    const id = `${ID}-never`
    await lose(id)
    const r = stepRig(id, false)
    await until(() => wordsOf(id).length >= 2, 20_000, 'the second word')
    await pause(250)
    expect(wordsOf(id)).toEqual(['retrying', 'gaveup'])
    expect(said.filter((s) => s.id === id)[1].n).toBeGreaterThan(said.filter((s) => s.id === id)[0].n)
    r.pty.kill()
    await r.pty.ended
  }, 40_000)

  it('control: a step that never ran for a tab with no retry open says nothing', async () => {
    const id = `${ID}-quiet`
    const r = stepRig(id, false)
    await pause(600)
    expect(wordsOf(id)).toEqual([])
    r.pty.kill()
    await r.pty.ended
  }, 20_000)
})

describe('ssh stops a reconnect on this computer: nothing reached the machine, so its word is not an answer', () => {
  // The merge check's finding: every `final` failure of the bridge exec became a FinalError, and a FinalError says the machine
  // ANSWERED. That is right for the machine's own no (no holder runs for the session) and wrong for what ssh itself ends on
  // this computer: a bad line in its configuration (before it connects to anything), a sign-in that was refused or cancelled,
  // a host key that does not match. With a machine that is DOWN, the first of these read `back` and cleared the bar. The tab
  // reads the same on a launch (startHolder: failWith, unanswered), so a reconnect must too.
  const STOPS: Array<[string, string]> = [
    ['a bad line in the ssh configuration of this computer', 'C:\\Users\\dev/.ssh/config line 3: Bad configuration option: Foo'],
    ['a sign-in the machine refused', 'dev@rocky.lan: Permission denied (publickey).'],
    ['a host key that does not match the one known', 'Host key verification failed.'],
  ]

  async function reconnectStopped(id: string, host: FakeHost): Promise<string[]> {
    const pty = start(id)
    await until(() => launchOf() !== null, 8000, 'the first launch')
    ssh.host = host
    holder.vanish()
    await until(() => wordsOf(id).length >= 2, 20_000, 'the second word')
    await pause(250)
    const words = wordsOf(id)
    pty.kill()
    forgetRemoteHelperTab(id)
    return words
  }

  it.each(STOPS)('%s: gaveup, so the bar reads Unreachable with Reconnect', async (_name, stderr) => {
    const words = await reconnectStopped(`words-ssh-stop-${STOPS.findIndex((s) => s[1] === stderr)}`, { answer: () => DOWN, bridgeCut: () => ({ code: 255, stderr }) } as never)
    expect(words).toEqual(['retrying', 'gaveup'])
  }, 40_000)

  it('control: the machine ANSWERED the bridge (no holder runs for the session, exit 3): back', async () => {
    const words = await reconnectStopped('words-ssh-answered', { answer, bridge: () => null } as never)
    expect(words).toEqual(['retrying', 'back'])
  }, 40_000)
})

describe('the note a tab ends on names the control that takes a press: Reconnect while Restart is held back, Restart otherwise', () => {
  // The merge check's MAJOR: the word and the note came from two tests. A tab its machine keeps whose start says `gaveup` has its
  // Restart held back (renderer keptLink.ts), and the generic note named Reconnect there, but the two notes of a tab tied to an
  // account (its accounts could not be read, its account is stopped on this computer) still said "then Restart". Each case
  // reads both: the word that holds Restart back or not, and the control the note tells the user to press.
  //
  // Mutants this must catch (each red): the account's note with a word of its own; the rule without `answered` (a tab whose
  // machine answered told to press Reconnect); the rule without the keeping (an away tab, which draws no Reconnect, told to press it).
  const UNREAD = 'could not be read (rocky.lan could not be reached: it did not answer), so this tab started nothing.'
  const STOPPED = 'Personal needs attention on this computer, so this tab started nothing. Open the Accounts page to make it active again or confirm its sign-in, then'
  const stopped = (): HostProfile[] => profiles.map((p) => (p.id === 'profile-personal' ? { ...p, stopped: true } : p))
  const onAccount = { profileId: 'profile-personal' }
  const kept = { ssh: KEPT_TAB, ...onAccount }

  describe('a tab its machine keeps, no answer from the machine: Restart is held back', () => {
    beforeEach(() => { machine = KEEPS })

    it('its accounts could not be read (no route to the machine): its start waits for its machine as a tab tied to no account does (it ends nothing, says nothing more, and a press tries the machine now)', async () => {
      const id = 'note-kept-unread'
      await lose(id, kept)
      // 2.1.3-beta.42 (PR 3, review round): the accounts read that never reached the machine says nothing of its accounts, so the tab waits.
      const second = start(id, kept)
      let note = ''
      second.onData((d) => { note += d })
      await until(() => pressRemoteTab(id) === 'started', 20_000, 'the start waits')
      await pause(250)
      expect(wordsOf(id)).toEqual(['retrying'])
      expect(note).toBe('')
      second.kill()
      forgetRemoteHelperTab(id)
    }, 40_000)

    it('its machine answers later with its account signed out there: it attaches to its kept session (the attach starts no CLI, so the account is not asked), and launches nothing', async () => {
      const id = 'note-kept-unread-later'
      const first = start(id, kept)
      await until(() => launchOf() !== null, 8000, 'the first launch')
      const kept1 = holder
      first.kill()
      await pause(100)
      ssh.host = down()
      // A start of the tab, with its machine down: it waits.
      const second = remoteHelperPty(win, id, { ssh: KEPT_TAB, ...onAccount, remoteVia: 'helper' } as never, 100, 30)!
      let exit: unknown = null
      second.onExit((e) => { exit = e })
      await until(() => pressRemoteTab(id) === 'started', 20_000, 'the start waits')
      expect(exit).toBeNull()
      // The machine is back: it holds the session, and the account is signed out there now.
      folders.delete('profile-personal')
      const listed = { ...kept1.record(), endpoint: `/tmp/aicc-1000/${kept1.sid}-0123456789abcdef.sock`, away: null, lifetime: 'until-ended' }
      ssh.host = up((c) => (c.script === 'list' ? { stdout: `AICC-HASH ${c.values[0]} ok ${SHA}\n${JSON.stringify({ v: 1, sessions: [listed], removed: 0, skipped: 0 })}\n` } : undefined))
      const began = Date.now()
      while (kept1.attached === null && Date.now() - began < 20_000) { pressRemoteTab(id); await pause(100) }
      expect(kept1.attached).not.toBeNull()
      expect(exit).toBeNull()
      expect(kept1.requests.filter((r) => r.t === 'term.launch')).toHaveLength(1)
      second.kill()
      forgetRemoteHelperTab(id)
    }, 40_000)

    it('its accounts read answered and no route reaches the machine at its account folder\'s refresh: it waits for its machine too, ends nothing, and launches nothing', async () => {
      const id = 'note-kept-refresh-down'
      ssh.host = up((c) => (c.script === 'account' || c.script === 'list' ? DOWN : undefined))
      const pty = start(id, kept)
      let note = ''
      let exit: unknown = null
      pty.onData((d) => { note += d })
      pty.onExit((e) => { exit = e })
      await until(() => pressRemoteTab(id) === 'started', 20_000, 'the start waits')
      await pause(250)
      expect(exit).toBeNull()
      expect(note).toBe('')
      expect(launchOf()).toBeNull()
      pty.kill()
      forgetRemoteHelperTab(id)
    }, 40_000)

    it('the machine\'s own refusal of the account folder\'s refresh ends the start as it always did (it answered): nothing waits', async () => {
      const id = 'note-kept-refresh-refused'
      ssh.host = up((c) => (c.script === 'account' ? { stdout: result(c.values[0], {}, 'refused no-space-left') } : undefined))
      const pty = start(id, kept)
      let exit: unknown = null
      pty.onExit((e) => { exit = e })
      await until(() => exit !== null, 20_000, 'the start ends')
      expect(pressRemoteTab(id)).not.toBe('started')
      expect(launchOf()).toBeNull()
      pty.kill()
      forgetRemoteHelperTab(id)
    }, 40_000)

    it('three restored tabs on the account with its machine silent: one look between them, no accounts read of their own, and all three wait', async () => {
      const ids = ['note-kept-restored-a', 'note-kept-restored-b', 'note-kept-restored-c']
      for (const id of ids) forgetRemoteHelperTab(id)
      noteRestoredRemoteTabs(ids.map((id) => ({ id })))
      ssh.host = down()
      const ptys = ids.map((id) => start(id, { ...kept, remoteVia: 'helper' }))
      await until(() => ids.every((id) => pressRemoteTab(id) === 'started'), 20_000, 'all of them wait')
      expect(ssh.calls.filter((c) => c.script === 'hold')).toHaveLength(0)
      // One look between the three, and the first that waits makes its own first attach (the machine's first try, which reads its
      // accounts and lists once more): never one of each for every tab.
      expect(ssh.calls.filter((c) => c.script === 'accounts').length).toBeLessThanOrEqual(1)
      expect(ssh.calls.filter((c) => c.script === 'list').length).toBeLessThanOrEqual(3)
      for (const p of ptys) p.kill()
      for (const id of ids) forgetRemoteHelperTab(id)
    }, 40_000)

    it('its account is stopped on this computer (the machine is not read)', async () => {
      const id = 'note-kept-stopped'
      await lose(id, kept)
      profiles = stopped()
      const { words, note } = await startAgain(id, kept)
      expect(words).toEqual(['retrying', 'gaveup'])
      expect(note).toContain(`${STOPPED} Reconnect, or start this tab on another account.`)
      expect(note).not.toContain('Restart')
    }, 40_000)

    it('this computer\'s own accounts could not be read either', async () => {
      const id = 'note-kept-no-profiles'
      await lose(id, kept)
      const read = vi.spyOn(VIA, 'profiles').mockRejectedValue(new Error('EBUSY'))
      try {
        const { words, note } = await startAgain(id, kept)
        expect(words).toEqual(['retrying', 'gaveup'])
        expect(note).toContain('This computer\'s accounts could not be read, so this tab started nothing. Reconnect it to try again.')
        expect(note).not.toContain('Restart')
      } finally { read.mockRestore() }
    }, 40_000)

    it('control: it is tied to no account: its start waits for its machine (it ends nothing, says nothing more, and a press tries the machine now)', async () => {
      const id = 'note-kept-plain'
      await lose(id, { ssh: KEPT_TAB })
      // 2.1.3-beta.42 (PR 3): a start that does not reach the machine waits for it and only attaches; it no longer ends with a note.
      const second = start(id, { ssh: KEPT_TAB })
      let note = ''
      second.onData((d) => { note += d })
      await until(() => pressRemoteTab(id) === 'started', 20_000, 'the start waits')
      await pause(250)
      expect(wordsOf(id)).toEqual(['retrying'])
      expect(note).toBe('')
      second.kill()
      forgetRemoteHelperTab(id)
    }, 40_000)
  })

  describe('a tab its machine keeps, the machine answered: Restart is live', () => {
    beforeEach(() => { machine = KEEPS })

    it('its account is signed out there: the refusal names its own steps, neither control', async () => {
      const id = 'note-kept-signed-out'
      await lose(id, kept)
      ssh.host = up()
      folders.delete('profile-personal')
      const { words, note } = await startAgain(id, kept)
      expect(words).toEqual(['retrying', 'back'])
      expect(note).toContain('Personal is not signed in on')
      expect(note).not.toMatch(/Restart|Reconnect/)
    }, 40_000)

    it('this computer\'s own accounts could not be read, and the machine\'s were', async () => {
      const id = 'note-kept-answered-no-profiles'
      await lose(id, kept)
      ssh.host = up()
      folders.delete('profile-personal')
      const read = vi.spyOn(VIA, 'profiles').mockRejectedValue(new Error('EBUSY'))
      try {
        const { words, note } = await startAgain(id, kept)
        expect(words).toEqual(['retrying', 'back'])
        expect(note).toContain('so this tab started nothing. Restart it to try again.')
      } finally { read.mockRestore() }
    }, 40_000)

    it('its launcher refused the hold (the generic note)', async () => {
      const id = 'note-kept-refused'
      await lose(id, { ssh: KEPT_TAB })
      ssh.host = up((c) => (c.script === 'hold' ? { stdout: result(c.values[0], {}, 'refused device-folder-not-private') } : undefined))
      const { words, note } = await startAgain(id, { ssh: KEPT_TAB })
      expect(words).toEqual(['retrying', 'back'])
      expect(note).toContain('Press Check on the Machines page, then Restart; a session it keeps there is listed on that page, with End.')
    }, 40_000)
  })

  describe('a tab its machine does not keep draws no Reconnect: its notes name Restart, as they did', () => {
    it('its accounts could not be read (no route to the machine)', async () => {
      const id = 'note-away-unread'
      await lose(id, onAccount)
      const { words, note } = await startAgain(id, onAccount)
      expect(words).toEqual(['retrying', 'gaveup'])
      expect(note).toContain(UNREAD)
      expect(note).toContain('Press Check on the Machines page, then Restart.')
      expect(note).not.toContain('Reconnect')
    }, 40_000)

    it('its account is stopped on this computer (the machine is not read)', async () => {
      const id = 'note-away-stopped'
      await lose(id, onAccount)
      profiles = stopped()
      const { words, note } = await startAgain(id, onAccount)
      expect(words).toEqual(['retrying', 'gaveup'])
      expect(note).toContain(`${STOPPED} Restart, or start this tab on another account.`)
      expect(note).not.toContain('Reconnect')
    }, 40_000)
  })
})
