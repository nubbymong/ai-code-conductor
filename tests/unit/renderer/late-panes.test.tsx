// @vitest-environment jsdom
/**
 * 2.1.3-beta.43: the canvas and browser panes are loaded when first opened. While a pane loads it is a quiet box in the stage colour; a pane
 * whose file will not load says so in its place, with nothing to press: the window keeps a failed import of its file for its life, so only a
 * restart loads it (held in the built app by tests/e2e/start-measure.spec.ts). A pane that throws while it draws is not such a failure: it
 * reaches the app's error screen as before.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React, { Component, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/components/AgentCanvasPane', () => ({
  default: (p: { sessionId: string; isActive?: boolean }) => <div data-testid="stub-canvas">{p.sessionId}:{String(p.isActive)}</div>,
}))
vi.mock('../../../src/renderer/components/WebviewPane', () => ({
  default: (p: { sessionId: string; isActive: boolean }) => <div data-testid="stub-browser">{p.sessionId}:{String(p.isActive)}</div>,
}))

const { latePane, LateAgentCanvasPane, LateWebviewPane } = await import('../../../src/renderer/components/latePanes')

let box: HTMLDivElement
let root: Root
beforeEach(() => {
  box = document.createElement('div')
  document.body.appendChild(box)
  root = createRoot(box)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.restoreAllMocks()
})

const q = (id: string): HTMLElement | null => box.querySelector(`[data-testid="${id}"]`)
const SENTENCE = 'This part of the app could not be loaded. Restart the app to try again.'
const settle = async (): Promise<void> => { await act(async () => { await new Promise((r) => setTimeout(r, 0)) }) }

const Body = (p: { name: string }) => <div data-testid="pane-body">{p.name}</div>

describe('a pane loaded when first opened', () => {
  it('shows a quiet box while it loads, then the pane with what it was given', async () => {
    let give!: (m: { default: typeof Body }) => void
    const load = vi.fn(() => new Promise<{ default: typeof Body }>((r) => { give = r }))
    const Pane = latePane('The canvas', load)
    expect(load).not.toHaveBeenCalled()
    await act(async () => { root.render(<Pane name="one" />) })
    expect(q('pane-loading')).not.toBeNull()
    expect(q('pane-loading')!.textContent).toBe('')
    expect(load).toHaveBeenCalledTimes(1)
    await act(async () => { give({ default: Body }) })
    await settle()
    expect(q('pane-body')!.textContent).toBe('one')
    expect(q('pane-loading')).toBeNull()
  })

  it('shows the pane as soon as its file is in, with no fixed wait on the quiet box', async () => {
    // Without act: React schedules as it does in the window, where a Suspense fallback is held for 300 ms whatever the load took.
    ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false
    try {
      let inAt = 0
      const Pane = latePane('The canvas', () => new Promise<{ default: typeof Body }>((r) => setTimeout(() => { inAt = performance.now(); r({ default: Body }) }, 20)))
      root.render(<Pane name="quick" />)
      const until = performance.now() + 5000
      while (!q('pane-body') && performance.now() < until) await new Promise((r) => setTimeout(r, 5))
      expect(q('pane-body')?.textContent).toBe('quick')
      expect(performance.now() - inAt, 'from the file being in to the pane showing, in ms').toBeLessThan(200)
    } finally {
      ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
    }
  })

  it('two tabs waiting on one load both get the pane from it, and a pane loaded once shows at once', async () => {
    let give!: (m: { default: typeof Body }) => void
    const load = vi.fn(() => new Promise<{ default: typeof Body }>((r) => { give = r }))
    const Pane = latePane('The canvas', load)
    await act(async () => { root.render(<><Pane name="a" /><Pane name="b" /></>) })
    expect(load).toHaveBeenCalledTimes(1)
    await act(async () => { give({ default: Body }) })
    await settle()
    expect(Array.from(box.querySelectorAll('[data-testid="pane-body"]')).map((e) => e.textContent)).toEqual(['a', 'b'])
    act(() => { root.render(<></>) })
    act(() => { root.render(<Pane name="c" />) })
    expect(q('pane-body')!.textContent).toBe('c')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('a file that will not load says to restart the app, in the pane, with nothing to press', async () => {
    const load = vi.fn<() => Promise<{ default: typeof Body }>>().mockRejectedValue(new Error('chunk gone'))
    const Pane = latePane('The canvas', load)
    await act(async () => { root.render(<Pane name="two" />) })
    await settle()
    expect(q('pane-load-failed')!.textContent).toBe(SENTENCE)
    expect(box.querySelectorAll('button')).toHaveLength(0)
    // Opened again: the same words, and the file is not asked for again.
    await act(async () => { root.render(<></>) })
    await act(async () => { root.render(<Pane name="two" />) })
    await settle()
    expect(q('pane-load-failed')!.textContent).toBe(SENTENCE)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('a pane that throws while it draws is not taken for one that did not load', async () => {
    class Outer extends Component<{ children: ReactNode }, { said: string }> {
      state = { said: '' }
      static getDerivedStateFromError(e: Error) { return { said: e.message } }
      render() { return this.state.said ? <div data-testid="outer">{this.state.said}</div> : this.props.children }
    }
    const Throws = (): React.ReactElement => { throw new Error('drew badly') }
    const Pane = latePane('The canvas', async () => ({ default: Throws }))
    await act(async () => { root.render(<Outer><Pane /></Outer>) })
    await settle()
    expect(q('outer')!.textContent).toBe('drew badly')
    expect(q('pane-load-failed')).toBeNull()
  })

  it('the canvas pane and the browser pane are the late ones', async () => {
    await act(async () => { root.render(<><LateAgentCanvasPane sessionId="s1" isActive /><LateWebviewPane sessionId="s1" isActive={false} /></>) })
    await settle()
    expect(q('stub-canvas')!.textContent).toBe('s1:true')
    expect(q('stub-browser')!.textContent).toBe('s1:false')
  })
})
