// @vitest-environment node
//
// 2.1.3-beta.43 (FLT43 PR 6): the browser profiles of tabs that are gone.
//
// Each tab's browser pane keeps a profile folder, `webview-<tab id>`, under the
// app's own Partitions folder, and only a close by the user removed it: a crash,
// or a tab not opened again, left it on disk for good. At start the app now
// removes every such folder whose id the saved state does not hold. It is the
// one place here that deletes the user's data, so what matters is what it keeps:
// every tab and every card of the saved state, everything that is not this app's
// pane profile, and everything whatever it cannot be sure of.
//
// The real sweep and the real reader of the saved state, over real folders in a
// temporary place of this test's own. Nothing outside it is named.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

const h = vi.hoisted(() => ({ sessionData: '', userData: '', resources: '', packaged: true }))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'userData' ? h.userData : h.sessionData),
    get isPackaged() { return h.packaged },
  },
  BrowserWindow: class {},
  // Enough of a view and its partition for a browser pane to open.
  WebContentsView: class {
    webContents = { on: () => {}, setWindowOpenHandler: () => {}, loadURL: () => Promise.resolve(), close: () => {} }
    setBounds(): void {}
  },
  net: { request: vi.fn() },
  safeStorage: { encryptStringAsync: () => Promise.resolve(Buffer.from('v10x')) },
  session: { fromPartition: () => ({ setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {}, setDevicePermissionHandler: () => {}, on: () => {} }) },
}))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/config-manager', () => ({
  getConfigDir: () => path.join(h.resources, 'CONFIG'),
  ensureConfigDir: () => {},
  migrateConfigToProviderShape: (s: unknown) => s,
}))
vi.mock('../../../src/main/account-profiles', () => ({ forgetHardenedDir: vi.fn() }))
/** The stores the door to the kept stores was asked to remove, and what a test does before one goes: the real door does the work. */
const removals = vi.hoisted(() => ({ asked: [] as string[], before: null as null | ((partition: string) => Promise<void>) }))
vi.mock('../../../src/main/browser-store/door', async (importOriginal) => {
  const door = await importOriginal<typeof import('../../../src/main/browser-store/door')>()
  return { ...door, removeKeptStore: async (partition: string) => { removals.asked.push(partition); await removals.before?.(partition); return door.removeKeptStore(partition) } }
})

import { sweepLeftoverWebviewProfiles, openWebview, closeWebview } from '../../../src/main/webview-manager'
import { openKeyStore } from '../../../src/main/browser-store/door'
import { readSavedTabIds } from '../../../src/main/session-state'
import { logInfo } from '../../../src/main/debug-logger'

let root = ''
const partitions = () => path.join(h.sessionData, 'Partitions')
const stateFile = () => path.join(h.resources, 'CONFIG', 'session-state.json')
const folder = (name: string) => path.join(partitions(), name)

/** A profile as Chromium leaves one: a folder with something in it. */
function profile(name: string): string {
  const dir = folder(name)
  fs.mkdirSync(path.join(dir, 'Network'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'Network', 'Cookies'), 'cookie-bytes')
  return dir
}

const tab = (id: string) => ({ id, provider: 'claude', label: 'a tab' })
const card = (sessionId: string) => ({ sessionId, host: 'h', username: 'u', remotePath: '/p' })

function save(state: unknown): void {
  fs.writeFileSync(stateFile(), typeof state === 'string' ? state : JSON.stringify(state))
}

const sweep = () => sweepLeftoverWebviewProfiles(readSavedTabIds)

const opened: string[] = []
/** A browser pane opened for the tab, in a window that takes it. */
async function openPane(id: string): Promise<void> {
  const window = { isDestroyed: () => false, contentView: { addChildView: () => {}, removeChildView: () => {}, children: [] }, webContents: { send: () => {} } }
  opened.push(id)
  // The pane asks for the key store before it opens anything.
  await openKeyStore()
  expect(await openWebview(window as never, id, 'https://example.com/', { x: 0, y: 0, width: 10, height: 10 })).toBe(true)
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-leftover-'))
  h.sessionData = path.join(root, 'sessionData')
  h.userData = path.join(root, 'userData')
  h.resources = path.join(root, 'resources')
  h.packaged = true
  fs.mkdirSync(partitions(), { recursive: true })
  fs.mkdirSync(path.dirname(stateFile()), { recursive: true })
  vi.mocked(logInfo).mockClear()
  Object.assign(removals, { asked: [], before: null })
})

afterEach(() => {
  for (const id of opened.splice(0)) closeWebview(id)
  vi.restoreAllMocks()
  if (root.startsWith(path.join(os.tmpdir(), 'ccc-leftover-'))) fs.rmSync(root, { recursive: true, force: true })
})

describe('the start removes the browser profiles of tabs that are gone', () => {
  it('keeps a saved tab, a card of another machine and a tab not opened yet, and removes the rest', async () => {
    save({ sessions: [tab('aaaa'), tab('bbbb')], detachedRemotes: [card('cccc')], activeSessionId: 'aaaa', savedAt: 1 })
    for (const n of ['webview-aaaa', 'webview-bbbb', 'webview-cccc', 'webview-dead1', 'webview-dead2']) profile(n)

    expect(await sweep()).toBe(2)

    expect(fs.existsSync(folder('webview-aaaa'))).toBe(true)
    expect(fs.existsSync(folder('webview-bbbb'))).toBe(true)
    expect(fs.existsSync(folder('webview-cccc'))).toBe(true)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(false)
    expect(fs.existsSync(folder('webview-dead2'))).toBe(false)
    // A count, never an id of a path and never a folder's place.
    expect(vi.mocked(logInfo).mock.calls.map((c) => c[0])).toEqual(['[webview] removed 2 browser profile(s) of tabs that are gone'])
  })

  it('removes each of them through the door to the kept stores, which opens none until its removal has ended', async () => {
    save({ sessions: [tab('aaaa')], detachedRemotes: [], savedAt: 1 })
    for (const n of ['webview-aaaa', 'webview-dead1', 'webview-dead2']) profile(n)

    expect(await sweep()).toBe(2)

    expect([...removals.asked].sort()).toEqual(['persist:webview-dead1', 'persist:webview-dead2'])
  })

  it('keeps a profile whose folder name Chromium wrote in lower case', async () => {
    save({ sessions: [tab('Ab12Cd')], detachedRemotes: [], savedAt: 1 })
    profile('webview-ab12cd')

    expect(await sweep()).toBe(0)

    expect(fs.existsSync(folder('webview-ab12cd'))).toBe(true)
  })

  it('touches no account sign-in profile and no other folder or file', async () => {
    save({ sessions: [tab('aaaa')], detachedRemotes: [], savedAt: 1 })
    for (const n of ['claude-web-aaaa1111', 'codex-web-acct', 'webviewx', 'something', 'webview-', 'webview-a.b']) profile(n)
    fs.writeFileSync(folder('webview-file'), 'a file, not a folder')

    expect(await sweep()).toBe(0)

    for (const n of ['claude-web-aaaa1111', 'codex-web-acct', 'webviewx', 'something', 'webview-', 'webview-a.b', 'webview-file']) {
      expect(fs.existsSync(folder(n)), n).toBe(true)
    }
  })
})

describe('the start removes nothing when the saved list cannot be known', () => {
  const orphan = () => profile('webview-dead1')

  it('no saved state at all', async () => {
    orphan()
    expect(await sweep()).toBe(0)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(true)
  })

  it('a saved state that cannot be read', async () => {
    fs.mkdirSync(stateFile())
    orphan()
    expect(await sweep()).toBe(0)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(true)
  })

  it.each([
    ['a file that does not parse', '{"sessions": ['],
    ['a file that is not an object', '42'],
    ['a list of tabs that is not a list', { sessions: {}, detachedRemotes: [], savedAt: 1 }],
    ['no list of cards, as an earlier version wrote it', { sessions: [tab('aaaa')], savedAt: 1 }],
    ['a tab with no provider, as an earlier version wrote it', { sessions: [{ id: 'aaaa' }], detachedRemotes: [], savedAt: 1 }],
    ['a tab with no id', { sessions: [{ provider: 'claude' }], detachedRemotes: [], savedAt: 1 }],
    ['an entry that is not a tab', { sessions: [null], detachedRemotes: [], savedAt: 1 }],
    ['a card with no session id', { sessions: [], detachedRemotes: [{ host: 'h' }], savedAt: 1 }],
    ['no time of saving', { sessions: [], detachedRemotes: [] }],
  ])('%s', async (_what, state) => {
    save(state)
    orphan()
    expect(await readSavedTabIds()).toBeNull()
    expect(await sweep()).toBe(0)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(true)
  })

  it('a clear the user asked for is still owed', async () => {
    save({ sessions: [tab('aaaa')], detachedRemotes: [], savedAt: 1 })
    fs.writeFileSync(`${stateFile()}.clear-owed`, JSON.stringify({ clearedAt: Date.now() }))
    orphan()
    expect(await readSavedTabIds()).toBeNull()
    expect(await sweep()).toBe(0)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(true)
  })

  it('an empty list of tabs is a list: every profile goes', async () => {
    save({ sessions: [], detachedRemotes: [], activeSessionId: null, savedAt: 1 })
    orphan()
    expect(await sweep()).toBe(1)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(false)
  })
})

describe('the start never removes from a folder that may not be its own', () => {
  beforeEach(() => save({ sessions: [], detachedRemotes: [], savedAt: 1 }))

  it('removes nothing in a dev run whose browser data is the installed app\'s', async () => {
    h.packaged = false
    h.userData = h.sessionData
    profile('webview-dead1')

    expect(await sweep()).toBe(0)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(true)
  })

  it('sweeps a dev run whose browser data is its own', async () => {
    h.packaged = false
    profile('webview-dead1')

    expect(await sweep()).toBe(1)
  })

  it('does nothing, and does not fail, with no Partitions folder', async () => {
    fs.rmSync(partitions(), { recursive: true, force: true })
    expect(await sweep()).toBe(0)
  })

  it('leaves the profile of a tab whose browser pane is open, saved or not', async () => {
    profile('webview-dead1')
    await openPane('dead1')

    expect(await sweep()).toBe(0)
    expect(fs.existsSync(folder('webview-dead1'))).toBe(true)
  })

  it('looks at the open panes again before each folder goes: one opened while another folder was removed stays', async () => {
    profile('webview-dead1')
    profile('webview-dead2')
    removals.before = async (partition) => {
      if (removals.asked.length === 1) await openPane(partition.endsWith('dead1') ? 'dead2' : 'dead1')
    }

    expect(await sweep()).toBe(1)
    expect([fs.existsSync(folder('webview-dead1')), fs.existsSync(folder('webview-dead2'))].filter(Boolean)).toHaveLength(1)
  })

  it('leaves a profile made while it was reading the saved list', async () => {
    profile('webview-dead1')
    const got = await sweepLeftoverWebviewProfiles(async () => {
      // A tab opened after the folders were listed makes its profile now.
      profile('webview-newtab')
      return []
    })

    expect(got).toBe(1)
    expect(fs.existsSync(folder('webview-newtab'))).toBe(true)
  })
})
