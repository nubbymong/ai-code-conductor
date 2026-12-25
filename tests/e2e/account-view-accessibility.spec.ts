/**
 * A link in the account view pressed through Windows' accessibility interface,
 * as a screen reader or Voice Access presses it (2.1.3-beta.44): no key and no
 * mouse comes with the press. On a GitHub-hosted Windows runner only, from
 * ci.yml. The view's page is this spec's own, answered on a made-up account's
 * partition, so nothing leaves the machine and no account is used; the browser
 * the link would open in is a list the spec reads. The press opens the link
 * once, and a click the page's own script makes opens nothing.
 */
import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { launchIsolatedApp, closeIsolatedApp } from './helpers/electron-app'

const HOSTED = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
const PROFILE = 'profile-e2e-accessibility'
const SESSION = 'e2e-accessibility'
const LINK = 'Conductor accessibility link'
const TARGET = 'https://example.com/accessibility-link'
const PAGE = `<!doctype html><title>Accessibility</title><p><a href="${TARGET}">${LINK}</a></p>`

function seed(dataDir: string): void {
  const dir = path.join(dataDir, 'resources', 'account-profiles')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'profiles.json'), JSON.stringify({
    profiles: [{ id: PROFILE, name: 'Work', accountEmail: 'work@example.com', isPrimary: true }],
  }, null, 2))
}

/** Press the named link of a window through UI Automation: the Invoke an
 *  assistive program makes, with no key and no mouse. */
function press(windowHandle: string, dir: string): void {
  const script = path.join(dir, 'press-link.ps1')
  fs.writeFileSync(script, [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes',
    `$window = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]${windowHandle})`,
    `$named = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, '${LINK}')`,
    '$link = $null',
    'for ($i = 0; $i -lt 60 -and $null -eq $link; $i++) {',
    '  $link = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $named)',
    '  if ($null -eq $link) { Start-Sleep -Milliseconds 500 }',
    '}',
    "if ($null -eq $link) { throw 'the link is not in the accessibility tree' }",
    '$link.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()',
  ].join('\r\n'))
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, windowsHide: true,
  })
}

test('a link pressed through the accessibility interface opens in the browser once, and a script\'s click does not', async () => {
  test.skip(process.platform !== 'win32' || !HOSTED, 'Windows UI Automation, on a GitHub-hosted runner')
  test.setTimeout(150_000)
  const ctx = await launchIsolatedApp({ seedExtra: seed })
  try {
    await ctx.app.evaluate(async (electronModule, arg: { partition: string; page: string }) => {
      const opened: string[] = []
      ;(globalThis as unknown as { accessibilityOpened: string[] }).accessibilityOpened = opened
      electronModule.shell.openExternal = async (url: string) => { opened.push(url) }
      electronModule.app.setAccessibilitySupportEnabled(true)
      const ses = electronModule.session.fromPartition(arg.partition)
      ses.protocol.handle('https', () => new Response(arg.page, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
      // A signed-in view, so a link off the service goes to the browser.
      await ses.cookies.set({ url: 'https://claude.ai/', name: 'sessionKey', value: 'e2e-made-up', secure: true, expirationDate: Math.floor(Date.now() / 1000) + 3600 })
    }, { partition: `persist:claude-web-${PROFILE}`, page: PAGE })

    const bridge = () => ctx.page.evaluate(async ({ sessionId }) => {
      const api = (window as unknown as { electronAPI: { accountWeb: { paneGetState(id: string): Promise<{ state?: { authed: boolean | null } | null }> } } }).electronAPI
      return (await api.accountWeb.paneGetState(sessionId)).state?.authed ?? null
    }, { sessionId: SESSION })
    const shown = await ctx.page.evaluate(({ sessionId, profileId }) => {
      const api = (window as unknown as { electronAPI: { accountWeb: { paneOpen(args: unknown): Promise<{ ok: boolean }> } } }).electronAPI
      return api.accountWeb.paneOpen({ sessionId, profileId, bounds: { x: 200, y: 120, width: 700, height: 420 } })
    }, { sessionId: SESSION, profileId: PROFILE })
    expect(shown.ok).toBe(true)
    await expect.poll(bridge, { timeout: 30_000 }).toBe(true)
    await expect.poll(() => ctx.app.evaluate((electronModule) => electronModule.webContents.getAllWebContents()
      .some((c) => c.getURL().startsWith('https://claude.ai/') && !c.isLoading())), { timeout: 30_000 }).toBe(true)

    const opened = () => ctx.app.evaluate(() => (globalThis as unknown as { accessibilityOpened: string[] }).accessibilityOpened)
    const window = await ctx.app.browserWindow(ctx.page)
    press(await window.evaluate((w) => w.getNativeWindowHandle().readBigUInt64LE().toString()), ctx.dataDir)
    await expect.poll(opened, { timeout: 15_000 }).toEqual([TARGET])

    await ctx.app.evaluate(async (electronModule) => {
      const view = electronModule.webContents.getAllWebContents().find((c) => c.getURL().startsWith('https://claude.ai/'))
      await view!.executeJavaScript("document.querySelector('a').click()")
    })
    await ctx.page.waitForTimeout(3_000)
    expect(await opened()).toEqual([TARGET])
  } finally {
    await closeIsolatedApp(ctx)
  }
})
