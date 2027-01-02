// @vitest-environment jsdom
/**
 * The Advanced Orchestration Preview's WebGL scene (2.1.3-beta.39), with three's
 * renderer stood in for by one that records what it is asked. The scene is the
 * one file that imports three; what it must get right is not the picture but the
 * life of the context under it:
 *
 *  - dispose lets the context go (forceContextLoss) BEFORE it frees the renderer,
 *    so the browser's count of live contexts falls at once and the terminals'
 *    own (xterm's WebGL addon) are never starved;
 *  - a context already lost at teardown is not forced again, and one that comes
 *    back afterwards is retired at once, not kept;
 *  - a renderer that cannot be built gives its context back and says why;
 *  - the colours are read from the pane's tokens at every draw, so a theme flip
 *    that only changed the document root shows in the next one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Layout } from '../../../../src/renderer/components/orchestration-preview/layout'

const three = vi.hoisted(() => ({ calls: [] as string[], throwOnBuild: false, last: null as null | { colours: number[] } }))
vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>()
  class FakeRenderer {
    ratio = 1
    constructor() {
      if (three.throwOnBuild) throw new Error('renderer refused')
      three.calls.push('new')
    }
    getPixelRatio() { return this.ratio }
    setPixelRatio(r: number) { this.ratio = r }
    setSize() { three.calls.push('setSize') }
    // What the mesh holds at the moment of the draw: its vertex colours.
    render(scene: InstanceType<typeof actual.Scene>) {
      const mesh = scene.children[0] as InstanceType<typeof actual.Mesh>
      three.last = { colours: Array.from(mesh.geometry.getAttribute('color').array as Float32Array) }
      three.calls.push('render')
    }
    forceContextLoss() { three.calls.push('forceContextLoss') }
    dispose() { three.calls.push('dispose') }
  }
  return { ...actual, WebGLRenderer: FakeRenderer }
})
const { createStage } = await import('../../../../src/renderer/components/orchestration-preview/scene')
const { Color } = await import('three')

let lost: boolean
let loseContext: ReturnType<typeof vi.fn>
let tokens: Record<string, string>
const TOKENS_DARK = { brand: '#3366ff', 'border-strong': '#222222', 'text-secondary': '#aaaaaa', 'text-muted': '#888888', 'surface-base': '#101010' }
const TOKENS_LIGHT = { brand: '#0000aa', 'border-strong': '#dddddd', 'text-secondary': '#444444', 'text-muted': '#666666', 'surface-base': '#ffffff' }

function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  const gl = { isContextLost: () => lost, getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext } : null) }
  canvas.getContext = vi.fn(() => gl) as unknown as typeof canvas.getContext
  document.body.appendChild(canvas)
  return canvas
}

beforeEach(() => {
  three.calls.length = 0
  three.throwOnBuild = false
  three.last = null
  lost = false
  loseContext = vi.fn()
  tokens = { ...TOKENS_DARK }
  vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ getPropertyValue: (name: string) => tokens[name.replace(/^--/, '')] ?? '' }) as unknown as CSSStyleDeclaration)
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const one = (active: boolean): Layout => ({
  w: 100,
  h: 100,
  wires: [{ id: 'a', active, path: '', points: [{ x: 10, y: 10 }, { x: 10, y: 60 }] }],
})
/** The first vertex of the first wire's line: its colour as three holds it. */
const lineColour = () => three.last!.colours.slice(0, 3)
const near = (got: number[], want: InstanceType<typeof Color>) => {
  expect(got[0]).toBeCloseTo(want.r, 5)
  expect(got[1]).toBeCloseTo(want.g, 5)
  expect(got[2]).toBeCloseTo(want.b, 5)
}

describe('the life of the context', () => {
  it('makes no stage when the browser gives no WebGL 2 context', () => {
    const canvas = document.createElement('canvas')
    canvas.getContext = vi.fn(() => null) as unknown as typeof canvas.getContext
    expect(createStage(canvas)).toBeNull()
    expect(three.calls).toEqual([])
  })

  it('asks for a low-power context that keeps no drawing buffer', () => {
    const canvas = makeCanvas()
    createStage(canvas)
    expect(canvas.getContext).toHaveBeenCalledWith('webgl2', expect.objectContaining({ powerPreference: 'low-power', preserveDrawingBuffer: false }))
  })

  it('lets the context go before it frees the renderer', () => {
    const stage = createStage(makeCanvas())!
    three.calls.length = 0
    stage.dispose()
    expect(three.calls).toEqual(['forceContextLoss', 'dispose'])
  })

  it('does not force a context that is already lost, and retires one that comes back after teardown', () => {
    const canvas = makeCanvas()
    const stage = createStage(canvas)!
    lost = true
    three.calls.length = 0
    stage.dispose()
    expect(three.calls).toEqual(['dispose'])
    expect(loseContext).not.toHaveBeenCalled()
    // The browser restores the lost context after the pane is gone: it is let go again at once.
    lost = false
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(loseContext).toHaveBeenCalledTimes(1)
    // Once: a second restore is no business of the scene's.
    canvas.dispatchEvent(new Event('webglcontextrestored'))
    expect(loseContext).toHaveBeenCalledTimes(1)
  })

  it('gives its context back, and says why, when the renderer cannot be built', () => {
    three.throwOnBuild = true
    expect(() => createStage(makeCanvas())).toThrow('renderer refused')
    expect(loseContext).toHaveBeenCalledTimes(1)
  })

  it('draws on demand: one render for one draw, and nothing between', () => {
    const stage = createStage(makeCanvas())!
    three.calls.length = 0
    stage.draw(one(true))
    expect(three.calls.filter((c) => c === 'render')).toHaveLength(1)
    expect(three.calls).not.toContain('forceContextLoss')
  })
})

describe('the colours follow the tokens', () => {
  it('reads the active wire from --brand fresh at every draw', () => {
    const stage = createStage(makeCanvas())!
    stage.draw(one(true))
    near(lineColour(), new Color(TOKENS_DARK.brand))
    // The theme flips on the document root alone: no rebuild, the next draw reads the new tokens.
    tokens = { ...TOKENS_LIGHT }
    stage.draw(one(true))
    near(lineColour(), new Color(TOKENS_LIGHT.brand))
    tokens = { ...TOKENS_DARK }
    stage.draw(one(true))
    near(lineColour(), new Color(TOKENS_DARK.brand))
  })
})

describe('P4: one token for an inactive wire, the one the SVG fallback draws', () => {
  const hex = (colours: number[]) => {
    const found = new Set<number>()
    for (let i = 0; i < colours.length; i += 3) found.add(new Color().fromArray(colours, i).getHex())
    return found
  }

  it('draws an inactive wire, and its ends, in --text-muted alone, and the ring round each end in the surface', () => {
    const stage = createStage(makeCanvas())!
    stage.draw(one(false))
    expect([...hex(three.last!.colours)].sort()).toEqual([new Color(TOKENS_DARK['text-muted']).getHex(), new Color(TOKENS_DARK['surface-base']).getHex()].sort())
  })

  it('reads the same token in the light theme, from the document\'s tokens at that draw', () => {
    const stage = createStage(makeCanvas())!
    tokens = { ...TOKENS_LIGHT }
    stage.draw(one(false))
    expect(hex(three.last!.colours).has(new Color(TOKENS_LIGHT['text-muted']).getHex())).toBe(true)
    expect(hex(three.last!.colours).has(new Color(TOKENS_LIGHT['text-secondary']).getHex())).toBe(false)
  })
})
