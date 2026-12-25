/**
 * The line of a fatal error reaches app.log before the process dies (#849).
 *
 * The stream of app.log writes when the event loop turns, and after a fatal
 * throw it never does. So that one line is appended at once. An error that does
 * not end the app goes through the stream like any other line.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'

// The real logger, not the global test mock.
vi.unmock('../../../src/main/debug-logger')

const streamed: string[] = []
const appended: string[] = []
vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs')
  return {
    ...actual,
    existsSync: () => true,
    mkdirSync: vi.fn(),
    statSync: () => ({ size: 0 }),
    openSync: () => 1,
    appendFileSync: (_path: unknown, chunk: unknown) => { appended.push(String(chunk)) },
    // A stream that never drains: what is written to it is never on the disk.
    createWriteStream: () => ({
      write: (chunk: string) => { streamed.push(String(chunk)); return false },
      end: vi.fn(),
      on: vi.fn(),
    }),
  }
})

const { installGlobalErrorHandlers } = await import('../../../src/main/debug-logger')

const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
let fatal: (err: Error) => void = () => {}

beforeAll(() => {
  // The handlers are taken, not installed: the test's own process keeps its own.
  const taken: Record<string, (arg: never) => void> = {}
  const on = vi.spyOn(process, 'on').mockImplementation(((event: string, fn: (arg: never) => void) => { taken[event] = fn; return process }) as never)
  const out = vi.spyOn(process.stdout, 'on').mockImplementation((() => process.stdout) as never)
  const errOut = vi.spyOn(process.stderr, 'on').mockImplementation((() => process.stderr) as never)
  installGlobalErrorHandlers()
  on.mockRestore(); out.mockRestore(); errOut.mockRestore()
  fatal = taken.uncaughtException as (err: Error) => void
})
afterAll(() => { for (const s of spies) s.mockRestore() })
beforeEach(() => { streamed.length = 0; appended.length = 0 })

const secret = 'Zq4Jx9Vb2Lm7Tn1Rk8Pd'

describe('a fatal error', () => {
  it('leaves its cleaned line in the file once, before the throw', () => {
    const err = new Error(`went wrong, password=${secret}`)
    err.stack = `Error: ${err.message}\n    at frameOne`
    let atThrow = -1
    try { fatal(err) } catch (thrown) {
      expect(thrown).toBe(err)
      atThrow = appended.length
    }
    expect(atThrow).toBe(1)
    expect(appended).toHaveLength(1)
    expect(appended[0]).toMatch(/^\[[^\]]+\] \[ERROR\] Uncaught exception: went wrong, password=\[REDACTED\]\n {4}Error:/)
    expect(appended[0].endsWith('at frameOne\n')).toBe(true)
    expect(appended[0].includes(secret)).toBe(false)
    // Once: not on the stream as well, which would write it again if it drained.
    expect(streamed.filter((l) => l.includes('went wrong'))).toEqual([])
  })
})

describe('an error that does not end the app', () => {
  it('a broken pipe goes through the stream', () => {
    fatal(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))
    expect(appended).toEqual([])
    expect(streamed.join('')).toContain('Uncaught exception (suppressed):')
  })

  it('a resize of a terminal that has ended goes through the stream', () => {
    const err = new Error('Cannot resize a pty that has already exited')
    err.stack = `Error: ${err.message}\n    at resize (C:/app/node_modules/node-pty/lib/windowsTerminal.js:1:1)`
    fatal(err)
    expect(appended).toEqual([])
    expect(streamed.join('')).toContain('resize of an exited pty')
  })
})
