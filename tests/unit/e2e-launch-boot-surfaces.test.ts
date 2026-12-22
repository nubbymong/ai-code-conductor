/**
 * 2.1.3-beta.42 (#840): a start needs no key press.
 *
 * launchIsolatedApp pressed Escape three times once the shell had drawn, whether anything stood over it or not. On Windows runners the first
 * press at times got no answer (the key never reached the page), and the start failed there although nothing needed closing. The case here is
 * the start itself, its app a stand-in whose page answers every read and acknowledges no key press.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { _electron } from '@playwright/test'
import { launchIsolatedApp } from '../e2e/helpers/electron-app'

vi.mock('@playwright/test', () => ({
  _electron: { launch: vi.fn() },
  test: { info: () => { throw new Error('not in a Playwright test') } },
}))

/** An app whose page answers every read, with nothing standing over the shell, and acknowledges no key press. */
function deafApp() {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  const press = vi.fn((_key: string) => held)
  const page = {
    keyboard: { press },
    waitForLoadState: async () => {},
    waitForSelector: async () => {},
    waitForTimeout: (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) }),
    evaluate: async () => null,
  }
  const child = Object.assign(new EventEmitter(), { pid: undefined, exitCode: null, signalCode: null, stdio: [], stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => true })
  const app = { process: () => child, firstWindow: async () => page, evaluate: async () => null }
  return { app, press, release: () => release() }
}

let scratch = ''

beforeEach(() => {
  // The start makes its data folder, and sweeps stale ones, under the temp folder: one of this test's own.
  scratch = mkdtempSync(join(tmpdir(), 'ccc-unit-boot-'))
  for (const name of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(name, scratch)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  rmSync(scratch, { recursive: true, force: true })
})

describe('launchIsolatedApp on a page that acknowledges no key press', () => {
  it('reaches ready, and has pressed no key', async () => {
    const stand = deafApp()
    vi.mocked(_electron.launch).mockResolvedValue(stand.app as never)
    const steps: string[] = []
    let done = false
    const start = launchIsolatedApp({ probe: { step: (name) => { steps.push(name) } } }).then((ctx) => { done = true; return ctx })
    try {
      // Well under the 10 s a press is given: a start that waits on a key is still waiting here.
      await vi.advanceTimersByTimeAsync(5_000)
      expect(done, `the start is still waiting on a key, at the step ${steps[steps.length - 1]}`).toBe(true)
      expect(stand.press).not.toHaveBeenCalled()
      expect(steps[steps.length - 1]).toBe('ready')
    } finally {
      // A start that does wait on a key is let finish, so that nothing of it is left running.
      stand.release()
      await vi.advanceTimersByTimeAsync(5_000)
      await start
    }
  })
})
