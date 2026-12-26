// The Feature Guide itself in a built app (2.1.3-beta.45, GUIDE45). In each
// theme, on the sample data, the guide is opened and every feature in its list:
// each draws pictures of its own, in that theme, not one colour, and no picture
// of another; an entry still to come (types.ts STILL_TO_COME) draws none. The
// pictures leave the document when the page is left and when it is closed, and
// the page asks nothing of the network, which counts only where the pictures it
// does ask for were heard. Runs only on a GitHub-hosted Windows runner.
//
// The app is this checkout's own build, made with the pictures laid out
// (unpack.cjs or fetch.cjs, then `npm run build`), run by Electron itself:
//
//   node scripts/guide-walks/guide-itself.cjs --exe <electron.exe> --app-version <v> [--themes dark,light]
//
// record.cjs, whose start of the app this uses, reads --exe and --app-version
// from the same command line.

'use strict'

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')
const { hostedRunnerRefusal } = require('../perf/lib/guard.cjs')
const { REPO, FOLDERS, THEMES, guideNames } = require('./lib/recorded.cjs')
const boxes = require('./lib/boxes.cjs')

const id = 'guide-itself'
const LOOK_MS = 30000
const STAGE_DIR = path.join(REPO, 'scripts', 'readme-shots', 'stage')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The pictures each laid-out pack of this build names, by `<feature>-<theme>`. */
function packsOf(folder = path.join(REPO, FOLDERS.texts)) {
  const files = fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.json')) : []
  return new Map(files.map((f) => [f.replace(/\.json$/, ''), new Set(JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')).images.map((i) => i.name))]))
}

/** The entries whose pictures this build lacks, in either theme; an entry still to come needs none. */
function lacking(packs, guide = guideNames()) {
  return guide.names.filter((n) => !guide.stillToCome.includes(n)).flatMap((n) => guide.themes.map((t) => `${n}-${t}`)).filter((key) => !packs.get(key)?.size)
}

/** The drawn pictures (their names) that are not of `pack`. */
const strays = (drawn, pack) => drawn.filter((p) => !pack.has(p.name)).map((p) => p.name)

/** The addresses a page asked for that leave this computer's own files. */
const overNetwork = (urls) => urls.filter((u) => /^(https?|wss?|ftp):/i.test(u))

/** (In the page.) Every recorded picture in the document, shown or not. */
function drawnPictures() {
  return [...document.querySelectorAll('img')].filter((i) => i.src.includes('guide-pictures/')).map((i) => ({ name: i.src.slice(i.src.lastIndexOf('/') + 1), wide: i.naturalWidth }))
}

/** (In the page.) A picture's pixels, small, as base64 bytes. */
async function pixelsOf(png) {
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }))
  const canvas = new OffscreenCanvas(237, 155)
  const g = canvas.getContext('2d', { willReadFrequently: true })
  g.imageSmoothingEnabled = false
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const bytes = g.getImageData(0, 0, canvas.width, canvas.height).data
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const test = (css) => `[data-testid="${css}"]`

async function until(ask, what, ms = LOOK_MS) {
  const t0 = Date.now()
  let last = ''
  for (;;) {
    const answer = await ask()
    if (answer === true) return
    last = String(answer)
    if (Date.now() - t0 >= ms) throw new Error(`${what}: ${last}`)
    await sleep(200)
  }
}

/** The stage draws this pack's pictures, at least one of them shown, and no other. */
const drawsOnly = (page, pack) => async () => {
  const drawn = await page.evaluate(drawnPictures)
  const other = strays(drawn, pack)
  if (other.length) return `${other.length} picture(s) of another are in the document`
  return drawn.some((p) => p.wide > 0) || 'no picture drew'
}

const drawsNothing = (page) => async () => {
  const drawn = await page.evaluate(drawnPictures)
  return drawn.length ? `${drawn.length} picture(s) are still in the document` : true
}

async function openGuide(page) {
  await page.locator('[data-tour="help-button"]').click()
  await page.locator(test('guide-view')).filter({ visible: true }).waitFor({ state: 'visible', timeout: LOOK_MS })
}

async function choose(page, name, ms) {
  await page.locator(test(`guide-name-${name}`)).click()
  await until(async () => (await page.locator(`${test(`guide-name-${name}`)}[aria-current="true"]`).count()) > 0 || 'not opened', `${name} in the list`, ms)
}

/** Everything asked of one theme's app. Returns how many features drew. */
async function check(page, theme, packs, { guide = guideNames(), ms = LOOK_MS } = {}) {
  const wait = (ask, what) => until(ask, what, ms)
  const press = async (locator, what, how) => {
    try {
      await locator.click(how)
    } catch (e) {
      throw new Error(`${what} could not be pressed (${theme}): ${String(e.message).split('\n')[0]}`)
    }
  }
  const asked = []
  page.context().on('request', (r) => asked.push(r.url()))
  page.on('websocket', (ws) => asked.push(ws.url()))
  // With less motion nothing plays: each feature rests on its first step, the same at every run.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openGuide(page)
  let drew = 0
  for (const name of guide.names) {
    await choose(page, name, ms)
    if (guide.stillToCome.includes(name)) {
      await wait(drawsNothing(page), `${name} (${theme}), still to come`)
      continue
    }
    await wait(drawsOnly(page, packs.get(`${name}-${theme}`)), `${name} (${theme})`)
    await wait(async () => {
      const shot = (await page.locator(test('guide-stage')).screenshot()).toString('base64')
      const flat = boxes.oneColourShare(Buffer.from(await page.evaluate(pixelsOf, shot), 'base64'))
      return flat <= boxes.FLAT_MOST || `the stage is ${Math.round(flat * 100)} % one colour`
    }, `${name} (${theme})`)
    drew++
  }
  const last = [...guide.names].reverse().find((n) => !guide.stillToCome.includes(n))
  await choose(page, last, ms)
  const pack = packs.get(`${last}-${theme}`)
  // The page left. Its tab is pinned first: the app's one page tab would give the page up for the next, and the
  // question is whether a page that is kept holds a picture.
  await press(page.locator(`${test('page-tab')}[data-page="help"]`), 'the guide\u2019s tab', { button: 'right' })
  await press(page.locator(test('page-tab-menu-pin')), 'Pin tab')
  await press(page.locator('[data-tour="nav-tokenomics"]'), 'the Tokenomics button')
  await wait(drawsNothing(page), `the guide left (${theme})`)
  await wait(async () => (await page.locator(test('guide-view')).count()) === 1 || 'the page left is not kept', `the guide left (${theme})`)
  // Back, its pictures are drawn again, so that none before was not for want of a picture.
  await openGuide(page)
  await wait(drawsOnly(page, pack), `the guide opened again (${theme})`)
  // Closed: the page is gone, and so is every picture.
  // A tab shows its Close, and lets it be pressed, while the pointer is on the tab.
  await page.locator('.tab[data-page="help"]').hover()
  await press(page.locator('.tab[data-page="help"] [data-testid="page-tab-close"]'), 'Close on the guide\u2019s tab')
  await wait(drawsNothing(page), `the guide closed (${theme})`)
  await wait(async () => (await page.locator(test('guide-view')).count()) === 0 || 'its view is still there', `the guide closed (${theme})`)
  // The pictures are files the page asks for. One that heard none of them was not listening, and cannot say
  // that nothing else was asked.
  if (!asked.some((u) => u.includes('guide-pictures/'))) throw new Error(`the guide (${theme}) heard no picture asked for, so nothing says what else it asked for`)
  const network = overNetwork(asked)
  if (network.length) throw new Error(`the guide (${theme}) asked the network for ${network.length} address(es), the first: ${network[0].split('?')[0]}`)
  return drew
}

async function main() {
  const argv = process.argv.slice(2)
  const at = argv.indexOf('--themes')
  const themes = at >= 0 ? argv[at + 1].split(',').filter(Boolean) : THEMES
  // The app is this checkout's build, run unpackaged (launch.js).
  process.env.CCC_STAGE_APP_DIR = REPO
  const { startApp, attach } = require('./record.cjs')
  const STAGE_ROOTS = require(path.join(STAGE_DIR, 'stage-root.js'))
  const again = require('./lib/again.cjs')
  const packs = packsOf()
  const missing = lacking(packs)
  if (missing.length) throw new Error(`GUIDE FAILED: this build holds no pictures of ${missing.join(', ')}`)
  const failures = []
  for (const theme of themes) {
    const since = Date.now()
    let env = null
    let browser = null
    try {
      env = await startApp(id, {}, theme)
      const got = await attach()
      browser = got.browser
      const page = got.page
      // No session is opened: the guide needs none, and this build holds no session helper.
      await page.locator(test('resume-sessions-dont-open')).click({ timeout: LOOK_MS })
      await page.locator(test('resume-window')).waitFor({ state: 'hidden', timeout: LOOK_MS })
      const drew = await check(page, theme, packs)
      console.log(`guide itself (${theme}): ${drew} features drew their own pictures, none when left or closed, nothing asked of the network`)
    } catch (e) {
      // A press that timed out says in its next lines what it waited for.
      failures.push(`GUIDE FAILED (${theme}): ${String(e.message).split('\n').slice(0, 4).join(' ').trim()}`)
    } finally {
      if (browser) await browser.close().catch(() => {})
      if (env) {
        execFileSync(process.execPath, [path.join(STAGE_DIR, 'launch.js'), 'stop'], { env, stdio: 'inherit', timeout: 180000 })
        console.log(`  ended ${again.endOwn(STAGE_ROOTS.resolveStage(env).ROOT, since)} process(es) left running`)
      }
    }
  }
  if (failures.length) {
    console.error(failures.join('\n'))
    process.exit(1)
  }
  process.exit(0)
}

module.exports = { packsOf, lacking, strays, overNetwork, drawnPictures, check }

if (require.main === module) {
  const refusal = hostedRunnerRefusal({ platform: process.platform, env: process.env })
  if (refusal) { console.error('refusing: ' + refusal); process.exit(2) }
  main().catch((e) => { console.error(e && e.message ? e.message : e); process.exit(1) })
}
