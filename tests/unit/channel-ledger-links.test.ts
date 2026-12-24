// HOST QUARANTINE: this suite writes a temp directory and plants junctions or
// symbolic links in it. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// 2.1.3-beta.43: the ledger's clean-up deletes files, so it never goes through a link: not a link in its folder, not its folder or
// the attachments folder when one of those is a link (tests/unit/channel-ledger.test.ts has the other rules).
import { describe, it, expect, afterAll, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({ root: '' }))
vi.mock('../../src/main/channel-storage', () => ({ channelsDir: () => h.root, appendLine: () => {} }))
vi.mock('../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../src/main/hooks/hook-payload-redactor', () => ({ redactHookPayload: <T>(v: T): T => v }))

const { rotateLedgers } = await import('../../src/main/channel-ledger')

const NOW = new Date('2026-05-27T09:00:00Z')
const day = (offset: number): string => new Date(NOW.getTime() + offset * 86_400_000).toISOString().slice(0, 10)
const stamp = (offset: number): string => (NOW.getTime() + offset * 86_400_000).toString(36)
const made: string[] = []
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }) })

describe('the clean-up of the ledger never goes through a link', () => {
  it('a link in the folder is not followed, and a folder that is a link is not cleaned', async () => {
    const base = mkdtempSync(join(tmpdir(), 'ledger-links-'))
    made.push(base)
    h.root = join(base, 'conductor-channels')
    mkdirSync(join(h.root, 'attachments'), { recursive: true })
    const outside = join(h.root, '..', 'outside')
    mkdirSync(outside, { recursive: true })
    writeFileSync(join(outside, `${day(-45)}.jsonl`), 'theirs')
    writeFileSync(join(outside, `${stamp(-45)}.png`), 'theirs')
    // The attachments folder is a link out of the app's own folder.
    rmSync(join(h.root, 'attachments'), { recursive: true })
    symlinkSync(outside, join(h.root, 'attachments'), 'junction')
    // A link with a ledger's name.
    symlinkSync(outside, join(h.root, `${day(-44)}.jsonl`), 'junction')
    await rotateLedgers(new Date(NOW), 30)
    expect(readdirSync(outside).sort()).toEqual([`${day(-45)}.jsonl`, `${stamp(-45)}.png`].sort())
    expect(readdirSync(h.root)).toContain(`${day(-44)}.jsonl`)

    // The channels folder itself a link.
    const linked = join(h.root, '..', 'linked')
    symlinkSync(outside, linked, 'junction')
    h.root = linked
    await rotateLedgers(new Date(NOW), 30)
    expect(readdirSync(outside).sort()).toEqual([`${day(-45)}.jsonl`, `${stamp(-45)}.png`].sort())
  })
})
