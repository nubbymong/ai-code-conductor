// @vitest-environment jsdom
// 2.1.3-beta.44: a new tab on a machine asks which account, among those signed in there or ticked there for a setup token; with
// exactly one, and no question to ask, it starts on that account where that account is what would sign it in.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'

composeRendererProviders()

const machine: any = { did: '0123456789abcdef0123456789abcdef', target: 'dev@box:22', kind: 'linux' }
const hosts: any = { machines: [machine], byProvider: {} }
let there: Array<{ profileId: string; state: string }> = []
let read: any = {}
let tokens: Record<string, { machines: string[]; stands: string }> = {}
let profiles: any[] = []

vi.mock('../../../src/renderer/stores/hostAccountsStore', () => ({
  useHostAccountsStore: { getState: () => hosts },
  hostAccountsOf: () => ({ ok: true, own: null, elsewhere: [], ...read, accounts: there }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: { getState: () => ({ profiles }) } }))
vi.mock('../../../src/renderer/components/accounts/accountsApi', () => ({
  setupTokenBridge: () => ({ state: async () => ({ accounts: tokens }) }),
}))

const { machineStart } = await import('../../../src/renderer/utils/machineStart')

const session = (over: Record<string, unknown> = {}, ssh: Record<string, unknown> = {}): any => ({ id: 's1', sshConfig: { host: 'box', port: 22, username: 'dev', ...ssh }, ...over })
const ticked = (stands = 'ok') => ({ machines: [machine.did], stands })

beforeEach(() => {
  machine.kind = 'linux'
  profiles = ['a', 'b', 'c', 'd', 'off'].map((id) => ({ id, name: id, active: id !== 'off' }))
  there = [{ profileId: 'a', state: 'signed-in-here' }, { profileId: 'b', state: 'not-signed-in' }, { profileId: 'c', state: 'someone-else' }, { profileId: 'off', state: 'signed-in-here' }]
  read = {}
  tokens = { b: ticked(), c: ticked(), d: { machines: ['another'], stands: 'ok' } }
})

describe('the accounts a new tab on a machine may start on', () => {
  it('those signed in there and those ticked there, in this computer\'s order; never one switched off or signed in there as another', async () => {
    expect((await machineStart(session())).accounts).toEqual(['a', 'b'])
  })

  it.each(['ended', 'other-account', 'unreadable'])('a token a start would not take (%s) is not one', async (stands) => {
    tokens = { b: ticked(stands) }
    expect((await machineStart(session())).accounts).toEqual(['a'])
  })

  it.each([
    ['a command that runs first', { postCommand: 'cd /srv/app' }],
    ['a container saved under the machine', { containerRef: 'web' }],
    ['a container runtime', { runtime: { type: 'container', container: 'web' } }],
  ])('nor is a token in a config with %s', async (_why, ssh) => {
    expect((await machineStart(session({}, ssh))).accounts).toEqual(['a'])
  })

  it('nor one whose folder there is kept by the app on another computer', async () => {
    read = { elsewhere: ['b'] }
    expect((await machineStart(session())).accounts).toEqual(['a'])
  })

  it('none for a tab on this computer, on a machine the app does not keep, or of a program whose accounts sign in by registry', async () => {
    expect((await machineStart(session({ sshConfig: undefined }))).accounts).toEqual([])
    expect((await machineStart(session({ sshConfig: { host: 'elsewhere', port: 22, username: 'dev' } }))).accounts).toEqual([])
    expect((await machineStart(session({ provider: 'codex' }))).accounts).toEqual([])
  })
})

describe('the account a tab naming none starts on, where only one may start', () => {
  const own = (over: Record<string, unknown> = {}) => ({ identity: 'sam@home.example', credentials: true, ...over })

  it('the one ticked account whose token a start takes, whether or not the machine\'s own sign-in is somebody\'s', async () => {
    there = [{ profileId: 'b', state: 'not-signed-in' }]
    tokens = { b: ticked() }
    expect(await machineStart(session())).toEqual({ accounts: ['b'], by: 'b' })
    read = { own: own() }
    expect(await machineStart(session())).toEqual({ accounts: ['b'], by: 'b' })
  })

  it('the one signed in there in its own folder, where the machine\'s own sign-in holds no credentials', async () => {
    tokens = {}
    expect(await machineStart(session())).toEqual({ accounts: ['a'], by: 'a' })
    read = { own: own({ credentials: false }) }
    expect(await machineStart(session())).toEqual({ accounts: ['a'], by: 'a' })
  })

  it('the machine\'s own sign-in, as today, where it is in use and the one account is not ticked', async () => {
    tokens = {}
    read = { own: own() }
    expect(await machineStart(session())).toEqual({ accounts: ['a'] })
  })

  it('nor over a sign-in a Mac keeps in its keychain, nor before the machine was read', async () => {
    tokens = {}
    machine.kind = 'macos'
    read = { own: own({ credentials: false }) }
    expect(await machineStart(session())).toEqual({ accounts: ['a'] })
    machine.kind = 'linux'
    read = { ok: false }
    expect(await machineStart(session())).toEqual({ accounts: ['a'] })
  })

  it('nor the one that is the machine\'s own sign-in, unticked', async () => {
    tokens = {}
    there = [{ profileId: 'a', state: 'machine-own' }]
    read = { own: own() }
    expect(await machineStart(session())).toEqual({ accounts: ['a'] })
  })

  it('with two or more the question is asked: none is picked', async () => {
    expect((await machineStart(session())).by).toBeUndefined()
  })
})
