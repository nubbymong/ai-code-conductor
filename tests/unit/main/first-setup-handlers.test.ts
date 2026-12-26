// The channels of the one short setup (src/main/ipc/first-setup-handlers.ts): each answers only the app's own window
// (its main frame), each takes only what its schema names, and what it does goes through the modules behind it. No
// installer, sign-in, dialog or folder is real here.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, payload?: unknown) => Promise<unknown>>(),
  runs: [] as Array<{ request: unknown; listener: { line(t: string): void; ended(o: string): void }; ports: { offeredUpdates(id: string): unknown } }>,
  stops: 0,
  picked: { canceled: false, filePaths: ['/picked'] },
  chosen: { ok: true, restart: true } as unknown,
  dirs: [] as string[],
  screen: [] as string[],
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: (e: unknown, payload?: unknown) => Promise<unknown>) => h.handlers.set(channel, fn) },
  dialog: { showOpenDialog: async () => h.picked },
}))
vi.mock('../../../src/main/assistant-run', () => ({
  REAL_PORTS: { platform: 'linux', offeredUpdates: () => [] },
  startAssistantRun: (request: unknown, listener: never, ports: never) => { h.runs.push({ request, listener, ports }); return { started: true } },
  stopAssistantRun: () => { h.stops++ },
}))
vi.mock('../../../src/main/first-setup-folder', () => ({
  firstSetupFolder: () => ({ dir: '/data', isDefault: true, canChange: true }),
  chooseSetupFolder: async (dir: string) => { h.dirs.push(dir); return h.chosen },
  computerName: () => 'studio-pc',
  folderThere: async (dir: string) => dir === '/there',
  recordFoldersInUse: () => { h.dirs.push('recorded'); return true },
}))

vi.mock('../../../src/main/mac-permission', () => ({
  realScreenDeps: () => ({}),
  screenPermission: async () => { h.screen.push('read'); return 'none' },
  askScreenPermission: async () => { h.screen.push('ask'); return 'asked' },
  openScreenSettings: async () => { h.screen.push('open') },
}))

const { registerFirstSetupHandlers } = await import('../../../src/main/ipc/first-setup-handlers')
const { IPC } = await import('../../../src/shared/ipc-channels')

const ASKED = Object.entries(IPC).filter(([key]) => key.startsWith('FIRST_SETUP_') && !/_(LINE|ENDED)$/.test(key)).map(([, channel]) => channel)

/** The app's window, its main frame, and a service that notes what it is asked. */
function world(o: { service?: boolean } = {}) {
  const sent: Array<[string, unknown]> = []
  const gone: Array<() => void> = []
  const mainFrame = {}
  const webContents = {
    id: 7, mainFrame, isDestroyed: () => false,
    send: (channel: string, data: unknown) => { sent.push([channel, data]) },
    once: (_name: string, fn: () => void) => { gone.push(fn) },
    on: (_name: string, fn: () => void) => { gone.push(fn) },
  }
  const window = { isDestroyed: () => false, webContents }
  const service = {
    asked: [] as unknown[],
    installRecipes: () => [{ id: 'listed' }],
    firstSignIn: async (input: unknown, senderId: number, onOutput: (t: string) => void) => {
      service.asked.push(['signIn', input, senderId])
      onOutput('Open the address')
      return { ok: true, signIn: { outcome: 'signed-in', who: { checked: false } } }
    },
    cancelFirstSignIn: (input: unknown, senderId: number) => { service.asked.push(['cancel', input, senderId]); return { ok: true } },
    releaseRenderer: (id: number) => { service.asked.push(['release', id]) },
  }
  let restarts = 0
  h.handlers.clear()
  registerFirstSetupHandlers({
    getWindow: () => window as never,
    getService: () => (o.service === false ? null : service as never),
    restart: () => { restarts++ },
  })
  const own = { sender: webContents, senderFrame: mainFrame }
  const call = (channel: string, payload?: unknown, event: unknown = own) => h.handlers.get(channel)!(event, payload)
  return { call, own, webContents, mainFrame, sent, gone, service, restarts: () => restarts }
}

const RUN = { providerId: 'claude', recipeId: 'claude-npm-install', method: 'package-manager' }
const PAYLOADS: Record<string, unknown> = {
  [IPC.FIRST_SETUP_RUN]: RUN,
  [IPC.FIRST_SETUP_STOP_RUN]: undefined,
  [IPC.FIRST_SETUP_SIGN_IN]: { providerId: 'codex' },
  [IPC.FIRST_SETUP_CANCEL_SIGN_IN]: { providerId: 'codex' },
  [IPC.FIRST_SETUP_FOLDER]: undefined,
  [IPC.FIRST_SETUP_PICK_FOLDER]: undefined,
  [IPC.FIRST_SETUP_USE_FOLDER]: { dir: '/chosen' },
  [IPC.FIRST_SETUP_COMPUTER_NAME]: undefined,
  [IPC.FIRST_SETUP_FOLDER_THERE]: { dir: '/there' },
  [IPC.FIRST_SETUP_SCREEN]: undefined,
  [IPC.FIRST_SETUP_ASK_SCREEN]: undefined,
  [IPC.FIRST_SETUP_SCREEN_SETTINGS]: undefined,
  [IPC.FIRST_SETUP_REOPEN]: undefined,
  [IPC.FIRST_SETUP_FINISHED]: undefined,
}

beforeEach(() => { h.runs.length = 0; h.stops = 0; h.dirs.length = 0; h.screen.length = 0; h.chosen = { ok: true, restart: true } })

describe('the channels of the setup', () => {
  it('are all registered', () => {
    world()
    expect(ASKED.length).toBeGreaterThan(0)
    expect([...h.handlers.keys()].sort()).toEqual([...ASKED].sort())
    expect(Object.keys(PAYLOADS).sort()).toEqual([...ASKED].sort())
  })

  it.each(ASKED)('%s refuses every sender but the app\'s own window, and does nothing', async (channel) => {
    const w = world()
    const others: unknown[] = [
      { sender: { id: 9 }, senderFrame: w.mainFrame },
      { sender: w.webContents, senderFrame: {} },
      { sender: w.webContents, senderFrame: null },
    ]
    for (const event of others) await expect(w.call(channel, PAYLOADS[channel], event)).rejects.toThrow('refused')
    expect([h.runs.length, h.stops, h.dirs.length, w.service.asked.length, w.restarts()]).toEqual([0, 0, 0, 0, 0])
  })

  it.each(ASKED)('%s takes only what its schema names', async (channel) => {
    const w = world()
    const named = PAYLOADS[channel] as Record<string, unknown> | undefined
    const bad: unknown[] = named === undefined ? [{}, 'x', 1] : [undefined, null, 'x', { ...named, more: 1 }, {}]
    for (const payload of bad) await expect(w.call(channel, payload), JSON.stringify(payload)).rejects.toThrow('refused')
    expect([h.runs.length, h.stops, h.dirs.length, w.service.asked.length]).toEqual([0, 0, 0, 0])
  })

  it('refuses an assistant and a method that are none', async () => {
    const w = world()
    for (const payload of [{ ...RUN, providerId: 'other' }, { ...RUN, method: 'shell' }, { ...RUN, recipeId: 'x'.repeat(200) }]) {
      await expect(w.call(IPC.FIRST_SETUP_RUN, payload)).rejects.toThrow('refused')
    }
  })
})

describe('an installer run', () => {
  it('is started by name, with the accounts service\'s list for an update, and told to the asking window', async () => {
    const w = world()
    expect(await w.call(IPC.FIRST_SETUP_RUN, RUN)).toEqual({ started: true })

    expect(h.runs[0].request).toEqual(RUN)
    expect(h.runs[0].ports.offeredUpdates('claude')).toEqual([{ id: 'listed' }])
    h.runs[0].listener.line('added 1 package')
    h.runs[0].listener.ended('installed')
    expect(w.sent).toEqual([
      [IPC.FIRST_SETUP_RUN_LINE, { providerId: 'claude', line: 'added 1 package' }],
      [IPC.FIRST_SETUP_RUN_ENDED, { providerId: 'claude', outcome: 'installed' }],
    ])
  })

  it('has no update to run without an accounts service', async () => {
    const w = world({ service: false })
    await w.call(IPC.FIRST_SETUP_RUN, RUN)
    expect(h.runs[0].ports.offeredUpdates('claude')).toEqual([])
  })

  it('is stopped when the window that asked goes away, with the sign-in it started', async () => {
    const w = world()
    await w.call(IPC.FIRST_SETUP_RUN, RUN)
    for (const gone of w.gone) gone()
    expect(h.stops).toBeGreaterThan(0)
    expect(w.service.asked).toContainEqual(['release', 7])
  })
})

describe('the first sign-in', () => {
  it('goes to the accounts service for the asking window, and its lines back to it', async () => {
    const w = world()
    expect(await w.call(IPC.FIRST_SETUP_SIGN_IN, { providerId: 'codex' })).toEqual({ ok: true, signIn: { outcome: 'signed-in', who: { checked: false } } })
    expect(await w.call(IPC.FIRST_SETUP_CANCEL_SIGN_IN, { providerId: 'codex' })).toEqual({ ok: true })

    expect(w.service.asked).toEqual([['signIn', { providerId: 'codex' }, 7], ['cancel', { providerId: 'codex' }, 7]])
    expect(w.sent).toEqual([[IPC.FIRST_SETUP_SIGN_IN_LINE, { providerId: 'codex', line: 'Open the address' }]])
  })

  it('says the accounts list is not there when there is no service', async () => {
    const w = world({ service: false })
    expect(await w.call(IPC.FIRST_SETUP_SIGN_IN, { providerId: 'codex' })).toMatchObject({ ok: false, code: 'registry-unavailable' })
  })
})

describe('the folder and the two reads', () => {
  it('writes down the folders in use when the setup is done', async () => {
    const w = world()
    expect(await w.call(IPC.FIRST_SETUP_FINISHED)).toBe(true)
    expect(h.dirs).toContain('recorded')
  })

  it('answers the folder, the picked folder, the computer\'s name and whether a folder is there', async () => {
    const w = world()
    expect(await w.call(IPC.FIRST_SETUP_FOLDER)).toEqual({ dir: '/data', isDefault: true, canChange: true })
    expect(await w.call(IPC.FIRST_SETUP_PICK_FOLDER)).toBe('/picked')
    h.picked = { canceled: true, filePaths: [] }
    expect(await w.call(IPC.FIRST_SETUP_PICK_FOLDER)).toBeNull()
    expect(await w.call(IPC.FIRST_SETUP_COMPUTER_NAME)).toBe('studio-pc')
    expect(await w.call(IPC.FIRST_SETUP_FOLDER_THERE, { dir: '/there' })).toBe(true)
    expect(await w.call(IPC.FIRST_SETUP_FOLDER_THERE, { dir: '/gone' })).toBe(false)
  })

  it('starts the app again only for a choice that changes the folder', async () => {
    vi.useFakeTimers()
    try {
      const w = world()
      expect(await w.call(IPC.FIRST_SETUP_USE_FOLDER, { dir: '/chosen' })).toEqual({ ok: true, restart: true })
      await vi.runAllTimersAsync()
      expect([h.dirs, w.restarts()]).toEqual([['/chosen'], 1])

      for (const answer of [{ ok: true, restart: false }, { ok: false, why: 'not-empty' }]) {
        h.chosen = answer
        expect(await w.call(IPC.FIRST_SETUP_USE_FOLDER, { dir: '/chosen' })).toEqual(answer)
      }
      await vi.runAllTimersAsync()
      expect(w.restarts()).toBe(1)
    } finally { vi.useRealTimers() }
  })
})

describe('the Mac\'s permissions page', () => {
  it('reads Screen Recording, asks for it, opens its pane, and starts the app again only when pressed', async () => {
    vi.useFakeTimers()
    try {
      const w = world()
      expect(await w.call(IPC.FIRST_SETUP_SCREEN)).toMatchObject({ state: 'none' })
      expect(await w.call(IPC.FIRST_SETUP_ASK_SCREEN)).toMatchObject({ state: 'asked' })
      await w.call(IPC.FIRST_SETUP_SCREEN_SETTINGS)
      expect(h.screen).toEqual(['read', 'ask', 'open'])
      expect(w.restarts()).toBe(0)
      await w.call(IPC.FIRST_SETUP_REOPEN)
      await vi.runAllTimersAsync()
      expect(w.restarts()).toBe(1)
    } finally { vi.useRealTimers() }
  })
})
