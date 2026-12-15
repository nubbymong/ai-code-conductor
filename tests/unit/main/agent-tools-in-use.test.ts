/**
 * The Agent tools page's one new reading (2.1.3-beta.38): for each of its
 * rows (Vision, Agent Canvas, and, from 2.1.3-beta.39, one row for each
 * review tool, named by the saved switch it is offered under), the sessions
 * using it now.
 *
 *  - Where it lives: one field on the record the tool server already keeps
 *    per session launch, written at the wrapper every tool call passes, and
 *    gone with the record. A session counts for a row from its first call of
 *    one of that row's tools in its current launch until that launch ends.
 *  - One table says which row a tool name belongs to (conductor-tools-groups.ts),
 *    by the switch it is registered under; every other tool is in no row and
 *    is never noted. The table is closed against what the server registers.
 *  - One invoke channel, no argument, the app's window only: row keys and
 *    session ids, nothing else.
 *
 * A real listen on an ephemeral port, driven by the MCP SDK's own clients, as
 * conductor-mcp-review-switches.test.ts does. The second provider is named
 * through the provider list, as the teardown ledger names it.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const h = vi.hoisted(() => ({
  handlers: new Map<string, (...a: unknown[]) => unknown>(),
  exposed: {} as Record<string, any>,
  invoke: vi.fn(async () => undefined),
  settings: { value: {} as Record<string, unknown> },
  dir: '',
}))

vi.mock('electron', () => ({
  ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(ch, fn) }, on: vi.fn(), removeHandler: vi.fn() },
  BrowserWindow: class {},
  app: { getVersion: () => '9.9.9-test', getPath: () => h.dir, isPackaged: false, on: vi.fn() },
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => { h.exposed[name] = api } },
  ipcRenderer: { invoke: h.invoke, send: vi.fn(), on: vi.fn(), removeListener: vi.fn(), once: vi.fn(), off: vi.fn(), sendSync: vi.fn() },
  webContents: { fromId: () => null, getAllWebContents: () => [] },
  shell: { openExternal: vi.fn() },
}))

vi.mock('../../../src/main/vision-manager', () => ({
  startGlobalVision: vi.fn(),
  stopGlobalVision: vi.fn(),
  isGlobalVisionRunning: vi.fn(() => false),
  getGlobalVisionConfig: vi.fn(),
  cleanupLegacyVisionMarkers: vi.fn(),
  getGlobalManager: vi.fn(() => null),
  launchBrowser: vi.fn(),
}))

vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn((name: string) => (name === 'settings' ? h.settings.value : null)),
  readConfigChecked: vi.fn((name: string) => (name === 'settings' ? { value: h.settings.value, outcome: 'ok' } : { value: null, outcome: 'absent' })),
  saveConfig: vi.fn(),
}))

vi.mock('../../../src/main/update-watcher', () => ({
  isPackagedApp: () => false,
  getProjectRootPath: vi.fn(() => ''),
  hasSourcePath: vi.fn(() => false),
}))

vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  h.dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-agent-tools-'))
  return { getResourcesDirectory: () => h.dir }
})

// A review of either provider could run now: the switches decide here.
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ reviewReady: () => true }),
}))

const server = await import('../../../src/main/conductor-mcp-server')
const { AGENT_TOOL_ROWS, TOOLS_IN_NO_ROW, agentToolRowOf } = await import('../../../src/main/conductor-tools-groups')
const { IPC } = await import('../../../src/shared/ipc-channels')
const { registerAgentToolsHandlers } = await import('../../../src/main/ipc/agent-tools-handlers')
const { markAskLaunch, _resetAskLaunchesForTest } = await import('../../../src/main/ask-conductor/ask-sessions')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')

/** The provider whose sessions are offered the other review (its sessions
 *  reach the server on the /mcp route). */
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
/** The review rows, named by the saved switch their tool is offered under: the
 *  second provider's review is offered to the first provider's sessions, and
 *  the first provider's review to the second's. */
const REVIEW_SECOND = `${SECOND}Review`
const REVIEW_FIRST = `${DEFAULT_PROVIDER_ID}Review`
/** The second provider is on, and the user said so: its review is offered to
 *  the first provider's sessions. */
const SECOND_ON = { [`${SECOND}Enabled`]: true, [`${SECOND}Answered`]: true }

/** Sessions read as on another machine, through the session helper. */
const FAR = new Set<string>()

let port = 0
beforeAll(async () => {
  // Its own range, below 32768 where Linux's outgoing ports start.
  port = 30000 + Math.floor(Math.random() * 1000)
  server.setToolSessionWhere((sid) => (FAR.has(sid) ? 'helper' : 'local'))
  await server.startMcpServer(port, () => null)
})
afterAll(() => {
  server.stopMcpServer()
})
beforeEach(() => {
  h.settings.value = { ...SECOND_ON }
  _resetAskLaunchesForTest()
})

type Session = { client: Client; token: string }

/** A session of the first provider: its credential, then an SSE connection. */
async function firstSession(sessionId: string): Promise<Session> {
  const token = server.issueMcpSessionToken(sessionId, DEFAULT_PROVIDER_ID)
  const client = new Client({ name: 'agent-tools-first', version: '0.0.0' })
  await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${encodeURIComponent(sessionId)}&token=${token}`)))
  return { client, token }
}

/** A session of the second provider: its credential, then the /mcp route. */
async function secondSession(sessionId: string): Promise<Session> {
  const token = server.issueMcpSessionToken(sessionId, SECOND)
  const client = new Client({ name: 'agent-tools-second', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp?cccSessionId=${encodeURIComponent(sessionId)}`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  return { client, token }
}

async function listed(client: Client): Promise<string[]> {
  try {
    return (await client.listTools()).tools.map((t) => t.name)
  } catch (err) {
    if ((err as { code?: number }).code === -32601) return []
    throw err
  }
}

/** The arguments each called tool takes here (its handler answers at once). */
function argsFor(name: string): Record<string, unknown> {
  if (AGENT_TOOL_ROWS[REVIEW_FIRST].includes(name) || AGENT_TOOL_ROWS[REVIEW_SECOND].includes(name)) return { mode: 'working' }
  if (name === 'fetch_host_screenshot') return { filename: 'not-there.png' }
  if (name === 'open_in_app_browser') return { url: 'https://example.invalid/' }
  return {}
}

async function call(s: Session, name: string): Promise<void> {
  await s.client.callTool({ name, arguments: argsFor(name) })
}

/** The page's channel, asked as the app's window asks it. */
const mainFrame = { id: 'top' }
const webContents = { mainFrame }
const win = { isDestroyed: () => false, webContents }
registerAgentToolsHandlers(() => win as never)
const fromApp = { sender: webContents, senderFrame: mainFrame }
const ask = (...a: unknown[]) => h.handlers.get(IPC.AGENT_TOOLS_IN_USE)!(...a) as Promise<Record<string, string[]> | null> | Record<string, string[]> | null
const inUse = async () => (await ask(fromApp))!

describe('a tool call notes its row on the session\'s record', () => {
  it('a vision tool notes Vision, a canvas tool Agent Canvas, nothing else', async () => {
    const s = await firstSession('at-rows-1')
    try {
      expect((await inUse()).vision).not.toContain('at-rows-1')
      await call(s, 'vision_status')
      let now = await inUse()
      expect(now.vision).toContain('at-rows-1')
      expect(now.canvas).not.toContain('at-rows-1')
      expect(now[REVIEW_FIRST]).not.toContain('at-rows-1')
      expect(now[REVIEW_SECOND]).not.toContain('at-rows-1')
      await call(s, 'canvas_inbox')
      now = await inUse()
      expect(now.canvas).toContain('at-rows-1')
      // Each row once, however many calls.
      await call(s, 'vision_status')
      expect((await inUse()).vision.filter((id) => id === 'at-rows-1')).toHaveLength(1)
    } finally {
      await s.client.close()
      server.releaseMcpSessionProvider('at-rows-1')
    }
  })

  it('each review tool notes its own row, on the session of the provider it is offered to', async () => {
    const first = await firstSession('at-review-first')
    const second = await secondSession('at-review-second')
    const reviewTools = [...AGENT_TOOL_ROWS[REVIEW_FIRST], ...AGENT_TOOL_ROWS[REVIEW_SECOND]]
    try {
      const offered = [...await listed(first.client), ...await listed(second.client)].filter((n) => reviewTools.includes(n))
      // Both review tools are offered here, one to each provider's session.
      expect(offered.sort()).toEqual([...reviewTools].sort())
      for (const name of await listed(first.client)) if (reviewTools.includes(name)) await call(first, name)
      for (const name of await listed(second.client)) if (reviewTools.includes(name)) await call(second, name)
      const now = await inUse()
      // The first provider's session asked for the second provider's review,
      // and the second's for the first's: each row has its own session.
      expect(now[REVIEW_SECOND]).toContain('at-review-first')
      expect(now[REVIEW_SECOND]).not.toContain('at-review-second')
      expect(now[REVIEW_FIRST]).toContain('at-review-second')
      expect(now[REVIEW_FIRST]).not.toContain('at-review-first')
      expect(now.vision).not.toContain('at-review-first')
      expect(now.canvas).not.toContain('at-review-second')
    } finally {
      await first.client.close()
      await second.client.close()
      server.releaseMcpSessionProvider('at-review-first')
      server.releaseMcpSessionProvider('at-review-second')
    }
  })

  it('a session on another machine, through the session helper, is noted the same way', async () => {
    FAR.add('at-far-1')
    const s = await firstSession('at-far-1')
    try {
      await call(s, 'canvas_inbox')
      await call(s, 'vision_status')
      const now = await inUse()
      expect(now.canvas).toContain('at-far-1')
      expect(now.vision).toContain('at-far-1')
    } finally {
      await s.client.close()
      server.releaseMcpSessionProvider('at-far-1')
      FAR.delete('at-far-1')
    }
  })

  it('app_state, fetch_host_screenshot and a tool under the master alone note nothing', async () => {
    markAskLaunch('at-none-ask', null)
    const s = await firstSession('at-none-ask')
    try {
      const names = await listed(s.client)
      for (const name of ['app_state', 'fetch_host_screenshot', 'open_in_app_browser']) {
        expect(names, name).toContain(name)
        await call(s, name)
      }
      const now = await inUse()
      for (const row of ['vision', 'canvas', REVIEW_FIRST, REVIEW_SECOND]) expect(now[row], row).not.toContain('at-none-ask')
    } finally {
      await s.client.close()
      server.releaseMcpSessionProvider('at-none-ask')
    }
  })
})

describe('the note lives and ends with the launch\'s record', () => {
  it('a call for a session with no record notes nothing and makes none', async () => {
    server.noteAgentToolCall('at-ghost-1', 'vision_status', null)
    expect(server.mcpSessionStoresForTest('at-ghost-1').sessionRecords).toBe(false)
    expect((await inUse()).vision).not.toContain('at-ghost-1')
  })

  it('the record\'s release takes the note with it, and the next launch under the same id starts empty', async () => {
    let s = await firstSession('at-launch-1')
    await call(s, 'vision_status')
    await s.client.close()
    expect((await inUse()).vision).toContain('at-launch-1')
    server.releaseMcpSessionProvider('at-launch-1')
    expect((await inUse()).vision).not.toContain('at-launch-1')
    // The next launch under the same id: a record of its own, no row yet.
    s = await firstSession('at-launch-1')
    try {
      expect(server.mcpSessionStoresForTest('at-launch-1').sessionRecords).toBe(true)
      const now = await inUse()
      for (const row of ['vision', 'canvas', REVIEW_FIRST, REVIEW_SECOND]) expect(now[row], row).not.toContain('at-launch-1')
    } finally {
      await s.client.close()
      server.releaseMcpSessionProvider('at-launch-1')
    }
  })

  it('a later credential issue in the same launch keeps the note', async () => {
    const s = await firstSession('at-reissue-1')
    try {
      await call(s, 'canvas_inbox')
      server.issueMcpSessionToken('at-reissue-1', DEFAULT_PROVIDER_ID)
      server.recordHeldToolSession('at-reissue-1', DEFAULT_PROVIDER_ID)
      expect((await inUse()).canvas).toContain('at-reissue-1')
    } finally {
      await s.client.close()
      server.releaseMcpSessionProvider('at-reissue-1')
    }
  })

  it('a late call admitted under another launch of the same id never marks this one', async () => {
    const s = await firstSession('at-late-1')
    try {
      // Launch numbers start at 1 and are never given again: 0 is a launch
      // that is not this record's, as an earlier launch's is.
      server.noteAgentToolCall('at-late-1', 'vision_status', 0)
      expect((await inUse()).vision).not.toContain('at-late-1')
      // The record's own launch (no launch given: the record as it is) does.
      server.noteAgentToolCall('at-late-1', 'vision_status', null)
      expect((await inUse()).vision).toContain('at-late-1')
    } finally {
      await s.client.close()
      server.releaseMcpSessionProvider('at-late-1')
    }
  })
})

describe('the table of tool names is closed against what the server registers', () => {
  /** Every name a connection is offered, across the kinds of session there are. */
  async function registeredNames(): Promise<Set<string>> {
    markAskLaunch('at-closed-ask', null)
    const sessions = [await firstSession('at-closed-first'), await secondSession('at-closed-second'), await firstSession('at-closed-ask')]
    try {
      const names = new Set<string>()
      for (const s of sessions) for (const n of await listed(s.client)) names.add(n)
      return names
    } finally {
      for (const s of sessions) await s.client.close()
      for (const id of ['at-closed-first', 'at-closed-second', 'at-closed-ask']) server.releaseMcpSessionProvider(id)
    }
  }

  it('every registered name is in one row or in the no-row list, and every listed name is registered', async () => {
    const names = await registeredNames()
    expect(names.size).toBeGreaterThan(20)
    const rowNames = Object.values(AGENT_TOOL_ROWS).flat()
    const inTable = new Set([...rowNames, ...TOOLS_IN_NO_ROW])
    expect([...names].filter((n) => !inTable.has(n)), 'registered, in neither list').toEqual([])
    expect([...inTable].filter((n) => !names.has(n)), 'listed, never registered').toEqual([])
    // One place each.
    expect(new Set(rowNames).size).toBe(rowNames.length)
    expect(rowNames.filter((n) => TOOLS_IN_NO_ROW.includes(n))).toEqual([])
    expect(Object.keys(AGENT_TOOL_ROWS).sort()).toEqual(['canvas', REVIEW_FIRST, REVIEW_SECOND, 'vision'].sort())
    for (const n of TOOLS_IN_NO_ROW) expect(agentToolRowOf(n), n).toBeNull()
  })

  it('a row\'s tools are the ones its switch registers', async () => {
    h.settings.value = { ...SECOND_ON, conductorTools: { vision: false } }
    let names = await registeredNames()
    expect(AGENT_TOOL_ROWS.vision.filter((n) => names.has(n))).toEqual([])
    expect(AGENT_TOOL_ROWS.canvas.every((n) => names.has(n))).toBe(true)
    // 2.1.3-beta.39: Agent Canvas has no switch of its own, its tools follow
    // the master: a canvas off saved by an earlier build changes nothing.
    h.settings.value = { ...SECOND_ON, conductorTools: { canvas: false } }
    names = await registeredNames()
    expect(AGENT_TOOL_ROWS.canvas.every((n) => names.has(n))).toBe(true)
    expect(AGENT_TOOL_ROWS.vision.every((n) => names.has(n))).toBe(true)
    // Each review row is registered under its own switch.
    h.settings.value = { ...SECOND_ON, conductorTools: { [REVIEW_SECOND]: false } }
    names = await registeredNames()
    expect(AGENT_TOOL_ROWS[REVIEW_SECOND].filter((n) => names.has(n))).toEqual([])
    expect(AGENT_TOOL_ROWS[REVIEW_FIRST].every((n) => names.has(n))).toBe(true)
    h.settings.value = { ...SECOND_ON, conductorTools: { [REVIEW_FIRST]: false } }
    names = await registeredNames()
    expect(AGENT_TOOL_ROWS[REVIEW_FIRST].filter((n) => names.has(n))).toEqual([])
    expect(AGENT_TOOL_ROWS[REVIEW_SECOND].every((n) => names.has(n))).toBe(true)
    h.settings.value = { ...SECOND_ON, conductorTools: { [REVIEW_SECOND]: false, [REVIEW_FIRST]: false } }
    names = await registeredNames()
    expect([...AGENT_TOOL_ROWS[REVIEW_FIRST], ...AGENT_TOOL_ROWS[REVIEW_SECOND]].filter((n) => names.has(n))).toEqual([])
    expect(AGENT_TOOL_ROWS.vision.every((n) => names.has(n))).toBe(true)
  })
})

describe('the page\'s channel', () => {
  it('is one invoke channel of its own', () => {
    expect(IPC.AGENT_TOOLS_IN_USE).toBe('agentTools:inUse')
    expect(typeof h.handlers.get(IPC.AGENT_TOOLS_IN_USE)).toBe('function')
  })

  it('answers the four row keys and session ids, and nothing else', async () => {
    const s = await firstSession('at-answer-1')
    try {
      await call(s, 'vision_status')
      const answer = await inUse()
      expect(Object.keys(answer).sort()).toEqual(['canvas', REVIEW_FIRST, REVIEW_SECOND, 'vision'].sort())
      for (const ids of Object.values(answer)) {
        expect(Array.isArray(ids)).toBe(true)
        for (const id of ids) expect(typeof id).toBe('string')
      }
      expect(answer.vision).toContain('at-answer-1')
      // The values are session ids: no folder, no credential, no provider (a
      // review row's key names its switch, as the saved key does).
      const text = JSON.stringify(Object.values(answer))
      expect(text).not.toContain(h.dir)
      expect(text).not.toContain(process.cwd().replace(/\\/g, '\\\\'))
      expect(text).not.toContain(s.token)
      for (const p of PROVIDER_IDS) expect(text).not.toContain(p)
    } finally {
      await s.client.close()
      server.releaseMcpSessionProvider('at-answer-1')
    }
  })

  it('refuses another sender, a frame inside the window, a window that is gone, and an argument', async () => {
    expect(await ask({ sender: {}, senderFrame: mainFrame })).toBeNull()
    expect(await ask({ sender: webContents, senderFrame: { id: 'child' } })).toBeNull()
    expect(await ask(fromApp, 'at-answer-1')).toBeNull()
    const real = h.handlers
    h.handlers = new Map()
    registerAgentToolsHandlers(() => null)
    expect(await h.handlers.get(IPC.AGENT_TOOLS_IN_USE)!(fromApp)).toBeNull()
    h.handlers = real
  })

  it('the preload bridge invokes exactly that channel, with nothing', async () => {
    await import('../../../src/preload/index')
    const api = h.exposed.electronAPI as { agentTools: { inUse: () => Promise<unknown> } }
    h.invoke.mockClear()
    await api.agentTools.inUse()
    expect(h.invoke).toHaveBeenCalledTimes(1)
    expect(h.invoke).toHaveBeenCalledWith(IPC.AGENT_TOOLS_IN_USE)
  })
})
