// HOST QUARANTINE: building an account home changes ACLs on temp folders and
// plants junctions. [CI] [VM] only -- never run on the owner's machine.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
// 2.1.3-beta.43 (SWEP43): an account home is built from the real home's dot entries, less the files a program left there when a
// write of its own did not finish (home-leftovers.test.ts has the names).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { composeProviders } from '../../../src/main/providers/compose'
import { _setRootsForTest, getProfileConfigDir, setupProfileLinks } from '../../../src/main/account-profiles'

let base = ''
beforeAll(() => {
  composeProviders()
  base = mkdtempSync(join(tmpdir(), 'home-leftovers-'))
  mkdirSync(join(base, 'realhome', '.claude'), { recursive: true })
  mkdirSync(join(base, 'resources'), { recursive: true })
  _setRootsForTest({ resourcesDir: join(base, 'resources'), sharedRoot: join(base, 'realhome', '.claude') })
})
afterAll(() => { _setRootsForTest(null); rmSync(base, { recursive: true, force: true }) })

describe('an account home built from the real home', () => {
  it('takes the other dot files and not an unfinished write', () => {
    const real = join(base, 'realhome')
    writeFileSync(join(real, '.gitconfig'), '[user]')
    writeFileSync(join(real, '.claude.json.tmp.4242.0123456789ab'), '{}')

    setupProfileLinks('p1')

    const home = getProfileConfigDir('p1')
    expect(existsSync(join(home, '.gitconfig'))).toBe(true)
    expect(existsSync(join(home, '.claude.json.tmp.4242.0123456789ab'))).toBe(false)
    // The real home keeps its own.
    expect(existsSync(join(real, '.claude.json.tmp.4242.0123456789ab'))).toBe(true)
  })
})
