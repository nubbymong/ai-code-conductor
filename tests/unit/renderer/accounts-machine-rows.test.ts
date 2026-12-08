// The Accounts bar's Machines row, its rule (2.1.3-beta.32,
// nubbymong/aicc_planning#540, plan D37 and D54; the approved "Accounts
// page" mockup v1): machineRows.ts accountMachines.
//  - D54's table decides each machine's place: signed in there (its own
//    folder, or the machine's own sign-in) or used there is a row and
//    counts; a sign-in tab open now is a "Signing in" row that does not
//    count; Sign in is offered for not signed in and for another account,
//    Adopt for an earlier install's folder, nothing for a folder another
//    computer's app made or a machine not read. Each of these is red when
//    its action is missing.
//  - Every machine is named by its own name (machineLabel), never a saved
//    config's or a session's.
//  - This computer is a row while the account is signed in here, or a
//    session runs on it here.
// PURE: the function over hand-made machines and reads.
import { describe, it, expect } from 'vitest'
import { accountMachines, stateOn, type AccountMachinesData } from '../../../src/renderer/components/accounts/machineRows'
import { ACCOUNT_STATE_WORDS, accountStateIn } from '../../../src/shared/account-state-words'
import type { AccountRunningSession } from '../../../src/shared/account-views'
import type { HostAccountSignIn, HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'

const ID = 'profile-r1'
const did = (c: string) => c.repeat(32)
const M = did('b')
function machine(d: string, label: string, target = `dev@${d.slice(0, 4)}.example:22`): RemoteMachineView {
  return { did: d, label, name: `Old config (${target})`, target, kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.1.0', inUse: 0 } as unknown as RemoteMachineView
}
function read(d: string, state: HostAccountSignIn['state'] | null, more: Partial<HostMachineAccounts> = {}): HostMachineAccounts {
  return { did: d, readAt: 1, ok: true, own: null, others: [], accounts: state ? [{ profileId: ID, state, facts: null, folder: state === 'signed-in-here' }] : [], ...more }
}
function data(reads: Record<string, HostMachineAccounts>, over: Partial<AccountMachinesData> = {}, provider = 'claude'): AccountMachinesData {
  return { machines: [machine(M, 'Build box')], reads: { [provider]: reads }, switchOn: true, signingIn: [], ...over }
}
const NOT_HERE = { signedIn: false, words: 'Not signed in' }
const of = (d: AccountMachinesData | undefined, over: { sessions?: AccountRunningSession[]; here?: { signedIn: boolean; words: string } } = {}) =>
  accountMachines({ providerId: 'claude', accountId: ID, sessions: over.sessions ?? [], here: over.here ?? NOT_HERE, data: d })

describe('D54 on one machine: the Accounts place\'s action for each state', () => {
  it('not signed in there: Sign in on it, no word', () => {
    const r = of(data({ [M]: read(M, 'not-signed-in') }))
    expect(r.offers).toEqual([{ did: M, name: 'Build box', state: 'not-signed-in', action: 'sign-in', label: 'Sign in on Build box', word: null }])
    expect(r.rows).toEqual([])
    expect(r.count).toBe(0)
  })

  it('another account signed in there: Sign in on it, "Other account"', () => {
    const r = of(data({ [M]: read(M, 'someone-else') }))
    expect(r.offers).toEqual([{ did: M, name: 'Build box', state: 'someone-else', action: 'sign-in', label: 'Sign in on Build box', word: 'Other account' }])
    expect(r.rows).toEqual([])
  })

  it('an earlier install\'s folder there: Adopt on it, "Earlier install"; never Sign in', () => {
    const r = of(data({ [M]: read(M, 'not-signed-in', { elsewhere: [ID], mayBeEarlierInstall: true }) }))
    expect(r.offers).toEqual([{ did: M, name: 'Build box', state: 'earlier-install', action: 'adopt', label: 'Adopt on Build box', word: 'Earlier install' }])
  })

  it('a folder the app on another computer made: nothing to do, no row', () => {
    const r = of(data({ [M]: read(M, 'not-signed-in', { elsewhere: [ID] }) }))
    expect(stateOn(read(M, 'not-signed-in', { elsewhere: [ID] }), ID)).toBe('used-elsewhere')
    expect(r).toEqual({ rows: [], count: 0, offers: [] })
  })

  it('not read (no read, a read that did not answer, or the account not in it): nothing, no row', () => {
    expect(of(data({}))).toEqual({ rows: [], count: 0, offers: [] })
    expect(of(data({ [M]: read(M, 'not-read', { ok: false, why: 'timeout' }) }))).toEqual({ rows: [], count: 0, offers: [] })
    expect(of(data({ [M]: read(M, null) }))).toEqual({ rows: [], count: 0, offers: [] })
  })

  it('signed in there: a row, "Signed in", counted; the machine\'s own sign-in: "Machine\'s own"', () => {
    expect(of(data({ [M]: read(M, 'signed-in-here') }))).toEqual({ rows: [{ did: M, name: 'Build box', end: 'Signed in', kind: 'signed-in' }], count: 1, offers: [] })
    expect(of(data({ [M]: read(M, 'machine-own') })).rows).toEqual([{ did: M, name: 'Build box', end: 'Machine\'s own', kind: 'signed-in' }])
  })

  it('the table the rule follows offers exactly these (a change to it shows here)', () => {
    const offered = (Object.keys(ACCOUNT_STATE_WORDS) as (keyof typeof ACCOUNT_STATE_WORDS)[]).filter((s) => accountStateIn(s, 'accounts').action !== null)
    expect(offered.sort()).toEqual(['earlier-install', 'not-signed-in', 'someone-else'])
  })
})

describe('the rows, the count and the names', () => {
  it('a session on a machine where it is not signed in: a row with its sessions, counted, and no offer there', () => {
    const s: AccountRunningSession = { key: 'k', sessionId: 'k', providerId: 'claude', accountId: ID, title: 'deploy', from: 'kept', machineId: M }
    const r = of(data({ [M]: read(M, 'not-signed-in') }), { sessions: [s] })
    expect(r.rows).toEqual([{ did: M, name: 'Build box', end: '1 session', kind: 'signed-in' }])
    expect(r.count).toBe(1)
    expect(r.offers).toEqual([])
  })

  it('a sign-in tab open there now: "Signing in", last, not counted, no offer', () => {
    const second = did('c')
    const d = data({ [M]: read(M, 'signed-in-here'), [second]: read(second, 'not-signed-in') }, {
      machines: [machine(second, 'Studio box'), machine(M, 'Build box')],
      signingIn: [{ did: second, providerId: 'claude', accountId: ID }],
    })
    const r = of(d)
    expect(r.rows.map((x) => [x.name, x.end, x.kind])).toEqual([['Build box', 'Signed in', 'signed-in'], ['Studio box', 'Signing in', 'signing-in']])
    expect(r.count).toBe(1)
    expect(r.offers).toEqual([])
    // Another account's sign-in tab there changes nothing for this one.
    const other = of({ ...d, signingIn: [{ did: second, providerId: 'claude', accountId: 'profile-other' }] })
    expect(other.offers.map((o) => o.did)).toEqual([second])
  })

  it('each machine by its own label, never its saved config\'s name; no label: its address', () => {
    const unnamed = did('e')
    const d = data({ [M]: read(M, 'signed-in-here'), [unnamed]: read(unnamed, 'signed-in-here') }, { machines: [machine(M, 'Build box'), machine(unnamed, '  ', 'dev@unnamed.example:22')] })
    const r = of(d)
    expect(r.rows.map((x) => x.name)).toEqual(['Build box', 'dev@unnamed.example:22'])
    expect(r.rows.some((x) => x.name.includes('Old config'))).toBe(false)
  })

  it('This computer: a row while signed in here (its sign-in\'s words), or while a session runs here (their count); counted', () => {
    expect(of(undefined, { here: { signedIn: true, words: 'Until 28 Dec' } })).toEqual({ rows: [{ did: null, name: 'This computer', end: 'Until 28 Dec', kind: 'here' }], count: 1, offers: [] })
    const tab: AccountRunningSession = { key: 't', sessionId: 't', providerId: 'claude', accountId: ID, title: 'api', from: 'tab' }
    expect(of(undefined, { sessions: [tab, { ...tab, key: 'u', sessionId: 'u' }] }).rows).toEqual([{ did: null, name: 'This computer', end: '2 sessions', kind: 'here' }])
    // Over SSH, not through the helper: not This computer, and no machine.
    expect(of(undefined, { sessions: [{ ...tab, overSsh: true }] }).rows).toEqual([])
  })

  it('a registry account reads its own provider\'s machine reads, never Claude Code\'s', () => {
    const d = data({ [M]: read(M, 'not-signed-in') }, {}, 'other-cli')
    const claude = accountMachines({ providerId: 'claude', accountId: ID, sessions: [], here: NOT_HERE, data: d })
    expect(claude.offers).toEqual([])
    const own = accountMachines({ providerId: 'other-cli' as never, accountId: ID, sessions: [], here: NOT_HERE, data: d })
    expect(own.offers.map((o) => o.label)).toEqual(['Sign in on Build box'])
  })
})
