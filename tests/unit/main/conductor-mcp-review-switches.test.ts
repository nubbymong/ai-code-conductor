// WP2 commit 6: each review direction has its own switch (Settings, Built-in
// tools), read per connection from the saved settings. A Claude session's
// tool list carries codex_review only while "Codex review" is on; a Codex
// session's carries claude_review only while "Claude review" is on (and a
// Claude review could run). A real listen on an ephemeral port, driven by the
// MCP SDK's own clients: SSE for a Claude session, streamable HTTP for Codex.
// Pins the wiring from the settings key to the gate, which the pure
// offeredReviewTool tests cannot see.

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { mcpTestPorts, startOnNextPort } from './mcp-test-port'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

// The saved settings, and how the checked read of them came out ('ok' unless
// a test says the file could not be read).
const settings: { value: Record<string, unknown>; outcome: 'ok' | 'unparseable' | 'failed' } = { value: {}, outcome: 'ok' }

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
  readConfig: vi.fn((name: string) => (name === 'settings' && settings.outcome === 'ok' ? settings.value : null)),
  readConfigChecked: vi.fn((name: string) => (name !== 'settings'
    ? { value: null, outcome: 'absent' }
    : settings.outcome === 'ok' ? { value: settings.value, outcome: 'ok' } : { value: null, outcome: settings.outcome })),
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
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-review-switches-'))
  return { getResourcesDirectory: () => dir }
})

// A review of either provider could run now, unless a test says otherwise:
// the switches decide in these tests.
const ready: { value: Record<string, boolean> } = { value: {} }
vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ reviewReady: (p: string) => ready.value[p] !== false }),
}))

const server = await import('../../../src/main/conductor-mcp-server')

const nextPort = mcpTestPorts('conductor-mcp-review-switches')

let port = 0
beforeAll(async () => {
  // Its own range, stepped on a restart (tests/unit/main/mcp-test-port.ts, #831).
  port = await startOnNextPort(nextPort, (p) => server.startMcpServer(p, () => null))
})
afterAll(() => {
  server.stopMcpServer()
})

/** The tools a connection lists; none when the server registered no tool at
 *  all (the SDK then answers tools/list "method not found"). */
async function listed(client: Client): Promise<string[]> {
  try {
    return (await client.listTools()).tools.map((t) => t.name)
  } catch (err) {
    if ((err as { code?: number }).code === -32601) return []
    throw err
  }
}

async function claudeSessionTools(sessionId: string): Promise<string[]> {
  const token = server.issueMcpSessionToken(sessionId, 'claude')
  const client = new Client({ name: 'review-switches-claude', version: '0.0.0' })
  await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${encodeURIComponent(sessionId)}&token=${token}`)))
  try {
    return await listed(client)
  } finally {
    await client.close()
  }
}

async function codexSessionTools(sessionId: string): Promise<string[]> {
  const token = server.issueMcpSessionToken(sessionId, 'codex')
  const client = new Client({ name: 'review-switches-codex', version: '0.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp?cccSessionId=${encodeURIComponent(sessionId)}`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  })
  await client.connect(transport)
  try {
    return await listed(client)
  } finally {
    await client.close()
  }
}

// Codex answered on (owner decision 2026-09-26: the saved on counts only with its answer).
const CODEX_ON = { codexEnabled: true, codexAnswered: true }

describe('each review direction follows its own switch', () => {
  it('Codex review: a Claude session is offered codex_review while it is on, and not once it is off', async () => {
    settings.value = { ...CODEX_ON }
    expect(await claudeSessionTools('rs-claude-1')).toContain('codex_review')
    settings.value = { ...CODEX_ON, conductorTools: { codexReview: false } }
    expect(await claudeSessionTools('rs-claude-2')).not.toContain('codex_review')
    // The other direction's switch does not decide it.
    settings.value = { ...CODEX_ON, conductorTools: { claudeReview: false } }
    expect(await claudeSessionTools('rs-claude-3')).toContain('codex_review')
    // No Codex account could review now: not offered, whatever the switch says.
    settings.value = { ...CODEX_ON }
    ready.value = { codex: false }
    try {
      expect(await claudeSessionTools('rs-claude-4')).not.toContain('codex_review')
    } finally {
      ready.value = {}
    }
  })

  it('Codex review is not offered while the user has not said they use Codex, even where a review could run', async () => {
    // Nothing saved, an earlier build's on without the answer, an answered off.
    for (const [i, saved] of [{}, { codexEnabled: true }, { codexEnabled: false, codexAnswered: true }].entries()) {
      settings.value = { ...saved }
      expect(await claudeSessionTools(`rs-claude-unanswered-${i}`), JSON.stringify(saved)).not.toContain('codex_review')
    }
  })

  it('Claude review: a Codex session is offered claude_review while it is on (absent means on), and not once it is off', async () => {
    settings.value = {}
    expect(await codexSessionTools('rs-codex-1')).toContain('claude_review')
    settings.value = { conductorTools: { claudeReview: false } }
    expect(await codexSessionTools('rs-codex-2')).not.toContain('claude_review')
    // The other direction's switch does not decide it.
    settings.value = { conductorTools: { codexReview: false } }
    expect(await codexSessionTools('rs-codex-3')).toContain('claude_review')
  })
})

// The master switch and the groups come from one CHECKED read of the saved
// settings: settings that are there but cannot be read or parsed leave the
// built-in tools off, on both routes, until they can be read again.
describe('the built-in tools are off while the settings cannot be read', () => {
  const GATED = ['vision_status', 'open_in_app_browser', 'canvas_render', 'codex_review', 'claude_review']

  it.each(['failed', 'unparseable'] as const)('a Claude connection and a Codex connection are offered none of the built-in tools (%s)', async (outcome) => {
    settings.value = { ...CODEX_ON }
    settings.outcome = outcome
    try {
      const claude = await claudeSessionTools(`rs-unreadable-claude-${outcome}`)
      const codex = await codexSessionTools(`rs-unreadable-codex-${outcome}`)
      for (const name of GATED) {
        expect(claude, name).not.toContain(name)
        expect(codex, name).not.toContain(name)
      }
      expect(claude).toEqual([])
      expect(codex).toEqual([])
    } finally {
      settings.outcome = 'ok'
    }
    // The same settings, readable again: the tools are back on the next connection.
    expect(await claudeSessionTools(`rs-readable-claude-${outcome}`)).toEqual(expect.arrayContaining(['vision_status', 'canvas_render', 'codex_review']))
    expect(await codexSessionTools(`rs-readable-codex-${outcome}`)).toEqual(expect.arrayContaining(['vision_status', 'canvas_render', 'claude_review']))
  })

  it('saved off is off whatever the groups say', async () => {
    settings.value = { ...CODEX_ON, conductorToolsEnabled: false, conductorTools: { vision: true, canvas: true } }
    try {
      expect(await claudeSessionTools('rs-master-off-claude')).toEqual([])
      expect(await codexSessionTools('rs-master-off-codex')).toEqual([])
    } finally {
      settings.value = {}
    }
  })
})

// 2.1.3-beta.40: the host fetch tool (fetch_host_screenshot) and its Host
// screenshots switch are gone with the old SSH path, whose tabs were the ones
// that called it. It is registered on no route, whatever hostTransfer an older
// build saved, and a saved hostTransfer, true or false, changes no other tool:
// the key stays in the file and nothing reads it.
describe('fetch_host_screenshot is gone, and a saved hostTransfer is read by nothing', () => {
  const where = (id: string) => (id.endsWith('-local') ? 'local' as const : 'helper' as const)

  async function claudeCall(sessionId: string, name: string): Promise<{ isError?: boolean; text: string }> {
    const token = server.issueMcpSessionToken(sessionId, 'claude')
    const client = new Client({ name: 'review-switches-claude-call', version: '0.0.0' })
    await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${encodeURIComponent(sessionId)}&token=${token}`)))
    try {
      const r = await client.callTool({ name, arguments: { filename: 'clipboard-1-temp.png' } }) as { isError?: boolean; content?: Array<{ type: string; text?: string }> }
      return { isError: r.isError, text: (r.content ?? []).map((c) => c.text ?? '').join(' ') }
    } finally {
      await client.close()
    }
  }

  it('is offered on no route, whatever hostTransfer was saved, and a call gets the server\'s own "not found"', async () => {
    server.setToolSessionWhere(where)
    try {
      for (const saved of [{}, { hostTransfer: true }, { hostTransfer: false }]) {
        settings.value = { ...CODEX_ON, conductorTools: saved }
        for (const at of ['local', 'far']) {
          const tag = `${JSON.stringify(saved)}-${at}`
          expect(await claudeSessionTools(`rs-host-gone-claude-${at}-${Object.keys(saved).length}${String(saved.hostTransfer)}`), tag).not.toContain('fetch_host_screenshot')
          expect(await codexSessionTools(`rs-host-gone-codex-${at}-${Object.keys(saved).length}${String(saved.hostTransfer)}`), tag).not.toContain('fetch_host_screenshot')
        }
      }
      settings.value = { ...CODEX_ON, conductorTools: { hostTransfer: true } }
      const refused = await claudeCall('rs-host-gone-call-local', 'fetch_host_screenshot')
      expect(refused.isError).toBe(true)
      expect(refused.text).toContain('Tool fetch_host_screenshot not found')
    } finally {
      settings.value = {}
      server.setToolSessionWhere(() => null)
    }
  })

  it('a saved hostTransfer, true or false, changes no other tool on either route', async () => {
    server.setToolSessionWhere(where)
    try {
      const lists: string[][] = []
      for (const saved of [{}, { hostTransfer: true }, { hostTransfer: false }]) {
        settings.value = { ...CODEX_ON, conductorTools: saved }
        const tag = `${Object.keys(saved).length}${String(saved.hostTransfer)}`
        lists.push([...(await claudeSessionTools(`rs-host-same-claude-${tag}`))].sort(), [...(await codexSessionTools(`rs-host-same-codex-${tag}`))].sort())
      }
      expect(lists[0].length).toBeGreaterThan(0)
      expect(lists[2]).toEqual(lists[0])
      expect(lists[4]).toEqual(lists[0])
      expect(lists[3]).toEqual(lists[1])
      expect(lists[5]).toEqual(lists[1])
    } finally {
      settings.value = {}
      server.setToolSessionWhere(() => null)
    }
  })

  it('a Codex connection lists no such tool, and the master off still takes every tool away', async () => {
    settings.value = { ...CODEX_ON }
    const offered = await codexSessionTools('rs-host-codex-list')
    expect(offered.length).toBeGreaterThan(0)
    expect(offered).not.toContain('fetch_host_screenshot')
    settings.value = { ...CODEX_ON, conductorToolsEnabled: false, conductorTools: { hostTransfer: true } }
    try {
      expect(await claudeSessionTools('rs-host-master-off-claude')).toEqual([])
      expect(await codexSessionTools('rs-host-master-off-codex')).toEqual([])
    } finally {
      settings.value = {}
    }
  })
})
