/**
 * S2.7.4: which account a tab runs on, one field of the tab's record in the session directory, and its doors
 * (setAccount, accountOf, setRunAccount), on their own. A fact of the tab: written on the record of an open tab only
 * (its tab scope open, from its first spawn to its close; a tab with no record makes none, and nothing is written
 * after the close); kept across a run's end (a kill, an exit, a Restart, the session's end), which it keeps the
 * record for; let go of by the tab's close (releaseTabScope). The default account (an id of null) is an account;
 * none known is null.
 *
 * What each store's reader answers at each moment of a tab's life is pinned by tab-account-by-moment.test.ts; the
 * writers and the readers that ask the field are pinned below it in this file.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dir from '../../../src/main/sessions/session-directory'
import { createScope } from '../../../src/main/sessions/release-table'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers'

let n = 0
const fresh = (): string => `tabacct-${++n}`
const proc = (pid: number) => ({ pid }) as never
const fields = (pid: number) => ({ ptyProcess: proc(pid), window: {} as never, agent: null, appStartedCli: false })
const P = DEFAULT_PROVIDER_ID
const Q = PROVIDER_IDS.find((id) => id !== P) ?? P
/** A tab with a live run, its scopes open, as a spawn leaves it. */
function started(id: string, pid: number): dir.Run {
  dir.openScopes(id, createScope)
  const run = dir.adoptRun(id, fields(pid))
  dir.setSessionLive(id, true)
  return run
}

describe('the account field and its doors', () => {
  it('is the tab\'s account as written; the default account (a null id) is not none', () => {
    const id = fresh()
    started(id, 1)
    expect(dir.accountOf(id)).toBeNull()
    dir.setAccount(id, { provider: P, id: 'profile-a' })
    expect(dir.accountOf(id)).toEqual({ provider: P, id: 'profile-a' })
    dir.setAccount(id, { provider: P, id: null })
    expect(dir.accountOf(id), 'the provider\'s default account').toEqual({ provider: P, id: null })
    expect(dir.accountOf(id)).not.toBeNull()
    dir.setAccount(id, { provider: Q, id: 'acct-b' })
    expect(dir.accountOf(id), 'written again: the newer account').toEqual({ provider: Q, id: 'acct-b' })
    dir.setAccount(id, null)
    expect(dir.accountOf(id), 'none known').toBeNull()
  })

  it('a tab with no record makes none: a served session with no run, a report for a tab main does not hold', () => {
    const id = fresh()
    dir.setAccount(id, { provider: P, id: 'profile-a' })
    expect(dir.accountOf(id)).toBeNull()
    expect(dir.session(id), 'no record was made').toBeUndefined()
  })

  it('is kept across a run\'s end: a kill, the next launch\'s adoption, the old run\'s exit', () => {
    const id = fresh()
    const first = started(id, 2)
    dir.setAccount(id, { provider: P, id: 'profile-a' })
    dir.markRestart(id, 64)
    dir.dropRun(id, 'ending')
    expect(dir.accountOf(id), 'killed for a Restart: its next launch has not started').toEqual({ provider: P, id: 'profile-a' })
    dir.takeRestart(id)
    dir.adoptRun(id, fields(3))
    expect(dir.accountOf(id), 'the next run adopted, before its launch writes').toEqual({ provider: P, id: 'profile-a' })
    dir.runGone(first)
    expect(dir.accountOf(id), 'the old run\'s exit').toEqual({ provider: P, id: 'profile-a' })
  })

  it('is the tab\'s until its close: the session\'s end keeps it, and it keeps the record; the close lets go of both', () => {
    const id = fresh()
    started(id, 4)
    dir.setAccount(id, { provider: P, id: 'profile-a' })
    dir.dropRun(id, 'ended')
    dir.setSessionLive(id, false)
    dir.releaseSessionScope(id)
    expect(dir.accountOf(id), 'the session\'s end: the tab is still open').toEqual({ provider: P, id: 'profile-a' })
    expect(dir.session(id), 'the field keeps the record').toBeDefined()
    dir.releaseTabScope(id)
    expect(dir.accountOf(id), 'the close').toBeNull()
    expect(dir.session(id), 'nothing of the tab is left').toBeUndefined()
    // None known keeps nothing: the record goes at the session's end, as before.
    const bare = fresh()
    started(bare, 5)
    dir.setAccount(bare, null)
    dir.dropRun(bare, 'ended')
    dir.setSessionLive(bare, false)
    dir.releaseSessionScope(bare)
    expect(dir.session(bare)).toBeUndefined()
  })

  it('the close lets go of it at once, while the run\'s process still ends; nothing is written after the close', () => {
    const id = fresh()
    const run = started(id, 6)
    dir.setAccount(id, { provider: Q, id: 'acct-b' })
    dir.dropRun(id, 'ending')
    dir.releaseTabScope(id)
    expect(dir.accountOf(id), 'closed, its run still ending').toBeNull()
    dir.setAccount(id, { provider: Q, id: 'acct-c' })
    expect(dir.accountOf(id), 'a write after the close').toBeNull()
    dir.runGone(run)
    dir.setSessionLive(id, false)
    dir.releaseSessionScope(id)
    expect(dir.session(id), 'its end: nothing of the tab is left').toBeUndefined()
  })

  it('a closed tab kept by something else takes none until a spawn opens the tab again', () => {
    const id = fresh()
    started(id, 10)
    dir.setTabFact(id, P, 'some fact', 1, 8)
    dir.dropRun(id, 'ended')
    dir.setSessionLive(id, false)
    dir.releaseSessionScope(id)
    dir.releaseTabScope(id)
    expect(dir.session(id), 'kept by its tab fact').toBeDefined()
    dir.setAccount(id, { provider: P, id: 'profile-a' })
    expect(dir.accountOf(id), 'closed: nothing written').toBeNull()
    started(id, 11)
    dir.setAccount(id, { provider: P, id: 'profile-b' })
    expect(dir.accountOf(id), 'opened again by a spawn').toEqual({ provider: P, id: 'profile-b' })
    dir.releaseTabScope(id)
    dir.dropTabFact(id, P, 'some fact')
  })

  it('a walk of a run\'s end reads the tab\'s account; the session\'s end inside it keeps the record', () => {
    const id = fresh()
    const run = started(id, 7)
    dir.setAccount(id, { provider: P, id: 'profile-a' })
    const seen: Array<dir.TabAccount | null> = []
    dir.walkingEnd(run, () => {
      dir.dropRun(id, 'ended')
      dir.setSessionLive(id, false)
      dir.releaseSessionScope(id)
      seen.push(dir.accountOf(id))
    })
    expect(seen, 'inside the walk').toEqual([{ provider: P, id: 'profile-a' }])
    expect(dir.accountOf(id), 'after it: the tab\'s, until its close').toEqual({ provider: P, id: 'profile-a' })
    dir.releaseTabScope(id)
    expect(dir.session(id)).toBeUndefined()
  })

  it('setRunAccount: the account under the tab\'s current run\'s provider; none known; a tab with no run, nothing', () => {
    const setRunAccount = (dir as unknown as Record<string, (id: string, accountId: string | undefined) => void>).setRunAccount
    expect(typeof setRunAccount, 'the one door of a start through the helper and a status line').toBe('function')
    const id = fresh()
    dir.openScopes(id, createScope)
    dir.adoptRun(id, { ...fields(8), agent: Q })
    setRunAccount(id, 'acct-q')
    expect(dir.accountOf(id)).toEqual({ provider: Q, id: 'acct-q' })
    setRunAccount(id, undefined)
    expect(dir.accountOf(id), 'none known, never the default account').toBeNull()
    setRunAccount(id, 'acct-q')
    dir.dropRun(id, 'ending')
    setRunAccount(id, 'acct-r')
    expect(dir.accountOf(id), 'no run: nothing written').toEqual({ provider: Q, id: 'acct-q' })
    const shell = fresh()
    dir.openScopes(shell, createScope)
    dir.adoptRun(shell, fields(9))
    setRunAccount(shell, 'profile-a')
    expect(dir.accountOf(shell), 'a terminal\'s run names no provider: nothing written').toBeNull()
    dir.releaseTabScope(id)
    dir.releaseTabScope(shell)
  })
})

// ---------------------------------------------------------------------------
// The readers that ask the field (rows 1-3 of the table: the Claude Code capture, its watch and the in-use questions),
// each red before its commit. Each is asked with a fact of its own: a capture or a watch held by the tab's run.
// ---------------------------------------------------------------------------
vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))
const identity = await import('../../../src/main/claude-account-identity')
const { captureClaudeAccount, startWatchingAccountIdentity, getClaudeProfileId, getWatchedProfileId, sessionsOnProfile, isProfileInUseByLiveSession, identityStoresForTest, _resetClaudeAccounts } = identity

describe('rows 1-3 read the field', () => {
  afterEach(() => { _resetClaudeAccounts() })
  /** A Claude Code launch's bind on `profile`, then the field written as `field` (as no writer of today would: the
   *  readers below follow the field, not their own copy). */
  function bound(profile: string | undefined, field: dir.TabAccount | null): string {
    const id = fresh()
    dir.openScopes(id, createScope)
    dir.adoptRun(id, { ...fields(40), agent: P })
    dir.setSessionLive(id, true)
    captureClaudeAccount(id, profile)
    startWatchingAccountIdentity(id, profile)
    dir.setAccount(id, field)
    return id
  }

  it('the capture (getClaudeProfileId) and the watch (getWatchedProfileId) answer the field\'s id', () => {
    const id = bound('profile-a', { provider: P, id: 'profile-b' })
    expect(getClaudeProfileId(id)).toBe('profile-b')
    expect(getWatchedProfileId(id)).toBe('profile-b')
    dir.setAccount(id, { provider: P, id: null })
    expect([getClaudeProfileId(id), getWatchedProfileId(id)], 'the default account: no profile').toEqual([undefined, undefined])
  })

  it('the in-use questions (sessionsOnProfile, isProfileInUseByLiveSession) follow the field', () => {
    const id = bound('profile-a', { provider: P, id: 'profile-b' })
    expect(sessionsOnProfile('profile-b')).toContain(id)
    expect(sessionsOnProfile('profile-a')).not.toContain(id)
    expect(isProfileInUseByLiveSession('profile-b')).toBe(true)
    expect(isProfileInUseByLiveSession('profile-a')).toBe(false)
  })

  it('the ledger\'s capture store holds while a capture on a profile is held', () => {
    const id = bound('profile-a', { provider: P, id: 'profile-a' })
    expect(identityStoresForTest(id).profileBySession).toBe(true)
    dir.setAccount(id, { provider: P, id: null })
    expect(identityStoresForTest(id).profileBySession, 'the default account').toBe(false)
  })

  it('the capture mark is a ledger fact of its own: held until the capture is let go of, whatever the field and the watch say', () => {
    const { stopWatchingAccountIdentity, forgetClaudeAccountCapture } = identity
    const id = bound('profile-a', { provider: P, id: 'profile-a' })
    expect(identityStoresForTest(id).captured).toBe(true)
    // The tab's close lets go of the field and the watch goes: a capture left held is still seen by the ledger.
    dir.releaseTabScope(id)
    stopWatchingAccountIdentity(id)
    expect(identityStoresForTest(id).profileBySession, 'the profile column: nothing left to name').toBe(false)
    expect(identityStoresForTest(id).captured, 'the mark itself, still held').toBe(true)
    forgetClaudeAccountCapture(id)
    expect(identityStoresForTest(id).captured).toBe(false)
  })

  it('a tab with no capture and no watch answers nothing, whatever the field says (a shell, a helper tab, an SSH tab)', () => {
    const id = fresh()
    started(id, 41)
    dir.setAccount(id, { provider: P, id: 'profile-c' })
    expect([getClaudeProfileId(id), getWatchedProfileId(id), sessionsOnProfile('profile-c')]).toEqual([undefined, undefined, []])
  })
})

// ---------------------------------------------------------------------------
// The facts that only look like copies: each differs from the field at a moment pinned here (and in the table,
// tab-account-by-moment.test.ts), so each is named and left where it is.
// ---------------------------------------------------------------------------
describe('row 4, a different fact: the account a session\'s status line (or a helper start) reported', () => {
  afterEach(() => { _resetClaudeAccounts() })
  const { noteRemoteSessionProfile, remoteSessionsOnProfile, clearClaudeAccount } = identity

  it('a tab on this computer\'s default account whose status line names a held profile\'s e-mail: the field says the default account', () => {
    const id = fresh()
    dir.openScopes(id, createScope)
    dir.adoptRun(id, { ...fields(50), agent: P })
    dir.setSessionLive(id, true)
    captureClaudeAccount(id, undefined)
    noteRemoteSessionProfile(id, 'profile-a')
    expect(dir.accountOf(id)).toEqual({ provider: P, id: null })
    expect(remoteSessionsOnProfile('profile-a')).toEqual([id])
  })

  it('the session\'s end clears the report while the tab\'s record, kept by a Restart, keeps the field', () => {
    const id = fresh()
    started(id, 51)
    dir.setAccount(id, { provider: P, id: 'profile-a' })
    noteRemoteSessionProfile(id, 'profile-a')
    dir.markRestart(id, 64)
    clearClaudeAccount(id)
    expect(remoteSessionsOnProfile('profile-a'), 'the report is the session\'s').toEqual([])
    expect(dir.accountOf(id), 'the account is the tab\'s').toEqual({ provider: P, id: 'profile-a' })
  })
})

// ---------------------------------------------------------------------------
// Rows 9 and 10, the two files that keep a tab's account across the app's runs, as 2.1.3-beta.37 writes them (made-up
// ids). S2.7.4 changes neither: each loads as it is and is written back byte for byte. 2.1.2 wrote neither file (both
// modules came after it), so there is no older shape to load.
// ---------------------------------------------------------------------------
describe('the saved files load as beta.37 wrote them and are written back identical', () => {
  const fsMod = () => import('fs')
  const tmpFile = async (name: string, text: string): Promise<string> => {
    const [{ mkdtempSync, writeFileSync }, os, path] = [await fsMod(), await import('os'), await import('path')]
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'ccc-saved-account-')), name)
    writeFileSync(file, text)
    return file
  }
  const M1 = '0123456789abcdef0123456789abcdef'
  const M2 = 'fedcba9876543210fedcba9876543210'

  it('session-accounts.json (row 9: the window\'s saved tab, read by noteSavedSessions alone)', async () => {
    const sa = await import('../../../src/main/session-accounts')
    const text = JSON.stringify({ version: 1, sessions: [
      { sessionId: 'tab-a1', providerId: P, accountId: 'tabacctprofile1', title: 'a tab', seenAt: 1000 },
      { sessionId: 'tab-b2', providerId: Q, accountId: 'acct-0123456789abcdef', title: 'another tab', machineId: M1, seenAt: 900 },
      { sessionId: 'tab-c3', providerId: P, accountId: 'tabacctprofile2', title: 'over ssh', overSsh: true, seenAt: 800 },
    ] })
    const file = await tmpFile('session-accounts.json', text)
    sa.initSessionAccounts({ file: () => file, primaryProfileId: () => null, profileProviderId: () => P, now: () => 1000 })
    try {
      // Read as the page reads it (the contract's fields, without when each was last seen, and with a local one's
      // held session id beside them).
      const read = sa.sessionAccountEntries().map(({ heldId: _held, ...e }) => e)
      expect(read, 'loaded as it is').toEqual((JSON.parse(text).sessions as Array<{ seenAt: number }>).map(({ seenAt: _seen, ...e }) => e))
      // A save that changes one tab's title and then gives it back: the file is written twice, the second time as read.
      const tab = (label: string) => ({ sessions: [{ id: 'tab-a1', provider: P, profileId: 'tabacctprofile1', sessionType: 'local', label }] })
      sa.noteSavedSessions(tab('renamed'))
      expect((await fsMod()).readFileSync(file, 'utf8')).not.toBe(text)
      sa.noteSavedSessions(tab('a tab'))
      expect((await fsMod()).readFileSync(file, 'utf8'), 'written back identical').toBe(text)
    } finally {
      sa._resetSessionAccountsForTest()
    }
  })

  it('tab-launch-accounts.json (row 10: the account kept for a helper launch)', async () => {
    const tl = await import('../../../src/main/remote-helper/tab-launch-account')
    const text = JSON.stringify({ version: 1, tabs: [
      { tabId: 'tab-a1', machineId: M1, profileId: 'tabacctprofile1', at: 500 },
      { tabId: 'tab-b2', machineId: M2, profileId: null, at: 600 },
    ] })
    const file = await tmpFile('tab-launch-accounts.json', text)
    tl.initTabLaunchAccounts({ file: () => file, now: () => 600 })
    try {
      expect([tl.tabLaunchRecord('tab-a1'), tl.tabLaunchRecord('tab-b2')], 'loaded as it is').toEqual([
        { machineId: M1, profileId: 'tabacctprofile1', at: 500 },
        { machineId: M2, profileId: null, at: 600 },
      ])
      // The newest launch noted again as it was: the file is written, as read.
      tl.noteTabLaunch('tab-b2', M2, null)
      expect((await fsMod()).readFileSync(file, 'utf8'), 'written back identical').toBe(text)
    } finally {
      tl._resetTabLaunchAccountsForTest()
    }
  })
})

describe('row 9, a different fact: session-accounts.json keeps the window\'s saved choice', () => {
  it('a tab whose field names one profile is kept under the profile its saved tab names', async () => {
    const sa = await import('../../../src/main/session-accounts')
    const [{ mkdtempSync }, os, path] = [await import('fs'), await import('os'), await import('path')]
    const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'ccc-saved-choice-')), 'session-accounts.json')
    sa.initSessionAccounts({ file: () => file, primaryProfileId: () => null, profileProviderId: () => P, now: () => 1000 })
    try {
      const id = fresh()
      started(id, 60)
      dir.setAccount(id, { provider: P, id: 'profile-a' })
      // The window saved the tab before its relaunch on profile-a (Switch's gap), or names its configured account.
      sa.noteSavedSessions({ sessions: [{ id, provider: P, profileId: 'profile-b', sessionType: 'local', label: 'a tab' }] })
      expect(sa.recordedAccountId(id, P)).toBe('profile-b')
      expect(dir.accountOf(id)?.id).toBe('profile-a')
    } finally {
      sa._resetSessionAccountsForTest()
    }
  })
})

// ---------------------------------------------------------------------------
// Row 6: a plain shell's hold on its profile is its run's (session-directory.ts Run.profileHold), not a module map's:
// the run that took it lets go of it, and a newer run of the tab keeps its own.
// ---------------------------------------------------------------------------
describe('row 6: the shell\'s profile hold is its run\'s', () => {
  it('held by the run until its end is walked, taken by the cleanup row from that run and not from a newer one', () => {
    const holdProfile = (dir as unknown as Record<string, (run: dir.Run, release: () => void) => void>).holdProfile
    const takeProfileHold = (dir as unknown as Record<string, (id: string) => (() => void) | null>).takeProfileHold
    expect(typeof holdProfile, 'the run holds the profile').toBe('function')
    const id = fresh()
    const first = started(id, 70)
    const released: string[] = []
    holdProfile(first, () => released.push('first'))
    expect((first as unknown as { profileHold: unknown }).profileHold).not.toBeNull()
    dir.walkingEnd(first, () => { dir.dropRun(id, 'ending'); takeProfileHold(id)?.() })
    expect(released, 'the kill\'s cleanup let go of it').toEqual(['first'])
    const second = dir.adoptRun(id, fields(71))
    holdProfile(second, () => released.push('second'))
    dir.walkingEnd(first, () => takeProfileHold(id)?.())
    expect(released, 'the old run\'s late end does not take the newer run\'s').toEqual(['first'])
    dir.walkingEnd(second, () => takeProfileHold(id)?.())
    expect(released).toEqual(['first', 'second'])
    expect(takeProfileHold(id), 'taken once').toBeNull()
  })
})
