/**
 * 2.1.3-beta.40: closeIsolatedApp (tests/e2e/helpers/electron-app.ts) for a spec that makes its own launch and its own data dir, as
 * upgrade-migration.spec.ts does: the folder is kept when the caller says so (its second start runs on it), and the app's own lines are read
 * when the spec had them kept from its launch.
 *
 * A stand-in for the app, already ended: no process is started, no quit is sent and nothing is ended. Only a temp folder is made.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ElectronApplication } from '@playwright/test'
import { closeIsolatedApp, keepAppLines } from '../e2e/helpers/electron-app'

/** An app whose process ended and whose output closed: no pid, so nothing could be ended for it. */
function endedApp(): { app: ElectronApplication; print: (line: string) => void } {
  const stdout = new EventEmitter()
  const child = Object.assign(new EventEmitter(), { pid: undefined, exitCode: 0, signalCode: null, stdio: [], stdout, kill: () => true })
  return { app: { process: () => child } as unknown as ElectronApplication, print: (line) => { stdout.emit('data', Buffer.from(`${line}\n`)) } }
}

let dataDir = ''
let said: string[]

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'ccc-unit-close-'))
  mkdirSync(join(dataDir, 'debug'))
  writeFileSync(join(dataDir, 'debug', 'app.log'), '[12:00:00] App quitting...\n')
  said = []
  vi.spyOn(console, 'warn').mockImplementation((line: unknown) => { said.push(String(line)) })
})
afterEach(() => {
  vi.restoreAllMocks()
  if (dataDir) rmSync(dataDir, { recursive: true, force: true })
})

describe('closeIsolatedApp for a spec with a launch and a data dir of its own', () => {
  it('keeps the data dir when told to, with its readings as for any close', async () => {
    const closed = await closeIsolatedApp({ app: endedApp().app, dataDir }, { keepDataDir: true })
    expect(existsSync(join(dataDir, 'debug', 'app.log'))).toBe(true)
    expect(closed?.quit.how).toBe('already ended')
    expect(closed?.log.fromQuit).toBe(true)
    expect(said[0]).toBe('[app-end] quit: the app had already ended (code 0)')
  })

  it('control: removes it as it did, with nothing said', async () => {
    await closeIsolatedApp({ app: endedApp().app, dataDir })
    expect(existsSync(dataDir)).toBe(false)
  })

  it('says what the check that the window hears keys said, where that was not a healthy start, after the quit lines', async () => {
    writeFileSync(join(dataDir, 'debug', 'app.log'), [
      '[12:00:00] [WARN] [window] the page is drawn and heard none of 10 keys in 1100 ms: it is loaded again (1 of 2)',
      '[12:00:01] [INFO] [window] the page hears keys: 8 ms after its first question, 1 sent, loaded again 1 time(s)',
      '[12:00:02] App quitting...', '',
    ].join('\n'))
    await closeIsolatedApp({ app: endedApp().app, dataDir }, { keepDataDir: true })
    expect(said[0]).toContain('[app-end] quit: ')
    expect(said.filter((l) => l.startsWith('[app-window] '))).toEqual([
      '[app-window] [12:00:00] [WARN] [window] the page is drawn and heard none of 10 keys in 1100 ms: it is loaded again (1 of 2)',
      '[app-window] [12:00:01] [INFO] [window] the page hears keys: 8 ms after its first question, 1 sent, loaded again 1 time(s)',
    ])
  })

  it('reads the will-quit hold of an app whose lines were kept from its launch', async () => {
    const { app, print } = endedApp()
    keepAppLines(app)
    print('[quit] waiting for 1 terminal')
    print('[quit] it ended after 12 ms')
    await closeIsolatedApp({ app, dataDir }, { keepDataDir: true })
    expect(said.filter((l) => l.includes('quit hold'))).toEqual(['[app-end] quit hold: waiting for 1 terminal', '[app-end] quit hold: it ended after 12 ms'])
  })

  it('control: with no keeper, as a spec that launches its app itself and keeps none, it says the hold was not read (a word on the reading, not on the app)', async () => {
    const { app, print } = endedApp()
    print('[quit] waiting for 1 terminal')
    await closeIsolatedApp({ app, dataDir }, { keepDataDir: true })
    expect(said.filter((l) => l.includes('quit hold'))).toEqual(['[app-end] quit hold: not read, the app\'s output could not be read'])
  })
})
