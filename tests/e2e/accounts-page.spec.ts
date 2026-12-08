/**
 * The Accounts page's cards (2.1.3-beta.32, nubbymong/aicc_planning#534 and
 * #540; the approved "Accounts page" mockup v1, canvas
 * 583a78fb501131b78882fb78), measured on the real page in the built app with
 * its real stylesheet. It replaces beta.31's line-and-tile layout check.
 *
 * jsdom lays nothing out: the unit tests pin that the page draws with the
 * layout constants (accounts-cards-page.test.tsx) and that every word fits
 * its track in the page's font (accounts-widths.test.ts), and this measures
 * what they give. The app is seeded with four Claude Code account profiles:
 * Work is signed in on this computer (a sign-in with no access token, so
 * nothing is ever sent for it) with a saved reading whose week resets in
 * about 100 hours; the other three are not signed in, and the second has a
 * long name. The rail's Accounts button opens the page, All shows every
 * card, and Work's card is clicked, so its details fill the right bar.
 *
 *  1. At a 1280 px window with the bar open (the page set to the width a
 *     1280 px window gives it, whatever the runner's window is): two cards to
 *     a row, every card CARD_HEIGHT_PX high, no figure, reset or bar label
 *     cut, nothing sideways; Tab goes through the cards row by row, left
 *     then right. Its screenshot.
 *  2. The list at each width from 400 to 1200 px in 20 px steps, and on both
 *     sides of each edge: one card to a row under CARD_TWO_COLUMNS_MIN_PX,
 *     two from it; no spark and tighter cards up to CARD_TIGHT_MAX_PX, the
 *     spark's slot back from there, as wide as the card leaves it (none in
 *     a card with no room to spare, as the mockup's spark gives way) and
 *     never past SPARK_MAX_PX, and drawn on a 900 px list; nothing cut or
 *     sideways. A wrong edge shows one pixel either side of it, so a pass
 *     cannot come from a measure that never sees a difference.
 *  3. The Machines row's count opens its list (This computer, signed in),
 *     Work's card shows its reset as one big number of hours, and the long
 *     name, cut, carries itself whole as its tooltip. The screenshots of the
 *     open Machines list and of the card's reset.
 *
 * The three screenshots go to each test's output folder (the step's
 * --output, inside the folder the Snap e2e job uploads).
 *
 * It runs on CI in the Snap e2e job (ci.yml, the Windows runner) on a dispatch
 * with snap_e2e, after the Snap check; no pull request or push runs it.
 */
import { test, expect, type Locator } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import {
  CARD_HEIGHT_PX, CARD_HEIGHT_TIGHT_PX, CARD_TIGHT_MAX_PX, CARD_TWO_COLUMNS_MIN_PX, FORM_ROW_PX, SPARK_MAX_PX,
} from '../../src/renderer/components/accounts/layout'

let ctx: IsolatedApp
let page: IsolatedApp['page']

const LONG_NAME = 'Shared team account for the whole studio and its guests'
const WORK = 'profile-e2e-work'
const HOUR = 3_600_000
/** Work's week resets this far from the seed: "Resets 100 h" on its card. */
const WEEK_RESET_MS = 99 * HOUR + 30 * 60_000
/** The window the page is measured in. */
const WINDOW_PX = 1280

/** Four profiles; Work signed in here with a saved reading. */
function seed(dataDir: string): void {
  const profilesDir = path.join(dataDir, 'resources', 'account-profiles')
  fs.mkdirSync(profilesDir, { recursive: true })
  fs.writeFileSync(path.join(profilesDir, 'profiles.json'), JSON.stringify({
    profiles: [
      { id: WORK, name: 'Work', accountEmail: 'work@example.com', isPrimary: true },
      { id: 'profile-e2e-personal', name: 'Personal', accountEmail: 'personal@example.com' },
      { id: 'profile-e2e-long', name: LONG_NAME, accountEmail: 'team@example.com' },
      { id: 'profile-e2e-spare', name: 'Spare', accountEmail: 'spare@example.com' },
    ],
  }, null, 2))
  // Signed in: a sign-in with a refresh token and no access token, so the
  // background check never reads it (it reads only with a valid access token).
  const claudeDir = path.join(profilesDir, WORK, '.claude')
  fs.mkdirSync(claudeDir, { recursive: true })
  fs.writeFileSync(path.join(claudeDir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { refreshToken: 'e2e-placeholder' } }))
  // Its last reading, four minutes old (usage-snapshots.ts).
  const now = Date.now()
  const iso = (ms: number) => new Date(ms).toISOString()
  fs.writeFileSync(path.join(dataDir, 'resources', 'CONFIG', 'usage-snapshots.json'), JSON.stringify({
    [WORK]: {
      fetchedAt: now - 4 * 60_000,
      buckets: [
        { key: 'session:', label: '5h', group: 'session', percent: 12, resetsAt: iso(now + 3 * HOUR), severity: 'normal' },
        { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 36, resetsAt: iso(now + WEEK_RESET_MS), severity: 'normal' },
      ],
    },
  }, null, 2))
}

const card = (name: string | RegExp) => page.locator('[data-testid="accounts-row"]', { has: page.locator('[data-testid="accounts-line-name"]', { hasText: name }) })

test.beforeAll(async () => {
  ctx = await launchIsolatedApp({ seedExtra: seed })
  page = ctx.page
  await page.click('[data-tour="nav-accounts"]')
  await page.waitForSelector('[data-testid="accounts-body"]', { timeout: 20000 })
  // Every card, whatever its group.
  await page.click('[data-testid="accounts-context-all"]')
  await expect(page.locator('[data-testid="accounts-row"]')).toHaveCount(4, { timeout: 20000 })
  // Work's reading is in, and its details fill the right bar.
  await expect(card(/^Work$/).locator('[data-testid="accounts-card-reset"]')).toHaveAttribute('data-kind', 'hours', { timeout: 20000 })
  await card(/^Work$/).click()
  await page.waitForSelector('[data-testid="accounts-bar"]')
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

interface Reading {
  /** The list's own width, px. */
  list: number
  /** Per group with cards: how many, the columns and rows they sit in, and
   *  each card's height. */
  bands: { cards: number; columns: number; rows: number; heights: number[] }[]
  /** Each card's spark slot: whether it is laid out at all, and how wide. */
  sparks: { shown: boolean; width: number }[]
  /** How far the most cut figure or reset is cut, px. */
  figureCut: number
  /** How far a card's figures row runs past its own edge. */
  rowSpill: number
  /** The right bar: each form row's height, its most cut label, and how far
   *  its body runs past its right edge. */
  formRows: number[]
  labelCut: number
  barSideways: number
  /** How far the list and its scroller run past their right edge. */
  sideways: number
}

/** The page at the width a `windowPx` window gives it (the window is at
 *  least 1280 px, src/main/index.ts); or, with `listPx`, the list at that
 *  width in a page wide enough to hold it. */
async function measure(opts: { windowPx?: number; listPx?: number }): Promise<Reading> {
  return page.evaluate(async ({ windowPx, listPx }) => {
    const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const pageEl = document.querySelector('[data-testid="accounts-page"]') as HTMLElement
    const list = document.querySelector('[data-testid="accounts-list"]') as HTMLElement
    pageEl.style.width = ''
    pageEl.style.flex = ''
    list.style.width = ''
    await frames()
    const natural = pageEl.getBoundingClientRect().width
    if (windowPx !== undefined) {
      pageEl.style.width = `${natural - (window.innerWidth - windowPx)}px`
      pageEl.style.flex = 'none'
    }
    if (listPx !== undefined) {
      // Everything around the list (its padding, the scrollbar, the bar),
      // plus room, so the list's own width is the only one set.
      pageEl.style.width = `${natural - list.getBoundingClientRect().width + listPx + 40}px`
      pageEl.style.flex = 'none'
      list.style.width = `${listPx}px`
    }
    // The layout settles in a frame or two.
    await frames()
    const q = (id: string, root: ParentNode = document) => [...root.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
    const cutBy = (els: HTMLElement[]) => Math.max(0, ...els.map((e) => e.scrollWidth - e.clientWidth))
    const ellipsed = (root: HTMLElement) => [root, ...root.querySelectorAll<HTMLElement>('*')].filter((e) => getComputedStyle(e).textOverflow === 'ellipsis')
    const distinct = (xs: number[]) => new Set(xs.map((x) => Math.round(x))).size
    const bands = q('accounts-band-rows').map((rows) => {
      const cards = q('accounts-row', rows).map((c) => c.getBoundingClientRect())
      return { cards: cards.length, columns: distinct(cards.map((b) => b.left)), rows: distinct(cards.map((b) => b.top)), heights: cards.map((b) => b.height) }
    }).filter((b) => b.cards > 0)
    const figures = q('accounts-card-figures')
    const bar = q('accounts-bar')[0]
    const barBody = q('accounts-bar-body')[0]
    const scroll = q('accounts-scroll')[0]
    return {
      list: list.getBoundingClientRect().width,
      bands,
      sparks: q('accounts-card-spark').map((s) => ({ shown: getComputedStyle(s).display !== 'none', width: s.getBoundingClientRect().width })),
      figureCut: cutBy([...figures.flatMap((f) => ellipsed(f)), ...q('accounts-card-reset'), ...q('accounts-used')]),
      rowSpill: Math.max(0, ...figures.map((f) => f.scrollWidth - f.clientWidth)),
      formRows: [...bar.querySelectorAll<HTMLElement>('[data-form-row]')].map((r) => r.getBoundingClientRect().height),
      labelCut: cutBy(q('accounts-form-label', bar)),
      barSideways: barBody.scrollWidth - barBody.clientWidth,
      sideways: Math.max(list.scrollWidth - list.clientWidth, scroll.scrollWidth - scroll.clientWidth),
    }
  }, { windowPx: opts.windowPx, listPx: opts.listPx })
}

/** Cards a group of `cards` holds per row on a list `px` wide. */
const columnsAt = (px: number, cards: number) => Math.min(cards, px < CARD_TWO_COLUMNS_MIN_PX ? 1 : 2)
const tight = (px: number) => px >= CARD_TWO_COLUMNS_MIN_PX && px < CARD_TIGHT_MAX_PX

function expectCards(r: Reading, at: string): void {
  expect(r.bands.length, `${at}: groups`).toBeGreaterThanOrEqual(2)
  const height = tight(r.list) ? CARD_HEIGHT_TIGHT_PX : CARD_HEIGHT_PX
  for (const b of r.bands) {
    expect(b.columns, `${at}: a group of ${b.cards} in ${b.columns} columns`).toBe(columnsAt(r.list, b.cards))
    expect(b.rows, at).toBe(Math.ceil(b.cards / b.columns))
    for (const h of b.heights) expect(Math.abs(h - height), `${at}: a ${h} px card`).toBeLessThanOrEqual(0.5)
  }
  for (const s of r.sparks) {
    if (tight(r.list)) expect(s.shown, `${at}: a spark in the tight band`).toBe(false)
    else {
      expect(s.shown, `${at}: the spark's slot gone`).toBe(true)
      expect(s.width, `${at}: a ${s.width} px spark`).toBeLessThanOrEqual(SPARK_MAX_PX + 0.5)
    }
  }
  expect(r.figureCut, `${at}: a figure or reset cut`).toBeLessThanOrEqual(0)
  expect(r.rowSpill, `${at}: a figures row past its card`).toBeLessThanOrEqual(0)
  expect(r.sideways, `${at}: the list sideways`).toBeLessThanOrEqual(0)
}

/** A screenshot into the test's output folder: `target`'s, or the window's
 *  first WINDOW_PX. */
async function shoot(name: string, target?: Locator): Promise<void> {
  const file = test.info().outputPath(name)
  if (target) await target.screenshot({ path: file })
  else {
    const size = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
    await page.screenshot({ path: file, clip: { x: 0, y: 0, width: Math.min(WINDOW_PX, size.w), height: size.h } })
  }
  await test.info().attach(name, { path: file, contentType: 'image/png' })
}

test.describe('the Accounts page\'s cards (aicc_planning#534, #540)', () => {
  test(`at a ${WINDOW_PX} px window with the bar open: two cards to a row, one card height, nothing cut; Tab goes row by row`, async () => {
    const r = await measure({ windowPx: WINDOW_PX })
    const at = `at a ${WINDOW_PX} px window (a ${r.list} px list)`
    expect(r.list, at).toBeGreaterThanOrEqual(CARD_TWO_COLUMNS_MIN_PX)
    expect(Math.max(...r.bands.map((b) => b.columns)), at).toBe(2)
    expectCards(r, at)
    expect(r.formRows.length, at).toBeGreaterThan(0)
    for (const h of r.formRows) expect(h, `${at}: a ${h} px form row`).toBeGreaterThanOrEqual(FORM_ROW_PX - 0.5)
    expect(r.labelCut, at).toBeLessThanOrEqual(0)
    expect(r.barSideways, at).toBeLessThanOrEqual(0)
    await test.info().attach('reading-1280.json', { body: JSON.stringify(r, null, 2), contentType: 'application/json' })
    await shoot('accounts-1280-two-wide.png')

    // Tab: every card in turn, left then right, then the next row.
    const cards = page.locator('[data-testid="accounts-row"]')
    const n = await cards.count()
    const boxes = await cards.evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top) } }))
    for (let i = 1; i < n; i++) {
      const [a, b] = [boxes[i - 1], boxes[i]]
      expect(b.top > a.top || (b.top === a.top && b.left > a.left), `card ${i} after card ${i - 1}: ${JSON.stringify([a, b])}`).toBe(true)
    }
    expect(boxes.some((b, i) => i > 0 && b.top === boxes[i - 1].top), 'two cards share a row').toBe(true)
    expect(boxes.some((b, i) => i > 0 && b.top > boxes[i - 1].top && b.left < boxes[i - 1].left), 'a row wraps to the next').toBe(true)
    // A card whose sign-in has ended holds the mockup's "sign in" button, a
    // real button as the mockup draws it (review F2): Tab stops on it, then
    // goes on to the next card. The seed has one, so the step is walked.
    const signInNow = '[data-testid="accounts-card-sign-in-now"]'
    expect(await cards.locator(signInNow).count(), 'a card with an ended sign-in shows its button').toBeGreaterThan(0)
    await cards.first().focus()
    for (let i = 1; i < n; i++) {
      const own = cards.nth(i - 1).locator(signInNow)
      if (await own.count()) {
        await page.keyboard.press('Tab')
        expect(await own.evaluate((el) => el === document.activeElement), `Tab after card ${i - 1} lands on its sign in`).toBe(true)
      }
      await page.keyboard.press('Tab')
      expect(await cards.nth(i).evaluate((el) => el === document.activeElement), `Tab lands on card ${i}`).toBe(true)
    }
  })

  test(`the list from 400 to 1200 px: one card to a row under ${CARD_TWO_COLUMNS_MIN_PX} px, two from it; no spark up to ${CARD_TIGHT_MAX_PX} px; one card height; nothing cut`, async () => {
    const edges = [CARD_TWO_COLUMNS_MIN_PX - 1, CARD_TWO_COLUMNS_MIN_PX, CARD_TIGHT_MAX_PX - 1, CARD_TIGHT_MAX_PX]
    const widths = [...Array.from({ length: (1200 - 400) / 20 + 1 }, (_, i) => 400 + i * 20), ...edges]
    for (const listPx of widths) {
      const r = await measure({ listPx })
      const at = `at a ${listPx} px list`
      expect(Math.abs(r.list - listPx), at).toBeLessThanOrEqual(0.5)
      expectCards(r, at)
    }
    // The three the mockup drew: one card to a row; two without the spark;
    // two with it.
    const one = await measure({ listPx: 480 })
    expect(Math.max(...one.bands.map((b) => b.columns))).toBe(1)
    const tightTwo = await measure({ listPx: 590 })
    expect(Math.max(...tightTwo.bands.map((b) => b.columns))).toBe(2)
    expect(tightTwo.sparks.some((s) => s.shown)).toBe(false)
    const wide = await measure({ listPx: 900 })
    expect(Math.max(...wide.bands.map((b) => b.columns))).toBe(2)
    expect(Math.min(...wide.sparks.map((s) => s.width))).toBeGreaterThan(0)
  })

  test('the Machines count opens its list; a card\'s reset is one number of hours; a cut name carries itself as its tooltip', async () => {
    await measure({ windowPx: WINDOW_PX })
    // The bar holds Work's details: its Machines row, counted, opens.
    const bar = page.locator('[data-testid="accounts-bar"]')
    const toggle = bar.locator('[data-testid="accounts-machines-toggle"]')
    await expect(bar.locator('[data-testid="accounts-machines-count"]')).toHaveText('1 signed in')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const row = bar.locator('[data-testid="accounts-machine-row"]')
    await expect(row).toHaveCount(1)
    await expect(row.locator('[data-testid="accounts-machine-name"]')).toHaveText('This computer')
    await expect(row.locator('[data-testid="accounts-machine-end"]')).toHaveText('Signed in')
    await shoot('accounts-machines-open.png', bar)

    // Work's reset: one big number of hours, rounded up (99 h 30 min less
    // the time since the seed: 100, or 99 once the run took over 30 min).
    const work = card(/^Work$/)
    const reset = work.locator('[data-testid="accounts-card-reset"]')
    await expect(reset).toHaveAttribute('data-kind', 'hours')
    const hours = Number(await reset.locator('[data-testid="accounts-card-reset-hours"]').textContent())
    expect([99, 100]).toContain(hours)
    await expect(reset).toHaveText(`Resets${hours}h`)
    await expect(reset).toHaveAttribute('title', /./)
    await shoot('accounts-card-reset.png', work)

    // The long name is cut on its card, and whole as its tooltip.
    const long = page.locator('[data-testid="accounts-line-name"]', { hasText: LONG_NAME })
    expect(await long.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    await long.hover()
    await expect(long).toHaveAttribute('title', LONG_NAME)
    const spare = page.locator('[data-testid="accounts-line-name"]', { hasText: /^Spare$/ })
    await spare.hover()
    await expect(spare).not.toHaveAttribute('title', /./)
  })
})
