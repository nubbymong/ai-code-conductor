/**
 * E2E (2.1.3-beta.45): the one short setup, walked whole in the built and packaged app on a computer the app was never
 * used on. The ci.yml job `first-start` alone runs it (dispatch input first_start: walk), on Windows, macOS and Linux:
 * it installs the assistants from the network, and it has no account, no key and sends no prompt to a provider.
 *
 *   A  nothing installed, a download that fails, then each installer's own line until the program is found
 *   B  each real sign-in as far as its address, then Cancel, and its processes are gone
 *   C  every page from a stand-in for the account, the held buttons, the first session and what is written
 *   D  another data folder: one restart, back on the page, nothing left behind, the person's own folders whole
 *   E  closed on the third page and started again
 *   F  macOS: the permissions page and the way back after Quit and reopen
 *   G  a computer with Codex only
 *   H  macOS and Linux: a login shell whose PATH lacks the installers' folder
 *
 * And one more: a computer with Claude Code only (WP1.1, a cell of the WP1 mode matrix).
 *
 * The pictures (each page, dark and light, at two sizes) and the readings go up with the job.
 */
import { test, expect, type Page } from '@playwright/test'
import fs from 'fs'
import path from 'path'
import {
  actionOf, bareEnv, closeApp, defaultDataDir, endRelaunched, installStandIns, IS_MAC, IS_WIN, newComputer, note,
  onPage, openApp, pictureOfTheScreen, press, pressCount, programs, readConfig, refusingProxy, removeComputer, shot, STAND_IN_EMAIL,
  standInEnv, startPresses, waitRow, type Computer, type Walk,
} from './helpers/first-start'

test.skip(process.env.AICC_FIRST_START !== '1', 'runs only in the first_start job of ci.yml: it installs programs from the network')

const ASSISTANTS = ['claude', 'codex'] as const
const LOGIN = /(?:^|\s)login(?:\s|$)/
const MIDDLE: ReadonlyArray<readonly [string, string]> = [
  ['sessions', 'Your sessions'],
  ['adds', 'What the app adds'],
  ['yours', 'What the app keeps'],
  ['help', 'There is a lot more'],
  ...(IS_MAC ? [['mac', 'Permissions on this Mac'] as const] : []),
  ['name', 'Name this computer'],
]

const computers: Computer[] = []
function computer(): Computer {
  const c = newComputer()
  computers.push(c)
  return c
}
test.afterAll(() => { for (const c of computers.splice(0)) removeComputer(c) })

const nextButton = (page: Page) => page.locator('[data-testid="setup-next"]')
const byId = (page: Page, id: string) => page.locator(`[data-testid="${id}"]`)

/** Next is held: a press says why. A held button is aria-disabled, so the press is forced. */
async function pressHeld(page: Page): Promise<void> {
  await expect(nextButton(page)).toHaveAttribute('aria-disabled', 'true')
  await nextButton(page).click({ force: true })
}

/** Next, and how long the page after it took to show. */
async function nextTo(page: Page, id: string): Promise<void> {
  const from = Date.now()
  await press(nextButton(page))
  await onPage(page, id)
  note(`page ${id} shown, ms`, Date.now() - from)
}

/** Waits until a row's install ended: signed out, or the app's own Add to PATH and then signed out. */
async function installed(walk: Walk, id: string): Promise<void> {
  const state = await waitRow(walk.page, id, ['signin', 'nopath', 'ready', 'failed'], 8 * 60_000)
  // What the installer said, so that a failed run can be read from the job's log.
  if (state === 'failed') console.log(`${id} install, the row says:\n${await byId(walk.page, `assistant-run-${id}`).innerText()}`)
  expect(state, `${id} did not install`).not.toBe('failed')
  if (state === 'nopath') {
    await shot(walk, `assistants-nopath-${id}`)
    await press(actionOf(walk.page, id))
    await waitRow(walk.page, id, ['signin', 'ready'], 90_000)
  }
}

/** Signs an assistant in on its row; a stand-in's sign-in ends by itself. */
async function signIn(page: Page, id: string): Promise<void> {
  const from = Date.now()
  await press(actionOf(page, id))
  await waitRow(page, id, ['ready'], 120_000)
  note(`sign in of ${id} with the stand-in, ms`, Date.now() - from)
}

/** The rows as they stand when the page's look for the assistants ended. */
async function looked(walk: Walk, states: readonly string[]): Promise<void> {
  const from = Date.now()
  await onPage(walk.page, 'assistants', 90_000).catch((err) => { pictureOfTheScreen('no-setup'); throw err })
  for (const id of ASSISTANTS) await waitRow(walk.page, id, states, 120_000)
  note('look for the assistants, ms', Date.now() - from)
}

/** From the page of the assistants to the name of the computer, the pages' headings checked on the way. */
async function walkToName(page: Page, name?: string): Promise<void> {
  for (const [id, heading] of MIDDLE) {
    await nextTo(page, id)
    await expect(byId(page, 'setup-heading')).toHaveText(heading)
  }
  if (name !== undefined) await byId(page, 'setup-computer-name').fill(name)
  else await expect(byId(page, 'setup-computer-name')).not.toHaveValue('', { timeout: 20_000 })
}

/** The last page: a project folder, the assistant, Start, and the session it starts. `wholeWalk` names a walk that takes
 *  no pictures and presses only what a person would: its presses and its time are the whole setup's figures. */
async function firstSession(walk: Walk, assistant: string, wholeWalk?: string): Promise<void> {
  const { page, computer: c } = walk
  const project = path.join(c.home, 'projects', 'checkout-flow')
  fs.mkdirSync(project, { recursive: true })
  await byId(page, 'setup-project-folder').fill(project)
  await press(byId(page, `setup-pick-${assistant}`))
  await expect(nextButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 })
  const from = Date.now()
  await press(nextButton(page))
  await expect(page.locator('[data-testid="session-tab"]')).toHaveCount(1, { timeout: 90_000 })
  await expect(byId(page, 'session-header').first()).toBeVisible({ timeout: 60_000 })
  note('first session: Start to the session, ms', Date.now() - from)
  if (!wholeWalk) return
  note(`presses, first window to first session (${wholeWalk})`, pressCount())
  note(`first window to first session, ms (${wholeWalk})`, Date.now() - walk.openedAt)
}

function filesUnder(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...filesUnder(full))
    else out.push(full)
  }
  return out
}

/** The app starts again by itself; its new start is one Playwright does not drive, so it is ended and one is opened. */
async function restartedAndReopened(walk: Walk, env: Record<string, string | undefined>, ready: () => boolean): Promise<Walk> {
  const child = walk.app.process()
  await expect.poll(() => child.exitCode !== null || child.signalCode !== null, { timeout: 60_000, message: 'the app did not end by itself' }).toBe(true)
  await expect.poll(ready, { timeout: 90_000, message: 'the started app did not get there' }).toBe(true)
  // The start the app made itself runs on a moment before it is ended.
  await new Promise((r) => setTimeout(r, 5_000))
  await endRelaunched(walk.computer)
  await new Promise((r) => setTimeout(r, 3_000))
  return openApp(walk.computer, env)
}

test('a computer with nothing: the installers, a real sign-in as far as its address, then a session (A, B, H)', async () => {
  test.setTimeout(25 * 60_000)
  const c = computer()
  startPresses()

  // A, first with a download that fails: the row says it did not install.
  const proxy = refusingProxy()
  try {
    const walk = await openApp(c, { ...bareEnv(), ...proxy.env })
    try {
      await looked(walk, ['missing'])
      await shot(walk, 'assistants-missing')
      await pressHeld(walk.page)
      await expect(byId(walk.page, 'setup-assistants-need')).toHaveClass(/why-on/)
      await shot(walk, 'assistants-held')
      await press(actionOf(walk.page, 'claude'))
      await waitRow(walk.page, 'claude', ['failed'], 6 * 60_000)
      await shot(walk, 'assistants-failed')
    } finally { await closeApp(walk) }
  } finally { proxy.undo() }

  // The same computer with its network back: each installer's own line.
  let walk = await openApp(c, bareEnv())
  try {
    await looked(walk, ['missing'])
    for (const id of ASSISTANTS) {
      const from = Date.now()
      await press(actionOf(walk.page, id))
      await waitRow(walk.page, id, ['installing', 'signin', 'nopath'], 60_000)
      if (id === 'claude') await shot(walk, 'assistants-installing')
      await installed(walk, id)
      note(`install of ${id}, ms`, Date.now() - from)
    }
    await shot(walk, 'assistants-signin')

    // B: the real sign-in as far as its address, then Cancel.
    for (const id of ASSISTANTS) {
      const from = Date.now()
      await press(actionOf(walk.page, id))
      await waitRow(walk.page, id, ['signing-in'], 120_000)
      await expect(byId(walk.page, `assistant-output-${id}`)).toContainText('https://', { timeout: 120_000 })
      note(`sign-in address of ${id} shown, ms`, Date.now() - from)
      const during = await programs(c, LOGIN)
      note(`sign-in processes of ${id} while it runs`, during)
      expect(during, `no sign-in process of ${id} was found`).toBeGreaterThan(0)
      await shot(walk, id === 'claude' ? 'assistants-signing-in' : `assistants-signing-in-${id}`)
      await press(byId(walk.page, `assistant-stop-${id}`))
      await waitRow(walk.page, id, ['signin'], 60_000)
      await expect.poll(() => programs(c, LOGIN), { timeout: 45_000, message: `a sign-in process of ${id} stayed after Cancel` }).toBe(0)
    }
  } finally { await closeApp(walk) }

  // H (macOS and Linux): a login shell whose PATH lacks ~/.local/bin, the installers' folder, with the programs stood
  // in there for the account. Both are found there and a session starts.
  if (IS_WIN) return
  // Lines an installer put in a shell's file would name that folder again.
  for (const file of ['.profile', '.bash_profile', '.bash_login', '.bashrc', '.zprofile', '.zshenv', '.zshrc']) fs.rmSync(path.join(c.home, file), { force: true })
  installStandIns(path.join(c.home, '.local', 'bin'), ASSISTANTS)
  walk = await openApp(c, bareEnv())
  try {
    startPresses()
    await looked(walk, ['signin', 'ready'])
    for (const id of ASSISTANTS) if ((await waitRow(walk.page, id, ['signin', 'ready'], 10_000)) === 'signin') await signIn(walk.page, id)
    await walkToName(walk.page)
    await nextTo(walk.page, 'first')
    await firstSession(walk, 'claude')
  } finally { await closeApp(walk) }
})

test('every page from a stand-in for the account, the held buttons, the first session and what is written (C)', async () => {
  test.setTimeout(20 * 60_000)
  const c = computer()
  const bin = installStandIns(path.join(c.dir, 'stand-ins'), ASSISTANTS)
  startPresses()
  const walk = await openApp(c, standInEnv(bin))
  try {
    const { page } = walk
    await looked(walk, ['signin'])
    for (const id of ASSISTANTS) await signIn(page, id)
    await expect(byId(page, 'assistant-account-claude')).toHaveText(`Signed in as ${STAND_IN_EMAIL}`)
    await shot(walk, 'assistants-ready')

    await nextTo(page, 'sessions')
    // The card that was working now needs you: a moment for it.
    await page.waitForTimeout(2_500)
    await shot(walk, 'sessions')
    await nextTo(page, 'adds')
    await shot(walk, 'adds')

    await nextTo(page, 'yours')
    // The folder a new install keeps: each system spells it its own way.
    await expect(byId(page, 'setup-folder-value')).toContainText(path.relative(c.home, defaultDataDir(c)))
    await shot(walk, 'yours')
    await press(byId(page, 'setup-folder-change'))
    await shot(walk, 'yours-editing')
    // A folder that cannot be made: one under a file.
    const file = path.join(c.dir, 'a-file')
    fs.writeFileSync(file, 'x')
    await byId(page, 'setup-folder-input').fill(path.join(file, 'data'))
    await press(byId(page, 'setup-folder-change'))
    await expect(byId(page, 'setup-folder-error')).toBeVisible({ timeout: 30_000 })
    await shot(walk, 'yours-folder-error')
    await byId(page, 'setup-folder-input').press('Escape')

    await nextTo(page, 'help')
    await shot(walk, 'help')
    await byId(page, 'ask-input').fill('How do I start another session?')
    await byId(page, 'ask-input').press('Enter')
    await expect.soft(byId(page, 'ask-answer')).toContainText('Press New', { timeout: 60_000 })
    await shot(walk, 'help-answered')

    if (IS_MAC) {
      await nextTo(page, 'mac')
      await page.waitForTimeout(1_500)
      await shot(walk, 'mac')
    }

    await nextTo(page, 'name')
    await expect(byId(page, 'setup-computer-name')).not.toHaveValue('', { timeout: 20_000 })
    await byId(page, 'setup-computer-name').fill('')
    await pressHeld(page)
    await expect(byId(page, 'setup-name-why')).toBeVisible()
    await shot(walk, 'name-empty')
    await byId(page, 'setup-computer-name').fill('Test computer')
    await shot(walk, 'name')

    await nextTo(page, 'first')
    await pressHeld(page)
    await expect(byId(page, 'setup-first-why')).toHaveText('Choose a project folder to start.')
    await shot(walk, 'first-held')
    await byId(page, 'setup-project-folder').fill(path.join(c.home, 'projects', 'not-there'))
    await expect(byId(page, 'setup-first-why')).toHaveText('This folder is not there. Choose another one.', { timeout: 20_000 })
    await shot(walk, 'first-not-there')
    const project = path.join(c.home, 'projects', 'checkout-flow')
    fs.mkdirSync(project, { recursive: true })
    await byId(page, 'setup-project-folder').fill(project)
    await expect(nextButton(page)).not.toHaveAttribute('aria-disabled', 'true', { timeout: 30_000 })
    await shot(walk, 'first')
    await firstSession(walk, 'claude')

    await expect(byId(page, 'session-header').first()).toContainText('Local')
    await expect(byId(page, 'session-header').first()).toContainText('Test computer')
    await shot(walk, 'running')

    const data = defaultDataDir(c)
    const meta = readConfig<{ setupDone?: string; lastSeenVersion?: string; setupVersion?: string; completedSteps?: Record<string, string> }>(data, 'app-meta.json')
    expect(meta.setupDone).toBeTruthy()
    expect(meta.lastSeenVersion).toBe(meta.setupDone)
    expect(meta.setupVersion).toBe(meta.setupDone)
    expect(Object.keys(meta.completedSteps ?? {})).toContain('finish')
    const settings = readConfig<{ loggingConsentSeen?: boolean; localMachineName?: string }>(data, 'settings.json')
    expect(settings.loggingConsentSeen).toBe(true)
    expect(settings.localMachineName).toBe('Test computer')
  } finally { await closeApp(walk) }
})

test('closed on the third page, then another data folder: one restart, nothing left behind (E, D, F)', async () => {
  test.setTimeout(15 * 60_000)
  const c = computer()
  const bin = installStandIns(path.join(c.dir, 'stand-ins'), ASSISTANTS)
  const env = standInEnv(bin)
  // What the person has of their own, which a move must not touch.
  const own = [path.join(c.home, '.claude', 'projects', 'keep', 'note.txt'), path.join(c.home, '.codex', 'keep.txt')]
  for (const file of own) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, 'kept')
  }
  let walk = await openApp(c, env)
  try {
    await looked(walk, ['signin'])
    // Only one of them: leaving the page switches the other one off.
    await signIn(walk.page, 'claude')
    await nextTo(walk.page, 'sessions')
    await nextTo(walk.page, 'adds')

    // E: closed on the third page and started again.
    await closeApp(walk)
    walk = await openApp(c, env)
    await onPage(walk.page, 'adds', 90_000)
    expect(readConfig<{ codexEnabled?: boolean }>(defaultDataDir(c), 'settings.json').codexEnabled).toBe(false)
    // Back to the first page in the new run: the one switched off shows what is there, with its button, and signs in.
    for (const id of ['sessions', 'assistants']) {
      await press(byId(walk.page, 'setup-back'))
      await onPage(walk.page, id)
    }
    await waitRow(walk.page, 'codex', ['signin'], 90_000)
    await expect(actionOf(walk.page, 'codex')).toHaveText('Sign in')
    await signIn(walk.page, 'codex')
    await nextTo(walk.page, 'sessions')
    await nextTo(walk.page, 'adds')

    // D: another data folder on the fourth.
    await nextTo(walk.page, 'yours')
    const before = defaultDataDir(c)
    const moved = path.join(c.dir, 'moved data')
    await press(byId(walk.page, 'setup-folder-change'))
    await byId(walk.page, 'setup-folder-input').fill(moved)
    const from = Date.now()
    await byId(walk.page, 'setup-folder-input').press('Enter')
    walk = await restartedAndReopened(walk, env, () => fs.existsSync(path.join(moved, 'resources', 'CONFIG', 'app-meta.json')))
    await onPage(walk.page, 'yours', 90_000)
    note('another data folder: the choice to the page again, ms', Date.now() - from)
    await expect(byId(walk.page, 'setup-folder-value')).toContainText('moved data')
    // The session helper's own folder is not the move's (first-run-folder.ts `stays`): it is kept where it runs.
    const left = filesUnder(before).filter((f) => path.relative(before, f).split(path.sep)[0] !== 'helper')
    expect(left, 'files left in the old data folder').toEqual([])
    for (const file of own) expect(fs.readFileSync(file, 'utf8')).toBe('kept')
    // The sign-ins are still there: back to the first page.
    for (const id of ['adds', 'sessions', 'assistants']) {
      await press(byId(walk.page, 'setup-back'))
      await onPage(walk.page, id)
    }
    for (const id of ASSISTANTS) await waitRow(walk.page, id, ['ready'], 90_000)

    // F (macOS): the permissions page, and the way back after Quit and reopen.
    if (!IS_MAC) return
    for (const id of ['sessions', 'adds', 'yours', 'help', 'mac']) await nextTo(walk.page, id)
    const act = byId(walk.page, 'setup-perm-act')
    await walk.page.waitForTimeout(1_500)
    note('macOS: the screen permission row offers a button', (await act.count()) > 0 ? 1 : 0)
    if ((await act.count()) === 0) return
    if ((await act.textContent())?.trim() === 'Allow') await press(act)
    await expect.soft(act).toHaveText('Open System Settings', { timeout: 30_000 })
    await shot(walk, 'mac-asked')
    if ((await act.textContent())?.trim() !== 'Open System Settings') return
    await press(act)
    await expect(act).toHaveText('Quit and reopen', { timeout: 30_000 })
    await press(act)
    walk = await restartedAndReopened(walk, env, () => true)
    await onPage(walk.page, 'mac', 90_000)
  } finally { await closeApp(walk) }
})

test('a computer with Codex only: its first session, Claude Code off and nowhere asked again (G)', async () => {
  test.setTimeout(15 * 60_000)
  const c = computer()
  const bin = installStandIns(path.join(c.dir, 'stand-ins'), ['codex'])
  const env = standInEnv(bin)
  startPresses()
  let walk = await openApp(c, env)
  try {
    const { page } = walk
    await onPage(page, 'assistants', 90_000)
    await waitRow(page, 'claude', ['missing'], 120_000)
    await waitRow(page, 'codex', ['signin'], 120_000)
    await signIn(page, 'codex')
    await walkToName(page)
    await nextTo(page, 'first')
    await expect(byId(page, 'setup-pick-claude')).toHaveCount(0)
    await firstSession(walk, 'codex', 'a computer with Codex only')
    // The session is on the account the setup signed in and named: the saved config holds that one.
    const registry = JSON.parse(fs.readFileSync(path.join(defaultDataDir(c), 'resources', 'providers', 'registry.json'), 'utf8')) as { accounts: Array<{ id: string; providerId: string; lifecycle: string; lastKnownAuthState: string }> }
    const signedIn = registry.accounts.filter((a) => a.providerId === 'codex' && a.lifecycle === 'active' && a.lastKnownAuthState === 'signed-in')
    expect(signedIn).toHaveLength(1)
    const configs = readConfig<Array<{ provider?: string; providerAccountId?: string }>>(defaultDataDir(c), 'configs.json')
    expect(configs.filter((x) => x.provider === 'codex')).toEqual([expect.objectContaining({ providerAccountId: signedIn[0].id })])
    const settings = readConfig<{ claudeEnabled?: boolean; codexEnabled?: boolean; codexAnswered?: boolean }>(defaultDataDir(c), 'settings.json')
    expect(settings).toMatchObject({ claudeEnabled: false, codexEnabled: true, codexAnswered: true })
    await closeApp(walk)
    walk = await openApp(c, env)
    await expect(walk.page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 90_000 })
    await expect(byId(walk.page, 'setup')).toHaveCount(0)
    await expect(walk.page.getByText('Do you use Codex')).toHaveCount(0)
  } finally { await closeApp(walk) }
})

test('a computer with Claude Code only: its first session, Codex off and never asked about (WP1.1)', async () => {
  test.setTimeout(15 * 60_000)
  const c = computer()
  const bin = installStandIns(path.join(c.dir, 'stand-ins'), ['claude'])
  const env = standInEnv(bin)
  startPresses()
  let walk = await openApp(c, env)
  try {
    const { page } = walk
    await onPage(page, 'assistants', 90_000)
    await waitRow(page, 'codex', ['missing'], 120_000)
    await waitRow(page, 'claude', ['signin'], 120_000)
    await signIn(page, 'claude')
    await walkToName(page)
    await nextTo(page, 'first')
    await expect(byId(page, 'setup-pick-codex')).toHaveCount(0)
    await firstSession(walk, 'claude', 'a computer with Claude Code only')
    const settings = readConfig<{ claudeEnabled?: boolean; codexEnabled?: boolean; codexAnswered?: boolean }>(defaultDataDir(c), 'settings.json')
    expect(settings).toMatchObject({ codexEnabled: false, codexAnswered: true })
    expect(settings.claudeEnabled).not.toBe(false)
    await closeApp(walk)
    walk = await openApp(c, env)
    await expect(walk.page.locator('[data-tour="new-config"]')).toBeVisible({ timeout: 90_000 })
    await expect(byId(walk.page, 'setup')).toHaveCount(0)
    await expect(walk.page.getByText('Do you use Codex')).toHaveCount(0)
  } finally { await closeApp(walk) }
})
