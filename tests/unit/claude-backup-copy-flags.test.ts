// HOST QUARANTINE: changes ACLs on temp folders (through the app's own folder hardening). [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
// Fixtures use the 'fs' specifier; only 'node:fs' is mocked, so setup writes
// never land in the recorded copy list.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, constants } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

// The backup writes the REAL ~/.claude.json (without its token fields) and copies
// the files directly inside ~/.claude, never the sign-in file, into a staging dir.
// A plain write or copy opens the destination through whatever is there, so the
// write passes 'wx' and the copy COPYFILE_EXCL to fail closed instead. Nothing
// asserted the flags: removing one left the suite green, which is how a guard
// gets quietly deleted later.

const h = vi.hoisted(() => ({
  copies: [] as Array<{ src: string; dest: string; flags: unknown }>,
  writes: [] as Array<{ dest: string; options: unknown }>
}))

vi.mock('node:fs', async (importOriginal) => {
  const mod = await importOriginal<any>()
  const real = mod.default ?? mod
  const patched = {
    ...real,
    copyFileSync: (src: any, dest: any, flags?: any) => {
      h.copies.push({ src: String(src), dest: String(dest), flags })
      return real.copyFileSync(src, dest, flags)
    },
    writeFileSync: (dest: any, data: any, options?: any) => {
      h.writes.push({ dest: String(dest), options })
      return real.writeFileSync(dest, data, options)
    }
  }
  return { ...patched, default: patched }
})

import { backupRealClaudeOnce } from '../../src/main/claude-backup'

let tmp = ''
let homeDir = ''
let resourcesDir = ''

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'ccc-backup-flags-'))
  homeDir = join(tmp, 'home')
  resourcesDir = join(tmp, 'resources')
  mkdirSync(homeDir, { recursive: true })
  mkdirSync(resourcesDir, { recursive: true })

  writeFileSync(join(homeDir, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 't@example.com' } }))
  const claudeDir = join(homeDir, '.claude')
  mkdirSync(claudeDir, { recursive: true })
  writeFileSync(join(claudeDir, '.credentials.json'), JSON.stringify({ token: 'abc123' }))
  writeFileSync(join(claudeDir, 'settings.json'), JSON.stringify({ effortLevel: 'high' }))

  h.copies = []
  h.writes = []
})

afterEach(() => {
  try { rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
})

describe('backupRealClaudeOnce copies fail closed on an occupied destination', () => {
  // The fixtures above write through 'fs', which is not mocked: h.writes holds the app's writes alone.
  it('passes COPYFILE_EXCL on every copy it makes', () => {
    const dest = backupRealClaudeOnce({ homeDir, resourcesDir })
    expect(dest).toBeTruthy()

    // Each top-level file in ~/.claude. Asserting "every copy" rather than a
    // count keeps this honest if another file is added later.
    expect(h.copies.length).toBeGreaterThanOrEqual(1)
    for (const c of h.copies) {
      expect(c.flags, `copy of ${c.dest} was not exclusive`).toBe(constants.COPYFILE_EXCL)
    }
  })

  it('writes the identity file exclusively, and never copies or writes the sign-in file', () => {
    backupRealClaudeOnce({ homeDir, resourcesDir })

    const identity = h.writes.find((w) => w.dest.endsWith('.claude.json'))
    expect(identity, 'the identity file was never written').toBeTruthy()
    expect(identity!.options).toMatchObject({ flag: 'wx' })
    expect([...h.copies, ...h.writes].filter((c) => c.dest.endsWith('.credentials.json'))).toEqual([])
  })

  // Why the flag matters, asserted on the primitive so the reason survives even
  // if the call sites are refactored.
  it('COPYFILE_EXCL is what refuses an occupied destination, and its absence does not', () => {
    const src = join(tmp, 'src')
    const occupied = join(tmp, 'occupied')
    writeFileSync(src, 'SECRET-TOKEN')
    writeFileSync(occupied, 'PLANTED')

    const fsReal = require('fs')
    expect(() => fsReal.copyFileSync(src, occupied, constants.COPYFILE_EXCL)).toThrow(/EEXIST/)
    expect(readFileSync(occupied, 'utf-8')).toBe('PLANTED')

    // Unflagged, the same call writes the secret straight into it.
    fsReal.copyFileSync(src, occupied)
    expect(readFileSync(occupied, 'utf-8')).toBe('SECRET-TOKEN')
  })
})
