// @vitest-environment jsdom
/**
 * The page tabs' one hook (2.1.3-beta.40, One page tab): what is on screen
 * (`view`), the page tab and its pins (the reducer of page-tabs.ts), and the
 * things App does with them: show a view, close a page tab, pin, and keep (the
 * page that holds unfinished work is pinned when another page opens).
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

  // A page with unfinished work (a part-filled form, a running sign-in) says so
  // through keep(page, true); opening another page then pins it instead of
  // closing it. Not a dialog, and nothing chosen by the user at the moment.
  it('a page that holds unfinished work is pinned when another page opens; the new page takes the page tab', () => {
    const h = mountHook()
    act(() => h.api().show('machines'))
    act(() => h.api().keep('machines', true))
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: ['machines'] })
    expect(h.api().view).toBe('logs')
    expect(h.api().panes).toEqual(['logs', 'machines'])
    h.unmount()
  })

  it('a page that holds nothing, or that stopped holding it, is replaced', () => {
    const h = mountHook()
    act(() => h.api().show('machines'))
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: [] })
    act(() => h.api().keep('logs', true))
    act(() => h.api().keep('logs', false))
    act(() => h.api().show('insights'))
    expect(h.api().pages).toEqual({ page: 'insights', pinned: [] })
    h.unmount()
  })

  it('a page left for a session (a hide) is still kept: the next page that opens pins it', () => {
    const h = mountHook()
    act(() => h.api().show('settings'))
    act(() => h.api().keep('settings', true))
    act(() => h.api().show('sessions'))
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: ['settings'] })
    h.unmount()
  })

  // A hidden page runs no effect, so work that ends while it is hidden is never
  // told. Each page hands the hook a way to ask what it holds NOW, and the hook
  // asks it when another page opens (review round 3).
  it('a page that says it holds work but answers, when another page opens, that it holds none, is replaced', () => {
    const h = mountHook()
    act(() => h.api().show('settings'))
    act(() => h.api().keep('settings', true))
    act(() => h.api().keepReader('settings', () => false))
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: [] })
    h.unmount()
  })

  it('a page that holds work and answers that it still does is pinned; it is asked each time another page opens', () => {
    const h = mountHook()
    let holds = true
    act(() => h.api().show('settings'))
    act(() => h.api().keep('settings', true))
    act(() => h.api().keepReader('settings', () => holds))
    act(() => h.api().show('sessions'))
    holds = false
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: [] })
    h.unmount()
  })

  it('the answer is the page\'s: it holds work that began while it was hidden, though nothing was told', () => {
    const h = mountHook()
    act(() => h.api().show('settings'))
    act(() => h.api().keepReader('settings', () => true))
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: ['settings'] })
    h.unmount()
  })

  it('a page that handed nothing over is trusted as it said (keep alone)', () => {
    const h = mountHook()
    act(() => h.api().show('settings'))
    act(() => h.api().keep('settings', true))
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: ['settings'] })
    h.unmount()
  })

  it('a reader taken back (the page closed) is no longer asked', () => {
    const h = mountHook()
    act(() => h.api().show('settings'))
    act(() => h.api().keepReader('settings', () => true))
    act(() => h.api().keepReader('settings', null))
    act(() => h.api().show('logs'))
    expect(h.api().pages).toEqual({ page: 'logs', pinned: [] })
    h.unmount()
  })

  it('a page closed by its tab is closed, kept or not, and opens plain the next time', () => {
    const h = mountHook()
    act(() => h.api().show('machines'))
    act(() => h.api().keep('machines', true))
    act(() => h.api().close('machines'))
    expect(h.api().pages).toEqual({ page: null, pinned: [] })
    act(() => h.api().show('machines'))
    act(() => h.api().show('logs'))
    // The hold died with the page: nothing is told again, so Machines is replaced.
    expect(h.api().pages).toEqual({ page: 'logs', pinned: [] })
    h.unmount()
  })

  it('there is no unpin: a pinned page leaves by close alone', () => {
    const h = mountHook()
    expect('unpin' in h.api()).toBe(false)
    h.unmount()
  })

  it('the panes keep their own order when the strip\'s order differs', () => {
    const h = mountHook()
    act(() => h.api().show('tokenomics')); act(() => h.api().pin('tokenomics'))
    act(() => h.api().show('logs')); act(() => h.api().pin('logs'))
    // The strip lists the pins in the order they were pinned; the panes are in the pages' own order.
    expect(h.api().openPageTabs).toEqual(['tokenomics', 'logs'])
    expect(h.api().panes).toEqual(['logs', 'tokenomics'])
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
      for (const fn of ['show', 'close', 'pin', 'keep', 'keepReader'] as const) expect(later[fn], fn).toBe(first[fn])
    }
    h.unmount()
  })
})
