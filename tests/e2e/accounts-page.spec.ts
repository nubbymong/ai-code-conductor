/**
 * The Accounts page's cards (2.1.3-beta.33 lane V2, the approved "Accounts
 * page" mockup v2, canvas ba7f756cc922d4c5915f4098; first beta.32's v1),
 * measured on the real page in the
 * built app with its real stylesheet.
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
 *  1. At a 1432 px window with the bar open (the page set to the width that
 *     window gives it, whatever the runner's window is): two columns of
 *     cards, each CARD_WIDTH_PX wide and CARD_HEIGHT_PX high, left aligned,
 *     one pie on each, no figure, reset or bar label cut, nothing sideways;
 *     at a 1280 px window, one column. Tab goes through the cards row by
 *     row, left then right. Its screenshot.
 *  2. The page at each width from 800 to 1600 px in 20 px steps, and on both
 *     sides of CARD_TWO_COLUMNS_PAGE_PX: one column under it, two from it;
 *     every card its one width, never stretched; nothing cut or sideways. A
 *     wrong edge shows one pixel either side of it, so a pass cannot come
 *     from a measure that never sees a difference. Then the bar is closed
 *     and opened again at the same page width: no card moves.
 *  3. The Machines row's count opens its list (This computer, signed in),
 *     Work's card shows its reset as one big number of hours, and the long
 *     name, cut, carries itself whole as its tooltip. The screenshots of the
 *     open Machines list and of the card's reset.
 *
 * The screenshots go to each test's output folder (the step's --output,
 * inside the folder the Snap e2e job uploads).
 *
 * It runs on CI in the Snap e2e job (ci.yml, the Windows runner) on a dispatch
 * with snap_e2e, after the Snap check; no pull request or push runs it.
 */
import { test, expect, type Locator } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import {
  CARD_HEIGHT_PX, CARD_TWO_COLUMNS_PAGE_PX, CARD_WIDTH_PX, FORM_ROW_PX, PIE_PX,
} from '../../src/renderer/components/accounts/layout'

let ctx: IsolatedApp
let page: IsolatedApp['page']

const LONG_NAME = 'Shared team account for the whole studio and its guests'
const WORK = 'profile-e2e-work'
const SPARE = 'profile-e2e-spare'
const HOUR = 3_600_000
/** Work's week resets this far from the seed: "Resets 100 h" on its card. */
const WEEK_RESET_MS = 99 * HOUR + 30 * 60_000
/** The windows the page is measured in: the narrowest window that gives
 *  the page two columns beside the open bar (the mockup's own), and the
 *  app's narrowest (src/main/index.ts minWidth), which gives one. */
const WINDOW_PX = 1432
const NARROW_WINDOW_PX = 1280

/** Four profiles; Work signed in here with a saved reading, Spare signed in
 *  here with one 8 hours old (2.1.3-beta.45, #904). */
function seed(dataDir: string): void {
  const profilesDir = path.join(dataDir, 'resources', 'account-profiles')
  fs.mkdirSync(profilesDir, { recursive: true })
  fs.writeFileSync(path.join(profilesDir, 'profiles.json'), JSON.stringify({
    profiles: [
      { id: WORK, name: 'Work', accountEmail: 'work@example.com', isPrimary: true },
      { id: 'profile-e2e-personal', name: 'Personal', accountEmail: 'personal@example.com' },
      { id: 'profile-e2e-long', name: LONG_NAME, accountEmail: 'team@example.com' },
      { id: SPARE, name: 'Spare', accountEmail: 'spare@example.com' },
    ],
  }, null, 2))
  // Signed in: a sign-in with a refresh token and no access token, so the
  // background check never reads it (it reads only with a valid access token).
  for (const id of [WORK, SPARE]) {
    const claudeDir = path.join(profilesDir, id, '.claude')
    fs.mkdirSync(claudeDir, { recursive: true })
    fs.writeFileSync(path.join(claudeDir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { refreshToken: 'e2e-placeholder' } }))
  }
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
    [SPARE]: {
      fetchedAt: now - 8 * HOUR,
      buckets: [
        { key: 'session:', label: '5h', group: 'session', percent: 40, resetsAt: iso(now + 2 * HOUR), severity: 'normal' },
        { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 96, resetsAt: iso(now + WEEK_RESET_MS), severity: 'critical' },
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
  /** The page's own width, px (the container the columns answer to). */
  page: number
  /** Per group with cards: how many, the columns and rows they sit in, and
   *  each card's width, height and left edge. */
  bands: { cards: number; columns: number; rows: number; widths: number[]; heights: number[] }[]
  /** Every card's box, in the order drawn: to see that nothing moves. */
  boxes: { left: number; top: number; width: number }[]
  /** How far the first card of each group stands from the list's content
   *  edge (left aligned: none). */
  inset: number
  /** Each card's pies, and each pie's size. */
  pies: { count: number; width: number; height: number }[]
  /** How far the most cut figure or reset is cut, px. */
  figureCut: number
  /** How far a card's figures row runs past its own edge. */
  rowSpill: number
  /** The right bar, when open: each form row's height, its most cut label,
   *  and how far its body runs past its right edge. */
  formRows: number[]
  labelCut: number
  barSideways: number
  /** How far the list and its scroller run past their right edge. */
  sideways: number
}

/** The page at the width a `windowPx` window gives it (the window is at
 *  least 1280 px, src/main/index.ts), or at `pagePx` itself. */
async function measure(opts: { windowPx?: number; pagePx?: number }): Promise<Reading> {
  return page.evaluate(async ({ windowPx, pagePx }) => {
    const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const pageEl = document.querySelector('[data-testid="accounts-page"]') as HTMLElement
    const list = document.querySelector('[data-testid="accounts-list"]') as HTMLElement
    pageEl.style.width = ''
    pageEl.style.flex = ''
    await frames()
    const natural = pageEl.getBoundingClientRect().width
    if (windowPx !== undefined) {
      pageEl.style.width = `${natural - (window.innerWidth - windowPx)}px`
      pageEl.style.flex = 'none'
    }
    if (pagePx !== undefined) {
      pageEl.style.width = `${pagePx}px`
      pageEl.style.flex = 'none'
    }
    // The layout settles in a frame or two.
    await frames()
    const q = (id: string, root: ParentNode = document) => [...root.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[]
    const cutBy = (els: HTMLElement[]) => Math.max(0, ...els.map((e) => e.scrollWidth - e.clientWidth))
    const ellipsed = (root: HTMLElement) => [root, ...root.querySelectorAll<HTMLElement>('*')].filter((e) => getComputedStyle(e).textOverflow === 'ellipsis')
    const distinct = (xs: number[]) => new Set(xs.map((x) => Math.round(x))).size
    const bands = q('accounts-band-rows').map((rows) => {
      const cards = q('accounts-row', rows).map((c) => c.getBoundingClientRect())
      return { cards: cards.length, columns: distinct(cards.map((b) => b.left)), rows: distinct(cards.map((b) => b.top)), widths: cards.map((b) => b.width), heights: cards.map((b) => b.height) }
    }).filter((b) => b.cards > 0)
    const listLeft = list.getBoundingClientRect().left
    const firsts = q('accounts-band-rows').map((rows) => q('accounts-row', rows)[0]).filter(Boolean)
    const figures = q('accounts-card-figures')
    const bar = q('accounts-bar')[0]
    const barBody = q('accounts-bar-body')[0]
    const scroll = q('accounts-scroll')[0]
    return {
      page: pageEl.getBoundingClientRect().width,
      bands,
      boxes: q('accounts-row').map((c) => { const b = c.getBoundingClientRect(); return { left: b.left, top: b.top, width: b.width } }),
      inset: Math.max(0, ...firsts.map((c) => Math.abs(c.getBoundingClientRect().left - listLeft))),
      pies: q('accounts-row').map((c) => { const p = q('accounts-card-pie', c); const b = p[0]?.getBoundingClientRect(); return { count: p.length, width: b?.width ?? 0, height: b?.height ?? 0 } }),
      figureCut: cutBy([...figures.flatMap((f) => ellipsed(f)), ...q('accounts-card-reset'), ...q('accounts-used')]),
      rowSpill: Math.max(0, ...figures.map((f) => f.scrollWidth - f.clientWidth)),
      formRows: bar ? [...bar.querySelectorAll<HTMLElement>('[data-form-row]')].map((r) => r.getBoundingClientRect().height) : [],
      labelCut: bar ? cutBy(q('accounts-form-label', bar)) : 0,
      barSideways: barBody ? barBody.scrollWidth - barBody.clientWidth : 0,
      sideways: Math.max(list.scrollWidth - list.clientWidth, scroll.scrollWidth - scroll.clientWidth),
    }
  }, { windowPx: opts.windowPx, pagePx: opts.pagePx })
}

/** Cards a group of `cards` holds per row on a page `px` wide. */
const columnsAt = (px: number, cards: number) => Math.min(cards, px < CARD_TWO_COLUMNS_PAGE_PX ? 1 : 2)

function expectCards(r: Reading, at: string): void {
  expect(r.bands.length, `${at}: groups`).toBeGreaterThanOrEqual(2)
  for (const b of r.bands) {
    expect(b.columns, `${at}: a group of ${b.cards} in ${b.columns} columns`).toBe(columnsAt(r.page, b.cards))
    expect(b.rows, at).toBe(Math.ceil(b.cards / b.columns))
    for (const w of b.widths) expect(Math.abs(w - CARD_WIDTH_PX), `${at}: a ${w} px card`).toBeLessThanOrEqual(0.5)
    for (const h of b.heights) expect(Math.abs(h - CARD_HEIGHT_PX), `${at}: a ${h} px card`).toBeLessThanOrEqual(0.5)
  }
  expect(r.inset, `${at}: the cards are not left aligned`).toBeLessThanOrEqual(0.5)
  for (const p of r.pies) {
    expect(p.count, `${at}: pies on a card`).toBe(1)
    expect(Math.abs(p.width - PIE_PX) + Math.abs(p.height - PIE_PX), `${at}: a ${p.width} by ${p.height} pie`).toBeLessThanOrEqual(0.5)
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

test.describe('the Accounts page\'s cards (mockup v2)', () => {
  test(`at a ${WINDOW_PX} px window with the bar open: two columns of one card width, one card height, one pie each, nothing cut; one column at ${NARROW_WINDOW_PX} px; Tab goes row by row`, async () => {
    const narrow = await measure({ windowPx: NARROW_WINDOW_PX })
    expect(Math.max(...narrow.bands.map((b) => b.columns)), `at a ${NARROW_WINDOW_PX} px window (a ${narrow.page} px page)`).toBe(1)
    expectCards(narrow, `at a ${NARROW_WINDOW_PX} px window`)
    const r = await measure({ windowPx: WINDOW_PX })
    const at = `at a ${WINDOW_PX} px window (a ${r.page} px page)`
    expect(r.page, at).toBeGreaterThanOrEqual(CARD_TWO_COLUMNS_PAGE_PX)
    expect(Math.max(...r.bands.map((b) => b.columns)), at).toBe(2)
    expectCards(r, at)
    expect(r.formRows.length, at).toBeGreaterThan(0)
    for (const h of r.formRows) expect(h, `${at}: a ${h} px form row`).toBeGreaterThanOrEqual(FORM_ROW_PX - 0.5)
    expect(r.labelCut, at).toBeLessThanOrEqual(0)
    expect(r.barSideways, at).toBeLessThanOrEqual(0)
    await test.info().attach(`reading-${WINDOW_PX}.json`, { body: JSON.stringify(r, null, 2), contentType: 'application/json' })
    await shoot(`accounts-${WINDOW_PX}-two-columns.png`)

    // Tab: every card in turn, left then right, then the next row.
    const cards = page.locator('[data-testid="accounts-row"]')
    const n = await cards.count()
    const boxes = await cards.evaluateAll((els) => els.map((e) => { const b = e.getBoundingClientRect(); return { left: Math.round(b.left), top: Math.round(b.top) } }))
    for (let i = 1; i < n; i++) {
      const [a, b] = [boxes[i - 1], boxes[i]]
      expect(b.top > a.top || (b.top === a.top && b.left > a.left), `card ${i} after card ${i - 1}: ${JSON.stringify([a, b])}`).toBe(true)
    }
    expect(boxes.some((b, i) => i > 0 && b.top === boxes[i - 1].top), 'two cards share a row').toBe(true)
    // A card may hold one real button: the mockup's "sign in" where its
    // sign-in has ended (review F2), or Refresh on an old reading (#904). Tab
    // stops on it, then goes on to the next card. The seed has a card with
    // each, so both steps are walked.
    const signInNow = 'accounts-card-sign-in-now'
    const refreshNow = 'accounts-card-refresh'
    expect(await cards.locator(`[data-testid="${signInNow}"]`).count(), 'a card with an ended sign-in shows its button').toBeGreaterThan(0)
    expect(await cards.locator(`[data-testid="${refreshNow}"]`).count(), 'the one card with an old reading shows Refresh').toBe(1)
    const walked = new Set<string | null>()
    await cards.first().focus()
    for (let i = 1; i < n; i++) {
      const own = cards.nth(i - 1).locator(`[data-testid="${signInNow}"], [data-testid="${refreshNow}"]`)
      if (await own.count()) {
        await page.keyboard.press('Tab')
        expect(await own.evaluate((el) => el === document.activeElement), `Tab after card ${i - 1} lands on its button`).toBe(true)
        walked.add(await own.getAttribute('data-testid'))
      }
      await page.keyboard.press('Tab')
      expect(await cards.nth(i).evaluate((el) => el === document.activeElement), `Tab lands on card ${i}`).toBe(true)
    }
    expect([...walked].sort(), 'both buttons were walked').toEqual([refreshNow, signInNow])
  })

  test(`the page from 800 to 1600 px: one column under ${CARD_TWO_COLUMNS_PAGE_PX} px, two from it, never stretched; nothing cut; the bar moves no card`, async () => {
    const edges = [CARD_TWO_COLUMNS_PAGE_PX - 1, CARD_TWO_COLUMNS_PAGE_PX]
    const widths = [...Array.from({ length: (1600 - 800) / 20 + 1 }, (_, i) => 800 + i * 20), ...edges]
    for (const pagePx of widths) {
      const r = await measure({ pagePx })
      const at = `at a ${pagePx} px page`
      expect(Math.abs(r.page - pagePx), at).toBeLessThanOrEqual(0.5)
      expectCards(r, at)
    }
    // Opening and closing the bar never moves a card: the page's width
    // decides the columns, not the room the bar leaves.
    for (const pagePx of [1000, CARD_TWO_COLUMNS_PAGE_PX, 1500]) {
      const open = await measure({ pagePx })
      await page.click('[data-testid="accounts-bar-close"]')
      await expect(page.locator('[data-testid="accounts-bar"]')).toHaveCount(0)
      const closed = await measure({ pagePx })
      expect(closed.boxes.length).toBe(open.boxes.length)
      closed.boxes.forEach((b, i) => {
        const a = open.boxes[i]
        expect(Math.abs(b.left - a.left) + Math.abs(b.top - a.top) + Math.abs(b.width - a.width), `at a ${pagePx} px page: card ${i} moved when the bar closed`).toBeLessThanOrEqual(0.5)
      })
      await card(/^Work$/).click()
      await page.waitForSelector('[data-testid="accounts-bar"]')
    }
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

    // 2.1.3-beta.45 (#904): a figure more than 6 hours old says its age on the card, and its details offer Refresh; a fresh one
    // does neither. The pictures of both, in both themes, as a 1500 px window draws them.
    await measure({ windowPx: 1500 })
    const refresh = bar.locator('[data-testid="accounts-refresh"]')
    const pictures = async (of: string, name: string | RegExp): Promise<void> => {
      for (const theme of ['dark', 'light'] as const) {
        await page.evaluate((v) => { document.documentElement.dataset.theme = v }, theme)
        await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
        await shoot(`accounts-${of}-card-${theme}.png`, card(name))
        await shoot(`accounts-${of}-bar-${theme}.png`, bar)
      }
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    }
    await expect(refresh).toHaveCount(0)
    await pictures('fresh-reading', /^Work$/)
    const old = card(/^Spare$/)
    await expect(old.locator('[data-testid="accounts-card-reset"]')).toHaveAttribute('data-kind', 'old')
    await expect(old.locator('[data-testid="accounts-card-reset"]')).toHaveText(/ago$/)
    await old.click()
    await expect(refresh).toHaveCount(1)
    await pictures('old-reading', /^Spare$/)
  })
})
