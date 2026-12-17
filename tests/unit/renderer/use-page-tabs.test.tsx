// @vitest-environment jsdom
/**
 * The page tabs' one hook (2.1.3-beta.40, One page tab): what is on screen
 * (`view`), the page tab and its pins (the reducer of page-tabs.ts), and the
 * five things App does with them: show a view, close a page tab, pin, unpin.
 * App and the strip's test harness use this hook, so what is tested here and in
 * page-tab-strip.test.tsx is the code that ships. Every function it returns is
 * made once for the life of the window: App hands them to the page body, which
 * must not be given new ones on every render.
 */
import { describe, it, expect } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { usePageTabs, type UsePageTabs } from '../../../src/renderer/hooks/usePageTabs'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

/** Mounts the hook; `api()` is its latest answer, `renders()` how many times it was drawn. */
function mountHook() {
  let latest!: UsePageTabs
  let drawn = 0
  const seen: UsePageTabs[] = []
  function Probe() {
    const api = usePageTabs()
    latest = api
    drawn++
    useEffect(() => { seen.push(api) })
    return null
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  act(() => { root.render(<Probe />) })
  return { api: () => latest, renders: () => drawn, seen, unmount: () => act(() => root.unmount()) }
}

describe('usePageTabs', () => {
  it('starts on the sessions with no page tab and no pin', () => {
    const h = mountHook()
    expect(h.api().view).toBe('sessions')
    expect(h.api().pages).toEqual({ page: null, pinned: [] })
    expect(h.api().openPageTabs).toEqual([])
    expect(h.api().panes).toEqual([])
    h.unmount()
  })

  it('show opens a page in the page tab and puts it on screen; another page replaces it', () => {
    const h = mountHook()
    act(() => h.api().show('insights'))
    expect(h.api().view).toBe('insights')
    expect(h.api().openPageTabs).toEqual(['insights'])
    act(() => h.api().show('tokenomics'))
    expect(h.api().view).toBe('tokenomics')
    expect(h.api().openPageTabs).toEqual(['tokenomics'])
    expect(h.api().panes).toEqual(['tokenomics'])
    h.unmount()
  })

  it('show of the sessions leaves the page tab open', () => {
    const h = mountHook()
    act(() => h.api().show('logs'))
    act(() => h.api().show('sessions'))
    expect(h.api().view).toBe('sessions')
    expect(h.api().openPageTabs).toEqual(['logs'])
    h.unmount()
  })

  it('close of the page on screen shows the sessions; close of another leaves the view as it is', () => {
    const h = mountHook()
    act(() => h.api().show('tokenomics'))
    act(() => h.api().pin('tokenomics'))
    act(() => h.api().show('logs'))
    // The pinned one closes while Logs is on screen.
    act(() => h.api().close('tokenomics'))
    expect(h.api().view).toBe('logs')
    expect(h.api().openPageTabs).toEqual(['logs'])
    act(() => h.api().close('logs'))
    expect(h.api().view).toBe('sessions')
    expect(h.api().openPageTabs).toEqual([])
    h.unmount()
  })

  it('pin keeps the page on screen as a tab of its own', () => {
    const h = mountHook()
    act(() => h.api().show('tokenomics'))
    act(() => h.api().pin('tokenomics'))
    expect(h.api().view).toBe('tokenomics')
    expect(h.api().pages).toEqual({ page: null, pinned: ['tokenomics'] })
    h.unmount()
  })

  it('unpin puts the page in the page tab and on screen, from anywhere: one result for the word', () => {
    const h = mountHook()
    act(() => h.api().show('tokenomics'))
    act(() => h.api().pin('tokenomics'))
    act(() => h.api().show('logs'))
    // Not on screen: it moves into the page tab (Logs closes) and is shown.
    act(() => h.api().unpin('tokenomics'))
    expect(h.api().pages).toEqual({ page: 'tokenomics', pinned: [] })
    expect(h.api().view).toBe('tokenomics')
    // On screen: the same.
    act(() => h.api().pin('tokenomics'))
    act(() => h.api().unpin('tokenomics'))
    expect(h.api().pages).toEqual({ page: 'tokenomics', pinned: [] })
    expect(h.api().view).toBe('tokenomics')
    h.unmount()
  })

  it('unpin of a page that is not pinned changes nothing, and does not move the view', () => {
    const h = mountHook()
    act(() => h.api().show('logs'))
    act(() => h.api().show('sessions'))
    act(() => h.api().unpin('logs'))
    expect(h.api().view).toBe('sessions')
    expect(h.api().pages).toEqual({ page: 'logs', pinned: [] })
    h.unmount()
  })

  it('the panes keep their own order when the strip\'s order changes', () => {
    const h = mountHook()
    act(() => h.api().show('tokenomics')); act(() => h.api().pin('tokenomics'))
    act(() => h.api().show('logs')); act(() => h.api().pin('logs'))
    const before = h.api().panes
    expect(h.api().openPageTabs).toEqual(['tokenomics', 'logs'])
    act(() => h.api().unpin('tokenomics'))
    expect(h.api().openPageTabs).toEqual(['logs', 'tokenomics'])
    expect(h.api().panes).toEqual(before)
    h.unmount()
  })

  it('every function it returns is the same one on every render', () => {
    const h = mountHook()
    act(() => h.api().show('logs'))
    act(() => h.api().pin('logs'))
    act(() => h.api().show('insights'))
    act(() => h.api().close('insights'))
    expect(h.renders()).toBeGreaterThan(3)
    const [first, ...rest] = h.seen
    for (const later of rest) {
      for (const fn of ['show', 'close', 'pin', 'unpin'] as const) expect(later[fn], fn).toBe(first[fn])
    }
    h.unmount()
  })
})
