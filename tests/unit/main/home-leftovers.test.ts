// 2.1.3-beta.43 (SWEP43): the files a program leaves in a home it ran in when a write of its own did not finish. Its provider's
// package names them; an account home does not take them from the real home. The names are matched whole: the settings file
// itself, its backups and every other file are not among them.
import { describe, it, expect, beforeAll } from 'vitest'
import { composeProviders } from '../../../src/main/providers/compose'
import { homeLeftoverNames } from '../../../src/main/providers'
import { mirrorsHomeEntry } from '../../../src/main/account-profiles'

const LEFT = ['.claude.json.tmp.4242.0123456789ab', '.claude.json.tmp.7.1766500000000']
const NOT_LEFT = [
  '.claude.json', '.claude.json.backup', '.claude.json.tmp', '.claude.json.tmp.4242', '.claude.json.tmp.x.0123456789ab',
  '.claude.json.tmp.4242.0123456789ab.bak', '.claude.json.tmp.4242.0123456789AB', 'x.claude.json.tmp.4242.0123456789ab',
  'claude.json.tmp.4242.0123456789ab', '.gitconfig', '.npmrc',
]
const named = (n: string): boolean => homeLeftoverNames().some((re) => re.test(n))

describe('the files a program leaves in a home', () => {
  beforeAll(() => { composeProviders() })

  it('are named by their package, whole, and nothing else is', () => {
    for (const n of LEFT) expect(named(n), n).toBe(true)
    for (const n of NOT_LEFT) expect(named(n), n).toBe(false)
  })

  it('each name rule has no flags, so a test of it never depends on the one before', () => {
    expect(homeLeftoverNames().length).toBeGreaterThan(0)
    for (const re of homeLeftoverNames()) {
      expect(re.flags).toBe('')
      expect(re.source.startsWith('^') && re.source.endsWith('$')).toBe(true)
    }
  })

  it('are not brought from the real home into an account home, and every other dot entry still is', () => {
    for (const n of LEFT) expect(mirrorsHomeEntry(n), n).toBe(false)
    for (const n of ['.gitconfig', '.npmrc', '.ssh', '.claude.json.backup']) expect(mirrorsHomeEntry(n), n).toBe(true)
    for (const n of ['.claude', '.claude.json', 'Documents']) expect(mirrorsHomeEntry(n), n).toBe(false)
  })
})
