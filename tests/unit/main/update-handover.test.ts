/**
 * 2.1.3-beta.34 (lane UH; the approved update hand-over
 * mockup v1, frames b and c): main's answer to the restore notice
 * (src/main/update-handover.ts) and where an SSH tab stands before it starts
 * (remote-helper/index.ts restoredTabStanding, the route's own reason key).
 *
 * Each tab kind's outcome: a local tab kept, stopped (its holder ended while
 * the app was closed), a Terminal only tab that starts a terminal when opened,
 * an agent session that resumes when opened; an SSH tab re-attached, or
 * waiting for a click with why: each route reason as a state, the config
 * removed, the Connection not persistent, not kept there; an SSH Terminal
 * only tab starts a terminal. A part that fails reads as nothing kept. The
 * saved config is read as the spawn binds it, and a saved password only as
 * whether one is saved.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { handoverOutcomes, handoverReasonOf, holdersGone, readOnce, savedSshOf, HANDOVER_LIVENESS_MS, ROUTE_REASON_STATE, type HandoverDeps, type MachineLiveness } from '../../../src/main/update-handover'
import { ROUTE_WHY, type RouteReason } from '../../../src/main/remote-helper/route'
import { noteRestoredRemoteTabs, restoredTabStanding, setRemoteHelperDeps, forgetRemoteHelperTab } from '../../../src/main/remote-helper'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { registerProvider } from '../../../src/main/providers'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import type { SessionProvider } from '../../../src/main/providers/types'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers/ids'
import { HANDOVER_REASONS, type HandoverTab } from '../../../src/shared/update-handover'
import type { DetachedRemoteLiveness } from '../../../src/shared/types'
import type { SSHOptions } from '../../../src/main/ssh-options'

const PERSISTENT: SSHOptions = { host: 'box.example', port: 22, username: 'dev', remotePath: '~/work' }

// 2.1.3-beta.38 (the remote cutover): routeReasonOf's three cases went with
// it (a route carries its reason's key: Route.reason).

describe('each route reason as the notice\'s state', () => {
  it('every route reason has a state, and each state is one the renderer words', () => {
    expect(Object.keys(ROUTE_REASON_STATE).sort()).toEqual(Object.keys(ROUTE_WHY).sort())
    for (const v of Object.values(ROUTE_REASON_STATE)) expect(HANDOVER_REASONS).toContain(v)
  })

  it('as the notice says them', () => {
    expect(handoverReasonOf('notAdded')).toBe('machineNotAdded')
    expect(handoverReasonOf('notChecked')).toBe('notChecked')
    expect(handoverReasonOf('cleanUpUnknown')).toBe('notChecked')
    expect(handoverReasonOf('cleanUpUnread')).toBe('notKeptThere')
    expect(handoverReasonOf('password')).toBe('passwordSignIn')
    expect(handoverReasonOf('sudoNotByName')).toBe('sudoPassword')
    expect(handoverReasonOf('windowsSudo')).toBe('sudoPassword')
    expect(handoverReasonOf('windowsShell')).toBe('windowsShell')
    // 2.1.3-beta.39 (containers under machines, PR 4): a container on a Windows machine goes through the session helper, so its reason is no route reason.
    expect(Object.keys(ROUTE_REASON_STATE)).not.toContain('windowsContainer')
    // 2.1.3-beta.39 (containers under machines): the four states of a container start read as the container's.
    for (const k of ['containerNotFound', 'containerStopped', 'containerNotSupported', 'containerNoEngine'] as const) expect(handoverReasonOf(k), k).toBe('container')
    // A container's engine that needs a sudo password the config does not save (or the machine does not take) is a sudo password's notice; a container config's own command that did not succeed on the machine (2.1.3-beta.39, lane CPC39) is the container's.
    expect(handoverReasonOf('containerSudo')).toBe('sudoPassword')
    expect(handoverReasonOf('containerCommandFailed')).toBe('container')
    expect(Object.keys(ROUTE_REASON_STATE)).not.toContain('containerPostCommand')
    expect(handoverReasonOf('postCommandOpens')).toBe('postConnect')
    expect(handoverReasonOf('noHelper')).toBe('noHelperBuild')
    expect(handoverReasonOf('oldHelper')).toBe('helperUpdateFailed')
    expect(handoverReasonOf('notPersistent')).toBe('notPersistent')
    expect(handoverReasonOf('notKeptThere')).toBe('notKeptThere')
    expect(handoverReasonOf('notKept')).toBe('notKept')
    expect(handoverReasonOf('configUnderTmux')).toBe('notKept')
  })
})

describe('handoverOutcomes: one outcome for each tab, in the order asked', () => {
  const local = (id: string, terminal = false): HandoverTab => ({ id, where: 'local', terminal })
  const ssh = (id: string, over: Partial<HandoverTab> = {}): HandoverTab => ({ id, where: 'ssh', terminal: false, configId: 'cfg1', ...over })
  let asked: Array<{ id: string; tab: unknown }>
  let localAsked: unknown[]
  const deps = (over: Partial<HandoverDeps> = {}): HandoverDeps => ({
    local: async (tabs) => { localAsked.push(tabs); return new Map([['L1', 'kept'], ['L2', 'stopped'], ['T1', 'kept']]) },
    savedSsh: (configId) => (configId === 'cfg1' ? PERSISTENT : null),
    standing: (id, tab) => { asked.push({ id, tab }); return id === 'S1' ? 'reattach' : id === 'S2' ? 'password' : id === 'S3' ? 'notPersistent' : 'notKeptThere' },
    ...over,
  })
  beforeEach(() => { asked = []; localAsked = [] })

  it('local tabs: kept, stopped, a terminal or a session that starts when opened; SSH tabs: re-attached, or waiting with why', async () => {
    const tabs = [local('L1'), local('L2'), local('L3'), local('T1', true), local('T2', true), ssh('S1'), ssh('S2'), ssh('S3'), ssh('S4'), ssh('S5', { terminal: true }), ssh('S6', { configId: 'gone' })]
    expect(await handoverOutcomes(tabs, deps())).toEqual([
      { id: 'L1', outcome: 'kept' },
      { id: 'L2', outcome: 'stopped' },
      { id: 'L3', outcome: 'resume' },
      { id: 'T1', outcome: 'kept' },
      { id: 'T2', outcome: 'terminal' },
      { id: 'S1', outcome: 'reattach' },
      { id: 'S2', outcome: 'sshWaits', reason: 'passwordSignIn' },
      { id: 'S3', outcome: 'sshWaits', reason: 'notPersistent' },
      { id: 'S4', outcome: 'sshWaits', reason: 'notKeptThere' },
      { id: 'S5', outcome: 'terminal' },
      { id: 'S6', outcome: 'sshWaits', reason: 'configGone' },
    ])
    // The session helper is asked about the local tabs only.
    expect(localAsked).toEqual([[{ id: 'L1', terminal: false }, { id: 'L2', terminal: false }, { id: 'L3', terminal: false }, { id: 'T1', terminal: true }, { id: 'T2', terminal: true }]])
    // An SSH Terminal only tab and one whose config is gone are not asked about.
    expect(asked.map((a) => a.id)).toEqual(['S1', 'S2', 'S3', 'S4'])
  })

  it('the route is asked with the saved block, the tab\'s config, provider and mark', async () => {
    await handoverOutcomes([ssh('S1', { provider: 'claude', marked: true }), ssh('S4')], deps())
    expect(asked).toEqual([
      { id: 'S1', tab: { ssh: PERSISTENT, configId: 'cfg1', provider: 'claude', marked: true } },
      { id: 'S4', tab: { ssh: PERSISTENT, configId: 'cfg1', marked: false } },
    ])
  })

  // 2.1.3-beta.38 fix round 1: the window's question at its load names each
  // local tab atStart, and the session helper is asked with it (it answers
  // kept only after a crash, never right after an update).
  it('a local tab asked atStart is passed to the session helper with it', async () => {
    await handoverOutcomes([{ ...local('L1'), atStart: true }, local('L2')], deps())
    expect(localAsked).toEqual([[{ id: 'L1', terminal: false, atStart: true }, { id: 'L2', terminal: false }]])
  })

  // 2.1.3-beta.38 fix round 2 (recheck MINOR): a session the start ended by
  // its own rule (the session helper's notKept) reads stopped with that
  // reason, so the notice says it with a reason true for it; a stop whose
  // holder ended reads as before. Red before: it read as an outcome 'notKept'.
  it('a local session the session helper says it did not keep reads stopped with the reason notKept', async () => {
    const out = await handoverOutcomes([local('L1'), local('L2')], deps({ local: async () => new Map([['L1', 'notKept'], ['L2', 'stopped']]) }))
    expect(out).toEqual([{ id: 'L1', outcome: 'stopped', reason: 'notKept' }, { id: 'L2', outcome: 'stopped' }])
  })

  it('a part that fails: the local tabs read as nothing kept, an SSH tab as not kept', async () => {
    const out = await handoverOutcomes([local('L1'), local('T1', true), ssh('S1'), ssh('S2')], deps({
      local: async () => { throw new Error('no helper') },
      standing: (id) => { if (id === 'S1') throw new Error('route'); return 'reattach' },
    }))
    expect(out).toEqual([
      { id: 'L1', outcome: 'resume' },
      { id: 'T1', outcome: 'terminal' },
      { id: 'S1', outcome: 'sshWaits', reason: 'notKept' },
      { id: 'S2', outcome: 'reattach' },
    ])
    const thrown = await handoverOutcomes([ssh('S1')], deps({ savedSsh: () => { throw new Error('configs') } }))
    expect(thrown).toEqual([{ id: 'S1', outcome: 'sshWaits', reason: 'notKept' }])
  })

  it('no tabs: none', async () => {
    expect(await handoverOutcomes([], deps())).toEqual([])
  })

  describe('a tab with the mark is also asked of its machine\'s list mode (gone)', () => {
    let goneAsked: Array<Array<{ id: string; ssh: SSHOptions }>>
    const withGone = (ids: string[] | (() => Promise<ReadonlySet<string>>), over: Partial<HandoverDeps> = {}): HandoverDeps => deps({
      gone: async (tabs) => { goneAsked.push([...tabs]); return typeof ids === 'function' ? ids() : new Set(ids) },
      ...over,
    })
    beforeEach(() => { goneAsked = [] })

    it('one whose holder ended while the app was closed waits for a click with Session ended; one the machine still holds is re-attached', async () => {
      const out = await handoverOutcomes([ssh('S1', { marked: true }), ssh('S1b', { marked: true })], withGone(['S1'], { standing: () => 'reattach' }))
      expect(out).toEqual([{ id: 'S1', outcome: 'sshWaits', reason: 'sessionEnded' }, { id: 'S1b', outcome: 'reattach' }])
    })

    it('only a tab with the mark that would go back to its holder is asked, with its saved block: not a tmux tab, not one that waits for another reason, not a terminal', async () => {
      const out = await handoverOutcomes(
        [ssh('S1', { marked: true }), ssh('S1b'), ssh('S2', { marked: true }), ssh('S5', { marked: true, terminal: true }), ssh('S6', { marked: true, configId: 'gone' }), local('L1')],
        withGone(['S1', 'S1b', 'S2', 'S5', 'S6', 'L1']),
      )
      expect(goneAsked).toEqual([[{ id: 'S1', ssh: PERSISTENT }]])
      expect(out.filter((o) => o.id !== 'L1')).toEqual([
        { id: 'S1', outcome: 'sshWaits', reason: 'sessionEnded' },
        { id: 'S1b', outcome: 'sshWaits', reason: 'notKeptThere' },
        { id: 'S2', outcome: 'sshWaits', reason: 'passwordSignIn' },
        { id: 'S5', outcome: 'terminal' },
        { id: 'S6', outcome: 'sshWaits', reason: 'configGone' },
      ])
    })

    it('nothing is asked when no tab has the mark, or when it is not given; a machine that cannot be asked reads as keeping the session', async () => {
      await handoverOutcomes([ssh('S1'), ssh('S4')], withGone(['S1']))
      expect(goneAsked).toEqual([])
      const marked = [ssh('S1', { marked: true })]
      expect(await handoverOutcomes(marked, deps())).toEqual([{ id: 'S1', outcome: 'reattach' }])
      expect(await handoverOutcomes(marked, withGone(() => Promise.reject(new Error('ssh'))))).toEqual([{ id: 'S1', outcome: 'reattach' }])
    })

    it('the session helper here and the machines are asked at once: neither waits for the other\'s answer before it is asked', async () => {
      // Each waits, before it answers, for the other to have been asked: a
      // read made one after the other would never finish.
      let openLocal!: () => void
      let openGone!: () => void
      const localGate = new Promise<void>((resolve) => { openLocal = resolve })
      const goneGate = new Promise<void>((resolve) => { openGone = resolve })
      const out = await handoverOutcomes([local('L1'), ssh('S1', { marked: true })], withGone(['S1'], {
        local: async () => { openGone(); await localGate; return new Map([['L1', 'kept']]) },
        gone: async () => { openLocal(); await goneGate; return new Set(['S1']) },
      }))
      expect(out).toEqual([{ id: 'L1', outcome: 'kept' }, { id: 'S1', outcome: 'sshWaits', reason: 'sessionEnded' }])
    })
  })
})

describe('holdersGone: what each machine\'s list mode confirms no longer holds a session', () => {
  const box = (user: string, host = 'box.example', port = 22): SSHOptions => ({ host, port, username: user, remotePath: '~' })
  const verified = (...live: string[]): DetachedRemoteLiveness => ({ outcome: 'verified', liveSessionIds: live })
  let asked: Array<{ target: unknown; ids: readonly string[] }>
  const machines = (answer: (target: { host: string; port: number; username: string }, ids: readonly string[]) => Promise<DetachedRemoteLiveness>): MachineLiveness => async (target, ids) => {
    asked.push({ target, ids: [...ids] })
    return answer(target, ids)
  }
  beforeEach(() => { asked = [] })

  it('one question for each machine (host, port, user) with its tabs; a verified answer that does not name a tab means its holder is gone', async () => {
    const gone = await holdersGone(
      [{ id: 'a', ssh: box('dev') }, { id: 'b', ssh: box('dev') }, { id: 'c', ssh: box('ops') }, { id: 'd', ssh: box('dev', 'other.example') }, { id: 'e', ssh: box('dev', 'box.example', 2222) }],
      machines(async (t, ids) => (t.host === 'other.example' || t.port === 2222 ? verified(...ids) : t.username === 'ops' ? verified() : verified('a'))),
    )
    expect([...gone].sort()).toEqual(['b', 'c'])
    expect(asked).toEqual([
      { target: { host: 'box.example', port: 22, username: 'dev' }, ids: ['a', 'b'] },
      { target: { host: 'box.example', port: 22, username: 'ops' }, ids: ['c'] },
      { target: { host: 'other.example', port: 22, username: 'dev' }, ids: ['d'] },
      { target: { host: 'box.example', port: 2222, username: 'dev' }, ids: ['e'] },
    ])
  })

  it('an answer that is not verified (a machine not added, one that did not answer), one that fails, or one that does not read, names none; another machine still answers', async () => {
    const tabs = [{ id: 'a', ssh: box('dev') }, { id: 'b', ssh: box('u2') }, { id: 'c', ssh: box('u3') }, { id: 'd', ssh: box('u4') }, { id: 'e', ssh: box('u5') }]
    const gone = await holdersGone(tabs, machines(async (t) => {
      if (t.username === 'dev') return { outcome: 'unverified', liveSessionIds: [] }
      if (t.username === 'u2') throw new Error('ssh')
      if (t.username === 'u3') return null as never
      if (t.username === 'u4') return { outcome: 'verified', liveSessionIds: 'x' } as never
      return verified()
    }))
    expect([...gone]).toEqual(['e'])
  })

  it('a machine that does not answer within the bound names none, and the wait ends there', async () => {
    expect(HANDOVER_LIVENESS_MS).toBeGreaterThanOrEqual(2000)
    const started = Date.now()
    const gone = await holdersGone([{ id: 'a', ssh: box('dev') }, { id: 'b', ssh: box('ops') }], machines((t) => (t.username === 'dev' ? new Promise<DetachedRemoteLiveness>(() => {}) : Promise.resolve(verified()))), 40)
    expect([...gone]).toEqual(['b'])
    expect(Date.now() - started).toBeLessThan(1500)
  })

  it('no tab: nothing asked', async () => {
    expect([...(await holdersGone([], machines(async () => verified())))]).toEqual([])
    expect(asked).toEqual([])
  })
})

describe('readOnce: a read made once for the whole list', () => {
  it('reads at the first ask, not before, and remembers the value', () => {
    let reads = 0
    const get = readOnce(() => ++reads)
    expect(reads).toBe(0)
    expect([get(), get(), get()]).toEqual([1, 1, 1])
    expect(reads).toBe(1)
  })

  it('a read that fails is thrown again, not tried again', () => {
    let reads = 0
    const get = readOnce((): number => { reads++; throw new Error('configs') })
    expect(get).toThrow('configs')
    expect(get).toThrow('configs')
    expect(reads).toBe(1)
  })
})

describe('savedSshOf: the SSH block the tab\'s start is bound to', () => {
  const CONFIGS = [
    { id: 'cfg1', sessionType: 'ssh', sshConfig: { host: 'box.example', port: '2222', username: 'dev', remotePath: '~/w', postCommand: 'cd x', runtime: { kind: 'docker', container: 'c1' }, detachable: true, remoteOs: 'auto', password: 'never-read-from-here' } },
    { id: 'cfg2', sessionType: 'local' },
    { id: 'cfg3', sessionType: 'ssh' },
    { id: 'cfg4', sessionType: 'ssh', sshConfig: { host: 'win.example', port: 22, username: 'dev', remotePath: 'C:/w' } },
  ]
  const saved = new Set(['cfg1', 'cfg1_sudo', 'cfg4'])
  const read = (systems = [{ target: 'dev@win.example:22', windows: true }]) => ({ configs: () => CONFIGS, saved: (k: string) => saved.has(k), systems: () => systems })

  it('the saved host, port, user, folder, post-connect command, runtime, Connection and remote OS; whether a password and a sudo password are saved, never their value', () => {
    const s = savedSshOf('cfg1', read())!
    expect(s).toEqual({ host: 'box.example', port: 2222, username: 'dev', remotePath: '~/w', postCommand: 'cd x', runtime: { kind: 'docker', container: 'c1' }, detachable: true, remoteOs: 'auto', password: 'saved', sudoPassword: 'saved' })
    expect(JSON.stringify(s)).not.toContain('never-read-from-here')
  })

  it('the saved containerRef a config names (2.1.3-beta.39), and none where it names none', () => {
    const withRef = [{ id: 'cfgR', sessionType: 'ssh', sshConfig: { host: 'box.example', port: 22, username: 'dev', remotePath: '~', containerRef: 'maps-dev' } }]
    expect(savedSshOf('cfgR', { ...read(), configs: () => withRef })).toMatchObject({ containerRef: 'maps-dev' })
    expect(savedSshOf('cfg1', read())).not.toHaveProperty('containerRef')
  })

  it('a machine added as a Windows machine resolves its remote OS', () => {
    expect(savedSshOf('cfg4', read())).toEqual({ host: 'win.example', port: 22, username: 'dev', remotePath: 'C:/w', remoteOs: 'windows', password: 'saved' })
    expect(savedSshOf('cfg4', read([]))).toEqual({ host: 'win.example', port: 22, username: 'dev', remotePath: 'C:/w', password: 'saved' })
  })

  it('none for no config, a config gone, a local one, or one with no SSH block', () => {
    for (const id of [undefined, '', 'gone', 'cfg2', 'cfg3']) expect(savedSshOf(id, read()), String(id)).toBeNull()
    expect(savedSshOf('cfg1', { ...read(), configs: () => 'not a list' })).toBeNull()
  })
})

describe('restoredTabStanding: where a restored SSH tab stands before it starts, asked as its start asks the route', () => {
  const SHA = 'a'.repeat(64)
  const MACHINE: RemoteMachineRecord = {
    did: '0123456789abcdef0123456789abcdef', host: 'box.example', port: 22, user: 'dev', label: 'Box', addedAt: 1,
    os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
    path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
    logind: { kill: 'no', exclude: 'root', linger: 'no' },
  }
  const CLEANS_UP: RemoteMachineRecord = { ...MACHINE, logind: { kill: 'yes', exclude: 'root', linger: 'no' } }
  let machine: RemoteMachineRecord | undefined
  const ID = 'abcdef0123456789abcdee31'

  function plugIn(): void {
    setRemoteHelperDeps({
      platform: 'win32',
      settings: () => ({}),
      machines: { findByTarget: () => machine, get: () => machine, list: () => (machine ? [machine] : []), installId: () => 'f'.repeat(32) } as unknown as RemoteMachines,
      runner: { run: () => { throw new Error('nothing runs here') } } as never,
      bundledSha256: () => SHA,
      systemPrefersDark: () => true,
      log: () => {},
      registry: () => [],
    })
  }
  const standing = (over: Partial<SSHOptions> = {}, marked = false, provider?: string) => restoredTabStanding(ID, { ssh: { ...PERSISTENT, ...over }, configId: 'cfg1', marked, ...(provider ? { provider } : {}) })

  beforeEach(() => {
    machine = MACHINE
    plugIn()
  })
  afterEach(() => {
    forgetRemoteHelperTab(ID)
    setRemoteHelperDeps(null)
  })

  it('an SSH Connection (not persistent): nothing keeps it', () => {
    expect(standing({ detachable: false })).toBe('notPersistent')
  })

  it('no deps plugged in: not kept', () => {
    setRemoteHelperDeps(null)
    expect(standing()).toBe('notKept')
  })

  it('the switch on: a tab with the mark goes back to its holder', () => {
    expect(standing({}, true)).toBe('reattach')
  })

  it('the switch on, restored with no mark: tmux keeps it, as before the helper', () => {
    noteRestoredRemoteTabs([{ id: ID }])
    expect(standing()).toBe('reattach')
  })

  it('the switch on, a machine that ends a session with its connection: not kept there', () => {
    machine = CLEANS_UP
    expect(standing()).toBe('notKeptThere')
  })

  // 2.1.3-beta.38 (the remote cutover): tmux kept it on a POSIX machine
  // until then; a machine not added makes no exec now, so it waits with the
  // machine not added on every machine.
  it('a machine not added: it waits with the machine not added, on a POSIX machine as on a Windows one', () => {
    machine = undefined
    expect(standing()).toBe('notAdded')
    expect(standing({ remoteOs: 'windows' })).toBe('notAdded')
  })

  // 2.1.3-beta.38: a machine not added is the route's first rule now, so the
  // config's machine is added here (an expected value unchanged).
  it('a password the helper cannot use, to a Windows machine: Password sign-in', () => {
    expect(standing({ remoteOs: 'windows', password: 'saved' })).toBe('password')
  })

  it('a provider that runs there through the session helper only: its own words read back', () => {
    const other = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
    registerProvider({
      id: other, displayName: 'Another', resolveBinary: () => null, buildSpawnCommand: () => ({ cmd: '', args: [], env: {} }),
      detectUiRunning: () => false, exitKeys: [], ingestSessionTelemetry: () => ({ stop() {} }), listHistorySessions: async () => [],
      resumeCommand: () => ({ cmd: '', args: [] }), configureMcpServer: async () => {}, remoteLaunch: { ...claudeRemoteLaunch, helperOnly: true },
    } as unknown as SessionProvider)
    machine = undefined
    expect(standing({}, false, other)).toBe('notAdded')
  })
})
