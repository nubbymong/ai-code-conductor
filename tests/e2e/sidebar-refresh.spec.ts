/**
 * 2.1.3-beta.32, lane L16: the sidebar refresh, shot in the
 * built app with its real stylesheet, beside the approved sidebar mockup v7
 * (v6 approved on canvas 6c79d992240ffd63898464e0, R6, with note a7; Services
 * v3 a3 and Accounts+Machines v3 a3). The owner asked for a review of the
 * real UX after the build ("ensure fable does a review of the real UX
 * after"); these shots are what that review starts from, each beside
 * its v7 frame:
 *
 * - sidebar-cards.png, v7's window frame (data-frame "p1"): the sidebar with
 *   a selected card, unselected ones (dimmer, a dimmer left line), one that
 *   needs the user (its amber lobe from the right) and one at work. At the
 *   default width (256) the selected card's pill is whole: the account gives
 *   way first (review finding 8; the build's reading was "e0" there).
 * - sidebar-narrow.png, v7's "Harness and model" key ("As room shrinks")
 *   on its "Sidebar widths" frames: the sidebar narrowed until the pill
 *   beside the longest account gives up its effort, the account still there
 *   (cut first, to 40% of the row). At the floor (200, data-frame "w200")
 *   the card gives up a row instead: the account goes and the pill has the
 *   row again (v7 fitFor measures the account only while it is shown), which
 *   is read, not shot.
 * - tab-headers.png, v7's "Tab headers" frames (data-frame "tw" and "tn"):
 *   the open tab lit in its own colour, the needs-you mark, the others low.
 * - quick-start.png, v7's "Quick Start" frame (data-frame "q"): its 10px
 *   label (v7 R2b, the owner's "add quick header back in but smaller"), a
 *   running pin with its count, a ready one and a terminal.
 * - sidebar-reattaching.png, tab-headers-reattaching.png and
 *   header-reattaching.png (2.1.3-beta.33, lane V1, from the Fable review of
 *   the released beta.32, finding 2): the approved "Notices and dialogs"
 *   mockup v1's re-attaching state (its v7-nd-show-re-attach). Two quiet
 *   tabs, the shown one among them, are told their helper is updating, as
 *   main tells them (remote:helperUpdate): each tab's lamp is a ring, the
 *   open tab's light low, the header's lamp a ring, each card's pill the
 *   grey dots. Their stand-ins' first output is the attach: every lamp is
 *   solid again, which is read, not shot. Shot in the tab headers' test,
 *   after its own shot.
 * - page-tabs-dark.png, page-tabs-light.png, page-tabs-session-dark.png,
 *   page-tabs-session-light.png and page-tabs-narrow.png (2.1.3-beta.40, One
 *   page tab, PAGE39 PR 2): the strip with two pinned pages and the page tab at
 *   its right end, and More tabs counting the session tabs that do not fit, in
 *   the built app with its real stylesheet, dark and light; the same strip
 *   with a session tab on screen beside them (the pins upright, the page tab
 *   italic, none of them lit), dark and light; then squeezed until the pinned
 *   tabs are down to their icons. Shot in the tab headers' test, after its own
 *   shots, and every page is closed again.
 * - sidebar-saved.png, sidebar-search.png, sidebar-compact-saved.png and
 *   sidebar-compact.png (2.1.3-beta.33, lane SB): the approved "Sidebar and
 *   title bar" mockup v8 (canvas 5b62f2d2c19a90a247b94b0e). Saved as one-line
 *   rows under the one small header, Ask and the tip as foot cards; the
 *   search, there because the list is longer than the panel (a live
 *   measure), with its matches and the rows that do not match stepped back;
 *   and the compact view, turned on from the sidebar's right-click menu, in
 *   Saved and in Running. Twenty more saved configs, in one group, are
 *   seeded so Saved is longer than the panel and has a group over its loose
 *   rows.
 *
 * - The cards' one left edge (the owner's report on the released
 *   2.1.3-beta.33, "the alignment of the left panels is now off"). The seed is
 *   still an earlier version's, with a section, so the built app maps it into
 *   groups at start (utils/foldSections, 2.1.3-beta.44): the pinned config two
 *   tabs started from is then in the group the section became, and one more
 *   tab started from a config of the group Services, so Running draws a group
 *   of two cards, another group's card (lit for a moment: the owner's own pair,
 *   an unlit card beside a lit card of another group) and the Ungrouped tail's.
 *   Every card's left edge, width and content start are measured equal in the
 *   cards' shot, with a step put in for a moment as the measure's own mutant
 *   (the first group's block, ml-2: its cards 8px right); under the pointer and
 *   the keys' ring; on the narrowed sidebar; and in the compact view. Saved's
 *   rows are read the same way: a row of the group that was a section, of the
 *   group that was in it, of a group that had no section and the Ungrouped
 *   loose row are measured equal in the Saved shot, with the same mutant, under
 *   the pointer, and in the compact view.
 *
 * - left-running-default.png, left-running-light.png, left-running-narrow.png, left-running-compact.png, left-running-window.png and
 *   left-running-end.png (2.1.3-beta.42, REACH41 PR 7): the Left running group with one card of each state, in a second app of its own (the
 *   last describe of this file), against the approved "Machine setup and Left running" v1, section 2.
 *
 * Four Claude Code tabs are restored from a seeded session list, each on a
 * stand-in for the CLI first on the app's PATH (as window-motion.spec.ts
 * does). Their model, effort and account are sent as main sends them
 * (statusline:update and identity:accountUpdate), the needs-you as main
 * sends it (channels:attention), and one tab's stand-in is set to work. Three
 * pins are seeded for Quick Start, one of them the config two tabs started
 * from. Each shot is asserted on what it must show before it is taken.
 *
 * The shots and sidebar-refresh-readings.json go to SIDEBAR_E2E_OUT
 * (default test-results/sidebar-refresh); each reading is printed as one
 * `[sidebar-refresh]` line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'

const OUT = process.env.SIDEBAR_E2E_OUT ?? path.resolve(__dirname, '../../test-results/sidebar-refresh')

/** The four tabs: the shown one, one beside the longest account, one that
 *  will need the user, one at work. Two were started from the pinned config
 *  `qs-app`, so its Quick Start row counts two. The third was started from
 *  `sv-1`, a saved config of the group Services (a group that had no section), so
 *  Running draws its card under that group's heading, between the first
 *  group's cards and the Ungrouped tail's one (the order of this list). */
const TABS = [
  { id: 'sidebar-e2e-1', label: 'App Dev', key: 'slate-blue', config: 'qs-app', model: 'Opus 5.5', effort: 'xhigh', email: 'dev@example.com' },
  { id: 'sidebar-e2e-2', label: 'Research', key: 'pink', config: 'qs-app', model: 'Sonnet 4.6', effort: 'high', email: 'team-research-shared-seat-04@example.com' },
  { id: 'sidebar-e2e-3', label: 'Docs', key: 'indigo', config: 'sv-1', model: 'Opus 5.5', effort: 'max', email: 'team-research-shared-seat-04@example.com' },
  { id: 'sidebar-e2e-4', label: 'Build', key: 'lavender', config: undefined, model: 'Haiku 4.5', effort: 'low', email: 'dev@example.com' },
] as const
/** Saved configs seeded beside the three pins, in one group (2.1.3-beta.33 lane SB). */
const SAVED_EXTRA = 20
const SAVED_GROUP = { id: 'grp-services', name: 'Services' }
/** A section as an earlier version saved it, holding the pinned `qs-app`: the
 *  start maps it into a group of its name, under which Running draws the two
 *  tabs' cards (the owner's report on 2.1.3-beta.33). */
const RUNNING_SECTION = { id: 'sec-dev', name: 'Conductor Dev' }
/** A group that was in that section, holding the pinned `qs-term`: it keeps its
 *  name and stands before the group the section became. */
const SECTION_GROUP = { id: 'grp-core', name: 'Core', sectionId: RUNNING_SECTION.id }
const SHOWN = TABS[0].id
const LONG = TABS[1].id
const ASKING = TABS[2].id
const WORKING = TABS[3].id

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[sidebar-refresh] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'sidebar-refresh-readings.json'), JSON.stringify(readings, null, 2))
}

// ── The stand-in for the CLI ────────────────────────────────────────────────

/** Quiet until it is sent `g`: then a spinner every half second, as the
 *  CLI's own, so its card shows the working chip; `q` quiets it again. */
function standInScript(): string {
  return [
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    // A check the app runs through pipes (not a tab): answer nothing.
    'if (!process.stdin.isTTY) process.exit(0)',
    'const CRLF = String.fromCharCode(13, 10)',
    "process.stdout.write('Sidebar stand-in: ready' + CRLF)",
    "const frames = ['|', '/', '-', String.fromCharCode(92)]",
    'let at = 0',
    'let working = false',
    "setInterval(() => { if (working) process.stdout.write(String.fromCharCode(13) + frames[at++ % 4] + ' working') }, 500)",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.setEncoding('utf8')",
    "process.stdin.on('data', (c) => {",
    '  if (c.includes(String.fromCharCode(3))) process.exit(0)',
    "  if (c.includes('q')) working = false",
    "  if (c.includes('g')) working = true",
    '})',
    "process.stdin.on('end', () => process.exit(0))",
    '',
  ].join('\n')
}

/** Writes the stand-in into `dir` behind npm's cmd shim; answers the folder
 *  to put first on PATH. */
function installStandIn(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), standInScript())
  fs.writeFileSync(path.join(dir, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    `SET "_prog=${process.execPath}"`,
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%stand-in.js" %*', '',
  ].join('\r\n'))
  return dir
}

/** The four tabs to restore, the first one shown, and three pins. */
function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const sessions = TABS.map((t) => ({
    id: t.id, label: t.label, workingDirectory: work, color: '', identityColorKey: t.key, sessionType: 'local', provider: 'claude',
    ...(t.config ? { configId: t.config } : {}),
  }))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: SHOWN, savedAt: Date.now() }, null, 2))
  // `qs-app` runs two copies, so it is a Multi Spawn pin (as the start's
  // migration would make it); its row ends in its x N control. It is in a
  // section, as an earlier version saved it, so Running draws its two cards
  // under the heading of the group the section becomes.
  const pins = [
    { id: 'qs-app', label: 'App Dev', identityColorKey: 'slate-blue', allowMultiSpawn: true, sectionId: RUNNING_SECTION.id },
    { id: 'qs-docs', label: 'Docs site', identityColorKey: 'rose' },
    { id: 'qs-term', label: 'Terminal', identityColorKey: 'periwinkle', shellOnly: true, groupId: SECTION_GROUP.id },
  ].map((p) => ({ workingDirectory: work, color: '', sessionType: 'local', provider: 'claude', pinned: true, ...p }))
  // 2.1.3-beta.33 lane SB: twenty more, not pinned, in one group, so Saved
  // is longer than the panel and brings its search, and its loose rows sit
  // under the Ungrouped header (stand-in names).
  const KEYS = ['mauve', 'violet', 'lavender', 'orchid', 'plum', 'indigo']
  const more = Array.from({ length: SAVED_EXTRA }, (_, i) => ({
    id: `sv-${i + 1}`, label: `Service ${String(i + 1).padStart(2, '0')}`, identityColorKey: KEYS[i % KEYS.length],
    workingDirectory: work, color: '', sessionType: 'local', provider: 'claude', groupId: SAVED_GROUP.id,
  }))
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify([...pins, ...more], null, 2))
  fs.writeFileSync(path.join(config, 'config-groups.json'), JSON.stringify([SAVED_GROUP, SECTION_GROUP], null, 2))
  fs.writeFileSync(path.join(config, 'config-sections.json'), JSON.stringify([RUNNING_SECTION], null, 2))
  // The Allow Multi Spawn page: a start that finds saved configs shows it
  // once over the whole app (its boot gate; the first run of this spec met
  // it in front of the sidebar). Marked as offered, as
  // remote-app-machine.spec.ts marks it, so the app opens on its own pages.
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }, null, 2))
}

// ── The app ─────────────────────────────────────────────────────────────────

const page = () => ctx!.page
const card = (id: string) => page().locator(`[data-session-id="${id}"]`)
const aside = () => page().locator('aside').filter({ has: page().getByTestId('running-tab') })
/** The sidebar in either view (2.1.3-beta.33 lane SB). */
const side = () => page().getByTestId('sidebar')
/** Each part's drawn height, for the compact view's readings. */
const heights = (): Promise<Record<string, number | null>> => page().evaluate(() => {
  const h = (sel: string) => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().height) : null }
  return { row: h('.q2-row'), card: h('.session-card'), head: h('.grp-head'), top: h('.side-top'), ask: h('.ask.fcard') }
})

/** Sends `payload` on `channel` to the window, as main sends it. */
const send = (channel: string, payload: unknown): Promise<void> => ctx!.app.evaluate(({ BrowserWindow }, { channel, payload }) => {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(channel, payload)
}, { channel, payload })

const ptyWrite = (sessionId: string, data: string): Promise<void> => page().evaluate(({ sessionId, data }) => {
  const api = (window as unknown as { electronAPI: { pty: { write: (id: string, d: string) => void } } }).electronAPI
  api.pty.write(sessionId, data)
}, { sessionId, data })

/** Keeps the columns main was last given for each tab, from here on: each start's (pty:spawn) and each resize. */
const recordSizes = (): Promise<void> => ctx!.app.evaluate(({ ipcMain }) => {
  const last: Record<string, number> = {}
  ;(globalThis as Record<string, unknown>).__givenCols = last
  ipcMain.on('pty:resize', (_e, id: string, cols: number) => { last[id] = cols })
  // A start's size is in its options: the handler main registered is called on, unchanged.
  const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (e: unknown, ...args: unknown[]) => unknown> })._invokeHandlers
  const spawn = handlers.get('pty:spawn')
  if (!spawn) throw new Error('main has no pty:spawn handler to read a start\'s size from')
  handlers.set('pty:spawn', (e, ...args) => {
    const [id, options] = args as [string, { cols?: number } | undefined]
    if (options?.cols) last[id] = options.cols
    return spawn(e, ...args)
  })
})
/** The columns each of the four tabs has been given, the hidden ones too. */
const givenCols = async (): Promise<number[]> => {
  const last = await ctx!.app.evaluate(() => ({ ...((globalThis as Record<string, unknown>).__givenCols as Record<string, number>) }))
  return TABS.map((t) => last[t.id] ?? 0)
}
/** Waits until none of these tabs has had output for `ms`: a resized console repaints, and a repaint ends a re-attaching state. */
const quiet = (ids: string[], ms: number): Promise<void> => page().evaluate(({ ids, ms }) => new Promise<void>((done) => {
  const api = (window as unknown as { electronAPI: { pty: { onData: (id: string, cb: () => void) => () => void } } }).electronAPI
  let timer = 0
  const offs: Array<() => void> = []
  const wait = (): void => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => { offs.forEach((off) => off()); done() }, ms)
  }
  for (const id of ids) offs.push(api.pty.onData(id, wait))
  wait()
}), { ids, ms })

/** Each card's harness pill: what of it is shown, and its model's words. */
const fits = (): Promise<Record<string, string | null>> => page().evaluate((ids) => {
  const got: Record<string, string | null> = {}
  for (const id of ids) got[id] = document.querySelector(`[data-session-id="${id}"] [data-testid="harness-pill"]`)?.getAttribute('data-fit') ?? null
  return got
}, TABS.map((t) => t.id))

/** Each card's (or row's) left edge, width and content start, in CSS px to a
 *  tenth (the owner's report on 2.1.3-beta.33: the left edges must line up
 *  down the list, whatever heading they are under). */
type Edge = { id: string | null; left: number; width: number; content: number }
const edgesIn = (list: string, item: string, id: string, content: string): Promise<Edge[]> => page().evaluate((a) => {
  const tenth = (n: number) => Math.round(n * 10) / 10
  return [...document.querySelectorAll(`[data-testid="${a.list}"] ${a.item}`)].map((el) => {
    const box = el.getBoundingClientRect()
    const inner = el.querySelector(a.content)?.getBoundingClientRect()
    return { id: el.getAttribute(a.id), left: tenth(box.left), width: tenth(box.width), content: tenth(inner?.left ?? Number.NaN) }
  })
}, { list, item, id, content })
/** Running's cards: the content starts at the card's rows. */
const edges = (): Promise<Edge[]> => edgesIn('running-list', '.session-card', 'data-session-id', '.cd-rows')
/** Saved's rows: the content starts at the row's dot. */
const savedEdges = (): Promise<Edge[]> => edgesIn('saved-list', '[data-testid="config-row"]', 'data-config-id', '.sv-dot')
/** One left edge, one width, one content start for every one of `count`. */
const oneEdge = (e: Edge[], count: number = TABS.length): boolean => e.length === count
  && new Set(e.map((x) => x.left)).size === 1 && new Set(e.map((x) => x.width)).size === 1 && new Set(e.map((x) => x.content)).size === 1
const edgeOf = (e: Edge[], id: string): Edge => e.find((x) => x.id === id)!
/** Saved holds the three pins and the twenty beside them. */
const SAVED_ROWS = 3 + SAVED_EXTRA

/** The Saved and Running views of the switch: is the word cut, is the icon
 *  shown. (#315: the icon gives way before a word is cut.) */
const views = (): Promise<{ id: string; cut: boolean; icon: string }[]> => page().evaluate(() => (['saved', 'running'] as const).map((id) => {
  const label = document.querySelector(`[data-testid="panel-tab-${id}-label"]`) as HTMLElement
  const icon = document.querySelector(`[data-testid="panel-tab-${id}"] svg`) as SVGElement
  return { id, cut: label.scrollWidth > label.clientWidth, icon: getComputedStyle(icon).display }
}))

test.describe('The sidebar, beside mockup v8', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner (the stand-in is a cmd shim)')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({
      seedExtra: seed,
      env: (dataDir) => {
        const bin = installStandIn(path.join(dataDir, 'stand-in'))
        return { PATH: [bin, process.env.PATH ?? ''].join(path.delimiter) }
      },
    })
    // The window on the primary display at 1280 by 720, shown, so it is laid
    // out and drawn.
    const area = await ctx.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
    const win = await ctx.app.browserWindow(ctx.page)
    await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(720, area.height) })
    const prompt = ctx.page.getByRole('dialog', { name: /Resume sessions/i })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    // Before the tabs start, so that each start's width is kept too.
    await recordSizes()
    await prompt.getByRole('button', { name: 'Resume' }).click()
    await ctx.page.locator('[data-testid="panel-tab-running"]').click()
    await expect(ctx.page.locator('.session-card')).toHaveCount(TABS.length, { timeout: 45_000 })
    // Each tab shown once, last to first, so each has started and listens for
    // its own updates; the first is shown at the end.
    for (const t of [...TABS].reverse()) {
      await card(t.id).click()
      await expect(ctx.page.locator(`[data-terminal-session="${t.id}"] .xterm`)).toHaveCount(1, { timeout: 30_000 })
      await ctx.page.waitForTimeout(800)
    }
    // Each tab's model and effort (the status line's tick) and its account
    // (the identity main reads at the start), as main sends them.
    for (const t of TABS) {
      await send('statusline:update', { sessionId: t.id, model: t.model, effortLevel: t.effort, contextUsedPercent: 42, contextRemainingPercent: 58 })
      await send('identity:accountUpdate', { sessionId: t.id, email: t.email, colourKey: t.key })
    }
    for (const t of TABS) {
      await expect(card(t.id).getByTestId('harness-model')).toHaveCount(1, { timeout: 15_000 })
      await expect(card(t.id).getByTestId('effort-pill')).toHaveCount(1, { timeout: 15_000 })
    }
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
    ctx = undefined
  })

  test('the sidebar: a selected card, unselected ones, one that needs you and one at work (v7 frame p1)', async () => {
    await ptyWrite(WORKING, 'g')
    await expect(card(WORKING).getByTestId('working-badge')).toHaveCount(1, { timeout: 15_000 })
    // The owner's own pair (the shot of the report on 2.1.3-beta.33): an
    // unlit card beside a LIT card of another group. The Docs card is drawn under the group Services, so it is lit
    // for a moment (before its needs-you is sent: opening a tab clears that
    // mark) and every card's edges are read with it lit.
    await card(ASKING).click()
    await expect(card(ASKING)).toHaveAttribute('aria-current', 'true')
    await expect(card(SHOWN)).not.toHaveAttribute('aria-current', 'true')
    await page().mouse.move(900, 400)
    await page().waitForTimeout(600)
    const litInGroup = await edges()
    await card(SHOWN).click()
    await expect(card(SHOWN)).toHaveAttribute('aria-current', 'true')
    await send('channels:attention', { sessionId: ASKING, needsAttention: true })
    await expect(card(ASKING)).toHaveAttribute('data-attention', 'true', { timeout: 15_000 })
    for (const t of TABS.slice(1)) await expect(card(t.id)).not.toHaveAttribute('aria-current', 'true')
    // No label above the lists (Services v3 a3).
    await expect(aside()).not.toContainText('Active Sessions')
    await page().mouse.move(900, 400)
    await page().waitForTimeout(1200)
    const states = await page().evaluate((ids) => ids.map((id) => {
      const el = document.querySelector(`[data-session-id="${id}"]`)
      return { id, state: el?.getAttribute('data-state') ?? null, attention: el?.getAttribute('data-attention') ?? null, current: el?.getAttribute('aria-current') ?? null }
    }), TABS.map((t) => t.id))
    const cardFits = await fits()
    const cardWidth = await aside().evaluate((el) => (el as HTMLElement).style.width)
    record('cards', { states, fits: cardFits, width: cardWidth })
    // The pinned reading at the default width: the shown card keeps its
    // effort beside its account (review finding 8).
    expect(cardWidth).toBe('256px')
    expect(cardFits[SHOWN], JSON.stringify(cardFits)).toBe('full')
    // The cards' one left edge (the owner's report on 2.1.3-beta.33): the
    // two cards of the group the section became (the shown one among them,
    // lit), the one in the group Services (lit, as read above) and the one in
    // the Ungrouped tail start at one edge, are one width and start their
    // content at one place.
    await expect(page().getByTestId('running-list').getByTestId('group-header-name')).toHaveText([RUNNING_SECTION.name, SAVED_GROUP.name])
    await expect(page().getByTestId('ungrouped-sessions-header')).toHaveCount(1)
    // Each card is under its own group's heading, and the Build card in the
    // Ungrouped tail, under none.
    const groupOf = (id: string) => card(id).evaluate((el) => {
      for (let n = el.parentElement; n && n.getAttribute('data-testid') !== 'running-list'; n = n.parentElement) {
        const name = n.querySelector('[data-testid="group-header-name"]')
        if (name) return name.textContent?.trim() ?? null
      }
      return null
    })
    expect(await groupOf(SHOWN)).toBe(RUNNING_SECTION.name)
    expect(await groupOf(LONG)).toBe(RUNNING_SECTION.name)
    expect(await groupOf(ASKING)).toBe(SAVED_GROUP.name)
    expect(await groupOf(WORKING)).toBeNull()
    const lined = await edges()
    await aside().screenshot({ path: path.join(OUT, 'sidebar-cards.png'), animations: 'disabled' })
    // The measure's own mutant: a step (the first group's block, ml-2) puts its
    // two cards right of the tail's, and the measure says so; then it is taken
    // out again.
    const body = page().getByTestId('running-list').locator('.grp-block').filter({ has: page().locator(`[data-session-id="${SHOWN}"]`) })
    await expect(body).toHaveCount(1)
    await body.evaluate((el) => el.classList.add('ml-2'))
    const stepped = await edges()
    await body.evaluate((el) => el.classList.remove('ml-2'))
    // Under the pointer: an unlit card of the first group, then the lit one.
    await card(LONG).hover()
    await page().waitForTimeout(400)
    const hoverUnlit = await edges()
    await card(SHOWN).hover()
    await page().waitForTimeout(400)
    const hoverLit = await edges()
    await page().mouse.move(900, 400)
    // The keys' ring, from the list, on each card in turn; Escape takes it off.
    const list = page().getByTestId('running-list')
    await list.focus()
    const ring: { on: string | null; edges: Edge[] }[] = []
    for (let i = 0; i < TABS.length; i++) {
      await list.press('ArrowDown')
      await expect(page().locator('.session-card.card-focus')).toHaveCount(1)
      ring.push({ on: await page().locator('.session-card.card-focus').getAttribute('data-session-id'), edges: await edges() })
    }
    await list.press('Escape')
    await expect(page().locator('.session-card.card-focus')).toHaveCount(0)
    const step = edgeOf(stepped, SHOWN).left - edgeOf(stepped, ASKING).left
    record('edges', { lined, litInGroup, stepped: { step, edges: stepped }, hoverUnlit, hoverLit, ring })
    expect(oneEdge(lined), JSON.stringify(lined)).toBe(true)
    // The owner's pair: one group's card lit, an unlit card of another beside it.
    expect(oneEdge(litInGroup), JSON.stringify(litInGroup)).toBe(true)
    expect(litInGroup, JSON.stringify(litInGroup)).toEqual(lined)
    expect(oneEdge(stepped), JSON.stringify(stepped)).toBe(false)
    expect(step, JSON.stringify(stepped)).toBeGreaterThan(0)
    expect(edgeOf(stepped, LONG).left - edgeOf(stepped, WORKING).left, JSON.stringify(stepped)).toBe(step)
    expect(edgeOf(stepped, ASKING), JSON.stringify(stepped)).toEqual(edgeOf(lined, ASKING))
    expect(edgeOf(stepped, WORKING), JSON.stringify(stepped)).toEqual(edgeOf(lined, WORKING))
    expect(hoverUnlit, JSON.stringify(hoverUnlit)).toEqual(lined)
    expect(hoverLit, JSON.stringify(hoverLit)).toEqual(lined)
    expect(ring.map((r) => r.on), JSON.stringify(ring)).toEqual(TABS.map((t) => t.id))
    for (const r of ring) expect(r.edges, JSON.stringify(r)).toEqual(lined)
  })

  test('a narrow sidebar: the pill beside the longest account gives up its effort, and at the floor the account goes (v7: Harness and model, as room shrinks; frame w200)', async () => {
    const before = await fits()
    const colsBefore = await givenCols()
    expect(colsBefore.filter((c) => c > 0), JSON.stringify(colsBefore)).toHaveLength(TABS.length)
    const handle = page().getByTestId('sidebar-resize-handle')
    const box = (await handle.boundingBox())!
    const at = { x: box.x + box.width / 2, y: 300 }
    // The drag the edge takes (Sidebar.tsx startSidebarResize): its press on
    // the edge, then the window's moves, one pixel at a time to the left,
    // each given time to lay out and measure, until `stop` holds or `px` are
    // gone, then its release. Sent as events, so nothing drawn over the edge
    // can take them. Answers each change of the watched card's fit on the way.
    const drag = (px: number, stop: 'e0' | null) => page().evaluate(async ({ id, x, y, px, stop }) => {
      const edge = document.querySelector('[data-testid="sidebar-resize-handle"]')!
      const side = edge.closest('aside') as HTMLElement
      const fitOf = () => document.querySelector(`[data-session-id="${id}"] [data-testid="harness-pill"]`)?.getAttribute('data-fit') ?? null
      // Two frames (the layout, the card's measure and its redraw) and a
      // little more; never longer than half a second if frames are slow.
      const settle = () => Promise.race([
        new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))),
        new Promise((r) => setTimeout(r, 500)),
      ])
      edge.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, isPrimary: true, bubbles: true, cancelable: true }))
      const seen: { width: string; fit: string | null }[] = []
      let dx = 0
      while (dx > -px) {
        dx -= 1
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: x + dx, clientY: y, buttons: 1, pointerId: 1, isPrimary: true, bubbles: true }))
        await settle()
        const fit = fitOf()
        if (seen.at(-1)?.fit !== fit) seen.push({ width: side.style.width, fit })
        if (stop && fit === stop) break
      }
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: x + dx, clientY: y, pointerId: 1, isPrimary: true, bubbles: true }))
      await settle()
      return { seen, width: side.style.width }
    }, { id: LONG, ...at, px, stop })

    // Narrowing: the account keeps up to 40% of the row and is cut first, so
    // the pill beside the longest account lets go of its effort while the
    // account is still there (mockup v7 fitFor, with the account giving way
    // first: Badges.tsx harnessFit, review finding 8). Its model's tail and
    // its model would go next, below the width at which the card gives up
    // the account's row.
    const narrowing = await drag(56, 'e0')
    record('narrow walk', narrowing)
    expect(narrowing.seen.at(-1)?.fit, `the pill beside the longest account gives up its effort: ${JSON.stringify(narrowing)}`).toBe('e0')
    await expect(card(LONG).locator('.cd-acct')).toBeVisible()
    await page().mouse.move(900, 400)
    await page().waitForTimeout(600)
    const narrow = await fits()
    expect(narrow[LONG]).toBe('e0')
    // No pill grew as the sidebar narrowed.
    const order = ['full', 'e0', 'm1', 'logo']
    for (const t of TABS) expect(order.indexOf(narrow[t.id] ?? 'full'), `${t.id}: ${before[t.id]} -> ${narrow[t.id]}`).toBeGreaterThanOrEqual(order.indexOf(before[t.id] ?? 'full'))
    // Neither view's word is cut: the icons gave way first.
    const narrowViews = await views()
    expect(narrowViews.filter((v) => v.cut), JSON.stringify(narrowViews)).toEqual([])
    // Narrowed, the cards still keep one left edge and one width (the
    // owner's report on 2.1.3-beta.33).
    const narrowEdges = await edges()
    record('narrow', { before, narrow, width: narrowing.width, views: narrowViews, edges: narrowEdges })
    expect(oneEdge(narrowEdges), JSON.stringify(narrowEdges)).toBe(true)
    await aside().screenshot({ path: path.join(OUT, 'sidebar-narrow.png'), animations: 'disabled' })

    // At the floor (SIDEBAR_WIDTH_MIN, 200) the card gives up a row: the
    // account goes, and the machine sits beside the pill, which has the row
    // again (styles.css @container card (width < 176px), as v7 draws it).
    const floor = await drag(60, null)
    expect(floor.width).toBe('200px')
    await expect(card(LONG).locator('.cd-acct')).toBeHidden()
    const floorViews = await views()
    expect(floorViews.filter((v) => v.cut), JSON.stringify(floorViews)).toEqual([])
    const floorEdges = await edges()
    record('floor', { walk: floor, fits: await fits(), views: floorViews, edges: floorEdges })
    expect(oneEdge(floorEdges), JSON.stringify(floorEdges)).toBe(true)
    // Back to the default width for the shots after (the edge's double-click).
    await handle.dispatchEvent('dblclick')
    await expect.poll(() => aside().evaluate((el) => (el as HTMLElement).style.width), { timeout: 10_000 }).toBe('256px')
    // Each terminal's columns follow the sidebar, the hidden tabs' a second
    // after the width has held (terminalSize.ts): the tests after start once
    // every tab has the default sidebar's width again, one column of
    // rounding aside.
    await expect.poll(async () => (await givenCols()).map((c, i) => Math.abs(c - colsBefore[i]) <= 1), { message: `every tab has its width again (was ${colsBefore.join(', ')})`, timeout: 15_000 }).toEqual(TABS.map(() => true))
  })

  test('the tab headers: the open tab lit, the needs-you mark, the others low (v7 frames tw and tn); then two re-attaching, and attached', async () => {
    const strip = page().locator('.tab-strip')
    await expect(strip.getByTestId('session-tab')).toHaveCount(TABS.length)
    await expect(strip.locator('.session-tab-shell[data-open="true"]')).toHaveCount(1)
    await expect(strip.getByTestId('tab-needs-you-mark')).toHaveCount(1)
    await page().mouse.move(900, 400)
    await page().waitForTimeout(600)
    const tabs = await strip.evaluate((el) => Array.from(el.querySelectorAll('.session-tab-shell')).map((t) => ({
      name: t.querySelector('.tab-nm')?.textContent ?? null, open: t.getAttribute('data-open'), state: t.getAttribute('data-state'),
    })))
    record('tabs', tabs)
    await strip.screenshot({ path: path.join(OUT, 'tab-headers.png'), animations: 'disabled' })

    // 2.1.3-beta.33 (lane V1, finding 2; the notices mockup v1's
    // re-attaching), in this test's slot (the job's time budget counts the
    // spec's tests, snap-e2e-job.test.ts): two quiet tabs, the shown one
    // among them, told their helper is updating; then attached. It leaves
    // an Updating note on those two tabs, out of every later shot.
    const shell = (id: string) => strip.locator(`.session-tab-shell[data-tab-key="${id}"]`)
    const lamp = page().getByTestId('session-header-lamp')
    await card(SHOWN).click()
    await expect(card(SHOWN)).toHaveAttribute('aria-current', 'true')
    // A resized console repaints, and the first output is what ends the state
    // set here. A tab whose helper is updating takes no resize to its program,
    // so in the app no repaint comes to it.
    await quiet([SHOWN, LONG], 750)
    for (const id of [SHOWN, LONG]) await send('remote:helperUpdate', { sessionId: id, state: 'updating' })
    for (const id of [SHOWN, LONG]) {
      await expect(shell(id)).toHaveAttribute('data-link', 'attaching', { timeout: 15_000 })
      await expect(card(id)).toHaveAttribute('data-link', 'attaching')
      await expect(card(id).getByTestId('card-link-dots')).toHaveCount(1)
      await expect(card(id).getByTestId('card-state-pill')).toHaveAttribute('data-state', 'attaching')
    }
    await expect(lamp).toHaveAttribute('data-link', 'attaching')
    await expect(lamp).toHaveAttribute('aria-label', 're-attaching')
    // The others are as they were.
    for (const t of TABS.slice(2)) await expect(shell(t.id)).not.toHaveAttribute('data-link', /.+/)
    await page().mouse.move(900, 400)
    await page().waitForTimeout(800)
    const read = await page().evaluate((ids) => ids.map((id) => {
      const dot = document.querySelector(`.session-tab-shell[data-tab-key="${id}"] .tab-dot`) as HTMLElement | null
      const cs = dot ? getComputedStyle(dot) : null
      return { id, ring: cs?.getPropertyValue('--ring').trim() ?? null, fill: cs?.backgroundColor ?? null, shadow: cs?.boxShadow ?? null }
    }), [SHOWN, LONG, ASKING])
    const header = await lamp.evaluate((el) => ({ fill: getComputedStyle(el).backgroundColor, shadow: getComputedStyle(el).boxShadow }))
    record('re-attaching', { tabs: read, header })
    // A ring: no fill, an inset ring; the tab not re-attaching is solid.
    expect(read[0].ring, JSON.stringify(read)).toBe('1')
    expect(read[1].ring, JSON.stringify(read)).toBe('1')
    expect(read[2].ring, JSON.stringify(read)).toBe('0')
    expect(header.fill).toBe('rgba(0, 0, 0, 0)')
    expect(header.shadow).toContain('inset')
    await aside().screenshot({ path: path.join(OUT, 'sidebar-reattaching.png'), animations: 'disabled' })
    await strip.screenshot({ path: path.join(OUT, 'tab-headers-reattaching.png'), animations: 'disabled' })
    const box = await lamp.evaluate((el) => {
      const r = (el.closest('div[data-link]:not([data-testid])') ?? el).getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    })
    await page().screenshot({ path: path.join(OUT, 'header-reattaching.png'), clip: { x: box.x, y: box.y, width: Math.max(1, Math.min(box.width, 1280)), height: Math.max(1, box.height) }, animations: 'disabled' })
    // Attached: each stand-in's first output; the lamps fill again.
    for (const id of [SHOWN, LONG]) await ptyWrite(id, 'g')
    for (const id of [SHOWN, LONG]) {
      await expect(shell(id)).not.toHaveAttribute('data-link', /.+/, { timeout: 15_000 })
      await expect(card(id)).not.toHaveAttribute('data-link', /.+/)
      await expect(card(id).getByTestId('card-link-dots')).toHaveCount(0, { timeout: 5_000 })
    }
    await expect(lamp).not.toHaveAttribute('data-link', /.+/)
    for (const id of [SHOWN, LONG]) await ptyWrite(id, 'q')
    await page().waitForTimeout(600)
    record('attached', await page().evaluate((ids) => ids.map((id) => {
      const dot = document.querySelector(`.session-tab-shell[data-tab-key="${id}"] .tab-dot`) as HTMLElement | null
      return { id, ring: dot ? getComputedStyle(dot).getPropertyValue('--ring').trim() : null }
    }), [SHOWN, LONG]))

    // 2.1.3-beta.40 (PAGE39 PR 2; the review of it, finding 14): the strip with
    // two pinned pages, the page tab and More tabs, in the built app. The main
    // column is held to 797px, as a stand-in for a window at its 1280px minimum
    // with the sidebar at its widest (a little wide, see below), so the session tabs do not all fit and
    // More tabs counts the rest. (860px was the stand-in while every page tab
    // was 136px wide; with the pinned tabs as wide as their names the first CI
    // read at 860px was Insights 106px, Logs 89px, the page tab 136px, and the
    // session tabs all fit, so More tabs was off. Then Logs became Transcripts,
    // a pinned tab 126px wide and 37px wider, the three tabs and their gaps took
    // 374px of the 373.5px that is half this strip, and the pinned names gave
    // way at the first stand-in, 760px: 797px leaves the session tabs the same room
    // as before.) Then 540px: the pinned tabs give way first. Every page is closed
    // again for the shots after.
    const main = page().locator('main').first()
    const pageTab = (v: string) => page().locator(`[data-testid="tab-pages"] [data-testid="page-tab"][data-page="${v}"]`)
    const rail = (v: string) => page().locator(`aside [data-tour="nav-${v}"]`)
    const pin = async (v: string) => {
      await rail(v).click()
      await expect(pageTab(v)).toHaveAttribute('aria-current', 'page')
      await pageTab(v).click({ button: 'right' })
      await expect(page().getByTestId('page-tab-menu')).toBeVisible({ timeout: 5_000 })
      await page().getByTestId('page-tab-menu-pin').click()
      await expect(pageTab(v)).toHaveAttribute('aria-label', /, pinned$/)
    }
    await main.evaluate((el) => { (el as HTMLElement).style.maxWidth = '797px' })
    await pin('insights')
    await pin('logs')
    await rail('tokenomics').click()
    await expect(pageTab('tokenomics')).toHaveAttribute('aria-current', 'page')
    const readPages = () => page().evaluate(() => {
      const strip = document.querySelector('.tab-strip')!.getBoundingClientRect()
      const tabs = Array.from(document.querySelectorAll('[data-testid="tab-pages"] > .tab')) as HTMLElement[]
      const box = tabs.map((t) => t.getBoundingClientRect())
      const over = document.querySelector('[data-testid="tab-over"]') as HTMLElement
      return {
        stripRight: Math.round(strip.right),
        lastRight: Math.round(box[box.length - 1].right),
        widths: box.map((b) => Math.round(b.width)),
        pinned: tabs.map((t) => t.hasAttribute('data-pinned')),
        fontStyle: tabs.map((t) => getComputedStyle(t.querySelector('.tab-nm')!).fontStyle),
        names: tabs.map((t) => t.querySelector('[data-testid="page-tab"]')!.getAttribute('aria-label')),
        nameShown: tabs.map((t) => getComputedStyle(t.querySelector('.tab-tx')!).display !== 'none'),
        // Whole, hidden (icon only) or cut: a pinned tab shows its name whole or not at all, never a sliver.
        nameState: tabs.map((t) => {
          const nm = t.querySelector('.tab-nm') as HTMLElement
          if (getComputedStyle(t.querySelector('.tab-tx')!).display === 'none' || nm.getBoundingClientRect().top >= t.getBoundingClientRect().bottom - 1) return 'hidden'
          return nm.scrollWidth > nm.clientWidth + 1 ? 'cut' : 'whole'
        }),
        moreOff: over.hasAttribute('data-off'),
        moreCount: document.querySelector('[data-testid="tab-over-count"]')?.textContent ?? null,
      }
    })
    const shoot = async (name: string): Promise<void> => {
      await page().mouse.move(900, 500)
      await page().waitForTimeout(500)
      await page().locator('.tab-strip').first().screenshot({ path: path.join(OUT, name), animations: 'disabled' })
    }
    // What More tabs holds is counted on the row's own measure, a frame after the tabs are in the row (TabBar.tsx), so
    // the open tab can be marked before the count is there: the reading below waits for it.
    await expect(page().getByTestId('tab-over')).not.toHaveAttribute('data-off', /.*/)
    const wide = await readPages()
    record('page-tabs', wide)
    expect(wide.pinned).toEqual([true, true, false])
    expect(wide.names).toEqual(['Insights, pinned', 'Transcripts, pinned', 'Tokenomics'])
    // The page tab, the one the next page replaces, is italic; a pinned tab is upright.
    expect(wide.fontStyle).toEqual(['normal', 'normal', 'italic'])
    // The page tab alone has the fixed width (136px); a pinned tab is as wide as its name, so
    // a short name is a short tab. Whole names, ending at the strip's edge; More tabs counts the rest.
    expect(wide.widths[2], JSON.stringify(wide)).toBeGreaterThanOrEqual(135)
    expect(wide.widths[2], JSON.stringify(wide)).toBeLessThanOrEqual(136)
    for (const w of wide.widths.slice(0, 2)) {
      expect(w, JSON.stringify(wide)).toBeGreaterThanOrEqual(56)
      expect(w, JSON.stringify(wide)).toBeLessThan(wide.widths[2])
    }
    expect(wide.nameShown).toEqual([true, true, true])
    expect(wide.nameState.slice(0, 2), JSON.stringify(wide)).toEqual(['whole', 'whole'])
    expect(wide.lastRight, JSON.stringify(wide)).toBeLessThanOrEqual(wide.stripRight)
    expect(wide.moreOff, JSON.stringify(wide)).toBe(false)
    expect(Number(wide.moreCount)).toBeGreaterThan(0)
    const was = await page().evaluate(() => document.documentElement.dataset.theme ?? 'dark')
    const theme = (t: string) => page().evaluate((v) => { document.documentElement.dataset.theme = v }, t)
    await theme('dark')
    await shoot('page-tabs-dark.png')
    await theme('light')
    await shoot('page-tabs-light.png')
    await theme('dark')
    // A session tab on screen beside the pins and the page tab (review round 2,
    // finding 6): which of them is the page tab, and that none of them is the
    // open one, read from the strip alone.
    await card(SHOWN).click()
    await expect(card(SHOWN)).toHaveAttribute('aria-current', 'true')
    await expect(pageTab('tokenomics')).not.toHaveAttribute('aria-current', 'page')
    const session = await readPages()
    record('page-tabs-session', session)
    expect(session.fontStyle, JSON.stringify(session)).toEqual(['normal', 'normal', 'italic'])
    expect(session.widths, 'opening a session moves nothing').toEqual(wide.widths)
    expect(session.nameState.slice(0, 2), JSON.stringify(session)).toEqual(['whole', 'whole'])
    await shoot('page-tabs-session-dark.png')
    await theme('light')
    await shoot('page-tabs-session-light.png')
    await theme('dark')
    await main.evaluate((el) => { (el as HTMLElement).style.maxWidth = '540px' })
    await page().waitForTimeout(400)
    const narrow = await readPages()
    record('page-tabs-narrow', narrow)
    // Half the strip at most: the pinned tabs shrank first (they were wide enough to hold their names
    // a moment ago, and none is under its icon), the page tab is whole and last.
    expect(Math.min(...narrow.widths.slice(0, 2)), JSON.stringify(narrow)).toBeGreaterThanOrEqual(56)
    expect(narrow.widths[0] + narrow.widths[1], JSON.stringify(narrow)).toBeLessThan(wide.widths[0] + wide.widths[1])
    expect(narrow.widths[2], JSON.stringify(narrow)).toBeGreaterThanOrEqual(130)
    expect(narrow.nameShown[2], JSON.stringify(narrow)).toBe(true)
    // No sliver of a name on a pinned tab (the first read at 540px was Insights at 66px with an "I" and an ellipsis): the pins are down to their icons (the page tab's name is read above).
    expect(narrow.nameState.slice(0, 2), JSON.stringify(narrow)).toEqual(['hidden', 'hidden'])
    expect(narrow.lastRight, JSON.stringify(narrow)).toBeLessThanOrEqual(narrow.stripRight)
    await shoot('page-tabs-narrow.png')
    await theme(was)
    await main.evaluate((el) => { (el as HTMLElement).style.maxWidth = '' })
    // Every page closed, the sessions back, for the shots after this one.
    for (const v of ['tokenomics', 'logs', 'insights']) {
      await pageTab(v).click()
      await page().keyboard.press('Control+w')
    }
    await expect(page().getByTestId('tab-pages')).toHaveCount(0)
    await expect(card(SHOWN)).toHaveAttribute('aria-current', 'true')
  })

  test('Quick Start: its label at 10px, a running pin with its count, a ready one and a terminal (v7 frame q)', async () => {
    const qs = page().getByTestId('quick-start')
    const rows = qs.getByTestId('quick-start-item')
    await expect(rows).toHaveCount(3)
    const label = qs.getByTestId('quick-start-label')
    await expect(label).toHaveText('Quick Start')
    await expect(label).toHaveCSS('font-size', '10px')
    await expect(label).toHaveCSS('line-height', '16px')
    await expect(rows.nth(0)).toHaveAttribute('data-state', 'running')
    await expect(rows.nth(0).getByTestId('quick-start-running-count')).toHaveText('2')
    await expect(rows.nth(1)).toHaveAttribute('data-state', 'ready')
    await page().mouse.move(900, 400)
    await page().waitForTimeout(400)
    record('quick start', await rows.evaluateAll((els) => els.map((el) => ({
      name: el.querySelector('.q2-name')?.textContent ?? null, state: el.getAttribute('data-state'), harness: el.getAttribute('data-harness'),
    }))))
    await qs.screenshot({ path: path.join(OUT, 'quick-start.png'), animations: 'disabled' })
  })

  // 2.1.3-beta.33 lane SB: the approved "Sidebar and title bar" mockup v8.
  test('Saved: one-line rows under the one small header, and Ask and the tip as foot cards (v8)', async () => {
    await page().locator('[data-testid="panel-tab-saved"]').click()
    const rows = side().getByTestId('config-row')
    await expect(rows).toHaveCount(3 + SAVED_EXTRA, { timeout: 10_000 })
    // The one header style, the owner's group's and Ungrouped's: 10px on
    // 16px, the name as typed.
    const names = side().locator('.grp-name')
    await expect(names.filter({ hasText: SAVED_GROUP.name })).toHaveCount(1)
    await expect(side().getByTestId('ungrouped-configs-header').locator('.grp-name')).toHaveText('Ungrouped')
    const heads = await names.evaluateAll((els) => els.map((el) => { const cs = getComputedStyle(el); return { text: el.textContent, size: cs.fontSize, line: cs.lineHeight, case: cs.textTransform } }))
    expect(heads.length, JSON.stringify(heads)).toBeGreaterThanOrEqual(2)
    for (const h of heads) expect({ size: h.size, line: h.line, case: h.case }, JSON.stringify(h)).toEqual({ size: '10px', line: '16px', case: 'none' })
    // A row is one line; App Dev runs twice, so its pill counts two.
    const app = side().locator('[data-config-id="qs-app"]')
    await expect(app).toHaveAttribute('data-state', 'running')
    await expect(app.getByTestId('config-row-running-count')).toHaveText('2')
    expect(Math.round((await rows.first().boundingBox())!.height)).toBe(32)
    // Ask is its name, no subtitle (review finding 11).
    const ask = side().locator('[data-ux-id="sidebar-ask-pill"]')
    await expect(ask.locator('[data-ux-id="sidebar-ask-name"]')).toHaveText('Ask Conductor')
    await expect(ask).toHaveClass(/\bfcard\b/)
    expect(await ask.textContent()).not.toContain('--')
    await page().mouse.move(900, 400)
    await page().waitForTimeout(600)
    record('saved', {
      rows: await rows.evaluateAll((els) => els.slice(0, 4).map((el) => ({ name: el.querySelector('.q2-name')?.textContent ?? null, state: el.getAttribute('data-state'), title: el.getAttribute('title') }))),
      heights: await heights(),
      search: await side().getAttribute('data-search'),
    })
    // The rows' one left edge (the owner's report on 2.1.3-beta.33): the four
    // places a row can be (in the group that was a section, in the group that
    // was in it, in a group that had no section, loose at the top) start at one
    // edge, are one width and start their content at one place.
    const savedRow = (id: string) => page().getByTestId('saved-list').locator(`[data-config-id="${id}"]`)
    const blockOf = (id: string) => page().getByTestId('saved-list').locator('.grp-block').filter({ has: page().locator(`[data-config-id="${id}"]`) })
    await expect(page().getByTestId('saved-list').getByTestId('group-header-name')).toHaveText([SECTION_GROUP.name, RUNNING_SECTION.name, SAVED_GROUP.name])
    await expect(blockOf('qs-term').getByTestId('group-header-name')).toHaveText(SECTION_GROUP.name)
    await expect(blockOf('qs-app').getByTestId('group-header-name')).toHaveText(RUNNING_SECTION.name)
    await expect(blockOf('sv-1').getByTestId('group-header-name')).toHaveText(SAVED_GROUP.name)
    await expect(blockOf('qs-docs')).toHaveCount(0)
    await expect(page().getByTestId('ungrouped-configs-header')).toHaveCount(1)
    const lined = await savedEdges()
    await side().screenshot({ path: path.join(OUT, 'sidebar-saved.png'), animations: 'disabled' })
    // The measure's own mutant: a step (one group's block, ml-2) puts its row
    // right of the others, and the measure says so; then it is taken out again.
    const body = blockOf('qs-app')
    await expect(body).toHaveCount(1)
    await body.evaluate((el) => el.classList.add('ml-2'))
    const stepped = await savedEdges()
    await body.evaluate((el) => el.classList.remove('ml-2'))
    // Under the pointer: a row of one group, then a row of another.
    await savedRow('qs-app').hover()
    await page().waitForTimeout(400)
    const hoverIn = await savedEdges()
    await savedRow('sv-3').hover()
    await page().waitForTimeout(400)
    const hoverOut = await savedEdges()
    await page().mouse.move(900, 400)
    await page().getByTestId('saved-list').evaluate((el) => { el.scrollTop = 0 })
    const step = edgeOf(stepped, 'qs-app').left - edgeOf(stepped, 'sv-1').left
    record('savedEdges', { lined, stepped: { step, edges: stepped }, hoverIn, hoverOut })
    expect(oneEdge(lined, SAVED_ROWS), JSON.stringify(lined)).toBe(true)
    expect(oneEdge(stepped, SAVED_ROWS), JSON.stringify(stepped)).toBe(false)
    expect(step, JSON.stringify(stepped)).toBeGreaterThan(0)
    expect(edgeOf(stepped, 'qs-term'), JSON.stringify(stepped)).toEqual(edgeOf(lined, 'qs-term'))
    expect(edgeOf(stepped, 'sv-1'), JSON.stringify(stepped)).toEqual(edgeOf(lined, 'sv-1'))
    expect(hoverIn, JSON.stringify(hoverIn)).toEqual(lined)
    expect(hoverOut, JSON.stringify(hoverOut)).toEqual(lined)
  })

  test('the search: there because Saved is longer than the panel; a typed name lists its matches and steps the others back (v8)', async () => {
    await page().locator('[data-testid="panel-tab-saved"]').click()
    // A live measure of the list, not a count of its rows.
    const measure = () => page().getByTestId('saved-list').evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
    await expect(side()).toHaveAttribute('data-search', '', { timeout: 10_000 })
    const list = await measure()
    expect(list.scroll, JSON.stringify(list)).toBeGreaterThan(list.client + 1)
    const input = side().getByTestId('sidebar-search-input')
    await expect(input).toBeVisible()
    await input.click()
    await input.fill('serv')
    const options = side().getByTestId('sidebar-search-option')
    await expect(options).toHaveCount(6)
    await expect(options.first()).toContainText('Service 01')
    // The rows that do not match step back; nothing moves.
    await expect(side().locator('[data-testid="config-row"][data-dim]')).toHaveCount(3)
    await page().waitForTimeout(400)
    record('search', { list, options: await options.allTextContents(), dim: await side().locator('[data-testid="config-row"][data-dim]').count() })
    await side().screenshot({ path: path.join(OUT, 'sidebar-search.png'), animations: 'disabled' })
    // Enter goes to the match: the row comes into view, lit; Escape clears.
    await input.press('ArrowDown')
    await input.press('Enter')
    const found = side().locator('[data-testid="config-row"][data-found]')
    await expect(found).toHaveCount(1)
    await expect(found).toHaveAttribute('data-config-id', 'sv-2')
    await expect(found).toBeInViewport()
    await input.focus()
    await input.fill('x')
    await input.press('Escape')
    await expect(input).toHaveValue('')
    await expect(side().locator('[data-testid="config-row"][data-dim]')).toHaveCount(0)
    // The suggestions lie over a scrolled list's Scroll up chevron, and the first of them takes its own click (2.1.3-beta.44:
    // the chevron was drawn over it). Only a browser's hit test can say this: no unit test sees it.
    const clickFirstMatch = async (list: string): Promise<void> => {
      const box = page().getByTestId(list).locator('xpath=..')
      await page().getByTestId(list).evaluate((el) => { el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2) })
      await expect(box.getByTestId('list-edge-up')).toHaveCount(1)
      await expect(side().getByTestId('sidebar-search-list')).toHaveAttribute('data-open', '')
      await page().waitForTimeout(400)
      const match = (await options.first().boundingBox())!
      const chevron = (await box.getByTestId('list-edge-up').boundingBox())!
      const at = { x: match.x + match.width / 2, y: match.y + match.height / 2 }
      // The point is on the chevron too, or this would measure nothing.
      expect(at.x > chevron.x && at.x < chevron.x + chevron.width && at.y > chevron.y && at.y < chevron.y + chevron.height, JSON.stringify({ match, chevron })).toBe(true)
      await page().mouse.click(at.x, at.y)
    }
    await input.focus()
    await input.fill('serv')
    await clickFirstMatch('saved-list')
    await expect(found).toHaveAttribute('data-config-id', 'sv-1')
    await expect(input).toHaveValue('')
    // The same in Running. Its four cards fit the panel, so for this the list's box is held low; and Quick Start, which
    // stands between the search and this list, is put away (a panel with no pin has none), so the first match lies over
    // the chevron as it does in Saved.
    await page().locator('[data-testid="panel-tab-running"]').click()
    await card(SHOWN).click()
    await expect(card(SHOWN)).toHaveAttribute('aria-current', 'true')
    const quickStart = page().getByTestId('quick-start')
    const runningBox = page().getByTestId('running-list').locator('xpath=..')
    await quickStart.evaluate((el) => { (el as HTMLElement).style.display = 'none' })
    await runningBox.evaluate((el) => { (el as HTMLElement).style.maxHeight = '120px' })
    await expect(side()).toHaveAttribute('data-search', '', { timeout: 10_000 })
    await input.focus()
    await input.fill('Build')
    await expect(options).toHaveCount(1)
    await clickFirstMatch('running-list')
    await expect(card(WORKING)).toHaveAttribute('aria-current', 'true')
    // Put back as it was for the cases after this one: the list's box, Quick Start, no ring, the first tab shown.
    await runningBox.evaluate((el) => { (el as HTMLElement).style.maxHeight = '' })
    await quickStart.evaluate((el) => { (el as HTMLElement).style.display = '' })
    await page().getByTestId('running-list').press('Escape')
    await card(SHOWN).click()
  })

  test('the compact view: ticked in the sidebar\'s right-click menu, every part smaller, in Saved and in Running (v8)', async () => {
    await page().locator('[data-testid="panel-tab-saved"]').click()
    await page().mouse.move(900, 400)
    const before = await heights()
    // The sidebar's own menu: a right-click on its empty part, not on a row.
    await side().locator('.side-top').click({ button: 'right', position: { x: 3, y: 3 } })
    const item = page().getByTestId('menu-compact-view')
    await expect(item).toHaveAttribute('aria-checked', 'false')
    await item.click()
    await expect(side()).toHaveAttribute('data-density', 'compact', { timeout: 5_000 })
    await expect(side()).not.toHaveAttribute('data-swapping', /.*/, { timeout: 5_000 })
    await page().mouse.move(900, 400)
    await page().waitForTimeout(600)
    const saved = await heights()
    expect(saved.row, JSON.stringify({ before, saved })).toBe(24)
    expect(saved.row!).toBeLessThan(before.row!)
    // Compact, Saved's rows keep one left edge too (the owner's report on 2.1.3-beta.33).
    const compactSavedEdges = await savedEdges()
    expect(oneEdge(compactSavedEdges, SAVED_ROWS), JSON.stringify(compactSavedEdges)).toBe(true)
    await side().screenshot({ path: path.join(OUT, 'sidebar-compact-saved.png'), animations: 'disabled' })
    await page().locator('[data-testid="panel-tab-running"]').click()
    await expect(page().locator('.session-card')).toHaveCount(TABS.length)
    await page().mouse.move(900, 400)
    await page().waitForTimeout(600)
    const running = await heights()
    // Compact, the cards keep one left edge too (the owner's report on 2.1.3-beta.33).
    const compactEdges = await edges()
    record('compact', { before, saved, running, edges: compactEdges, savedEdges: compactSavedEdges })
    expect(running.row).toBe(24)
    expect(oneEdge(compactEdges), JSON.stringify(compactEdges)).toBe(true)
    await side().screenshot({ path: path.join(OUT, 'sidebar-compact.png'), animations: 'disabled' })
  })
})

// ── Left running: the group and its cards (REACH41 PR 7) ─────────────────────

/**
 * 2.1.3-beta.42, lane REACH41, PR 7 (the review of the first run: no shot showed the Left running group, so the card, its tones, its Next try
 * line, its cap and the container queries that take the harness mark and the next try away had only been read by jsdom, which applies none of
 * the stylesheet). The approved "Machine setup and Left running" v1, section 2: one card of each state the card draws, shot in the built app
 * with its real stylesheet at the default width, light, at the floor of the sidebar's width, and compact:
 *
 * - left-running-default.png, left-running-light.png, left-running-narrow.png and left-running-compact.png: the Running tab with nothing
 *   running and the five cards, newest first: Ready (the cap Open), Checking (no cap, the dot breathes), Unreachable (Next try, no cap),
 *   Needs Check (no cap) and Ended (the hollow dot, the cap Continue). The group keeps to half the sidebar's height, so on the runner's
 *   window the list is cut and these show its first cards only: left-running-end.png is the list scrolled to its end, with the Ended card
 *   whole. left-running-window.png is the whole window, for the title bar's Statuses, where the Unreachable and Needs Check machines that
 *   only these cards wait on are news.
 *
 * Main holds no machine here (nothing is tried, nothing changes by itself): the app's list of machines is a stand-in for main's answer to
 * machines:remote:state, and each card's state is pushed as main pushes it (remote:reach), again before each shot. It is a second app of its
 * own, so the shots of the sidebar above are read with no card beside them.
 */
const LEFT_MACHINES = [
  { did: 'a'.repeat(32), name: 'build-box', kind: 'ubuntu' },
  { did: 'b'.repeat(32), name: 'mac-studio', kind: 'macos' },
  { did: 'c'.repeat(32), name: 'garage-pi', kind: 'pi' },
  { did: 'd'.repeat(32), name: 'rocky-box', kind: 'rocky' },
] as const
/** The cards, newest first (the order they are drawn in), each on a machine of the list above and on a saved config of its own. */
const LEFT_CARDS = [
  { id: 'left-e2e-ready', config: 'lr-cfg-ready', label: 'Pi-Miner', machine: 0, key: 'slate-blue', minutes: 12, state: 'ready', word: 'Ready' },
  { id: 'left-e2e-checking', config: 'lr-cfg-checking', label: 'Nightly build', machine: 1, key: 'pink', minutes: 25, state: 'checking', word: 'Checking' },
  { id: 'left-e2e-unreachable', config: 'lr-cfg-unreachable', label: 'Docs site', machine: 2, key: 'indigo', minutes: 70, state: 'unreachable', word: 'Unreachable' },
  { id: 'left-e2e-needs-check', config: 'lr-cfg-needs-check', label: 'Deploy', machine: 3, key: 'lavender', minutes: 190, state: 'needs-check', word: 'Needs Check' },
  { id: 'left-e2e-ended', config: 'lr-cfg-ended', label: 'Old refactor', machine: 0, key: 'rose', minutes: 600, state: 'ended', word: 'Ended' },
] as const

/** The saved configs the cards pair with, and the cards themselves: a state with no tab to restore and five helper cards. */
function seedLeft(dataDir: string): void {
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  const ssh = (c: (typeof LEFT_CARDS)[number]) => ({ host: LEFT_MACHINES[c.machine].name, port: 22, username: 'dev', remotePath: '~/work' })
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify(LEFT_CARDS.map((c) => ({
    id: c.config, label: c.label, workingDirectory: '~/work', color: '', identityColorKey: c.key, sessionType: 'ssh', provider: 'claude', sshConfig: ssh(c),
  })), null, 2))
  const now = Date.now()
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({
    sessions: [], activeSessionId: null, savedAt: now,
    detachedRemotes: LEFT_CARDS.map((c) => ({
      sessionId: c.id, configId: c.config, ...ssh(c), mux: 'helper', did: LEFT_MACHINES[c.machine].did, label: c.label, detachedAt: now - c.minutes * 60_000,
    })),
  }, null, 2))
  // The Allow Multi Spawn page is shown once when a start finds saved configs; marked as offered, as the seed above does.
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }, null, 2))
}

/** What main answers to machines:remote:state: the four machines, by the names the Machines page would give them. */
const leftMachinesState = (): Record<string, unknown> => ({
  available: true,
  bundled: { ok: false, why: 'a stand-in for the shot' },
  candidates: [],
  machines: LEFT_MACHINES.map((m) => ({
    did: m.did, kind: m.kind, os: 'Linux', arch: 'x86-64', reachable: true, label: m.name, name: m.name, target: `dev@${m.name}:22`, checked: true,
    lastCheck: { at: Date.now(), ok: true }, hostName: m.name, customName: false, helperVersion: '0.3.0', inUse: 0,
  })),
})

/** What main pushes (remote:reach) for the five cards: Ready and Ended are the cards' own, and the other three are their machines'. */
const leftView = (): Record<string, unknown> => {
  const now = Date.now()
  const did = (i: number): string => LEFT_MACHINES[i].did
  return {
    machines: [
      { did: did(1), state: 'checking', since: now },
      // Next try 4 min, for the length of a shot (a card says whole minutes, rounded up).
      { did: did(2), state: 'unreachable', how: 'silent', since: now - 5 * 60_000, nextAt: now + 3 * 60_000 + 50_000 },
      { did: did(3), state: 'needs-check', how: 'sign-in', since: now - 20 * 60_000 },
    ],
    waiting: [], taken: [], ended: [], notMade: [],
    cards: { ready: [LEFT_CARDS[0].id], ended: [LEFT_CARDS[4].id] },
  }
}

test.describe('Left running, beside the approved "Machine setup and Left running" v1 (section 2)', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner')

  const states = (): Promise<(string | undefined)[]> => page().locator('[data-testid="left-running-state"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.lr))
  const texts = (id: string): Promise<string[]> => page().locator(`[data-testid="${id}"]`).evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()))

  /** The view is pushed until the cards read as it says (the section's own first read of main's view can land after a push). */
  async function pushLeft(): Promise<void> {
    const want = LEFT_CARDS.map((c) => c.state)
    let got: (string | undefined)[] = []
    for (let i = 0; i < 10; i++) {
      await send('remote:reach', leftView())
      await page().waitForTimeout(400)
      got = await states()
      if (JSON.stringify(got) === JSON.stringify(want)) return
    }
    throw new Error(`the five cards did not read as main pushed them: ${JSON.stringify(got)}`)
  }
  const shootSide = async (name: string): Promise<void> => {
    await page().mouse.move(900, 500)
    await page().waitForTimeout(500)
    await aside().screenshot({ path: path.join(OUT, name), animations: 'disabled' })
  }

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({ seedExtra: seedLeft })
    // Main holds no machine: it is asked for the list once, here, and answers with the four.
    await ctx.app.evaluate(({ ipcMain }, state) => {
      ipcMain.removeHandler('machines:remote:state')
      ipcMain.handle('machines:remote:state', () => state)
    }, leftMachinesState())
    const area = await ctx.app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
    const win = await ctx.app.browserWindow(ctx.page)
    // As tall as the display allows, up to 1000. The group keeps to half the sidebar's height, so on the runner's 720 px window the list of
    // cards is cut all the same: left-running-end.png shows its end.
    await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(1280, area.width), height: Math.min(1000, area.height) })
    // The app read its list of machines at its start (and kept it): opening the Machines page reads it again, so the stand-in's four are the
    // ones the cards name, as the Machines page does. The page is closed again, as the page tabs' test above closes its own.
    await ctx.page.locator('aside [data-tour="nav-machines"]').click()
    const machinesTab = ctx.page.locator('[data-testid="tab-pages"] [data-testid="page-tab"][data-page="machines"]')
    await expect(machinesTab).toHaveAttribute('aria-current', 'page', { timeout: 15_000 })
    await ctx.page.waitForTimeout(1_500)
    await machinesTab.click()
    await ctx.page.keyboard.press('Control+w')
    await expect(ctx.page.getByTestId('tab-pages')).toHaveCount(0, { timeout: 10_000 })
    await ctx.page.locator('[data-testid="panel-tab-running"]').click()
    await expect(ctx.page.getByTestId('left-running-card')).toHaveCount(LEFT_CARDS.length, { timeout: 45_000 })
    await expect(ctx.page.getByTestId('left-running-machine'), 'the cards name no machine: the app did not take the stand-in\'s list').toHaveCount(LEFT_CARDS.length, { timeout: 15_000 })
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
    ctx = undefined
  })

  test('the group, the five states, their words, their machines and their caps, at the default width and in light', async () => {
    await pushLeft()
    const head = await texts('left-running-header')
    expect(head[0], JSON.stringify(head)).toContain('Left running')
    expect(await texts('left-running-count')).toEqual([String(LEFT_CARDS.length)])
    expect(await texts('left-running-state')).toEqual(LEFT_CARDS.map((c) => c.word))
    // Each card names its machine as the Machines page does (never a user name, never an address).
    expect(await texts('left-running-machine')).toEqual(LEFT_CARDS.map((c) => LEFT_MACHINES[c.machine].name))
    // The cap says what a press does where it does something of its own: Open on Ready, Continue on Ended.
    expect(await texts('left-running-cap')).toEqual(['Open', 'Continue'])
    const next = await texts('left-running-next')
    expect(next, JSON.stringify(next)).toHaveLength(1)
    expect(next[0]).toMatch(/^Next try [34] min$/)
    // Only Checking breathes, and Ended's dot is the hollow one.
    const dots = await page().locator('[data-testid="left-running-dot"]').evaluateAll((els) => els.map((e) => ({ breathes: e.classList.contains('rr-host-check'), hollow: e.hasAttribute('data-hollow') })))
    expect(dots.map((d) => d.breathes)).toEqual([false, true, false, false, false])
    expect(dots.map((d) => d.hollow)).toEqual([false, false, false, false, true])
    const tones = await page().locator('[data-testid="left-running-state"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.tone))
    expect(tones).toEqual(['success', 'neutral', 'danger', 'warning', 'neutral'])
    const harness = await page().locator('[data-testid="left-running-harness"]').count()
    // Whether the list of cards is cut by the half of the sidebar the group keeps to (the shot is read for it).
    const list = await page().getByTestId('left-running-cards').evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
    record('left-running', { words: await texts('left-running-state'), machines: await texts('left-running-machine'), caps: await texts('left-running-cap'), next, tones, dots, harness, list })
    expect(harness).toBe(LEFT_CARDS.length)
    // The list is cut here: it draws no scrollbar, and Scroll down alone stands at its top.
    const cardList = page().getByTestId('left-running-cards')
    const edge = (id: string) => cardList.locator('xpath=..').getByTestId(id)
    expect(list.scroll, JSON.stringify(list)).toBeGreaterThan(list.client + 1)
    expect(await cardList.evaluate((el) => (el as HTMLElement).offsetWidth - el.clientWidth), 'a bar takes of the list\'s width').toBe(0)
    await expect(edge('list-edge-down')).toHaveCount(1)
    await expect(edge('list-edge-up')).toHaveCount(0)
    await shootSide('left-running-default.png')
    // The whole window, for the title bar's Statuses (the Unreachable and Needs Check machines that only these cards wait on).
    await page().screenshot({ path: path.join(OUT, 'left-running-window.png'), animations: 'disabled' })
    record('left-running-statuses', { machines: await texts('status-out-machine'), words: await texts('status-out-machine-state'), sessions: await texts('status-out-session-name') })
    // The list scrolled to its end, for the Ended card: whole inside the list, its dot hollow, its cap Continue. Back to the top after it.
    await cardList.evaluate((el) => { el.scrollTop = el.scrollHeight })
    // At the end it is Scroll up alone.
    await expect(edge('list-edge-up')).toHaveCount(1)
    await expect(edge('list-edge-down')).toHaveCount(0)
    const last = await cardList.evaluate((el) => {
      const card = [...el.querySelectorAll('[data-testid="left-running-card"]')].pop() as HTMLElement
      const box = card.getBoundingClientRect()
      const view = el.getBoundingClientRect()
      return {
        cutAbove: Math.floor(Math.max(0, view.top - box.top)),
        cutBelow: Math.floor(Math.max(0, box.bottom - view.bottom)),
        word: card.querySelector('[data-testid="left-running-state"]')?.textContent ?? null,
        hollow: card.querySelector('[data-testid="left-running-dot"]')?.hasAttribute('data-hollow') ?? null,
        cap: card.querySelector('[data-testid="left-running-cap"]')?.textContent ?? null,
      }
    })
    record('left-running-end', last)
    expect(last, JSON.stringify(last)).toEqual({ cutAbove: 0, cutBelow: 0, word: 'Ended', hollow: true, cap: 'Continue' })
    await shootSide('left-running-end.png')
    await cardList.evaluate((el) => { el.scrollTop = 0 })
    const was = await page().evaluate(() => document.documentElement.dataset.theme ?? 'dark')
    await page().evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await pushLeft()
    await shootSide('left-running-light.png')
    await page().evaluate((t) => { document.documentElement.dataset.theme = t }, was)
  })

  test('at the floor of the sidebar the harness mark and the next try give way (the container queries of the card)', async () => {
    await pushLeft()
    await aside().evaluate((el) => { (el as HTMLElement).style.width = '200px' })
    await page().waitForTimeout(600)
    const seen = await page().evaluate(() => {
      const shown = (sel: string): boolean[] => [...document.querySelectorAll(sel)].map((e) => getComputedStyle(e).display !== 'none')
      const card = document.querySelector('[data-testid="left-running-card"]') as HTMLElement
      return { cardWidth: Math.round(card.getBoundingClientRect().width), pill: shown('.lr-card .hpill'), next: shown('.lr-card .lr-next') }
    })
    record('left-running-narrow', seen)
    // The floor is narrower than 200 px in the card: the mark is gone from every card, whatever the next try does.
    expect(seen.cardWidth, JSON.stringify(seen)).toBeLessThan(200)
    expect(seen.pill.some(Boolean), JSON.stringify(seen)).toBe(false)
    await shootSide('left-running-narrow.png')
  })

  test('the compact view: the cards keep their rows', async () => {
    await aside().evaluate((el) => { (el as HTMLElement).style.removeProperty('width') })
    await page().mouse.move(900, 500)
    await side().locator('.side-top').click({ button: 'right', position: { x: 3, y: 3 } })
    const item = page().getByTestId('menu-compact-view')
    await expect(item).toHaveAttribute('aria-checked', 'false')
    await item.click()
    await expect(side()).toHaveAttribute('data-density', 'compact', { timeout: 5_000 })
    await expect(side()).not.toHaveAttribute('data-swapping', /.*/, { timeout: 5_000 })
    await pushLeft()
    expect(await texts('left-running-state')).toEqual(LEFT_CARDS.map((c) => c.word))
    await shootSide('left-running-compact.png')
  })
})
