/**
 * 2.1.3-beta.42 (PARI42 PR 5, D8): the account a tab on a machine runs on after a sign-in inside its session.
 *
 * watchingSignIn (remote-helper/sign-in-notice.ts) wraps a tab's signals. When the tab's own hook events carry the sign-in notice its
 * provider package names (ProviderRemoteLaunch.signInDone: Claude Code's `auth_success` notification), it reads the accounts of the
 * tab's machine ONCE and hands the tab the account that read found for it, through `moved`:
 *  - the notice is the tab's own: another tab on the machine does not move, and an event that is not the notice reads nothing;
 *  - at most one read of a machine a minute, whatever tab the notice is of, and one read for a notice;
 *  - the account is the one the tab's own folder holds now, or the machine's own sign-in for a tab on that;
 *  - a tab in a container makes no read over ssh (its account is the container's: PR 8's door), nor one whose provider names no
 *    notice (Codex);
 *  - until the read says, the tab files only on agreement (setFilesOnAgreement), and a read that fails, or names nobody, leaves the
 *    tab and its record as they were, still on agreement; a read that finds the same account puts the filing back as it was.
 *
 * PURE: the machine read, the clock and the app's side are stand-ins; the tab's launch record is the real one.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { HostAccountSignIn, HostMachineAccounts, HostSignInFacts, HostSignInState } from '../../../src/shared/host-accounts'
import type { HookEventFrame } from '../../../src/main/session-helper/protocol'
import type { RemoteSignalDeps } from '../../../src/main/remote-helper/signals'
import { SIGN_IN_READ_EVERY_MS, signInTabOf, watchingSignIn, _resetSignInReadsForTest } from '../../../src/main/remote-helper/sign-in-notice'
import { _resetTabLaunchAccountsForTest, filesOnAgreement, setFilesOnAgreement } from '../../../src/main/remote-helper/tab-launch-account'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteLaunch } from '../../../src/main/providers/codex/remote-launch'

const DID = '0123456789abcdef0123456789abcdef'
const OTHER_DID = 'fedcba9876543210fedcba9876543210'
const WORK = 'acct-00000000000000a1'
const HOME = 'acct-00000000000000a2'

const NOTICE: HookEventFrame = { seq: 1, kind: 'Notification', payload: { hook_event_name: 'Notification', notification_type: 'auth_success', message: 'Login successful' } }
const OTHER_NOTICE: HookEventFrame = { seq: 2, kind: 'Notification', payload: { hook_event_name: 'Notification', notification_type: 'idle_prompt' } }
const PROMPT: HookEventFrame = { seq: 3, kind: 'UserPromptSubmit', payload: { hook_event_name: 'UserPromptSubmit' } }

const facts = (identity: string | null, credentials = true): HostSignInFacts => ({ identity, plan: 'max', tier: null, expiresAt: 1, credentials })
const entry = (profileId: string, state: HostSignInState, identity: string | null): HostAccountSignIn => ({ profileId, state, facts: state === 'not-signed-in' ? null : facts(identity), folder: true })
const read = (accounts: HostAccountSignIn[], over: Partial<HostMachineAccounts> = {}): HostMachineAccounts => ({ did: DID, readAt: 1, ok: true, own: null, others: [], accounts, ...over })

const USAGE = { profiles: async () => [], usage: async () => ({}) } as never
let now = 1_000_000
let reads: Array<{ machine: string }> = []
let answer: () => Promise<HostMachineAccounts> = async () => read([entry(WORK, 'someone-else', 'home@example.com')])
let moves: Array<{ tab: string; read: unknown; machineId: string }> = []
let moveAnswer: 'moved' | 'same' = 'moved'
let events: Array<{ tab: string; kind: string }> = []

const baseSignals = (): RemoteSignalDeps => ({
  toolsServed: () => false,
  status: () => {},
  event: (tab, e) => { events.push({ tab, kind: e.kind }) },
  serve: () => false,
  ended: () => {},
  moved: (tab, r, _usage, machineId) => { moves.push({ tab, read: r, machineId }); return moveAnswer },
})
const deps = () => ({
  read: async (machine: { did: string }) => { reads.push({ machine: machine.did }); return answer() },
  now: () => now,
  log: () => {},
})
const tabOf = (over: Record<string, unknown> = {}) => ({ machine: { did: DID } as never, accounts: {} as never, profileId: WORK as string | undefined, usage: () => USAGE, ...over })
const claude = { signInDone: claudeRemoteLaunch.signInDone } as never
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)) }

beforeEach(() => {
  now = 1_000_000
  reads = []; moves = []; events = []; moveAnswer = 'moved'
  answer = async () => read([entry(WORK, 'someone-else', 'home@example.com')])
  _resetSignInReadsForTest()
  _resetTabLaunchAccountsForTest()
})

describe('the notice is a package\'s word, never a name test in core', () => {
  it('Claude Code says its authentication-complete notification is one, and nothing else is', () => {
    expect(claudeRemoteLaunch.signInDone?.(NOTICE)).toBe(true)
    expect(claudeRemoteLaunch.signInDone?.(OTHER_NOTICE)).toBe(false)
    expect(claudeRemoteLaunch.signInDone?.(PROMPT)).toBe(false)
    // A field of that name in another event is no notice.
    expect(claudeRemoteLaunch.signInDone?.({ seq: 4, kind: 'PreToolUse', payload: { notification_type: 'auth_success' } })).toBe(false)
    expect(claudeRemoteLaunch.signInDone?.({ seq: 5, kind: 'Notification', payload: { notification_type: ['auth_success'] } })).toBe(false)
  })
  it('Codex names none, so its tabs are watched for none', () => {
    expect(codexRemoteLaunch.signInDone).toBeUndefined()
    const signals = baseSignals()
    expect(watchingSignIn(signals, codexRemoteLaunch, tabOf(), deps())).toBe(signals)
  })
})

describe('a tab\'s own notice makes one read of its machine and hands the tab the account it found', () => {
  it('the event goes on as it was, once; the machine is read once; the tab\'s own folder\'s account is the new one', async () => {
    const s = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    s.event('tab-1', NOTICE)
    await settle()
    expect(events).toEqual([{ tab: 'tab-1', kind: 'Notification' }])
    expect(reads).toEqual([{ machine: DID }])
    expect(moves).toEqual([{ tab: 'tab-1', read: { account: 'home@example.com' }, machineId: DID }])
  })

  it('a folder that holds the tab\'s own account is signed in as it: the account the read names (the same address as before is told too)', async () => {
    answer = async () => read([entry(WORK, 'signed-in-here', 'work@example.com')])
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves.map((m) => m.read)).toEqual([{ account: 'work@example.com' }])
  })

  it('an event that is not the notice reads nothing and moves nothing', async () => {
    const s = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    s.event('tab-1', OTHER_NOTICE)
    s.event('tab-1', PROMPT)
    await settle()
    expect(events).toHaveLength(2)
    expect(reads).toEqual([])
    expect(moves).toEqual([])
    expect(filesOnAgreement('tab-1')).toBe(false)
  })

  it('a tab on the machine\'s own sign-in takes the account the machine\'s own sign-in names now', async () => {
    answer = async () => read([entry(WORK, 'not-signed-in', null)], { own: facts('own@example.com') })
    watchingSignIn(baseSignals(), claude, tabOf({ profileId: undefined }), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves.map((m) => m.read)).toEqual([{ account: 'own@example.com' }])
  })

  it('the machine\'s own sign-in with no credentials, or none, names nobody: nothing moves', async () => {
    answer = async () => read([], { own: facts('own@example.com', false) })
    watchingSignIn(baseSignals(), claude, tabOf({ profileId: undefined }), deps()).event('tab-1', NOTICE)
    await settle()
    _resetSignInReadsForTest()
    answer = async () => read([], { own: null })
    watchingSignIn(baseSignals(), claude, tabOf({ profileId: undefined }), deps()).event('tab-2', NOTICE)
    await settle()
    expect(reads).toHaveLength(2)
    expect(moves).toEqual([])
  })

  it('another account\'s folder on the machine is not the tab\'s: only the tab\'s own folder names its account', async () => {
    answer = async () => read([entry(HOME, 'signed-in-here', 'home@example.com'), entry(WORK, 'not-signed-in', null)])
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves).toEqual([])
  })
})

// A tab on an ACCOUNT whose session runs on the machine's own sign-in (the account reads machine-own there: its folder holds no
// sign-in of its own and the machine's own sign-in is that account) is the usual way a config's account runs on a machine. A /login
// in that session changes the machine's own sign-in, and the account's own folder never held one: the read says the account is
// not signed in there, and the machine's own sign-in is who the session is now.
describe('an account tab that runs on the machine\'s own sign-in follows the machine\'s own sign-in', () => {
  it('/login as another account: the account\'s folder holds none, so the machine\'s own sign-in is the account the tab moves to', async () => {
    answer = async () => read([entry(WORK, 'not-signed-in', null)], { own: facts('other@example.com') })
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves).toEqual([{ tab: 'tab-1', read: { account: 'other@example.com' }, machineId: DID }])
  })

  it('/login as the same account again: the account still reads machine-own, and the tab is told the address it is on (a move of nothing)', async () => {
    answer = async () => read([entry(WORK, 'machine-own', 'work@example.com')], { own: facts('work@example.com') })
    moveAnswer = 'same'
    setFilesOnAgreement('tab-1', false)
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves.map((m) => m.read)).toEqual([{ account: 'work@example.com' }])
    expect(filesOnAgreement('tab-1')).toBe(false)
  })

  it('a machine\'s own sign-in that holds no credentials, or names nobody, moves nothing, and the tab stays on agreement', async () => {
    for (const own of [facts('other@example.com', false), facts(null), null]) {
      _resetSignInReadsForTest()
      answer = async () => read([entry(WORK, 'not-signed-in', null)], { own })
      const tab = `tab-${Math.random()}`
      watchingSignIn(baseSignals(), claude, tabOf(), deps()).event(tab, NOTICE)
      await settle()
      expect(filesOnAgreement(tab)).toBe(true)
    }
    expect(moves).toEqual([])
  })

  it('a provider whose accounts never take the machine\'s own sign-in (its folders go by the folder) is not moved to it', async () => {
    answer = async () => read([entry(WORK, 'not-signed-in', null)], { own: facts('other@example.com') })
    watchingSignIn(baseSignals(), claude, tabOf({ accounts: { folderMatch: 'folder' } }), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves).toEqual([])
    expect(filesOnAgreement('tab-1')).toBe(true)
  })

  it('an account whose own folder is signed in is that folder\'s, whatever the machine\'s own sign-in is', async () => {
    answer = async () => read([entry(WORK, 'someone-else', 'home@example.com')], { own: facts('other@example.com') })
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves.map((m) => m.read)).toEqual([{ account: 'home@example.com' }])
  })

  it('an account this read does not list is nobody\'s: nothing moves, whatever the machine\'s own sign-in is', async () => {
    answer = async () => read([entry(HOME, 'signed-in-here', 'home@example.com')], { own: facts('other@example.com') })
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(moves).toEqual([])
  })
})

describe('bounded: one read of a machine a minute, and a notice moves only its own tab', () => {
  it('a second notice of the tab within a minute makes no read; after a minute it reads again', async () => {
    const s = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    s.event('tab-1', NOTICE)
    await settle()
    now += SIGN_IN_READ_EVERY_MS - 1
    s.event('tab-1', { ...NOTICE, seq: 10 })
    await settle()
    expect(reads).toHaveLength(1)
    expect(moves).toHaveLength(1)
    now += 1
    s.event('tab-1', { ...NOTICE, seq: 11 })
    await settle()
    expect(reads).toHaveLength(2)
  })

  it('a second notice while the first read is still out makes no read', async () => {
    let release: (m: HostMachineAccounts) => void = () => {}
    answer = () => new Promise((resolve) => { release = resolve })
    const s = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    s.event('tab-1', NOTICE)
    s.event('tab-1', { ...NOTICE, seq: 10 })
    await settle()
    expect(reads).toHaveLength(1)
    release(read([entry(WORK, 'someone-else', 'home@example.com')]))
    await settle()
    expect(moves).toHaveLength(1)
  })

  it('another tab on the same machine does not move on this tab\'s notice, and its own notice within the minute reads nothing', async () => {
    const one = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    const two = watchingSignIn(baseSignals(), claude, tabOf({ profileId: HOME }), deps())
    one.event('tab-1', NOTICE)
    await settle()
    expect(moves.map((m) => m.tab)).toEqual(['tab-1'])
    two.event('tab-2', NOTICE)
    await settle()
    expect(reads).toHaveLength(1)
    expect(moves.map((m) => m.tab)).toEqual(['tab-1'])
    // Its own filing is held to agreement all the same: nothing is known of its account until it is read again.
    expect(filesOnAgreement('tab-2')).toBe(true)
  })

  it('a tab on another machine has its own minute', async () => {
    const one = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    const two = watchingSignIn(baseSignals(), claude, tabOf({ machine: { did: OTHER_DID } as never }), deps())
    one.event('tab-1', NOTICE)
    two.event('tab-2', NOTICE)
    await settle()
    expect(reads.map((r) => r.machine).sort()).toEqual([DID, OTHER_DID].sort())
  })
})

describe('what is not watched', () => {
  it('a tab in a container makes no read over ssh: its signals are handed back as they are (PR 8 reads the container\'s own door)', async () => {
    const signals = baseSignals()
    const s = watchingSignIn(signals, claude, undefined, deps())
    expect(s).toBe(signals)
    s.event('tab-1', NOTICE)
    await settle()
    expect(reads).toEqual([])
    expect(filesOnAgreement('tab-1')).toBe(false)
  })
})

describe('until the read says, the tab files on agreement only', () => {
  it('set at the notice, before the read answers', async () => {
    let release: (m: HostMachineAccounts) => void = () => {}
    answer = () => new Promise((resolve) => { release = resolve })
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    expect(filesOnAgreement('tab-1')).toBe(true)
    release(read([entry(WORK, 'someone-else', 'home@example.com')]))
    await settle()
  })

  it('a read that fails, throws or names nobody changes neither the tab nor its record, and the tab stays on agreement', async () => {
    for (const bad of [
      async () => read([entry(WORK, 'not-read', null)], { ok: false, why: 'no answer' }),
      async () => { throw new Error('ssh failed') },
      async () => read([entry(WORK, 'not-signed-in', null)]),
    ]) {
      _resetSignInReadsForTest()
      answer = bad
      const tab = `tab-${Math.random()}`
      watchingSignIn(baseSignals(), claude, tabOf(), deps()).event(tab, NOTICE)
      await settle()
      expect(moves).toEqual([])
      expect(filesOnAgreement(tab)).toBe(true)
      expect(events.map((e) => e.tab)).toContain(tab)
    }
  })

  it('a read that finds the account the tab is on puts the filing back as it was', async () => {
    moveAnswer = 'same'
    setFilesOnAgreement('tab-1', true)
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(filesOnAgreement('tab-1')).toBe(true)
    _resetSignInReadsForTest()
    setFilesOnAgreement('tab-2', false)
    watchingSignIn(baseSignals(), claude, tabOf(), deps()).event('tab-2', NOTICE)
    await settle()
    expect(filesOnAgreement('tab-2')).toBe(false)
  })
})

// A run of a tab is over when its signals hear `ended` (its session ended) or `letGo` (the tab closed, restarted or quit and let go of
// a session that runs on). The same tab id starts again after a Restart, with its own run and its own wrapper: an answer that comes
// for the run before must not move the run after.
describe('a notice that comes, or a read that answers, after the tab\'s run is over changes nothing', () => {
  const over: Array<[string, (s: RemoteSignalDeps) => void]> = [
    ['ended', (s) => s.ended('tab-1')],
    ['ended and kept running', (s) => s.ended('tab-1', true)],
    ['let go', (s) => s.letGo?.('tab-1')],
  ]
  it.each(over)('a read still out when the run %s moves nothing, and files nothing under any account', async (_name, end) => {
    let release: (m: HostMachineAccounts) => void = () => {}
    answer = () => new Promise((resolve) => { release = resolve })
    const ended: Array<string | boolean | undefined> = []
    const s = watchingSignIn({ ...baseSignals(), ended: (_t, runsOn) => { ended.push(runsOn) }, letGo: () => { ended.push('let go') } }, claude, tabOf(), deps())
    s.event('tab-1', NOTICE)
    await settle()
    expect(reads).toHaveLength(1)
    end(s)
    // The run's end still reaches the app's own signals.
    expect(ended).toHaveLength(1)
    release(read([entry(WORK, 'someone-else', 'home@example.com')]))
    await settle()
    expect(moves).toEqual([])
  })

  it.each(over)('a notice that comes after the run %s reads nothing', async (_name, end) => {
    const s = watchingSignIn({ ...baseSignals(), letGo: () => {} }, claude, tabOf(), deps())
    end(s)
    s.event('tab-1', NOTICE)
    await settle()
    expect(reads).toEqual([])
    expect(moves).toEqual([])
    expect(filesOnAgreement('tab-1')).toBe(false)
  })

  it('the next run of the same tab is watched afresh: its own wrapper, its own notice', async () => {
    const first = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    first.ended('tab-1')
    const second = watchingSignIn(baseSignals(), claude, tabOf(), deps())
    second.event('tab-1', NOTICE)
    await settle()
    expect(moves).toHaveLength(1)
  })

  it('a provider\'s signals that have no letGo get none from the watch', () => {
    const signals = baseSignals()
    expect('letGo' in watchingSignIn(signals, claude, tabOf(), deps())).toBe(false)
  })
})

// The start hands the watch its tab: one function, so that what it hands is checked here and not in the source's text.
describe('signInTabOf: the one tab the start hands the watch', () => {
  const o = { machine: { did: DID } as never, accounts: {} as never, profileId: WORK as string | undefined, usage: () => USAGE }
  it('a tab on the machine itself, of a provider with accounts there, is watched', () => {
    expect(signInTabOf({ ...o, apart: false })).toMatchObject({ profileId: WORK })
  })
  it('a tab apart (in a container: its account is the container\'s, which the machine\'s read does not see) is not, whatever else it has', () => {
    expect(signInTabOf({ ...o, apart: true })).toBeUndefined()
  })
  it('a tab whose provider has no accounts on hosts is not', () => {
    expect(signInTabOf({ ...o, accounts: undefined, apart: false })).toBeUndefined()
  })
})

// 2.1.3-beta.42 (PARI42 PR 8): a tab in a container reads the container's own door, `limits.read`, once after its notice (the
// read over ssh above does not see the container's sign-in), and takes the account it names; the other half of D8.
describe('a tab in a container takes its account from the limits read (PARI42 PR 8)', () => {
  let asks = 0
  let name: () => Promise<string | null> = async () => 'box@example.com'
  const box = () => signInTabOf({ apart: true, machine: { did: DID } as never, accounts: undefined, profileId: undefined, usage: () => USAGE, readAccount: () => { asks++; return name() } })
  beforeEach(() => { asks = 0; name = async () => 'box@example.com' })

  it('after its auth_success, one read gives it its account, with no read over ssh', async () => {
    watchingSignIn(baseSignals(), claude, box(), deps()).event('tab-1', NOTICE)
    await settle()
    expect(asks).toBe(1)
    expect(reads).toEqual([])
    expect(moves).toEqual([{ tab: 'tab-1', read: { account: 'box@example.com' }, machineId: DID }])
  })

  it('a read that names nobody, or fails, moves nothing, and the tab files on agreement', async () => {
    name = async () => null
    watchingSignIn(baseSignals(), claude, box(), deps()).event('tab-1', NOTICE)
    name = async () => { throw new Error('the link dropped') }
    watchingSignIn(baseSignals(), claude, box(), deps()).event('tab-2', NOTICE)
    await settle()
    expect(moves).toEqual([])
    expect([filesOnAgreement('tab-1'), filesOnAgreement('tab-2')]).toEqual([true, true])
  })

  it('a second notice of the tab within a minute reads nothing again; another tab\'s reads its own container', async () => {
    const s = watchingSignIn(baseSignals(), claude, box(), deps())
    s.event('tab-1', NOTICE)
    await settle()
    now += SIGN_IN_READ_EVERY_MS - 1
    s.event('tab-1', NOTICE)
    watchingSignIn(baseSignals(), claude, box(), deps()).event('tab-2', NOTICE)
    await settle()
    expect(asks).toBe(2)
  })
})
