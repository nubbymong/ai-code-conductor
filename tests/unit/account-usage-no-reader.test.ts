// @vitest-environment node
//
// HDEF39 PR 2 fix round (the review's usage-seam finding): the neutral usage
// module is handed Claude Code's reader of Anthropic's usage by the
// composition root (`setClaudeUsageRead`). A module with no reader handed over
// (never in the running app) used to read every account as signed in with no
// token, and said nothing. It still reads nothing and sends nothing, and says
// so once in the log, so a wiring that lost the reader is found by its line
// and not by a card that never fills.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as path from 'path'
import type { AccountProfile } from '../../src/shared/account-types'

let profiles: AccountProfile[] = []
const warned: string[] = []
const requests: string[] = []

vi.mock('../../src/main/account-profiles', () => ({
  listProfiles: () => profiles,
  getProfileConfigDir: (id: string) => path.join('no-such-folder', id),
  readProfileAccountEmail: () => null,
  atomicWriteSecure: vi.fn(),
  hardenCredentialFile: vi.fn(),
  credentialFoldersVerdict: () => ({ ok: true }),
}))
vi.mock('../../src/main/claude-account-identity', () => ({
  isProfileInUseByLiveSession: () => false,
  sessionsOnProfile: () => [],
  getClaudeProfileId: () => undefined,
  remoteSessionsOnProfile: () => [],
  noteRemoteSessionProfile: () => {},
}))
vi.mock('../../src/main/usage/usage-snapshots', () => ({ loadSnapshots: () => new Map(), saveSnapshots: () => true }))
vi.mock('../../src/main/debug-logger', () => ({ logWarn: (m: string) => { warned.push(m) }, logInfo: () => {} }))
vi.mock('https', () => {
  const request = (opts: { hostname?: string }) => {
    requests.push(opts?.hostname ?? '')
    return { on: () => ({}), write: () => {}, end: () => {}, destroy: () => {}, setTimeout: () => {} }
  }
  return { default: { request }, request }
})

const { fetchAccountUsage, setClaudeUsageRead, _resetSnapshotsForTest, _resetLiveUsageForTest, _resetUsageCheckerForTest } =
  await import('../../src/main/usage/account-usage')

beforeEach(() => {
  profiles = [{ id: 'profile-a-1', name: 'a', accountEmail: 'a@example.com', createdAt: 0, active: true }]
  warned.length = 0
  requests.length = 0
  _resetSnapshotsForTest()
  _resetLiveUsageForTest()
  _resetUsageCheckerForTest()
  setClaudeUsageRead(null)
})

describe('a usage module that was handed no reader', () => {
  it('sends nothing and says so in the log, once however many reads follow', async () => {
    await fetchAccountUsage('profile-a-1')
    await fetchAccountUsage('profile-a-1')
    expect(requests).toEqual([])
    const lines = warned.filter((l) => /usage reader/.test(l))
    expect(lines).toHaveLength(1)
    expect(lines[0]).not.toContain('profile-a-1')
  })

  it('says nothing once a reader is handed over', async () => {
    setClaudeUsageRead({
      token: async () => ({ token: null, expiresAt: 0, credsPath: null, signedIn: false }),
      fetch: async () => ({ ok: false, httpStatus: null, retryAfterMs: null }),
    })
    await fetchAccountUsage('profile-a-1')
    expect(warned.filter((l) => /usage reader/.test(l))).toEqual([])
  })
})
