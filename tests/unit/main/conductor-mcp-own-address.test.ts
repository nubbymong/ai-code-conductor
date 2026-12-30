/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D11, place 3 of 3): the agent's browser tools do not take an address of this computer's own for a
 * session on another machine, and say what that address means.
 *
 * `open_in_app_browser` hands a page to the pane the USER looks at, and `vision_navigate` drives the app's own Chrome: both are this
 * computer's. A session on another machine that names localhost:3000 means ITS dev server, so either tool would show this computer's
 * own service (or nothing): the wrong thing, said with no sign that it is wrong. Now (the app's one rule for "an address of the
 * computer it is read on", src/shared/terminal-link.ts isThisMachinesOwnAddress, decided for a session read as remote by the tool
 * server's own record, the one the rest of the tool list uses):
 *
 *  - the two tools' own texts, for such a session, say in ONE sentence that the browser is the app's computer's and what that makes of
 *    localhost; a session on this computer reads the texts it always did, byte for byte;
 *  - a call that names an own address from such a session is refused with that meaning, before anything is pushed or navigated; every
 *    spelling the URL parser folds to it is refused; any other address, and the same address from a session on this computer, goes the
 *    way it went;
 *  - `decideAgentBrowserPush` (pure) takes the answer as an argument and refuses the same way, still failing closed on everything else.
 *
 * The real tool server over a real listen on a port of its own range (mcp-test-port.ts, #831), driven by the MCP SDK's own clients, as agent-tools-in-use.test.ts does.
 * Red before the change: the texts were one for both, and neither tool looked at the address.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { mcpTestPorts, startOnNextPort } from './mcp-test-port'

const h = vi.hoisted(() => ({ settings: { value: {} as Record<string, unknown> }, dir: '', manager: null as null | { executeCommand: (cmd: unknown) => Promise<unknown> } }))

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
vi.mock('../../../src/main/update-watcher', () => ({ isPackagedApp: () => false, getProjectRootPath: vi.fn(() => ''), hasSourcePath: vi.fn(() => false) }))
vi.mock('../../../src/main/ipc/setup-handlers', () => {
  const nodeFs = require('node:fs') as typeof import('node:fs')
  const nodeOs = require('node:os') as typeof import('node:os')
  const nodePath = require('node:path') as typeof import('node:path')
  h.dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'ccc-own-address-'))
  return { getResourcesDirectory: () => h.dir }
})
vi.mock('../../../src/main/provider-accounts', () => ({ getAccountsService: () => ({ reviewReady: () => false }) }))

const server = await import('../../../src/main/conductor-mcp-server')
const { PROVIDER_IDS, DEFAULT_PROVIDER_ID } = await import('../../../src/shared/providers')
const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!

/** Sessions the server reads as on another machine (through the session helper). */
const FAR = new Set<string>(['own0far0session00000000000'])
const HERE_ID = 'own0here0session0000000000'
const FAR_ID = 'own0far0session00000000000'

const nextPort = mcpTestPorts('conductor-mcp-own-address')
let port = 0
beforeAll(async () => {
  server.setToolSessionWhere((sid) => (FAR.has(sid) ? 'helper' : 'local'))
  // Its own range, stepped on a restart (tests/unit/main/mcp-test-port.ts, #831).
  port = await startOnNextPort(nextPort, (p) => server.startMcpServer(p, () => h.manager as never))
})
afterAll(() => { server.stopMcpServer() })
beforeEach(() => { h.settings.value = {} })

async function connectFirst(sessionId: string): Promise<Client> {
  const token = server.issueMcpSessionToken(sessionId, DEFAULT_PROVIDER_ID)
  const client = new Client({ name: 'own-address-first', version: '0.0.0' })
  await client.connect(new SSEClientTransport(new URL(`http://127.0.0.1:${port}/sse?cccSessionId=${encodeURIComponent(sessionId)}&token=${token}`)))
  return client
}
async function connectSecond(sessionId: string): Promise<Client> {
  const token = server.issueMcpSessionToken(sessionId, SECOND)
  const client = new Client({ name: 'own-address-second', version: '0.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp?cccSessionId=${encodeURIComponent(sessionId)}`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }))
  return client
}

type Described = { name: string; description?: string }
async function tools(client: Client): Promise<Map<string, Described>> {
  return new Map((await client.listTools()).tools.map((t) => [t.name, t as Described]))
}
async function say(client: Client, name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const r = await client.callTool({ name, arguments: args }) as { content: Array<{ type: string; text?: string }>; isError?: boolean }
  return { text: r.content.map((c) => c.text ?? '').join('\n'), isError: r.isError === true }
}

/** The sentence both texts carry for a session on another machine: one sentence, the meaning of localhost, what is refused. */
const SENTENCE = server.BROWSER_OWN_ADDRESS_NOTE

/** Every spelling of this computer's own address. */
const OWN = ['http://localhost:3000/', 'http://LOCALHOST:5173/x', 'http://localhost./', 'http://127.0.0.1:8080/', 'http://127.1/', 'http://2130706433/', 'http://0.0.0.0:3000/', 'http://[::1]:3000/', 'http://[::ffff:127.0.0.1]:3000/', 'http://app.localhost:3000/', 'https://localhost:8443/']
const OTHER = ['https://example.com/', 'http://192.168.1.20:3000/', 'http://localhost.example.org/', 'https://example.com/?next=http://localhost:3000']

describe('D11: the sentence in the two tools\' own texts', () => {
  it('is one sentence that says whose computer it is and what localhost names', () => {
    expect(typeof SENTENCE).toBe('string')
    expect(SENTENCE.endsWith('.')).toBe(true)
    // One sentence: no full stop but the last, and no line break.
    expect(SENTENCE.slice(0, -1)).not.toMatch(/[.!?](\s|$)/)
    expect(SENTENCE).not.toContain('\n')
    expect(SENTENCE).toMatch(/localhost/)
    expect(SENTENCE).toMatch(/computer the app runs on/)
    expect(SENTENCE).toMatch(/session/)
  })

  for (const [name, connect] of [['first provider (SSE)', connectFirst], ['second provider (/mcp)', connectSecond]] as const) {
    it(`a session on another machine reads it once in each tool's text (${name})`, async () => {
      const c = await connect(FAR_ID)
      try {
        const t = await tools(c)
        for (const tool of ['open_in_app_browser', 'vision_navigate']) {
          const d = t.get(tool)?.description ?? ''
          expect(d, tool).toContain(SENTENCE)
          expect(d.split(SENTENCE).length - 1, `${tool} says it once`).toBe(1)
        }
        // No other browser tool carries it: it is about the address a tool is given.
        for (const [name, tool] of t) if (name !== 'open_in_app_browser' && name !== 'vision_navigate') expect(tool.description ?? '', name).not.toContain(SENTENCE)
      } finally { await c.close() }
    })

    it(`a session on this computer reads the texts without it (${name})`, async () => {
      const c = await connect(HERE_ID)
      try {
        const t = await tools(c)
        expect(t.has('open_in_app_browser')).toBe(true)
        expect(t.has('vision_navigate')).toBe(true)
        for (const [name, tool] of t) expect(tool.description ?? '', name).not.toContain(SENTENCE)
      } finally { await c.close() }
    })
  }

  it('the two texts are otherwise what they were: the same start for either place', async () => {
    const far = await connectFirst(FAR_ID)
    const here = await connectFirst(HERE_ID)
    try {
      const tf = await tools(far)
      const th = await tools(here)
      for (const tool of ['open_in_app_browser', 'vision_navigate']) {
        const d = th.get(tool)?.description ?? ''
        expect(tf.get(tool)?.description?.startsWith(d), tool).toBe(true)
      }
    } finally { await far.close(); await here.close() }
  })
})

describe('D11: a call from a session on another machine', () => {
  it('open_in_app_browser refuses every spelling of an own address, with the meaning, before anything is pushed', async () => {
    const c = await connectFirst(FAR_ID)
    try {
      for (const url of OWN) {
        const r = await say(c, 'open_in_app_browser', { url })
        expect(r.isError, url).toBe(true)
        expect(r.text, url).toMatch(/computer the app runs on/)
        expect(r.text, url).not.toMatch(/window was not available/)
      }
    } finally { await c.close() }
  })

  it('vision_navigate refuses them too, before the browser is asked', async () => {
    const c = await connectFirst(FAR_ID)
    try {
      for (const url of OWN) {
        const r = await say(c, 'vision_navigate', { url })
        expect(r.isError, url).toBe(true)
        expect(r.text, url).toMatch(/computer the app runs on/)
      }
    } finally { await c.close() }
  })

  it('any other address goes on as it did: it reaches the next step (the window, the browser), which is not there in this test', async () => {
    const c = await connectFirst(FAR_ID)
    try {
      for (const url of OTHER) {
        const push = await say(c, 'open_in_app_browser', { url })
        expect(push.text, url).toMatch(/window was not available/)
        const nav = await say(c, 'vision_navigate', { url })
        expect(nav.text, url).not.toMatch(/computer the app runs on/)
      }
    } finally { await c.close() }
  })

  it('a session on this computer opens its own localhost: the same call reaches the next step', async () => {
    const c = await connectFirst(HERE_ID)
    try {
      for (const url of OWN) {
        const push = await say(c, 'open_in_app_browser', { url })
        expect(push.text, url).toMatch(/window was not available/)
        const nav = await say(c, 'vision_navigate', { url })
        expect(nav.text, url).not.toMatch(/computer the app runs on/)
      }
    } finally { await c.close() }
  })

  it('a session the server cannot place is read as on another machine (fail closed), and is refused an own address', async () => {
    server.setToolSessionWhere(() => null)
    const c = await connectFirst('own0unknown0session0000000')
    try {
      const r = await say(c, 'open_in_app_browser', { url: 'http://localhost:3000/' })
      expect(r.isError).toBe(true)
      expect(r.text).toMatch(/computer the app runs on/)
    } finally {
      await c.close()
      server.setToolSessionWhere((sid) => (FAR.has(sid) ? 'helper' : 'local'))
    }
  })
})

describe('what vision_navigate opens', () => {
  const asked: unknown[] = []
  const HERE_WORDS = 'The agent browser opens http and https pages only. For a site built in this project, use canvas_render with mode uat, or start a local server and open its http://localhost address.'
  const FAR_WORDS = 'The agent browser opens http and https pages only. For a page built on this machine, send it with canvas_render as html.'
  const REFUSED = ['file:///etc/hosts', 'data:text/html,<p>x</p>', 'chrome://version/', 'view-source:http://example.com/', 'javascript:alert(1)', 'example.com']

  beforeEach(() => {
    asked.length = 0
    h.manager = { executeCommand: async (cmd) => { asked.push(cmd); return { ok: true, data: {} } } }
  })
  afterEach(() => { h.manager = null })

  for (const [where, id, words] of [['this computer', HERE_ID, HERE_WORDS], ['another machine', FAR_ID, FAR_WORDS]] as const) {
    it(`answers a file address and a data address with the sentence for a session on ${where}, before the browser is asked`, async () => {
      const c = await connectFirst(id)
      try {
        for (const url of REFUSED) {
          const r = await say(c, 'vision_navigate', { url })
          expect(r.isError, url).toBe(true)
          expect(JSON.parse(r.text), url).toEqual({ ok: false, error: words })
        }
        expect(asked).toEqual([])
      } finally { await c.close() }
    })
  }

  it('hands a web page and the empty page to the browser', async () => {
    const c = await connectFirst(HERE_ID)
    try {
      for (const url of ['http://example.com/', 'https://user:pass@example.com/', 'about:blank']) expect((await say(c, 'vision_navigate', { url })).isError, url).toBe(false)
      expect(asked).toHaveLength(3)
    } finally { await c.close() }
  })

  it('tells the browser a session is on another machine', async () => {
    const far = await connectFirst(FAR_ID)
    const here = await connectFirst(HERE_ID)
    try {
      await say(far, 'vision_navigate', { url: 'http://example.com/' })
      await say(here, 'vision_navigate', { url: 'http://example.com/' })
      expect(asked.map((c) => (c as { fromAnotherMachine?: boolean }).fromAnotherMachine)).toEqual([true, false])
    } finally { await far.close(); await here.close() }
  })

  it('says in the tool\'s own text that it opens web pages only', async () => {
    const c = await connectFirst(HERE_ID)
    try {
      expect((await tools(c)).get('vision_navigate')?.description).toMatch(/http and https pages only/)
    } finally { await c.close() }
  })
})

describe('D11: decideAgentBrowserPush takes where the session runs', () => {
  const S = 'sess-abc'
  it('refuses an own address for a session on another machine, whatever the spelling', () => {
    for (const url of OWN) {
      const d = server.decideAgentBrowserPush(S, url, undefined, true)
      expect(d.ok, url).toBe(false)
      if (!d.ok) expect(d.error, url).toMatch(/computer the app runs on/)
    }
  })

  it('takes any other address for such a session, and every address for a session on this computer, as before', () => {
    for (const url of OTHER) expect(server.decideAgentBrowserPush(S, url, undefined, true).ok, url).toBe(true)
    for (const url of [...OWN, ...OTHER]) {
      expect(server.decideAgentBrowserPush(S, url, undefined, false).ok, url).toBe(true)
      expect(server.decideAgentBrowserPush(S, url, undefined).ok, url).toBe(true)
    }
  })

  it('the gates that were there stay, and are asked first: no session, another session, a scheme, credentials', () => {
    expect(server.decideAgentBrowserPush('', 'http://localhost:3000/', undefined, true).ok).toBe(false)
    expect(server.decideAgentBrowserPush(S, 'http://localhost:3000/', 'other', true).ok).toBe(false)
    expect(server.decideAgentBrowserPush(S, 'file:///etc/passwd', undefined, true).ok).toBe(false)
    expect(server.decideAgentBrowserPush(S, 'http://u:p@localhost:3000/', undefined, true).ok).toBe(false)
  })
})
