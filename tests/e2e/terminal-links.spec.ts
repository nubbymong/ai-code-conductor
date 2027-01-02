/**
 * E2E (#21): terminal http/https link handling in the REAL app + REAL xterm.
 *
 * Proves the user-visible behaviour of the fix (the flicker itself — a rapid
 * WebGL repaint — is not directly assertable, but the link wiring that the same
 * change adds is):
 *   1. Clicking an https link, and an http one (MACU42 pull request 1, #788: a
 *      dev server's address), routes to main's terminal-link channel with the URL.
 *   2. Right-clicking a link offers "Copy link address", which puts the URL on
 *      the OS clipboard (exercises link detection → hover tracking → the context
 *      menu → the copy handler).
 *   3. The right-click does NOT also open the link: xterm
 *      activates a link on the mouseup of any button, and only a plain left
 *      click may open.
 *
 * Drives a local shell-only PTY (linkification is renderer-side text matching,
 * so local == tmux/SSH here). Windows-only (uses a powershell terminal config).
 */
import { test, expect } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, IsolatedApp } from './helpers/electron-app'
import { createLocalTerminalConfig } from './helpers/config-editor'

let ctx: IsolatedApp
let page: IsolatedApp['page']

const URL = 'https://example.com/ccce2e-21'
const HTTP_URL = 'http://localhost:3000/ccce2e-788'

test.beforeAll(async () => {
  ctx = await launchIsolatedApp()
  page = ctx.page
})
test.afterAll(async () => {
  test.setTimeout(120000)
  await closeIsolatedApp(ctx)
})

let sid = ''
async function ptyWrite(text: string) {
  await page.evaluate(
    ([id, t]) => (window as unknown as { electronAPI: any }).electronAPI.pty.write(id, t),
    [sid, text] as const,
  )
}

/** Clear the screen and print the URL at row 0, then return a point on it. */
async function printUrlAndPoint(url = URL): Promise<{ x: number; y: number }> {
  await ptyWrite(`Clear-Host; Write-Host '${url}'\r`)
  await page.waitForTimeout(1200)
  const screen = page.locator('[data-terminal-active] .xterm-screen').first()
  await expect(screen).toBeVisible()
  const box = await screen.boundingBox()
  if (!box) throw new Error('no .xterm-screen box')
  // Row 0 (top of the screen after Clear-Host), a few cells into the URL —
  // x=+30 is inside a 29-char URL for any plausible cell width; y=+6 is row 0.
  return { x: box.x + 30, y: box.y + 6 }
}

/** Move onto the link so xterm's linkifier computes it and fires hover. The
 *  pointer comes from a row below: xterm keeps what it last read for a row and
 *  answers a move along that row from it, so a pointer left resting there while
 *  the screen was cleared and printed again could be told there is no link. */
async function hoverLink(p: { x: number; y: number }) {
  await page.mouse.move(p.x, p.y + 120)
  await page.mouse.move(p.x, p.y, { steps: 8 })
  await page.waitForTimeout(500) // linkifier hover debounce
}

/**
 * electronAPI is a frozen contextBridge object, so intercept in MAIN: swap the
 * terminal-link IPC handler (shell:openTerminalLink, the channel a terminal's
 * link goes through since MACU42 pull request 1) for a recorder (and empty the
 * record). Safe to call again: each call replaces the handler and starts a
 * fresh record.
 */
async function recordTerminalLinkOpens() {
  await ctx.app.evaluate(({ ipcMain }) => {
    ;(globalThis as unknown as { __ext: string[] }).__ext = []
    ipcMain.removeHandler('shell:openTerminalLink')
    ipcMain.handle('shell:openTerminalLink', (_e, u: string) => {
      ;(globalThis as unknown as { __ext: string[] }).__ext.push(u)
      return { opened: true }
    })
  })
}

async function openedUrls(): Promise<string[]> {
  return ctx.app.evaluate(() => (globalThis as unknown as { __ext: string[] }).__ext)
}

test.describe('#21 terminal link handling (real app, real xterm)', () => {
  test.skip(process.platform !== 'win32', 'uses a powershell terminal config')

  test.beforeAll(async () => {
    await createLocalTerminalConfig(page, { label: 'E2E Links', command: 'echo ready' })
    const term = page.locator('[data-terminal-active]').first()
    await expect(term).toBeVisible({ timeout: 30000 })
    sid = (await term.getAttribute('data-terminal-session')) || ''
    expect(sid).toBeTruthy()
    await page.waitForTimeout(3000) // shell reaches its prompt
  })

  test('clicking an https link routes to main\'s terminal-link channel with the URL', async () => {
    test.setTimeout(120000)
    // The recorder proves the click routed the URL through the real
    // renderer→IPC path (the rule is unit-tested separately).
    await recordTerminalLinkOpens()
    const p = await printUrlAndPoint()
    await hoverLink(p)
    await page.mouse.click(p.x, p.y)
    await page.waitForTimeout(400)
    const opened = await openedUrls()
    await page.screenshot({ path: 'test-results/21-link-click.png' }).catch(() => {})
    expect(opened, `expected the terminal-link channel to be called with ${URL}`).toContain(URL)
  })

  test('clicking an http link (a dev server\'s address) routes the same way', async () => {
    test.setTimeout(120000)
    await recordTerminalLinkOpens()
    const p = await printUrlAndPoint(HTTP_URL)
    await hoverLink(p)
    await page.mouse.click(p.x, p.y)
    await page.waitForTimeout(400)
    const opened = await openedUrls()
    expect(opened, `expected the terminal-link channel to be called with ${HTTP_URL}`).toContain(HTTP_URL)
  })

  test('right-click a link → "Copy link address" copies the URL to the clipboard', async () => {
    test.setTimeout(120000)
    await ctx.app.evaluate(({ clipboard }) => clipboard.writeText(''))
    await recordTerminalLinkOpens()
    const p = await printUrlAndPoint()
    await hoverLink(p)
    await page.mouse.click(p.x, p.y, { button: 'right' })
    const copyLink = page.locator('button:has-text("Copy link address")').first()
    await expect(copyLink).toBeVisible({ timeout: 5000 })
    // The right-click opened the menu and nothing else. Same
    // settle time the left-click test gives the IPC to reach main.
    await page.waitForTimeout(400)
    expect(await openedUrls(), 'a right-click must not open the link').toEqual([])
    await copyLink.click()
    await page.waitForTimeout(300)
    const clip = await ctx.app.evaluate(({ clipboard }) => clipboard.readText())
    await page.screenshot({ path: 'test-results/21-copy-link.png' }).catch(() => {})
    expect(clip).toBe(URL)
    // The menu click is a left click near the link: if it ever reached xterm's
    // mouseup it would pass the button-0 gate, so check it opened nothing too.
    expect(await openedUrls(), 'right-click then Copy link address must not open the link').toEqual([])
  })
})
