// 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): the Conductor MCP
// server's read-only app_state tool (src/main/ask-conductor/app-state-tool.ts).
//  - Offered to an Ask Conductor session alone (its launch marked by
//    pty:spawn, ask-sessions.ts), on a connection the server authenticated as
//    that session, with the built-in tools on; any other session, and any
//    connection without the session's credential, is never offered it.
//  - It answers what the window last handed main, rebuilt by the allowlist:
//    a field the window did not mean to send (a token, a path, an address)
//    never reaches the session.
// A real listen on a loopback port of its own range (mcp-test-port.ts), driven by the MCP SDK's own SSE client,
// as a Claude Code session connects.
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { mcpTestPorts, startOnNextPort } from './mcp-test-port'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'

const settings: { value: Record<string, unknown> } = { value: {} }
/** The debug lines the server wrote (the per-call lines of its tool wrapper). */
const debugLines: string[] = []

vi.mock('../../../src/main/debug-logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/debug-logger')>()),
  logDebug: (...a: unknown[]) => { debugLines.push(a.map(String).join(' ')) },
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
  readConfig: vi.fn((name: string) => (name === 'settings' ? settings.value : null)),
  readConfigChecked: vi.fn((name: string) => (name !== 'settings' ? { value: null, outcome: 'absent' } : { value: settings.value, outcome: 'ok' })),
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
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-ask-app-state-'))
  return { getResourcesDirectory: () => dir }
})
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ reviewReady: () => true }),
}))
// Main's reading of This computer's Claude Code (the tool adds it).
vi.mock('../../../src/main/claude-cli-version', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/main/claude-cli-version')>()),
  peekClaudeCliVersion: () => '2.1.341',
}))

const server = await import('../../../src/main/conductor-mcp-server')
const { _resetAskLaunchesForTest, markAskLaunch, forgetAskLaunch } = await import('../../../src/main/ask-conductor/ask-sessions')
const { _resetAskAppStateForTest, noteAskAppState } = await import('../../../src/main/ask-conductor/app-state-store')

const nextPort = mcpTestPorts('ask-app-state-tool')

let port = 0
beforeAll(async () => {
  // These sessions run on this computer (2.1.3-beta.38: the server reads a
  // session it is told nothing of as remote, and app_state is not served to
  // one; remote-tool-list.test.ts).
  server.setToolSessionWhere(() => 'local')
  port = await startOnNextPort(nextPort, (p) => server.startMcpServer(p, () => null))
})
afterAll(() => {
  server.stopMcpServer()
})
beforeEach(() => {
  settings.value = {}
  _resetAskLaunchesForTest()
  _resetAskAppStateForTest()
})

const PLANTED = { token: 'sk-ant-planted-secret-0123', path: 'C:/Users/someone/private', email: 'someone@example.invalid', did: 'did-planted', target: 'user@10.0.0.99' }

function windowState(): Record<string, unknown> {
  return {
    v: 1, app: '2.1.3-beta.34', at: Date.now(), ...PLANTED,
    machines: [
      { name: 'This computer', here: true, state: 'ready', helper: 'healthy', helperVersion: '0.3.0', claudeCode: null, sessions: [{ name: 'App Dev', state: 'working', ...PLANTED }], ...PLANTED },
      { name: 'build-box', here: false, state: 'reachable', helper: 'needs-check', helperVersion: '0.2.9', claudeCode: '2.1.338', sessions: [], ...PLANTED },
    ],
    accounts: [{ name: 'work', weekly: 76, band: 'amber', resetsInHours: 97, inUse: true, session: 'App Dev', ...PLANTED }],
  }
}

async function connect(sessionId: string, token: string): Promise<Client> {
  const client = new Client({ name: 'ask-app-state', version: '0.0.0' })
  await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${encodeURIComponent(sessionId)}&token=${token}`)))
  return client
}

async function tools(client: Client): Promise<string[]> {
  try {
    return (await client.listTools()).tools.map((t) => t.name)
  } catch (err) {
    if ((err as { code?: number }).code === -32601) return []
    throw err
  }
}

async function sessionTools(sessionId: string): Promise<string[]> {
  const client = await connect(sessionId, server.issueMcpSessionToken(sessionId, 'claude'))
  try { return await tools(client) } finally { await client.close() }
}

describe('app_state: offered to Ask Conductor alone', () => {
  it('an Ask Conductor launch is offered it; another session is not', async () => {
    markAskLaunch('ask-tool-1', '/res/ask-mod')
    expect(await sessionTools('ask-tool-1')).toContain('app_state')
    expect(await sessionTools('work-tool-1')).not.toContain('app_state')
  })

  it('an Ask launch without the mod (an older Claude Code) still reads it', async () => {
    markAskLaunch('ask-tool-old', null)
    expect(await sessionTools('ask-tool-old')).toContain('app_state')
  })

  it('a session whose mark went (relaunched as another session, closed) is not offered it', async () => {
    markAskLaunch('ask-tool-2', '/res/ask-mod')
    forgetAskLaunch('ask-tool-2')
    expect(await sessionTools('ask-tool-2')).not.toContain('app_state')
  })

  it('not with the built-in tools off', async () => {
    markAskLaunch('ask-tool-3', '/res/ask-mod')
    settings.value = { conductorToolsEnabled: false }
    expect(await sessionTools('ask-tool-3')).not.toContain('app_state')
  })

  it('the MCP credential is required: another session\'s token, or none, is refused', async () => {
    markAskLaunch('ask-tool-4', '/res/ask-mod')
    const other = server.issueMcpSessionToken('work-tool-4', 'claude')
    await expect(connect('ask-tool-4', other)).rejects.toThrow()
    await expect(connect('ask-tool-4', '')).rejects.toThrow()
    await expect(connect('ask-tool-4', 'f'.repeat(64))).rejects.toThrow()
  })
})

describe('app_state: what it answers', () => {
  it('the allowlist\'s fields only: no planted secret reaches the session', async () => {
    markAskLaunch('ask-tool-5', '/res/ask-mod')
    expect(noteAskAppState(windowState())).toBe(true)
    const client = await connect('ask-tool-5', server.issueMcpSessionToken('ask-tool-5', 'claude'))
    try {
      const r = await client.callTool({ name: 'app_state', arguments: {} })
      expect(r.isError).toBeFalsy()
      const text = (r.content as Array<{ type: string; text: string }>)[0].text
      for (const [k, v] of Object.entries(PLANTED)) {
        expect(text, k).not.toContain(v)
        expect(text, k).not.toContain(`"${k}"`)
      }
      const value = JSON.parse(text)
      expect(value.ok).toBe(true)
      expect(value.live).toBe(true)
      expect(value.machines.map((m: { name: string }) => m.name)).toEqual(['This computer', 'build-box'])
      // This computer's Claude Code is main's own reading.
      expect(value.machines[0].claudeCode).toBe('2.1.341')
      expect(value.machines[1].claudeCode).toBe('2.1.338')
      expect(value.accounts).toEqual([{ name: 'work', weekly: 76, band: 'amber', resetsInHours: 97, inUse: true, session: 'App Dev' }])
    } finally {
      await client.close()
    }
  })

  it('before the window has handed a state: an error the session can say, not an empty answer', async () => {
    markAskLaunch('ask-tool-6', '/res/ask-mod')
    const client = await connect('ask-tool-6', server.issueMcpSessionToken('ask-tool-6', 'claude'))
    try {
      const r = await client.callTool({ name: 'app_state', arguments: {} })
      expect(r.isError).toBe(true)
      expect(JSON.parse((r.content as Array<{ text: string }>)[0].text).ok).toBe(false)
    } finally {
      await client.close()
    }
  })

  it('a read that answers writes no debug line: the mod reads it every few seconds', async () => {
    markAskLaunch('ask-tool-8', '/res/ask-mod')
    noteAskAppState(windowState())
    const client = await connect('ask-tool-8', server.issueMcpSessionToken('ask-tool-8', 'claude'))
    try {
      debugLines.length = 0
      for (let i = 0; i < 3; i++) expect((await client.callTool({ name: 'app_state', arguments: {} })).isError).toBeFalsy()
      expect(debugLines.filter((l) => l.includes('tool=app_state'))).toEqual([])
    } finally {
      await client.close()
    }
  })

  it('a mark that goes after the connection was offered the tool: the call answers nothing', async () => {
    markAskLaunch('ask-tool-7', '/res/ask-mod')
    noteAskAppState(windowState())
    const client = await connect('ask-tool-7', server.issueMcpSessionToken('ask-tool-7', 'claude'))
    try {
      expect(await tools(client)).toContain('app_state')
      forgetAskLaunch('ask-tool-7')
      const r = await client.callTool({ name: 'app_state', arguments: {} })
      expect(r.isError).toBe(true)
      expect((r.content as Array<{ text: string }>)[0].text).not.toContain('build-box')
    } finally {
      await client.close()
    }
  })
})
