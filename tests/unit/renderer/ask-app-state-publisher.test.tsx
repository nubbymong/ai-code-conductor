// @vitest-environment jsdom
// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the window's
// side of the app_state tool.
//  - buildAskAppState (renderer/lib/askAppState.ts): the machines from the
//    Services overlay's helper cards and the Machines page's list, the tabs
//    on each, and the Ask session's own Switch Account list; names, figures
//    and words only.
//  - AskAppStatePublisher: hands main the state while Ask Conductor runs on
//    Claude Code on this computer, and reads and sends nothing otherwise. Its
//    helper cards are the ones the title bar's Services cap computed (no
//    second run of its reads), and its accounts' figures are read again each
//    minute (main's last known ones alone: the list's own reload, not a
//    second opening of its other reads).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { HelperCardModel } from '../../../src/renderer/components/services/servicesModel'
import type { SwitchRow } from '../../../src/renderer/components/switch-account/model'
import type { RemoteMachineView } from '../../../src/shared/remote-machines'
import type { Session } from '../../../src/renderer/stores/sessionStore'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({ cards: [] as unknown[], rows: [] as unknown[], helperReads: 0, listReads: 0, knownReloads: 0 }))
vi.mock('../../../src/renderer/components/services/useHelperCards', () => ({
  useHelperCards: () => { h.helperReads++; return h.cards },
}))
// As the real list (switch-list-reload-known.test.tsx holds that one): its
// reads run once per mount (what main knew then), and reloadKnown reads
// main's figures again.
vi.mock('../../../src/renderer/components/switch-account/useSwitchList', async () => {
  const { useState, useCallback } = await import('react')
  return {
    useSwitchList: (s: unknown) => {
      const [rows, setRows] = useState(() => { h.listReads++; return h.rows })
      const reloadKnown = useCallback(() => { h.knownReloads++; setRows(h.rows) }, [])
      return s ? { rows, reloadKnown } : null
    },
  }
})

const { buildAskAppState, askHelperState, askMachineState } = await import('../../../src/renderer/lib/askAppState')
const { readAskAppState } = await import('../../../src/shared/ask-app-state')
const { AskAppStatePublisher, liveLocalAsk } = await import('../../../src/renderer/components/AskAppStatePublisher')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { useLatestHelperCards } = await import('../../../src/renderer/components/services/latestHelperCards')
const { PROVIDER_IDS } = await import('../../../src/shared/providers')
/** The second assistant, by its id (this file names no provider by its word). */
const OTHER = PROVIDER_IDS.find((p) => p !== 'claude')!

const card = (over: Partial<HelperCardModel>): HelperCardModel => ({
  key: 'this-computer', name: 'This computer', kind: 'windows', remote: false, state: { tone: 'ok', word: 'healthy' },
  system: 'Windows 11 \u00b7 x86-64 \u00b7 helper 0.3.0', sessions: 0, report: null, unreported: 0, running: true, reachable: true,
  reason: null, action: null, lead: null, dim: false, ...over,
} as HelperCardModel)

const view = (over: Partial<RemoteMachineView>): RemoteMachineView => ({
  kind: 'linux', os: 'Ubuntu', arch: 'x86-64', reachable: true, did: 'did-1', label: 'build-box', name: 'build-box', target: 'me@10.1.2.3',
  checked: true, lastCheck: { at: 1, ok: true }, helperVersion: '0.2.9', claudeVersion: '2.1.338', inUse: 1, ...over,
} as RemoteMachineView)

const row = (over: Partial<SwitchRow>): SwitchRow => ({
  key: 'claude:p1', id: 'p1', providerId: 'claude', source: 'profile', name: 'work', role: null, colourKey: null,
  used: 20, approx: false, band: 'green', usedTitle: '', hours: 100, hoursTitle: '', signInProblem: null,
  current: false, inUse: true, ready: true, action: 'switch', order: 0, ...over,
} as SwitchRow)

const tab = (over: Partial<Session>): Session => ({
  id: 't1', label: 'App Dev', workingDirectory: 'C:/Users/me/secret-project', model: 'opus', color: '#fff', status: 'idle', createdAt: 0, sessionType: 'local', ...over,
} as Session)

describe('buildAskAppState', () => {
  const input = () => ({
    app: '2.1.3-beta.34',
    now: 5,
    cards: [
      card({}),
      card({ key: 'did-1', name: 'build-box', remote: true, state: { tone: 'needs', word: 'needs check' }, system: 'Ubuntu \u00b7 x86-64 \u00b7 helper 0.2.9' }),
      card({ key: 'did-2', name: 'gone-box', remote: true, reachable: false, state: { tone: 'needs', word: 'unreachable' }, system: 'macOS' }),
    ],
    machines: [view({}), view({ did: 'did-2', label: 'gone-box', reachable: false, claudeVersion: undefined, target: 'me@10.9.9.9' })],
    sessions: [
      tab({ id: 'a', label: 'App Dev', status: 'working' }),
      tab({ id: 'b', label: 'x', customName: 'Docs', needsAttention: true }),
      tab({ id: 'c', label: 'Remote job', sessionType: 'ssh', sshConfig: { host: '10.1.2.3', port: 22, username: 'me' } as Session['sshConfig'], remoteDid: 'did-1' }),
      tab({ id: 'ask', kind: 'ask', label: 'Ask Conductor', status: 'working' }),
      tab({ id: 'shell', label: 'Terminal', shellOnly: true }),
      tab({ id: 'ended', label: 'Ended', ptyExited: true }),
    ],
    accounts: [row({}), row({ key: 'claude:p2', id: 'p2', name: 'spare', used: 95, band: 'red', hours: 4, inUse: false }), row({ key: 'claude:p3', id: 'p3', name: 'new', used: null, band: 'none', hours: null, inUse: false })],
    running: { 'claude:p1': ['App Dev', 'Docs'] },
  })

  it('the machines, their helpers and the agent tabs on each (not Ask itself, a terminal or an ended tab)', () => {
    const s = buildAskAppState(input())
    expect(s.machines).toEqual([
      { name: 'This computer', here: true, state: 'ready', helper: 'healthy', helperVersion: '0.3.0', claudeCode: null, sessions: [{ name: 'App Dev', state: 'working' }, { name: 'Docs', state: 'needs-you' }] },
      { name: 'build-box', here: false, state: 'reachable', helper: 'needs-check', helperVersion: '0.2.9', claudeCode: '2.1.338', sessions: [{ name: 'Remote job', state: 'idle' }] },
      { name: 'gone-box', here: false, state: 'not-reachable', helper: 'needs-check', helperVersion: null, claudeCode: null, sessions: [] },
    ])
  })

  it('the accounts as the Switch Account list figures them, with the first tab on each', () => {
    expect(buildAskAppState(input()).accounts).toEqual([
      { name: 'work', weekly: 20, band: 'green', resetsInHours: 100, inUse: true, session: 'App Dev' },
      { name: 'spare', weekly: 95, band: 'red', resetsInHours: 4, inUse: false, session: null },
      { name: 'new', weekly: null, band: 'none', resetsInHours: null, inUse: false, session: null },
    ])
  })

  it('no path, address, id or e-mail: what main keeps is what was built', () => {
    const s = buildAskAppState(input())
    const text = JSON.stringify(s)
    for (const leak of ['10.1.2.3', '10.9.9.9', 'did-1', 'did-2', 'secret-project', 'C:/Users', 'p1', 'p2']) expect(text, leak).not.toContain(leak)
    expect(readAskAppState(JSON.parse(text))).toEqual(s)
  })

  it('the helper and machine words', () => {
    expect(askHelperState(card({ state: { tone: 'busy', word: 'starting' } }))).toBe('none')
    expect(askHelperState(card({ state: { tone: 'off', word: 'off' } }))).toBe('none')
    expect(askMachineState(card({ remote: true }), view({ checked: false }))).toBe('needs-check')
    expect(askMachineState(card({ remote: true, reachable: false }), undefined)).toBe('not-reachable')
  })
})

describe('AskAppStatePublisher', () => {
  let container: HTMLDivElement
  let root: Root
  const publishState = vi.fn(async () => true)
  beforeEach(() => {
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    publishState.mockClear()
    h.cards = [card({})]
    h.rows = [row({})]
    h.helperReads = 0
    h.listReads = 0
    h.knownReloads = 0
    useLatestHelperCards.setState({ cards: h.cards as HelperCardModel[] })
    ;(globalThis as any).window.electronAPI = { askConductor: { publishState } }
    useHostAccountsStore.setState({ machines: [] })
  })
  afterEach(() => {
    act(() => { root.unmount() })
    container.remove()
    useSessionStore.setState({ sessions: [] })
    vi.useRealTimers()
  })
  const mount = async () => { await act(async () => { root.render(<AskAppStatePublisher />) }) }

  it('the session it is for: Ask Conductor on this computer, running (main\'s mark decides which assistant reads it)', () => {
    expect(liveLocalAsk([tab({ id: 'ask', kind: 'ask', provider: 'claude' })])?.id).toBe('ask')
    expect(liveLocalAsk([tab({ id: 'ask', kind: 'ask' })])?.id).toBe('ask')
    expect(liveLocalAsk([tab({ id: 'ask', kind: 'ask', provider: OTHER })])?.id).toBe('ask')
    expect(liveLocalAsk([tab({ id: 'ask', kind: 'ask', ptyExited: true })])).toBeUndefined()
    expect(liveLocalAsk([tab({ id: 'ask', kind: 'ask', sshConfig: { host: 'h', port: 22, username: 'u' } as Session['sshConfig'] })])).toBeUndefined()
    expect(liveLocalAsk([tab({ id: 'p', provider: 'claude' })])).toBeUndefined()
  })

  it('no Ask Conductor running: nothing read, nothing sent', async () => {
    useSessionStore.setState({ sessions: [tab({ id: 'p' })] })
    await mount()
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(publishState).not.toHaveBeenCalled()
    expect(h.helperReads).toBe(0)
    expect(h.listReads).toBe(0)
    expect(h.knownReloads).toBe(0)
  })

  it('while it runs: sent once at once, again on a change, and on the beat with none', async () => {
    useSessionStore.setState({ sessions: [tab({ id: 'ask', kind: 'ask', label: 'Ask Conductor' }), tab({ id: 'p', label: 'App Dev' })] })
    await mount()
    expect(publishState).toHaveBeenCalledTimes(1)
    const first = (publishState.mock.calls[0] as unknown[])[0] as { v: number; machines: Array<{ sessions: unknown[] }>; accounts: unknown[] }
    expect(first.v).toBe(1)
    expect(first.machines[0].sessions).toEqual([{ name: 'App Dev', state: 'idle' }])
    expect(first.accounts).toHaveLength(1)
    // A tab starts working: sent again.
    await act(async () => { useSessionStore.setState({ sessions: [tab({ id: 'ask', kind: 'ask', label: 'Ask Conductor' }), tab({ id: 'p', label: 'App Dev', status: 'working' })] }) })
    expect(publishState).toHaveBeenCalledTimes(2)
    // Nothing changes: the beat keeps main's copy live.
    await act(async () => { vi.advanceTimersByTime(20_000) })
    expect(publishState).toHaveBeenCalledTimes(3)
  })

  it('the helper cards are the ones the Services cap computed: none of its reads run again here', async () => {
    useSessionStore.setState({ sessions: [tab({ id: 'ask', kind: 'ask', label: 'Ask Conductor' })] })
    await mount()
    await act(async () => { vi.advanceTimersByTime(130_000) })
    expect(h.helperReads).toBe(0)
    const last = () => (publishState.mock.calls.at(-1) as unknown[])[0] as { machines: Array<{ name: string; helper: string }> }
    expect(last().machines.map((m) => m.name)).toEqual(['This computer'])
    // The cap computes new cards: they are handed on.
    await act(async () => { useLatestHelperCards.setState({ cards: [card({}), card({ key: 'did-1', name: 'build-box', remote: true, state: { tone: 'needs', word: 'needs check' } })] }) })
    expect(last().machines.map((m) => `${m.name} ${m.helper}`)).toEqual(['This computer healthy', 'build-box needs-check'])
  })

  it('the accounts\' figures are read again each minute, by the list\'s own reload and not a second opening: a share main learns after Ask Conductor started is handed on', async () => {
    useSessionStore.setState({ sessions: [tab({ id: 'ask', kind: 'ask', label: 'Ask Conductor' })] })
    await mount()
    const weekly = () => ((publishState.mock.calls.at(-1) as unknown[])[0] as { accounts: Array<{ weekly: number | null }> }).accounts.map((a) => a.weekly)
    expect(weekly()).toEqual([20])
    h.rows = [row({ used: 80, band: 'amber' })]
    await act(async () => { vi.advanceTimersByTime(59_000) })
    expect(weekly()).toEqual([20])
    expect(h.knownReloads).toBe(0)
    await act(async () => { vi.advanceTimersByTime(1_000) })
    expect(weekly()).toEqual([80])
    expect(h.knownReloads).toBe(1)
    // The list opened once: the beat is not a second opening of its reads.
    expect(h.listReads).toBe(1)
    h.rows = [row({ used: 95, band: 'red' })]
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(weekly()).toEqual([95])
    expect(h.knownReloads).toBe(2)
    expect(h.listReads).toBe(1)
  })

  it('the Ask tab ends: nothing more is sent', async () => {
    useSessionStore.setState({ sessions: [tab({ id: 'ask', kind: 'ask' })] })
    await mount()
    expect(publishState).toHaveBeenCalledTimes(1)
    await act(async () => { useSessionStore.setState({ sessions: [tab({ id: 'ask', kind: 'ask', ptyExited: true })] }) })
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(publishState).toHaveBeenCalledTimes(1)
  })
})
