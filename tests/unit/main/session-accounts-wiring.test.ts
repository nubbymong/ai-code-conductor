// 2.1.3-beta.31, lane L1 (nubbymong/aicc_planning#534; plan section 3.1):
// the app's own record of the sessions it started (session-accounts.ts) is
// fed from the app's own save of its tabs, at the call that feeds the session
// helper's noteSavedTabs (session-helper/app-wiring.ts noteSessionHelperTabs,
// which index.ts's session:save handler calls), whether the helper runs or
// not.
//
// Host-safe: the helper manager is stood in for; the record writes only to a
// temp folder of the test's own.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const h = vi.hoisted(() => ({ helper: null as null | { noteSavedTabs: (t: unknown) => void } }))
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => 'C:\\app' } }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null, readConfigChecked: () => ({ value: null, outcome: 'absent' }) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
vi.mock('../../../src/main/ipc/machines-handlers', () => ({ setMachinesSource: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({ getLocalSessionMcpConfigPath: () => '', getLocalSessionSettingsPath: () => '', switchMcpConfigToHelper: () => {} }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => null, serveToolStream: () => {} }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => null }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ switchHooksToHelper: () => {} }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ helperHookEvent: () => {}, endHelperHooks: () => {}, helperHooksTaken: () => {} }))
vi.mock('../../../src/main/session-helper/install', () => ({ helperRootDir: () => 'C:\\user\\helper', bundledHelperPath: () => 'C:\\app\\helper\\aicc-helper.exe' }))
vi.mock('../../../src/main/session-state', () => ({ peekSessionState: () => null }))
vi.mock('../../../src/main/canvas/decision-inbox', () => ({}))
vi.mock('../../../src/main/session-helper/manager', () => ({ getSessionHelper: () => h.helper, setSessionHelper: () => {} }))

import { noteSessionHelperTabs } from '../../../src/main/session-helper/app-wiring'
import { initSessionAccounts, sessionAccountEntries, _resetSessionAccountsForTest } from '../../../src/main/session-accounts'
import { PROVIDER_IDS } from '../../../src/shared/providers/ids'

const [FIRST] = PROVIDER_IDS
let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'session-accounts-wiring-'))
  initSessionAccounts({ file: () => join(dir, 'session-accounts.json'), primaryProfileId: () => 'profile-primary1', profileProviderId: () => FIRST })
})
afterEach(() => {
  _resetSessionAccountsForTest()
  h.helper = null
  rmSync(dir, { recursive: true, force: true })
})

describe('the record is fed at the save of the tabs', () => {
  const state = { sessions: [{ id: 't1', label: 'One', sessionType: 'local', provider: FIRST, profileId: 'profile-work2' }], activeSessionId: null, savedAt: 1 }

  it('with the session helper off', () => {
    noteSessionHelperTabs(state as never)
    expect(sessionAccountEntries().map((e) => [e.sessionId, e.accountId])).toEqual([['t1', 'profile-work2']])
  })

  it('with it on, beside its own note of the tabs', () => {
    const noted: unknown[] = []
    h.helper = { noteSavedTabs: (t) => { noted.push(t) } }
    noteSessionHelperTabs(state as never)
    expect(noted).toHaveLength(1)
    expect(sessionAccountEntries().map((e) => e.sessionId)).toEqual(['t1'])
  })
})
