// HOST QUARANTINE: starts real terminals (node-pty, node) and ends them. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
/**
 * [CI] Windows: what guide-stand-in-screen.test.ts holds against a model, on the console Windows itself keeps.
 *
 * A row taken from the console and given back at once leaves its text one row higher, and the program is told of no
 * resize. The guide's stand-in asks where its cursor is and draws again. The console answers that question itself:
 * none of it reaches the terminal, so the app is sent nothing.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createRequire } from 'node:module'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const console_ = createRequire(__filename)(resolve(__dirname, '..', '..', 'helpers', 'stand-in-conpty.cjs')) as {
  ROWS: number
  lay: (root: string) => { id: string; resumeUuid: string }
  open: (root: string, session: unknown, opts?: { rows?: number }) => {
    under: (words: string) => number
    answered: () => number
    rows: (next: number) => void
    stands: (words: string) => Promise<void>
    close: () => Promise<void>
  }
}

const cleanup: (() => Promise<void> | void)[] = []
afterEach(async () => { for (const done of cleanup.splice(0).reverse()) await done() })

function start(rows = console_.ROWS) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'guide-stand-in-conpty-')))
  cleanup.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }))
  const run = console_.open(root, console_.lay(root), { rows })
  cleanup.push(() => run.close())
  return run
}

describe.skipIf(process.platform !== 'win32')('the guide’s stand-in on a console of Windows', () => {
  it('stands where it drew when the rows changed before it wrote', async () => {
    const s = start(console_.ROWS - 1)
    s.rows(console_.ROWS)
    await s.stands('3. No')
    expect(s.under('3. No')).toBe(2)
  }, 120_000)

  it('stands there again after a row went and came back at once, and the terminal is asked nothing', async () => {
    const s = start()
    await s.stands('3. No')
    expect(s.under('3. No')).toBe(2)
    s.rows(console_.ROWS - 1)
    s.rows(console_.ROWS)
    await s.stands('3. No')
    expect(s.under('3. No')).toBe(2)
    expect(s.answered()).toBe(0)
  }, 120_000)
})
