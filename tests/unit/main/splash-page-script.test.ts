// @vitest-environment jsdom
// The splash page's script (2.1.3-beta.42, WAIT42 PR 6, #825), run as the window runs it, with three.js stood in for: what the address asks for
// (?still=1, ?readings=1, #dock) and what comes of it. No WebGL exists here, and none is needed: the forms that need none are the ones tested.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SPLASH_DOCK_MS, SPLASH_MIN_MS } from '../../../src/main/splash-plan'

const dir = join(__dirname, '../../../resources/splash')
const html = readFileSync(join(dir, 'index.html'), 'utf-8').replace(/\r\n/g, '\n')
const SCRIPT = readFileSync(join(dir, 'splash.js'), 'utf-8').replace(/\r\n/g, '\n')
const bodyHtml = html.slice(html.indexOf('<body class="nojs">') + '<body class="nojs">'.length, html.indexOf('<script type="text/x-logo-src"'))

const made = vi.hoisted(() => ({ renderers: 0 }))
vi.mock('../../../resources/splash/three.module.min.js', () => ({
  WebGLRenderer: function () { made.renderers++; throw new Error('no graphics in a test') },
}))
const started = vi.hoisted(() => ({ readings: 0 }))
vi.mock('../../../resources/splash/splash-readings.js', () => ({
  startReadings: () => { started.readings++; return { beginGpu() {}, endGpu() {}, frame() {}, stop() {} } },
}))

const card = (): HTMLElement => document.getElementById('splash')!
async function run(address: string): Promise<void> {
  window.history.replaceState(null, '', address)
  document.body.className = 'nojs'
  document.body.innerHTML = bodyHtml
  vi.resetModules()
  await import('../../../resources/splash/splash.js')
  await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => {
  made.renderers = 0
  started.readings = 0
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  ;(window as unknown as { WebGLRenderingContext: unknown }).WebGLRenderingContext = function () { /* a stand-in: the page asks only whether it exists */ }
  ;(window as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = () => 1
})
afterEach(() => {
  delete (window as unknown as { WebGLRenderingContext?: unknown }).WebGLRenderingContext
  vi.restoreAllMocks()
})

describe('the page, started', () => {
  it('takes .nojs off the body once its script runs, and keeps its card', async () => {
    await run('/index.html?build=x')
    expect(document.body.classList.contains('nojs')).toBe(false)
    expect(card()).not.toBeNull()
  })

  it('a card that cannot start WebGL shows the finished mark at once (the .nofx form) and says so on the console only', async () => {
    await run('/index.html')
    expect(made.renderers).toBe(1)
    expect(card().hasAttribute('data-nofx')).toBe(true)
    expect(Number(document.getElementById('sp-ring')!.style.opacity)).toBe(1)
    expect(Number(document.getElementById('sp-ai')!.style.opacity)).toBe(1)
  })

  it('the still form (?still=1) never makes a WebGL context at all, and shows the finished mark', async () => {
    await run('/index.html?build=x&still=1')
    expect(made.renderers).toBe(0)
    expect(card().hasAttribute('data-nofx')).toBe(true)
    expect(Number(document.getElementById('sp-word')!.style.opacity)).toBe(1)
  })

  it('a flag that is not exactly 1 is no flag', async () => {
    for (const bad of ['still=0', 'still=true', 'still=', 'still=11', 'Still=1']) {
      made.renderers = 0
      await run('/index.html?' + bad)
      expect(made.renderers, bad).toBe(1)
    }
  })
})

describe('the hand-over: #dock', () => {
  it('a hash change to #dock sends the mark to the cover\'s place: the word and the build line go, the mark is where the line\'s block leaves room for it', async () => {
    await run('/index.html?still=1')
    expect(card().hasAttribute('data-dock')).toBe(false)
    window.location.hash = '#dock'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(card().hasAttribute('data-dock')).toBe(true)
    // docked: the mark sits on the 40 x 40 place, scaled to it (no layout here, so the page's own numbers: x 340, y 165)
    const ring = document.getElementById('sp-ring')!.style.transform
    expect(ring).toMatch(/^translate\(.+px,.+px\) scale\(/)
    expect(Number(document.getElementById('sp-word')!.style.opacity)).toBe(0)
  })

  it('any other hash does nothing', async () => {
    await run('/index.html?still=1')
    window.location.hash = '#other'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(card().hasAttribute('data-dock')).toBe(false)
  })

  it('a page loaded with #dock already in its address docks at once', async () => {
    await run('/index.html?still=1#dock')
    expect(card().hasAttribute('data-dock')).toBe(true)
  })

  it('the 450 ms of the glide are main\'s dock time, and the mark has formed well inside the show\'s 5.2 s', () => {
    expect(SCRIPT).toMatch(new RegExp(`const DOCK_MS = ${SPLASH_DOCK_MS}\\b`))
    const formed = Number(/const FORMED_MS = (\d+)/.exec(SCRIPT)?.[1])
    expect(formed).toBeGreaterThan(0)
    expect(formed).toBeLessThan(SPLASH_MIN_MS)
  })
})

describe('the readings: off unless asked for', () => {
  it('without ?readings=1 the readings module is never loaded', async () => {
    await run('/index.html?still=1')
    expect(started.readings).toBe(0)
  })

  it('with ?readings=1 it is loaded once', async () => {
    await run('/index.html?still=1&readings=1')
    expect(started.readings).toBe(1)
  })

  it('main asks for them only when CCC_SPLASH_READINGS is 1 (source)', () => {
    const win = readFileSync(join(__dirname, '../../../src/main/splash-readings.ts'), 'utf-8')
    expect(win).toMatch(/process\.env\.CCC_SPLASH_READINGS === '1'/)
  })
})

describe('the script, as written', () => {
  it('has the particle count in one constant, and no other place that names a count', () => {
    expect(SCRIPT.match(/const PARTICLES = \d+/g)).toHaveLength(1)
    expect(SCRIPT.match(/\b14000\b/g)).toHaveLength(1)
  })

  it('reaches nothing outside the page: no network, no storage, no globals left for another script, no dynamic import but its own readings', () => {
    const code = SCRIPT.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n')
    expect(code).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|eval\s*\(|new Function/)
    expect(code).not.toMatch(/window\.__/)
    expect(code.match(/import\s*\(/g)).toHaveLength(1)
    expect(code).toMatch(/import\('\.\/splash-readings\.js'\)/)
  })
})
