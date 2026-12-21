// 2.1.3-beta.42 (lane REACH41, PR 5, step 1): where main reads the cards from.
//
// ONE function (noteSavedCards, remote-helper/cards-note.ts) reads the left-running cards out of the state the app saved or loaded:
//  - at each save, at the call that already feeds the session helper and the record of sessions (noteSessionHelperTabs, which
//    index.ts's session:save handler calls) and so reads the same list (session-accounts.ts noteSavedSessions);
//  - at the first load of the saved state (index.ts's session:load handler);
//  - and the window coming to the front is main's own event (index.ts hands the main window to lookWhenFront), never a message from
//    the window.
//
// Host-safe: nothing is started; the helper manager and the heavy modules are stood in for.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => 'C:\\app' } }))
vi.mock('../../../src/main/config-manager', () => ({ readConfig: () => null, readConfigChecked: () => ({ value: null, outcome: 'absent' }) }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
vi.mock('../../../src/main/ipc/machines-handlers', () => ({ setMachinesSource: () => {} }))
vi.mock('../../../src/main/hooks/per-session-settings', () => ({ getLocalSessionMcpConfigPath: () => '', getLocalSessionSettingsPath: () => '', switchMcpConfigToHelper: () => {} }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => null, serveToolStream: () => {} }))
vi.mock('../../../src/main/providers', () => ({ tryGetProvider: () => null }))
vi.mock('../../../src/main/hooks/session-hooks-writer', () => ({ switchHooksToHelper: () => {} }))
vi.mock('../../../src/main/session-signals/hooks', () => ({ helperHookEvent: () => {}, beginHelperHooks: () => {}, endHelperHooks: () => {}, helperHooksTaken: () => {} }))
vi.mock('../../../src/main/session-helper/install', () => ({ helperRootDir: () => 'C:\\user\\helper', bundledHelperPath: () => 'C:\\app\\helper\\aicc-helper.exe' }))
vi.mock('../../../src/main/session-state', () => ({ peekSessionState: () => null }))
vi.mock('../../../src/main/canvas/decision-inbox', () => ({}))
vi.mock('../../../src/main/session-helper/manager', () => ({ getSessionHelper: () => null, setSessionHelper: () => {} }))

import { noteSessionHelperTabs } from '../../../src/main/session-helper/app-wiring'
import { bindCards, _resetCardsNoteForTest } from '../../../src/main/remote-helper/cards-note'

const ROOT = resolve(__dirname, '..', '..', '..')
const A = 'a'.repeat(32)

beforeEach(() => { _resetCardsNoteForTest() })

describe('the save', () => {
  it('the call that feeds the session helper reads the cards of the same state', () => {
    const sets: unknown[] = []
    bindCards({ set: (r) => { sets.push([...r]) }, refresh: () => {}, press: () => 'gone', view: () => ({ ready: [], ended: [] }), has: () => false })
    noteSessionHelperTabs({
      sessions: [{ id: 't1' }],
      detachedRemotes: [{ sessionId: 'c1', host: 'h', username: 'u', remotePath: '~', mux: 'helper', did: A, label: 'c1', detachedAt: 1 }],
    } as never)
    expect(sets).toEqual([[{ id: 'c1', did: A }]])
  })

  it('a card list that cannot be read stops nothing in the save', () => {
    bindCards({ set: () => { throw new Error('boom') }, refresh: () => {}, press: () => 'gone', view: () => ({ ready: [], ended: [] }), has: () => false })
    expect(() => noteSessionHelperTabs({ sessions: [], detachedRemotes: [{ sessionId: 'c1', mux: 'helper', did: A }] } as never)).not.toThrow()
  })
})

describe('index.ts', () => {
  const src = readFileSync(join(ROOT, 'src', 'main', 'index.ts'), 'utf8').replace(/\r\n/g, '\n')

  it('the first load of the saved state is read for its cards: the app\'s load is wrapped once, after the records wrap it, and the session:load handler answers what it answers', () => {
    expect(src).toMatch(/\nsessionDurability\.loadNewest = seedConfigAccountsOnLoad\(loadOrHelperRecords\(sessionDurability\.loadNewest\)\)\n(?:\/\/[^\n]*\n)*sessionDurability\.loadNewest = noteCardsOnLoad\(sessionDurability\.loadNewest\)\n/)
    expect(src.match(/noteCardsOnLoad\(/g)).toHaveLength(1)
    const m = /ipcMain\.handle\('session:load', async \(\) => \{([\s\S]*?)\n  \}\)/.exec(src)
    expect(m, 'the session:load handler is there').not.toBeNull()
    expect(m![1]).toContain('return sessionDurability.loadNewest()')
  })

  it('the main window is handed to lookWhenFront, once, where it is made; the window sends nothing to ask for it', () => {
    expect(src.match(/lookWhenFront\(/g)).toHaveLength(1)
    expect(src).toMatch(/lookWhenFront\(mainWindow\)/)
  })
})
