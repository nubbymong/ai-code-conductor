// @vitest-environment jsdom
/**
 * planning #553 (2.1.3-beta.32, lane L19), recheck MINOR 2: the approved
 * "Notices and dialogs" mockup v1 (canvas 08b4724ed85379c60447085e) draws a
 * needs-you mark on a tab whose toast holds a notice that needs the user
 * (its marks(): a held notice of tone needs). Without it a prompt not sent
 * that arrives after a tab change waits unseen in a background tab.
 *
 * Pinned here: the mark is on for a waiting notice of tone needs, on the tab
 * on show and on one in the background; not for a notice with a time, not
 * for Disconnected (tone error), not for a notice of a run the tab has since
 * restarted; it goes when the notice is answered; it beats as the toast's
 * needs-you icon does, and gives the close button its place under the
 * pointer.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/TerminalView', () => ({ killSessionPty: vi.fn() }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
vi.mock('../../../src/renderer/hooks/useTypography', () => ({ useRegionTypography: () => ({}) }))

const { default: TabBar } = await import('../../../src/renderer/components/TabBar')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { tabRunStamp } = await import('../../../src/renderer/components/TabToast')
import type { Session } from '../../../src/renderer/stores/sessionStore'

function makeSession(over: Partial<Session> = {}): Session {
  return {
    id: 's1', label: 'API Refactor', workingDirectory: '/x', model: 'opus',
    color: '#89b4fa', status: 'idle', createdAt: 0, sessionType: 'local', ...over,
  } as Session
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  useSessionStore.setState({ sessions: [makeSession(), makeSession({ id: 's2', label: 'Docs' })], activeSessionId: 's1', renamingSessionId: null })
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const render = () => act(() => { root.render(<TabBar activeView="sessions" openPageTabs={[]} onActivateSession={() => {}} onActivatePage={() => {}} onClosePage={() => {}} />) })
const tab = (label: string) => [...container.querySelectorAll('[data-testid="session-tab"]')].find((b) => b.getAttribute('aria-label') === label) as HTMLElement
const markOn = (label: string) => tab(label).querySelector('[data-testid="tab-needs-you-mark"]') as HTMLElement | null
const st = () => usePasteHintStore.getState()

describe('a tab whose toast holds a notice that needs the user wears the needs-you mark (recheck MINOR 2)', () => {
  it('a prompt not sent in a tab in the background: its tab is marked, the other is not; answered, the mark goes', () => {
    render()
    expect(markOn('Docs')).toBeNull()
    act(() => { st().notify('s2', { text: 'Prompt not sent', hint: ['busy'], tone: 'needs', ms: null, origin: 'prompt', run: tabRunStamp(makeSession({ id: 's2' })) }) })
    expect(markOn('Docs')).not.toBeNull()
    expect(markOn('API Refactor')).toBeNull()
    act(() => { st().resolve('s2', 'prompt') })
    expect(markOn('Docs')).toBeNull()
  })

  it('on the tab on show too, and still while a notice with a time is drawn over it', () => {
    render()
    act(() => { st().notify('s1', { text: 'Not delivered to 2 sessions', tone: 'needs', ms: null, origin: 'broadcast' }) })
    expect(markOn('API Refactor')).not.toBeNull()
    act(() => { st().notify('s1', { text: 'Nothing to paste', tone: 'info', ms: 5000 }) })
    expect(st().notices.s1.text).toBe('Nothing to paste')
    expect(markOn('API Refactor')).not.toBeNull()
  })

  it('not for a notice with a time, nor for Disconnected, nor for one of a run the tab has since restarted', () => {
    render()
    act(() => { st().notify('s2', { text: 'Sent to 8 sessions', tone: 'ok', ms: 3200 }) })
    expect(markOn('Docs')).toBeNull()
    act(() => { st().notify('s2', { text: 'Disconnected', tone: 'error', icon: 'off', ms: null, origin: 'lost' }) })
    expect(markOn('Docs')).toBeNull()
    act(() => { st().dismiss('s2') })
    act(() => { st().notify('s2', { text: 'Prompt not sent', tone: 'needs', ms: null, origin: 'prompt', run: tabRunStamp(makeSession({ id: 's2', createdAt: 0 })) }) })
    expect(markOn('Docs')).not.toBeNull()
    // The tab is restarted: a new run, so that refusal is over.
    act(() => { useSessionStore.setState({ sessions: [makeSession(), makeSession({ id: 's2', label: 'Docs', createdAt: 99 })] }) })
    expect(markOn('Docs')).toBeNull()
  })

  it('the mockup\'s mark: amber, in the close button\'s place, which it gives back under the pointer; it beats as the toast\'s needs-you icon does', () => {
    render()
    act(() => { st().notify('s1', { text: 'Prompt not sent', tone: 'needs', ms: null, origin: 'prompt' }) })
    const mark = markOn('API Refactor')!
    expect(mark.getAttribute('aria-hidden')).toBe('true')
    expect(mark.style.background).toBe('var(--status-warning)')
    const classes = mark.className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['tab-toast-beat', 'absolute', 'right-[10px]', 'w-[7px]', 'h-[7px]', 'rounded-full', 'pointer-events-none', 'group-hover:invisible']))
  })
})
