// HOST QUARANTINE: plants a junction (a symlink off Windows) in a temp folder. [CI] [VM] only -- never run on the owner's machine.
// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the Ask
// Conductor mod's folder is rebuilt from nothing before each launch
// (src/main/ask-conductor/ask-mod.ts), and a link found inside it is removed
// as a link: what it points at is left alone. The rest of the folder's
// rebuild is ask-mod.test.ts's, which plants nothing and runs anywhere.
// The owner-only folder hardening is the app's own (account-profiles.ts) and
// is stood in for here: this file changes no permission on disk.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

vi.mock('../../../src/main/account-profiles', async () => {
  const nodeFs = await import('fs')
  return {
    mkdirSecure: (dir: string) => { nodeFs.mkdirSync(dir, { recursive: true }) },
    hardenCredentialDir: () => {},
    atomicWriteSecure: (file: string, data: Buffer | string) => { nodeFs.writeFileSync(file, data) },
  }
})
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const mod = await import('../../../src/main/ask-conductor/ask-mod')

let root = ''
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-ask-mod-links-'))
})
afterEach(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true })
})

describe('ensureAskMod: a link inside the folder', () => {
  it('is removed as a link; what it points at is left alone', () => {
    const dir = mod.ensureAskMod(root)!
    const outside = path.join(root, 'outside')
    fs.mkdirSync(outside)
    fs.writeFileSync(path.join(outside, 'keep.txt'), 'keep')
    try {
      fs.symlinkSync(outside, path.join(dir, 'hooks', 'linked'), os.platform() === 'win32' ? 'junction' : 'dir')
    } catch {
      return // no link could be made here (a file system without them): nothing to hold
    }
    expect(mod.ensureAskMod(root)).toBe(dir)
    expect(fs.existsSync(path.join(dir, 'hooks', 'linked'))).toBe(false)
    expect(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8')).toBe('keep')
  })
})
