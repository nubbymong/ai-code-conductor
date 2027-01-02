// 2.1.3-beta.37 (canvas decisions lane, review round): the wiring of the
// conductor MCP server's canvas tools to the two store calls a reopen of a
// completed canvas needs. canvas_version_verdict reopen is only a tool until
// the server hands it `reopenCompleted`; without that line every unit test of
// the tool stays green (they build the tool with a stand-in) while the shipped
// app answers "this build cannot bring a completed canvas back from chat".
//
// A real listen on an ephemeral port, driven by the MCP SDK's own client over
// SSE, the tool as the server registers it. The store and the completion guard
// are stand-ins that RECORD their calls (the real ones are driven by
// canvas-reopen-completed-chain.test.ts, which runs in CI only):
//  - the completed canvas is brought back through the completion guard, with
//    the canvas id and the session the connection is bound to, and only then
//    is the version reopened;
//  - the session is the connection's credential's, never a model-supplied id:
//    a canvas of another session is refused before the guard is reached;
//  - with another canvas of the session open, nothing is brought back.
// Mutants this must catch: the `reopenCompleted` line removed from the
// server's canvas wiring; its arguments in the wrong order; the session taken
// from anywhere but the bound connection.

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { mcpTestPorts, startOnNextPort } from './mcp-test-port'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'

const OWN = 'cw-own-session'
const OTHER = 'cw-other-session'
const DONE_ID = 'cd0000000000000000000001'

const h = vi.hoisted(() => {
  const version = (id: string, verdict?: { state: string; at: string; by: string }) => ({
    id, mode: 'design', createdAt: '2026-12-12T00:00:00Z', source: { mode: 'design', entry: 'index.html' }, ...(verdict ? { verdict } : {}),
  })
  return {
    calls: [] as string[],
    /** The session's open canvas, or none (an approval completed it). */
    current: null as Record<string, unknown> | null,
    done: {
      canvasId: 'cd0000000000000000000001', sessionId: 'cw-own-session', activeVersionId: 'v3',
      versions: [version('v1', { state: 'superseded', at: 'x', by: 'system' }), version('v3', { state: 'approved', at: 'y', by: 'user' })],
      completed: { at: '2026-12-12T01:00:00Z', by: 'user' },
    } as Record<string, unknown>,
    open: {
      canvasId: 'cd0000000000000000000002', sessionId: 'cw-own-session', activeVersionId: 'v1',
      versions: [version('v1')],
    } as Record<string, unknown>,
  }
})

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
  readConfig: vi.fn((name: string) => (name === 'settings' ? {} : null)),
  readConfigChecked: vi.fn((name: string) => (name === 'settings' ? { value: {}, outcome: 'ok' } : { value: null, outcome: 'absent' })),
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
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-reopen-wiring-'))
  return { getResourcesDirectory: () => dir }
})

vi.mock('../../../src/main/provider-accounts', () => ({
  getAccountsService: () => ({ reviewReady: () => false }),
}))

// The store's reads and its reopen of a version: what the session owns, what
// is open, and a record of the reopen.
vi.mock('../../../src/main/canvas/canvas-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/canvas/canvas-store')>()
  const mine = (sessionId: string): boolean => sessionId === 'cw-own-session'
  return {
    ...actual,
    getCanvasStateForSession: (sessionId: string) => (mine(sessionId) ? h.current : null),
    getAgentCanvasStateForSession: (sessionId: string) => (mine(sessionId) ? h.current : null),
    getOwnCanvasStateById: (sessionId: string, canvasId: string) => {
      if (!mine(sessionId)) return null
      if (h.current && h.current.canvasId === canvasId) return h.current
      return canvasId === h.done.canvasId ? h.done : null
    },
    reopenVersionForReview: (sessionId: string, versionId: string, by: string) => {
      h.calls.push(`version ${sessionId} ${versionId} ${by}`)
      return h.current ? { state: h.current, withdrawn: [] } : { error: 'no canvas for this session' }
    },
  }
})

// The completion guard: the same owner check the Canvas library's Reopen has.
vi.mock('../../../src/main/canvas/canvas-completion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/canvas/canvas-completion')>()
  return {
    ...actual,
    reopenCanvasGuarded: (canvasId: string, requireOwnerSessionId?: string) => {
      h.calls.push(`canvas ${canvasId} ${requireOwnerSessionId}`)
      if (requireOwnerSessionId !== 'cw-own-session' || canvasId !== h.done.canvasId) return { error: 'not this session’s canvas' }
      const { completed: _completed, ...back } = h.done
      h.current = back
      return back
    },
  }
})

const server = await import('../../../src/main/conductor-mcp-server')

const nextPort = mcpTestPorts('conductor-mcp-canvas-reopen-wiring')

let port = 0
beforeAll(async () => {
  // Its own range, stepped on a restart (tests/unit/main/mcp-test-port.ts, #831).
  port = await startOnNextPort(nextPort, (p) => server.startMcpServer(p, () => null))
})
afterAll(() => {
  server.stopMcpServer()
})
beforeEach(() => {
  h.calls.length = 0
  h.current = null
})

/** One tool call from a Claude session's own connection: its text, and whether
 *  it was an error. */
async function call(sessionId: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const token = server.issueMcpSessionToken(sessionId, 'claude')
  const client = new Client({ name: 'reopen-wiring', version: '0.0.0' })
  await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${encodeURIComponent(sessionId)}&token=${token}`)))
  try {
    const r = await client.callTool({ name: 'canvas_version_verdict', arguments: args })
    const content = (r.content as Array<{ type: string; text?: string }>) ?? []
    return { text: content.map((c) => c.text ?? '').join('\n'), isError: r.isError === true }
  } finally {
    await client.close()
  }
}

describe('canvas_version_verdict reopen, as the conductor server wires it', () => {
  it('a canvas an approval completed comes back through the completion guard, for the bound session, then the version is reopened', async () => {
    const r = await call(OWN, { action: 'reopen', versionId: 'v3', canvasId: DONE_ID })
    expect(r.text).toMatch(/is back in play/)
    expect(r.text).toMatch(/v3 is open for review again/)
    expect(r.isError).toBe(false)
    expect(h.calls).toEqual([`canvas ${DONE_ID} ${OWN}`, `version ${OWN} v3 agent-chat`])
  })

  it('never offers the build as unable to bring a completed canvas back', async () => {
    const r = await call(OWN, { action: 'reopen', versionId: 'v3', canvasId: DONE_ID })
    expect(r.text).not.toMatch(/this build cannot/)
  })

  it('another session\'s connection is refused before the guard is reached, and nothing is reopened', async () => {
    const r = await call(OTHER, { action: 'reopen', versionId: 'v3', canvasId: DONE_ID })
    expect(r.isError).toBe(true)
    expect(r.text).toBe('That canvasId does not belong to this session.')
    expect(h.calls).toEqual([])
  })

  it('a session id the model passes is ignored: the connection\'s own session is the one used', async () => {
    const r = await call(OTHER, { action: 'reopen', versionId: 'v3', canvasId: DONE_ID, cccSessionId: OWN })
    expect(r.isError).toBe(true)
    expect(h.calls).toEqual([])
  })

  it('with another canvas of the session open, nothing is brought back and the reply says what to click', async () => {
    h.current = h.open
    const r = await call(OWN, { action: 'reopen', versionId: 'v3', canvasId: DONE_ID })
    expect(r.isError).toBe(true)
    expect(r.text).toMatch(/Reopen on its row in the Canvas library/)
    expect(h.calls).toEqual([])
  })
})
