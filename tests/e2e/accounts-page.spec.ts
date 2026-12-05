/**
 * The Accounts page's layout (nubbymong/aicc_planning#499, the neatness pass
 * of the approved design; one shape for every closed line, #517), measured
 * on the real page in the built app with its real stylesheet. It replaces
 * account-usage-grid.spec.ts, which measured the Account usage page's card
 * grid.
 *
 * jsdom lays nothing out: the unit tests pin that the page draws with the
 * layout constants (accounts-page.test.tsx), and this measures what they give.
 * The app is seeded with three Claude Code account profiles (no readings, so
 * each line says so in one line of words), the rail's Accounts button opens
 * the page, and one line is opened so its sign-in layers show. The page body
 * is then set to each width from 860 to 1600 px in 20 px steps (the window
 * itself is at least 1280 px wide, src/main/index.ts, so the body's own width
 * stands in for a narrower page), and at each width:
 *  - the layout is wide from WIDE_FROM_PX, folded below it;
 *  - the Account heading's text, every name, every email and every group
 *    title share one left edge (the 34 px gutter; an account's roles follow
 *    its email on the same line, so they have no edge of their own);
 *  - every closed line is 64 px high (LINE_HEIGHTS_PX);
 *  - each sign-in layer is one 28 px line (nothing wraps under its label;
 *    the seed has no claude.ai session, whose "Signed in as" line would make
 *    that layer two lines by design);
 *  - the Usage column keeps its USAGE_FLOOR_PX;
 *  - the header row is its one 24 px line (COLUMNS_ROW_PX: no wait shows,
 *    the seed has no reading), and no heading in it runs past its bottom
 *    edge (planning #518: the row grows with a wrapped wait rather than let
 *    it run over its rule; accounts-widths.test.ts measures the wait);
 *  - no reset time is cut (none shows with this seed: the accounts have no
 *    reading, and one cannot be seeded without signing an account in, so
 *    accounts-widths.test.ts measures every value in the page's font);
 *  - nothing in the body runs past its right edge.
 * One fault case first shows the edge measure sees a name off the gutter, so
 * a pass cannot come from a measure that never sees a difference.
 *
 * A closed line's toggle is stretched over the whole line and takes every
 * pointer event on it, so the text under it shows no tooltip of its own
 * (#517 UX review). The last test points at the long email, which is cut, and
 * expects the toggle to carry it whole as its title (titleOfCutUnder). A
 * plain `hover()` would refuse, because the toggle intercepts the pointer
 * there: that interception is the point, so it is forced.
 *
 * It runs on CI in the Snap e2e job (ci.yml, the Windows runner) on a dispatch
 * with snap_e2e, after the Snap check; no pull request or push runs it.
 */
import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import { COLUMNS_ROW_PX, FORM_ROW_PX, LINE_HEIGHTS_PX, USAGE_FLOOR_PX, WIDE_FROM_PX } from '../../src/renderer/components/accounts/layout'

let ctx: IsolatedApp
let page: IsolatedApp['page']

/** Three profiles; the third has a long unbroken email, which must truncate
 *  inside the Account column rather than widen it. */
function seed(dataDir: string): void {
  const profilesDir = path.join(dataDir, 'resources', 'account-profiles')
  fs.mkdirSync(profilesDir, { recursive: true })
  fs.writeFileSync(path.join(profilesDir, 'profiles.json'), JSON.stringify({
    profiles: [
      { id: 'profile-e2e-work', name: 'Work', accountEmail: 'work@example.com', isPrimary: true },
      { id: 'profile-e2e-personal', name: 'Personal', accountEmail: 'personal@example.com' },
      { id: 'profile-e2e-long', name: 'Shared team account', accountEmail: 'a-very-long-unbroken-address-for-a-shared-team-account@example.com' },
    ],
  }, null, 2))
}

test.beforeAll(async () => {
  ctx = await launchIsolatedApp({ seedExtra: seed })
  page = ctx.page
  await page.click('[data-tour="nav-accounts"]')
  await page.waitForSelector('[data-testid="accounts-body"]', { timeout: 20000 })
  await expect(page.locator('[data-testid="accounts-row"]')).toHaveCount(3, { timeout: 20000 })
  // Open the first line, so its sign-in layers are on the page.
  await page.locator('[data-testid="accounts-row-toggle"]').first().click()
  await page.waitForSelector('[data-testid="accounts-open"]')
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

interface Reading {
  layout: string | undefined
  /** The left edge of the Account heading's text, each name's and each group title's, px. */
  headingX: number
  nameXs: number[]
  /** The left edge of each email's text. */
  emailXs: number[]
  bandXs: number[]
  /** Each closed line's height, px. */
  lineHeights: number[]
  /** Each sign-in layer's height, px. */
  layerHeights: number[]
  usageWidth: number
  /** The header row's height, px, and how far its lowest heading runs past
   *  its bottom edge (0 or less: none). */
  headerHeight: number
  headerSpill: number
  /** How far the most cut reset time is cut, px (0: none, or none shows). */
  resetCut: number
  /** How far the body's content runs past its right edge (0 or less: none). */
  sideways: number
}

/** The page at a body width of `width` px; `namePad` moves the first name's
 *  cell off the gutter (the fault case). */
async function measure(width: number, namePad?: string): Promise<Reading> {
  return page.evaluate(async ({ width, namePad }) => {
    const body = document.querySelector('[data-testid="accounts-body"]') as HTMLElement
    body.style.width = `${width}px`
    body.style.flex = 'none'
    const firstCell = document.querySelector('[data-testid="accounts-account-cell"]') as HTMLElement
    const before = firstCell.style.paddingLeft
    if (namePad) firstCell.style.paddingLeft = namePad
    // The layout follows a ResizeObserver: two frames for it to settle.
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const q = (id: string) => [...document.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
    const textLeft = (el: HTMLElement) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().left
    }
    const heading = q('accounts-column-account')[0]
    const header = q('accounts-columns')[0]
    const headerBox = header.getBoundingClientRect()
    const reading = {
      layout: body.dataset.layout,
      headingX: textLeft(heading),
      nameXs: q('accounts-name').map(textLeft),
      emailXs: q('accounts-email').map(textLeft),
      bandXs: q('accounts-band-title').map(textLeft),
      lineHeights: q('accounts-row').filter((r) => r.dataset.open !== 'true').map((r) => (r.querySelector('[data-testid="accounts-line"]') as HTMLElement).getBoundingClientRect().height),
      layerHeights: [...q('accounts-layer-cli'), ...q('accounts-layer-web')].map((l) => l.getBoundingClientRect().height),
      usageWidth: q('accounts-column-usage')[0].getBoundingClientRect().width,
      headerHeight: headerBox.height,
      headerSpill: Math.max(0, ...[...header.querySelectorAll('span')].map((s) => s.getBoundingClientRect().bottom - headerBox.bottom)),
      resetCut: Math.max(0, ...q('accounts-reset').map((r) => r.scrollWidth - r.clientWidth)),
      sideways: body.scrollWidth - body.clientWidth,
    }
    firstCell.style.paddingLeft = before
    return reading
  }, { width, namePad })
}

const WIDTHS = Array.from({ length: (1600 - 860) / 20 + 1 }, (_, i) => 860 + i * 20)

test.describe('the Accounts page\'s layout (aicc_planning#499)', () => {
  test('the edge measure sees a name off the gutter', async () => {
    const fault = await measure(1440, '30px')
    expect(Math.abs(fault.nameXs[0] - fault.headingX)).toBeGreaterThan(2)
    const r = await measure(1440)
    expect(Math.abs(r.nameXs[0] - r.headingX)).toBeLessThanOrEqual(0.5)
  })

  test('a cut email under the line\'s toggle shows whole as the toggle\'s tooltip', async () => {
    const long = 'a-very-long-unbroken-address-for-a-shared-team-account@example.com'
    await measure(1440)
    const row = page.locator('[data-testid="accounts-row"]').filter({ has: page.locator('[data-testid="accounts-email"]', { hasText: long }) })
    const email = row.locator('[data-testid="accounts-email"]')
    const toggle = row.locator('[data-testid="accounts-row-toggle"]')
    // It is cut at this width (the Account column gives way first).
    expect(await email.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    expect(await toggle.getAttribute('title')).toBeNull()
    await email.hover({ force: true })
    await expect(toggle).toHaveAttribute('title', long)
    // Over the name, which fits: no tooltip.
    await row.locator('[data-testid="accounts-name"]').hover({ force: true })
    await expect(toggle).not.toHaveAttribute('title', /./)
  })

  test(`at every width from 860 to 1600 px: one left edge, 64 px lines, 28 px layers, the Usage floor, a 24 px header nothing crosses, nothing sideways`, async () => {
    for (const width of WIDTHS) {
      const r = await measure(width)
      const at = `at ${width} px`
      expect(r.layout, at).toBe(width >= WIDE_FROM_PX ? 'wide' : 'narrow')
      expect(r.nameXs.length, at).toBe(3)
      // Every line has an email (the primary's roles follow it on line 2).
      expect(r.emailXs.length, at).toBe(3)
      for (const x of [...r.nameXs, ...r.emailXs, ...r.bandXs]) expect(Math.abs(x - r.headingX), at).toBeLessThanOrEqual(0.5)
      expect(r.lineHeights.length, at).toBe(2)
      for (const h of r.lineHeights) expect(LINE_HEIGHTS_PX.some((want) => Math.abs(h - want) <= 0.5), `${at}: a ${h} px line`).toBe(true)
      expect(r.layerHeights.length, at).toBe(2)
      for (const h of r.layerHeights) expect(Math.abs(h - FORM_ROW_PX), `${at}: a ${h} px layer`).toBeLessThanOrEqual(0.5)
      expect(r.usageWidth, at).toBeGreaterThanOrEqual(USAGE_FLOOR_PX - 0.5)
      expect(Math.abs(r.headerHeight - COLUMNS_ROW_PX), `${at}: a ${r.headerHeight} px header`).toBeLessThanOrEqual(0.5)
      expect(r.headerSpill, at).toBeLessThanOrEqual(0.5)
      expect(r.resetCut, at).toBeLessThanOrEqual(0)
      expect(r.sideways, at).toBeLessThanOrEqual(0)
    }
  })
})
