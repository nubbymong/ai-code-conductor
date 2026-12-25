// @vitest-environment jsdom
// Restart in a session card's menu: every kind of tab, the warning at the card,
// the tab on show left as it is, and the refusals. The strip's own Restart is
// not refused where nothing runs.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { default: Sidebar } = await import('../../../src/renderer/components/Sidebar')
const { RestartControl } = await import('../../../src/renderer/components/RestartControl')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { useRestartFlowStore } = await import('../../../src/renderer/stores/restartFlowStore')
const { useTabLinkStore } = await import('../../../src/renderer/stores/tabLinkStore')
const { useActiveStore } = await import('../../../src/renderer/stores/activeStore')
const { markSpawned, clearSpawned } = await import('../../../src/renderer/ptyTracker')
import type { Session } from '../../../src/renderer/stores/sessionStore'

let roots: Array<{ root: Root; host: HTMLDivElement }> = []
const kill = vi.fn()
/** Main's door that ends a session's program on its machine, ahead of the Restart. */
const restartProgram = vi.fn(async () => ({ ok: true }))

async function settle(times = 8): Promise<void> {
  for (let i = 0; i < times; i++) await act(async () => { await Promise.resolve() })
}
async function draw(ui: React.ReactElement): Promise<{ root: Root; host: HTMLDivElement }> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => { root.render(ui) })
  await settle()
  roots.push({ root, host })
  return { root, host }
}
async function press(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('nothing to press')
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  await settle()
}
async function rightClick(el: Element | null | undefined): Promise<void> {
  if (!el) throw new Error('nothing to right-click')
  await act(async () => { (el as HTMLElement).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })) })
  await settle()
}
const byTest = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const all = (id: string) => document.querySelectorAll(`[data-testid="${id}"]`)
const card = (id: string) => document.querySelector<HTMLElement>(`button.session-card[data-session-id="${id}"]`)

const tab = (id: string, over: Partial<Session> = {}): Session =>
  ({ id, label: `Tab ${id}`, workingDirectory: '/x', model: 'opus', color: '#89b4fa', status: 'idle', createdAt: 1, sessionType: 'local', provider: 'claude', ...over } as Session)

/** The sidebar on its Running tab, the first session on show, each given one running. */
async function panel(sessions: Session[]): Promise<{ root: Root; host: HTMLDivElement }> {
  useConfigStore.setState({ groups: [], configs: [] } as never)
  useSessionStore.setState({ sessions, activeSessionId: sessions[0].id } as never)
  useSettingsStore.setState((st: any) => ({ isLoaded: true, settings: { ...st.settings, sidebarCompact: false, claudeEnabled: true } }) as never)
  for (const s of sessions) if (!s.ptyExited && !s.neverStarted) markSpawned(s.id)
  const drawn = await draw(<Sidebar currentView="sessions" onViewChange={() => {}} />)
  await press(byTest('panel-tab-running'))
  return drawn
}
async function openFromCard(id: string): Promise<void> {
  await rightClick(card(id))
  await press(byTest('session-ctx-restart'))
}

beforeEach(() => {
  kill.mockClear()
  restartProgram.mockClear()
  ;(window as any).electronAPI = { update: { check: () => Promise.resolve(false), onAvailable: () => () => {}, getVersion: () => Promise.resolve('') }, pty: { kill, write: vi.fn() }, machines: { remote: { restartProgram, list: async () => [], accounts: async () => ({}) } } }
  useRestartFlowStore.setState({ warning: {}, told: {}, updating: {}, ending: {} })
  useTabLinkStore.setState({ links: {} } as never)
  useActiveStore.setState({ activeIds: new Set(), subflowIds: new Set() } as never)
})
afterEach(async () => {
  for (const { root, host } of roots) { await act(async () => { root.unmount() }); host.remove() }
  roots = []
  for (const id of ['s1', 's2', 's3']) clearSpawned(id)
})

const KINDS: Array<[string, Partial<Session>]> = [
  ['Claude Code', { provider: 'claude' }],
  ['Codex', { provider: 'codex' }],
  ['a plain terminal', { shellOnly: true }],
  // Through the session helper, the road a session on another machine takes.
  ['a session on another machine', { sessionType: 'ssh', remoteVia: 'helper', remoteDid: 'd'.repeat(32), sshConfig: { host: 'far-box', port: 22, username: 'u', remotePath: '/r', detachable: true } as never }],
]

describe('Restart in a session card\'s menu', () => {
  it.each(KINDS)('%s: opens the warning at its card, the tab on show stays, and Restart restarts that tab', async (_name, over) => {
    await panel([tab('s1'), tab('s2', over)])
    await openFromCard('s2')
    expect(all('restart-warning')).toHaveLength(1)
    expect(useSessionStore.getState().activeSessionId).toBe('s1')
    await press(byTest('restart-warning-restart'))
    expect(kill).toHaveBeenCalledWith('s2', 'restart')
    const after = useSessionStore.getState().sessions.find((s) => s.id === 's2')!
    if (over.remoteVia === 'helper') {
      // Its program is ended on its machine first, and its own view starts again where it is (its partner terminal runs on).
      expect(restartProgram).toHaveBeenCalledWith('s2')
      expect(after.sessionGeneration).toBe(1)
    } else {
      expect(restartProgram).not.toHaveBeenCalled()
      expect(after.createdAt).not.toBe(1)
    }
    expect(useSessionStore.getState().activeSessionId).toBe('s1')
    expect(byTest('restart-warning')).toBeNull()
  })

  it('one card warning at a time: another card\'s takes its place', async () => {
    await panel([tab('s1'), tab('s2'), tab('s3')])
    await openFromCard('s2')
    await act(async () => { useRestartFlowStore.getState().openWarning('s3', { at: 'card' }) })
    await settle()
    expect(all('restart-warning')).toHaveLength(1)
    expect(Object.keys(useRestartFlowStore.getState().warning)).toEqual(['s3'])
  })

  it('goes with its card when only the card goes: the panel on its Saved tab', async () => {
    await panel([tab('s1'), tab('s2')])
    await openFromCard('s2')
    await press(byTest('panel-tab-saved'))
    await settle()
    expect(card('s2')).toBeNull()
    expect(useSessionStore.getState().getSession('s2')).toBeDefined()
    expect(byTest('restart-warning')).toBeNull()
    expect(useRestartFlowStore.getState().warning.s2).toBeUndefined()
  })

  it.each([
    ['its process ended', { ptyExited: true }],
    ['it was never started', { neverStarted: true }],
  ] as Array<[string, Partial<Session>]>)('refused with Nothing is running when %s; the strip\'s own Restart still starts it', async (_name, over) => {
    await panel([tab('s1'), tab('s2', over)])
    await rightClick(card('s2'))
    expect(byTest('session-ctx-restart')!.getAttribute('aria-disabled')).toBe('true')
    expect(byTest('session-ctx-restart-why')!.textContent).toBe('Nothing is running')
    await press(byTest('session-ctx-restart'))
    expect(byTest('restart-warning')).toBeNull()

    const s2 = useSessionStore.getState().sessions.find((s) => s.id === 's2')!
    await draw(<RestartControl session={s2} viaHelper={false} pillClass="pill" />)
    await press(byTest('strip-restart'))
    await press(byTest('restart-warning-restart'))
    expect(kill).toHaveBeenCalledWith('s2', 'restart')
  })

  it('a tab whose terminal has not started is nothing running', async () => {
    await panel([tab('s1'), tab('s2')])
    clearSpawned('s2')
    await rightClick(card('s2'))
    expect(byTest('session-ctx-restart-why')!.textContent).toBe('Nothing is running')
  })

  it('held while a restart is under way or the tab has no link', async () => {
    await panel([tab('s1'), tab('s2')])
    await act(async () => { useTabLinkStore.setState({ links: { s2: 'restarting' } } as never) })
    await rightClick(card('s2'))
    expect(byTest('session-ctx-restart')!.getAttribute('aria-disabled')).toBe('true')
    await press(byTest('session-ctx-restart'))
    expect(byTest('restart-warning')).toBeNull()
  })

  it('a working session not on show: the warning says so, is focused on Tell and reads danger', async () => {
    await panel([tab('s1'), tab('s2')])
    await act(async () => { useActiveStore.setState({ activeIds: new Set(['s2']) } as never) })
    await openFromCard('s2')
    expect(byTest('restart-chip-state')!.textContent).toBe('working')
    expect(document.activeElement).toBe(byTest('restart-warning-tell'))
    expect(byTest('restart-warning-restart')!.hasAttribute('data-danger')).toBe(true)
  })

  it('one warning, drawn by the card and never by the strip\'s control of that tab as well', async () => {
    await panel([tab('s1'), tab('s2')])
    const s2 = useSessionStore.getState().sessions.find((s) => s.id === 's2')!
    await draw(<RestartControl session={s2} viaHelper={false} pillClass="pill" />)
    await openFromCard('s2')
    expect(all('restart-warning')).toHaveLength(1)
    expect(byTest('strip-restart')!.getAttribute('aria-expanded')).toBeNull()
  })

  it('Cancel closes it and gives the keyboard back to the card', async () => {
    await panel([tab('s1'), tab('s2')])
    await openFromCard('s2')
    await press(byTest('restart-warning-cancel'))
    expect(byTest('restart-warning')).toBeNull()
    expect(document.activeElement).toBe(card('s2'))
    expect(kill).not.toHaveBeenCalled()
  })

  it('closes with its card: the session closed, or the panel folded to its rail', async () => {
    const { root } = await panel([tab('s1'), tab('s2')])
    await openFromCard('s2')
    await act(async () => { useSessionStore.getState().removeSession('s2') })
    await settle()
    expect(byTest('restart-warning')).toBeNull()
    expect(useRestartFlowStore.getState().warning.s2).toBeUndefined()

    await act(async () => { useSessionStore.setState({ sessions: [tab('s1'), tab('s2')] } as never) })
    markSpawned('s2')
    await settle()
    await openFromCard('s2')
    expect(byTest('restart-warning')).not.toBeNull()
    await act(async () => { root.render(<Sidebar currentView="sessions" onViewChange={() => {}} collapsed />) })
    await settle()
    expect(byTest('restart-warning')).toBeNull()
    expect(useRestartFlowStore.getState().warning.s2).toBeUndefined()
  })
})
