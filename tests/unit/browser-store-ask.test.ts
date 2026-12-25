import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 2.1.3-beta.43 (lane WEBS43): the window asks for this computer's key store
 * before it shows a page of the built-in browser, and says whose page: a tab's
 * own, or an account's. The channel answers the app's own window, its main
 * frame only, and anyone else is told no without the key store being asked.
 */

const handlers = new Map<string, (e: unknown, ...args: unknown[]) => unknown>()
vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (e: unknown, ...args: unknown[]) => unknown) => { handlers.set(ch, fn) } },
  BrowserWindow: class {},
  shell: {},
}))
vi.mock('../../src/main/webview-manager', () => ({ sweepLeftoverWebviewProfiles: async () => 0 }))
vi.mock('../../src/main/session-state', () => ({ readSavedTabIds: async () => [] }))
vi.mock('../../src/main/account-web/account-pane', () => ({ closeAccountPane: vi.fn(), closeAllAccountPanes: vi.fn() }))
vi.mock('../../src/main/ipc/terminal-link-handlers', () => ({ ownAddressOfAnotherMachine: () => false }))
const door = vi.hoisted(() => ({ stands: 'open', asked: [] as unknown[], byRecord: false }))
vi.mock('../../src/main/browser-store/door', () => ({ openKeyStore: async (partition?: string) => { door.asked.push(partition); return door.stands }, keyDoorOpen: () => false, keptBackByItsRecord: () => door.byRecord }))
// Which accounts have a web sign-in on record, and whether the record file read through.
const records = vi.hoisted(() => ({ ok: true, ids: new Set<string>() }))
vi.mock('../../src/main/account-web/session-store', () => ({ readClaudeWebRecordsForSweep: () => (records.ok ? { ok: true, profiles: records.ids } : { ok: false, why: 'malformed' }) }))
vi.mock('../../src/main/account-web/codex-web-store', () => ({ readCodexWebRecordsForSweep: () => (records.ok ? { ok: true, accounts: records.ids } : { ok: false, why: 'malformed' }) }))

const { registerWebviewHandlers } = await import('../../src/main/ipc/webview-handlers')
const { IPC } = await import('../../src/shared/ipc-channels')

const mainFrame = {}
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
const ask = (event: unknown, page: unknown = { sessionId: 's1' }) => handlers.get(IPC.BROWSER_STORE_ASK)!(event, page)
const app = { sender: webContents, senderFrame: mainFrame }
const CODEX = `acct-${'a'.repeat(32)}`

beforeEach(() => {
  handlers.clear()
  Object.assign(door, { stands: 'open', asked: [], byRecord: false })
  Object.assign(records, { ok: true, ids: new Set<string>() })
  registerWebviewHandlers(() => win as never)
})

describe('browserStore:ask', () => {
  it("answers the app window with how the door stands", async () => {
    for (const stands of ['open', 'waiting', 'refused', 'other-kind']) {
      door.stands = stands
      expect(await ask(app)).toBe(stands)
    }
    expect(door.asked).toHaveLength(4)
  })

  it("asks about the page's own store", async () => {
    for (const page of [{ sessionId: 'Tab-1' }, { profileId: 'profile-abc' }, { accountId: CODEX }]) await ask(app, page)
    expect(door.asked).toEqual(['persist:webview-Tab-1', 'persist:claude-web-profile-abc', `persist:codex-web-${CODEX}`])
  })

  it('answers refused to a page it cannot name, and asks nothing', async () => {
    for (const page of [null, {}, { sessionId: '../x' }, { profileId: 'x' }, { accountId: 'profile-abc' }, { sessionId: 's1', profileId: 'profile-abc' }]) {
      expect(await ask(app, page), JSON.stringify(page)).toBe('refused')
    }
    expect(door.asked).toEqual([])
  })

  // 2.1.3-beta.44: a key store that is gone for good leaves an account whose page was opened and never signed in closed
  // for nothing. Its page offers Start again; anything a sign-in may be on keeps its refusal.
  it("says nothing is kept for an account's page closed for its key store with no sign-in on record", async () => {
    Object.assign(door, { stands: 'refused', byRecord: true })
    expect(await ask(app, { profileId: 'profile-abc' })).toBe('nothing-kept')
    expect(await ask(app, { accountId: CODEX })).toBe('nothing-kept')
    // A tab's own browser may hold a sign-in no record knows of.
    expect(await ask(app, { sessionId: 's1' })).toBe('refused')
  })

  it('keeps the refusal where a sign-in is on record, where the records do not read, and where the refusal is not the record of the store', async () => {
    Object.assign(door, { stands: 'refused', byRecord: true })
    records.ids = new Set(['profile-abc', CODEX])
    expect(await ask(app, { profileId: 'profile-abc' })).toBe('refused')
    expect(await ask(app, { accountId: CODEX })).toBe('refused')
    Object.assign(records, { ok: false, ids: new Set<string>() })
    expect(await ask(app, { profileId: 'profile-abc' })).toBe('refused')
    expect(await ask(app, { accountId: CODEX })).toBe('refused')
    records.ok = true
    door.byRecord = false
    expect(await ask(app, { profileId: 'profile-abc' })).toBe('refused')
    // Another standing is answered as it is.
    Object.assign(door, { stands: 'other-kind', byRecord: true })
    expect(await ask(app, { profileId: 'profile-abc' })).toBe('other-kind')
  })

  it('answers refused to anyone else, and asks nothing', async () => {
    expect(await ask({ sender: {}, senderFrame: mainFrame })).toBe('refused')
    expect(await ask({ sender: webContents, senderFrame: {} })).toBe('refused')
    expect(door.asked).toEqual([])
  })
})
