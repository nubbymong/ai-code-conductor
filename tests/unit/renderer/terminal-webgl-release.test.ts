// @vitest-environment jsdom
/**
 * A WebGL renderer taken off its terminal gives its graphics context back
 * (#848). xterm's addon takes its canvases out of the terminal but never loses
 * the context of the WebGL one, so the context, and the memory the graphics
 * process holds for it, stayed until the window's memory was collected: after
 * a few tab changes the window held several. The handle that takes the addon off
 * (the terminal on screen when its tab is left, and the earlier lines when they
 * go) loses the context of each canvas the addon took away.
 */
import { describe, it, expect, vi } from 'vitest'
import { installWebglWithRecovery } from '../../../src/renderer/components/terminal/terminalWebgl'

interface FakeCanvas {
  el: HTMLCanvasElement
  lose: ReturnType<typeof vi.fn>
}

/** A canvas with one kind of context, as the browser gives it: asking for the other kind gives null. */
function canvas(kind: 'webgl2' | '2d'): FakeCanvas {
  const el = document.createElement('canvas')
  const lose = vi.fn()
  const gl = { getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: lose } : null) }
  el.getContext = vi.fn((asked: string) => (asked === kind ? (kind === 'webgl2' ? gl : {}) : null)) as never
  el.width = 800
  el.height = 600
  return { el, lose }
}

function setup() {
  const element = document.createElement('div')
  const screen = document.createElement('div')
  screen.className = 'xterm-screen'
  element.appendChild(screen)
  const made: Array<{ drawing: FakeCanvas; links: FakeCanvas; contextLoss?: () => void }> = []
  // As the real addon: its WebGL canvas and its link layer's 2D one go into the screen when it is loaded, and come
  // out when it is disposed.
  class FakeWebglAddon {
    drawing = canvas('webgl2')
    links = canvas('2d')
    contextLoss?: () => void
    constructor() { made.push(this) }
    onContextLoss(cb: () => void) { this.contextLoss = cb }
    clearTextureAtlas() {}
    dispose() {
      this.drawing.el.remove()
      this.links.el.remove()
    }
  }
  const term = {
    rows: 24,
    element,
    loadAddon: (addon: FakeWebglAddon) => screen.append(addon.drawing.el, addon.links.el),
    refresh: vi.fn(),
  }
  const handle = installWebglWithRecovery(term as never, {
    WebglAddonCtor: FakeWebglAddon as never,
    raf: (cb) => { cb(); return 0 },
    isDisposed: () => false,
  })
  return { handle, term, screen, made }
}

describe('installWebglWithRecovery, dispose', () => {
  it('loses the context of the canvas the addon took away, once, after the addon is off, and shrinks its canvases', () => {
    const { handle, made } = setup()
    const { drawing, links } = made[0]
    const whenLost: boolean[] = []
    drawing.lose.mockImplementation(() => { whenLost.push(drawing.el.parentNode === null) })

    handle.dispose()
    handle.dispose()

    expect(drawing.lose).toHaveBeenCalledTimes(1)
    expect(whenLost, 'the addon is off before its context is lost').toEqual([true])
    for (const c of [drawing, links]) expect([c.el.width, c.el.height]).toEqual([1, 1])
  })

  it('leaves a canvas the addon did not put there as it is', () => {
    const { handle, screen } = setup()
    const other = canvas('webgl2')
    screen.appendChild(other.el)

    handle.dispose()

    expect(other.lose).not.toHaveBeenCalled()
    expect([other.el.width, other.el.height]).toEqual([800, 600])
    expect(other.el.parentNode).toBe(screen)
  })

  it('a context loss reported after it makes no new renderer: it is not a loss to recover from', () => {
    const { handle, made } = setup()

    handle.dispose()
    made[0].contextLoss!()

    expect(made).toHaveLength(1)
    expect(handle.isActive()).toBe(false)
  })

  it('does not throw for a terminal whose element is gone', () => {
    const { handle, term, made } = setup()
    ;(term as { element?: HTMLElement }).element = undefined

    expect(() => handle.dispose()).not.toThrow()
    expect(made[0].drawing.el.parentNode).toBeNull()
  })
})
