// 2.1.3-beta.25 plan phase 3 (aicc_planning#481): every Conductor tool over
// the relay for a Codex session on another machine, served as the tab's own
// session. The tab's connection carries the relay's tool streams
// (src/main/session-helper/tool-links.ts, through remote-helper/signals.ts),
// and each is served as the app serves it (ipc/remote-machines-handlers.ts:
// the tab's record for its provider, then serveToolStream), so each door acts
// for the tab and never for a session a call names:
//  - canvas: canvas_snapshot reads the tab's own canvas;
//  - browser: open_in_app_browser pushes to the tab's own browser pane, and
//    refuses another session;
//  - vision: a vision call drives the tab's own browser target;
//  - review: claude_review is the tab's own, and runs nothing on this
//    computer for a tab on another machine (a review there is phase 4).
// No port: node's http.createServer is a stand-in, as in
// conductor-mcp-tool-stream.test.ts.
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

const standIn = vi.hoisted(() => ({ listens: 0 }))
vi.mock('http', async (importOriginal) => {
  const real = await importOriginal<typeof import('http')>()
  const createServer = () => ({
    listen: (_port: number, _host: string, done: () => void) => { standIn.listens++; done() },
    on: () => {},
    close: (done?: () => void) => { done?.() },
    address: () => ({ port: 0 }),
  })
  return { ...real, default: { ...real, createServer }, createServer }
})
vi.mock('../../../src/main/vision-manager', () => ({
  startGlobalVision: vi.fn(), stopGlobalVision: vi.fn(), isGlobalVisionRunning: vi.fn(() => false),
  getGlobalVisionConfig: vi.fn(), cleanupLegacyVisionMarkers: vi.fn(), getGlobalManager: vi.fn(() => null), launchBrowser: vi.fn(),
}))
// Codex is set up and Claude can review: a Codex record is offered claude_review.
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => ({ codexEnabled: true, codexAnswered: true })),
  readConfigChecked: vi.fn(() => ({ value: { codexEnabled: true, codexAnswered: true }, outcome: 'ok' })),
  saveConfig: vi.fn(),
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ reviewReady: () => true }) }))
vi.mock('../../../src/main/update-watcher', () => ({ isPackagedApp: () => false, getProjectRootPath: vi.fn(() => ''), hasSourcePath: vi.fn(() => false) }))
const tmp = vi.hoisted(() => ({ dir: '' }))
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  tmp.dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-remote-doors-'))
  return { getResourcesDirectory: () => tmp.dir }
})
afterAll(() => {
  if (path.basename(tmp.dir).startsWith('ccc-remote-doors-')) fs.rmSync(tmp.dir, { recursive: true, force: true })
})
const pushed = vi.hoisted(() => vi.fn((_win: unknown, _sessionId: string, _url: string) => true))
vi.mock('../../../src/main/webview-manager', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/webview-manager')>()),
  pushAgentUrlToWebview: pushed,
}))
// The canvas each session reads: none open, and which session asked.
const canvasAsked = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/canvas/canvas-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/canvas/canvas-store')>()),
  getCanvasStateForSession: (sessionId: string) => { canvasAsked.push(sessionId); return null },
  getAgentCanvasStateForSession: (sessionId: string) => { canvasAsked.push(sessionId); return null },
}))

const server = await import('../../../src/main/conductor-mcp-server')
const { RemoteSignals } = await import('../../../src/main/remote-helper/signals')
const { codexRemoteLaunch, CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_STATUS_KEEP } = await import('../../../src/main/providers/codex/remote-launch')
type RemoteSignalDeps = import('../../../src/main/remote-helper/signals').RemoteSignalDeps
type HolderConnection = import('../../../src/main/session-helper/connection').HolderConnection

type Json = Record<string, any>
const TAB = 'tab-codex-remote-doors'
const OTHER = 'tab-someone-else'

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}

/** The tab's connection to its holder: the relay's streams come on it, and
 *  what the tool host sends on a stream is kept. */
function tabConnection() {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const sent = new Map<number, Json[]>()
  const conn = {
    on: (name: string, fn: (...args: unknown[]) => void) => { listeners.set(name, [...(listeners.get(name) ?? []), fn]) },
    sendMcp: (stream: number, m: Json) => { sent.set(stream, [...(sent.get(stream) ?? []), m]); return 'sent' },
    closeMcp: () => {},
  } as unknown as HolderConnection
  const emit = (name: string, ...args: unknown[]): void => { for (const fn of listeners.get(name) ?? []) fn(...args) }
  return {
    conn,
    open: (stream: number) => emit('mcpOpen', stream),
    async call(stream: number, id: number, method: string, params: Json = {}): Promise<Json> {
      emit('mcp', stream, { jsonrpc: '2.0', id, method, params })
      await until(() => (sent.get(stream) ?? []).some((m) => m.id === id), `the answer to ${method}`)
      return (sent.get(stream) ?? []).find((m) => m.id === id)!
    },
    notify: (stream: number, method: string) => emit('mcp', stream, { jsonrpc: '2.0', method }),
    close: () => emit('close'),
  }
}

/** The tab's signals as the remote helper module makes them, its tool
 *  streams served as ipc/remote-machines-handlers.ts serves them. */
function codexTab() {
  const t = tabConnection()
  const deps: RemoteSignalDeps = {
    toolsServed: () => true,
    status: () => {},
    event: () => {},
    serve: (appPtyId, provider, link) => {
      server.recordHeldToolSession(appPtyId, provider === 'codex' ? 'codex' : 'claude')
      return server.serveToolStream(appPtyId, link)
    },
    ended: () => {},
  }
  const signals = new RemoteSignals({ appPtyId: TAB, provider: 'codex', via: codexRemoteLaunch, launch: { statusKeep: CODEX_REMOTE_STATUS_KEEP, hookKeep: CODEX_REMOTE_HOOK_KEEP }, tools: true, deps, log: () => {} })
  signals.connected(t.conn)
  return t
}

async function openStream(t: ReturnType<typeof tabConnection>, stream = 1): Promise<void> {
  t.open(stream)
  await t.call(stream, 1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'remote-doors-test', version: '0.0.0' } })
  t.notify(stream, 'notifications/initialized')
}

const textOf = (answer: Json): string => String(answer.result?.content?.[0]?.text ?? '')

const vision = {
  executeCommand: vi.fn(async (cmd: { command: string; args: string[]; sessionId?: string }) => ({ ok: true, data: { for: cmd.sessionId ?? null } })),
  isConnected: () => true, getBrowser: () => 'chrome', getDebugPort: () => 0,
}
let tab: ReturnType<typeof tabConnection> | null = null

beforeEach(async () => {
  pushed.mockClear()
  vision.executeCommand.mockClear()
  canvasAsked.length = 0
  await server.startMcpServer(0, () => vision as never, () => ({}) as never)
})
afterEach(() => {
  tab?.close()
  tab = null
  server.releaseMcpSessionProvider(TAB)
  server.stopMcpServer()
})

describe('a Codex tab on another machine: every Conductor tool over the relay, as its own session', () => {
  it('the relay\'s stream is served the Codex tool set, the four doors among them', async () => {
    tab = codexTab()
    await openStream(tab)
    const list = await tab.call(1, 2, 'tools/list')
    const names = (list.result.tools as Array<{ name: string }>).map((x) => x.name)
    expect(names).toEqual(expect.arrayContaining(['canvas_snapshot', 'canvas_render', 'open_in_app_browser', 'vision_navigate', 'claude_review']))
    expect(names).not.toContain('codex_review')
  })

  it('canvas: canvas_snapshot reads the tab\'s own canvas', async () => {
    tab = codexTab()
    await openStream(tab)
    const answer = await tab.call(1, 3, 'tools/call', { name: 'canvas_snapshot', arguments: {} })
    expect(answer.result).toBeDefined()
    expect(canvasAsked.length).toBeGreaterThan(0)
    expect(new Set(canvasAsked)).toEqual(new Set([TAB]))
  })

  it('browser: open_in_app_browser pushes to the tab\'s own pane, and refuses another session', async () => {
    tab = codexTab()
    await openStream(tab)
    const refused = await tab.call(1, 3, 'tools/call', { name: 'open_in_app_browser', arguments: { url: 'https://example.com/', sessionId: OTHER } })
    expect(refused.result.isError).toBe(true)
    expect(pushed).not.toHaveBeenCalled()
    const own = await tab.call(1, 4, 'tools/call', { name: 'open_in_app_browser', arguments: { url: 'https://example.com/' } })
    expect(own.result.isError).toBeFalsy()
    expect(pushed.mock.calls.map(([, sid, url]) => [sid, url])).toEqual([[TAB, 'https://example.com/']])
  })

  it('vision: a vision call drives the tab\'s own browser target', async () => {
    tab = codexTab()
    await openStream(tab)
    const nav = await tab.call(1, 3, 'tools/call', { name: 'vision_navigate', arguments: { url: 'https://example.com/' } })
    expect(JSON.parse(textOf(nav))).toEqual({ ok: true, data: { for: TAB } })
    expect(vision.executeCommand.mock.calls.map(([cmd]) => cmd.sessionId)).toEqual([TAB])
  })

  it('review: claude_review is the tab\'s own and runs nothing on this computer for a tab on another machine', async () => {
    tab = codexTab()
    await openStream(tab)
    const answer = await tab.call(1, 3, 'tools/call', { name: 'claude_review', arguments: { mode: 'working' } })
    expect(answer.result.isError).toBe(true)
    expect(textOf(answer)).toMatch(/not enabled for this session/)
  })
})
