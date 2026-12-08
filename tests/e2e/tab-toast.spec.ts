/**
 * planning #553 (2.1.3-beta.32, lane L19): a tab's notice is its toast, a lip
 * out of the top-left corner of its status line, and it takes no room. The
 * owner, 8 Dec 2026: "I dont like the way you have done these notifications
 * moving the statusline up - notifications are good but the way you show
 * them should be a toast coming out of the top left of the status bar and
 * should look more blended with the app". Approved as the "Notices and
 * dialogs" mockup v1 (canvas 08b4724ed85379c60447085e).
 *
 * jsdom lays nothing out (tests/unit/renderer/tab-toast.test.tsx pins the
 * structure and the stylesheet's rules), so this measures it here, in the
 * real app with its real stylesheet, with a probe built from the classes the
 * toast and the strip draw with (as session-strip-1280.spec.ts does): the
 * terminal, the toast's anchor, the strip (STRIP_CLASS) and the command row,
 * in a column as App draws them. The terminal, the strip and the command row
 * are measured before a toast, while it is up and after it went: none of
 * them moves. The old in-flow bar (PasteHint at b8abe4691, between the strip
 * and the command row) is measured first in the same column and must move
 * the strip, so a pass can never come from a measurement that cannot fail.
 *
 * It also saves the shots the review compares with the mockup's states: an
 * info toast ("Image paste not available here"), Disconnected with Reconnect
 * and no More (as the mockup draws it), and a canvas decision not delivered
 * with Send again, More and the needs-you icon's beat, to TAB_TOAST_E2E_OUT
 * (default test-results/tab-toast).
 *
 * Review fix round 1: no Browser pane case here. A native pane (a
 * WebContentsView) is not in the page's DOM and not in its screenshots, so
 * nothing here can see it paint over the toast; what it is told is pinned
 * where it is decided, the bounds sent to main while a toast is up
 * (tests/unit/renderer/webview-pane-toast-band.test.tsx). This spec is not
 * in CI yet: .github/workflows/ci.yml is lane L11's file, and the wiring is
 * handed over to it (the lane's fragment, CONTEXT.d).
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import { STRIP_CLASS } from '../../src/renderer/components/session-strip-layout'

const OUT = process.env.TAB_TOAST_E2E_OUT ?? path.resolve(__dirname, '../../test-results/tab-toast')
/** The toast's rise and fall, and some to spare. */
const SETTLE_MS = 400

let ctx: IsolatedApp
let page: IsolatedApp['page']

test.beforeAll(async () => {
  fs.mkdirSync(OUT, { recursive: true })
  ctx = await launchIsolatedApp()
  page = ctx.page
  await page.setViewportSize({ width: 1280, height: 768 }).catch(() => {})
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

type Box = { x: number; y: number; width: number; height: number }
type Boxes = { term: Box; strip: Box; row: Box }

interface Notice { tone: 'info' | 'ok' | 'needs' | 'error'; icon?: 'off'; text: string; hint?: string; act?: string; more?: boolean }

/** The probe: the column App draws below the tab row, with the toast as
 *  TabToast draws it (closed until `open`). */
async function mountProbe(notice: Notice, strip: string): Promise<void> {
  await page.evaluate(({ notice, strip }) => {
    document.getElementById('tab-toast-probe')?.remove()
    const col = document.createElement('div')
    col.id = 'tab-toast-probe'
    col.setAttribute('data-probe', 'col')
    Object.assign(col.style, { position: 'fixed', left: '0', top: '0', width: '1024px', height: '360px', display: 'flex', flexDirection: 'column', zIndex: '2147483000', background: 'var(--surface-sunken)' })
    const term = document.createElement('div')
    term.setAttribute('data-probe', 'term')
    Object.assign(term.style, { flex: '1 1 auto', minHeight: '0', background: 'var(--surface-sunken)', fontFamily: "'JetBrains Mono', monospace", fontSize: '13px', color: 'var(--text-secondary)', padding: '8px 12px' })
    term.textContent = '> claude'
    const anchor = document.createElement('div')
    anchor.className = 'tab-toast-anchor'
    anchor.setAttribute('data-probe', 'anchor')
    const clip = document.createElement('div')
    clip.className = 'tab-toast-clip'
    const toast = document.createElement('div')
    toast.className = 'tab-toast'
    toast.setAttribute('role', 'status')
    toast.setAttribute('data-tone', notice.tone)
    toast.setAttribute('data-probe', 'toast')
    const ns = 'http://www.w3.org/2000/svg'
    const icon = document.createElementNS(ns, 'svg')
    icon.setAttribute('class', notice.tone === 'needs' ? 'tab-toast-ico tab-toast-beat' : 'tab-toast-ico')
    icon.setAttribute('fill', 'none')
    icon.setAttribute('stroke', 'currentColor')
    icon.setAttribute('stroke-linecap', 'round')
    const paths: string[] = notice.icon === 'off' ? ['M1.5 12h5M17.5 12h5M9 9l6 6M15 9l-6 6'] : ['M8 7.4v3.6M8 5h.01']
    icon.setAttribute('viewBox', notice.icon === 'off' ? '0 0 24 24' : '0 0 16 16')
    icon.setAttribute('stroke-width', notice.icon === 'off' ? '2.5' : '1.5')
    if (notice.icon !== 'off') { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', '8'); c.setAttribute('cy', '8'); c.setAttribute('r', '6.4'); icon.appendChild(c) }
    for (const d of paths) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); icon.appendChild(p) }
    const inner = document.createElement('span')
    inner.className = 'tab-toast-in'
    const t = document.createElement('span')
    t.className = 'tab-toast-t'
    t.textContent = notice.text
    inner.append(icon, t)
    if (notice.hint) { const h = document.createElement('span'); h.className = 'tab-toast-h'; h.textContent = notice.hint; inner.appendChild(h) }
    if (notice.act || notice.more) {
      const cap = document.createElement('span')
      cap.className = 'tab-toast-cap'
      if (notice.act) { const b = document.createElement('button'); b.className = 'tab-toast-act'; b.textContent = notice.act; cap.appendChild(b) }
      if (notice.more) {
        const m = document.createElement('button')
        m.className = 'tab-toast-more'
        m.setAttribute('aria-label', 'More')
        const dots = document.createElementNS(ns, 'svg')
        dots.setAttribute('viewBox', '0 0 16 16')
        dots.setAttribute('fill', 'currentColor')
        for (const cx of ['3.2', '8', '12.8']) { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', cx); c.setAttribute('cy', '8'); c.setAttribute('r', '1.4'); dots.appendChild(c) }
        m.appendChild(dots)
        cap.appendChild(m)
      }
      inner.appendChild(cap)
    }
    toast.appendChild(inner)
    clip.appendChild(toast)
    anchor.appendChild(clip)
    const band = document.createElement('div')
    band.className = strip
    band.setAttribute('data-probe', 'strip')
    Object.assign(band.style, { background: 'var(--surface-raised)', color: 'var(--text-on-chrome)', borderColor: 'var(--border-subtle)' })
    band.textContent = 'Opus 5.5   42%   5h 31%   Weekly 12%'
    const row = document.createElement('div')
    row.setAttribute('data-probe', 'row')
    Object.assign(row.style, { height: '38px', flex: 'none', background: 'var(--surface-chrome)', borderTop: '1px solid var(--border-subtle)' })
    col.append(term, anchor, band, row)
    document.body.appendChild(col)
  }, { notice, strip })
  await page.waitForTimeout(100)
}

async function boxes(): Promise<Boxes> {
  const of = async (name: string) => (await page.locator(`[data-probe="${name}"]`).boundingBox())!
  return { term: await of('term'), strip: await of('strip'), row: await of('row') }
}

async function setOpen(open: boolean): Promise<void> {
  await page.evaluate((open) => {
    const toast = document.querySelector('[data-probe="toast"]')!
    if (open) toast.setAttribute('data-open', '')
    else toast.removeAttribute('data-open')
  }, open)
  await page.waitForTimeout(SETTLE_MS)
}

const same = (a: Boxes, b: Boxes) => {
  for (const k of ['term', 'strip', 'row'] as const) {
    for (const d of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k][d] - b[k][d]), `${k}.${d}`).toBeLessThan(0.5)
  }
}

test('the old in-flow bar moved the strip up: the measurement can fail', async () => {
  await mountProbe({ tone: 'info', text: 'Image paste not available here' }, STRIP_CLASS)
  const before = await boxes()
  // PasteHint at b8abe4691: a row of its own in the page between the strip
  // and the command row.
  await page.evaluate(() => {
    const bar = document.createElement('div')
    bar.setAttribute('role', 'status')
    Object.assign(bar.style, { padding: '4px 8px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '6px', borderTop: '1px solid var(--border-subtle)', background: 'var(--surface-chrome)' })
    bar.textContent = 'Image paste into this session is not available yet.'
    const row = document.querySelector('[data-probe="row"]')!
    row.parentElement!.insertBefore(bar, row)
  })
  await page.waitForTimeout(100)
  const withBar = await boxes()
  expect(before.strip.y - withBar.strip.y).toBeGreaterThan(10)
  expect(before.term.height - withBar.term.height).toBeGreaterThan(10)
})

test('a toast moves nothing: the terminal, the strip and the command row stay where they were', async () => {
  await mountProbe({ tone: 'info', text: 'Image paste not available here' }, STRIP_CLASS)
  const before = await boxes()
  await setOpen(true)
  const during = await boxes()
  same(before, during)
  // It rises out of the strip's top-left corner: its left edge is the
  // strip's, its foot overlaps the strip's top edge by its border, and it
  // stands one row (29 px) above it, over the terminal's foot.
  const toast = (await page.locator('[data-probe="toast"]').boundingBox())!
  expect(Math.abs(toast.x - during.strip.x)).toBeLessThan(0.5)
  expect(Math.abs(toast.y + toast.height - (during.strip.y + 1))).toBeLessThan(0.5)
  expect(Math.abs(toast.height - 29)).toBeLessThan(0.5)
  expect(toast.width).toBeLessThan(during.strip.width / 2)
  expect(await page.locator('[data-probe="toast"]').evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  await page.locator('[data-probe="col"]').screenshot({ path: path.join(OUT, 'tab-toast-info.png') })
  await setOpen(false)
  same(before, await boxes())
  // Back in the line: nothing of it shows above the strip.
  expect(await page.locator('[data-probe="toast"]').evaluate((el) => getComputedStyle(el).visibility)).toBe('hidden')
})

test('Disconnected with Reconnect: the same lip, its action alone in the capsule (no More, as the mockup draws it); nothing moves', async () => {
  await mountProbe({ tone: 'error', icon: 'off', text: 'Disconnected', act: 'Reconnect' }, STRIP_CLASS)
  const before = await boxes()
  await setOpen(true)
  same(before, await boxes())
  const cap = (await page.locator('.tab-toast-cap').boundingBox())!
  const toast = (await page.locator('[data-probe="toast"]').boundingBox())!
  expect(cap.x + cap.width).toBeLessThanOrEqual(toast.x + toast.width)
  expect(Math.abs(cap.height - 20)).toBeLessThan(0.5)
  expect(await page.locator('.tab-toast-more').count()).toBe(0)
  await page.locator('[data-probe="col"]').screenshot({ path: path.join(OUT, 'tab-toast-disconnected.png') })
})

test('a canvas decision not delivered: Send again and More in one capsule, the needs-you icon beats; nothing moves', async () => {
  await mountProbe({ tone: 'needs', text: 'Review 1 not delivered', hint: 'agent busy', act: 'Send again', more: true }, STRIP_CLASS)
  const before = await boxes()
  await setOpen(true)
  same(before, await boxes())
  const cap = (await page.locator('.tab-toast-cap').boundingBox())!
  const toast = (await page.locator('[data-probe="toast"]').boundingBox())!
  expect(cap.x + cap.width).toBeLessThanOrEqual(toast.x + toast.width)
  expect(await page.locator('.tab-toast-more').count()).toBe(1)
  const beat = await page.locator('[data-probe="toast"] .tab-toast-ico').evaluate((el) => {
    const s = getComputedStyle(el)
    return { name: s.animationName, count: s.animationIterationCount }
  })
  expect(beat).toEqual({ name: 'tab-toast-beat', count: '3' })
  await page.locator('[data-probe="col"]').screenshot({ path: path.join(OUT, 'tab-toast-review.png') })
})

test('motion off: no rise, it is in place at once', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  try {
    await mountProbe({ tone: 'info', text: 'Image paste not available here' }, STRIP_CLASS)
    const toast = page.locator('[data-probe="toast"]')
    expect(await toast.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
    expect(await toast.evaluate((el) => getComputedStyle(el).transitionDuration.split(',').every((d) => parseFloat(d) === 0))).toBe(true)
  } finally {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
  }
})
