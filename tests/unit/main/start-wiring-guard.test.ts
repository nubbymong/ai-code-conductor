/**
 * The start's wiring around a Windows registry that did not answer (2.1.3-beta.36,
 * lane REGTO). The unit tests of registry.ts and data-paths.ts pin that the data
 * and resources folders never read as "not set" on a timeout; what makes the
 * start stop with a short error, instead of a window that loads for good, is a
 * few lines of src/main/index.ts, and the e2e helper's start is the one that has
 * to leave no app running when a start fails. Neither can run in a unit test
 * (Electron's start, Playwright's launch), so each is read as text, as
 * e2e-isolated-env.test.ts reads the e2e files.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

/** A file's text with LF line ends, whatever the checkout's (CRLF on a Windows one). */
const read = (rel: string): string => readFileSync(resolve(__dirname, '../../..', rel), 'utf8').replace(/\r\n/g, '\n')
/** Source with its // comment lines taken out, so a comment never stands for code. */
const code = (text: string): string => text.replace(/^\s*\/\/.*$/gm, '')

describe('src/main/index.ts: a registry that did not answer for the data folders stops the start', () => {
  const index = read('src/main/index.ts')
  const HEAD = 'app.whenReady().then(() => {'

  it('the check is the first statement once the app is ready, before CONFIG is read or written', () => {
    // The one start-up callback (a second mention is a comment).
    expect(code(index).split('app.whenReady()')).toHaveLength(2)
    const body = code(index.slice(index.indexOf(HEAD) + HEAD.length))
    expect(body.trimStart().startsWith('const foldersUnreadable = dataFoldersUnreadable()')).toBe(true)
    expect(index).toMatch(/import \{[^}]*\bdataFoldersUnreadable\b[^}]*\} from '\.\/data-paths'/)
  })

  it('a registry that did not answer shows the error and exits, before the first read of CONFIG', () => {
    const body = code(index.slice(index.indexOf(HEAD) + HEAD.length))
    const open = body.indexOf('if (foldersUnreadable) {')
    expect(open).toBeGreaterThan(0)
    const close = body.indexOf('\n    }\n', open)
    const branch = body.slice(open, close)
    expect(branch).toContain('dialog.showErrorBox(')
    expect(branch).toContain('app.exit(1)')
    expect(branch).toMatch(/\n\s+return\n?$/)
    // Nothing that reads or writes CONFIG, or makes a window, comes before it.
    const first = body.indexOf('recoverFirstRunConfig()')
    expect(first).toBeGreaterThan(close)
  })

  it('the start-up check of a renamed repository logs what stopped it, instead of an unhandled rejection with no reason', () => {
    // A registry that did not answer for GitHubRepo rejects it (github-update.ts
    // readOverride throws the RegistryTimeoutError); nothing is written either way.
    expect(index).toMatch(/void adoptRenamedRepoIfLive\(\)\s*\.catch\(\(err\) => logWarn\(`\[github-update\] renamed-repo check skipped: /)
  })
})

describe('tests/e2e/helpers/electron-app.ts: a start that fails after the app launched does not leave it running', () => {
  const helper = read('tests/e2e/helpers/electron-app.ts')
  const fn = helper.slice(helper.indexOf('export async function launchIsolatedApp'), helper.indexOf('export async function closeIsolatedApp'))

  it('keeps the launched app, and closes it (and removes its data dir) before it rethrows', () => {
    expect(fn).toMatch(/\bapp = await electron\.launch\(/)
    const caught = fn.slice(fn.indexOf('} catch (err) {'))
    expect(caught).toMatch(/closeIsolatedApp\(/)
    expect(caught.indexOf('closeIsolatedApp(')).toBeLessThan(caught.indexOf('throw err'))
  })

  it('a spec can read the start (its processes and its app log) before the close takes them away', () => {
    const caught = fn.slice(fn.indexOf('} catch (err) {'))
    expect(caught).toMatch(/probe\?\.beforeClose/)
    expect(caught.indexOf('probe?.beforeClose')).toBeLessThan(caught.indexOf('closeIsolatedApp('))
    expect(read('tests/e2e/remote-app-machine.spec.ts')).toMatch(/\bbeforeClose:/)
  })

  it('the start\'s error reaches the caller before any wait of the close, so a late failure is never lost to the hook\'s own limit', () => {
    const caught = fn.slice(fn.indexOf('} catch (err) {'))
    expect(caught).toMatch(/probe\?\.beforeClose\?\.\(dataDir, err\)/)
    const spec = read('tests/e2e/remote-app-machine.spec.ts')
    const hook = spec.slice(spec.indexOf('beforeClose: async ('))
    expect(hook).toMatch(/^beforeClose: async \(dir, err\) => \{\s*start\.error = /)
  })
})
