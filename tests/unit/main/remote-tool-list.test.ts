// 2.1.3-beta.38 (the remote cutover, ADR-045; docs/remote/helper-threat-model.md
// section 3.5): the remote tool list (src/main/remote-helper/remote-tools.ts,
// with the review tools' rows beside their registrations), in both directions.
//  - Every tool the Conductor's server registers has a row, and every row
//    names a tool it registers (a source scan of src/main).
//  - A session read as remote (a tab through the session helper on another
//    machine, a tab on the usual SSH path, a session not known) is listed and
//    run only the tools its rows serve: an unlisted tool, and a listed one not
//    served (app_state), are neither listed nor run, and the log says why.
//  - A session on this computer is not gated: it is listed both.
//  - Nothing a remote tab had before the list is taken away: its list is a
//    local session's, but for the rows not served.
// Over a tool stream, as the session helper's manager hands one over (the
// stand-in of conductor-mcp-remote-review.test.ts: no port, nothing listens).

import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

const logLines = vi.hoisted(() => [] as string[])
vi.mock('../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/debug-logger')>()),
  logInfo: (...a: unknown[]) => { logLines.push(a.map(String).join(' ')) },
}))
vi.mock('http', async (importOriginal) => {
  const real = await importOriginal<typeof import('http')>()
  const createServer = () => ({ listen: (_port: number, _host: string, done: () => void) => { done() }, on: () => {}, close: () => {}, requestTimeout: 0 })
  return { ...real, default: { ...real, createServer }, createServer }
})
vi.mock('../../../src/main/vision-manager', () => ({
  startGlobalVision: vi.fn(), stopGlobalVision: vi.fn(), isGlobalVisionRunning: vi.fn(() => false), getGlobalVisionConfig: vi.fn(),
  cleanupLegacyVisionMarkers: vi.fn(), getGlobalManager: vi.fn(() => null), launchBrowser: vi.fn(),
}))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => ({})),
  readConfigChecked: vi.fn(() => ({ value: {}, outcome: 'ok' })),
  saveConfig: vi.fn(),
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ reviewReady: () => false }) }))
vi.mock('../../../src/main/update-watcher', () => ({ isPackagedApp: () => false, getProjectRootPath: vi.fn(() => ''), hasSourcePath: vi.fn(() => false) }))
// One tool no row names, registered beside the canvas tools on every
// connection, as a new tool would be before its row is written.
const UNLISTED = 'unlisted_probe_tool'
const unlistedRan = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../../src/main/canvas-mcp-tool', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/canvas-mcp-tool')>()
  return {
    ...real,
    registerCanvasTools: (srv: { tool: (...a: unknown[]) => unknown }, ...rest: unknown[]) => {
      ;(real.registerCanvasTools as (...a: unknown[]) => unknown)(srv, ...rest)
      srv.tool('unlisted_probe_tool', 'A tool with no row on the remote tool list.', {}, async () => {
        unlistedRan.count++
        return { content: [{ type: 'text' as const, text: 'ran' }] }
      })
    },
  }
})
const tmp = vi.hoisted(() => ({ dir: '' }))
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  tmp.dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-remote-tool-list-'))
  return { getResourcesDirectory: () => tmp.dir }
})
afterAll(() => {
  if (path.basename(tmp.dir).startsWith('ccc-remote-tool-list-')) fs.rmSync(tmp.dir, { recursive: true, force: true })
})

const server = await import('../../../src/main/conductor-mcp-server')
const { REMOTE_TOOLS, servedToRemote } = await import('../../../src/main/remote-helper/remote-tools')
const { APP_STATE_TOOL } = await import('../../../src/main/ask-conductor/app-state-tool')
const { markAskLaunch, _resetAskLaunchesForTest } = await import('../../../src/main/ask-conductor/ask-sessions')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')

type Json = Record<string, any>
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
async function until(cond: () => boolean, what: string, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await tick(5)
  }
}

class FakeLink {
  readonly sent: Json[] = []
  closed = false
  private onMessage: ((m: unknown) => void) | null = null
  private onClose: (() => void) | null = null
  send(m: Json): void { if (!this.closed) this.sent.push(m) }
  take(onMessage: (m: unknown) => void, onClose: () => void): void { this.onMessage = onMessage; this.onClose = onClose }
  close(): void { this.closed = true }
  endFromFarSide(): void { this.closed = true; this.onClose?.() }
  async call(id: number, method: string, params: Json = {}): Promise<Json> {
    this.onMessage?.({ jsonrpc: '2.0', id, method, params })
    await until(() => this.sent.some((m) => m.id === id), `the answer to ${method}`)
    return this.sent.find((m) => m.id === id)!
  }
  async tools(): Promise<string[]> {
    await this.call(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'remote-tool-list-test', version: '0.0.0' } })
    this.onMessage?.({ jsonrpc: '2.0', method: 'notifications/initialized' })
    return ((await this.call(2, 'tools/list')).result.tools as Array<{ name: string }>).map((t) => t.name)
  }
}

const links: FakeLink[] = []
/** Where each test session's CLI runs, as main's paste reading gives it. */
const WHERE: Record<string, 'local' | 'helper' | 'ssh'> = {
  'local-tab': 'local', 'ask-local': 'local', 'helper-tab': 'helper', 'ask-helper': 'helper', 'ssh-tab': 'ssh', 'ask-ssh': 'ssh',
}

beforeEach(async () => {
  logLines.length = 0
  unlistedRan.count = 0
  _resetAskLaunchesForTest()
  server.setToolSessionWhere((id) => WHERE[id] ?? null)
  await server.startMcpServer(0, () => null as never, () => ({}) as never)
})
afterEach(() => {
  server.stopMcpServer()
  server.setToolSessionWhere(() => null)
  for (const l of links.splice(0)) l.endFromFarSide()
})

function stream(sid: string): FakeLink {
  server.recordHeldToolSession(sid, DEFAULT_PROVIDER_ID as 'claude')
  const link = new FakeLink()
  links.push(link)
  expect(server.serveToolStream(sid, link)).toBe(true)
  return link
}

/** The second provider's review tool, named without naming it here. */
const OTHER_PROVIDER = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const REVIEW_NAMES = [`${OTHER_PROVIDER}_review`, `${DEFAULT_PROVIDER_ID}_review`]

// ── The list against the registrations (a source scan of src/main) ─────────
const SRC_MAIN = path.resolve(__dirname, '../../../src/main')
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    return e.isDirectory() ? sourceFiles(p) : /\.ts$/.test(e.name) ? [p] : []
  })
}
function registeredNames(): Set<string> {
  const names = new Set<string>()
  for (const file of sourceFiles(SRC_MAIN)) {
    const text = fs.readFileSync(file, 'utf8')
    for (const m of text.matchAll(/\bserver\.tool\(\s*'([A-Za-z_]+)'/g)) names.add(m[1])
    if (/\bserver\.tool\(\s*APP_STATE_TOOL\b/.test(text)) names.add(APP_STATE_TOOL)
  }
  return names
}

describe('the remote tool list: one row per registered tool, both ways', () => {
  const list = server.REMOTE_TOOL_LIST
  const names = list.map((r) => r.name)

  it('every tool the server registers has a row', () => {
    const registered = registeredNames()
    expect(registered.size).toBeGreaterThan(30)
    expect([...registered].filter((n) => !names.includes(n)), 'registered tools with no row').toEqual([])
  })

  it('every row names a tool the server registers, once', () => {
    const registered = registeredNames()
    expect(names.filter((n) => !registered.has(n)), 'rows naming no registered tool').toEqual([])
    expect(new Set(names).size).toBe(names.length)
  })

  it('each row has a class of section 3.5, and its argument rule in words', () => {
    for (const r of list) {
      expect(['local', 'browser', 'canvas', 'review'], r.name).toContain(r.class)
      expect(r.args.trim().length, r.name).toBeGreaterThan(3)
      expect(typeof r.servedToRemote, r.name).toBe('boolean')
    }
  })

  it('the review tools\' rows live beside their registrations, and the server joins them', () => {
    expect(REMOTE_TOOLS.map((r) => r.name).filter((n) => REVIEW_NAMES.includes(n))).toEqual([])
    for (const n of REVIEW_NAMES) expect(names, n).toContain(n)
  })

  it('served today: every row but app_state, which only Ask Conductor on this computer is offered', () => {
    expect(list.filter((r) => !r.servedToRemote).map((r) => r.name)).toEqual([APP_STATE_TOOL])
    expect(servedToRemote(list, APP_STATE_TOOL)).toBe(false)
    expect(servedToRemote(list, UNLISTED)).toBe(false)
  })
})

describe('the gate at the one tool wrapper', () => {
  it('a tab through the session helper on another machine: an unlisted tool is neither listed nor run, and the log says why', async () => {
    const link = stream('helper-tab')
    const tools = await link.tools()
    expect(tools).not.toContain(UNLISTED)
    expect(tools).toContain('vision_navigate')
    for (const n of tools) expect(servedToRemote(server.REMOTE_TOOL_LIST, n), n).toBe(true)
    const answer = await link.call(3, 'tools/call', { name: UNLISTED, arguments: {} })
    expect(answer.error ?? answer.result?.isError, 'the unlisted tool was run').toBeTruthy()
    expect(unlistedRan.count).toBe(0)
    expect(logLines.some((l) => l.includes(`sid=helper-tab: ${UNLISTED} has no row on the remote tool list`))).toBe(true)
  })

  it('a tab on the usual SSH path, and a session not known, are read as remote too', async () => {
    expect(await stream('ssh-tab').tools()).not.toContain(UNLISTED)
    expect(await stream('not-known-tab').tools()).not.toContain(UNLISTED)
    expect(server.remoteToolSession(null)).toBe(true)
  })

  it('a listed tool it does not serve (app_state) is not offered to a remote Ask Conductor session', async () => {
    markAskLaunch('ask-helper', '/res/ask-mod')
    markAskLaunch('ask-ssh', '/res/ask-mod')
    expect(await stream('ask-helper').tools()).not.toContain(APP_STATE_TOOL)
    expect(await stream('ask-ssh').tools()).not.toContain(APP_STATE_TOOL)
    expect(logLines.some((l) => l.includes(`sid=ask-helper: ${APP_STATE_TOOL} is not served to a session on another machine`))).toBe(true)
  })

  it('a session on this computer is not gated: the unlisted tool and app_state are both its', async () => {
    const link = stream('local-tab')
    expect(await link.tools()).toContain(UNLISTED)
    const answer = await link.call(3, 'tools/call', { name: UNLISTED, arguments: {} })
    expect(answer.result?.isError).toBeFalsy()
    expect(unlistedRan.count).toBe(1)
    markAskLaunch('ask-local', '/res/ask-mod')
    expect(await stream('ask-local').tools()).toContain(APP_STATE_TOOL)
    expect(logLines.filter((l) => l.includes('remote tool list'))).toEqual([])
  })

  it('nothing a remote tab had is taken away: its list is a local session\'s, but for what no row serves', async () => {
    const local = await stream('local-tab').tools()
    const remote = await stream('helper-tab').tools()
    expect(remote).toEqual(local.filter((n) => servedToRemote(server.REMOTE_TOOL_LIST, n)))
    expect(local.filter((n) => !remote.includes(n))).toEqual([UNLISTED])
  })
})
