// @vitest-environment jsdom
/**
 * The services and Sentinel caps in the title bar (lane L16
 * of 2.1.3-beta.32), as the approved sidebar mockup v7 draws them: one
 * capsule each, a part of a dot and a word; a cap that is not well is tinted
 * in its tone and says how, and its word is the state (no sentence).
 *
 * 2.1.3-beta.33 (lane V3; the approved mockup v8): Services and Sentinel are
 * now PARTS of one group led by the app's logo (TitleBar.tsx; the group is
 * pinned in titlebar-aicc-group.test.tsx), so each is a part here, with its
 * tone on itself; Sentinel switched off keeps its place as a ring.
 *
 * 2.1.3-beta.36 (lane SVS; the approved Services and Sentinel v4, canvas
 * 2db7e0ab91292cecba6c3577): Sentinel says its result with its dot alone,
 * no tint and no word: the worst result of the assistants in use, its hover
 * the result in a few words (shared/sentinel-result.ts sentinelDot); while
 * it checks, the dot is the part's grey one, breathing a few times (styles.css
 * cap-wait, a counted progress signal). A press opens and closes its overlay.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import '../../helpers/window-providers'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings = { sentinelEnabled: true }
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (sel: (s: unknown) => unknown) => sel({ settings }),
}))

const { default: SentinelDot } = await import('../../../src/renderer/components/sentinel/SentinelDot')
const { default: ConductorHealthPill } = await import('./fixtures/pill-with-feed')
const { useSentinelStore } = await import('../../../src/renderer/stores/sentinelStore')

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

const checked = { installed: '2.0.0', tested: '2.0.0', versionState: 'in range', modelsFound: null, modelsKnown: null, checkedAt: 1, running: false, failed: null, account: null }
const snap = (over: Record<string, unknown> = {}) => ({
  lastSeenCcVersion: '2.0.0', analyzing: false, lastAnalysisError: null, findings: [], harnesses: { claude: checked }, ...over,
}) as any
const finding = (severity: 'high' | 'warn') => ({
  id: `cc:2.0.1:${severity}`, kind: 'compat', severity, title: 'A flag is renamed', evidence: 'x', status: 'open', createdAt: 0,
})

function sentinel(s: unknown) {
  act(() => { useSentinelStore.setState({ snap: s as any, panelOpen: false, focus: null }) })
  act(() => root.render(React.createElement(SentinelDot)))
  return container.querySelector('[data-testid="sentinel-cap"]') as HTMLElement
}

describe('the Sentinel cap', () => {
  it('at rest: one part, its green dot and its name, untinted, no word, nothing moving', () => {
    const cap = sentinel(snap())
    expect(cap.tagName).toBe('BUTTON')
    expect(cap.className).toBe('cap-part titlebar-no-drag')
    expect(cap.hasAttribute('data-tone')).toBe(false)
    expect(cap.getAttribute('data-s')).toBe('ok')
    expect(cap.textContent).toBe('Sentinel')
    expect(cap.querySelector('.cap-word')).toBeNull()
    expect(cap.innerHTML).not.toMatch(/animate-/)
    expect(cap.title).toBe('Sentinel: no issues')
    expect(cap.getAttribute('aria-haspopup')).toBe('dialog')
    expect(cap.getAttribute('aria-expanded')).toBe('false')
  })

  it('checking: the grey dot that breathes (the part\'s wait), no tint and no word', () => {
    const cap = sentinel(snap({ harnesses: { claude: { ...checked, running: true } } }))
    expect(cap.getAttribute('data-s')).toBe('wait')
    expect(cap.hasAttribute('data-tone')).toBe(false)
    expect(cap.textContent).toBe('Sentinel')
    expect(cap.title).toBe('Sentinel: checking')
    expect(cap.innerHTML).not.toMatch(/animate-/)
  })

  it('a breaking finding that reaches the setup is the red dot; a warning the amber one; neither tints the part', () => {
    let cap = sentinel(snap({ findings: [finding('high')] }))
    expect(cap.getAttribute('data-s')).toBe('down')
    expect(cap.title).toBe('Sentinel: 1 breaking')
    expect(cap.hasAttribute('data-tone')).toBe(false)
    cap = sentinel(snap({ findings: [finding('warn')] }))
    expect(cap.getAttribute('data-s')).toBe('warn')
    expect(cap.title).toBe('Sentinel: 1 warning')
    expect(cap.hasAttribute('data-tone')).toBe(false)
  })

  it('an assistant not checked is a ring, and the hover names it', () => {
    const cap = sentinel(snap({ harnesses: { claude: { ...checked, failed: 'limit' } } }))
    expect(cap.getAttribute('data-s')).toBe('void')
    expect(cap.title).toBe('Sentinel: Claude Code 2.0.0 not checked')
  })

  it('a press opens its overlay and the next closes it; the part says which', () => {
    const cap = sentinel(snap())
    act(() => { cap.click() })
    expect(useSentinelStore.getState().panelOpen).toBe(true)
    expect((container.querySelector('[data-testid="sentinel-cap"]') as HTMLElement).getAttribute('aria-expanded')).toBe('true')
    act(() => { (container.querySelector('[data-testid="sentinel-cap"]') as HTMLElement).click() })
    expect(useSentinelStore.getState().panelOpen).toBe(false)
  })

  it('off, it keeps its place in the group: its dot a ring, nothing to press, "Sentinel: off" on hover', () => {
    settings.sentinelEnabled = false
    try {
      const cap = sentinel(snap())
      expect(cap.tagName).toBe('SPAN')
      expect(cap.className).toBe('cap-part')
      expect(cap.getAttribute('data-s')).toBe('off')
      expect(cap.getAttribute('title')).toBe('Sentinel: off')
      expect(cap.textContent).toBe('Sentinel')
      expect(cap.querySelector('button')).toBeNull()
    } finally {
      settings.sentinelEnabled = true
    }
  })
})

describe('the services cap', () => {
  const health = (state: string) => ({ services: [{ label: 'hooks service', host: 'utility-process', state, port: 1, inFlight: 0 }] })
  async function services(state: string, open = false) {
    ;(globalThis as any).window.electronAPI = {
      serviceHealth: { get: vi.fn().mockResolvedValue(health(state)), onUpdate: vi.fn().mockReturnValue(() => {}) },
    }
    // It reads its health when it mounts: a fresh one for each state.
    act(() => root.unmount())
    root = createRoot(container)
    await act(async () => { root.render(React.createElement(ConductorHealthPill, { open, onOpen: () => {} })) })
    await act(async () => { await Promise.resolve() })
    return container.querySelector('[data-conductor-pill]') as HTMLElement
  }

  it('well: one part, its dot and "Services", untinted, its hover the state in words (finding 21)', async () => {
    const cap = await services('listening')
    expect(cap.className.split(' ')).toEqual(['cap-part', 'titlebar-no-drag'])
    expect(cap.hasAttribute('data-tone')).toBe(false)
    expect(cap.textContent).toBe('Services')
    expect(cap.getAttribute('title')).toBe('Services: all running')
    expect(cap.getAttribute('aria-haspopup')).toBe('dialog')
  })

  it('not well: tinted in its tone, with its state in one word (down after 10 s: the news rule)', async () => {
    vi.useFakeTimers()
    let part = await services('starting')
    expect(part.getAttribute('data-tone')).toBe('warn')
    expect(part.querySelector('.cap-word[data-on]')?.textContent).toBe('Starting')
    part = await services('crashed')
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(part.getAttribute('data-tone')).toBe('down')
    expect(part.querySelector('.cap-word[data-on]')?.textContent).toBe('Down')
    expect(part.getAttribute('title')).toBe('Services: down')
    vi.useRealTimers()
  })

  it('open: it says so to a reader, and the stylesheet raises it', async () => {
    const cap = await services('listening', true)
    expect(cap.getAttribute('aria-expanded')).toBe('true')
  })
})
