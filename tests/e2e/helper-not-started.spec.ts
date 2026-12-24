/**
 * 2.1.3-beta.44: every terminal on this computer is held by the session
 * helper. Here the helper cannot start: it is missing, damaged, or may not be
 * run. In the built app (out/main, not packaged), a plain tab, an assistant's
 * tab (Codex, the stand-in) and that tab's partner terminal each still open
 * the usual way, and say they are not held in the tab's note.
 *
 * The CI jobs that run it (snap-e2e, paste-e2e) build the helper and put it
 * beside out/main; each test breaks that copy and puts it back. No pull
 * request or push runs it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { test, expect, type Page } from '@playwright/test'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { seedCodexAccount, fakeDirOf, createCodexConfig, openSession, activeSessionId, ptyWrite } from './helpers/codex-mode'
import { fakeCodexEnv } from './helpers/fake-codex'
import { createLocalTerminalConfig } from './helpers/config-editor'
import { sessionLines } from './helpers/kept-sessions'
import { partnerPtyIdOf } from '../../src/shared/multi-spawn-rule'

const IS_WIN = process.platform === 'win32'
const HELPER = path.resolve(__dirname, '../../out/main/helper/target/release', IS_WIN ? 'aicc-helper.exe' : 'aicc-helper')
const KEPT = `${HELPER}.kept-by-the-test`
const LINE = 'Not held by the session helper'
/** The note's short words (lib/tab-toast-words.ts); the sentence is on its title. */
const WORDS = 'Not held'
const everyone = '*S-1-1-0'
const icacls = (...args: string[]): void => { execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe'), [HELPER, ...args], { windowsHide: true, stdio: 'ignore' }) }

/** Breaks the helper the app would copy; the answer puts it back. */
const BROKEN: Array<{ name: string; break: () => () => void }> = [
  {
    name: 'missing',
    break: () => {
      fs.renameSync(HELPER, KEPT)
      return () => fs.renameSync(KEPT, HELPER)
    },
  },
  {
    name: 'damaged',
    break: () => {
      fs.renameSync(HELPER, KEPT)
      fs.writeFileSync(HELPER, 'not a program', { mode: 0o755 })
      return () => { fs.rmSync(HELPER, { force: true }); fs.renameSync(KEPT, HELPER) }
    },
  },
  {
    name: 'not allowed to run',
    break: () => {
      if (IS_WIN) {
        icacls('/deny', `${everyone}:(X)`)
        return () => icacls('/remove:d', everyone)
      }
      fs.chmodSync(HELPER, 0o600)
      return () => fs.chmodSync(HELPER, 0o755)
    },
  },
]

/** A terminal's rows as one text without spaces, so a wrapped line reads whole. */
const screen = (page: Page, id: string): Promise<string> => page.evaluate((sid) => Array.from(document.querySelectorAll(`[data-terminal-session="${sid}"] .xterm-rows > div`))
  .map((row) => row.textContent ?? '').join('').replace(/\s+/g, ''), id)
const note = (page: Page, id: string) => page.locator(`[data-testid="tab-toast-anchor"][data-session="${id}"] [data-testid="tab-toast-text"]`)

const toast = (page: Page, id: string) => page.locator(`[data-testid="tab-toast-anchor"][data-session="${id}"] [data-testid="tab-toast"]`)

/** The tab says it, in its note (the short words, the whole sentence on the
 *  title), and the app's log has the line of the terminal that was not held. */
async function saysSo(page: Page, dataDir: string, id: string, terminal = id): Promise<void> {
  await expect(note(page, id), `tab ${id}: its note`).toHaveText(WORDS, { timeout: 30_000 })
  await expect(toast(page, id), `tab ${id}: the sentence on its title`).toHaveAttribute('title', new RegExp(`^${LINE}.*ends when the app closes\\.$`))
  expect(sessionLines(dataDir).join('\n'), `${terminal}: the app's log`).toContain(`${terminal}: started the usual way, and its tab says it is not held`)
}

test.describe.configure({ mode: 'serial' })

for (const broken of BROKEN) {
  test(`a helper that is ${broken.name}: a plain tab, an assistant's tab and its partner terminal open and say so`, async () => {
    test.setTimeout(240_000)
    expect(fs.existsSync(HELPER), `the job puts the built helper at ${HELPER}`).toBe(true)
    let ctx: IsolatedApp | undefined
    const putBack = broken.break()
    try {
      ctx = await launchIsolatedApp({
        seedExtra: (d) => seedCodexAccount(d, { fake: true, domTerminal: true }),
        env: (d) => fakeCodexEnv(fakeDirOf(d), path.join(d, 'codex-home')),
      })
      const { page, dataDir } = ctx
      const work = path.join(dataDir, 'project')
      fs.mkdirSync(work, { recursive: true })

      await createLocalTerminalConfig(page, { label: 'Plain', folder: work })
      await openSession(page, 'Plain')
      const plain = await activeSessionId(page)
      await saysSo(page, dataDir, plain)
      // It opened: the shell runs what is typed.
      await ptyWrite(page, plain, `${IS_WIN ? "Write-Output ('AL' + 'IVEMARK')" : "printf 'AL%s\\n' IVEMARK"}\r`)
      await expect.poll(() => screen(page, plain), { timeout: 30_000, message: 'the shell did not answer' }).toContain('ALIVEMARK')

      await page.evaluate(async () => {
        const api = (window as unknown as { electronAPI: { providerAccounts: { discover: (id: string) => Promise<unknown> } } }).electronAPI
        await api.providerAccounts.discover('codex')
      })
      await createCodexConfig(page, { label: 'Assistant', dir: work })
      await openSession(page, 'Assistant')
      const assistant = await activeSessionId(page)
      await expect.poll(() => screen(page, assistant), { timeout: 30_000, message: 'the assistant did not start' }).toContain('FakeCodex')
      await saysSo(page, dataDir, assistant)

      // The partner's note is the parent tab's: read once the assistant's own has gone.
      await expect(note(page, assistant), 'the assistant\'s note goes').toHaveCount(0, { timeout: 30_000 })
      await page.locator('[data-testid="partner-toggle"]:visible').first().click()
      const partner = partnerPtyIdOf(assistant)
      await expect.poll(() => screen(page, partner), { timeout: 30_000, message: 'the partner terminal did not open' }).not.toBe('')
      await saysSo(page, dataDir, assistant, partner)
    } finally {
      await closeIsolatedApp(ctx)
      putBack()
    }
  })
}
