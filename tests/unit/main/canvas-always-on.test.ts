/**
 * 2.1.3-beta.39 (Agent tools, PR 1): Agent Canvas is always on under the
 * master. Its saved switch (conductorTools.canvas) is read by nobody in main:
 *
 *  - the tool server registers the nine canvas tools for a connection of
 *    either provider whenever the master is on, whatever an earlier build
 *    saved for the canvas key, and none while the master is off;
 *  - the tools a Codex session is offered (CODEX_CONDUCTOR_TOOLS) and the ones
 *    its preset approves without asking (codexPresetApprovedTools) follow the
 *    master alone for the canvas;
 *  - a source guard: no file under src reads the canvas switch but the
 *    hydrate migration that deletes it.
 *
 * A real listen on an ephemeral port, driven by the MCP SDK's own clients, as
 * agent-tools-in-use.test.ts does.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const h = vi.hoisted(() => ({
  settings: { value: {} as Record<string, unknown> },
  dir: '',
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
  h.dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-canvas-always-on-'))
  return { getResourcesDirectory: () => h.dir }
})

const server = await import('../../../src/main/conductor-mcp-server')
const { AGENT_TOOL_ROWS } = await import('../../../src/main/conductor-tools-groups')
const { CODEX_CONDUCTOR_TOOLS, CANVAS_TOOL_NAMES } = await import('../../../src/main/providers/codex/conductor-tools')
const { codexPresetApprovedTools, CODEX_PREALLOWED_TOOLS } = await import('../../../src/main/providers/codex/session-flags')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!

let port = 0
beforeAll(async () => {
  // Its own range, below 32768 where Linux's outgoing ports start.
  port = 24000 + Math.floor(Math.random() * 1000)
  await server.startMcpServer(port, () => null)
})
afterAll(() => {
  server.stopMcpServer()
})
beforeEach(() => {
  h.settings.value = {}
})

async function listed(client: Client): Promise<string[]> {
  try {
    return (await client.listTools()).tools.map((t) => t.name)
  } catch (err) {
    // With no tool registered the server offers no tools capability.
    if ((err as { code?: number }).code === -32601) return []
    throw err
  }
}

/** The tools a session of the first provider (SSE) is offered. */
async function firstOffered(sessionId: string): Promise<string[]> {
  const token = server.issueMcpSessionToken(sessionId, DEFAULT_PROVIDER_ID)
  const client = new Client({ name: 'canvas-always-on-first', version: '0.0.0' })
  await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${encodeURIComponent(sessionId)}&token=${token}`)))
  try { return await listed(client) } finally { await client.close() }
}

/** The tools a session of the second provider (/mcp) is offered. */
async function secondOffered(sessionId: string): Promise<string[]> {
  const token = server.issueMcpSessionToken(sessionId, SECOND)
  const client = new Client({ name: 'canvas-always-on-second', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp?cccSessionId=${encodeURIComponent(sessionId)}`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  try { return await listed(client) } finally { await client.close() }
}

const CANVAS = AGENT_TOOL_ROWS.canvas
const canvasOf = (names: string[]) => names.filter((n) => n.startsWith('canvas_')).sort()

describe('the tool server offers the nine canvas tools under the master alone', () => {
  it('the row has nine tools', () => {
    expect(CANVAS).toHaveLength(9)
  })

  it.each([
    ['no saved switch', {}],
    ['a canvas off saved by an earlier build', { conductorTools: { canvas: false } }],
    ['a canvas on saved by an earlier build', { conductorTools: { canvas: true } }],
    ['the other switches off and a canvas off', { conductorTools: { canvas: false, vision: false, hostTransfer: false } }],
  ])('a session of the first provider is offered all nine: %s', async (_name, settings) => {
    h.settings.value = settings
    expect(canvasOf(await firstOffered('cvaw1111cvaw1111cvaw1111'))).toEqual([...CANVAS].sort())
  })

  it('a session of the second provider is offered all nine with a saved canvas off', async () => {
    h.settings.value = { conductorTools: { canvas: false } }
    expect(canvasOf(await secondOffered('cvaw2222cvaw2222cvaw2222'))).toEqual([...CANVAS].sort())
  })

  it('the master off: none, whatever is saved for the canvas', async () => {
    h.settings.value = { conductorToolsEnabled: false, conductorTools: { canvas: true } }
    expect(canvasOf(await firstOffered('cvaw3333cvaw3333cvaw3333'))).toEqual([])
    expect(canvasOf(await secondOffered('cvaw4444cvaw4444cvaw4444'))).toEqual([])
  })
})

describe('the tools a Codex session is offered follow the master for the canvas', () => {
  const offeredCanvas = (s: Parameters<(typeof CODEX_CONDUCTOR_TOOLS)[number]['offered']>[0]) =>
    CODEX_CONDUCTOR_TOOLS.filter((t) => CANVAS_TOOL_NAMES.includes(t.name) && t.offered(s)).map((t) => t.name).sort()

  it('with a saved canvas off and the master on, all nine are offered', () => {
    expect(offeredCanvas({ conductorTools: { canvas: false } } as never)).toEqual([...CANVAS].sort())
  })

  it('with the master off, none is', () => {
    expect(offeredCanvas({ conductorToolsEnabled: false, conductorTools: { canvas: true } } as never)).toEqual([])
  })
})

describe('the tools a Codex preset approves include the canvas whatever was saved for it', () => {
  it.each([
    ['nothing saved', {}],
    ['a canvas off saved by an earlier build', { conductorTools: { canvas: false } }],
  ])('Unrestricted approves the canvas tools no launch pre-allows: %s', (_name, switches) => {
    const approved = codexPresetApprovedTools('unrestricted', switches as never)
    const further = CANVAS.filter((n) => !CODEX_PREALLOWED_TOOLS.includes(n))
    expect(further.length).toBeGreaterThan(0)
    for (const name of further) expect(approved).toContain(name)
    // The ones every launch pre-allows are never listed twice.
    for (const name of CODEX_PREALLOWED_TOOLS) expect(approved).not.toContain(name)
  })

  it('the master off approves nothing', () => {
    expect(codexPresetApprovedTools('unrestricted', { conductorToolsEnabled: false, conductorTools: { canvas: true } } as never)).toEqual([])
  })

  it('a preset that asks first approves no canvas tool', () => {
    expect(codexPresetApprovedTools('standard', { conductorTools: { canvas: false } } as never)).toEqual([])
  })
})

describe('source guard: no reader of the canvas switch is left', () => {
  const SRC = path.resolve(__dirname, '../../../src')
  const STORE = path.join(SRC, 'renderer', 'stores', 'settingsStore.ts')

  const walk = (dir: string, out: string[] = []): string[] => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(p, out)
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(p)
    }
    return out
  }

  /** The text of the hydrate migration that deletes the key: the one place
   *  that may name it. */
  const withoutMigration = (file: string, text: string): string => {
    if (file !== STORE) return text
    const start = text.indexOf('export function migrateCanvasAlwaysOn')
    if (start < 0) return text
    const close = /\r?\n\}\r?\n/.exec(text.slice(start))
    return text.slice(0, start) + (close ? text.slice(start + close.index + close[0].length) : '')
  }

  // Every way the key is read or declared: a member read, a bracket read, the
  // gate's own argument, a typed or defaulted entry in the switches' shape.
  const READERS: Array<[string, RegExp]> = [
    ['a member read', /\bconductorTools\??\.canvas\b/],
    ['a member compare', /\.canvas\s*[!=]==?\s*(?:false|true)\b/],
    ['a bracket read', /\bconductorTools\??\.?\[\s*['"]canvas['"]\s*\]/],
    ['the server gate', /\btoolOn\(\s*['"]canvas['"]\s*\)/],
    ['a Codex switch read', /\bswitchOn\([^)]*['"]canvas['"]/],
    ['a declared switch', /(?:^\s*|;\s*)canvas\??\s*:\s*boolean\b/m],
    ['a defaulted switch', /^\s*canvas\s*:\s*true\s*,?\s*$/m],
    ['a key list entry', /['"]hostTransfer['"]\s*\|\s*['"]canvas['"]/],
  ]

  it('the migration is the only place under src that names the switch', () => {
    const hits: string[] = []
    for (const file of walk(SRC)) {
      const text = withoutMigration(file, fs.readFileSync(file, 'utf8'))
      for (const [what, re] of READERS) if (re.test(text)) hits.push(`${path.relative(SRC, file)}: ${what}`)
    }
    expect(hits).toEqual([])
  })

  it('and the migration exists, so the guard is not vacuous', () => {
    expect(fs.readFileSync(STORE, 'utf8')).toMatch(/export function migrateCanvasAlwaysOn/)
  })
})
