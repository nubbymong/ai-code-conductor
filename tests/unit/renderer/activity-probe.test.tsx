// @vitest-environment jsdom
//
// The one-page host (components/PageHost.tsx) is built on React 19.2's Activity.
// Before anything is built on it, these tests pin the three facts of Activity the
// host relies on, in this repo's own React and jsdom. If one of them stops being
// true (a React bump, say), the page host's promise -- a page that is not on
// screen runs nothing -- stops being true with it, and this file is the first
// thing to say so.
//
//   1. a hidden boundary runs every effect's cleanup, and runs the effect again
//      when it is shown;
//   2. a zustand selector inside a hidden boundary does not re-render when the
//      store changes (useSyncExternalStore subscribes in an effect);
//   3. what a page portals onto document.body is NOT hidden with it: it stays
//      visible with its effects torn down (the answer is the opposite of the one
//      wished for; the host draws a page's body portals in a layer that goes with
//      the page: PortalOnScreen's PageLayer, which relies on a layout effect's
//      cleanup running in the commit that hides the page, fact 1).
import React, { Activity, Profiler, useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { describe, it, expect, afterEach, beforeEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { create } from 'zustand'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
beforeEach(() => { container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container) })
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const render = (el: React.ReactElement) => act(() => root.render(el))

describe('React Activity, as the page host relies on it', () => {
  it('1. a hidden boundary runs its effects\' cleanups, and runs the effects again when shown', () => {
    const log: string[] = []
    function Page() {
      useEffect(() => { log.push('effect up'); return () => { log.push('effect down') } }, [])
      useLayoutEffect(() => { log.push('layout up'); return () => { log.push('layout down') } }, [])
      return <div data-testid="page">page</div>
    }
    render(<Activity mode="visible"><Page /></Activity>)
    expect(log.sort()).toEqual(['effect up', 'layout up'])
    log.length = 0

    render(<Activity mode="hidden"><Page /></Activity>)
    expect(log.sort()).toEqual(['effect down', 'layout down'])
    // The DOM is kept (display none), so the page keeps its place.
    const el = container.querySelector('[data-testid="page"]') as HTMLElement
    expect(el).toBeTruthy()
    expect(el.style.display).toBe('none')
    log.length = 0

    render(<Activity mode="visible"><Page /></Activity>)
    expect(log.sort()).toEqual(['effect up', 'layout up'])
    expect((container.querySelector('[data-testid="page"]') as HTMLElement).style.display).toBe('')
  })

  it('1b. a hidden boundary keeps component state', () => {
    function Counter() {
      const [n, setN] = useState(0)
      return <button data-testid="b" onClick={() => setN((x) => x + 1)}>{n}</button>
    }
    render(<Activity mode="visible"><Counter /></Activity>)
    act(() => { (container.querySelector('[data-testid="b"]') as HTMLButtonElement).click() })
    render(<Activity mode="hidden"><Counter /></Activity>)
    render(<Activity mode="visible"><Counter /></Activity>)
    expect(container.querySelector('[data-testid="b"]')!.textContent).toBe('1')
  })

  it('2. a zustand selector inside a hidden boundary does not re-render on a store change', () => {
    const useStore = create<{ n: number }>(() => ({ n: 0 }))
    let commits = 0
    let renders = 0
    function Reader() {
      const n = useStore((s) => s.n)
      renders++
      return <div data-testid="n">{n}</div>
    }
    const tree = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <Profiler id="p" onRender={() => { commits++ }}><Reader /></Profiler>
      </Activity>
    )
    render(tree('visible'))
    act(() => useStore.setState({ n: 1 }))
    expect(container.querySelector('[data-testid="n"]')!.textContent).toBe('1')

    render(tree('hidden'))
    commits = 0
    renders = 0
    act(() => { useStore.setState({ n: 2 }); useStore.setState({ n: 3 }) })
    expect(commits).toBe(0)
    expect(renders).toBe(0)
    // Nothing was painted into the kept DOM either.
    expect(container.querySelector('[data-testid="n"]')!.textContent).toBe('1')

    // Shown again, the page reads the store's current value.
    render(tree('visible'))
    expect(container.querySelector('[data-testid="n"]')!.textContent).toBe('3')
  })

  it('3. what a page portals onto document.body is NOT hidden with it: it stays visible with its effects torn down', () => {
    // The answer the host has to live with. A portal leaves the page's box, and
    // React hides the boxes it keeps, not what a portal drew elsewhere; the
    // portal's effects are cleaned up all the same (a dialog's Escape, its
    // focus trap, its hold on the native panes). So a page hidden while a
    // modal it portaled is open would leave a dialog on screen that hears
    // nothing. The page host therefore draws a page's body portals in a box
    // that goes with the page (PortalOnScreen's PageLayer; page-host-layers.test.tsx).
    const log: string[] = []
    function Page() {
      return (
        <div>
          {createPortal(<Dialog />, document.body)}
        </div>
      )
    }
    function Dialog() {
      useEffect(() => { log.push('dialog up'); return () => { log.push('dialog down') } }, [])
      return <div data-testid="portaled">dialog</div>
    }
    const portaled = () => document.body.querySelector('[data-testid="portaled"]') as HTMLElement
    render(<Activity mode="visible"><Page /></Activity>)
    expect(portaled().style.display).toBe('')
    log.length = 0

    render(<Activity mode="hidden"><Page /></Activity>)
    expect(portaled()).toBeTruthy()
    expect(portaled().style.display).toBe('')
    expect(log).toEqual(['dialog down'])
    log.length = 0

    render(<Activity mode="visible"><Page /></Activity>)
    expect(portaled().style.display).toBe('')
    expect(log).toEqual(['dialog up'])
  })
})
