/**
 * 2.1.3-beta.43: the sign-in check runs again and again for one account, and its preflight lines said the same thing each time. They are written
 * for an account's first check of a run and when they change. A launch is written every time.
 *
 * The REAL recorder and the REAL Claude preflight; the version probe is mocked.
 */
import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { composeProviders } from '../../../src/main/providers/compose'

const v = vi.hoisted(() => ({ version: null as string | null }))
const lines = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/debug-logger')>()),
  logInfo: (line: string) => { lines.push(line) },
  logWarn: (line: string) => { lines.push(line) },
}))
vi.mock('../../../src/main/claude-cli-version', async (orig) => ({
  ...(await orig<typeof import('../../../src/main/claude-cli-version')>()),
  peekClaudeCliVersion: () => v.version,
  ensureClaudeCliVersion: () => {},
  claudeCliProbeAllowed: () => true,
}))

const { recordManagedLaunchPreflight, _resetManagedLaunchReportsForTest } = await import('../../../src/main/managed-launch-diagnostics')

beforeAll(() => { composeProviders() })
beforeEach(() => {
  v.version = null
  lines.length = 0
  _resetManagedLaunchReportsForTest()
})

/** One check as the app records it, and the preflight lines it wrote. */
function check(id: string, profileId: string, kind: 'launch' | 'probe' = 'probe'): string[] {
  const from = lines.length
  recordManagedLaunchPreflight(id, profileId, `C:/profiles/${profileId}`, {}, null, kind)
  return lines.slice(from).filter((l) => l.startsWith('[managed-launch]'))
}

describe('the sign-in check\'s preflight lines', () => {
  it('ten equal checks of one account write one check\'s lines', () => {
    const first = check('auth-status', 'p1')
    expect(first.length).toBeGreaterThan(0)
    for (let i = 0; i < 9; i++) expect(check('auth-status', 'p1'), `check ${i + 2}`).toEqual([])
  })

  it('a changed answer is written, and so is a change back', () => {
    const first = check('auth-status', 'p1')
    v.version = '2.1.281'
    const changed = check('auth-status', 'p1')
    expect(changed.length).toBeGreaterThan(0)
    expect(changed).not.toEqual(first)
    expect(check('auth-status', 'p1')).toEqual([])
    v.version = null
    expect(check('auth-status', 'p1')).toEqual(first)
  })

  it('each account has a first check of its own', () => {
    check('auth-status', 'p1')
    expect(check('auth-status', 'p2').length).toBeGreaterThan(0)
    expect(check('auth-status', 'p1')).toEqual([])
  })

  it('a launch is written every time, and so is a check the user starts', () => {
    for (const [id, kind] of [['tab-1', 'launch'], ['review', 'probe'], ['auth-logout', 'probe']] as const) {
      const first = check(id, 'p1', kind)
      expect(first.length, id).toBeGreaterThan(0)
      expect(check(id, 'p1', kind), id).toEqual(first)
    }
  })
})
