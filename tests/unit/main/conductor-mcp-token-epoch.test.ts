/// <reference types="vite/client" />
// Built-in tools credentials are issued per app run and refused once their
// session ends; none is issued that outlives the run (2.1.3-beta.40: the form
// that did went with the older way of starting a tab on another machine).
// The real server on a loopback port, driven over raw HTTP so every route a
// session's credential reaches (/sse, the stream's /messages endpoint,
// /status) is asked directly. The install secret is a fixed test value, so the
// deleted form (the HMAC of the session id alone) can be computed here and
// presented; an app restart is a fresh load of the server module.
import { describe, it, expect, vi, afterAll } from 'vitest'
import { mcpTestPorts, startOnNextPort } from './mcp-test-port'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as http from 'http'
import * as path from 'path'

const nextPort = mcpTestPorts('conductor-mcp-token-epoch')

const SECRET = 'e5'.repeat(32)

vi.mock('../../../src/main/install-secret', () => ({ getInstallSecret: () => SECRET }))
vi.mock('../../../src/main/vision-manager', () => ({
  startGlobalVision: vi.fn(), stopGlobalVision: vi.fn(), isGlobalVisionRunning: vi.fn(() => false),
  getGlobalVisionConfig: vi.fn(), cleanupLegacyVisionMarkers: vi.fn(), getGlobalManager: vi.fn(() => null), launchBrowser: vi.fn(),
}))
vi.mock('../../../src/main/config-manager', () => ({
  readConfig: vi.fn(() => null),
  readConfigChecked: vi.fn(() => ({ value: {}, outcome: 'ok' })),
  saveConfig: vi.fn(),
}))
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ reviewReady: () => false }) }))
vi.mock('../../../src/main/update-watcher', () => ({ isPackagedApp: () => false, getProjectRootPath: vi.fn(() => ''), hasSourcePath: vi.fn(() => false) }))
vi.mock('../../../src/main/session-signals/status-post', () => ({ deliverStatusPost: vi.fn() }))
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-token-epoch-'))
  return { getResourcesDirectory: () => dir }
})

const serverSource = fs.readFileSync(path.resolve(__dirname, '../../../src/main/conductor-mcp-server.ts'), 'utf8')
const spawnSource = fs.readFileSync(path.resolve(__dirname, '../../../src/main/hooks/per-session-settings.ts'), 'utf8')

type ServerModule = typeof import('../../../src/main/conductor-mcp-server')
let server: ServerModule
let port = 0

/** Start the app's server as a fresh run would: a new load of the module. */
async function startRun(): Promise<void> {
  server?.stopMcpServer()
  vi.resetModules()
  server = await import('../../../src/main/conductor-mcp-server')
  // Its own range, stepped on a restart (tests/unit/main/mcp-test-port.ts, #831).
  port = await startOnNextPort(nextPort, (p) => server.startMcpServer(p, () => null))
}
afterAll(() => { server?.stopMcpServer() })

/** The deleted form: HMAC(secret, session id), the same in every run. */
const stableToken = (sid: string) => crypto.createHmac('sha256', SECRET).update(sid, 'utf8').digest('hex')
const q = (sid: string, token: string) => `cccSessionId=${encodeURIComponent(sid)}&token=${token}`

function sseStatus(sid: string, token: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}/sse?${q(sid, token)}`, (res) => { resolve(res.statusCode ?? 0); res.destroy() })
    req.on('error', reject)
  })
}

async function statusPost(sid: string, token: string): Promise<number> {
  const r = await fetch(`http://127.0.0.1:${port}/status?${q(sid, token)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"model":{"display_name":"test"}}' })
  await r.text()
  return r.status
}

/** Open an SSE stream and read the /messages endpoint it advertises. */
function openStream(sid: string, token: string): Promise<{ endpoint: string; close: () => void }> {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}/sse?${q(sid, token)}`, (res) => {
      if (res.statusCode !== 200) { res.destroy(); reject(new Error(`stream refused: ${res.statusCode}`)); return }
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', (chunk: string) => {
        buf += chunk
        const m = /event: endpoint\r?\ndata: (\S+)/.exec(buf)
        if (m) resolve({ endpoint: m[1], close: () => res.destroy() })
      })
    })
    req.on('error', reject)
  })
}

async function messagesPost(endpoint: string): Promise<number> {
  const r = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
  })
  await r.text()
  return r.status
}

describe('built-in tools credentials are issued per run', () => {
  it('a session\'s credential works only in the run that issued it', async () => {
    await startRun()
    const first = server.issueMcpSessionToken('ep-local', 'claude')
    expect(first).toMatch(/^[0-9a-f]{64}$/)
    expect(first).not.toBe(stableToken('ep-local'))
    expect(await sseStatus('ep-local', stableToken('ep-local'))).toBe(401)
    expect(await sseStatus('ep-local', first)).toBe(200)

    await startRun()
    const second = server.issueMcpSessionToken('ep-local', 'claude')
    expect(second).not.toBe(first)
    expect(await sseStatus('ep-local', first)).toBe(401)
    expect(await statusPost('ep-local', first)).toBe(401)
    expect(await sseStatus('ep-local', second)).toBe(200)
  })

  it('a credential is refused on every route once its session ends', async () => {
    await startRun()
    const token = server.issueMcpSessionToken('ep-end', 'claude')
    const stream = await openStream('ep-end', token)
    try {
      expect(await messagesPost(stream.endpoint)).toBe(202)
      expect(await statusPost('ep-end', token)).toBe(204)
      server.releaseMcpSessionProvider('ep-end')
      expect(await sseStatus('ep-end', token)).toBe(403)
      expect(await statusPost('ep-end', token)).toBe(403)
      expect(await messagesPost(stream.endpoint)).toBe(403)
    } finally {
      stream.close()
    }
  })

  it('a credential no launch was issued in this run is refused on every route', async () => {
    await startRun()
    // The value a run credential would have, read without issuing one.
    const unissued = server.mcpSessionToken('ep-never')
    expect(await sseStatus('ep-never', unissued)).toBe(403)
    expect(await statusPost('ep-never', unissued)).toBe(403)
  })

  it('no issuer can ask for a credential that outlives the run: whatever is passed, the run form comes back and the other is refused', async () => {
    const issue = (sid: string, ...more: unknown[]) => (server.issueMcpSessionToken as (...a: unknown[]) => string)(sid, 'claude', ...more)
    const seen: string[] = []
    for (let run = 0; run < 2; run++) {
      await startRun()
      for (const more of [[], [{ persistent: true }], [{ form: 'stable' }], [true]]) {
        const token = issue('ep-persist', ...more)
        expect(token).toBe(server.mcpSessionToken('ep-persist'))
        expect(token).not.toBe(stableToken('ep-persist'))
        expect(await sseStatus('ep-persist', stableToken('ep-persist'))).toBe(401)
        expect(await statusPost('ep-persist', stableToken('ep-persist'))).toBe(401)
        seen.push(token)
        server.releaseMcpSessionProvider('ep-persist')
      }
    }
    // One value for the whole of a run, another in the next.
    expect(new Set(seen.slice(0, 4)).size).toBe(1)
    expect(new Set(seen).size).toBe(2)
  })

  it('every issue in one launch gives the same credential, and the stream\'s advertised endpoint carries it', async () => {
    await startRun()
    const token = server.issueMcpSessionToken('ep-endpoint', 'claude')
    expect(server.issueMcpSessionToken('ep-endpoint', 'claude')).toBe(token)
    const stream = await openStream('ep-endpoint', token)
    try {
      expect(new URLSearchParams(stream.endpoint.split('?')[1]).get('token')).toBe(token)
      expect(await messagesPost(stream.endpoint)).toBe(202)
    } finally {
      stream.close()
    }
  })

  it('the module names no such option and no such form', () => {
    for (const text of [serverSource, spawnSource]) expect(text).not.toMatch(/persistent\?:|'stable'|McpCredentialForm/)
    expect(server.issueMcpSessionToken.length).toBe(2)
  })
})
