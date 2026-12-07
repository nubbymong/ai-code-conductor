/**
 * The Accounts page's layout (2.1.3-beta.31, nubbymong/aicc_planning#534, the
 * approved v3 dashboard; first #499 and #517), measured on the real page in
 * the built app with its real stylesheet. It replaces the ledger's layout
 * check, as that replaced account-usage-grid.spec.ts.
 *
 * jsdom lays nothing out: the unit tests pin that the page draws with the
 * layout constants (accounts-page.test.tsx) and that every word fits its
 * track in the page's font (accounts-widths.test.ts), and this measures what
 * they give. The app is seeded with three Claude Code account profiles (no
 * readings; the third has a long name), the rail's Accounts button opens the
 * page, All shows every line whatever its group, and the first line is
 * clicked, so its details fill the right bar. The page is then set to each
 * width from LIST_FLOOR_PAGE_PX to 1600 px in 20 px steps (the window itself
 * is at least 1280 px wide, src/main/index.ts, so the page's own width stands
 * in for a narrower one), and at each width:
 *  - the Account heading's text, every name and every group title share one
 *    left edge, ACCOUNT_GUTTER_PX in (the gutter the colour chip and the
 *    provider's mark sit in);
 *  - every line is LINE_PX high;
 *  - the header row is its one COLUMNS_ROW_PX line, and no heading in it runs
 *    past its bottom edge;
 *  - the name keeps its NAME_MIN_PX, the spark stays between SPARK_MIN_PX and
 *    SPARK_MAX_PX, and the name takes more than its floor only once the
 *    spark is at its cap;
 *  - no line's figure, or the words in its place, is cut;
 *  - the right bar keeps one width whatever the page's, every row of its
 *    form is at least FORM_ROW_PX high, and no label in it is cut;
 *  - a tile's columns share one width, at most TILE_COLUMN_MAX_PX, and its
 *    chart is at most TILE_CHART_MAX_PX wide;
 *  - nothing in the list runs past its right edge, nor in the bar past its.
 * One fault case first shows the edge measure sees a name off the gutter, so
 * a pass cannot come from a measure that never sees a difference.
 *
 * The last test points at the long name where it is cut, and expects it to
 * carry itself whole as its tooltip, and a name that fits to carry none.
 *
 * It runs on CI in the Snap e2e job (ci.yml, the Windows runner) on a dispatch
 * with snap_e2e, after the Snap check; no pull request or push runs it.
 */
import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import {
  ACCOUNT_GUTTER_PX, COLUMNS_ROW_PX, FORM_ROW_PX, LINE_PX, LIST_FLOOR_PAGE_PX, NAME_MIN_PX,
  SPARK_MAX_PX, SPARK_MIN_PX, TILE_CHART_MAX_PX, TILE_COLUMN_MAX_PX,
} from '../../src/renderer/components/accounts/layout'

let ctx: IsolatedApp
let page: IsolatedApp['page']

const LONG_NAME = 'Shared team account for the whole studio and its guests'

/** Three profiles; the third has a long name, which is cut on its line
 *  rather than widen it. */
function seed(dataDir: string): void {
  const profilesDir = path.join(dataDir, 'resources', 'account-profiles')
  fs.mkdirSync(profilesDir, { recursive: true })
  fs.writeFileSync(path.join(profilesDir, 'profiles.json'), JSON.stringify({
    profiles: [
      { id: 'profile-e2e-work', name: 'Work', accountEmail: 'work@example.com', isPrimary: true },
      { id: 'profile-e2e-personal', name: 'Personal', accountEmail: 'personal@example.com' },
      { id: 'profile-e2e-long', name: LONG_NAME, accountEmail: 'team@example.com' },
    ],
  }, null, 2))
}

test.beforeAll(async () => {
  ctx = await launchIsolatedApp({ seedExtra: seed })
  page = ctx.page
  await page.click('[data-tour="nav-accounts"]')
  await page.waitForSelector('[data-testid="accounts-body"]', { timeout: 20000 })
  // Every line, whatever its group (with no reading, Availability may hide some).
  await page.click('[data-testid="accounts-context-all"]')
  await expect(page.locator('[data-testid="accounts-row"]')).toHaveCount(3, { timeout: 20000 })
  // The first line's details, in the right bar.
  await page.locator('[data-testid="accounts-row"]').first().click()
  await page.waitForSelector('[data-testid="accounts-bar"]')
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

interface Reading {
  /** The left edge of the Account heading's text, each name's and each
   *  group title's, px; and how far the heading's text sits in its cell. */
  headingX: number
  headingIn: number
  nameXs: number[]
  bandXs: number[]
  /** Each line's height, px. */
  lineHeights: number[]
  /** Each line's name cell and spark, px wide. */
  nameCells: number[]
  sparks: number[]
  /** How far the most cut figure (or the words in its place) is cut, px. */
  figureCut: number
  /** The header row's height, px, and how far its lowest heading runs past
   *  its bottom edge (0 or less: none). */
  headerHeight: number
  headerSpill: number
  /** The right bar: its width, each form row's height, how far its most cut
   *  label is cut, and how far its body runs past its right edge. */
  barWidth: number
  formRows: number[]
  labelCut: number
  barSideways: number
  /** Each tile column's width, and each tile chart's. */
  tileColumns: number[]
  tileCharts: number[]
  /** How far the list's content runs past its right edge (0 or less: none). */
  sideways: number
}

/** The page at a width of `width` px; `namePad` widens the first line's
 *  gutter by that many px, which moves its name off the edge (the fault
 *  case). */
async function measure(width: number, namePad?: number): Promise<Reading> {
  return page.evaluate(async ({ width, namePad }) => {
    const pageEl = document.querySelector('[data-testid="accounts-page"]') as HTMLElement
    pageEl.style.width = `${width}px`
    pageEl.style.flex = 'none'
    const gutter = document.querySelector('[data-testid="accounts-line-gutter"]') as HTMLElement
    const before = gutter.style.width
    if (namePad) gutter.style.width = `${gutter.getBoundingClientRect().width + namePad}px`
    // The layout settles in a frame or two.
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const q = (id: string, root: ParentNode = document) => [...root.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
    const textLeft = (el: HTMLElement) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().left
    }
    const cutBy = (els: HTMLElement[]) => Math.max(0, ...els.map((e) => e.scrollWidth - e.clientWidth))
    const ellipsed = (root: HTMLElement) => [root, ...root.querySelectorAll<HTMLElement>('*')].filter((e) => getComputedStyle(e).textOverflow === 'ellipsis')
    const rows = q('accounts-row')
    const heading = q('accounts-column-account')[0]
    const header = q('accounts-columns')[0]
    const headerBox = header.getBoundingClientRect()
    const bar = q('accounts-bar')[0]
    const barBody = q('accounts-bar-body')[0]
    const scroll = q('accounts-scroll')[0]
    const reading = {
      headingX: textLeft(heading),
      headingIn: textLeft(heading) - heading.getBoundingClientRect().left,
      nameXs: q('accounts-line-name').map(textLeft),
      bandXs: q('accounts-band-title').map(textLeft),
      lineHeights: rows.map((r) => r.getBoundingClientRect().height),
      nameCells: rows.map((r) => (r.children[0] as HTMLElement).getBoundingClientRect().width),
      sparks: q('accounts-spark').map((s) => s.getBoundingClientRect().width),
      figureCut: cutBy(rows.flatMap((r) => ellipsed(r.children[3] as HTMLElement))),
      headerHeight: headerBox.height,
      headerSpill: Math.max(0, ...[...header.querySelectorAll('span')].map((s) => s.getBoundingClientRect().bottom - headerBox.bottom)),
      barWidth: bar.getBoundingClientRect().width,
      formRows: [...bar.querySelectorAll<HTMLElement>('[data-form-row]')].map((r) => r.getBoundingClientRect().height),
      labelCut: cutBy(q('accounts-form-label', bar)),
      barSideways: barBody.scrollWidth - barBody.clientWidth,
      tileColumns: q('accounts-tile-column').map((c) => c.getBoundingClientRect().width),
      tileCharts: [...document.querySelectorAll<HTMLElement>('[data-testid^="accounts-tile-"][data-testid$="-chart"]')].map((c) => c.getBoundingClientRect().width),
      sideways: scroll.scrollWidth - scroll.clientWidth,
    }
    gutter.style.width = before
    return reading
  }, { width, namePad })
}

const WIDTHS = Array.from({ length: (1600 - LIST_FLOOR_PAGE_PX) / 20 + 1 }, (_, i) => LIST_FLOOR_PAGE_PX + i * 20)

test.describe('the Accounts page\'s layout (aicc_planning#534)', () => {
  test('the edge measure sees a name off the gutter', async () => {
    const fault = await measure(1440, 30)
    expect(Math.abs(fault.nameXs[0] - fault.headingX)).toBeGreaterThan(2)
    const r = await measure(1440)
    expect(Math.abs(r.nameXs[0] - r.headingX)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(r.headingIn - ACCOUNT_GUTTER_PX)).toBeLessThanOrEqual(0.5)
  })

  test(`at every width from ${LIST_FLOOR_PAGE_PX} to 1600 px: one left edge, ${LINE_PX} px lines, the name and spark tracks, whole figures, the bar, the tiles, a ${COLUMNS_ROW_PX} px header nothing crosses, nothing sideways`, async () => {
    let barWidth: number | null = null
    for (const width of WIDTHS) {
      const r = await measure(width)
      const at = `at ${width} px`
      expect(r.nameXs.length, at).toBe(3)
      for (const x of [...r.nameXs, ...r.bandXs]) expect(Math.abs(x - r.headingX), at).toBeLessThanOrEqual(0.5)
      expect(r.lineHeights.length, at).toBe(3)
      for (const h of r.lineHeights) expect(Math.abs(h - LINE_PX), `${at}: a ${h} px line`).toBeLessThanOrEqual(0.5)
      expect(r.sparks.length, at).toBe(3)
      for (const [i, w] of r.sparks.entries()) {
        expect(w, `${at}: a ${w} px spark`).toBeGreaterThanOrEqual(SPARK_MIN_PX - 0.5)
        expect(w, `${at}: a ${w} px spark`).toBeLessThanOrEqual(SPARK_MAX_PX + 0.5)
        const name = r.nameCells[i]
        expect(name, `${at}: a ${name} px name`).toBeGreaterThanOrEqual(NAME_MIN_PX - 0.5)
        if (name > NAME_MIN_PX + 0.5) expect(w, `${at}: the name grew past its floor before the spark reached its cap`).toBeGreaterThanOrEqual(SPARK_MAX_PX - 0.5)
      }
      expect(r.figureCut, at).toBeLessThanOrEqual(0)
      expect(Math.abs(r.headerHeight - COLUMNS_ROW_PX), `${at}: a ${r.headerHeight} px header`).toBeLessThanOrEqual(0.5)
      expect(r.headerSpill, at).toBeLessThanOrEqual(0.5)
      barWidth ??= r.barWidth
      expect(r.barWidth, at).toBeGreaterThan(0)
      expect(Math.abs(r.barWidth - barWidth), `${at}: a ${r.barWidth} px bar`).toBeLessThanOrEqual(0.5)
      expect(r.formRows.length, at).toBeGreaterThan(0)
      for (const h of r.formRows) expect(h, `${at}: a ${h} px form row`).toBeGreaterThanOrEqual(FORM_ROW_PX - 0.5)
      expect(r.labelCut, at).toBeLessThanOrEqual(0)
      expect(r.barSideways, at).toBeLessThanOrEqual(0)
      expect(r.tileColumns.length, at).toBeGreaterThanOrEqual(3)
      for (const c of r.tileColumns) {
        expect(Math.abs(c - r.tileColumns[0]), `${at}: tile columns of ${r.tileColumns.join(', ')} px`).toBeLessThanOrEqual(0.5)
        expect(c, at).toBeLessThanOrEqual(TILE_COLUMN_MAX_PX + 0.5)
      }
      for (const c of r.tileCharts) expect(c, `${at}: a ${c} px tile chart`).toBeLessThanOrEqual(TILE_CHART_MAX_PX + 0.5)
      expect(r.sideways, at).toBeLessThanOrEqual(0)
    }
  })

  test('a name cut on its line shows whole as its tooltip; a name that fits shows none', async () => {
    await measure(LIST_FLOOR_PAGE_PX)
    const long = page.locator('[data-testid="accounts-line-name"]', { hasText: LONG_NAME })
    // It is cut at this width (the name gives way, never the figure).
    expect(await long.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    await long.hover()
    await expect(long).toHaveAttribute('title', LONG_NAME)
    const work = page.locator('[data-testid="accounts-line-name"]', { hasText: /^Work$/ })
    await work.hover()
    await expect(work).not.toHaveAttribute('title', /./)
  })
})
