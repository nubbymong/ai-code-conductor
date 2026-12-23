// HOST QUARANTINE: starts real terminals (node-pty, cmd.exe). [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * [CI] Windows: a terminal that does not connect says why (2.1.3-beta.43, #870), on the real library this checkout
 * installs, under Electron-as-Node (npm run test:unit:native).
 *
 * A working folder that is not there makes the system refuse the program (CreateProcessW, 267) after spawn() has
 * returned: the one start that does not connect that a test can make on demand. The reason must be kept before the
 * exit, on both console hosts, and a program that ran and ended must not be called a failed start.
 */
import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { IPty } from 'node-pty'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logWarn: () => {}, logError: () => {} }))
const { ptyStartFailure, watchPtyStart } = await import('../../../src/main/pty-start-failure')

const require = createRequire(import.meta.url)
const EXIT_LIMIT_MS = 20_000

describe.skipIf(process.platform !== 'win32')('a start that does not connect, on the real library', () => {
  const run = (bundled: boolean, cwd: string): Promise<{ term: IPty; code: number; failedAtExit: boolean }> => {
    const pty = require('node-pty') as typeof import('node-pty')
    const cmd = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
    const term = watchPtyStart({ start: 'shell', bundled }, () => pty.spawn(cmd, ['/d', '/c', 'exit 1'], {
      name: 'xterm-256color', cols: 80, rows: 24, cwd, env: process.env as Record<string, string>, useConpty: true, useConptyDll: bundled,
    }))
    return new Promise((done, fail) => {
      const limit = setTimeout(() => fail(new Error(`no exit within ${EXIT_LIMIT_MS} ms`)), EXIT_LIMIT_MS)
      term.onData(() => {})
      term.onExit(({ exitCode }) => { clearTimeout(limit); done({ term, code: exitCode, failedAtExit: ptyStartFailure(term) !== null }) })
    })
  }

  it.each([['Windows\' own', false], ['node-pty\'s bundled', true]] as const)('%s console host: the system\'s reason is there when the exit is told', async (_host, bundled) => {
    const missing = path.join(os.tmpdir(), `ccc-no-such-folder-${process.pid}-${bundled ? 'b' : 's'}`)
    const got = await run(bundled, missing)
    expect(got.failedAtExit).toBe(true)
    const failure = ptyStartFailure(got.term)!
    expect(failure).toMatchObject({ kind: 'create-process', system: 267, code: 267 })
    expect(failure.reason).toContain('error code: 267')
    expect(got.code).toBe(267)
  }, 30_000)

  it.each([['Windows\' own', false], ['node-pty\'s bundled', true]] as const)('%s console host: a program that ran and ended with 1 is not a failed start', async (_host, bundled) => {
    const got = await run(bundled, os.tmpdir())
    expect(got.code).toBe(1)
    expect(got.failedAtExit).toBe(false)
  }, 30_000)
})
