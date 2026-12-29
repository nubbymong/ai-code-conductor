// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D41): the count of Codex reviews a Claude Code tab has asked for shows on the strip of a tab on
 * another machine as it does on a local one. The count is kept by the app for every Claude Code session that may ask for a review
 * (main's codex-review-remote.ts counts a remote tab's, by the tab's own id), so the strip asks for it and draws it for such a tab; a
 * Terminal only tab never asks, and a session of the second assistant has none of its own to show.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const sessionState: any = { sessions: [], updateSession: vi.fn() }
const settingsState: any = { settings: {} }
const asked = vi.hoisted(() => ({ ids: [] as Array<string | null> }))

vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: Object.assign((sel: any) => sel(sessionState), { getState: () => sessionState }),
}))
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({ useAccountProfilesStore: (sel: any) => sel({ profiles: [] }) }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: vi.fn() }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {}, useSwitchChoiceStore: (pick: (s: object) => unknown) => pick({ waiting: {} }) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))
// The count is main's: here, whether the strip asks for a tab's and draws what it is told.
vi.mock('../../../src/renderer/hooks/useCodexReviewUsage', () => ({
  useCodexReviewUsage: (id: string | null) => { asked.ids.push(id); return id ? { reviewCount: 3 } : null },
}))

const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { composeRendererProviders } = await import('../../../src/renderer/providers')

let container: HTMLDivElement
let root: Root
const tab = (over: Record<string, unknown> = {}) => ({ id: 's1', provider: 'claude', createdAt: 1000, contextPercent: 10, model: 'claude-opus-4-8', modelName: 'Opus 4.8', ...over })
const render = () => act(() => { root.render(createElement(SessionStatusStrip, { sessionId: 's1' })) })

beforeEach(() => {
  composeRendererProviders()
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  settingsState.settings = { statusLine: { font: 'sans', fontSize: 11 }, theme: 'dark', accountAliases: {}, accountColourOverrides: {}, codexEnabled: true }
  asked.ids = []
})
afterEach(() => {
  act(() => { vi.advanceTimersByTime(60_000) })
  act(() => { root.unmount() })
  container.remove()
  vi.useRealTimers()
})

describe('D41: the count of Codex reviews on the strip of a tab on a machine', () => {
  it('a Claude Code tab on a machine asks for its count and draws it, as a local one does', () => {
    sessionState.sessions = [tab({ sessionType: 'ssh' })]
    render()
    expect(asked.ids).toContain('s1')
    expect(container.textContent).toContain('review 3')
  })

  it('a local Claude Code tab is as it was', () => {
    sessionState.sessions = [tab()]
    render()
    expect(asked.ids).toContain('s1')
    expect(container.textContent).toContain('review 3')
  })

  // #922: the strip's layout check draws this from the layout file's classes, so
  // this holds the component to them: the readings and the count are one item of
  // the telemetry, the count in its own box, with its words on one line.
  it('draws the count beside the readings, in one item of the telemetry', async () => {
    const L = await import('../../../src/renderer/components/session-strip-layout')
    sessionState.sessions = [tab()]
    render()
    const host = container.querySelector('[data-strip-tele]')!.firstElementChild as HTMLElement
    expect(host.className).toBe(L.STRIP_REVIEW_HOST_CLASS)
    const [readings, box] = [...host.children] as HTMLElement[]
    expect(readings.className).toBe(L.STRIP_READINGS_CLASS)
    expect(box.className).toBe(L.STRIP_REVIEW_GIVE_CLASS)
    const [hold, count] = [...box.children] as HTMLElement[]
    expect(hold.className).toBe(L.STRIP_FIGURES_HOLD_CLASS)
    expect(count.className).toBe(L.STRIP_REVIEW_CLASS)
    expect(count.textContent).toBe('review 3')
    expect(L.STRIP_REVIEW_CLASS.split(' ')).toContain('whitespace-nowrap')
  })

  it('a Terminal only tab, on a machine or here, never asks; nor does a tab of the second assistant', () => {
    for (const over of [{ shellOnly: true, sessionType: 'ssh' }, { shellOnly: true }, { provider: 'codex', sessionType: 'ssh' }, { provider: 'codex' }]) {
      asked.ids = []
      sessionState.sessions = [tab(over)]
      render()
      expect(asked.ids.filter((x) => x !== null), JSON.stringify(over)).toEqual([])
      expect(container.textContent, JSON.stringify(over)).not.toContain('review 3')
    }
  })

  it('with Codex off, no tab asks', () => {
    settingsState.settings = { ...settingsState.settings, codexEnabled: false }
    sessionState.sessions = [tab({ sessionType: 'ssh' })]
    render()
    expect(asked.ids.filter((x) => x !== null)).toEqual([])
  })
})
