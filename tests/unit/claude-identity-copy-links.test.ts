// WP2 PR 4 review fix pass (L2): after a sign-out of a Claude profile ran, the
// credential copy in the profile's identity folder is removed link-safely
// (removeProfileIdentityCredentials): a link or junction where the app made a
// folder is refused and nothing is removed through it; a link AT the copy is
// removed as the link, never its target. The start's removal of the copies
// earlier versions kept (removeStoredSignInCopies), and its rewrite of an older
// identity file without its token fields, are held to the same.
//
// HOST QUARANTINE: this suite plants junctions and symbolic links in a temp
// folder. It runs in CI and on the VM, never on the owner's workstation. [CI]
// [VM] It starts no process and reads no real home folder.
vi.hoisted(() => { if (process.env.GITHUB_ACTIONS !== 'true' && process.env.CCC_HOST_QUARANTINE !== 'run') throw new Error('HOST QUARANTINE: this file runs only on GitHub Actions or a test VM (CCC_HOST_QUARANTINE=run), never on your own machine. Nothing in it was started.') })
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import { join } from 'node:path'

import type { SaveRequest } from '../../src/main/offthread-save'

const profiles = await import('../../src/main/account-profiles')

const ID = 'profile-lnk-123'
let sandbox = ''
let root = ''
let outside = ''

/** A directory link: a junction on Windows (no privilege needed), a symlink elsewhere. */
function linkDir(target: string, at: string): void {
  fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir')
}

beforeEach(() => {
  sandbox = fs.mkdtempSync(join(os.tmpdir(), 'ccc-identity-links-'))
  profiles._setRootsForTest({ resourcesDir: join(sandbox, 'res'), sharedRoot: join(sandbox, '.claude') })
  root = profiles.getProfilesRoot()
  fs.mkdirSync(root, { recursive: true })
  outside = join(sandbox, 'outside')
  fs.mkdirSync(outside, { recursive: true })
  fs.writeFileSync(join(outside, '.credentials.json'), 'TARGET')
})
afterEach(() => {
  profiles._setRootsForTest(null)
  if (sandbox.startsWith(join(os.tmpdir(), 'ccc-identity-links-'))) fs.rmSync(sandbox, { recursive: true, force: true })
})

describe('removeProfileIdentityCredentials: link-safe [CI] [VM]', () => {
  it('an identity folder that is a link is refused and nothing behind it is removed', () => {
    fs.mkdirSync(join(root, ID), { recursive: true })
    linkDir(outside, join(root, ID, 'identity'))
    expect(profiles.removeProfileIdentityCredentials(ID)).toBe(false)
    expect(fs.readFileSync(join(outside, '.credentials.json'), 'utf8')).toBe('TARGET')
  })

  it('a profile folder that is a link is refused and nothing behind it is removed', () => {
    fs.mkdirSync(join(outside, 'identity'), { recursive: true })
    fs.writeFileSync(join(outside, 'identity', '.credentials.json'), 'TARGET2')
    linkDir(outside, join(root, ID))
    expect(profiles.removeProfileIdentityCredentials(ID)).toBe(false)
    expect(fs.readFileSync(join(outside, 'identity', '.credentials.json'), 'utf8')).toBe('TARGET2')
  })

  it('a link at the copy itself is removed as the link; its target stays', () => {
    fs.mkdirSync(join(root, ID, 'identity'), { recursive: true })
    const at = join(root, ID, 'identity', '.credentials.json')
    try {
      fs.symlinkSync(join(outside, '.credentials.json'), at, 'file')
    } catch {
      // A file symlink needs a privilege Windows may not grant; a junction to a
      // folder at the same name stands in for it.
      linkDir(outside, at)
    }
    expect(profiles.removeProfileIdentityCredentials(ID)).toBe(true)
    expect(() => fs.lstatSync(at)).toThrow()
    expect(fs.readFileSync(join(outside, '.credentials.json'), 'utf8')).toBe('TARGET')
  })
})

describe('removeStoredSignInCopies: link-safe [CI] [VM]', () => {
  it('goes through no link: a linked account folder is passed over, a linked identity folder is left and counted', async () => {
    fs.mkdirSync(join(root, ID), { recursive: true })
    linkDir(outside, join(root, ID, 'identity'))
    const away = join(sandbox, 'away')
    fs.mkdirSync(join(away, 'identity'), { recursive: true })
    fs.writeFileSync(join(away, 'identity', '.credentials.json'), 'TARGET2')
    linkDir(away, join(root, 'profile-lnk-456'))

    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 0, rewritten: 0, left: 1 })

    expect(fs.readFileSync(join(outside, '.credentials.json'), 'utf8')).toBe('TARGET')
    expect(fs.readFileSync(join(away, 'identity', '.credentials.json'), 'utf8')).toBe('TARGET2')
  })

  it('the account folder\'s own sign-in is never what goes: through a linked identity folder it stays, and a hard link loses only the copy\'s name', async () => {
    const own = join(root, ID, '.claude', '.credentials.json')
    fs.mkdirSync(join(root, ID, '.claude'), { recursive: true })
    fs.writeFileSync(own, 'OWN')
    linkDir(join(root, ID, '.claude'), join(root, ID, 'identity'))
    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 0, rewritten: 0, left: 1 })
    expect(fs.readFileSync(own, 'utf8')).toBe('OWN')

    const two = 'profile-lnk-789'
    const ownTwo = join(root, two, '.claude', '.credentials.json')
    const copyTwo = join(root, two, 'identity', '.credentials.json')
    fs.mkdirSync(join(root, two, '.claude'), { recursive: true })
    fs.mkdirSync(join(root, two, 'identity'), { recursive: true })
    fs.writeFileSync(ownTwo, 'OWN2')
    fs.linkSync(ownTwo, copyTwo)
    expect(await profiles.removeStoredSignInCopies()).toEqual({ removed: 1, rewritten: 0, left: 1 })
    expect(fs.readFileSync(ownTwo, 'utf8')).toBe('OWN2')
    expect(fs.existsSync(copyTwo)).toBe(false)
  })

  it('the rewrite goes through no link: a token field behind a linked identity folder, or behind a link in the identity file\'s place, stays byte for byte', async () => {
    const held = JSON.stringify({ oauthAccount: { emailAddress: 'a@example.test' }, primaryApiKey: 'made-up-key' })
    fs.writeFileSync(join(outside, '.claude.json'), held)
    // One account's identity folder is a link to a folder holding such a file.
    fs.mkdirSync(join(root, ID), { recursive: true })
    linkDir(outside, join(root, ID, 'identity'))
    // Another's identity file is itself a link.
    const two = 'profile-lnk-456'
    fs.mkdirSync(join(root, two, 'identity'), { recursive: true })
    const at = join(root, two, 'identity', '.claude.json')
    try {
      fs.symlinkSync(join(outside, '.claude.json'), at, 'file')
    } catch {
      // As above: a junction at the same name stands in for a file symlink.
      linkDir(outside, at)
    }
    // A save that writes through a link if a linked file is ever handed to it.
    const prove = vi.fn(async () => true)
    const save = vi.fn((r: SaveRequest) => { fs.writeFileSync(r.file, r.text); return true })

    // The one left is the sign-in file behind the linked folder (beforeEach), as above.
    expect(await profiles.removeStoredSignInCopies({ prove, save })).toEqual({ removed: 0, rewritten: 0, left: 1 })

    expect(fs.readFileSync(join(outside, '.claude.json'), 'utf8')).toBe(held)
    expect(fs.lstatSync(at).isSymbolicLink()).toBe(true)
    expect(prove).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
})
