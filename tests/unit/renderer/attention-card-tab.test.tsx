// @vitest-environment jsdom
/**
 * P3.16a (U4): the attention state of a sidebar card and of a tab.
 *
 * The pulse overlay is the session's identity colour painted under the text, so
 * the text colours drawn over it decide whether the card and the tab stay
 * readable. The contrast numbers are pinned in token-contrast.test.ts and the
 * animation's own values in inject-attention-styles.test.ts; this file pins what
 * the markup gives them to work with: the card carries data-attention (the
 * stylesheet's muted-text rule keys on it) exactly while its overlay is drawn.
 * The tab (mockup v7) says it with lane L19's needs-you mark
 * and light, and its name is the primary text colour while it does.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settingsState: any = { settings: { accountAliases: {}, accountColourOverrides: {} } }
const profilesState: any = { profiles: [] }

vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))
vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel(profilesState),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore }
})

const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useSleepStore } = await import('../../../src/renderer/stores/sleepStore')
import type { Session } from '../../../src/renderer/stores/sessionStore'

const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 's1', label: 'API Refactor', workingDirectory: '/x', model: 'opus',
    color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local',
    contextPercent: 47, ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  useSleepStore.setState({ silentSince: {}, attentionDismissedAt: {}, graceTick: 0 })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('the attention card (P3.16a, U4)', () => {
  const baseProps = {
    isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
    renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
    onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
  }
  const render = (session: Session, props: Record<string, unknown> = {}) =>
    act(() => { root.render(createElement(SessionRow, { session, ...baseProps, ...props } as never)) })
  const card = () => container.querySelector('button.session-card') as HTMLElement
  const overlay = () => card().querySelector('.attention-pulse-bg')

  it('carries data-attention while its overlay is drawn, so the muted-text rule applies', () => {
    render(makeSession({ status: 'working' }), { needsAttention: true })
    expect(overlay()).not.toBeNull()
    expect(card().getAttribute('data-attention')).toBe('true')
  })

  it('a quiet card has neither', () => {
    render(makeSession({ status: 'working' }))
    expect(overlay()).toBeNull()
    expect(card().hasAttribute('data-attention')).toBe(false)
  })

  it('a stopped session that also needs attention shows the error state, with no overlay and no attribute', () => {
    render(makeSession({ status: 'error' }), { needsAttention: true })
    expect(overlay()).toBeNull()
    expect(card().hasAttribute('data-attention')).toBe(false)
  })
})

describe('the attention tab (P3.16a, U4)', () => {
  const tabs = () => [...container.querySelectorAll('[data-testid="session-tab"]')] as HTMLElement[]
  const tab = (label: string) => tabs().find((b) => b.getAttribute('aria-label') === label) as HTMLElement
  const render = (sessions: Session[], active: string) => {
    useSessionStore.setState({ sessions, activeSessionId: active, renamingSessionId: null })
    act(() => { root.render(createElement(TabBar, { activeView: 'sessions', openPageTabs: [], onActivateSession: () => {}, onActivatePage: () => {}, onClosePage: () => {} } as never)) })
  }

  it('an attention tab that is not the active one wears the needs-you mark and its light, and its name in the primary text colour', () => {
    render([makeSession({ id: 'a', label: 'Active one' }), makeSession({ id: 'b', label: 'Needs you', needsAttention: true })], 'a')
    const t = tab('Needs you')
    expect(t.getAttribute('data-attention')).toBe('true')
    // The approved tab (mockup v7): lane L19's mark and light,
    // one light only (the identity pulse it had before is gone).
    expect(t.querySelector('[data-testid="tab-needs-you-mark"]')).not.toBeNull()
    expect(t.querySelector('[data-testid="tab-needs-you-glow"]')).not.toBeNull()
    expect(t.querySelector('.attention-pulse-bg')).toBeNull()
    expect(t.getAttribute('aria-describedby')).toBe('tab-needs-you-b')
    const shell = t.closest('.tab') as HTMLElement
    expect(shell.getAttribute('data-state')).toBe('waiting')
    expect(CSS).toMatch(/\.tab:is\(\[data-state="waiting"\][^{]*\) \{ --name: var\(--text-primary\); \}/)
    expect(CSS).toMatch(/\.tab-nm \{[^}]*color: var\(--name\);/)
  })

  it('a quiet inactive tab keeps its muted label, and has no mark, light or attribute', () => {
    render([makeSession({ id: 'a', label: 'Active one' }), makeSession({ id: 'b', label: 'Quiet' })], 'a')
    const t = tab('Quiet')
    expect(t.querySelector('[data-testid="tab-needs-you-mark"]')).toBeNull()
    expect(t.querySelector('[data-testid="tab-needs-you-glow"]')).toBeNull()
    expect(t.hasAttribute('data-attention')).toBe(false)
    expect((t.closest('.tab') as HTMLElement).getAttribute('data-state')).toBe('idle')
    expect(CSS).toMatch(/\n\.tab \{[^}]*--name: var\(--card-name\);/)
  })

  it('the active tab shows no attention even when its session asks for it', () => {
    render([makeSession({ id: 'a', label: 'Active one', needsAttention: true })], 'a')
    const t = tab('Active one')
    expect(t.querySelector('[data-testid="tab-needs-you-mark"]')).toBeNull()
    expect(t.querySelector('[data-testid="tab-needs-you-glow"]')).toBeNull()
    expect(t.hasAttribute('data-attention')).toBe(false)
  })

  it('the active tab goes on wearing the mark of a question nobody has answered (#861), as its card does', () => {
    render([makeSession({ id: 'a', label: 'Active one', needsAttention: true, openQuestion: true })], 'a')
    const t = tab('Active one')
    expect(t.querySelector('[data-testid="tab-needs-you-mark"]')).not.toBeNull()
    expect(t.getAttribute('data-attention')).toBe('true')
    expect((t.closest('.tab') as HTMLElement).getAttribute('data-state')).toBe('waiting')
    // The light that draws the eye to another tab is not drawn on the open one.
    expect(t.querySelector('[data-testid="tab-needs-you-glow"]')).toBeNull()
  })

  it('an alert outranks needs you on a tab, as on its card: its mark, and no needs-you mark beside it', () => {
    render([makeSession({ id: 'a', label: 'Active one' }), makeSession({ id: 'b', label: 'Broken', status: 'error', needsAttention: true })], 'a')
    const t = tab('Broken')
    expect((t.closest('.tab') as HTMLElement).getAttribute('data-state')).toBe('error')
    const mark = t.querySelector('[data-testid="tab-alert-mark"]') as HTMLElement
    expect(mark.getAttribute('aria-label')).toBe('Error')
    expect(t.querySelector('[data-testid="tab-needs-you-mark"]')).toBeNull()
  })
})
