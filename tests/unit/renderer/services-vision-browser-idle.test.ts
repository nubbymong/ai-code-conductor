/**
 * 2.1.3-beta.42 (lane MACU42, PR 2, #787): Vision's browser starts at the first
 * vision call, so most of the time nothing has needed it. Services says so on
 * the MCP server row, in one still word, and it is not a fault:
 *
 *  - main puts where the browser is on the row (mcpServerRow), and only the MCP
 *    server's row;
 *  - the row's fold shows it as Browser: Idle, Starting, Running, Stopped or Off,
 *    each with a hover line, in the counters where the row's other figures are;
 *  - Idle takes nothing from the row's pill: a running server stays running, in
 *    the ok tone, with no restart offered that was not, no reason, no relaunch.
 *    The approved Waiting status look is a still word (600 weight, grey, amber
 *    only for something to press, no red); the row has no motion for Idle.
 */
import { describe, it, expect } from 'vitest'
import { mcpServerRow } from '../../../src/main/services/service-registry'
import { createInitialHealth, SERVICE_ID, VISION_BROWSER_STATES, VISION_BROWSER_WORD, VISION_BROWSER_HINT, type ServiceHealth } from '../../../src/shared/service-health'
import { serviceFigures, serviceState, serviceReason, relaunchOf, restartOf } from '../../../src/renderer/components/services/servicesModel'

const NOW = 1_000_000
const mcp = (over: Partial<ServiceHealth> = {}): ServiceHealth => ({ ...mcpServerRow({ running: true, port: 19333, startedAt: NOW - 60_000, restarts: 0 }), ...over })

describe('the row carries where the browser is', () => {
  it.each(VISION_BROWSER_STATES)('main puts %s on the MCP server row', (state) => {
    expect(mcpServerRow({ running: true, port: 19333, browser: state }).browser).toBe(state)
  })

  it('a row main gave no state for has none (nothing is drawn for it)', () => {
    expect(mcpServerRow({ running: true, port: 19333 }).browser).toBeUndefined()
  })

  it('no other row has it', () => {
    expect(createInitialHealth(SERVICE_ID.hooks, 'Hooks gateway', 'utility-process').browser).toBeUndefined()
  })
})

describe('the fold shows it, in the counters', () => {
  it.each(VISION_BROWSER_STATES)('%s: a Browser figure with its word and its hover line', (state) => {
    const figure = serviceFigures(mcp({ browser: state }), NOW).find((f) => f.k === 'Browser')
    expect(figure).toEqual({ k: 'Browser', v: VISION_BROWSER_WORD[state], title: VISION_BROWSER_HINT[state], wide: true })
  })

  it('Idle reads Idle, and its hover line says when it starts and when it ends', () => {
    const figure = serviceFigures(mcp({ browser: 'idle' }), NOW).find((f) => f.k === 'Browser')!
    expect(figure.v).toBe('Idle')
    expect(figure.title).toContain('first vision call')
    expect(figure.title).toContain('15 minutes')
  })

  it('the figure is not hot (no amber): only the jank counter says hot, and not for this', () => {
    const f = serviceFigures(mcp({ browser: 'idle' }), NOW).find((x) => x.k === 'Browser')!
    expect(f.hot).toBeUndefined()
  })

  it('the row\'s other figures stay, in the order they were: Port, Up, Restarts, then Jank', () => {
    const keys = serviceFigures(mcp({ browser: 'idle' }), NOW).map((f) => f.k)
    expect(keys).toEqual(['Port', 'Up', 'Restarts', 'Jank', 'Browser'])
  })

  it('without the state, the row has no Browser figure (a build whose main gave none)', () => {
    expect(serviceFigures(mcp(), NOW).some((f) => f.k === 'Browser')).toBe(false)
  })

  it('no other service shows one', () => {
    const hooks = { ...createInitialHealth(SERVICE_ID.hooks, 'Hooks gateway', 'utility-process'), browser: 'idle' as const }
    expect(serviceFigures(hooks, NOW).some((f) => f.k === 'Browser')).toBe(false)
  })
})

describe('Idle is not a fault', () => {
  it.each(VISION_BROWSER_STATES)('with the browser %s the running server still reads running, in the ok tone, with no reason and no relaunch', (state) => {
    const row = mcp({ browser: state })
    expect(serviceState(row)).toEqual({ tone: 'ok', word: 'running' })
    expect(serviceReason(row)).toBeNull()
    expect(relaunchOf(row)).toBe(false)
    expect(restartOf(row)).toEqual(restartOf(mcp()))
  })

  it('a server that is down still says so, whatever the browser says', () => {
    const down = { ...mcpServerRow({ running: false, port: 0, startError: { message: 'listen EADDRINUSE', ts: 77 }, browser: 'idle' }) }
    expect(serviceState(down).tone).toBe('needs')
    expect(relaunchOf(down)).toBe(true)
  })
})
