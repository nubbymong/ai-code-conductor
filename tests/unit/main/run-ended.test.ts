// @vitest-environment node
//
// 2.1.3-beta.45 (#904): a run of the app's own that used an account with no
// session (a code review, another headless run) is told once it ends, and its
// account is due for the background read by the checker's own rules.
import { describe, it, expect, afterEach, vi } from 'vitest'
import { harness, addCodexAccount, claudeSnapshot } from '../../wp1/accounts-harness'
import { setRunEndedListener, noteRunEnded, noteSignedIn, type RunAccount } from '../../../src/main/usage/run-ended'
import { markRunUsed, _usageCheckerForTest } from '../../../src/main/usage/account-usage'

const PROFILE = 'profile-a1b2-ff'

afterEach(() => { setRunEndedListener(null); vi.restoreAllMocks() })

async function accounts() {
  const heard: RunAccount[] = []
  const h = await harness({ claude: [claudeSnapshot(PROFILE, { isDefault: true })], runEnded: (a) => { heard.push(a) } })
  const codex = await addCodexAccount(h, 'Work')
  const claude = h.doc().legacyLinks.find((l) => l.legacyId === PROFILE)!.accountId
  return { h, heard, codex, claude }
}

describe('the accounts service: a run ends', () => {
  it('a review or a background run that ends is said, with the program\'s own id where the account has one', async () => {
    const { h, heard, codex, claude } = await accounts()
    const prepared = await h.service.prepareLaunch({ kind: 'review', providerId: 'codex', ownerId: 'r1' })
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) return
    expect(heard).toEqual([])
    prepared.lease.release()
    prepared.lease.release()
    expect(heard).toEqual([{ accountId: codex }])
    const other = h.leases.add(claude, 'claude', { kind: 'background', ownerId: 'b1' })
    expect(other.ok).toBe(true)
    h.service.releaseLaunch('background', 'b1')
    expect(heard).toEqual([{ accountId: codex }, { accountId: claude, profileId: PROFILE }])
  })

  it('a session, a sign-in and an operation are not', async () => {
    const { h, heard, codex } = await accounts()
    for (const [kind, ownerId] of [['session', 's1'], ['sign-in', codex], ['operation', 'o1']] as const) {
      const added = h.leases.add(codex, 'codex', { kind, ownerId })
      expect(added.ok, kind).toBe(true)
      if (added.ok) added.lease.release()
    }
    expect(heard).toEqual([])
  })
})

describe('the account a run used, in the checker', () => {
  it('a profile by its own id, any other account by the registry\'s', () => {
    const marked = vi.spyOn(_usageCheckerForTest(), 'markRan')
    markRunUsed({ accountId: 'acct-1', profileId: PROFILE })
    markRunUsed({ profileId: PROFILE })
    markRunUsed({ accountId: 'acct-2' })
    markRunUsed({ profileId: null })
    expect(marked.mock.calls.map((c) => c[0])).toEqual([PROFILE, PROFILE, 'provider:acct-2'])
  })

  it('the call reaches whoever listens, and never throws', () => {
    expect(() => noteRunEnded({ profileId: PROFILE })).not.toThrow()
    const heard: RunAccount[] = []
    setRunEndedListener((a) => { heard.push(a) })
    noteRunEnded({ profileId: PROFILE })
    noteRunEnded({ profileId: null })
    noteSignedIn('acct-2')
    expect(heard).toEqual([{ profileId: PROFILE }, { accountId: 'acct-2', signedIn: true }])
    setRunEndedListener(() => { throw new Error('no') })
    expect(() => noteRunEnded({ accountId: 'a' })).not.toThrow()
  })
})
