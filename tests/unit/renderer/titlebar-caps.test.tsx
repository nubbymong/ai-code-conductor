// @vitest-environment jsdom
/**
 * The services and Sentinel caps in the title bar (planning #567; lane L16
 * of 2.1.3-beta.32), as the approved sidebar mockup v7 draws them: one
 * capsule each, a part of a dot and a word; a cap that is not well is tinted
 * in its tone and says how, and its word is the state (no sentence). While
 * Sentinel analyses, its dot is the one thing in it that moves (the motion
 * census allows SentinelDot.tsx exactly that one loop).
 *
 * 2.1.3-beta.33 (lane V3; the approved mockup v8): Services and Sentinel are
 * now PARTS of one group led by the app's logo (TitleBar.tsx; the group is
 * pinned in titlebar-aicc-group.test.tsx), so each is a part here, with its
 * tone on itself; Sentinel switched off keeps its place as a ring.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settings = { sentinelEnabled: true }
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (sel: (s: unknown) => unknown) => sel({ settings }),
}))

const { default: SentinelDot } = await import('../../../src/renderer/components/sentinel/SentinelDot')
const { default: ConductorHealthPill } = await import('../../../src/renderer/components/ConductorHealthPill')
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
})

const snap = (over: Record<string, unknown> = {}) => ({
  lastSeenCcVersion: '2.0.0', analyzing: false, lastAnalysisError: null, findings: [], ...over,
}) as any
const finding = (severity: 'high' | 'medium') => ({
  id: `cc:2.0.1:${severity}`, kind: 'compat', severity, title: 'A flag is renamed', evidence: 'x', status: 'open', createdAt: 0,
})

function sentinel(s: unknown) {
  act(() => { useSentinelStore.setState({ snap: s as any }) })
  act(() => root.render(React.createElement(SentinelDot)))
  return container.querySelector('[data-testid="sentinel-cap"]') as HTMLElement
}

describe('the Sentinel cap', () => {
  it('at rest: one part, its green dot and its name, untinted, and nothing moving', () => {
    const cap = sentinel(snap())
    expect(cap.tagName).toBe('BUTTON')
    expect(cap.className).toBe('cap-part')
    expect(cap.hasAttribute('data-tone')).toBe(false)
    expect(cap.textContent).toBe('Sentinel')
    expect(cap.querySelector('.cap-dot')!.className).toContain('bg-green')
    expect(cap.innerHTML).not.toMatch(/animate-/)
    expect(cap.title).toBe('Sentinel: no issues found')
  })

  it('analysing: tinted in the warning tone, says so in one word, and its dot pulses (the one loop allowed)', () => {
    const cap = sentinel(snap({ analyzing: true }))
    expect(cap.getAttribute('data-tone')).toBe('warn')
    expect(cap.querySelector('.cap-word[data-on]')?.textContent).toBe('analyzing…')
    expect(cap.querySelectorAll('.animate-pulse')).toHaveLength(1)
    expect((cap.querySelector('.cap-dot') as HTMLElement).classList.contains('animate-pulse')).toBe(true)
  })

  it('a high finding that reaches the setup is the danger tone; a lesser one is its dot only', () => {
    let cap = sentinel(snap({ findings: [finding('high')] }))
    expect(cap.getAttribute('data-tone')).toBe('down')
    expect(cap.querySelector('.cap-dot')!.className).toContain('bg-red')
    cap = sentinel(snap({ findings: [finding('medium')] }))
    expect(cap.hasAttribute('data-tone')).toBe(false)
    expect(cap.querySelector('.cap-dot')!.className).toContain('bg-yellow')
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

  it('not well: tinted in its tone, with its state in one word', async () => {
    let part = await services('starting')
    expect(part.getAttribute('data-tone')).toBe('warn')
    expect(part.querySelector('.cap-word[data-on]')?.textContent).toBe('Starting')
    part = await services('crashed')
    expect(part.getAttribute('data-tone')).toBe('down')
    expect(part.querySelector('.cap-word[data-on]')?.textContent).toBe('Down')
    expect(part.getAttribute('title')).toBe('Services: down')
  })

  it('open: it says so to a reader, and the stylesheet raises it', async () => {
    const cap = await services('listening', true)
    expect(cap.getAttribute('aria-expanded')).toBe('true')
  })
})
