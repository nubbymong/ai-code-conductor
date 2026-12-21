// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (#825): the tab in front starts under the Restoring cover and says nothing (TerminalView, terminalview-hidden-before-fit.test.tsx),
 * so main's five minutes for a session kept for it do not start while no one can see the tab. The word is said once, by this hook, when the cover goes:
 * for the tab that is in front then. Not at a mount with no cover, not for a tab that becomes the front later (its own view says it), and not twice.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
const told: string[] = []
;(globalThis as any).window = (globalThis as any).window ?? {}
;(globalThis as any).window.electronAPI = { pty: { tabShown: (id: string) => { told.push(id) } } }

const HOOK = ['..', '..', '..', 'src', 'renderer', 'hooks', 'useTellFrontShown'].join('/')
const STORE = ['..', '..', '..', 'src', 'renderer', 'stores', 'restoreCoverStore'].join('/')
const loadHook = (): Promise<typeof import('../../../src/renderer/hooks/useTellFrontShown')> => import(/* @vite-ignore */ HOOK)
const loadStore = (): Promise<typeof import('../../../src/renderer/stores/restoreCoverStore')> => import(/* @vite-ignore */ STORE)

async function mount(active: string | null) {
  const { useTellFrontShown } = await loadHook()
  const { useRestoreCoverStore } = await loadStore()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  function Probe({ id }: { id: string | null }): null {
    useTellFrontShown(id)
    return null
  }
  const render = (id: string | null) => act(() => { root.render(React.createElement(Probe, { id })) })
  render(active)
  return { render, cover: (up: boolean) => act(() => { useRestoreCoverStore.setState({ up }) }), unmount: () => { act(() => root.unmount()); container.remove() } }
}

beforeEach(async () => {
  told.length = 0
  vi.resetModules()
})

describe('the front tab says it is shown when the cover goes (#825)', () => {
  it('says it once for the tab in front when the cover goes, and not before', async () => {
    const h = await mount('front')
    expect(told, 'no cover, no run: nothing to say at a mount').toEqual([])
    h.cover(true)
    expect(told).toEqual([])
    h.cover(false)
    expect(told).toEqual(['front'])
    h.cover(false)
    expect(told, 'once').toEqual(['front'])
    h.unmount()
  })

  it('says it for the tab that is in front when the cover goes, not the one in front when it came', async () => {
    const h = await mount('a')
    h.cover(true)
    h.render('b')
    h.cover(false)
    expect(told).toEqual(['b'])
    h.unmount()
  })

  it('a tab that becomes the front after the cover has gone is not told here (its own view says it at its first look)', async () => {
    const h = await mount('a')
    h.cover(true)
    h.cover(false)
    told.length = 0
    h.render('b')
    expect(told).toEqual([])
    h.unmount()
  })

  it('says nothing when no tab is in front, and a second cover says it again when it goes', async () => {
    const h = await mount(null)
    h.cover(true)
    h.cover(false)
    expect(told).toEqual([])
    h.render('a')
    h.cover(true)
    h.cover(false)
    expect(told).toEqual(['a'])
    h.cover(true)
    h.cover(false)
    expect(told).toEqual(['a', 'a'])
    h.unmount()
  })
})
