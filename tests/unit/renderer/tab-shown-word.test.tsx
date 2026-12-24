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
  return { render, cover: (covered: boolean) => act(() => { useRestoreCoverStore.setState({ covered }) }), unmount: () => { act(() => root.unmount()); container.remove() } }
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

/** The release notes, another page or the splash stand over the tab after the cover has gone: they hold the launch dialogs, and the word waits too. */
describe('the word waits while the launch dialogs are held (#825)', () => {
  async function mountApp() {
    const { useTellFrontShown, useFrontCovered } = await loadHook()
    const { launchDialogsHeld } = await import('../../../src/renderer/lib/splash-hold')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    // App's two calls: the flag from the run, the page over it and the page due and not yet drawn, and the word from the flag.
    type Gate = 'restoring' | 'resume' | 'onboarding' | 'githubOnboarding' | null
    function Probe({ run, gate, splash, due }: { run: boolean; gate: Gate; splash: boolean; due: boolean }): null {
      useFrontCovered(run, launchDialogsHeld(gate, splash), due)
      useTellFrontShown('front')
      return null
    }
    const show = (run: boolean, gate: Gate, splash = false, due = false) => act(() => { root.render(React.createElement(Probe, { run, gate, splash, due })) })
    return { show, unmount: () => { act(() => root.unmount()); container.remove() } }
  }

  it('the cover gone with the Resume sessions window up: no tab says it is shown until it is answered', async () => {
    const app = await mountApp()
    app.show(true, 'restoring')
    // The live tabs are back after a crash, and the window asks about the rest.
    app.show(false, 'resume')
    expect(told, 'the window covers the tab').toEqual([])
    app.show(false, null)
    expect(told).toEqual(['front'])
    app.unmount()
  })

  it('the cover gone with the notes up: nothing is said; the notes closed: said once', async () => {
    const app = await mountApp()
    app.show(true, 'restoring')
    app.show(false, 'onboarding')
    expect(told, 'nobody can see the tab under the notes').toEqual([])
    app.show(false, null)
    expect(told).toEqual(['front'])
    app.show(false, null)
    expect(told, 'once').toEqual(['front'])
    app.unmount()
  })

  it('the notes closed with the GitHub page due and not yet drawn: nothing is said until that page has been and gone', async () => {
    const app = await mountApp()
    app.show(true, 'restoring')
    app.show(false, 'onboarding')
    // The chain gives no turn for the 120 ms before the GitHub page opens.
    app.show(false, null, false, true)
    expect(told, 'the page is about to cover the tab').toEqual([])
    app.show(false, 'githubOnboarding')
    expect(told).toEqual([])
    app.show(false, null)
    expect(told).toEqual(['front'])
    app.unmount()
  })

  it('the cover gone while the splash still stands: nothing is said until the splash is gone', async () => {
    const app = await mountApp()
    app.show(true, 'restoring', true)
    app.show(false, null, true)
    expect(told).toEqual([])
    app.show(false, null, false)
    expect(told).toEqual(['front'])
    app.unmount()
  })
})
