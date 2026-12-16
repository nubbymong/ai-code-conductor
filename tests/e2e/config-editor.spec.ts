/**
 * 2.1.3-beta.39 (the config editor, PR 1): the New config editor shot in the
 * built app with its real stylesheet, dark, beside the approved Config editor
 * v1 mockup (canvas 9267871ba2d3aa2d20ae0163, approved with no notes), and
 * driven as a user drives it. Each shot is asserted on what it must show
 * before it is taken:
 *
 * - config-editor-new-1600.png: New config at 1600 by 1000: the head (title,
 *   identity chip, the three harness tabs), Name beside the ten colour dots,
 *   the Machine tray (This computer and the one added machine, Add machine on
 *   its label row, no text field anywhere in it), Folder with Browse, Model
 *   beside Effort, the More line shut, and a footer of Cancel and Create.
 * - the harness tabs: each tab draws the rows its harness has and none other
 *   (Claude Code: Model and Effort; Terminal: neither; Codex, seeded on: its
 *   rows, offered on This computer and on a machine in both orders; the held
 *   tab is codex-settings-section.spec.ts's).
 * - the groups shut: each group's line says what is set in it, the Quick
 *   Start pin and Multi spawn count, the arguments counted, the command that
 *   runs after connecting, the SSH password held.
 * - an edit of a config on a machine: the machine is picked on opening, and
 *   a Save with nothing changed leaves the config's target and fields as
 *   stored.
 * - config-editor-more-1280.png: at 1280 by 720 the dialog stays inside the
 *   window, its body scrolls inside it, and Save is in view.
 * - a Terminal config on This computer: a secret argument typed in the
 *   Secrets group is saved (the row says Saved when it is opened again), the
 *   config file holds the flag and never the value, and the launched shell
 *   got the value as a real argument.
 * - Organise: shut until pressed, then a Group and a Section to pick.
 * - a config made by picking the machine (no host is typed): the saved
 *   target is the machine's.
 * - a container is a row under its machine (CFG39 PR 2), drawn once: the
 *   seven rows the editor had for it are gone; a pick of it saves its name
 *   and nothing else, and a config that stored its container as a Runtime
 *   opens on that row and saves unchanged.
 *
 * The machine is a made-up record (Build box at builder@build-box), written
 * to the isolated app's data folder; it is never reached, so its row says
 * what its last check said. The remote config is made last: Create starts it.
 *
 * The shots and config-editor-readings.json go to CONFIG_EDITOR_E2E_OUT
 * (default test-results/config-editor); each reading is printed as one
 * `[config-editor]` line.
 *
 * It runs on CI as a step of the dispatched Snap e2e job (ci.yml, the Windows
 * runner); no pull request or push runs it.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { editorOf, editorSave, fillEditorFolder, fillEditorName, openEditorGroup, openEditorMore, openNewConfigEditor, pickEditorHarness, saveEditor } from './helpers/config-editor'

const OUT = process.env.CONFIG_EDITOR_E2E_OUT ?? path.resolve(__dirname, '../../test-results/config-editor')

/** The one added machine: made up, never reached. */
const MACHINE = { did: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', host: 'build-box', user: 'builder', port: 22, name: 'Build box' } as const
const MAPS = { id: 'cfged2emaps', label: 'Maps' }
const REMOTE = { id: 'cfged2eremote', label: 'Build box app' }
/** A config saved before containers moved under machines: its container is a Runtime of its own. */
const LEGACY = { id: 'cfged2elegacy', label: 'Build box legacy' }
const BOX = 'maps-dev'
const SEVEN_ROWS = ['container-runs', 'container-engine', 'container-name', 'container-mode', 'container-directory', 'container-shell', 'container-sudo']
const MADE_REMOTE = 'Made on Build box'

let ctx: IsolatedApp | undefined
let probeDirToClean: string | undefined
const readings: Record<string, unknown> = {}

function record(key: string, value: unknown): void {
  readings[key] = value
  console.log(`[config-editor] ${key} ${JSON.stringify(value)}`)
  fs.mkdirSync(OUT, { recursive: true })
  fs.writeFileSync(path.join(OUT, 'config-editor-readings.json'), JSON.stringify(readings, null, 2))
}

/** The machine record, two saved configs (one on This computer with set values, one on the machine), and the multi spawn page marked as offered. */
function seed(dataDir: string): void {
  const work = path.join(dataDir, 'work')
  fs.mkdirSync(work, { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'remote-machines.json'), JSON.stringify({
    v: 1,
    installId: 'ffffffffffffffffffffffffffffffff',
    machines: [{
      did: MACHINE.did, host: MACHINE.host, port: MACHINE.port, user: MACHINE.user, label: MACHINE.name, addedAt: 1765000000000,
      os: 'Linux', arch: 'x86_64', home: '/home/builder', shell: '/bin/bash', shellIsSh: true,
      claudePath: '/home/builder/.local/bin/claude', path: '/home/builder/.local/bin:/usr/bin:/bin', lang: null,
      helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: 'a'.repeat(64), folder: '0.1.0-aaaaaaaaaaaa' },
      check: { at: 1765000000000, ok: true },
      logind: { kill: 'no', exclude: '', linger: 'no' },
      containers: [{ name: BOX, engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 1765000000000 }],
    }],
  }, null, 2))
  const config = path.join(dataDir, 'resources', 'CONFIG')
  fs.mkdirSync(config, { recursive: true })
  const configs = [
    {
      id: MAPS.id, label: MAPS.label, workingDirectory: work, color: '', identityColorKey: 'indigo', sessionType: 'local', provider: 'claude',
      claudeOptions: { extraArgs: '--verbose --add-dir=docs' }, allowMultiSpawn: true, multiSpawnCount: 3, pinned: true,
    },
    {
      id: REMOTE.id, label: REMOTE.label, workingDirectory: '~/app', color: '', identityColorKey: 'pink', sessionType: 'ssh', provider: 'claude', machineName: MACHINE.name,
      sshConfig: { host: MACHINE.host, port: MACHINE.port, username: MACHINE.user, remotePath: '~/app', postCommand: 'source env.sh', hasPassword: true },
    },
    {
      id: LEGACY.id, label: LEGACY.label, workingDirectory: '/work', color: '', identityColorKey: 'teal', sessionType: 'ssh', provider: 'claude', machineName: MACHINE.name,
      sshConfig: {
        host: MACHINE.host, port: MACHINE.port, username: MACHINE.user, remotePath: '/work', hasPassword: false,
        runtime: { type: 'container', engine: 'docker', container: BOX, mode: 'exec', sudo: false, containerDir: '/srv/box', shell: 'bash' },
      },
    },
  ]
  fs.writeFileSync(path.join(config, 'configs.json'), JSON.stringify(configs, null, 2))
  // The Allow Multi Spawn page is shown once over the whole app when a start
  // finds saved configs; marked as offered, as command-buttons.spec.ts does.
  // Codex on and answered, and Hello Codex already seen (its one-time takeover
  // would cover the window), as codex-session-creation.spec.ts seeds it: the
  // editor holds the Codex tab while Codex is not set up, whatever the machine.
  // The held tab is checked in codex-settings-section.spec.ts.
  const settingsFile = path.join(config, 'settings.json')
  const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, codexEnabled: true, codexAnswered: true }, null, 2))
  const metaFile = path.join(config, 'app-meta.json')
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, multiSpawnIntroVersion: meta.setupVersion, helloCodexSeenVersion: meta.setupVersion ?? 'seen' }, null, 2))
}

const page = (): Page => {
  if (!ctx) throw new Error('the app did not start')
  return ctx.page
}
const configsFile = (): string => path.join(ctx!.dataDir, 'resources', 'CONFIG', 'configs.json')
/** The saved configs, or none while the file is not written or is caught mid-write. */
function savedConfigs(): Array<Record<string, any>> {
  try { return JSON.parse(fs.readFileSync(configsFile(), 'utf8')) as Array<Record<string, any>> } catch { return [] }
}
const savedBy = (label: string): Record<string, any> | null => savedConfigs().find((c) => c.label === label) ?? null
const uxIds = (): Promise<string[]> => page().locator('[data-ux-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-ux-id') ?? ''))
const hasUx = (id: string): Locator => page().locator(`[data-ux-id="${id}"]`)

/** The window at this size on the primary display, shown; what was drawn is recorded. */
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

/** The editor once its opening motion has ended. */
async function settled(): Promise<{ width: number; height: number }> {
  return page().locator('.ce-dlg').evaluate(async (el) => {
    await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined)))
    const box = el as HTMLElement
    return { width: box.offsetWidth, height: box.offsetHeight }
  })
}

/** Cancel an editor left open by the test before. */
async function closeEditor(): Promise<void> {
  const cancel = page().locator('[data-testid="config-editor-cancel"]')
  if (await cancel.isVisible().catch(() => false)) {
    await cancel.click()
    await expect(editorOf(page())).toHaveCount(0)
  }
}

/** A saved config's row menu, then Edit: the editor on that config. */
async function editConfig(label: string): Promise<void> {
  await closeEditor()
  await page().locator('[data-testid="panel-tab-saved"]').click()
  const row = page().locator('[data-testid="config-row"]').filter({ hasText: label }).first()
  await expect(row, `no saved config row for ${label}`).toBeVisible({ timeout: 15_000 })
  await row.click({ button: 'right' })
  await page().locator('[data-testid="ctx-edit"]').click()
  await expect(editorOf(page()), `the editor of ${label} did not open`).toBeVisible({ timeout: 10_000 })
  await expect(page().locator('[data-testid="config-editor-title"]')).toHaveText('Edit config')
}

/** What a group's line says while it is shut. */
const lineOf = (group: string): Promise<string> => page().locator(`[data-ux-id="group-${group}"] .ce-gs`).innerText()

test.describe('The config editor (beta.39, PR 1)', () => {
  test.describe.configure({ mode: 'serial' })
  test.skip(process.platform !== 'win32', 'the dispatched Snap e2e job runs it on the Windows runner')

  test.beforeAll(async () => {
    test.setTimeout(150_000)
    fs.mkdirSync(OUT, { recursive: true })
    ctx = await launchIsolatedApp({ seedExtra: seed })
    await size(1600, 1000)
    await expect(page().locator('[data-testid="panel-tab-saved"]')).toBeVisible({ timeout: 30_000 })
  })

  test.afterAll(async () => {
    await closeIsolatedApp(ctx)
    if (probeDirToClean) {
      try {
        fs.rmSync(probeDirToClean, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
      } catch (err) {
        console.warn(`[config-editor] failed to remove probe dir ${probeDirToClean}: ${(err as Error).message}`)
      }
    }
  })

  test('New config at 1600 by 1000: the head, the top section and the footer, with no text field in the Machine tray', async () => {
    await size(1600, 1000)
    await openNewConfigEditor(page(), 30_000)
    const ids = await uxIds()
    record('new-config-ids', ids)
    for (const id of ['dialog', 'header', 'harness', 'field-name', 'field-colour', 'field-machine', 'btn-add-machine', 'field-folder', 'btn-browse', 'field-model', 'field-effort', 'more', 'footer', 'btn-cancel', 'btn-save']) {
      expect(ids, `the editor draws ${id}`).toContain(id)
    }
    // A new config has no Duplicate or Delete; More is shut; the colour dots are the ten identity colours.
    expect(ids).not.toContain('btn-duplicate')
    expect(ids).not.toContain('btn-delete')
    await expect(page().locator('[data-testid="config-editor-more"]')).toHaveAttribute('aria-expanded', 'false')
    expect(ids.filter((id) => id.startsWith('colour-'))).toHaveLength(10)
    // The tray: This computer, the added machine; Add machine on the label row; no field to type a host into.
    await expect(hasUx('machine-this')).toHaveAttribute('aria-checked', 'true')
    await expect(hasUx(`machine-${MACHINE.did}`)).toContainText(`${MACHINE.user}@${MACHINE.host} · ${MACHINE.port}`)
    await expect(page().locator('[data-ux-id="field-machine"] input')).toHaveCount(0)
    await expect(page().locator('input[placeholder="192.168.1.100"]')).toHaveCount(0)
    await expect(page().locator('[data-testid="config-editor-submit"]')).toHaveText('Create')
    record('new-config-size', await settled())
    // With More shut the form fits the window with room to spare: its body has nothing to scroll (the shut More line hangs 4px below the form, which the form pads). A pixel of tolerance is for rounding, not for the 4px the first build drew.
    const overflow = await page().evaluate(() => {
      const body = document.querySelector('.ce-body') as HTMLElement
      return { scrollHeight: body.scrollHeight, clientHeight: body.clientHeight }
    })
    record('new-config-body-overflow', overflow)
    expect(overflow.scrollHeight, 'the shut form has nothing to scroll').toBeLessThanOrEqual(overflow.clientHeight + 1)
    await rest()
    await page().screenshot({ path: path.join(OUT, 'config-editor-new-1600.png') })
    // Leaving the empty Name says Name needed and Folder needed; they are said out of the flow, so the centred dialog does not move
    // under the click that left the field (a press on the Codex tab, the paste specs' first step).
    const tab = page().locator('[data-testid="config-editor-tab-codex"]')
    const before = await tab.boundingBox()
    await page().locator('#config-editor-name').focus()
    await page().locator('#config-editor-folder').focus()
    await expect(hasUx('state-field-name')).toHaveText(/Name needed/)
    await expect(hasUx('state-field-folder')).toHaveText(/Folder needed/)
    const after = await tab.boundingBox()
    record('new-config-tab-moved', { before, after })
    expect(after?.y, 'the Codex tab did not move when the empty Name was left').toBeCloseTo(before?.y ?? -1, 0)
    expect(after?.height).toBeCloseTo(before?.height ?? -1, 0)
    await closeEditor()
  })

  test('each harness tab draws the rows its harness has: Claude Code, Terminal, Codex', async () => {
    await openNewConfigEditor(page(), 30_000)
    // Claude Code on This computer: Model and Effort, Index logs, no Account row (it arrives with Claude Code accounts), no Terminal rows.
    await pickEditorHarness(page(), 'claude')
    let ids = await uxIds()
    expect(ids).toEqual(expect.arrayContaining(['field-model', 'field-effort', 'group-permissions', 'group-startup', 'group-session', 'group-organise']))
    // A group with no row for this harness and this machine is not drawn: nothing on This computer holds a Claude Code secret.
    expect(ids).not.toContain('group-secrets')
    expect(ids).not.toContain('field-account')
    await openEditorGroup(page(), 'session')
    await expect(hasUx('session-logs')).toBeVisible()
    await expect(hasUx('session-persistent')).toHaveCount(0)
    await expect(hasUx('secret-arg')).toHaveCount(0)

    // Terminal: no Model, no Effort, no Account; its Command and its secret argument.
    await pickEditorHarness(page(), 'terminal')
    ids = await uxIds()
    expect(ids).not.toContain('field-model')
    expect(ids).not.toContain('field-effort')
    expect(ids).not.toContain('field-account')
    await openEditorGroup(page(), 'startup')
    await expect(hasUx('startup-command')).toBeVisible()
    await openEditorGroup(page(), 'secrets')
    await expect(hasUx('secret-arg')).toBeVisible()
    await expect(hasUx('session-logs')).toHaveCount(0)

    // Codex (the seed turns it on): offered on This computer and on a machine, in both orders, with its own rows.
    const codex = page().locator('[data-testid="config-editor-tab-codex"]')
    await expect(codex, 'Codex is not on in this app: the seed turns it on (codexEnabled with codexAnswered)').toBeEnabled()
    await pickEditorHarness(page(), 'codex')
    await expect(codex).toHaveAttribute('aria-checked', 'true')
    ids = await uxIds()
    expect(ids).toEqual(expect.arrayContaining(['field-account', 'field-model', 'field-effort']))
    await hasUx(`machine-${MACHINE.did}`).click()
    await expect(codex, 'Codex stays offered on a machine').toBeEnabled()
    await expect(codex).toHaveAttribute('aria-checked', 'true')
    await pickEditorHarness(page(), 'claude')
    await hasUx('machine-this').click()
    await expect(codex, 'Codex is offered again on This computer').toBeEnabled()
    record('codex-tab', 'offered on This computer and on a machine')
    await closeEditor()
  })

  test('Organise is a real group: shut until pressed, then a Group and a Section to pick', async () => {
    await openNewConfigEditor(page(), 30_000)
    await pickEditorHarness(page(), 'claude')
    await openEditorMore(page())
    const organise = hasUx('group-organise')
    expect(await organise.evaluate((el) => (el as HTMLDetailsElement).open), 'Organise opens shut').toBe(false)
    await expect(hasUx('organise-group')).toBeHidden()
    await openEditorGroup(page(), 'organise')
    await expect(hasUx('organise-group')).toBeVisible()
    await expect(hasUx('organise-section')).toBeVisible()
    await closeEditor()
  })

  test('the groups, shut: each line says what is set; an edit of a config on a machine picks the machine and a Save changes nothing', async () => {
    await editConfig(MAPS.label)
    await openEditorMore(page())
    // A Claude Code config on This computer has no secret to keep: its Secrets group is not drawn.
    await expect(hasUx('group-secrets')).toHaveCount(0)
    const lines = { permissions: await lineOf('permissions'), startup: await lineOf('startup'), session: await lineOf('session'), organise: await lineOf('organise') }
    record('maps-group-lines', lines)
    expect(lines.permissions.length).toBeGreaterThan(0)
    expect(lines.startup).toBe('2 arguments')
    expect(lines.session).toBe('Multi spawn ×3 · logs indexed · Quick Start pin')
    expect(lines.organise).toBe('None')
    await closeEditor()

    await editConfig(REMOTE.label)
    await expect(hasUx(`machine-${MACHINE.did}`)).toHaveAttribute('aria-checked', 'true')
    await expect(hasUx('machine-this')).toHaveAttribute('aria-checked', 'false')
    await openEditorMore(page())
    const remote = { secrets: await lineOf('secrets'), startup: await lineOf('startup'), session: await lineOf('session') }
    record('remote-group-lines', remote)
    expect(remote.secrets).toBe('SSH password')
    expect(remote.startup).toBe('after connecting: source env.sh')
    // Persistent is the default on a machine, so a config with nothing else set says Default (it says Persistent off only when it is off).
    expect(remote.session).toBe('Default')
    // A Save with nothing changed: the stored target and fields stay as they were.
    const before = savedBy(REMOTE.label)
    await saveEditor(page())
    await expect.poll(() => savedBy(REMOTE.label)?.sshConfig?.host, { timeout: 15_000 }).toBe(MACHINE.host)
    const after = savedBy(REMOTE.label)!
    expect(after.sshConfig).toMatchObject({ host: MACHINE.host, port: MACHINE.port, username: MACHINE.user, remotePath: '~/app', postCommand: 'source env.sh', hasPassword: true })
    expect(after.machineName).toBe(MACHINE.name)
    expect(after.sessionType).toBe('ssh')
    record('remote-saved', { before: before?.sshConfig, after: after.sshConfig })

    // A config that stored its container as a Runtime opens with that container's row picked, and a Save changes nothing.
    await editConfig(LEGACY.label)
    const boxRow = hasUx(`machine-container-${MACHINE.did}-${BOX}`)
    await expect(boxRow).toHaveAttribute('aria-checked', 'true')
    await expect(hasUx(`machine-${MACHINE.did}`)).toHaveAttribute('aria-checked', 'false')
    for (const id of SEVEN_ROWS) await expect(hasUx(id), id).toHaveCount(0)
    // Folder is the folder inside the container the Runtime names (the start reads no other), not the machine's path.
    await expect(hasUx('field-folder').locator('input')).toHaveValue('/srv/box')
    const legacyBefore = savedBy(LEGACY.label)!.sshConfig
    await saveEditor(page())
    await expect.poll(() => savedBy(LEGACY.label)?.sshConfig?.host, { timeout: 15_000 }).toBe(MACHINE.host)
    const legacyAfter = savedBy(LEGACY.label)!.sshConfig
    expect(legacyAfter.runtime).toEqual(legacyBefore.runtime)
    expect(legacyAfter.containerRef).toBeUndefined()
    expect(legacyAfter).toMatchObject({ host: MACHINE.host, port: MACHINE.port, username: MACHINE.user, remotePath: '/work' })
    record('legacy-saved', savedBy(LEGACY.label)!.sshConfig)
  })

  test('at 1280 by 720 the editor stays inside the window and its body scrolls inside it, Save in view', async () => {
    await size(1280, 720)
    await openNewConfigEditor(page(), 30_000)
    await openEditorMore(page())
    // Startup alone fills the dialog to 681 of its 688 pixels on a Claude Code config; with Session open as well the body has more than it can show.
    await openEditorGroup(page(), 'startup')
    await openEditorGroup(page(), 'session')
    await rest()
    const fit = await page().evaluate(() => {
      const dlg = document.querySelector('.ce-dlg') as HTMLElement
      const body = document.querySelector('.ce-body') as HTMLElement
      const r = dlg.getBoundingClientRect()
      return { top: r.top, bottom: r.bottom, window: window.innerHeight, scrolls: body.scrollHeight > body.clientHeight, bodyHeight: body.clientHeight }
    })
    record('fit-1280', fit)
    expect(fit.top).toBeGreaterThanOrEqual(0)
    expect(fit.bottom).toBeLessThanOrEqual(fit.window)
    expect(fit.scrolls, 'the body scrolls inside the dialog, not the window').toBe(true)
    await expect(editorSave(page())).toBeInViewport()
    await page().locator('.ce-body').evaluate((el) => { el.scrollTop = el.scrollHeight })
    await page().waitForTimeout(200)
    await expect(hasUx('group-organise')).toBeInViewport()
    await page().screenshot({ path: path.join(OUT, 'config-editor-more-1280.png') })
    await closeEditor()
    await size(1600, 1000)
  })

  test('a Terminal config on This computer: the secret argument is saved, never written to the config, and reaches the shell', async () => {
    test.setTimeout(180_000)
    // A probe that records the argv it was launched with: a FILE is stronger than xterm's output (the secret arrived as a real argument).
    const probeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-e2e-probe-'))
    probeDirToClean = probeDir
    const probeJs = path.join(probeDir, 'probe.js')
    const probeOut = path.join(probeDir, 'argv.txt')
    fs.writeFileSync(probeJs, `require('fs').writeFileSync(${JSON.stringify(probeOut)}, 'ARGV=' + process.argv.slice(2).join('|') + '\\nCWD=' + process.cwd())`)
    const SECRET = 'E2E-SECRET-9f3a'
    const LABEL = 'E2E Terminal'

    await openNewConfigEditor(page(), 30_000)
    await pickEditorHarness(page(), 'terminal')
    await fillEditorFolder(page(), probeDir)
    await fillEditorName(page(), LABEL)
    await openEditorGroup(page(), 'startup')
    await page().locator('[data-testid="terminal-command"]').fill('node')
    await page().locator('[data-testid="startup-arguments-add"]').click()
    await page().locator('[data-testid="startup-arguments-input"]').fill(`${probeJs.replace(/\\/g, '/')} --token {secret}`)
    await page().locator('[data-testid="startup-arguments-commit"]').click()
    await openEditorGroup(page(), 'secrets')
    await page().locator('[data-testid="secret-arg-add"]').click()
    await page().locator('[data-testid="secret-arg-input"]').fill(SECRET)
    await expect(hasUx('secret-arg')).toContainText('New')
    await expect(editorSave(page()), 'Create is held back').toBeEnabled()
    await saveEditor(page(), 30_000)

    // The config file holds the flag, never the value.
    await expect.poll(() => savedBy(LABEL)?.terminalOptions?.hasSecretArg, { timeout: 30_000 }).toBe(true)
    expect(fs.readFileSync(configsFile(), 'utf8')).not.toContain(SECRET)
    // Creating from the sidebar launches the config: the shell got the secret as a real argument, in the folder.
    await expect.poll(() => (fs.existsSync(probeOut) ? fs.readFileSync(probeOut, 'utf8') : ''), { timeout: 90_000, intervals: [1000] }).toContain('ARGV=')
    const shown = fs.readFileSync(probeOut, 'utf8')
    expect(shown).toContain(`--token|${SECRET}`)
    // The folder the shell started in, by its own name: the OS reports a long path where the temp folder was given in its 8.3 short form.
    expect(shown.toLowerCase()).toContain(path.basename(probeDir).toLowerCase())

    // Opened again: the row says Saved, and no value is anywhere in the editor.
    await editConfig(LABEL)
    await openEditorGroup(page(), 'secrets')
    await expect(hasUx('secret-arg')).toContainText('Saved')
    expect(await editorOf(page()).innerText()).not.toContain(SECRET)
    await closeEditor()
  })

  test('a remote config is made by picking the machine, then a container under it: no host is typed, the saved target is the machine\'s and the container is a name', async () => {
    await openNewConfigEditor(page(), 30_000)
    await pickEditorHarness(page(), 'claude')
    await hasUx(`machine-${MACHINE.did}`).click()
    await expect(hasUx(`machine-${MACHINE.did}`)).toHaveAttribute('aria-checked', 'true')
    await expect(hasUx('machine-this')).toHaveAttribute('aria-checked', 'false')
    // The machine's container is an indented row under it with its engine's stamp, and the editor has no other row for a container.
    const boxRow = hasUx(`machine-container-${MACHINE.did}-${BOX}`)
    await expect(boxRow).toHaveClass(/nd-row--sub/)
    await expect(boxRow.locator('[data-ux-id="container-kind"]')).toHaveText('Docker')
    for (const id of SEVEN_ROWS) await expect(hasUx(id), id).toHaveCount(0)
    await boxRow.click()
    await expect(boxRow).toHaveAttribute('aria-checked', 'true')
    await expect(hasUx(`machine-${MACHINE.did}`)).toHaveAttribute('aria-checked', 'false')
    // On a machine: Persistent and After connecting are there, Index logs and the secret argument are not.
    await openEditorGroup(page(), 'session')
    await expect(hasUx('session-persistent')).toBeVisible()
    await expect(hasUx('session-logs')).toHaveCount(0)
    await openEditorGroup(page(), 'startup')
    await expect(hasUx('startup-after-connecting')).toBeVisible()
    await fillEditorName(page(), MADE_REMOTE)
    await fillEditorFolder(page(), '/work/made')
    await saveEditor(page(), 30_000)
    await expect.poll(() => savedBy(MADE_REMOTE)?.sshConfig?.host, { timeout: 30_000 }).toBe(MACHINE.host)
    const saved = savedBy(MADE_REMOTE)!
    expect(saved.sshConfig).toMatchObject({ host: MACHINE.host, port: MACHINE.port, username: MACHINE.user, remotePath: '/work/made', containerRef: BOX })
    // A pick names the container and nothing more: no Runtime and none of its fields in the config.
    expect(saved.sshConfig.runtime).toBeUndefined()
    expect(saved.sessionType).toBe('ssh')
    expect(saved.machineName).toBe(MACHINE.name)
    record('made-remote', saved.sshConfig)
  })
})
