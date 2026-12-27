/**
 * E2E (2.1.3-beta.45, GUIDE45): the Feature Guide in the built app. The guide
 * opens from the sidebar, typing in its field finds a feature, a step goes by
 * the keys, one feature's button opens a page and another's rings a part of a
 * session, and the pictures of a page that was left are gone from the document.
 *
 * The build must hold recorded pictures (scripts/guide-walks/unpack.cjs lays
 * them out before `npm run build`; the guide-page job of ci.yml takes them from
 * the recorder's green runs; the walks each case looks at stand in
 * guide-page-walks.json beside this file, which the job reads too). A fake Codex answers the field's question
 * (helpers/fake-codex.ts), and the session is a plain terminal.
 *
 * With GUIDE_PAGE_OUT set, it also saves what the page looks like at two sizes
 * in both themes, to be looked at beside the approved page, and the stage of the
 * steps the picture moves for in the smallest window the app takes.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { installFakeCodex, fakeCodexEnv, FAKE_CODEX_VERSION } from './helpers/fake-codex'
import { seedCodexAccount, fakeDirOf } from './helpers/codex-mode'
import { GUIDE_NAMES, type GuideName } from '../../src/shared/guide/types'

const ROOT = path.resolve(__dirname, '../..')
const TEXTS = path.join(ROOT, 'src', 'renderer', 'guide', 'pictures')
const OUT = process.env.GUIDE_PAGE_OUT
const SIZES = [{ width: 1100, height: 700 }, { width: 1500, height: 940 }] as const
const THEMES = ['dark', 'light'] as const
/** The smallest window the app takes (src/main/splash-plan.ts), and the stage the recorder checks in it (boxes.cjs). */
const SMALLEST = { width: 1280, height: 720 }
const { STAGE_SMALL } = createRequire(__filename)('../../scripts/guide-walks/lib/boxes.cjs') as { STAGE_SMALL: { w: number; h: number } }
/** The steps whose picture moves furthest to hold what they point at in that window, to be looked at: one with no
 *  pictures in this build is passed over. */
const MOVED: ReadonlyArray<readonly [GuideName, number]> = [['status-line', 3], ['status-line', 8], ['command-buttons', 1], ['command-buttons', 5], ['tokenomics', 6], ['transcripts', 6], ['transcripts', 2], ['transcripts', 8], ['restart', 7], ['remote-sessions', 4]]
const QUESTION = 'How do I start another session?'
const ANSWER = 'Fake answer: press New at the top of the sidebar.'

const readJson = (file: string): { steps: unknown[] } => JSON.parse(fs.readFileSync(file, 'utf8'))
const walkOf = (name: GuideName) => readJson(path.join(ROOT, 'src', 'shared', 'guide', 'walks', `${name}.json`))
/** The features this build draws: a pack in both themes with a picture's step for each step of the walk, as the page asks (guide/pictures.ts). A
 *  pack recorded from a walk this build does not hold yet is not drawn. */
const pictured = new Set<GuideName>(GUIDE_NAMES.filter((n) => walkOf(n).steps.length > 0 && THEMES.every((t) => {
  const file = path.join(TEXTS, `${n}-${t}.json`)
  return fs.existsSync(file) && readJson(file).steps.length === walkOf(n).steps.length
})))
/** The walks each case looks at, which the job's choice of recordings reads too (newest-fit.cjs). */
const NEEDS = readJson(path.join(__dirname, 'guide-page-walks.json')) as unknown as Record<string, ReadonlyArray<readonly [GuideName, number]>>
/** The first of these that has pictures and that step. */
function pick(choices: ReadonlyArray<readonly [GuideName, number]>): readonly [GuideName, number] {
  const found = choices.find(([name, step]) => pictured.has(name) && walkOf(name).steps.length >= step)
  if (!found) throw new Error(`this build has no pictures of any of ${choices.map((c) => c[0]).join(', ')}`)
  return found
}

let ctx: IsolatedApp
let page: Page

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  test.setTimeout(150_000)
  ctx = await launchIsolatedApp({
    seedExtra: (d) => {
      seedCodexAccount(d, { fake: true })
      installFakeCodex(fakeDirOf(d), FAKE_CODEX_VERSION, { answer: true })
      const config = path.join(d, 'resources', 'CONFIG')
      const settings = JSON.parse(fs.readFileSync(path.join(config, 'settings.json'), 'utf8'))
      fs.writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ ...settings, askConductorProvider: 'codex', theme: 'system' }, null, 2))
      const work = path.join(d, 'work')
      fs.mkdirSync(work, { recursive: true })
      const sessions = [{ id: 'guide-term', label: 'Terminal', workingDirectory: work, color: '', identityColorKey: 'periwinkle', sessionType: 'local', provider: 'claude', shellOnly: true }]
      fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: 'guide-term', savedAt: Date.now() }, null, 2))
    },
    env: (d) => fakeCodexEnv(fakeDirOf(d), path.join(d, 'codex-home')),
  })
  ;({ page } = ctx)
  await page.emulateMedia({ colorScheme: 'dark' })
  const resume = page.getByRole('dialog', { name: /Resume sessions/i })
  await expect(resume).toBeVisible({ timeout: 30_000 })
  await resume.getByRole('button', { name: 'Resume' }).click()
  await page.evaluate(async () => {
    const api = (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } }).electronAPI
    await api.providerAccounts.discover('codex')
  })
})

test.afterAll(async () => {
  test.setTimeout(60_000)
  await closeIsolatedApp(ctx)
})

const id = (testid: string) => page.locator(`[data-testid="${testid}"]`)
const names = () => page.locator('[data-testid^="guide-name-"]')
const field = () => id('ask-input')
/** Every recorded picture in the document. */
const drawn = () => page.evaluate(() => [...document.querySelectorAll('img')].filter((i) => i.src.includes('guide-pictures/')).map((i) => ({ src: i.src, wide: i.naturalWidth })))

/** The page laid out at this size. The app's own window is never smaller than 1280 by 720, so the smaller of the two is
 *  given by the page's view port, as the approved page's is. */
async function sizePage(size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size)
  await expect.poll(() => page.evaluate(() => window.innerWidth), { message: `the page is not ${size.width} wide` }).toBe(size.width)
}

async function openGuide(): Promise<void> {
  await page.locator('[data-tour="help-button"]').click()
  await expect(id('guide-view')).toBeVisible()
}

/** Opens a feature from the list and waits for its pictures to draw. */
async function openFeature(name: GuideName): Promise<void> {
  await id(`guide-name-${name}`).click()
  await expect(id(`guide-name-${name}`)).toHaveAttribute('aria-current', 'true')
  if (!pictured.has(name)) return
  await expect.poll(async () => (await drawn()).filter((i) => i.wide > 0).length, { timeout: 30_000, message: `no picture of ${name} drew` }).toBeGreaterThan(0)
}

test('the guide opens with all the features listed and the first one drawn in its own pictures', async () => {
  test.setTimeout(90_000)
  expect(pictured.size, 'the build holds no recorded pictures').toBeGreaterThan(0)
  await openGuide()
  await expect(names()).toHaveCount(GUIDE_NAMES.length)
  // The page's tab takes the room its name needs.
  const tabName = page.locator('[data-testid="page-tab"][data-page="help"] .tab-nm')
  expect(await tabName.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the tab cuts its name').toBe(true)
  const [name] = pick(NEEDS.opens)
  await openFeature(name)
  const box = await id('guide-stage').boundingBox()
  expect(box && box.width > 300 && box.height > 200, `the stage is ${JSON.stringify(box)}`).toBeTruthy()
  // A name that takes two lines makes its row taller: no row's words run into the rows beside it.
  for (const size of SIZES) {
    await sizePage(size)
    const spilt = await page.locator('[data-testid^="guide-name-"]').evaluateAll((rows) => rows.filter((r) => r.scrollHeight > r.clientHeight).map((r) => r.textContent))
    expect(spilt, `names that spill out of their rows at ${size.width}`).toEqual([])
  }
})

test('typing finds a feature, and a step goes by the keys', async () => {
  test.setTimeout(90_000)
  await field().fill('canvas')
  await expect(id('guide-name-canvas')).toBeVisible()
  expect(await names().count(), 'the list holds only what fits').toBeLessThan(GUIDE_NAMES.length)
  await field().press('Escape')
  await expect(names()).toHaveCount(GUIDE_NAMES.length)
  const [name] = pick(NEEDS.keys)
  await openFeature(name)
  await id(`guide-name-${name}`).focus()
  await page.keyboard.press('ArrowRight')
  await expect(id('guide-words')).toContainText('Step 2 of')
  await page.keyboard.press('ArrowLeft')
  await expect(id('guide-words')).toContainText('Step 1 of')
})

test('a button opens its page, and the pictures of the guide leave with it', async () => {
  test.setTimeout(90_000)
  // A feature drawn here whose button opens a page, so there are pictures to leave behind.
  const [name] = pick(NEEDS.leaves)
  await openFeature(name)
  await id('guide-open-real').click()
  await expect(page.locator('[data-testid="page-tab"]').filter({ hasText: name === 'code-review' ? 'Agent tools' : 'Transcripts' })).toBeVisible()
  await expect.poll(async () => (await drawn()).length, { message: 'a page left still holds pictures' }).toBe(0)
})

test('a button rings the part of the session it means', async () => {
  test.setTimeout(90_000)
  await openGuide()
  await openFeature('command-buttons')
  await id('guide-open-real').click()
  await expect(id('guide-found')).toBeVisible({ timeout: 15_000 })
  const ring = (await id('guide-found').boundingBox())!
  const part = (await id('command-add-button').boundingBox())!
  expect(ring.x <= part.x && ring.y <= part.y && ring.x + ring.width >= part.x + part.width, `the ring ${JSON.stringify(ring)} is not round ${JSON.stringify(part)}`).toBeTruthy()
  await expect(id('guide-found')).toHaveCount(0, { timeout: 10_000 })
})

test('the stage in the smallest window the app takes is no smaller than the recorder checks', async () => {
  test.setTimeout(60_000)
  await sizePage(SMALLEST)
  await openGuide()
  const [name] = pick(NEEDS.opens)
  await openFeature(name)
  const stage = await id('guide-stage').evaluate((el) => ({ w: el.clientWidth, h: el.clientHeight }))
  if (OUT) {
    fs.mkdirSync(OUT, { recursive: true })
    fs.writeFileSync(path.join(OUT, `stage-${SMALLEST.width}x${SMALLEST.height}.json`), JSON.stringify(stage))
  }
  expect(stage.w, `the stage is ${stage.w} wide, the recorder checks ${STAGE_SMALL.w}`).toBeGreaterThanOrEqual(STAGE_SMALL.w)
  expect(stage.h, `the stage is ${stage.h} high, the recorder checks ${STAGE_SMALL.h}`).toBeGreaterThanOrEqual(STAGE_SMALL.h)
  await sizePage(SIZES[1])
})

test('what the page looks like at two sizes in both themes', async () => {
  test.skip(!OUT, 'no folder to save the pictures in (GUIDE_PAGE_OUT)')
  test.setTimeout(240_000)
  fs.mkdirSync(OUT!, { recursive: true })
  /** The moment on screen, at each size and theme. A paused step holds still through both. */
  const save = async (moment: string): Promise<void> => {
    for (const size of SIZES) {
      await sizePage(size)
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme })
        await expect(page.locator(`html[data-theme="${theme}"]`)).toHaveCount(1)
        await page.waitForTimeout(700)
        await page.screenshot({ path: path.join(OUT!, `${moment}-${size.width}x${size.height}-${theme}.png`) })
      }
    }
    await sizePage(SIZES[1])
    await page.emulateMedia({ colorScheme: 'dark' })
  }
  /** A step played until its part is ringed, then paused: the middle of the step. */
  const midStep = async (name: GuideName, step: number): Promise<void> => {
    await openFeature(name)
    await id(`guide-step-${name}-${step}`).click()
    await page.waitForTimeout(300)
    await expect(id('guide-ring').first()).toBeAttached({ timeout: 15_000 })
    await page.waitForTimeout(300)
    const play = id('guide-play')
    if (await play.count() && await play.getAttribute('data-on') === '1') await play.click()
  }
  await sizePage(SIZES[1])
  await openGuide()
  const [first] = pick(NEEDS.firstShot)
  await openFeature(first)
  await save('opens')

  const [inWindow, windowStep] = pick(NEEDS.inAWindow)
  await midStep(inWindow, windowStep)
  await save('step-in-a-window')

  const [onCard, cardStep] = pick(NEEDS.ofACard)
  await midStep(onCard, cardStep)
  await save('step-of-a-card')

  const bare = GUIDE_NAMES.find((n) => !pictured.has(n))
  if (bare) {
    await openFeature(bare)
    await expect(id('guide-no-pictures')).toBeVisible()
    await save('without-pictures')
  }

  // The longest of the walks this build draws: one without pictures has no Play button to come to rest.
  const longest = [...pictured].sort((a, b) => walkOf(b).steps.length - walkOf(a).steps.length)[0]
  await openFeature(longest)
  await id(`guide-step-${longest}-${walkOf(longest).steps.length}`).click()
  await expect(id('guide-play'), 'the last step did not come to rest').toHaveAttribute('data-on', '0', { timeout: 30_000 })
  await save('longest-list')

  await field().fill(QUESTION)
  await field().press('Enter')
  await expect(id('ask-answer')).toContainText(ANSWER, { timeout: 30_000 })
  await save('field-with-an-answer')
})

test('the steps whose picture moves most, at rest in the smallest window in both themes', async () => {
  test.skip(!OUT, 'no folder to save the pictures in (GUIDE_PAGE_OUT)')
  test.setTimeout(240_000)
  fs.mkdirSync(OUT!, { recursive: true })
  await sizePage(SMALLEST)
  await openGuide()
  // The case before leaves its question in the field, which narrows the list to what fits it.
  await field().press('Escape')
  await expect(names()).toHaveCount(GUIDE_NAMES.length)
  for (const [name, step] of MOVED) {
    if (!pictured.has(name) || walkOf(name).steps.length < step) continue
    await openFeature(name)
    await id(`guide-step-${name}-${step}`).click()
    await page.waitForTimeout(300)
    await expect(id('guide-play'), `${name} step ${step} did not come to rest`).toHaveAttribute('data-on', '0', { timeout: 30_000 })
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme })
      await expect(page.locator(`html[data-theme="${theme}"]`)).toHaveCount(1)
      await page.waitForTimeout(700)
      await id('guide-stage').screenshot({ path: path.join(OUT!, `moved-${name}-${step}-${theme}.png`) })
    }
    await page.emulateMedia({ colorScheme: 'dark' })
  }
  await sizePage(SIZES[1])
})
