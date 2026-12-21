// HOST QUARANTINE: starts real processes. [CI] [VM] only -- never run on the owner's machine.
//
// 2.1.3-beta.37 lane HELPERPROBE round 4 (recheck item 3): the marks Node's
// execFile really gives a helper command's end on this system, read by
// execHelper (session-helper/manager.ts execResultOf). Only the app's own wait
// may read as that wait: it alone sweeps the holder a `hold --detach` left
// (manager.ts hold), and it alone is worded "did not answer within the app's
// wait". A helper that could not be run, or that the app stopped for printing
// too much, took no wait. The Windows legs matter most: there execFile's kill
// is TerminateProcess, and the mark must still be there. The cases with
// Node-shaped errors, which run anywhere, are in session-helper-manager.test.ts.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi } from 'vitest'
import { tmpdir } from 'os'
import { join } from 'path'

vi.mock('node-pty', () => ({ spawn: vi.fn() }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({}))

import { execHelper } from '../../../src/main/session-helper/manager'

describe('execHelper: how a helper command ended, by Node\'s own marks on this system', () => {
  it('its time ran out: timedOut, with no exit code and no other failure', async () => {
    const r = await execHelper(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], 1500)
    expect(r.code).toBeNull()
    expect(r.timedOut).toBe(true)
    expect(r.failure).toBeUndefined()
  })

  it('a file that is not there cannot be run: ENOENT, and no timeout', async () => {
    const r = await execHelper(join(tmpdir(), 'aicc-helper-not-there-4f1c9b'), [], 10_000)
    expect(r.code).toBeNull()
    expect(r.failure).toBe('ENOENT')
    expect(r.timedOut).toBeUndefined()
  })

  it('a command that prints more than the app reads is stopped: ERR_CHILD_PROCESS_STDIO_MAXBUFFER, and no timeout', async () => {
    const r = await execHelper(process.execPath, ['-e', "process.stdout.write('x'.repeat(5 * 1024 * 1024)); setTimeout(() => {}, 60000)"], 30_000)
    expect(r.code).toBeNull()
    expect(r.failure).toBe('ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
    expect(r.timedOut).toBeUndefined()
  })

  it('an exit code is given as it is, with no mark', async () => {
    const r = await execHelper(process.execPath, ['-e', 'process.exit(3)'], 10_000)
    expect(r.code).toBe(3)
    expect(r.timedOut).toBeUndefined()
    expect(r.failure).toBeUndefined()
  })
})
