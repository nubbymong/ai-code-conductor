// @vitest-environment jsdom
//
// Switch account, pinned before the one list takes over (2.1.3-beta.44, lane
// b44switch): which accounts a tab's list offers, in which group, in which
// order, with which figures, and what each row allows. The list is read
// through useSwitchList and grouped by switchGroups, the two the new list
// draws from, so a change of what is offered or of a figure fails here.
//
// PURE: the real hook over the real stores; a fake window.electronAPI answers
// the reads from the owner's seed; nothing spawns.
import React from 'react'
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { SwitchList } from '../../../src/renderer/components/switch-account/useSwitchList'
import type { HostMachineAccounts } from '../../../src/shared/host-accounts'
import type { RemoteMachinesState } from '../../../src/shared/remote-machines'
import type { AccountView } from '../../../src/shared/providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// What the Accounts page last showed of the registry's accounts: its own
// reading of Build, which the list takes as it is.
const views = vi.hoisted(() => ({ now: {} as Record<string, unknown> }))
vi.mock('../../../src/renderer/components/accounts/useAccountsPageData', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/renderer/components/accounts/useAccountsPageData')>()
  return { ...real, accountsPageShown: () => ({ ...real.accountsPageShown(), views: views.now }) }
})

const { NOW, ownerSeed, pid, rid, REGISTRY } = await import('./fixtures/accounts-page-seeds')
const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { useSwitchList, forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { switchGroups } = await import('../../../src/renderer/components/switch-account/model')
const { forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const SEED = ownerSeed()
beforeAll(() => { composeRendererProviders() })
const DID = 'b'.repeat(32)
const ROCKY = { did: DID, label: 'Rocky', name: 'Rocky (dev@rocky.lan:22)', target: 'dev@rocky.lan:22', checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.1.0', kind: 'rocky' as const, os: 'Rocky Linux 9.5', arch: 'x86-64', reachable: true, inUse: 0 }
const STATE: RemoteMachinesState = { available: true, bundled: { ok: true, version: '0.1.0', files: [] }, machines: [ROCKY], candidates: [] }
const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/src/web-app' }
const ROCKY_READ: HostMachineAccounts = {
  did: DID, readAt: 1, ok: true, own: null, others: [],
  accounts: [
    { profileId: pid('stud10'), state: 'signed-in-here', facts: null, folder: true },
    { profileId: pid('l4b'), state: 'signed-in-here', facts: null, folder: true },
    { profileId: pid('res3arch'), state: 'not-signed-in', facts: null, folder: false },
    { profileId: pid('h0bby'), state: 'someone-else', facts: null, folder: true },
  ],
}

/** A second account of the registry's provider, beside the seed's Build. */
const SECOND: AccountView = {
  ...SEED.accounts!.accounts.find((a) => a.id === rid(1))!,
  id: rid(7), identityId: 'ident-c0de0007', isProviderDefault: false, isReviewerDefault: false, providerLabel: 'd***@example.com',
}
const SNAPSHOT = {
  ...SEED.accounts!,
  identities: [...SEED.accounts!.identities, { id: 'ident-c0de0007', friendlyName: 'Docs', colourKey: 'rose' as const }],
  accounts: [...SEED.accounts!.accounts, SECOND],
}

const local = (over: Partial<Session> = {}): Session => ({
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: '', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', profileId: pid('w0rk'), ...over,
})

let tab: Session
let seen: SwitchList | null = null
function Probe() {
  seen = useSwitchList(tab)
  return null
}
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve() })
}

let container: HTMLDivElement
let root: Root
async function open(session: Session): Promise<SwitchList> {
  tab = session
  useSessionStore.setState({ sessions: [session], activeSessionId: session.id })
  await act(async () => { root.render(<Probe />) })
  await settle()
  expect(seen?.settled).toBe(true)
  return seen!
}

/** A row as the list draws it: who, its figures, and what a press does. */
const line = (r: SwitchList['rows'][number]) =>
  [r.name, r.role ?? '-', r.used === null ? '-' : `${r.approx ? '~' : ''}${r.used}%`, r.hours === null ? '-' : `${r.hours}h`, r.band, r.ready ? 'ready' : 'not-ready', r.action, ...(r.reason ? [r.reason] : []), ...(r.current ? ['current'] : [])].join(' | ')
const drawn = (list: SwitchList) => switchGroups(list.rows, false).map((g) => ({ group: g.id, rows: g.rows.map(line) }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  forgetSwitchListReads()
  forgetAccountsKeptSessions()
  resetHostAccountsStore()
  views.now = SEED.registry.usage
  ;(window as any).electronAPI = {
    accountProfiles: { authInfo: vi.fn(async () => Object.values(SEED.profiles.auth)) },
    accountUsage: { lastKnown: vi.fn(async () => Object.values(SEED.profiles.usage)), fetchOne: vi.fn(async () => null) },
    accounts: { usageHistory: vi.fn(async () => []), sessions: vi.fn(async () => []) },
    machines: { remote: {
      sessions: vi.fn(async () => ({ machines: [] })),
      onAccountsChanged: vi.fn(() => () => {}),
    } },
  }
  useAccountProfilesStore.setState({ profiles: SEED.profiles.list })
  useProviderAccountsStore.setState({ snapshot: SNAPSHOT, loaded: true } as never)
  useHostAccountsStore.getState().setMachines(STATE)
  useHostAccountsStore.setState({ byProvider: { claude: { [DID]: ROCKY_READ } } } as never)
  seen = null
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

describe('what a tab\'s list offers, pinned: the accounts, their order and their figures', () => {
  it('a tab on this computer: every account of the switch\'s list, not in use first, each group the least used first', async () => {
    const list = await open(local())
    expect(list.machineName).toBe('This computer')
    expect(list.remote).toBe(false)
    expect(drawn(list)).toEqual([
      {
        group: 'free',
        rows: [
          'Research | - | 3% | 132h | green | ready | switch',
          'Family | - | ~18% | 78h | green | ready | switch',
          'Personal | - | 20% | 46h | green | ready | switch',
          'Hobby | - | 27% | 32h | green | ready | switch',
          'Studio | - | 29% | 117h | green | ready | switch',
          'Lab | - | 59% | 43h | amber | ready | switch',
          'Client A | - | 100% | 5h | red | ready | switch',
          'Client C | - | - | - | none | not-ready | sign-in',
          'Teaching | - | - | - | none | not-ready | none | Inactive',
        ],
      },
      { group: 'used', rows: ['Work | Primary | 36% | 89h | green | ready | switch | current'] },
    ])
  })

  it('a tab on another machine: the same accounts and figures, with that machine\'s sign-ins', async () => {
    const list = await open(local({ id: 'sess-r', sessionType: 'ssh', sshConfig: { ...SSH }, remoteVia: 'helper', remoteDid: DID, profileId: pid('stud10') }))
    expect(list.remote).toBe(true)
    expect(drawn(list)).toEqual([
      {
        group: 'free',
        rows: [
          'Research | - | 3% | 132h | green | not-ready | sign-in',
          'Family | - | ~18% | 78h | green | not-ready | open | Not read',
          'Personal | - | 20% | 46h | green | not-ready | open | Not read',
          'Hobby | - | 27% | 32h | green | not-ready | sign-in | Other account',
          'Studio | - | 29% | 117h | green | ready | switch | current',
          'Work | Primary | 36% | 89h | green | not-ready | open | Not read',
          'Lab | - | 59% | 43h | amber | ready | switch',
          'Client A | - | 100% | 5h | red | not-ready | open | Not read',
          'Client C | - | - | - | none | not-ready | open | Not read',
          'Teaching | - | - | - | none | not-ready | none | Inactive',
        ],
      },
    ])
  })

  it('a tab of the registry\'s provider: that provider\'s accounts, the archived left out', async () => {
    const list = await open(local({ provider: REGISTRY, profileId: undefined, providerAccountId: rid(1) }))
    expect(drawn(list)).toEqual([
      { group: 'free', rows: ['Docs | - | - | - | none | ready | switch'] },
      { group: 'used', rows: ['Build | Default | 30% | 108h | green | ready | switch | current'] },
    ])
  })
})
