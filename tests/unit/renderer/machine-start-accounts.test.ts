// @vitest-environment jsdom
// 2.1.3-beta.44: a new tab on a machine asks which account, among those signed in there or ticked there for a setup token.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'

composeRendererProviders()

const machine = { did: '0123456789abcdef0123456789abcdef', target: 'dev@box:22' }
const hosts: any = { machines: [machine], byProvider: {} }
let there: Array<{ profileId: string; state: string }> = []
let tokens: Record<string, { machines: string[]; until: number }> = {}
let profiles: any[] = []

vi.mock('../../../src/renderer/stores/hostAccountsStore', () => ({
  useHostAccountsStore: { getState: () => hosts },
  hostAccountsOf: () => ({ accounts: there }),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: { getState: () => ({ profiles }) } }))
vi.mock('../../../src/renderer/components/accounts/accountsApi', () => ({
  setupTokenBridge: () => ({ state: async () => ({ accounts: tokens }) }),
}))

const { machineStartAccounts } = await import('../../../src/renderer/utils/machineStart')

const session = (over: Record<string, unknown> = {}): any => ({ id: 's1', sshConfig: { host: 'box', port: 22, username: 'dev' }, ...over })
const later = Date.now() + 86_400_000

beforeEach(() => {
  profiles = ['a', 'b', 'c', 'd', 'off'].map((id) => ({ id, name: id, active: id !== 'off' }))
  there = [{ profileId: 'a', state: 'signed-in-here' }, { profileId: 'b', state: 'not-signed-in' }, { profileId: 'c', state: 'someone-else' }, { profileId: 'off', state: 'signed-in-here' }]
  tokens = { b: { machines: [machine.did], until: later }, c: { machines: [machine.did], until: later }, d: { machines: ['another'], until: later } }
})

describe('the accounts a new tab on a machine may start on', () => {
  it('those signed in there and those ticked there, in this computer\'s order; never one switched off or signed in there as another', async () => {
    expect(await machineStartAccounts(session())).toEqual(['a', 'b'])
  })

  it('a token past its date is not one', async () => {
    tokens = { b: { machines: [machine.did], until: Date.now() - 1 } }
    expect(await machineStartAccounts(session())).toEqual(['a'])
  })

  it('none for a tab on this computer, on a machine the app does not keep, or of a program whose accounts sign in by registry', async () => {
    expect(await machineStartAccounts(session({ sshConfig: undefined }))).toEqual([])
    expect(await machineStartAccounts(session({ sshConfig: { host: 'elsewhere', port: 22, username: 'dev' } }))).toEqual([])
    expect(await machineStartAccounts(session({ provider: 'codex' }))).toEqual([])
  })
})
