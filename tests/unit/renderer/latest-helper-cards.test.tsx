// @vitest-environment jsdom
// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the helper cards
// useHelperCards computes are kept as the latest (latestHelperCards.ts), so
// Ask Conductor's app state reads the cards the title bar's Services cap
// computed instead of running the same reads a second time beside it.
import { describe, it, expect, afterEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { useHelperCards } from '../../../src/renderer/components/services/useHelperCards'
import { keepRead, useLatestHelperCards } from '../../../src/renderer/components/services/latestHelperCards'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import type { HelperCardModel } from '../../../src/renderer/components/services/servicesModel'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let seen: HelperCardModel[] | null = null
function Cap({ open }: { open: boolean }) {
  seen = useHelperCards(open, undefined)
  return null
}

afterEach(() => {
  useLatestHelperCards.setState({ cards: null, last: new Map() })
  seen = null
})

describe('latestHelperCards', () => {
  it('holds what the Services cap\'s useHelperCards computed, the same cards', async () => {
    ;(globalThis as any).window.electronAPI = {}
    expect(useLatestHelperCards.getState().cards).toBeNull()
    const container = document.createElement('div')
    const root = createRoot(container)
    await act(async () => { root.render(<Cap open={false} />) })
    expect(seen).not.toBeNull()
    expect(useLatestHelperCards.getState().cards).toBe(seen)
    act(() => { root.unmount() })
  })

  // 2.1.3-beta.43 (#850): a helper's report read for the title bar, with Services shut, is kept for the page, and goes
  // with its machine.
  it('keeps the last report it read of each machine, until the machine is removed', async () => {
    const report = { id: 'box-1', holders: 1, answered: 1 }
    let machines = [{ did: 'box-1' }]
    ;(globalThis as any).window.electronAPI = {
      serviceHealth: { helpers: async () => ({ capturedAt: 5, since: 1, machines: [report] }) },
      machines: { status: async () => null, remote: { state: async () => ({ machines }) } },
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => { root.render(<Cap open />) })
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
    expect(useLatestHelperCards.getState().last?.get('box-1')).toMatchObject({ report })
    machines = []
    // Shutting the overlay reads all three at once.
    await act(async () => { root.render(<Cap open={false} />) })
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
    expect(useLatestHelperCards.getState().last?.has('box-1')).toBe(false)
    act(() => { root.unmount() })
  })

  // 2.1.3-beta.43 (#850): the title bar keeps reports by the page's rule. A machine here again, with no link and nothing
  // there, keeps none; one that needs the user keeps it, and so does one where a tab is still open, ended or not.
  it('keeps a read that has any figure, a session\'s alone or memory alone, and nothing of a read with none', () => {
    const none = { cpu: null, mem: null }
    keepRead('a-session', { machine: 'a-session', at: 1, helper: none, sessions: [{ session: 's', cpu: 1, mem: null }] })
    keepRead('memory', { machine: 'memory', at: 1, helper: { cpu: null, mem: 5 }, sessions: [] })
    keepRead('nothing', { machine: 'nothing', at: 1, helper: none, sessions: [{ session: 's', ...none }] })
    expect([...useLatestHelperCards.getState().last.keys()].sort()).toEqual(['a-session', 'memory'])
  })

  it('keeps nothing of a machine that is here again with nothing there', async () => {
    const report = (id: string) => ({ id, holders: 1, answered: 1 }) as never
    useLatestHelperCards.setState({ cards: null, last: new Map(['this-computer', 'box-idle', 'box-down', 'box-tab'].map((id) => [id, { report: report(id) }])) })
    const view = (did: string, over: object = {}) => ({ did, hostName: did, label: did, name: did, kind: 'linux', os: 'Linux', arch: 'x86-64', reachable: true, checked: true, inUse: 0, lastSeen: 1, target: `dev@${did}:22`, ...over })
    useSessionStore.setState({ sessions: [{ id: 'tab-done', label: 'Done', sessionType: 'ssh', ptyExited: true, remoteDid: 'box-tab', sshConfig: { host: 'box-tab', port: 22, username: 'dev' } }] as never })
    ;(globalThis as any).window.electronAPI = {
      serviceHealth: { helpers: async () => ({ capturedAt: 5, since: 1, machines: [] }) },
      machines: { status: async () => ({ helper: { state: 'ready' }, sessions: [] }), remote: { state: async () => ({ machines: [view('box-idle'), view('box-down', { reachable: false }), view('box-tab')] }) } },
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => { root.render(<Cap open />) })
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve() })
    expect([...useLatestHelperCards.getState().last.keys()].sort()).toEqual(['box-down', 'box-tab'])
    act(() => { root.unmount() })
    useSessionStore.setState({ sessions: [] })
  })
})
