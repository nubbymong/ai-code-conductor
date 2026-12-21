// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane MACU42, PR 2, #787; the main session's ruling of 21 Dec 2026): Vision's browser starting for a
 * vision call is a real wait (up to 30 seconds), so Services draws it with the one waiting part, in the edge form the
 * approved Waiting status design gives a Services row: the line moving along the lower edge of the row's own line (the
 * row's lower edge while it is folded), and its quiet word on that line beside the pill. The Browser figure that also says Starting sits in the counters fold, which is
 * shut in the Simple view, and the row's pill says the MCP server's own state (Running), not the browser's: so the
 * part's word is on the row itself, seen with the fold shut (the recheck's MINOR 2). Every other state of the browser
 * (Idle, Running, a browser started from Services, Stopped, Off) is a still word and draws no line: a real wait moves,
 * the working marks stay still.
 */
import { describe, it, expect, afterEach } from 'vitest'
import React from 'react'
import { startKit, expectPart, type Kit } from './waiting-places-kit'
import { ServiceRow } from '../../../src/renderer/components/services/ServicesParts'
import { mcpServerRow } from '../../../src/main/services/service-registry'
import { VISION_BROWSER_STATES, type VisionBrowserState } from '../../../src/shared/service-health'
import { SERVICES_CSS } from '../../../src/renderer/components/services/servicesCss'

const NOW = 1_000_000
let kit: Kit | null = null

afterEach(() => { kit?.end(); kit = null })

/** The row as the Simple view draws it: folded (neither pressed open nor the Advanced view on) unless said. */
async function drawRow(browser: VisionBrowserState, view: { open?: boolean; advanced?: boolean } = {}): Promise<Kit> {
  kit = startKit()
  const s = mcpServerRow({ running: true, port: 19333, startedAt: NOW - 60_000, restarts: 0, browser })
  await kit.draw(<ServiceRow s={s} now={NOW} open={view.open ?? false} advanced={view.advanced ?? false} menuOpen={false} onToggle={() => {}} onMenu={() => {}} onRestart={() => {}} />)
  return kit
}

/** The body of one rule of the Services frame, comments left out. */
function ruleBody(selector: string): string {
  const bare = SERVICES_CSS.replace(/\/\*[\s\S]*?\*\//g, '')
  const at = bare.indexOf(`${selector} {`)
  expect(at, `the frame has a rule for ${selector}`).toBeGreaterThanOrEqual(0)
  return bare.slice(at + selector.length + 2, bare.indexOf('}', at))
}

describe('Services draws the browser starting with the waiting part', () => {
  it('the MCP server row, while the browser starts: the edge of the part, its moving light, the word Starting', async () => {
    const k = await drawRow('starting')
    // Nothing in the first 300 ms: a start that is quick never flashes.
    expect(k.q('[data-testid="services-browser-starting-wait"] .wt-light')).toBeNull()
    await k.tick(300)
    const part = expectPart(k.host, 'edge', 'Starting', 'services-browser-starting-wait')
    // The line runs along the lower edge of the row's own line (.svc-line is the part's positioned parent): the row's
    // lower edge while the row is folded. The part stands in the row's wrapper, a direct child of that line.
    expect(part.parentElement?.className).toBe('svc-wait')
    expect(part.parentElement?.parentElement?.className).toBe('svc-line')
    expect(part.closest('.svc-row')).not.toBeNull()
    expect(k.q('[data-testid="services-browser-starting-wait"] .wt-line.wt-edge')).not.toBeNull()
  })

  it('folded (neither open nor Advanced): the word Starting shows on the row itself, beside the pill, with the counters fold shut', async () => {
    const k = await drawRow('starting', { open: false, advanced: false })
    await k.tick(300)
    const part = expectPart(k.host, 'edge', 'Starting', 'services-browser-starting-wait')
    // The Browser figure that says Starting is in the fold, and the fold is shut: the pill beside the word says the server's own state.
    expect(k.q('[data-fold="more"]')?.getAttribute('data-open')).toBe('false')
    const word = part.querySelector('output')
    expect(word?.textContent).toBe('Starting')
    // The word is seen: not the reader-only form, and not inside a fold.
    expect(word?.className).not.toContain('sr-only')
    expect(word?.closest('[data-fold]')).toBeNull()
    // On the row's own line, with the state pill: the word beside the moving line.
    const line = word!.closest('.svc-line')
    expect(line, 'the word is on the row\'s own line').not.toBeNull()
    expect(line!.querySelector('.svc-st'), 'the state pill is on that line').not.toBeNull()
    // The row styles its own wrapper of the part (the size of its word on the line), never the part's own classes.
    const wrapper = part.parentElement
    expect(wrapper?.className, 'the part stands in the row\'s own wrapper').toBe('svc-wait')
    expect(wrapper?.parentElement, 'that wrapper is a child of the row\'s line').toBe(line)
  })

  it('the row\'s wrapper keeps the late word and the seconds apart: a flex row with its own gap, never the part\'s classes', () => {
    // After 5 s the part draws its word and the seconds side by side (the part's root is display: contents and its seconds
    // carry no margin), so with no gap on the wrapper they read as one: "Still starting12 s".
    const body = ruleBody('.svc-panel .svc-wait')
    expect(body).toMatch(/display:\s*inline-flex/)
    expect(body).toMatch(/align-items:\s*center/)
    expect(body).toMatch(/gap:\s*\d+px/)
    expect(SERVICES_CSS.replace(/\/\*[\s\S]*?\*\//g, ''), 'a place styles its own wrapper, never the part').not.toMatch(/\.wt-/)
  })

  it('unfolded (Advanced): the same part in the same place, once', async () => {
    const k = await drawRow('starting', { advanced: true })
    await k.tick(300)
    const part = expectPart(k.host, 'edge', 'Starting', 'services-browser-starting-wait')
    expect(part.querySelector('output')?.closest('.svc-line')).not.toBeNull()
    // Unfolded, the row's own line is not the row's lower edge: the moving line runs under the name line, above the counters.
    expect(part.parentElement?.parentElement?.className).toBe('svc-line')
    expect(k.host.querySelectorAll('[data-testid="services-browser-starting-wait"]')).toHaveLength(1)
  })

  it.each(VISION_BROWSER_STATES.filter((s) => s !== 'starting'))('the browser %s: a still word, no line', async (state) => {
    const k = await drawRow(state)
    await k.tick(6000)
    expect(k.q('[data-wait-form]')).toBeNull()
    expect(k.q('.wt-light')).toBeNull()
  })
})
