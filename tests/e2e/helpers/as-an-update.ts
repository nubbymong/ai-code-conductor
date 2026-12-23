/**
 * Letting the built app (out/main, not packaged) go as an app update does, for a spec that has no newer build to install
 * (2.1.3-beta.43, #877). The app's own path runs from the Update button on: the Keep running question, the set saved for the update, the
 * held sessions let go of, the kill, an installer started and the app's exit. Three things are stood in, and nothing else:
 *
 * - the window is told an update is offered (there is none to find);
 * - main's GitHub asks fail, so the release check finds nothing and the app takes the installer of its own source folder;
 * - that installer is a copy of a Windows program that does nothing.
 *
 * The start that follows is the same build, which by its version is not an update. `savedByAnOlderVersion` writes the set saved for the
 * update as an older version would have, so the next start reads it as the start after an update does.
 *
 * Windows only: macOS and Linux end their held sessions at an update.
 */
import fs from 'node:fs'
import path from 'node:path'
import { expect, type ElectronApplication, type Page } from '@playwright/test'

const REPO_ROOT = path.resolve(__dirname, '../../..')
const STAND_IN_INSTALLER = path.join(REPO_ROOT, 'dist', 'AI-Code-Conductor-latest.exe')

/** The installer the unpackaged app finds in its source folder. Answers what takes it away again. Refuses where a real one is there. */
export function plantStandInInstaller(): () => void {
  if (fs.existsSync(STAND_IN_INSTALLER)) throw new Error(`${STAND_IN_INSTALLER} exists: this spec does not write over a build`)
  const dir = path.dirname(STAND_IN_INSTALLER)
  const madeDir = !fs.existsSync(dir)
  fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe'), STAND_IN_INSTALLER)
  return () => {
    fs.rmSync(STAND_IN_INSTALLER, { force: true })
    if (madeDir) { try { fs.rmdirSync(dir) } catch { /* something else is in it */ } }
  }
}

/** The app updates: the Update button, Keep running, and the app's own exit. `askedFile` gets a line for each web ask main made and was refused. */
export async function updateAsTheAppDoes(app: ElectronApplication, page: Page, askedFile: string): Promise<void> {
  await app.evaluate(({ BrowserWindow }, file) => {
    const https = process.getBuiltinModule('node:https')
    const fsm = process.getBuiltinModule('node:fs')
    const { EventEmitter } = process.getBuiltinModule('node:events')
    https.get = ((target: unknown) => {
      fsm.appendFileSync(file, `${String(target)}\n`)
      const request = Object.assign(new EventEmitter(), { destroy: () => {} })
      setImmediate(() => request.emit('error', new Error('no network in this check')))
      return request
    }) as unknown as typeof https.get
    BrowserWindow.getAllWindows()[0].webContents.send('update:available', true)
  }, askedFile)
  const child = app.process()
  await page.locator('button[title*="click to install and restart"]').click({ timeout: 10_000 })
  await page.getByTestId('close-dialog-save').click({ timeout: 10_000 })
  await expect.poll(() => child.exitCode, { timeout: 90_000, message: 'the app did not exit for the update' }).not.toBeNull()
}

/** The set the app saved for its update, as a version older than this build would have written it. Answers the version the app wrote. */
export function savedByAnOlderVersion(configDir: string): string {
  const file = path.join(configDir, 'session-state.json')
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { savedForUpdate?: { fromVersion?: string } }
  const from = saved.savedForUpdate?.fromVersion
  if (!from) throw new Error('the app did not save its sessions for an update')
  fs.writeFileSync(file, JSON.stringify({ ...saved, savedForUpdate: { fromVersion: '2.0.0' } }, null, 2))
  return from
}
