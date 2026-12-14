/**
 * 2.1.3-beta.36 (Command buttons v1, PR 2): the command row, the short button
 * dialog and the partner of a This computer tab, shot in the built app with
 * its real stylesheet, dark, beside the approved Command buttons v1 mockup
 * (canvas b02fbd202cb3fb4394897d10, approved with no notes). Each shot is
 * asserted on what it must show before it is taken:
 *
 * - command-row-1600.png and command-row-1280.png: the command row of a tab
 *   on this computer, at 1600 by 1000 and 1280 by 720: a Prompt, two
 *   Commands (one with arguments) and a Page, the one Partner terminal mark
 *   before the Commands, no This computer mark on any button (a tab on this
 *   computer has one partner), and no hover on any of them.
 * - partner-tool-rest.png: the Partner tool at rest (no partner in view).
 * - command-dialog-prompt-1600.png (2.1.3-beta.38): the first New button,
 *   opened on Prompt (no kind picked yet), with no Where it runs (a prompt
 *   has one place, the agent). command-dialog-1600.png: Command pressed, the
 *   button drawn beside its name, Where it runs with This computer, More
 *   closed; the pick is kept in command-bar-ui.json (lastButtonKind), so
 *   command-dialog-1280.png is the next New button, opened on Command; then
 *   command-dialog-more.png, More open (the dialog scrolls inside the window
 *   at 1280 by 720), the three halves of Shows in (All configs, This config
 *   only, Selected configs) whole, on the line under its name, inside the
 *   dialog; then command-dialog-configs.png, Selected configs chosen: the
 *   tick list of the two saved configs under the row, each label whole,
 *   nothing ticked on a tab with no config (Pick a config, Save off), then
 *   one ticked (Save on); then command-dialog-secrets.png, the Secret row's
 *   list: the text given a {secret:API} token, Secret on, Add (the new
 *   secret named API after the token), the unnamed one removed, a value
 *   typed (Next shell start), each part of the row inside the dialog and
 *   the line it types holding the secret's reference, never the value.
 * - partner-header-this-computer.png: the header of that tab's partner: one
 *   place, This computer, its folder, and Back; the Partner tool green.
 * - command-row-compact-1600.png and command-row-compact-1280.png (2.1.3-beta.37,
 *   lane CBC): the row with Compact view on, from the bar menu: Announce and
 *   each button one square of the same size, each button named by its hover
 *   and its accessible name, the choice in command-bar-ui.json, and the two
 *   corner marks a tab on this computer can show (all sessions on Review,
 *   secret on Test) each measured inside its square and against its symbol;
 *   Compact view off again, every box as it was.
 * - notes-list-1280.png (2.1.3-beta.38): the bar's notes list with one note
 *   of a 14-character label, drawn whole under its group's words (All
 *   configs), said once over the group's rows, with no tag on the row.
 *
 * The far tab's half (a button that runs on This computer ending in its mark,
 * its hover the place) is shot by the app machine check on its Linux leg
 * (remote-app-machine.spec.ts, E18), where a machine is there to run on.
 *
 * One Claude Code tab is restored from a seeded session list on a stand-in
 * for the CLI first on the app's PATH (as sidebar-refresh.spec.ts does); two
 * saved configs, neither the tab's, are there for Selected configs. Four
 * Global buttons are seeded, the upgrade review marked done so none carries
 * its mark. Review sends to every open session (the "all" pill, a corner mark
 * in Compact view) and Test carries a secret (the lock): the shots show them
 * with Compact view off and on.
 *
 * The shots and command-buttons-readings.json go to COMMAND_BUTTONS_E2E_OUT
 * (default test-results/command-buttons); each reading is printed as one
 * `[command-buttons]` line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'

const OUT = process.env.COMMAND_BUTTONS_E2E_OUT ?? path.resolve(__dirname, '../../test-results/command-buttons')
const TAB = 'command-e2e-1'
/** What the all mark means, as the app words it (BROADCAST_PILL_LABEL): in Compact view it is said in the button's hover. */
const ALL_SESSIONS = 'Sends to every open session, or the ones you pick'

/** The four Global buttons: a Prompt that sends to every open session, two
 *  Commands (one with a secret argument, one with arguments), a Page. */
const BUTTONS = [
  { id: 'cbe2ereview', label: 'Review', kind: 'prompt', target: 'claude', prompt: 'Review the diff', broadcast: true, color: '#89B4FA' },
  { id: 'cbe2etest', label: 'Test', kind: 'shell', target: 'partner', prompt: 'npm test', defaultArgs: ['-t {secret}'], hasSecretArg: true, color: '#A6E3A1' },
  { id: 'cbe2ebuild', label: 'Build', kind: 'shell', target: 'partner', prompt: 'npm run build', defaultArgs: ['--watch'], color: '#F9E2AF' },
  { id: 'cbe2edocs', label: 'Docs', kind: 'page', pageUrl: 'https://example.com', prompt: '', color: '#94E2D5' },
].map((b, order) => ({ scope: 'global', order, ...b }))

let ctx: IsolatedApp | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[command-buttons] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'command-buttons-readings.json'), JSON.stringify(readings, null, 2))
}

/** A quiet stand-in for the CLI: a ready line, then nothing. */
function installStandIn(dir: string): string {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'stand-in.js'), [
    'const argv = process.argv.slice(2)',
    "if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('2.1.332 (Claude Code)' + String.fromCharCode(10)); process.exit(0) }",
    'if (!process.stdin.isTTY) process.exit(0)',
    "process.stdout.write('Command buttons stand-in: ready' + String.fromCharCode(13, 10))",
    'if (process.stdin.setRawMode) process.stdin.setRawMode(true)',
    "process.stdin.on('data', (c) => { if (String(c).includes(String.fromCharCode(3))) process.exit(0) })",
    "process.stdin.on('end', () => process.exit(0))",
    '',
  ].join('\n'))
  fs.writeFileSync(path.join(dir, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    `SET "_prog=${process.execPath}"`,
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%stand-in.js" %*', '',
  ].join('\r\n'))
  return dir
}

/** Two saved configs, neither the tab's own: Selected configs needs two. */
const CONFIGS = [
  { id: 'cbe2ecfga', label: 'Alpha site', identityColorKey: 'indigo' },
  { id: 'cbe2ecfgb', label: 'Gamma site', identityColorKey: 'pink' },
]

/** The tab to restore, the two saved configs, the four buttons, the upgrade
 *  review done. */
function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  const sessions = [{ id: TAB, label: 'App Dev', workingDirectory: work, color: '', identityColorKey: 'slate-blue', sessionType: 'local', provider: 'claude' }]
  fs.writeFileSync(path.join(config, 'session-state.json'), JSON.stringify({ sessions, activeSessionId: TAB, savedAt: Date.now() }, null, 2))
  fs.writeFileSync(path.join(config, 'commands.json'), JSON.stringify(BUTTONS, null, 2))
  fs.writeFileSync(path.join(config, 'command-bar-ui.json'), JSON.stringify({ upgradeReviewVersion: 1 }, null, 2))
  const configs = CONFIGS.map((c) => ({ workingDirectory: work, color: '', sessionType: 'local', provider: 'claude', ...c }))
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify(configs, null, 2))
  // The Allow Multi Spawn page is shown once over the whole app when a start
  // finds saved configs; marked as offered, as sidebar-group-drag.spec.ts does.
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion }, null, 2))
}

const page = (): Page => {
  if (!ctx) throw new Error('the app did not start')
  return ctx.page
}
const row = (): Locator => page().locator('[data-testid="command-row"]')
const chip = (id: string): Locator => row().locator(`[data-testid="command-chip"][data-command-id="${id}"]`)
const tool = (): Locator => page().locator('[data-testid="partner-toggle"]')
const dialog = (): Locator => page().locator('[data-ux-id="cb-dialog"]')

/** The window on the primary display at this size, shown; what was drawn is recorded. */
async function size(width: number, height: number): Promise<void> {
  const app = ctx!.app
  const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea)
  const win = await app.browserWindow(page())
  await win.evaluate((w, b) => { w.setBounds(b); w.show() }, { x: area.x, y: area.y, width: Math.min(width, area.width), height: Math.min(height, area.height) })
  let emulated = true
  try { await page().setViewportSize({ width, height }) } catch { emulated = false }
  await page().waitForTimeout(600)
  const drawn = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
  record(`size-${width}x${height}`, { asked: { width, height }, workArea: { width: area.width, height: area.height }, emulated, drawn })
}

/** At rest: the pointer off everything, so no hover fill is in the shot. */
async function rest(): Promise<void> {
  await page().mouse.move(1, 1)
  await page().waitForTimeout(250)
}

/** The dialog once its opening motion has ended: its own size, as laid out
 *  (a box read during the motion is the scaled one). */
async function settled(): Promise<{ width: number; height: number }> {
  return dialog().evaluate(async (el) => {
    await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined)))
    const box = el as HTMLElement
    return { width: box.offsetWidth, height: box.offsetHeight }
  })
}

test.describe('Command buttons v1 on a tab on this computer: the row, the dialog, the partner (beta.36, PR 2)', () => {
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
    await size(1600, 1000)
    const prompt = page().getByRole('dialog', { name: /Resume previous sessions/i })
    await expect(prompt).toBeVisible({ timeout: 30_000 })
    await prompt.getByRole('button', { name: 'Resume' }).click()
    await expect(page().locator(`[data-terminal-session="${TAB}"] .xterm`)).toHaveCount(1, { timeout: 45_000 })
    await expect(row()).toBeVisible({ timeout: 30_000 })
    for (const b of BUTTONS) await expect(chip(b.id)).toBeVisible({ timeout: 15_000 })
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
  })

  test('the row: four buttons, one Partner terminal mark, no This computer mark and no hover; the Partner tool at rest', async () => {
    for (const [w, h] of [[1600, 1000], [1280, 720]] as const) {
      await size(w, h)
      await rest()
      const kinds = await row().locator('[data-testid="command-chip"]').evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-command-id'), kind: e.getAttribute('data-kind'), title: e.getAttribute('title') })))
      record(`row-${w}`, kinds)
      for (const b of BUTTONS) expect(kinds.find((k) => k.id === b.id)?.kind, b.label).toBe(b.kind)
      // A tab on this computer: no hover on any button, no This computer mark.
      for (const k of kinds) expect(k.title, String(k.id)).toBeNull()
      await expect(row().locator('[data-testid="command-here-mark"]')).toHaveCount(0)
      // One shell mark, Partner terminal, before the Commands.
      const mark = row().locator('[data-ux-id="cb-shell-mark-global"]')
      await expect(mark).toHaveCount(1)
      await expect(mark).toHaveAttribute('aria-label', 'Partner terminal')
      await expect(row()).not.toContainText(/this PC/i)
      await row().screenshot({ path: path.join(OUT, `command-row-${w}.png`) })
    }
    await expect(tool()).not.toHaveAttribute('data-on', '')
    await expect(tool()).toHaveAttribute('title', 'Partner terminal')
    await tool().screenshot({ path: path.join(OUT, 'partner-tool-rest.png') })

    // 2.1.3-beta.37 (lane CBC): the bar's Compact view, laid out by the real
    // stylesheet. On: Announce and every button one square of the same size,
    // the name gone from the chip but its hover and its accessible name, and
    // the choice written to the bar's file; off: every box as it was before.
    await test.step('Compact view: from the bar menu, every button a square the size of Announce, named by its hover, its corner marks inside it; off again, the row is as it was', async () => {
      const barFile = path.join(ctx!.dataDir, 'resources', 'CONFIG', 'command-bar-ui.json')
      const readBar = (): Record<string, unknown> => { try { return JSON.parse(fs.readFileSync(barFile, 'utf8')) } catch { return {} } }
      const boxes = () => row().locator('[data-testid="command-announce"], [data-testid="command-chip"]').evaluateAll((els) => els.map((e) => {
        const r = e.getBoundingClientRect()
        return { id: e.getAttribute('data-command-id') ?? 'announce', width: r.width, height: r.height, title: e.getAttribute('title'), name: e.getAttribute('aria-label'), label: e.querySelector('[data-testid="command-chip-label"]')?.textContent ?? null }
      }))
      /** A corner mark and the symbol, each as a box with the chip's own top left as its origin. */
      const insideChip = (id: string, mark: string) => chip(id).evaluate((el, m) => {
        const c = el.getBoundingClientRect()
        const at = (r: DOMRect) => ({ left: r.left - c.left, top: r.top - c.top, right: r.right - c.left, bottom: r.bottom - c.top })
        const k = el.querySelector(`[data-testid="${m}"]`)
        const symbol = el.firstElementChild
        return { chip: { width: c.width, height: c.height }, mark: k ? at(k.getBoundingClientRect()) : null, symbol: symbol ? at(symbol.getBoundingClientRect()) : null }
      }, mark)
      const toggle = async () => {
        const at = await row().boundingBox()
        expect(at, 'the command row').not.toBeNull()
        await page().mouse.click(at!.x + at!.width - 8, at!.y + at!.height / 2, { button: 'right' })
        const item = page().locator('[data-testid="bar-compact"]')
        await expect(item).toBeVisible({ timeout: 5_000 })
        await item.click()
        await expect(page().locator('[data-testid="bar-menu"]')).toHaveCount(0)
      }

      await size(1280, 720)
      await rest()
      const before = await boxes()
      record('compact-off-before', before)
      expect(before).toHaveLength(BUTTONS.length + 1)

      await toggle()
      await expect(row()).toHaveAttribute('data-compact', '')
      await expect.poll(() => readBar().compact, { timeout: 10_000 }).toBe(true)
      for (const [w, h] of [[1600, 1000], [1280, 720]] as const) {
        await size(w, h)
        await rest()
        const on = await boxes()
        record(`compact-on-${w}`, on)
        const announce = on.find((b) => b.id === 'announce')!
        expect(announce.width).toBe(announce.height)
        for (const b of on) {
          expect(b.width, b.id).toBe(announce.width)
          expect(b.height, b.id).toBe(announce.height)
        }
        for (const btn of BUTTONS) {
          const b = on.find((x) => x.id === btn.id)!
          expect(b.label, btn.id).toBeNull()
          expect(b.name, btn.id).toBe(btn.label)
          // The hover is the name, and after it what the all mark says on a button that sends to every open session.
          expect(b.title, btn.id).toBe(btn.broadcast ? `${btn.label} \u00B7 ${ALL_SESSIONS}` : btn.label)
        }
        // The corner marks, in the built app's stylesheet: each inside its 28 by 28 square, no larger than 9 px,
        // in the corner it is named for. How far each reaches into the symbol is recorded, not judged: the shot is the reference.
        for (const [id, mark, side] of [['cbe2ereview', 'command-corner-all', 'left'], ['cbe2etest', 'command-corner-secret', 'right']] as const) {
          const k = await insideChip(id, mark)
          expect(k.mark, `${id}: its ${mark}`).not.toBeNull()
          expect(k.symbol, `${id}: its symbol`).not.toBeNull()
          const m = k.mark!
          const s = k.symbol!
          const slack = 0.5
          expect(m.left, `${id} ${mark} left`).toBeGreaterThanOrEqual(-slack)
          expect(m.top, `${id} ${mark} top`).toBeGreaterThanOrEqual(-slack)
          expect(m.right, `${id} ${mark} right`).toBeLessThanOrEqual(k.chip.width + slack)
          expect(m.bottom, `${id} ${mark} bottom`).toBeLessThanOrEqual(k.chip.height + slack)
          expect(m.right - m.left, `${id} ${mark} width`).toBeLessThanOrEqual(9)
          expect(m.bottom - m.top, `${id} ${mark} height`).toBeLessThanOrEqual(9)
          expect(m.bottom, `${id} ${mark} in the top half`).toBeLessThanOrEqual(k.chip.height / 2 + slack)
          if (side === 'left') expect(m.right, `${id} ${mark} in the left half`).toBeLessThanOrEqual(k.chip.width / 2 + slack)
          else expect(m.left, `${id} ${mark} in the right half`).toBeGreaterThanOrEqual(k.chip.width / 2 - slack)
          const overlap = { x: Math.max(0, Math.min(m.right, s.right) - Math.max(m.left, s.left)), y: Math.max(0, Math.min(m.bottom, s.bottom) - Math.max(m.top, s.top)) }
          record(`compact-corner-${id}-${w}`, { ...k, overlap })
        }
        await row().screenshot({ path: path.join(OUT, `command-row-compact-${w}.png`) })
      }

      await toggle()
      await expect(row()).not.toHaveAttribute('data-compact', '')
      await expect.poll(() => 'compact' in readBar(), { timeout: 10_000 }).toBe(false)
      await rest()
      const after = await boxes()
      record('compact-off-after', after)
      expect(after).toEqual(before)
    })
  })

  test('the dialog: the first New button on Prompt with no Where it runs; Command pressed and kept, the next on Command; More closed then open, Shows in whole; Selected configs and its tick list; the list of secrets', async () => {
    const barFile = path.join(ctx!.dataDir, 'resources', 'CONFIG', 'command-bar-ui.json')
    const readBar = (): Record<string, unknown> => { try { return JSON.parse(fs.readFileSync(barFile, 'utf8')) } catch { return {} } }
    for (const [w, h] of [[1600, 1000], [1280, 720]] as const) {
      await size(w, h)
      if (w === 1280) {
        // The pick at 1600 was kept, so the next New button opens on it.
        record('dialog-last-kind', readBar().lastButtonKind)
        expect(readBar().lastButtonKind).toBe('shell')
      }
      await page().locator('[data-testid="command-add-button"]').click()
      await expect(dialog()).toBeVisible({ timeout: 10_000 })
      await expect(page().locator('[data-testid="command-dialog-title"]')).toContainText('New button')
      if (w === 1600) {
        // Never picked: Prompt, aimed at the agent, so no Where it runs.
        expect('lastButtonKind' in readBar()).toBe(false)
        await expect(page().locator('[data-testid="command-kind-prompt"]')).toHaveAttribute('aria-checked', 'true')
        await expect(page().locator('[data-testid="command-field-runs"]')).toHaveCount(0)
        await rest()
        await dialog().screenshot({ path: path.join(OUT, 'command-dialog-prompt-1600.png') })
        await page().locator('[data-testid="command-kind-shell"]').click()
        await expect.poll(() => readBar().lastButtonKind, { timeout: 10_000 }).toBe('shell')
      }
      await expect(page().locator('[data-testid="command-kind-shell"]')).toHaveAttribute('aria-checked', 'true')
      await expect(page().locator('[data-testid="command-preview"] [data-testid="command-chip"]')).toHaveCount(1)
      await page().locator('[data-testid="command-label"]').fill('Lint')
      await page().locator('[data-testid="command-text"]').fill('npm run lint')
      await expect(page().locator('[data-testid="command-preview"]')).toContainText('Lint')
      // A tab on this computer: Where it runs has This computer.
      const where = await page().locator('[data-testid="command-field-runs"]').innerText()
      record(`dialog-where-${w}`, where)
      expect(where).toContain('This computer')
      await expect(page().locator('[data-testid="command-more"]')).toHaveAttribute('aria-expanded', 'false')
      const box = await settled()
      const view = await page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
      record(`dialog-box-${w}`, { box, view })
      expect(box.width).toBe(440)
      expect(box.height).toBeLessThanOrEqual(view.height - 32)
      await rest()
      await dialog().screenshot({ path: path.join(OUT, `command-dialog-${w}.png`) })
      if (w === 1280) {
        await page().locator('[data-testid="command-more"]').click()
        await expect(page().locator('[data-testid="command-more"]')).toHaveAttribute('aria-expanded', 'true')
        const after = await settled()
        record('dialog-more-box', after)
        expect(after.height).toBeLessThanOrEqual(view.height - 32)
        // The three halves of Shows in read whole: the switch grows to its
        // words, on the line under the row's name, inside the dialog.
        const halves = await page().locator('[data-testid="command-scope-global"], [data-testid="command-scope-config"], [data-testid="command-scope-selected"]')
          .evaluateAll((els) => els.map((e) => ({ text: e.textContent, scroll: e.scrollWidth, client: e.clientWidth })))
        record('dialog-shows-in-halves', halves)
        expect(halves.map((x) => x.text)).toEqual(['All configs', 'This config only', 'Selected configs'])
        for (const half of halves) expect(half.scroll, half.text ?? '').toBeLessThanOrEqual(half.client)
        const fit = await page().locator('[data-testid="command-scope"]').evaluate((sw) => {
          const name = sw.closest('[data-testid="command-field-scope"]')!.querySelector('.cb-mrow-n')!.getBoundingClientRect()
          const box = sw.getBoundingClientRect()
          const dlg = sw.closest('[data-ux-id="cb-dialog"]')!.getBoundingClientRect()
          return { under: box.top >= name.bottom - 0.5, left: box.left - dlg.left, right: dlg.right - box.right }
        })
        record('dialog-shows-in-fit', fit)
        expect(fit.under).toBe(true)
        expect(fit.left).toBeGreaterThanOrEqual(0)
        expect(fit.right).toBeGreaterThanOrEqual(0)
        await rest()
        await dialog().screenshot({ path: path.join(OUT, 'command-dialog-more.png') })
        // Selected configs: the tick list of the saved configs opens under
        // the row; on a tab with no config nothing is ticked, so Save is off.
        await page().locator('[data-testid="command-scope-selected"]').click()
        await expect(page().locator('[data-testid="command-scope"]')).toHaveAttribute('data-v', 'selected')
        const list = page().locator('[data-testid="command-configs"]')
        await expect(list).toBeVisible()
        const rows = await list.locator('[data-testid="command-config"]').evaluateAll((els) => els.map((e) => {
          const n = e.querySelector('.cb-cfg-n') as HTMLElement
          return { id: e.getAttribute('data-config-id'), text: n.textContent, scroll: n.scrollWidth, client: n.clientWidth, ticked: (e.querySelector('input') as HTMLInputElement).checked }
        }))
        record('dialog-configs-rows', rows)
        expect(rows.map((x) => [x.id, x.text, x.ticked])).toEqual(CONFIGS.map((c) => [c.id, c.label, false]))
        for (const r of rows) expect(r.scroll, r.text ?? '').toBeLessThanOrEqual(r.client)
        await expect(page().locator('[data-testid="command-configs-none"]')).toHaveText('Pick a config')
        await expect(page().locator('[data-testid="command-submit"]')).toBeDisabled()
        await list.locator(`[data-config-id="${CONFIGS[1].id}"] input`).check()
        await expect(page().locator('[data-testid="command-configs-none"]')).toHaveCount(0)
        await expect(page().locator('[data-testid="command-submit"]')).toBeEnabled()
        const withList = await settled()
        record('dialog-configs-box', withList)
        expect(withList.width).toBe(440)
        await rest()
        await dialog().screenshot({ path: path.join(OUT, 'command-dialog-configs.png') })
        // The list of secrets (2.1.3-beta.38): a named token in the text,
        // Secret on, Add names the new secret after it; the unnamed one is
        // removed and a value typed.
        await page().locator('[data-testid="command-text"]').fill('npm run lint -- --token {secret:API}')
        await page().locator('[data-testid="command-secret-toggle"]').check()
        await expect(page().locator('[data-testid="command-secret-value"]')).toBeVisible()
        await page().locator('[data-testid="command-secret-add"]').click()
        await page().locator('[data-testid="command-secret-remove"]').click()
        await expect(page().locator('[data-testid="command-secret-value"]')).toHaveCount(0)
        const secretRow = page().locator('[data-testid="command-secret-row"]')
        await expect(secretRow).toHaveCount(1)
        await expect(secretRow.locator('[data-testid="command-secret-name"]')).toHaveValue('API')
        await secretRow.locator('[data-testid="command-secret-named-value"]').fill('made-up-e2e-value')
        await expect(secretRow.locator('[data-testid="command-secret-named-next"]')).toHaveText('Next shell start')
        await expect(secretRow.locator('[data-testid="command-secret-named-token-missing"]')).toHaveCount(0)
        const line = await page().locator('[data-testid="command-preview-line-text"]').innerText()
        record('dialog-secrets-line', line)
        expect(line).toContain('CCC_CMD_SECRET_')
        expect(line).not.toContain('made-up-e2e-value')
        const inside = await secretRow.evaluate((r) => {
          const dlg = r.closest('[data-ux-id="cb-dialog"]')!.getBoundingClientRect()
          return Array.from(r.querySelectorAll('input, button')).map((el) => {
            const b = el.getBoundingClientRect()
            return { id: el.getAttribute('data-testid'), left: b.left - dlg.left, right: dlg.right - b.right, width: b.width }
          })
        })
        record('dialog-secrets-row', inside)
        for (const part of inside) {
          expect(part.left, part.id ?? '').toBeGreaterThanOrEqual(0)
          expect(part.right, part.id ?? '').toBeGreaterThanOrEqual(0)
          expect(part.width, part.id ?? '').toBeGreaterThan(0)
        }
        await expect(page().locator('[data-testid="command-secret-add"]')).toBeEnabled()
        await expect(page().locator('[data-testid="command-submit"]')).toBeEnabled()
        await secretRow.scrollIntoViewIfNeeded()
        await rest()
        await dialog().screenshot({ path: path.join(OUT, 'command-dialog-secrets.png') })
      }
      // Escape closes it, nothing made.
      await page().keyboard.press('Escape')
      await expect(dialog()).toHaveCount(0)
      await expect(row().locator('[data-testid="command-chip"]')).toHaveCount(BUTTONS.length)
    }
  })

  test('the partner of a tab on this computer: one place, This computer, its folder and Back; the Partner tool green', async () => {
    await size(1600, 1000)
    await tool().click()
    const partner = `${TAB}-partner`
    await expect(page().locator(`[data-terminal-session="${partner}"][data-terminal-active]`)).toHaveCount(1, { timeout: 15_000 })
    const head = page().locator('[data-testid="partner-header"]:visible')
    await expect(head).toHaveCount(1)
    await expect(head.locator('[data-testid="partner-switch-this-computer"]')).toHaveCount(1)
    await expect(head.locator('[data-testid="partner-switch-machine"]')).toHaveCount(0)
    await expect(head.locator('[data-testid="partner-folder"]')).not.toHaveText('', { timeout: 10_000 })
    await expect(tool()).toHaveAttribute('data-on', '')
    record('partner-header', { text: await head.innerText(), folder: await head.locator('[data-testid="partner-folder"]').innerText() })
    await rest()
    await head.screenshot({ path: path.join(OUT, 'partner-header-this-computer.png') })
    await tool().screenshot({ path: path.join(OUT, 'partner-tool-in-view-this-computer.png') })
    await head.locator('[data-testid="partner-back"]').click()
    await expect(page().locator(`[data-terminal-session="${TAB}"][data-terminal-active]`)).toHaveCount(1, { timeout: 10_000 })
  })

  // 2.1.3-beta.38 (the button dialog merge check, MINOR): the notes list says
  // where its notes show ONCE per group, over its rows, not as a tag on each
  // row, which left a label about 4 characters in the 330 px popover. A
  // 14-character label reads whole under its group's words, measured as
  // Shows in's halves are. The note is written into the notes index (the
  // list reads only the index, no content) and taken out again after.
  test('the notes list: a 14-character note label drawn whole under its All configs group, no tag on the row', async () => {
    const NOTE_LABEL = 'Release checks'
    expect(NOTE_LABEL).toHaveLength(14)
    const index = path.join(ctx!.dataDir, 'resources', 'secret_notes', 'index.json')
    fs.mkdirSync(path.dirname(index), { recursive: true })
    fs.writeFileSync(index, JSON.stringify([{ id: 'cbe2enote', label: NOTE_LABEL, color: '#89B4FA', createdAt: Date.now() }], null, 2))
    try {
      await size(1280, 720)
      await page().locator('[data-testid="notes-tool"]').click()
      const pop = page().locator('[data-testid="notes-popover"]')
      await expect(pop).toBeVisible({ timeout: 10_000 })
      await expect(pop.locator('[data-testid="notes-row"][data-note-id="cbe2enote"]')).toHaveCount(1, { timeout: 10_000 })
      const drawn = await pop.locator('[data-testid="notes-group"]').evaluateAll((els) => els.map((g) => {
        const words = g.querySelector('[data-testid="notes-group-label"]') as HTMLElement | null
        const name = g.querySelector('[data-testid="notes-row-label"]') as HTMLElement | null
        return {
          scope: g.getAttribute('data-scope'),
          group: words?.textContent ?? null, groupScroll: words?.scrollWidth ?? -1, groupClient: words?.clientWidth ?? -1,
          label: name?.textContent ?? null, scroll: name?.scrollWidth ?? -1, client: name?.clientWidth ?? -1,
        }
      }))
      record('notes-list-groups', drawn)
      expect(drawn).toHaveLength(1)
      expect(drawn[0]).toMatchObject({ scope: 'global', group: 'All configs', label: NOTE_LABEL })
      expect(drawn[0].client, 'the note label is laid out').toBeGreaterThan(0)
      expect(drawn[0].scroll, 'the note label reads whole').toBeLessThanOrEqual(drawn[0].client)
      expect(drawn[0].groupScroll, 'the group words read whole').toBeLessThanOrEqual(drawn[0].groupClient)
      await expect(pop.locator('[data-testid="notes-row-scope"]')).toHaveCount(0)
      await rest()
      await pop.screenshot({ path: path.join(OUT, 'notes-list-1280.png') })
      await page().keyboard.press('Escape')
      await expect(pop).toHaveCount(0)
    } finally {
      fs.rmSync(index, { force: true })
    }
  })
})
