// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { splashBuildQuery, SPLASH_BUILD_QUERY_KEY } from '../../../src/main/splash-info'
import { formatBuildIdentity } from '../../../src/shared/build-identity'

/**
 * #384 — the boot splash shows the build identity in clear text.
 *
 * Main hands the line over as the `build` query parameter of the file:// URL
 * (the page has a strict CSP: no inline script, no preload), and the static
 * page's splash-info.js prints it into #buildinfo. This drives the REAL
 * resources/splash/splash-info.js against a jsdom document carrying that
 * query, so the script that ships is the script under test.
 */
const repoRoot = join(__dirname, '../../..')
const splashDir = join(repoRoot, 'resources', 'splash')
const html = readFileSync(join(splashDir, 'index.html'), 'utf-8')
const infoScript = readFileSync(join(splashDir, 'splash-info.js'), 'utf-8')

function runSplashInfo(search: string): HTMLElement {
  document.body.innerHTML = '<div id="buildinfo" hidden></div>'
  window.history.replaceState(null, '', `/index.html${search}`)
  // The same classic-script evaluation the browser does for <script src>.
  // eslint-disable-next-line no-new-func
  new Function(infoScript)()
  return document.getElementById('buildinfo')!
}

describe('splashBuildQuery (main → splash URL) (#384)', () => {
  it('is the build identity line under the `build` key', () => {
    const q = splashBuildQuery({ version: '2.1.0-beta.17', sha: '3a1b2e2', buildTime: '2026-08-22T14:03:00Z' })
    expect(SPLASH_BUILD_QUERY_KEY).toBe('build')
    expect(q).toEqual({ build: 'v2.1.0-beta.17 · beta · build 3a1b2e2 · 2026-08-22' })
  })

  it('uses the SAME formatter as Settings → About (identical strings)', () => {
    const input = { version: '2.2.0-rc.1', sha: 'abcdef0', buildTime: '2026-09-01T00:00:00Z' }
    expect(splashBuildQuery(input).build).toBe(formatBuildIdentity(input))
  })

  it('a dev build still produces a line (never empty, never "undefined")', () => {
    const q = splashBuildQuery({ version: '2.1.0-beta.17' })
    expect(q.build).toBe('v2.1.0-beta.17 · beta · build dev')
    expect(q.build).not.toMatch(/undefined/)
  })
})

describe('resources/splash/index.html carries the build line slot (#384)', () => {
  it('has the #buildinfo element, hidden until the script fills it', () => {
    expect(html).toMatch(/<div id="buildinfo" hidden><\/div>/)
  })
  it('loads splash-info.js as a classic script BEFORE the three.js module', () => {
    const info = html.indexOf('<script src="./splash-info.js"></script>')
    const mod = html.indexOf('<script type="module" src="./splash.js"></script>')
    expect(info).toBeGreaterThan(-1)
    expect(mod).toBeGreaterThan(info)
  })
  it('styles the line small and muted (not part of the animated layers)', () => {
    expect(html).toMatch(/#buildinfo\{[^}]*position:fixed/)
    expect(html).toMatch(/#buildinfo\{[^}]*pointer-events:none/)
  })
  it('the CSP still forbids inline script (the line arrives via the URL, not an inline <script>)', async () => {
    expect(html).not.toMatch(/script-src[^;"]*'unsafe-inline'/)
    // Any INLINE executable <script>, judged on PARSED attributes: a raw-text
    // lookahead could be fooled by an attribute VALUE containing `src=`. A script
    // is inert only when it has a src attribute or a non-JavaScript type, such as
    // the text/x-logo-src data block (CodeQL #15; Copilot round 4, 2.1.1).
    const { JSDOM } = await import('jsdom')
    const scripts = [...new JSDOM(html).window.document.querySelectorAll('script')]
    // The HTML spec's JavaScript MIME essence list; parameters ("; charset=utf-8")
    // are stripped before comparing, as a browser does. An absent/empty type and
    // `module` are executable too.
    const JS_MIME_ESSENCE = new Set([
      'application/ecmascript', 'application/javascript', 'application/x-ecmascript', 'application/x-javascript',
      'text/ecmascript', 'text/javascript', 'text/javascript1.0', 'text/javascript1.1', 'text/javascript1.2',
      'text/javascript1.3', 'text/javascript1.4', 'text/javascript1.5', 'text/jscript', 'text/livescript',
      'text/x-ecmascript', 'text/x-javascript',
    ])
    const isExecutableType = (type: string | null): boolean => {
      const essence = (type ?? '').split(';')[0].trim().toLowerCase()
      return essence === '' || essence === 'module' || JS_MIME_ESSENCE.has(essence)
    }
    const inlineExecutable = scripts.filter((el) => !el.hasAttribute('src') && isExecutableType(el.getAttribute('type')))
    expect(inlineExecutable.map((el) => el.outerHTML.slice(0, 80))).toEqual([])
    expect(scripts.length, 'the page still has its script tags').toBeGreaterThanOrEqual(2)
  })
})

describe('resources/splash/splash-info.js (#384)', () => {
  beforeEach(() => { document.body.innerHTML = '' })

  it('prints the `build` query value into #buildinfo and un-hides it', () => {
    const line = 'v2.1.0-beta.17 · beta · build 3a1b2e2 · 2026-08-22'
    const el = runSplashInfo('?' + new URLSearchParams({ build: line }).toString())
    expect(el.textContent).toBe(line)
    expect(el.hasAttribute('hidden')).toBe(false)
  })

  it('round-trips the exact query main builds (Electron loadFile encodes the same way)', () => {
    const q = splashBuildQuery({ version: '2.1.0-beta.17', sha: '3a1b2e2', buildTime: '2026-08-22T14:03:00Z' })
    const el = runSplashInfo('?' + new URLSearchParams(q).toString())
    expect(el.textContent).toBe('v2.1.0-beta.17 · beta · build 3a1b2e2 · 2026-08-22')
  })

  it('treats the value as text, never markup', () => {
    const el = runSplashInfo('?' + new URLSearchParams({ build: '<img src=x onerror=alert(1)>' }).toString())
    expect(el.children.length).toBe(0)
    expect(el.textContent).toBe('<img src=x onerror=alert(1)>')
  })

  it('stays hidden when there is no query (e.g. the page opened by hand)', () => {
    const el = runSplashInfo('')
    expect(el.textContent).toBe('')
    expect(el.hasAttribute('hidden')).toBe(true)
  })

  it('does nothing (and does not throw) when the slot is missing', () => {
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/index.html?build=x')
    // eslint-disable-next-line no-new-func
    expect(() => new Function(infoScript)()).not.toThrow()
  })
})

// The line's light runs on the clock (WAIT42 PR 6, design 8.2). Both pages, this one and the Restoring cover's, start their light at minus
// (Date.now() mod 1600) ms with no message between them, so the two are at the same place of the travel when the mark docks. The page sets it in
// the classic script, which runs at parse time, before the first frame and without waiting for three.js (or surviving it: a card with no WebGL
// still gets its light in step).
describe('resources/splash/splash-info.js starts the line\'s light on the clock', () => {
  const lightOf = (): HTMLElement => document.querySelector('.wt-light') as HTMLElement
  function runWith(now: number, markup = '<span class="wt-line"><span class="wt-light"></span></span><div id="buildinfo" hidden></div>'): void {
    document.body.innerHTML = markup
    window.history.replaceState(null, '', '/index.html?build=x')
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now)
    try {
      // eslint-disable-next-line no-new-func
      new Function(infoScript)()
    } finally {
      spy.mockRestore()
    }
  }

  it('minus the clock modulo the light\'s cycle, in milliseconds', () => {
    runWith(5_000_123)
    expect(lightOf().style.animationDelay).toBe('-123ms')
  })

  it.each([[1_600_000, '-0ms'], [1_600_001, '-1ms'], [1_601_599, '-1599ms'], [123_456_789_012, `-${123_456_789_012 % 1600}ms`]])('at %s the delay is %s', (now, want) => {
    runWith(now as number)
    expect(lightOf().style.animationDelay).toBe(want)
  })

  it('is the cycle the page\'s CSS gives the light: 1.6 s', () => {
    const rule = html.match(/\.wt-light\{[^}]*\}/)?.[0] ?? ''
    expect(rule).toMatch(/animation:wt-run 1\.6s linear infinite/)
  })

  it('is set although the build line\'s slot is missing, and the build line is still printed when the light is missing', () => {
    runWith(5_000_123, '<span class="wt-light"></span>')
    expect(lightOf().style.animationDelay).toBe('-123ms')
    runWith(5_000_123, '<div id="buildinfo" hidden></div>')
    expect(document.getElementById('buildinfo')!.textContent).toBe('x')
  })
})
