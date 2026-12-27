// The Feature Guide recorder: runs a walk (src/shared/guide/walks/<name>.json,
// its shape in src/shared/guide/types.ts) against the app on the sample data of
// scripts/readme-shots, and writes for each step the pictures before, while the
// screen changes and after, the box and on-screen name of everything the step
// points at, and the box of every view it names. A target that is not there, is
// hidden or cannot be pressed stops the walk with one line. Once a walk of a
// guide entry is recorded, the guide is opened at that entry and its button
// pressed, and what the walk says the button opens must be on the screen
// (lib/button.cjs). Runs only on a GitHub-hosted Windows runner.
//
//   node scripts/guide-walks/record.cjs --exe <app exe> --app-version <v> --out <dir>
//        [--walks first-config,canvas] [--themes dark,light] [--walk-file <file>]
//
// Without --walks, every walk that has steps. Boxes are in CSS pixels of a 1500
// by 940 window; pictures have twice as many.
//
// A test loads this file for the code that records one walk (recordWalk), with
// a page and a camera of its own: loading it starts nothing.

'use strict'

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { hostedRunnerRefusal } = require('../perf/lib/guard.cjs')
const { REPO, loadMap, selectorOf, mapIdOf } = require('./lib/map.cjs')
const hooks = require('./lib/hooks.cjs')
// The one client of the app's main process (the performance harness's), on the port stage/launch.js starts the app with.
const { withMain, mainEval } = require('../perf/main-inspector.cjs')
const inMain = (body) => withMain((cdp) => mainEval(cdp, body), 9229)
const actions = require('./lib/actions.cjs')
const surfaces = require('./lib/surfaces.cjs')
const plain = require('./lib/plain-terminal.cjs')
const again = require('./lib/again.cjs')
const privateText = require('./lib/private-text.cjs')
const { walkSha256 } = require('./lib/walk-hash.cjs')
const boxes = require('./lib/boxes.cjs')
const clock = require('./lib/clock.cjs')
const button = require('./lib/button.cjs')
const readme = require('./lib/readme.cjs')

const { chromium } = require(path.join(REPO, 'node_modules', 'playwright-core'))
const STAGE_DIR = path.join(REPO, 'scripts', 'readme-shots', 'stage')
const CONTENT = require(path.join(STAGE_DIR, 'content.js'))
const STAGE_ROOTS = require(path.join(STAGE_DIR, 'stage-root.js'))
const LAUNCH = require(path.join(STAGE_DIR, 'launch.js'))

const WINDOW = { width: 1500, height: 940, scale: 2 }
const FRAME_MS = 83
const STILL_FRAMES = 4
const FILM_MS = 2000
const MAX_FRAMES = 24
const WAIT_MS = 30000
/** How long the window has to draw its own frames again before the act that opens Snap. */
const DRAWN_MS = 10000
/** How alike Snap's picture of the screen must be to the window before it opened,
 *  and the share of each from the top that is not compared (Snap's own hint). */
const SNAP_ALIKE = 0.8
const SNAP_HINT = 0.08
/** How long another page of the app has to give its picture. */
const OTHER_MS = 4000
/** How long the app is waited for to end after it was closed. */
const END_MS = 60000
const PORT = 9335
/** A session's card on the feature map. */
const CARD_ID = 'sidebar.cards.card'
/** Where the pointer goes when a step takes it away: the title bar's own name, which has no words of its own. */
const AWAY = [WINDOW.width / 2, 12]

const argv = process.argv.slice(2)
const opt = (name, fallback) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : fallback }
const EXE = opt('--exe', process.env.CCC_STAGE_APP_EXE || '')
const VERSION = opt('--app-version', '')
const OUT = path.resolve(opt('--out', 'guide-rec'))
const THEMES = opt('--themes', 'dark').split(',').filter(Boolean)
const WALK_DIR = path.join(REPO, 'src', 'shared', 'guide', 'walks')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const hashOf = (buf) => crypto.createHash('sha1').update(buf).digest('hex')
const pad = (n) => String(n).padStart(2, '0')
const MAP = loadMap()

/** The walks to run: the named ones, or every walk that has steps. */
function walkFiles() {
  if (opt('--walk-file')) return [path.resolve(opt('--walk-file'))]
  const asked = opt('--walks')
  const all = fs.readdirSync(WALK_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, ''))
  const names = asked ? asked.split(',').filter(Boolean) : all.filter((n) => JSON.parse(fs.readFileSync(path.join(WALK_DIR, `${n}.json`), 'utf8')).steps.length)
  for (const n of names) if (!all.includes(n)) throw new Error(`no walk is called ${n}`)
  return names.map((n) => path.join(WALK_DIR, `${n}.json`))
}

/** A sample session, by the label on its card. */
const sampleSession = (label) => CONTENT.SESSIONS.find((x) => x.label === label)

// ── the sample data and the app ──────────────────────────────────────────────
/** The app draws at the pictures' scale, except where the walk asks for the
 *  screen's own (`ownScale`): Snap matches the screen to the app's only there. */
function stageEnv(root, walk) {
  return { ...process.env, CCC_STAGE_ROOT: root, CCC_STAGE_HOME: homeOf(root), CCC_STAGE_APP_EXE: EXE, CCC_STAGE_SCALE: walk && walk.sample && walk.sample.ownScale ? '' : String(WINDOW.scale) }
}
function script(env, file, args) {
  execFileSync(process.execPath, [path.join(STAGE_DIR, file), ...args], { env, stdio: 'inherit', timeout: 180000 })
}

/** Each theme has a start and a data folder of its own, made in the walk's one folder: the app shows paths of
 *  it (the Memory page), and they read the same in both themes. */
const LAUNCH_ARGS = ['start', '--size', `${WINDOW.width}x${WINDOW.height}`]
const rootOf = (id) => `C:\\guide\\${id}`
/** The app's home in that folder, named for the sample person. */
const homeOf = (root) => path.join(root, CONTENT.ACCOUNTS.find((a) => a.primary).key)

/** Removes what the other theme's recording left in the folder: only a folder the stage marked as its own. */
async function clearRoot(root) {
  if (!fs.existsSync(root)) return
  STAGE_ROOTS.ensureMarker(root, { create: false })
  for (let i = 0; ; i++) {
    // A process that has just ended can hold a file a little longer.
    try { return STAGE_ROOTS.removeNoFollow(root) } catch (e) { if (i >= 20) throw e; await sleep(500) }
  }
}

async function startApp(id, walk, theme) {
  const root = rootOf(id)
  await clearRoot(root)
  const env = stageEnv(root, walk)
  const seed = ['--app-version', VERSION, '--dom-terminals', '--guide', '--theme', theme]
  script(env, 'seed.js', seed)
  const stage = STAGE_ROOTS.resolveStage(env)
  const given = { id, theme, env, stage, exe: EXE }
  await hooks.run('before', id, given)
  script(env, 'launch.js', LAUNCH_ARGS) // the first start: the app makes its own folders
  script(env, 'launch.js', ['stop'])
  script(env, 'seed.js', [...seed, '--reuse-backup'])
  await hooks.run('states', id, given)
  const stageFile = path.join(stage.NPM_BIN, 'fake-stage.json')
  const fake = JSON.parse(fs.readFileSync(stageFile, 'utf8'))
  fake.guide.states = Object.fromEntries(Object.entries((walk.sample || {}).states || {}).map(([label, state]) => {
    const session = sampleSession(label)
    if (!session) throw new Error(`no sample session is called ${label}`)
    return [session.id, state]
  }))
  fs.writeFileSync(stageFile, JSON.stringify(fake, null, 2))
  script(env, 'launch.js', LAUNCH_ARGS)
  return env
}

/** Wait until the app launch.js started has ended, every process of it. */
async function ended(env) {
  const stage = STAGE_ROOTS.resolveStage(env)
  const record = STAGE_ROOTS.readLaunchRecord(stage)
  const t0 = Date.now()
  while (STAGE_ROOTS.isRecordedProcess(record, STAGE_ROOTS.processIdentity(record.pid)) || LAUNCH.appRunning()) {
    if (Date.now() - t0 > END_MS) throw new Error(`the app did not end ${END_MS / 1000} s after it was closed`)
    await sleep(500)
  }
}

async function attach() {
  let browser = null
  for (let i = 0; i < 60 && !browser; i++) {
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`) } catch { await sleep(1000) }
  }
  if (!browser) throw new Error('the app never answered on its debug port')
  for (let i = 0; i < 60; i++) {
    const page = browser.contexts().flatMap((c) => c.pages()).find((p) => /out\/renderer\/index\.html/.test(p.url()))
    if (page) return { browser, page }
    await sleep(1000)
  }
  throw new Error('the app window never appeared')
}

// ── targets ──────────────────────────────────────────────────────────────────
const KEYS = ['testid', 'uxid', 'tour', 'label', 'button', 'section', 'sketch']
/** What a part is called in a failure line and in steps.json. */
function nameOfRef(t) {
  if (t.map) return `${t.map}${t.text ? ` "${t.text}"` : ''}${t.session ? ` (session ${t.session})` : ''}`
  if (t.terminal) return `terminal text "${t.terminal}"`
  const key = KEYS.find((k) => t[k])
  const extra = [t.dataValue && `value ${t.dataValue}`, t.text && `"${t.text}"`, t.session && `session ${t.session}`].filter(Boolean).join(', ')
  return `${t.file || 'page content'}: ${key ? `${key} ${t[key]}` : 'card'}${extra ? ` (${extra})` : ''}`
}

function locate(page, t) {
  if (t.terminal) return page.locator('.xterm-rows > div').filter({ hasText: t.terminal })
  const scope = t.frame ? page.frameLocator(`[data-testid="${t.frame}"] iframe`) : t.within ? page.locator(t.within) : page
  if (t.button) return scope.getByRole('button', { name: t.button, exact: true })
  let css = ''
  if (t.map) {
    const element = MAP.get(t.map)
    if (!element) throw new Error(`${t.map} is not on the feature map`)
    css = selectorOf(element.anchor)
  } else if (t.testid) css = `[data-testid="${t.testid}"]`
  else if (t.uxid) css = `[data-ux-id="${t.uxid}"]`
  else if (t.tour) css = `[data-tour="${t.tour}"]`
  else if (t.label) css = `[aria-label="${t.label}"]`
  else if (t.section) css = `[data-section-id="${t.section}"]`
  // The drawing tool is a library's: its canvas, a tool by the label round its own test id, and
  // its quick pick of red (the stroke's: the background's red is another value).
  else if (t.sketch === 'red') css = '.excalidraw [data-testid="color-top-pick-#e03131"]'
  else if (t.sketch) css = t.sketch === 'canvas' ? '.excalidraw canvas.interactive' : `.excalidraw label:has(> [data-testid="toolbar-${t.sketch}"])`
  if (t.dataValue) css += `[data-value="${t.dataValue}"]`
  let found
  if (t.session) {
    // A sample session is found by its id; a session made during the walk by the name on its card.
    const session = sampleSession(t.session)
    const card = session
      ? scope.locator(`[data-session-id="${session.id}"][data-state]`)
      : scope.locator('[data-session-id][data-state]').filter({ hasText: t.session })
    // The card's own map id names the card itself, not a part inside it.
    found = css && t.map !== CARD_ID ? card.locator(css) : card
  } else found = scope.locator(css)
  if (t.text) found = found.filter({ hasText: t.text })
  if (t.titled) found = found.locator('xpath=ancestor-or-self::*[@title][1]')
  return found
}

const visibleCount = async (page, t) => locate(page, t).filter({ visible: true }).count().catch(() => 0)

/** The one of several a part means: of a terminal, the last row that holds its words. */
const oneOf = (seen, t) => (t.terminal ? seen.last() : seen.nth(t.nth || 0))

/** The one visible element a part names, or a failure that says what is wrong. */
async function present(page, t, { press = false, timeout = WAIT_MS } = {}) {
  const all = locate(page, t)
  const seen = all.filter({ visible: true })
  try {
    await seen.first().waitFor({ state: 'visible', timeout })
  } catch {
    throw new Error(`${nameOfRef(t)} ${(await all.count()) ? 'is hidden' : 'is not there'}`)
  }
  const count = await seen.count()
  if (count > 1 && t.nth === undefined && !t.terminal) throw new Error(`${nameOfRef(t)} names ${count} things on the screen`)
  const one = oneOf(seen, t)
  if (press) {
    const why = await one.evaluate((el) => {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') return 'is disabled'
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const r = el.getBoundingClientRect()
      const top = el.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      if (top && (top === el || el.contains(top) || top.contains(el))) return ''
      return `is covered by ${top ? top.getAttribute('data-testid') || top.tagName.toLowerCase() : 'nothing'}`
    })
    if (why) throw new Error(`${nameOfRef(t)} cannot be pressed: it ${why}`)
  }
  return one
}

/** A terminal's row is as wide as the terminal: what a walk names is the words
 *  in it, so their extent is the part's box. Null for anything else. */
function wordsOfRow(el) {
  if (!el.parentElement || !el.parentElement.classList.contains('xterm-rows')) return null
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let first = null
  let last = null
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.data.search(/\S/)
    if (at < 0) continue
    first = first || [node, at]
    last = [node, node.data.trimEnd().length]
  }
  if (!first) return null
  const range = document.createRange()
  range.setStart(first[0], first[1])
  range.setEnd(last[0], last[1])
  const words = range.getBoundingClientRect()
  const row = el.getBoundingClientRect()
  return words.width ? { x: words.left, y: row.top, width: words.width, height: row.height } : null
}

/** Where an element is. One laid out as its children alone has no box of its
 *  own: theirs, taken together. */
async function boxOf(one) {
  return (await one.evaluate(wordsOfRow)) || (await one.boundingBox()) || (await one.evaluate((el) => {
    const all = [...el.querySelectorAll('*')].map((c) => c.getBoundingClientRect()).filter((r) => r.width && r.height)
    if (!all.length) return null
    const x = Math.min(...all.map((r) => r.left))
    const y = Math.min(...all.map((r) => r.top))
    return { x, y, width: Math.max(...all.map((r) => r.right)) - x, height: Math.max(...all.map((r) => r.bottom)) - y }
  }))
}
const rounded = (box) => (box ? [box.x, box.y, box.width, box.height].map((v) => Math.round(v * 10) / 10) : null)

/** Which row of its terminal a row is. */
function rowIndex(el) { return [...el.parentElement.children].indexOf(el) }

/** A block of a terminal: the words of the rows from `first`, the one found by
 *  `terminal`, through the one found by `through`, as one box. */
async function boxOfBlock(page, t, first) {
  const last = await present(page, { terminal: t.through }, { timeout: 2000 })
  const from = await first.evaluate(rowIndex)
  const to = await last.evaluate(rowIndex)
  if (to < from) throw new Error(`${nameOfRef(t)}: "${t.through}" stands above it`)
  const rows = []
  for (let i = from; i <= to; i++) rows.push(await first.locator(`xpath=../*[${i + 1}]`).evaluate(wordsOfRow))
  return boxes.unionOf(rows.filter(Boolean))
}
const boxOfPart = async (page, t, one) => (t.through ? boxOfBlock(page, t, one) : boxOf(one))

async function describe(page, t) {
  const one = await present(page, t, { timeout: 2000 })
  const box = await boxOfPart(page, t, one)
  if (t.uncut && await one.evaluate((el) => [el, ...el.querySelectorAll('*')].some((n) => getComputedStyle(n).textOverflow === 'ellipsis' && n.scrollWidth > n.clientWidth + 1))) {
    throw new Error(`${nameOfRef(t)} is cut short: its words do not all show`)
  }
  const said = await one.evaluate((el) => ({
    name: (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('placeholder') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160),
    title: (el.getAttribute('title') || (el.closest('[title]') ? el.closest('[title]').getAttribute('title') : '') || '').slice(0, 200),
  }))
  const id = t.map || mapIdOf(MAP, t)
  const element = id ? MAP.get(id) : null
  const own = Object.entries(t).filter(([k]) => [...KEYS, 'terminal', 'within'].includes(k))
  return {
    id,
    file: t.map ? element.files[0] : t.file || null,
    // A card is found by its session, and its place on the map comes from its test id.
    anchor: element ? element.anchor : own.length ? Object.fromEntries(own) : { attribute: 'data-session-id' },
    ...(t.session ? { session: t.session } : {}),
    ...(t.frame ? { insidePage: t.frame } : {}),
    mapped: !!id,
    name: said.name,
    ...(said.title ? { title: said.title } : {}),
    box: rounded(box),
  }
}

/** Whether what an act expects has come about (never throws). */
async function met(page, expect) {
  if (!expect) return true
  for (const want of [].concat(expect)) {
    if (want.gone) { if (await visibleCount(page, want.gone)) return false; continue }
    if (want.web !== undefined) { if (!(await surfaces.webTextOf(page)).toLowerCase().includes(want.web.toLowerCase())) return false; continue }
    if (want.snap !== undefined) { if (!!(await surfaces.overlayOf(page)) !== (want.snap === 'shown')) return false; continue }
    if (want.value !== undefined) {
      const value = await locate(page, want).first().inputValue({ timeout: 500 }).catch(() => null)
      if (value !== want.value) return false
      continue
    }
    if (want.has) {
      const text = await locate(page, want).filter({ visible: true }).first().innerText({ timeout: 500 }).catch(() => '')
      if (!text.toLowerCase().includes(want.has.toLowerCase())) return false
      continue
    }
    if (want.attr) {
      const value = await locate(page, want).first().getAttribute(want.attr[0], { timeout: 500 }).catch(() => null)
      if (value !== want.attr[1]) return false
      continue
    }
    if (!(await visibleCount(page, want))) return false
  }
  return true
}
const expectWords = (expect) => [].concat(expect || []).map((w) => (w.gone ? `${nameOfRef(w.gone)} to go` : w.web !== undefined ? `the web page to say "${w.web}"` : w.snap !== undefined ? `Snap’s page to be ${w.snap}` : `${nameOfRef(w)}${w.value !== undefined ? ` to read "${w.value}"` : ''}${w.has ? ` to say "${w.has}"` : ''}${w.attr ? ` to have ${w.attr.join('=')}` : ''}`)).join(' and ')

// ── pictures ─────────────────────────────────────────────────────────────────
/** With nothing emulated, the window has to be the pictures' own size at scale 1: a picture is cut to that size. */
async function wholeWindow(page) {
  const [width, height, ratio] = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])
  if (width !== WINDOW.width || height !== WINDOW.height || ratio !== 1) throw new Error(`the window is ${width} by ${height} at scale ${ratio}, not ${WINDOW.width} by ${WINDOW.height} at scale 1`)
}

/** Two ways to take the screen: `still` for the pictures before and after (WebP
 *  80), `quick` for the ones taken while it changes (a fast JPEG, turned into
 *  WebP when the step is done, so that about twelve a second can be taken). A
 *  page over or beside the window that is still there and gives no picture fails
 *  both: its pane would show empty, or Snap's screen not dimmed. Asked for a
 *  frame of a move ({ frame: true }), `quick` gives null instead, and the frame
 *  is left out. */
async function camera(page, zone, { ownScale = false, otherMs = OTHER_MS } = {}) {
  const cdp = await page.context().newCDPSession(page)
  // For a walk that asks: the hours the page shows are those of this zone
  // (lib/clock.cjs).
  if (zone) await cdp.send('Emulation.setTimezoneOverride', { timezoneId: zone.id })
  // The app already draws at WINDOW.scale (CCC_STAGE_SCALE); only the size is
  // held here, whatever the runner's screen allows the window itself. An app
  // started at the screen's own scale (`ownScale`) is drawn as it is, with
  // nothing emulated, and each picture is asked for at the pictures' scale.
  if (ownScale) await wholeWindow(page)
  else await cdp.send('Emulation.setDeviceMetricsOverride', { width: WINDOW.width, height: WINDOW.height, deviceScaleFactor: 0, mobile: false })
  const atScale = ownScale ? { clip: { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height, scale: WINDOW.scale } } : {}
  const took = []
  const shoot = async (how) => (await cdp.send('Page.captureScreenshot', { ...how, ...atScale })).data
  /** A picture of another page, or null where that page closed while it was
   *  taken, or gave none: a view the app has just taken away never answers. */
  const shotOfOther = async (other, how) => {
    const shot = surfaces.shotOf(page, other, how).catch((e) => { if (!/closed|detached|no target/i.test(String(e.message))) throw e; return null })
    let timer
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), otherMs) })
    try { return await Promise.race([shot, late]) } finally { clearTimeout(timer) }
  }
  /** The screen as it shows: Snap's page while it covers it, else the window
   *  with the session's web page laid into its pane. */
  const screen = async (how, frame) => {
    const over = await surfaces.overlayOf(page)
    if (over) {
      // Cut to where the window stands, the screen's corner (launch.js puts it there).
      const data = await shotOfOther(over, { ...how, clip: { x: 0, y: 0, width: WINDOW.width, height: WINDOW.height, scale: WINDOW.scale } })
      if (data) return Buffer.from(data, 'base64')
      // It gave none. Gone meanwhile, the window is what the screen shows; still
      // up, the window under it is not.
      if (await surfaces.overlayOf(page)) {
        if (frame) return null
        throw new Error('Snap’s page gave no picture')
      }
    }
    const web = await surfaces.webPageOf(page)
    if (!web) return Buffer.from(await shoot(how), 'base64')
    const quick = how.format === 'jpeg'
    const under = await shoot(quick ? how : { format: 'png' })
    const shot = await shotOfOther(web.page, quick ? how : { format: 'png' })
    if (!shot) {
      // It gave none. Gone or hidden meanwhile, the window as it stands now is
      // what the screen shows; still there, that would show an empty pane.
      if (!(await surfaces.webPageOf(page))) return Buffer.from(await shoot(how), 'base64')
      if (frame) return null
      throw new Error('the page beside the window gave no picture')
    }
    const layer = { data: shot, x: Math.round(web.box.x * WINDOW.scale), y: Math.round(web.box.y * WINDOW.scale) }
    return surfaces.laid(page, under, [layer], quick ? 'image/jpeg' : 'image/webp')
  }
  const timed = async (how, frame) => {
    const t0 = Date.now()
    const out = await screen(how, frame)
    if (out) took.push(Date.now() - t0)
    return out
  }
  return {
    still: () => timed({ format: 'webp', quality: 80 }),
    quick: ({ frame = false } = {}) => timed({ format: 'jpeg', quality: 92, optimizeForSpeed: true }, frame),
    meanMs: () => Math.round(took.reduce((a, b) => a + b, 0) / Math.max(1, took.length)),
  }
}

/** (In the page.) Done once the window has drawn two frames of its own: three
 *  animation frames on end, each at the window's own size and a pixel ratio of
 *  1. A picture asked for at another scale draws the window at that scale while
 *  it is taken; after these it has left the screen. */
function drawnOwn({ width, height, within }) {
  return new Promise((resolve, reject) => {
    let own = 0
    let over = false
    const late = setTimeout(() => { over = true; reject(new Error(`the window did not draw at its own size for ${within / 1000} s`)) }, within)
    const next = () => {
      if (over) return
      own = innerWidth === width && innerHeight === height && devicePixelRatio === 1 ? own + 1 : 0
      if (own < 3) { requestAnimationFrame(next); return }
      clearTimeout(late)
      resolve()
    }
    requestAnimationFrame(next)
  })
}

/** Whether an act waits for Snap's page to come up. */
const opensSnap = (expect) => [].concat(expect || []).some((e) => e.snap === 'shown')

/** Do something and film the screen until what is expected has come about and
 *  the screen has stopped changing, or has had two seconds to. Frames equal to
 *  the one before (the first: to `base`) are left out. */
async function film(page, cam, action, expect, { base, hashFrame = hashOf, read, visit, owed } = {}) {
  // Snap takes its picture of the screen as it opens, and a picture asked for at another scale draws the window at that
  // scale meanwhile: none is asked for until Snap's page is up, and the window has drawn its own frames since the last one.
  const snap = opensSnap(expect)
  if (snap) await page.evaluate(drawnOwn, { width: WINDOW.width, height: WINDOW.height, within: DRAWN_MS })
  let t0 = Date.now()
  let done = false
  let failed = null
  const doing = action().catch((e) => { failed = e }).finally(() => { done = true })
  const frames = []
  let last = base ? await hashFrame(base) : ''
  let prior = ''
  let same = 0
  let left = 0
  let metAt = null
  // Once an act that waits has been done, the recorder may have its own visit to make (to the sample's plain terminal):
  // between two pictures, and in none of the act's time.
  const visited = async () => {
    if (!visit || !expect || !done || failed) return
    const from = Date.now()
    await visit()
    t0 += Date.now() - from
  }
  for (;;) {
    await visited()
    const started = Date.now()
    const held = snap && metAt === null
    const data = held ? null : await cam.quick({ frame: true })
    // The sessions can come into view between two looks: a frame with a mark the visit has still to clear is not kept.
    const due = !!data && !!owed && (await owed())
    if (data && !due) {
      const h = await hashFrame(data)
      // A blinking caret alternates between two pictures: that is a still screen.
      if (h !== last && h !== prior) {
        frames.push({ ms: started - t0, data })
        same = 0
        // Every picture's text is read, for what must be in none of them.
        if (read) await read()
      } else same++
      if (h !== last) { prior = last; last = h }
    } else if (!data && !held) left++
    if (metAt === null && done && (failed || (await met(page, expect)))) metAt = Date.now() - t0
    if (metAt !== null && (failed || same >= STILL_FRAMES || Date.now() - t0 - metAt >= FILM_MS)) break
    if (metAt === null && Date.now() - t0 > WAIT_MS) throw new Error(`waited ${WAIT_MS / 1000} s for ${expectWords(expect) || 'the action'}`)
    await sleep(Math.max(0, FRAME_MS - (Date.now() - started)))
  }
  await doing
  if (failed) throw failed
  await visited()
  if (left) console.log(`  note: ${left} frame(s) left out: a page over or beside the window gave no picture`)
  const tookMs = frames.length ? frames[frames.length - 1].ms : 0
  const kept = frames.length <= MAX_FRAMES ? frames : Array.from({ length: MAX_FRAMES }, (_, i) => frames[Math.round((i * (frames.length - 1)) / (MAX_FRAMES - 1))])
  return { frames: kept, tookMs }
}

/** A quick frame as WebP, and the part of it that differs from `base` (both
 *  quick pictures), cut out: what a page can lay over the picture before. */
async function develop(page, base, frame) {
  return page.evaluate(async ([a, b]) => {
    const image = async (b64) => createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }))
    const [one, two] = [await image(a), await image(b)]
    const read = (bmp) => { const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0); return x.getImageData(0, 0, bmp.width, bmp.height) }
    const webp = async (canvas) => {
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer())
      let s = ''
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
      return btoa(s)
    }
    const draw = (w, h, x, y) => { const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(two, -x, -y); return c }
    const full = await webp(draw(two.width, two.height, 0, 0))
    const p = new Uint32Array(read(one).data.buffer)
    const q = new Uint32Array(read(two).data.buffer)
    const w = two.width
    let left = w, top = two.height, right = -1, bottom = -1
    for (let i = 0; i < q.length; i++) {
      if (p[i] === q[i]) continue
      const x = i % w
      const y = (i - x) / w
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
    }
    if (right < 0) return { full, part: null }
    const size = [right - left + 1, bottom - top + 1]
    return { full, part: { x: left, y: top, w: size[0], h: size[1], data: await webp(draw(size[0], size[1], left, top)) } }
  }, [base.toString('base64'), frame.toString('base64')])
}

/** The lists open on the screen (a menu, a list of choices), each by its name
 *  and box: the view rules let none of them be cut by the picture's edge. */
async function openLists(page) {
  const found = []
  for (const one of await page.locator('[role="menu"], [role="listbox"]').filter({ visible: true }).all()) {
    // One that closed since it was found is not waited for.
    const box = await one.boundingBox({ timeout: 1000 }).catch(() => null)
    if (box) found.push({ name: (await one.getAttribute('aria-label', { timeout: 1000 }).catch(() => null)) || 'a list', box: rounded(box) })
  }
  return found
}

// ── one act ──────────────────────────────────────────────────────────────────
/** The act as two moves: the pointer to the part, then what is done there
 *  (lib/actions.cjs). The parts are found in the window; `hand` is the page the
 *  pointer and keys go to. */
const prepare = (page, act, hand = page) => actions.prepare(hand, act, async (ref, how) => {
  const one = await present(page, ref, how)
  return { one, box: await boxOf(one) }
})

/** The page an act's pointer and keys go to: Snap's page over the screen where
 *  the walk says so. It covers the window, so a part named under it stands at
 *  the same place on it. */
async function handOf(page, act) {
  if (act.on !== 'snap') return page
  const over = await surfaces.overlayOf(page)
  if (!over) throw new Error('Snap’s page is not on the screen')
  return over
}
/** Snap's page closes as it takes its answer, under the pointer or the key that
 *  gave it. */
const taken = (act, go) => (act.on === 'snap' ? () => go().catch((e) => { if (!/has been closed/i.test(String(e.message))) throw e }) : go)

/** How a part looks, as far as a pointer on it can change it. */
const lookOf = (one) => one.evaluate((el) => {
  const s = getComputedStyle(el)
  return [s.backgroundColor, s.color, s.borderColor, s.boxShadow, s.filter, s.opacity, s.outlineColor].join('|')
})
/** Wait until the pointer is on the part and its own changes have run. */
async function underPointer(one) {
  const t0 = Date.now()
  while (!(await one.evaluate((el) => el.matches(':hover') && el.getAnimations().every((a) => a.playState !== 'running')))) {
    if (Date.now() - t0 > WAIT_MS) throw new Error('the part never came under the pointer')
    await sleep(FRAME_MS)
  }
}

/** A click on a part, and nothing waited for (closing the app). */
async function click(page, ref) {
  const { move, go } = await prepare(page, { do: 'press', target: ref })
  await move()
  // The window can go while the button is let go of.
  await go().catch((e) => { if (!/closed/i.test(String(e.message))) throw e })
}

/** Close the app and start it again on the same data (lib/again.cjs); the
 *  walk goes on in the new window. */
async function restart(ctx, act, pressAnswer) {
  await again.closeAndStart({
    act,
    visible: async (ref) => (await visibleCount(ctx.page, ref)) > 0,
    press: (ref) => (ref === act.target && pressAnswer ? pressAnswer() : click(ctx.page, ref)),
    ended: () => ended(ctx.env),
    closed: () => ctx.closed?.(),
    start: async () => {
      await ctx.browser.close().catch(() => {})
      script(ctx.env, 'launch.js', LAUNCH_ARGS)
      await ctx.running?.()
      await ctx.attach()
    },
  })
}

/** An act that is done and not recorded (the walk's setup). */
async function runAct(ctx, act) {
  if (act.do === 'restart') {
    await restart(ctx, act)
    await film(ctx.page, ctx.cam, async () => {}, act.expect, { visit: ctx.visit })
    return
  }
  const { move, go } = await prepare(ctx.page, act, await handOf(ctx.page, act))
  await film(ctx.page, ctx.cam, async () => { if (move) await move(); await taken(act, go)() }, act.expect, { visit: ctx.visit })
}

/** What the part's own title says under a resting pointer (the system draws it,
 *  and no picture holds it): it must say the words the walk says it does. */
async function told(page, act) {
  if (!act.tells) return null
  const said = (await describe(page, act.target)).title || ''
  if (!said.toLowerCase().includes(act.tells.toLowerCase())) throw new Error(`${nameOfRef(act.target)} says "${said}" under the pointer, not "${act.tells}"`)
  return said
}

/** How a frame is told from the one before it: with the parts that change by
 *  themselves (`varies`) left out. */
async function framesHash(page, varies) {
  const masked = []
  for (const ref of varies || []) {
    for (const one of await locate(page, ref).filter({ visible: true }).all()) {
      const box = await boxOf(one)
      if (box) masked.push([box.x, box.y, box.width, box.height])
    }
  }
  return masked.length ? (data) => actions.maskedHash(page, data, masked, WINDOW.scale) : hashOf
}

async function recordAct(ctx, act, step, dir, stem, picture, write) {
  if (act.do === 'restart') return recordRestart(ctx, act, stem, picture)
  const { page, cam } = ctx
  const hand = await handOf(page, act)
  const { one, move, go } = await prepare(page, act, hand)
  const target = act.target ? await describe(page, act.target) : null
  await ctx.read()
  const before = await cam.still()
  const base = await cam.quick()
  const hashFrame = await framesHash(page, step.varies)
  // `expected`: the act waited for something, so what moved while it did is its own.
  const record = { do: act.do, ...(act.text ? { text: act.text } : {}), ...(act.key ? { key: act.key } : {}), ...(act.by ? { by: act.by } : {}), ...(act.aim ? { aim: act.aim } : {}), ...(act.expect ? { expected: true } : {}), target, ...(act.to ? { to: await describe(page, act.to) } : {}), before: await picture(`${stem}-before.webp`, before) }
  point(record, act)
  if (move && act.do !== 'rest') await overPart(ctx, act, one, move, record, stem, picture, hashFrame)
  const action = act.do === 'rest' && move ? move : taken(act, go)
  const { frames, tookMs } = await film(page, cam, action, act.expect, { base, hashFrame, read: ctx.read, visit: ctx.visit, owed: ctx.owed })
  const said = await told(page, act)
  if (said) record.tells = said
  if (act.leave) await film(page, cam, () => hand.mouse.move(AWAY[0], AWAY[1], { steps: 4 }), undefined, { read: ctx.read })
  await ctx.read()
  const after = await cam.still()
  // Snap's page shows the screen as Snap took it: dimmed, but the same shapes as the window before. It has
  // shown the window at another scale, which the frames of its own waited for above are there to prevent.
  if (opensSnap(act.expect)) {
    const [was, is] = await page.evaluate(actions.coarseGrids, { pictures: [before.toString('base64'), after.toString('base64')], skip: SNAP_HINT })
    const likeness = actions.alike(was, is)
    if (!(likeness >= SNAP_ALIKE)) throw new Error(`Snap’s picture is not of the screen as it was before it opened (alike ${likeness.toFixed(2)}, at least ${SNAP_ALIKE})`)
  }
  const last = await cam.quick()
  const cut = (name, part) => ({ file: write(name, Buffer.from(part.data, 'base64')), x: part.x, y: part.y, w: part.w, h: part.h })
  record.frames = []
  for (const [j, f] of frames.entries()) {
    const made = await develop(page, base, f.data)
    const entry = { file: write(`${stem}-f${pad(j + 1)}.webp`, Buffer.from(made.full, 'base64')), ms: f.ms }
    if (made.part) entry.changed = cut(`${stem}-f${pad(j + 1)}-part.webp`, made.part)
    record.frames.push(entry)
  }
  record.after = await picture(`${stem}-after.webp`, after)
  const whole = (await develop(page, base, last)).part
  if (whole) record.changed = cut(`${stem}-after-part.webp`, whole)
  record.tookMs = tookMs
  return record
}

/** Where the page's pointer goes for an act, on the boxes taken before it. */
function point(record, act) {
  const at = (box, shares) => (shares ? actions.pointIn({ x: box[0], y: box[1], width: box[2], height: box[3] }, shares) : boxes.aim(box, act.aim))
  if (record.target && record.target.box) record.point = at(record.target.box, act.at)
  if (record.to && record.to.box) record.toPoint = at(record.to.box, act.toAt)
}

/** The pointer goes to the part, and the picture with it there is taken. */
async function overPart(ctx, act, one, move, record, stem, picture, hashFrame) {
  const was = act.lit ? await lookOf(one) : null
  await film(ctx.page, ctx.cam, move, undefined, { hashFrame, read: ctx.read })
  if (act.lit) {
    await underPointer(one)
    record.lit = (await lookOf(one)) !== was
    if (!record.lit) console.log(`  note: ${nameOfRef(act.target)} looks the same under the pointer`)
  }
  await ctx.read()
  record.over = await picture(`${stem}-over.webp`, await ctx.cam.still())
}

/** The close and the new start: the picture before, the pointer on the answer
 *  of the app's question, and the app as it stands when it is back. No frames:
 *  no window is there to take them while the app is gone. */
async function recordRestart(ctx, act, stem, picture) {
  const record = { do: act.do, ...(act.aim ? { aim: act.aim } : {}), target: null, frames: [] }
  const t0 = Date.now()
  let taken = false
  const answer = async () => {
    const { one, move, go } = await prepare(ctx.page, { ...act, do: 'press' })
    record.target = await describe(ctx.page, act.target)
    point(record, act)
    await ctx.read()
    record.before = await picture(`${stem}-before.webp`, await ctx.cam.still())
    await overPart(ctx, act, one, move, record, stem, picture, hashOf)
    taken = true
    await go().catch((e) => { if (!/closed/i.test(String(e.message))) throw e })
  }
  if (!act.target) {
    await ctx.read()
    record.before = await picture(`${stem}-before.webp`, await ctx.cam.still())
  }
  await restart(ctx, act, answer)
  if (act.target && !taken) throw new Error(`${nameOfRef(act.target)} was never pressed`)
  await film(ctx.page, ctx.cam, async () => {}, act.expect, { read: ctx.read, visit: ctx.visit, owed: ctx.owed })
  await ctx.read()
  record.after = await picture(`${stem}-after.webp`, await ctx.cam.still())
  record.tookMs = Date.now() - t0
  return record
}

/** Where a walk's pictures wait until their step's text has passed: beside the
 *  run's folder and not inside it, for what is uploaded is the run's folder. */
const heldDirOf = (out, id, theme) => path.join(`${out}-held`, id, theme)

/** Write a step's text into the run's files, private text taken out, and fail
 *  the walk where it held any. */
function keepText(ctx, writeText, n) {
  const joined = ctx.screen.joined()
  const judged = privateText.judge(`step ${n}`, ctx.screen.text(), ctx.terms, joined)
  const unread = ctx.screen.unread()
  // The joined rows are kept with a clean text, so a name a terminal wrapped is
  // whole for the check the run's files get later, against a list of names.
  const whole = !judged.rules.length && joined.length ? `\nRows a terminal wrapped, joined:\n${joined.join('\n')}\n` : ''
  writeText(`${pad(n)}-text.txt`, `${judged.text}\n${whole}${unread.length ? `\nNot read: ${unread.join('; ')}\n` : ''}`)
  if (judged.rules.length) failPrivate(judged.rules)
}
function failPrivate(rules) {
  const e = new Error(`private text on the screen: ${rules.join(', ')}`)
  e.privateText = true
  throw e
}

// ── one walk ─────────────────────────────────────────────────────────────────
/** The parts one ring of a step goes round: the one it names, and those `with` it. */
const partsOf = (t) => [t, ...(t.with || [])]

/** A part a step shows, as it stands now; one that was there only before the
 *  acts is told as it was then. */
async function shownPart(page, part, before) {
  const now = (await visibleCount(page, part)) ? await describe(page, part) : null
  if (!now && !before) await describe(page, part) // throws, naming it
  return { ...(now || before), in: [before && 'before', now && 'after'].filter(Boolean), ...(before && now ? { boxBefore: before.box } : {}) }
}

/** What a step says it shows, one entry a ring (`before`: each ring's parts as
 *  they stood before the acts). */
async function shownNow(page, wanted, before) {
  const found = []
  for (const [k, t] of wanted.entries()) {
    const parts = []
    for (const [m, part] of partsOf(t).entries()) parts.push(await shownPart(page, part, before[k][m]))
    found.push({ ...(t.with ? boxes.together(parts) : parts[0]), ...(t.view ? { view: t.view } : {}) })
  }
  return found
}

/** Widen each view a step names by the parts of it that stand on the screen now:
 *  one box for a view, the same for every step that looks through it. A part
 *  that names one of several (`nth`) is that one. `asked` are the views the
 *  README's pictures are cut by on this step (lib/readme.cjs); `seen` notes each
 *  part that was on the screen, by its view and its place in it. */
async function lookAt(page, walk, step, views, asked = [], seen = new Set()) {
  const names = new Set([...step.view, ...(step.shows || []).map((s) => s.view).filter(Boolean), ...asked])
  for (const name of names) {
    const view = (walk.views || {})[name]
    if (!view) throw new Error(`the walk has no view called ${name}`)
    for (const [at, part] of view.parts.entries()) {
      let box = null
      if (part === 'window') box = [0, 0, WINDOW.width, WINDOW.height]
      else if ((await visibleCount(page, part)) > (part.nth || 0)) box = rounded(await boxOfPart(page, part, oneOf(locate(page, part).filter({ visible: true }), part)))
      if (!box) continue
      seen.add(`${name} ${at}`)
      const was = views[name]
      if (!was) { views[name] = box; continue }
      const x = Math.min(was[0], box[0])
      const y = Math.min(was[1], box[1])
      views[name] = [x, y, Math.max(was[0] + was[2], box[0] + box[2]) - x, Math.max(was[1] + was[3], box[1] + box[3]) - y]
    }
  }
}

/** What a README picture cut on step `n` lacks: the parts of its view that were
 *  never on the screen there (`seen`, lookAt). */
function lacking(walk, step, n, picture, seen) {
  const missing = walk.views[picture.view].parts.filter((part, at) => !seen.has(`${picture.view} ${at}`))
  if (!missing.length) return []
  return [`the README’s picture ${picture.name} (${picture.file}) lacks ${missing.map(nameOfRef).join(' and ')}, which is not on the screen at step ${n} "${step.title}"`]
}

async function recordWalk(ctx, walk, dir) {
  fs.mkdirSync(dir, { recursive: true })
  // A step's pictures wait in `ctx.aside`, which no upload takes, until the
  // step's text has passed: whatever cuts a run short leaves no picture in the
  // run's folder that was not judged. Text is written there as it is judged.
  fs.mkdirSync(ctx.aside, { recursive: true })
  const write = (name, data) => { fs.writeFileSync(path.join(ctx.aside, name), data); return name }
  const writeText = (name, data) => fs.writeFileSync(path.join(dir, name), data)
  const release = () => { for (const f of fs.readdirSync(ctx.aside)) fs.renameSync(path.join(ctx.aside, f), path.join(dir, f)) }
  const steps = []
  const views = {}
  const pictured = ctx.pictures || []
  const short = pictured.filter((p) => p.step > walk.steps.length).map((p) => `the README’s picture ${p.name} (${p.file}) is cut at step ${p.step}, and the walk has ${walk.steps.length}`)
  let previous = null
  // The lists that were open when each picture was taken, by its file.
  const listsAt = new Map()
  const picture = async (name, data) => {
    if (!previous || previous.hash !== hashOf(data)) previous = { hash: hashOf(data), name: write(name, data) }
    listsAt.set(previous.name, await openLists(ctx.page))
    return previous.name
  }
  for (const [i, step] of walk.steps.entries()) {
    const n = i + 1
    ctx.screen.reset()
    try {
      const wanted = step.shows || []
      const shownBefore = []
      for (const t of wanted) {
        const was = []
        for (const part of partsOf(t)) was.push((await visibleCount(ctx.page, part)) ? await describe(ctx.page, part) : null)
        shownBefore.push(was)
      }
      // A step that scrolls moves its parts across the window: its views are
      // measured where its acts leave them, or they would hold both places.
      const scrolls = step.acts.some((a) => a.do === 'scroll')
      const cut = pictured.filter((p) => p.step === n)
      const asked = cut.map((p) => p.view)
      const seen = new Set()
      if (!scrolls) await lookAt(ctx.page, walk, step, views, asked, seen)
      const record = { n, title: step.title, says: step.says, view: step.view, ...(step.cut ? { cut: true } : {}), ...(step.rest ? { rest: step.rest } : {}), ...(step.words ? { words: step.words } : {}), acts: [] }
      for (const [j, act] of step.acts.entries()) {
        record.acts.push(await recordAct(ctx, act, step, dir, `${pad(n)}-${j + 1}`, picture, write))
        if (!scrolls) await lookAt(ctx.page, walk, step, views, asked, seen)
      }
      if (scrolls) await lookAt(ctx.page, walk, step, views, asked, seen)
      short.push(...cut.flatMap((p) => lacking(walk, step, n, p, seen)))
      // The names and boxes of what is shown have to fit the picture, and a
      // terminal can move a line between the two: taken again until nothing
      // has moved.
      let shows
      for (let go = 0; ; go++) {
        shows = await shownNow(ctx.page, wanted, shownBefore)
        await ctx.read()
        record.after = await picture(`${pad(n)}-after.webp`, await ctx.cam.still())
        const next = await shownNow(ctx.page, wanted, shownBefore)
        const stood = (list) => JSON.stringify(list.map((x) => (x.parts || [x]).map((p) => p.box)))
        if (go === 3 || stood(next) === stood(shows)) break
      }
      record.shows = shows
      record.lists = listsAt.get(boxes.restPicture(record)) || []
      record.unread = ctx.screen.unread()
      // Read once more, after the step's last picture.
      await ctx.read()
      keepText(ctx, writeText, n)
      release()
      steps.push(record)
      console.log(`  step ${n} "${step.title}": ${record.acts.reduce((a, x) => a + x.frames.length, 0)} frames, ${record.acts.reduce((a, x) => a + x.tookMs, 0)} ms`)
    } catch (e) {
      if (!e.privateText) {
        try {
          let shot = null
          try { shot = await ctx.cam.still() } catch { /* The window is gone, or a page beside it gives no picture. */ }
          await ctx.screen.read()
          keepText(ctx, writeText, n)
          if (shot) write(`${pad(n)}-FAILED.webp`, shot)
          release()
        } catch (inner) {
          // The window is gone, or what stands on it is private: no picture.
          if (inner.privateText) e = inner
        }
      }
      const failed = new Error(`WALK FAILED ${walk.name}: step ${n} "${step.title}": ${String(e.message).split('\n')[0]}`)
      failed.privateText = e.privateText
      fs.rmSync(ctx.aside, { recursive: true, force: true })
      throw failed
    }
  }
  fs.rmSync(ctx.aside, { recursive: true, force: true })
  const through = Object.fromEntries(Object.entries(views).map(([name, box]) => {
    const { pad, min, max } = walk.views[name]
    return [name, { b: box, ...(pad === undefined ? {} : { pad }), ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }]
  }))
  return { steps, views: through, wrong: [...short, ...await judgeBoxes(ctx, walk, steps, through, dir)] }
}

/** How much of the stage is one colour, in a step's picture at rest. */
async function flatShare(page, file, view) {
  const { box, covered } = boxes.shown(view)
  const raw = await page.evaluate(async ([b64, [x, y, w, h], scale]) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/webp' }))
    const canvas = new OffscreenCanvas(237, 155)
    const g = canvas.getContext('2d', { willReadFrequently: true })
    g.imageSmoothingEnabled = false
    g.drawImage(bitmap, x * scale, y * scale, w * scale, h * scale, 0, 0, canvas.width, canvas.height)
    const bytes = g.getImageData(0, 0, canvas.width, canvas.height).data
    let s = ''
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
    return btoa(s)
  }, [fs.readFileSync(file).toString('base64'), box, WINDOW.scale])
  return boxes.stageShare(Buffer.from(raw, 'base64'), covered)
}

/** The view rules (lib/boxes.cjs) on a recorded walk: what is wrong with each
 *  step that cannot be shown, by its name. */
async function judgeBoxes(ctx, walk, steps, views, dir) {
  const wrong = []
  for (const step of steps) {
    const faults = boxes.faultsAt(step, views)
    const view = boxes.pickView(step.view, views)
    if (view) {
      const picture = boxes.restPicture(step)
      const flat = await flatShare(ctx.page, path.join(dir, picture), view)
      // What the page shows when the step stands still, for the sheets.
      const rings = boxes.ringsOf(step).map((t) => (boxes.restsOn(step) !== 'after' && t.boxBefore) || t.box).filter(Boolean)
      step.atRest = { picture, view: view.name, size: Math.round(view.s * 100) / 100, box: boxes.shown(view).box, rings, flat: Math.round(flat * 1000) / 1000 }
      if (flat > boxes.FLAT_MOST) faults.push(`the picture at rest is ${Math.round(flat * 100)} % one colour`)
    }
    for (const f of faults) wrong.push(`step ${step.n} "${step.title}": ${f}`)
  }
  return wrong
}

/** Every element a walk names that the feature map does not have yet. */
function toMap(steps) {
  const found = new Map()
  for (const s of steps) {
    for (const t of [...s.acts.map((a) => a.target), ...(s.shows || []).flatMap((x) => x.parts || [x])]) {
      if (!t || t.mapped || !t.file) continue
      const key = `${t.file}\t${JSON.stringify(t.anchor)}`
      if (!found.has(key)) found.set(key, { file: t.file, anchor: t.anchor, hasTestId: !!t.anchor.testid, name: t.name.slice(0, 60), steps: [] })
      if (!found.get(key).steps.includes(s.n)) found.get(key).steps.push(s.n)
    }
  }
  return [...found.values()]
}

function removePictures(dir) {
  if (!fs.existsSync(dir)) return
  for (const name of fs.readdirSync(dir)) if (/\.(webp|png|jpe?g)$/i.test(name)) fs.rmSync(path.join(dir, name), { force: true })
}

/** What a walk's steps.json holds. `source` is the walk file's text: the pack
 *  made from this file carries its SHA-256 and is used for that walk only. */
function stepsFile({ feature, source, theme, build, views, steps, toMap }) {
  return { feature, name: JSON.parse(source).name, theme, build, walkSha256: walkSha256(source), window: WINDOW, views, steps, toMap }
}

/** What one walk's recording holds: its page and camera once attached, its
 *  screen's reader, and the walk's own hooks, for the app up and for the app
 *  closed. */
function contextOf({ id, walk, theme, terms, aside }) {
  // One zone for the walk, where it asks: a start in between keeps the same hours.
  const ctx = { env: null, browser: null, page: null, cam: null, terms, aside, zone: clock.zoneOf(walk, new Date().getUTCHours()) }
  ctx.pictures = readme.picturesOf(id)
  ctx.screen = privateText.reader(() => ctx.page)
  // Before a picture is kept: the sample's plain terminal must not be asking, and its text is read.
  ctx.read = async () => {
    await plain.check(ctx.page)
    await ctx.screen.read()
  }
  ctx.owed = () => plain.owed(ctx.page)
  ctx.visit = () => plain.visit(ctx.page, {
    press: (ref) => click(ctx.page, ref),
    rest: () => ctx.page.mouse.move(AWAY[0], AWAY[1], { steps: 4 }),
  })
  ctx.attach = async () => {
    const got = await attach()
    ctx.browser = got.browser
    ctx.page = got.page
    ctx.cam = await camera(got.page, ctx.zone, { ownScale: !!(walk.sample || {}).ownScale })
  }
  ctx.running = () => hooks.run('running', id, { id, theme, env: ctx.env, main: inMain })
  ctx.closed = () => hooks.run('closed', id, { id, theme, env: ctx.env, stage: STAGE_ROOTS.resolveStage(ctx.env), exe: EXE })
  return ctx
}

async function main() {
  if (!EXE || !VERSION) throw new Error('--exe and --app-version are needed')
  fs.mkdirSync(OUT, { recursive: true })
  const files = walkFiles()
  const failures = []
  const todo = []
  /** What each theme of a walk recorded, to hold the two to the same moments. */
  const recorded = new Map()
  const terms = [...privateText.runnerNames(), ...privateText.listTerms()]
  for (const theme of THEMES) {
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8')
      const walk = JSON.parse(source)
      const id = path.basename(file, '.json')
      const dir = path.join(OUT, id, theme)
      const aside = heldDirOf(OUT, id, theme)
      const t0 = Date.now()
      console.log(`--- ${id} (${theme}) ---`)
      const since = Date.now()
      const ctx = contextOf({ id, walk, theme, terms, aside })
      try {
        ctx.env = await startApp(id, walk, theme)
        await ctx.running()
        await ctx.attach()
        for (const [i, act] of ((walk.sample || {}).setup || []).entries()) {
          try { await runAct(ctx, act) } catch (e) {
            fs.mkdirSync(dir, { recursive: true })
            await ctx.screen.read()
            let shot = null
            try { shot = await ctx.cam.still() } catch { /* No picture: the failure below still says which act. */ }
            await ctx.screen.read()
            if (shot && !privateText.judge('setup', ctx.screen.text(), terms, ctx.screen.joined()).rules.length) fs.writeFileSync(path.join(dir, 'setup-FAILED.webp'), shot)
            throw new Error(`WALK FAILED ${walk.name}: setup ${i + 1}: ${String(e.message).split('\n')[0]}`)
          }
        }
        const { steps, views, wrong } = await recordWalk(ctx, walk, dir)
        const entry = button.entryOf(id, walk)
        const fault = entry && await button.buttonFault(ctx.page, { entry, walk })
        if (fault) wrong.push(fault)
        if (!wrong.length) recorded.set(id, { ...(recorded.get(id) || {}), [theme]: { walk, steps, views } })
        const unmapped = toMap(steps)
        // The names, titles and words the file holds are public too.
        const file = stepsFile({ feature: id, source, theme, build: VERSION, views, steps, toMap: unmapped })
        const told = privateText.judge('steps.json', JSON.stringify(file, null, 2), terms, privateText.stringsOf(file))
        // A walk the view rules fail is written apart: its sheet is drawn, and nothing packs it.
        fs.writeFileSync(path.join(dir, wrong.length ? 'steps-failed.json' : 'steps.json'), `${told.text}\n`)
        if (told.rules.length) failPrivate(told.rules)
        if (wrong.length) throw new Error(`WALK FAILED ${walk.name}: ${wrong.join('; ')}`)
        for (const u of unmapped) if (!todo.some((x) => x.file === u.file && JSON.stringify(x.anchor) === JSON.stringify(u.anchor))) todo.push({ file: u.file, anchor: u.anchor, hasTestId: u.hasTestId, name: u.name })
        console.log(`--- ${id} (${theme}): ${steps.length} steps in ${Math.round((Date.now() - t0) / 1000)} s; a picture took ${ctx.cam.meanMs()} ms on average`)
      } catch (e) {
        // A failure can carry words of the screen, and this log is public.
        const said = privateText.redact(e.message, privateText.findPrivate(e.message, terms))
        console.error(said)
        failures.push(said)
        // Pictures of a walk that showed something private are not uploaded.
        if (e.privateText) removePictures(dir)
      } finally {
        if (ctx.browser) await ctx.browser.close().catch(() => {})
        if (ctx.env) {
          script(ctx.env, 'launch.js', ['stop'])
          // What outlives the app (its session helper) is ended with the walk.
          console.log(`  ended ${again.endOwn(STAGE_ROOTS.resolveStage(ctx.env).ROOT, since)} process(es) the walk left running`)
        }
      }
    }
  }
  for (const [id, by] of recorded) {
    if (!by.dark || !by.light) continue
    const apart = boxes.themesAgree(by.dark.steps, by.light.steps, { dark: by.dark.views, light: by.light.views })
    if (apart.length) failures.push(`WALK FAILED ${by.dark.walk.name}: dark and light are apart: ${apart.join('; ')}`)
  }
  for (const f of failures.filter((x) => x.includes('are apart'))) console.error(f)
  fs.writeFileSync(path.join(OUT, 'to-map.json'), JSON.stringify(todo.sort((a, b) => a.file.localeCompare(b.file)), null, 2) + '\n')
  if (failures.length) {
    console.error(`\n${failures.length} walk(s) failed:\n${failures.join('\n')}`)
    process.exit(1)
  }
  process.exit(0)
}

module.exports = { camera, contextOf, recordWalk, runAct, stepsFile, heldDirOf, locate, nameOfRef, met, drawnOwn, stageEnv, rootOf, clearRoot, startApp, attach }

// Run as a program, it refuses before anything else: the app starts only on a
// GitHub-hosted Windows runner.
if (require.main === module) {
  const refusal = hostedRunnerRefusal({ platform: process.platform, env: process.env })
  if (refusal) { console.error('refusing: ' + refusal); process.exit(2) }
  main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1) })
}
