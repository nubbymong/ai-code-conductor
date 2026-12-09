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
 *
 * Second recheck NIT 3, as the mockup's index.html draws it (:384-399, its v7
 * tab layer :777-801): while the mark is on, a tab that is not the open one
 * is lit in its own colour from its left edge; the mark keeps its soft halo
 * (:801); it gives the close button its place on the close button's focus
 * ring too, and the close button shows there; and it says "Needs you" (its
 * label and title, and the tab button is described by it).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { resolveIdentityColor, bucketLegacyColorToKey } from '../../../src/shared/identity-colors'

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

  it('the mockup\'s mark: amber with its soft halo (:801), in the close button\'s place; it beats as the toast\'s needs-you icon does', () => {
    render()
    act(() => { st().notify('s1', { text: 'Prompt not sent', tone: 'needs', ms: null, origin: 'prompt' }) })
    const mark = markOn('API Refactor')!
    expect(mark.style.background).toBe('var(--status-warning)')
    expect(mark.getAttribute('style')).toContain('box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-warning) 20%, transparent), 0 0 9px 1px color-mix(in srgb, var(--status-warning) 50%, transparent)')
    const classes = mark.className.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['tab-needs-you-mark', 'tab-toast-beat', 'absolute', 'right-[10px]', 'w-[7px]', 'h-[7px]', 'rounded-full', 'pointer-events-none']))
  })
})

describe('the mark as the approved mockup draws it (second recheck NIT 3)', () => {
  const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\r\n/g, '\n')
  const glowOf = (label: string) => tab(label).querySelector('[data-testid="tab-needs-you-glow"]') as HTMLElement | null
  const shellOf = (label: string) => tab(label).parentElement as HTMLElement
  const closeOf = (label: string) => shellOf(label).querySelector(`button[aria-label="Close ${label}"]`) as HTMLElement

  // Mutants: the glow never drawn; drawn on the open tab too; its rule gone.
  it('while the mark is on, a tab that is not the open one is lit in its own colour from its left edge; the open tab is not, and no mark, no light', () => {
    render()
    expect(glowOf('Docs')).toBeNull()
    act(() => { st().notify('s2', { text: 'Prompt not sent', tone: 'needs', ms: null, origin: 'prompt' }) })
    const glow = glowOf('Docs')!
    expect(glow).not.toBeNull()
    expect(glow.getAttribute('aria-hidden')).toBe('true')
    expect(glow.className.split(/\s+/)).toEqual(['tab-needs-you-glow', 'tab-toast-beat'])
    expect(glow.style.getPropertyValue('--tab-id')).toBe(resolveIdentityColor(bucketLegacyColorToKey('#89b4fa'), 'dark'))
    // The open tab wears the mark, not the light (the mockup's :800).
    act(() => { st().notify('s1', { text: 'Not delivered to 2 sessions', tone: 'needs', ms: null, origin: 'broadcast' }) })
    expect(markOn('API Refactor')).not.toBeNull()
    expect(glowOf('API Refactor')).toBeNull()
    act(() => { st().resolve('s2', 'prompt') })
    expect(glowOf('Docs')).toBeNull()
    expect(CSS).toContain([
      '.tab-needs-you-glow {',
      '  position: absolute; inset: 0; pointer-events: none; border-radius: inherit;',
      '  background:',
      '    radial-gradient(ellipse 80% 210% at 15px 60%, color-mix(in srgb, var(--tab-id) 14%, transparent) 0%, color-mix(in srgb, var(--tab-id) 6.3%, transparent) 52%, transparent 100%),',
      '    linear-gradient(180deg, color-mix(in srgb, var(--tab-id) 7%, transparent), color-mix(in srgb, var(--tab-id) 2.8%, transparent));',
      '}',
    ].join('\n'))
  })

  // Mutants: the hover or the focus ring rule gone; the close button not
  // shown on its own focus ring; the shell or the close button unnamed.
  it('it steps left for the close button under the pointer and on a focus ring in the tab, and the close button shows there', () => {
    render()
    act(() => { st().notify('s2', { text: 'Prompt not sent', tone: 'needs', ms: null, origin: 'prompt' }) })
    expect(shellOf('Docs').classList.contains('session-tab-shell')).toBe(true)
    const close = closeOf('Docs')
    // The approved tab (planning #567, mockup v7): the close button comes up
    // under the pointer and on the tab's or its own focus ring (styles.css
    // .tab-x), and the mark steps one place left for it, so neither hides it.
    expect(close.className.split(/\s+/)).toEqual(expect.arrayContaining(['session-tab-close', 'tab-x']))
    expect(CSS).toMatch(/\n\.tab-x \{[^}]*opacity: 0;/)
    expect(CSS).toContain('.tab:hover > .tab-x, .tab:has(> .tab-main:focus-visible) > .tab-x, .tab-x:focus-visible { opacity: 1; pointer-events: auto; }')
    expect(markOn('Docs')!.classList.contains('tab-needs-you-mark')).toBe(true)
    expect(CSS).toContain('.session-tab-shell:hover .tab-needs-you-mark,\n.session-tab-shell:has(:focus-visible) .tab-needs-you-mark { transform: translateX(-21px); }')
    expect(CSS).not.toMatch(/tab-needs-you-mark \{ visibility: hidden/)
  })

  // Mutants: the mark's words gone; the tab button not described by it.
  it('it says "Needs you": its label and title, and the tab button is described by it while it is on', () => {
    render()
    expect(tab('Docs').hasAttribute('aria-describedby')).toBe(false)
    act(() => { st().notify('s2', { text: 'Prompt not sent', tone: 'needs', ms: null, origin: 'prompt' }) })
    const mark = markOn('Docs')!
    expect(mark.getAttribute('role')).toBe('img')
    expect(mark.getAttribute('aria-label')).toBe('Needs you')
    expect(mark.getAttribute('title')).toBe('Needs you')
    expect(mark.id).not.toBe('')
    expect(tab('Docs').getAttribute('aria-describedby')).toBe(mark.id)
    expect(document.getElementById(mark.id)).toBe(mark)
    act(() => { st().resolve('s2', 'prompt') })
    expect(tab('Docs').hasAttribute('aria-describedby')).toBe(false)
  })
})
