/**
 * Timing only, on a throwaway branch that is never merged: the setup of the release before, walked from the first window
 * to the first session on a computer with one assistant, with the same stand-ins and the same readings as the new walk.
 * The folders are left as they are offered. Each screen's own main button is pressed; in the second variant a Skip is
 * pressed wherever the screen offers one.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import {
  OUT, newComputer, removeComputer, installStandIns, standInEnv, openApp, closeApp, note, press, pressCount, startPresses,
  type Computer, type Walk,
} from './helpers/first-start'

test.skip(process.env.AICC_FIRST_START !== '1', 'runs only in its own job')

type Kind = 'claude' | 'codex'
type Button = readonly [name: string, selector: string]

const SHELL = '[data-tour="new-config"]'
const FINISH: Button = ['finish: Skip to the app', 'button.skip:has-text("Skip to the app")']

// The old terminal is where Claude Code is signed in. It is left once the stand-in there has signed in: on Windows the
// program's end turns the button into Done, elsewhere the shell stays open and the same button reads Skip & Continue.
const TERMINAL = 'Claude Code terminal: leave it'

const SKIPS: readonly Button[] = [
  ['showcase: Skip the showcase', '[data-ux-id="whatsnew-skip"]'],
  ['Codex introduction: Skip', '[data-testid="hc-skip"]'],
]

// In the order they are looked for.
const MAIN: readonly Button[] = [
  ['sign-in dialog: Add account', '[data-testid="add-account-finish"]'],
  ['folders: Continue', '[data-testid="setup-continue"]'],
  ['Claude Code not found: Use Codex only', '[data-testid="setup-codex-only-button"]'],
  [TERMINAL, '[data-testid="setup-cli-finish"]'],
  ['welcome', '[data-testid="welcome-next"]'],
  ['showcase', '[data-ux-id="whatsnew-cta"]'],
  ['assistants', '[data-testid="assistants-continue"]'],
  ['command bar', '[data-ux-id="commandbar-cta"]'],
  ['Codex setup: sign in', '.cx-choice.primary'],
  ['Codex setup: Next', '[data-testid="codex-setup-next"]'],
  ['Codex setup: Skip for now', '[data-testid="codex-setup-skip"]'],
  ['Codex introduction: Done', '[data-testid="hc-done"]'],
  ['Codex introduction: Next', '[data-testid="hc-primary"]'],
  FINISH,
  ['notice: Keep indexing', '[aria-labelledby="logging-consent-heading"] button:has-text("Keep indexing")'],
  ['notice: Later', '[aria-labelledby="github-onboarding-title"] button:has-text("Later")'],
  ['page button', 'button.cta'],
  ['page: Continue anyway', 'button.foot-skip'],
]

/** What tells one screen from the next: its headings and its foot's words. */
async function screen(page: Page): Promise<string> {
  return page.evaluate(() => Array.from(document.querySelectorAll('h1,h2,h3,.h2,.hint,.cx-h3'))
    .map((e) => (e.textContent ?? '').trim()).join('|')).catch(() => '')
}

async function visibleButtons(page: Page): Promise<string[]> {
  return page.evaluate(() => Array.from(document.querySelectorAll('button'))
    .filter((b) => b.getClientRects().length > 0)
    .map((b) => `${(b.textContent ?? '').trim().slice(0, 40)} [${b.getAttribute('data-testid') ?? b.className.slice(0, 30)}]${b.disabled ? ' disabled' : ''}`))
}

async function firstReady(page: Page, buttons: readonly Button[], dialog: boolean, signedIn: () => boolean): Promise<Button | null> {
  for (const b of buttons) {
    // With the sign-in dialog open, only its own button is a button of the screen.
    if (dialog && !b[1].includes('add-account-')) continue
    if (b[0] === TERMINAL && !signedIn()) continue
    const at = page.locator(b[1]).first()
    if (await at.isVisible().catch(() => false) && await at.isEnabled().catch(() => false)) return b
  }
  return null
}

/** Presses forward until the setup is gone and nothing stands over the app. The names of what was pressed. */
async function throughSetup(walk: Walk, buttons: readonly Button[]): Promise<string[]> {
  const { page } = walk
  const pressed: string[] = []
  const until = Date.now() + 5 * 60_000
  let quietSince = Date.now()
  let finished = false
  for (;;) {
    if (Date.now() > until) break
    const dialog = await page.locator('[data-testid="add-account-dialog"]').isVisible().catch(() => false)
    const next = await firstReady(page, buttons, dialog, () => fs.existsSync(path.join(walk.computer.home, '.claude', '.credentials.json')))
    if (next) {
      const before = await screen(page)
      const target = page.locator(next[1]).first()
      await press(target)
      pressed.push(next[0])
      if (next === FINISH) finished = true
      // Until the screen is another one, so one screen is never pressed twice for being slow.
      const changedBy = Date.now() + 10_000
      while (Date.now() < changedBy) {
        if (await screen(page) !== before || !(await target.isVisible().catch(() => false))) break
        await page.waitForTimeout(50)
      }
      quietSince = Date.now()
      continue
    }
    if (finished && Date.now() - quietSince > 1_500) return pressed
    if (Date.now() - quietSince > 60_000) break
    await page.waitForTimeout(100)
  }
  fs.mkdirSync(OUT, { recursive: true })
  await page.screenshot({ path: path.join(OUT, `stuck-${pressed.length}-${Date.now()}.png`) })
  throw new Error(`no way forward after ${pressed.join(' / ')}; buttons: ${(await visibleButtons(page)).join(' ; ')}`)
}

/** New, Config, the folder and a name, Create: a saved config made this way starts at once. */
async function firstSession(walk: Walk, kind: Kind): Promise<string[]> {
  const { page, computer } = walk
  const pressed: string[] = []
  const project = path.join(computer.home, 'projects', 'checkout-flow')
  fs.mkdirSync(project, { recursive: true })
  const by = async (name: string, selector: string): Promise<void> => { await press(page.locator(selector).first()); pressed.push(name) }
  await expect(page.locator(SHELL).first()).toBeVisible({ timeout: 30_000 })
  const saved = page.locator('[data-testid="panel-tab-saved"]')
  if (await saved.isVisible().catch(() => false) && (await saved.getAttribute('aria-selected')) !== 'true') await by('Saved tab', '[data-testid="panel-tab-saved"]')
  await by('New', '[data-testid="new-button"]')
  await by('New: Config', '[data-testid="new-menu-config"]')
  await expect(page.locator('[data-testid="config-editor"]')).toBeVisible({ timeout: 20_000 })
  const tab = page.locator(`[data-testid="config-editor-tab-${kind}"]`)
  if (await tab.isVisible().catch(() => false) && (await tab.getAttribute('aria-checked')) !== 'true') await by('editor: the assistant', `[data-testid="config-editor-tab-${kind}"]`)
  await page.locator('#config-editor-folder').fill(project)
  await page.locator('[data-testid="config-editor-name"]').fill('checkout-flow')
  const submit = page.locator('[data-testid="config-editor-submit"]')
  await expect(submit).toBeEnabled({ timeout: 30_000 })
  await by('editor: Create', '[data-testid="config-editor-submit"]')
  await expect(page.locator('[data-testid="session-tab"]')).toHaveCount(1, { timeout: 90_000 })
  await expect(page.locator('[data-testid="session-header"]').first()).toBeVisible({ timeout: 60_000 })
  return pressed
}

const computers: Computer[] = []
test.afterAll(() => { for (const c of computers.splice(0)) removeComputer(c) })

async function oldWalk(kind: Kind, skipping: boolean): Promise<void> {
  const c = newComputer()
  computers.push(c)
  const bin = installStandIns(path.join(c.dir, 'stand-ins'), [kind])
  const env = standInEnv(bin)
  const what = `a computer with ${kind === 'claude' ? 'Claude Code' : 'Codex'} only, ${skipping ? 'every Skip pressed' : 'every screen read'}`
  startPresses()
  const walk = await openApp(c, env)
  try {
    const inSetup = await throughSetup(walk, skipping ? [...SKIPS, ...MAIN] : MAIN)
    note(`old setup: presses in the setup (${what})`, pressCount())
    const from = Date.now()
    const after = await firstSession(walk, kind)
    note(`old setup: first session, New to the session, ms (${what})`, Date.now() - from)
    note(`old setup: presses, first window to first session (${what})`, pressCount())
    note(`old setup: first window to first session, ms (${what})`, Date.now() - walk.openedAt)
    fs.writeFileSync(path.join(OUT, `presses-${process.platform}-${kind}-${skipping ? 'skip' : 'read'}.json`), JSON.stringify({ inSetup, after }, null, 2))
  } catch (err) {
    fs.mkdirSync(OUT, { recursive: true })
    await walk.page.screenshot({ path: path.join(OUT, `failed-${kind}-${skipping ? 'skip' : 'read'}.png`) }).catch(() => {})
    console.log(`buttons: ${(await visibleButtons(walk.page).catch(() => [])).join(' ; ')}`)
    throw err
  } finally { await closeApp(walk) }
}

for (const kind of ['claude', 'codex'] as const) {
  for (const skipping of [false, true]) {
    test(`old setup: ${kind}, ${skipping ? 'skipping' : 'reading'}`, async () => {
      test.setTimeout(10 * 60_000)
      await oldWalk(kind, skipping)
    })
  }
}
