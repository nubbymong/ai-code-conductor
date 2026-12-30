/**
 * E2E (2.2.0-rc.1, #930): a Codex account is signed in in the Accounts page's right-hand panel, and closing the
 * panel does not stop the sign-in. The other tests picture the states of the panel, and of the window the Switch
 * account list opens, at 1280x800 with a scale of 1.5 and at 1000x640, dark, the main ones light as well, into the
 * folder the CI job uploads (CODEX_SIGN_IN_PICTURES).
 *
 * The real app and a stand-in for Codex (helpers/fake-codex.ts, `held`): no real Codex, no sign-in anywhere and no
 * browser. The names and addresses are invented.
 */
import { test, expect as anyExpect, type CDPSession, type Locator, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { installFakeCodex, fakeCodexEnv, FAKE_CODEX_VERSION, HELD_SIGN_IN_KEY } from './helpers/fake-codex'
import { fakeDirOf, openSession } from './helpers/codex-mode'
import { openNewConfigEditor, pickEditorHarness, fillEditorFolder, fillEditorName, saveEditor } from './helpers/config-editor'
import { clickOrRead } from './helpers/launch-stall'
import { settled } from './helpers/flow-shots'

// A step waits on the app's main process and on the stand-in starting, on a runner.
const expect = anyExpect.configure({ timeout: 30_000 })

const PICTURES = process.env.CODEX_SIGN_IN_PICTURES || path.join('test-results', 'codex-sign-in-pictures')
const NARROW = { width: 1000, height: 640, deviceScaleFactor: 1, mobile: false }
const WIDE = { width: 1280, height: 800, deviceScaleFactor: 1.5, mobile: false }

let ctx: IsolatedApp
let page: Page
let dataDir: string
let cdp: CDPSession

test.beforeAll(async () => {
  test.setTimeout(150_000)
  ctx = await launchIsolatedApp({
    seedExtra: (d) => {
      // Codex on and answered; the theme follows the system, so a picture's scheme is the one emulated. The device
      // code way is experimental: it is switched on here so that its states are pictured.
      const file = path.join(d, 'resources', 'CONFIG', 'settings.json')
      const settings = JSON.parse(fs.readFileSync(file, 'utf8'))
      fs.writeFileSync(file, JSON.stringify({ ...settings, codexEnabled: true, codexAnswered: true, theme: 'system', experimentalCapabilities: ['codex:auth.device'] }, null, 2))
      installFakeCodex(fakeDirOf(d), FAKE_CODEX_VERSION, { held: true })
    },
    env: (d) => fakeCodexEnv(fakeDirOf(d), path.join(d, 'codex-home')),
  })
  ;({ page, dataDir } = ctx)
  fs.mkdirSync(PICTURES, { recursive: true })
  await page.emulateMedia({ colorScheme: 'dark' })
  // For every test: no private window to be had, and nothing opens outside the app.
  await ctx.app.evaluate((electron) => {
    electron.app.getApplicationInfoForProtocol = async () => { throw new Error('no browser here') }
    electron.shell.openExternal = async () => {}
  })
  cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', WIDE)
  const found = await page.evaluate(() => (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } })
    .electronAPI.providerAccounts.discover('codex'))
  expect(found, 'main did not find the stand-in').toMatchObject({ installation: { discoveryState: 'found' } })
  await page.click('[data-tour="nav-accounts"]')
  await expect(page.getByTestId('accounts-page')).toBeVisible()
})

test.afterAll(async () => {
  await closeIsolatedApp(ctx)
})

const tid = (id: string): Locator => page.getByTestId(id)
/** The card whose name is exactly this: an account's, or that of one being added. */
const named = (list: string, part: string, name: string): Locator =>
  tid(list).filter({ has: page.locator('[data-testid="' + part + '"]', { hasText: new RegExp('^' + name + '$') }) })
const row = (name: string): Locator => named('accounts-row', 'accounts-line-name', name)
const card = (name: string): Locator => named('accounts-pending-card', 'accounts-pending-name', name)
const runIs = (state: string) => expect(tid('sign-in-run'), `the sign-in is not ${state}`).toHaveAttribute('data-state', state)
/** The stand-in's sign-in under way takes this: `ok:<person>`, or `fail`. */
const answer = (word: string): void => fs.writeFileSync(path.join(fakeDirOf(dataDir), 'signin-answer'), word)
/** What the registry holds now. */
const registry = (): { identities: { id: string; friendlyName?: string; colourKey: string }[]; accounts: { identityId: string; authRealmId: string; lastKnownAuthState: string }[] } =>
  JSON.parse(fs.readFileSync(path.join(dataDir, 'resources', 'providers', 'registry.json'), 'utf8'))
const accountNamed = (name: string) => {
  const doc = registry()
  return doc.accounts.find((a) => a.identityId === doc.identities.find((i) => i.friendlyName === name)?.id)
}

async function closeBar(): Promise<void> {
  await tid('accounts-bar-close').click()
  await expect(tid('accounts-bar')).toHaveCount(0)
}

/** The Add account form, on Codex. */
async function openAdd(): Promise<void> {
  await tid('accounts-add').first().click()
  await expect(tid('accounts-add-form')).toBeVisible()
  if (await tid('accounts-add-provider-codex').count()) await tid('accounts-add-provider-codex').click()
  await expect(tid('sign-in-ways')).toBeVisible()
}

async function startAdd(name: string, way: 'browser' | 'device' | 'apiKey'): Promise<void> {
  await openAdd()
  await tid('accounts-add-name').fill(name)
  await tid(`sign-in-way-${way}`).click()
  await tid('accounts-add-sign-in').click()
}

/** The sign-in ended signed in: the panel gives way to the account's details. */
async function signedIn(): Promise<void> {
  await expect(tid('sign-in-run')).toHaveCount(0)
  await expect(tid('accounts-bar-sign-in')).toBeVisible()
}

/** The account of that name, signed in with ChatGPT as `person`, added if this app does not hold it yet. */
async function account(name: string, person: string): Promise<void> {
  if (await row(name).count()) return
  await startAdd(name, 'browser')
  await expect(tid('sign-in-open')).toBeVisible()
  answer(`ok:${person}`)
  await signedIn()
}

/** The window as it is, at the size and in the theme it has, under this name. */
async function snap(name: string, size = WIDE): Promise<void> {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  const png = Buffer.from(data, 'base64')
  expect.soft(png.readUInt32BE(16), `${name}: the picture's width`).toBe(size.width * size.deviceScaleFactor)
  fs.writeFileSync(path.join(PICTURES, `${name}-${size.width}x${size.height}.png`), png)
}

/** What stands now at both sizes, dark, and light too for a main state; the window is left wide and dark. */
async function shoot(name: string, opts: { light?: boolean } = {}): Promise<void> {
  await page.mouse.move(1, 1)
  for (const size of [NARROW, WIDE]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', size)
    for (const theme of opts.light ? ['light', 'dark'] as const : ['dark'] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await expect(page.locator(`html[data-theme="${theme}"]`)).toHaveCount(1)
      await settled(page)
      await snap(`${name}-${theme}`, size)
    }
  }
}

test('an account added in the panel goes on signing in with the panel closed, and lands under the typed name and colour', async () => {
  test.setTimeout(120_000)
  await openAdd()
  await tid('accounts-add-name').fill('Research')
  await tid('accounts-add-colour-orchid').click()
  await tid('accounts-add-sign-in').click()
  await expect(tid('sign-in-open')).toBeVisible()
  await closeBar()
  await expect(card('Research')).toContainText('Signing in')
  // A second sign-in is refused while this one runs, and Show opens the one under way.
  await openAdd()
  await expect(tid('sign-in-why')).toHaveText('Research is signing in')
  await expect(tid('accounts-add-sign-in')).toHaveAttribute('aria-disabled', 'true')
  await tid('accounts-add-sign-in').click({ force: true })
  await expect(tid('accounts-add-form')).toBeVisible()
  await expect(tid('accounts-pending-card')).toHaveCount(1)
  await tid('sign-in-show').click()
  await runIs('waiting')
  await closeBar()
  answer('ok:sam')
  await expect(row('Research')).toHaveAttribute('data-colour', 'orchid')
  await expect(tid('accounts-pending-card')).toHaveCount(0)
  await expect.poll(() => registry().identities.find((i) => i.friendlyName === 'Research')?.colourKey).toBe('orchid')
  await expect.poll(() => accountNamed('Research')?.lastKnownAuthState).toBe('signed-in')
})

test('pictures: the form, a browser sign-in waiting, done, failed and resumed', async () => {
  test.setTimeout(240_000)
  await account('Research', 'sam')
  await openAdd()
  await shoot('rest', { light: true })
  await tid('accounts-add-provider-claude').click()
  await shoot('claude')
  await tid('accounts-add-provider-codex').click()
  await tid('accounts-add-throwaway').check()
  await expect(tid('accounts-add-throwaway-day')).toBeVisible()
  await shoot('throwaway')
  await tid('accounts-add-throwaway').uncheck()
  await tid('sign-in-way-device').click()
  await shoot('way-device')
  await tid('sign-in-way-apiKey').click()
  await expect(tid('accounts-add-sign-in')).toHaveText('Continue')
  await shoot('way-key')

  await tid('sign-in-way-browser').click()
  await tid('accounts-add-name').fill('Website')
  await tid('accounts-add-sign-in').click()
  await expect(tid('sign-in-open')).toBeVisible()
  await shoot('wait', { light: true })
  await tid('sign-in-details').click()
  await expect(tid('sign-in-output')).toBeVisible()
  await shoot('details')
  await tid('sign-in-details').click()
  // With no private window to be had (see the start), the press says it opened a normal one.
  await tid('sign-in-open').click()
  await expect(tid('sign-in-window-note')).toBeVisible()
  await shoot('normal-window')

  await row('Research').click()
  await expect(tid('accounts-bar-sign-in')).toBeVisible()
  await shoot('meanwhile')
  await tid('accounts-sign-in-again').click()
  await expect(tid('sign-in-why')).toHaveText('Website is signing in')
  await shoot('second-again')
  await tid('sign-in-who-same').click()
  await expect(tid('sign-in-why')).toHaveText('Website is signing in')
  await shoot('second-same')
  await openAdd()
  await expect(tid('sign-in-why')).toHaveText('Website is signing in')
  await shoot('second')
  await closeBar()
  await expect(card('Website')).toContainText('Signing in')
  await shoot('closed-wait')
  await card('Website').click()
  await runIs('waiting')
  answer('ok:alex')
  // "Signed in" stands for under a second: looked for at a short interval, faded in, then one picture, as it is.
  await page.waitForFunction(() => { const done = document.querySelector('[data-testid="sign-in-done"]'); return !!done && getComputedStyle(done).opacity === '1' }, undefined, { polling: 50, timeout: 30_000 })
  await snap('signed-in-dark')
  // The picture is a second call: where the state has gone by now, the picture may show what came after it.
  if (!(await tid('sign-in-done').count())) console.log('signed-in-dark: "Signed in" had gone once the picture was taken; look at it before it is used')
  await signedIn()
  await shoot('done', { light: true })

  await startAdd('Build', 'browser')
  await expect(tid('sign-in-open')).toBeVisible()
  answer('fail')
  await runIs('failed')
  await shoot('failed', { light: true })
  await tid('sign-in-details').click()
  await shoot('failed-folded')
  await closeBar()
  await expect(card('Build')).toContainText('sign in')
  await shoot('failed-closed')
  // Settings' Resume opens the unfinished setup on the Accounts page.
  await page.locator('aside [data-tour="nav-settings"]').click()
  await page.getByRole('navigation').getByRole('button', { name: 'Accounts', exact: true }).click()
  await page.locator('[data-testid^="pending-setup-resume-"]').first().click()
  await expect(tid('accounts-sign-in-panel')).toBeVisible()
  await shoot('resume')
  await closeBar()
  await shoot('resume-closed')
  await card('Build').click()
  await tid('sign-in-other-way').click()
  await expect(card('Build')).toHaveCount(0)
})

test('pictures: a device code and an API key', async () => {
  test.setTimeout(180_000)
  await account('Research', 'sam')
  const hold = path.join(fakeDirOf(dataDir), 'signin-hold')
  fs.writeFileSync(hold, '')
  await startAdd('Docs', 'device')
  await expect(tid('sign-in-wait')).toContainText('Getting a code')
  await shoot('device-early')
  fs.rmSync(hold)
  await expect(tid('sign-in-code')).toHaveText('ABCD-EFGHI')
  await shoot('device', { light: true })
  await tid('sign-in-details').click()
  // What is no step of its own, nor the address or the code, stands there.
  await expect(tid('sign-in-output')).toHaveText('Share this code with nobody.')
  await shoot('device-details')
  answer('fail')
  await runIs('failed')
  await shoot('device-failed')
  await tid('sign-in-other-way').click()
  await expect(tid('accounts-add-form')).toBeVisible()

  await tid('sign-in-way-apiKey').click()
  await tid('accounts-add-name').fill('Automation')
  await tid('accounts-add-sign-in').click()
  await runIs('key')
  await shoot('key')
  await tid('sign-in-key').fill('too-short')
  await tid('sign-in-key-continue').click()
  await expect(tid('sign-in-key-note')).toHaveAttribute('role', 'alert')
  await shoot('key-bad')
  await tid('sign-in-key').fill(HELD_SIGN_IN_KEY)
  await shoot('key-bad-typed')
  await closeBar()
  await expect(card('Automation')).toContainText('Waiting for key')
  await shoot('key-closed')
  // Another account's sign in again, as the same one, while that key is waited for.
  await row('Research').click()
  await tid('accounts-sign-in-again').click()
  await tid('sign-in-who-same').click()
  await expect(tid('sign-in-why')).toHaveText('Automation is waiting for key')
  await shoot('second-key')
  await card('Automation').click()
  await runIs('key')
  await tid('sign-in-key').fill(HELD_SIGN_IN_KEY)
  await tid('sign-in-key-continue').click()
  await runIs('checking')
  await shoot('key-checking')
  answer('fail')
  await runIs('failed')
  await shoot('key-failed')
  await tid('sign-in-retry').click()
  await runIs('key')
  await tid('sign-in-key').fill(HELD_SIGN_IN_KEY)
  await tid('sign-in-key-continue').click()
  await runIs('checking')
  answer('ok')
  await signedIn()
  // Signing that account in again asks for its key again.
  await tid('accounts-sign-in-again').click()
  await tid('sign-in-who-same').click()
  await tid('sign-in-continue').click()
  await runIs('key')
  await shoot('again-key')
  await tid('sign-in-cancel').click()
  await expect(tid('sign-in-run')).toHaveCount(0)
})

test('pictures: sign in again, as the same account and as another', async () => {
  test.setTimeout(180_000)
  await account('Website', 'alex')
  await row('Website').click()
  await tid('accounts-sign-in-again').click()
  await expect(tid('sign-in-again-form')).toBeVisible()
  await shoot('again', { light: true })
  await tid('sign-in-who-same').click()
  await shoot('again-same')
  await tid('sign-in-who-different').click()
  await expect(tid('sign-in-naming')).toBeVisible()
  await shoot('again-different')
  await tid('sign-in-way-apiKey').click()
  await shoot('again-different-key')
  await tid('sign-in-who-same').click()
  await tid('sign-in-way-browser').click()
  await tid('sign-in-continue').click()
  await expect(tid('sign-in-open')).toBeVisible()
  await shoot('again-wait')
  answer('fail')
  await runIs('failed')
  await shoot('again-failed')
  await tid('sign-in-retry').click()
  await expect(tid('sign-in-open')).toBeVisible()
  // Another person signed in: a new account to name, and the old one as it was.
  answer('ok:jordan')
  await runIs('named')
  await expect(tid('sign-in-another')).toBeVisible()
  await shoot('another-person')
  await tid('sign-in-discard').click()
  await expect(tid('sign-in-another')).toHaveCount(0)
})

test('pictures: the window the Switch account list opens', async () => {
  test.setTimeout(180_000)
  await account('Research', 'sam')
  await account('Website', 'alex')
  // Signed out outside the app, as Check sign-in then finds it.
  const realm = path.join(dataDir, 'resources', 'codex-realms', accountNamed('Website')!.authRealmId)
  for (const file of ['auth.fake', 'auth.json']) fs.rmSync(path.join(realm, file), { force: true })
  await row('Website').click()
  await tid('accounts-check-sign-in').click()
  await expect.poll(() => accountNamed('Website')?.lastKnownAuthState).toBe('signed-out')

  const folder = path.join(dataDir, 'project')
  fs.mkdirSync(folder, { recursive: true })
  await openNewConfigEditor(page)
  await pickEditorHarness(page, 'codex')
  await fillEditorFolder(page, folder)
  await fillEditorName(page, 'Stand-in')
  await saveEditor(page)
  await openSession(page, 'Stand-in')
  const door = page.locator('[data-switch-door]:visible').first()
  await clickOrRead(door, 'the account on the session', () => expect(tid('switch-list')).toBeVisible())
  const other = tid('switch-list').locator('[data-action="sign-in"]').filter({ hasText: 'Website' })
  await expect(other).toBeVisible()
  // The list takes no press for a moment after it is drawn or changes (the second half of a double press).
  await page.waitForTimeout(600)
  await clickOrRead(other, 'Sign in beside the signed-out account', () => expect(tid('sign-in-window')).toBeVisible())
  await shoot('switch-window', { light: true })
  await tid('sign-in-who-same').click()
  await tid('sign-in-way-browser').click()
  await tid('sign-in-continue').click()
  await expect(tid('sign-in-open')).toBeVisible()
  await shoot('switch-window-wait')
  answer('fail')
  await runIs('failed')
  await shoot('switch-window-failed')
  await tid('sign-in-window-close').click()
  await expect(tid('sign-in-window')).toHaveCount(0)
})
