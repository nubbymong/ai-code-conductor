// What the Machines page judges of each account's sign-in (2.1.3-beta.32, lane
// L6, follow-up round F2n; planning #540). A registry account's sign-in is the
// state the app's account snapshot keeps (registrySignedIn); localAccountRows
// keeps or drops an account on it and hands the sign-in it judged to the row;
// the bar's "N signed in" counts every row but one known signed out
// (signedInRows). Another machine's rows carry the same word from D54's state.
//
// PURE: the model and the sign-in reader, no page, no store, no bridge. The
// provider id is a neutral one: registrySignedIn compares the string only.
import { describe, it, expect } from 'vitest'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { ProviderId } from '../../../src/shared/providers'
import type { AccountsSnapshot } from '../../../src/shared/providers/accounts-view'
import { localAccountRows, remoteAccountRows, signedInRows } from '../../../src/renderer/components/machines/model'
import { registrySignedIn } from '../../../src/renderer/components/machines/useLocalSignIns'

const P = 'acme' as unknown as ProviderId
const OTHER = 'zeta' as unknown as ProviderId

const snapshotOf = (states: Record<string, string>): AccountsSnapshot => ({
  accounts: Object.entries(states).map(([id, lastKnownAuthState]) => ({ id, providerId: P, lastKnownAuthState })),
}) as unknown as AccountsSnapshot

describe('registrySignedIn: the sign-in the snapshot keeps', () => {
  const snap = snapshotOf({ in: 'signed-in', out: 'signed-out', gone: 'expired', fresh: 'unknown', bad: 'error', none: 'unsupported' })

  it('signed in is true; signed out and expired are false', () => {
    expect(registrySignedIn(snap, P, 'in')).toBe(true)
    expect(registrySignedIn(snap, P, 'out')).toBe(false)
    expect(registrySignedIn(snap, P, 'gone')).toBe(false)
  })

  it('unknown, error and unsupported are not known (null)', () => {
    expect(registrySignedIn(snap, P, 'fresh')).toBeNull()
    expect(registrySignedIn(snap, P, 'bad')).toBeNull()
    expect(registrySignedIn(snap, P, 'none')).toBeNull()
  })

  it('an account the snapshot does not hold, one of another provider, and no snapshot are not known', () => {
    expect(registrySignedIn(snap, P, 'absent')).toBeNull()
    expect(registrySignedIn(snap, OTHER, 'in')).toBeNull()
    expect(registrySignedIn(null, P, 'in')).toBeNull()
  })
})

describe('localAccountRows over a snapshot', () => {
  const snap = snapshotOf({ in: 'signed-in', out: 'signed-out', gone: 'expired', fresh: 'unknown', bad: 'error', usedOut: 'signed-out' })
  const held = ['in', 'out', 'gone', 'fresh', 'bad', 'absent', 'usedOut'].map((id) => ({ provider: P, id, name: id.toUpperCase() }))
  const signedIn = (p: ProviderId, id: string) => registrySignedIn(snap, p, id)

  it('keeps signed in, unknown, error and absent; drops signed out and expired with no session here', () => {
    const rows = localAccountRows(held, () => 0, signedIn)
    expect(rows.map((r) => r.id)).toEqual(['in', 'fresh', 'bad', 'absent'])
    expect(rows.map((r) => r.signedIn)).toEqual([true, null, null, null])
  })

  it('keeps a signed out account a session here runs on, judged signed out', () => {
    const rows = localAccountRows(held, (_p, id) => (id === 'usedOut' || id === 'gone' ? 1 : 0), signedIn)
    expect(rows.map((r) => [r.id, r.signedIn, r.inUse])).toEqual([
      ['in', true, 0], ['gone', false, 1], ['fresh', null, 0], ['bad', null, 0], ['absent', null, 0], ['usedOut', false, 1],
    ])
  })

  it('with no reading at all every account stays listed, none known', () => {
    const rows = localAccountRows(held, () => 0)
    expect(rows).toHaveLength(held.length)
    expect(rows.every((r) => r.signedIn === null)).toBe(true)
  })

  it('"N signed in" counts the rows not known signed out: a signed out one in use is not counted, one not known is', () => {
    const rows = localAccountRows(held, (_p, id) => (id === 'usedOut' ? 1 : 0), signedIn)
    expect(rows).toHaveLength(5)
    expect(signedInRows(rows)).toBe(4)
    expect(signedInRows([])).toBe(0)
  })
})

describe('remoteAccountRows: the sign-in each row carries', () => {
  const facts = { identity: 'x@example.test', plan: 'max', tier: null, expiresAt: 1, credentials: true }
  const read = {
    did: '1'.repeat(32), readAt: 1, ok: true, own: null, others: [],
    accounts: [
      { profileId: 'here', state: 'signed-in-here', facts, folder: true },
      { profileId: 'own', state: 'machine-own', facts, folder: false },
      { profileId: 'else', state: 'someone-else', facts, folder: true },
      { profileId: 'idle', state: 'not-signed-in', facts: null, folder: false },
      { profileId: 'unread', state: 'not-read', facts: null, folder: false },
    ],
  } as unknown as HostMachineAccounts
  const held = ['here', 'own', 'else', 'idle', 'unread'].map((id) => ({ id, name: id }))

  it('signed in there (any sign-out state) is true; one listed only for a session on it is false, or null when its state is not read', () => {
    const rows = remoteAccountRows(P, read, held, (id) => (id === 'idle' || id === 'unread' ? 1 : 0))
    expect(rows.map((r) => [r.id, r.signedIn])).toEqual([['here', true], ['own', true], ['else', true], ['idle', false], ['unread', null]])
    expect(signedInRows(rows)).toBe(4)
  })

  it('a machine that was not read lists only the accounts a session runs on, none known', () => {
    const rows = remoteAccountRows(P, { ...read, ok: false } as HostMachineAccounts, held, (id) => (id === 'idle' ? 1 : 0))
    expect(rows.map((r) => [r.id, r.signedIn])).toEqual([['idle', null]])
  })
})
