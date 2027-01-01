// @vitest-environment jsdom
//
// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the Switch
// Account list of a tab can read main's last known figures again while it is
// kept open (useSwitchList reloadKnown), for the Ask Conductor publisher's
// minute beat. It reads accountUsage.lastKnown alone: the list's other three
// reads (the sign-ins, the app's record of its sessions, the sessions the
// helper holds) ran once, when it opened, and a beat does not repeat them.
//
// PURE: the real hook over the real stores; a fake window.electronAPI answers
// the reads; nothing spawns.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { Session } from '../../../src/renderer/stores/sessionStore'
import type { SwitchList } from '../../../src/renderer/components/switch-account/useSwitchList'
import '../../helpers/window-providers'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { NOW, HOUR, MIN, ownerSeed, pid, weekly } = await import('./fixtures/accounts-page-seeds')
const { useSwitchList, forgetSwitchListReads } = await import('../../../src/renderer/components/switch-account/useSwitchList')
const { forgetAccountsKeptSessions } = await import('../../../src/renderer/components/accounts/useAccountSessions')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const SEED = ownerSeed()
const W = pid('w0rk')
const tab: Session = {
  id: 'sess-1', label: 'web-app', workingDirectory: 'C:/work', model: '', color: '#89B4FA',
  status: 'idle', createdAt: 1_000_000, sessionType: 'local', provider: 'claude', profileId: W,
}

let lastKnown: unknown[]
const door = {
  authInfo: vi.fn(async () => Object.values(SEED.profiles.auth)),
  lastKnown: vi.fn(async () => lastKnown),
  record: vi.fn(async () => []),
  status: vi.fn(async () => ({ sessions: [] })),
}
const withShare = (percent: number) => Object.values(SEED.profiles.usage).map((u) => (
  (u as { profileId: string }).profileId === W
    ? { ...(u as object), status: 'ok', detail: undefined, buckets: [weekly(percent, NOW + 40 * HOUR)], fetchedAt: NOW - MIN }
    : u))

let seen: SwitchList | null = null
function Probe() {
  seen = useSwitchList(tab)
  return null
}
const shareOf = () => seen?.rows.find((r) => r.id === W)?.used
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve() })
}

let container: HTMLDivElement
let root: Root
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  forgetSwitchListReads()
  forgetAccountsKeptSessions()
  resetHostAccountsStore()
  for (const f of Object.values(door)) f.mockClear()
  lastKnown = withShare(20)
  ;(window as any).electronAPI = {
    accountProfiles: { authInfo: door.authInfo, list: vi.fn(async () => SEED.profiles.list) },
    accountUsage: { lastKnown: door.lastKnown, fetchOne: vi.fn(async () => null) },
    accounts: { usageHistory: vi.fn(async () => []), setThrowaway: vi.fn(async () => ({ ok: true })), sessions: door.record },
    machines: { status: door.status, remote: { state: vi.fn(async () => ({ available: true, machines: [] })), sessions: vi.fn(async () => ({ machines: [] })) } },
  }
  useAccountProfilesStore.setState({ profiles: SEED.profiles.list })
  useProviderAccountsStore.setState({ snapshot: SEED.accounts, loaded: true } as never)
  useSessionStore.setState({ sessions: [tab], activeSessionId: tab.id })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => { root.render(<Probe />) })
  await settle()
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  seen = null
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useProviderAccountsStore.setState({ snapshot: null, loaded: false } as never)
  vi.useRealTimers()
  delete (window as any).electronAPI
})

describe('useSwitchList: reloadKnown', () => {
  it('opened once: the four reads each ran once, and the account\'s share is main\'s figure then', () => {
    expect(door.authInfo).toHaveBeenCalledTimes(1)
    expect(door.lastKnown).toHaveBeenCalledTimes(1)
    expect(door.record).toHaveBeenCalledTimes(1)
    expect(door.status).toHaveBeenCalledTimes(1)
    expect(shareOf()).toBe(20)
  })

  it('a share main learned since is drawn after it, from accountUsage.lastKnown alone', async () => {
    lastKnown = withShare(80)
    await act(async () => { seen!.reloadKnown() })
    await settle()
    expect(shareOf()).toBe(80)
    expect(door.lastKnown).toHaveBeenCalledTimes(2)
    // None of the list's other reads ran again.
    expect(door.authInfo).toHaveBeenCalledTimes(1)
    expect(door.record).toHaveBeenCalledTimes(1)
    expect(door.status).toHaveBeenCalledTimes(1)
  })

  it('a read that fails or answers nothing keeps the figures it had', async () => {
    door.lastKnown.mockRejectedValueOnce(new Error('main is busy'))
    await act(async () => { seen!.reloadKnown() })
    await settle()
    expect(shareOf()).toBe(20)
    door.lastKnown.mockResolvedValueOnce(null as never)
    await act(async () => { seen!.reloadKnown() })
    await settle()
    expect(shareOf()).toBe(20)
  })
})
