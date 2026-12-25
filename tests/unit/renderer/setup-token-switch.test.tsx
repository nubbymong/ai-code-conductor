// @vitest-environment jsdom
// 2.1.3-beta.44: Switch account on a tab through the session helper, to an account ticked there for a setup token a start would
// take: a press in the list, and a restart on it, a kept session ended first. Made-up names only.
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { composeRendererProviders } = await import('../../../src/renderer/providers')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { resetHostAccountsStore, useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { switchHelperTabAccount } = await import('../../../src/renderer/utils/helperSwitch')
const { forgetSwitchListReads, useSwitchList } = await import('../../../src/renderer/components/switch-account/useSwitchList')

composeRendererProviders()

const DID = 'd'.repeat(32)
const MACHINE = { did: DID, label: 'build', name: 'build-box (dev@build-box:22)', target: 'dev@build-box:22', checked: true, helperVersion: '0.1.0', kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, inUse: 0 }
const facts = { identity: 'jane@work.example', plan: null, tier: null, expiresAt: 1, credentials: true }

let calls: string[] = []
let tokenState = 'ok'
let ticks: string[] = [DID]
let container: HTMLDivElement
let root: Root
let rows: Array<{ id: string; action: string }> = []

const tab = (over: Record<string, unknown> = {}): any => ({ id: 's-1', label: 'api', sessionType: 'ssh', provider: 'claude', profileId: 'w', sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~' }, ...over })
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve() }) }
function List({ session }: { session: unknown }) {
  rows = useSwitchList(session as never)?.rows ?? []
  return null
}
const open = async (session: unknown) => {
  useSessionStore.setState({ sessions: [session as never], activeSessionId: null })
  await act(async () => { root.render(<List session={session} />) })
  await settle()
}
const restart = () => vi.fn((over?: unknown) => { calls.push(`restart ${JSON.stringify(over)}`); return true })

beforeEach(() => {
  calls = []
  tokenState = 'ok'
  ticks = [DID]
  rows = []
  forgetSwitchListReads()
  resetHostAccountsStore()
  useHostAccountsStore.setState({ machines: [MACHINE as never] })
  useHostAccountsStore.getState().setAccounts({ machines: [{ did: DID, readAt: 1, ok: true, own: null, others: [], accounts: [
    { profileId: 'w', state: 'signed-in-here', facts, folder: true }, { profileId: 'p', state: 'not-signed-in', facts: null, folder: false },
  ] }] })
  useAccountProfilesStore.setState({ profiles: [{ id: 'w', name: 'work', accountEmail: 'jane@work.example', active: true, isPrimary: true }, { id: 'p', name: 'home', accountEmail: 'sam@home.example', active: true }] as never })
  ;(window as any).electronAPI = {
    session: { save: vi.fn(async () => ({ ok: true })) },
    accounts: { setupToken: { state: async () => ({ making: null, keyStore: 'own', supported: ['w', 'p'], accounts: { p: { made: 1, until: Date.now() + 86_400_000, check: 'ok', machines: ticks, stands: tokenState } } }) } },
    machines: { remote: { endTab: vi.fn(async () => { calls.push('end'); return { ok: true } }) } },
  }
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('Switch account to an account ticked for this machine', () => {
  it('is a press in the list, and the tab starts on it', async () => {
    const session = tab()
    await open(session)
    expect(rows.find((r) => r.id === 'p')?.action).toBe('switch')
    expect(switchHelperTabAccount(session, 'p', restart())).toBe('switching')
    await settle()
    expect(calls).toEqual(['restart {"profileId":"p","carryConversation":true}'])
  })

  it('ends a kept session first, as for any account', async () => {
    const session = tab({ remoteVia: 'helper', remoteDid: DID })
    await open(session)
    expect(switchHelperTabAccount(session, 'p', restart())).toBe('switching')
    await settle()
    expect(calls).toEqual(['end', 'restart {"profileId":"p","carryConversation":true}'])
  })

  it.each([
    ['a token past its date', () => { tokenState = 'ended' }, {}],
    ['a machine that is not ticked', () => { ticks = [] }, {}],
    ['a config whose own command runs first', () => {}, { sshConfig: { host: 'build-box', port: 22, username: 'dev', remotePath: '~', postCommand: 'cd /srv' } }],
  ])('stays Sign in for %s', async (_why, arrange, over) => {
    arrange()
    const session = tab(over)
    await open(session)
    expect(rows.find((r) => r.id === 'p')?.action).toBe('sign-in')
    expect(switchHelperTabAccount(session, 'p', restart())).toBe('notice')
    expect(calls).toEqual([])
  })
})
