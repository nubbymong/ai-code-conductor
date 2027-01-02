/**
 * The agent's browser, in the built app and a real Chrome or Edge.
 *
 * One app with two Claude Code tabs on a stand-in `claude`. Each tab's tool
 * calls go over the tool server with the tab's own credential (the URL in the
 * file its --mcp-config names), as Claude Code makes them. The test serves the
 * web pages on localhost, and looks at the browser itself over a DevTools
 * connection of its own.
 *
 * What it shows:
 *   - an http page on localhost opens, is read and is photographed;
 *   - a part of the open page and an address with nothing at it are answered at
 *     once, a page that asks whether it may be left is left, and a load that
 *     comes together with the browser's answer is heard;
 *   - a file address is not opened, by the tool or by the page's own script;
 *   - the browser's own port shows nothing, by the tool, a link, a redirect, a
 *     frame and script;
 *   - each session sees its own pages;
 *   - with the browser's first page closed the tools go on;
 *   - after the app's connection to the browser is lost, no page set of before
 *     is left and the tools go on;
 *   - Stop browser and the end of the app leave no browser.
 *
 * CI ONLY: this launches the Electron app.
 */
import { test, expect } from '@playwright/test'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { pathToFileURL } from 'url'
import { launchIsolatedApp, closeIsolatedApp, type IsolatedApp } from './helpers/electron-app'
import { quitApp, watchClose } from './helpers/app-end'
import { createLocalClaudeConfig } from './helpers/config-editor'
import { resolveCdpPort } from '../../src/shared/cdp-ports'

const IS_WIN = process.platform === 'win32'
/** The version the stand-in for Claude Code says it is: one the app supports. */
const CLAUDE_VERSION = '2.1.332'
const TAB_MS = 30_000
/** The lane: the number in the name of the browser's profile folder (the app is not packaged here). */
const LANE = resolveCdpPort(false)
const WEB_ONLY = 'The agent browser opens http and https pages only.'
/** What only the browser's own port would show. */
const OF_THE_PORT = /webSocketDebuggerUrl|devtoolsFrontendUrl|devtools\/page/

test.describe.configure({ mode: 'serial', timeout: 180_000 })

type ToolClient = { callTool: (...a: unknown[]) => Promise<unknown>; close: () => Promise<void> }
interface Answer { isError: boolean; text: string; images: number; data: unknown }

let ctx: IsolatedApp | undefined
let server: http.Server | undefined
let site = ''
const clients: ToolClient[] = []

/** A stand-in `claude`: it keeps the tool server's address it is given, and waits. */
function standInClaude(dataDir: string): Record<string, string> {
  const bin = path.join(dataDir, 'stand-ins')
  fs.mkdirSync(bin, { recursive: true })
  const script = path.join(bin, 'stand-in-claude.js')
  fs.writeFileSync(script, [
    "const fs = require('fs'), path = require('path')",
    'const argv = process.argv.slice(2)',
    `if (argv.includes('--version') || argv.includes('-v')) { process.stdout.write('${CLAUDE_VERSION} (Claude Code)\\n'); process.exit(0) }`,
    `if (argv[0] === 'auth' && argv[1] === 'status') { process.stdout.write(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', email: 'jane@example.com' }) + '\\n'); process.exit(0) }`,
    "if (['mcp', 'config', 'doctor', 'update', 'install', 'plugin'].includes(argv[0])) process.exit(0)",
    "const at = argv.indexOf('--mcp-config')",
    "if (at >= 0) fs.appendFileSync(path.join(__dirname, 'tool-urls.txt'), JSON.parse(fs.readFileSync(argv[at + 1], 'utf8')).mcpServers.conductor.url + '\\n')",
    "process.stdout.write('Stand-in for Claude Code: ready\\r\\n')",
    'setInterval(() => {}, 1000)',
    '',
  ].join('\n'))
  if (IS_WIN) {
    fs.writeFileSync(path.join(bin, 'claude.cmd'), `@ECHO off\r\n"${process.execPath}" "%~dp0stand-in-claude.js" %*\r\n`)
  } else {
    fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}\nrequire(${JSON.stringify(script)})\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(bin, 'login-shell'), '#!/bin/sh\n[ "$1" = "-l" ] && shift\nexec /bin/sh "$@"\n', { mode: 0o755 })
  }
  const PATH = [bin, process.env.PATH ?? process.env.Path ?? ''].join(path.delimiter)
  return IS_WIN ? { PATH } : { PATH, SHELL: path.join(bin, 'login-shell') }
}

const toolUrls = (): string[] => {
  // Whole lines only: what stands after the last line end may be half written.
  try { return fs.readFileSync(path.join(ctx!.dataDir, 'stand-ins', 'tool-urls.txt'), 'utf8').split('\n').slice(0, -1).filter(Boolean) } catch { return [] }
}

/** One new Claude Code tab, and the tool server's address its program was given. */
async function openTab(label: string): Promise<string> {
  const page = ctx!.page
  const before = toolUrls().length
  const folder = path.join(ctx!.dataDir, label)
  fs.mkdirSync(folder, { recursive: true })
  await createLocalClaudeConfig(page, folder, label, TAB_MS)
  await expect.poll(() => toolUrls().length, { timeout: TAB_MS }).toBeGreaterThan(before)
  return toolUrls()[before]
}

async function connect(url: string): Promise<ToolClient> {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js')
  // The server listens on 127.0.0.1 alone; the file names localhost.
  const target = new URL(url)
  if (target.hostname === 'localhost') target.hostname = '127.0.0.1'
  const client = new Client({ name: 'vision-own-pages-e2e', version: '0.0.0' })
  await client.connect(new SSEClientTransport(target))
  const tools = client as unknown as ToolClient
  clients.push(tools)
  return tools
}

async function call(client: ToolClient, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 90_000 }) as { isError?: boolean; content?: Array<{ type: string; text?: string }> }
  const content = r.content ?? []
  const text = content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
  let data: unknown
  try { data = (JSON.parse(text) as { data?: unknown }).data } catch { data = undefined }
  return { isError: r.isError === true, text, images: content.filter((c) => c.type === 'image').length, data }
}

/** A call that must work. */
async function good(client: ToolClient, name: string, args: Record<string, unknown> = {}): Promise<Answer> {
  const answer = await call(client, name, args)
  expect(answer.isError, `${name}: ${answer.text}`).toBe(false)
  return answer
}

/** The browser's port and path, as it wrote them into its profile folder. */
async function browserAt(): Promise<{ port: number; ws: string }> {
  const temp = (await ctx!.app.evaluate(() => process.env.TEMP || process.env.TMP || '')) || os.tmpdir()
  for (const browser of ['chrome', 'edge']) {
    const file = path.join(temp, `${browser}-debug-${LANE}`, 'DevToolsActivePort')
    if (!fs.existsSync(file)) continue
    const [port, ws] = fs.readFileSync(file, 'utf8').split('\n')
    return { port: Number(port), ws: ws.trim() }
  }
  throw new Error('no port file in the browser\'s profile folder')
}

const answersOn = (port: number): Promise<boolean> =>
  fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2_000) }).then((r) => r.ok, () => false)

/** A DevTools connection of the test's own, to the browser itself. */
async function devtools<T>(use: (client: any) => Promise<T>): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const CDP = require('chrome-remote-interface')
  const { port, ws } = await browserAt()
  const client = await CDP({ host: '127.0.0.1', port, target: ws })
  try { return await use(client) } finally { await client.close() }
}

/** The text of every frame of the pages whose address holds `part`, read by the test itself. */
async function frameTexts(part: string): Promise<string[]> {
  return devtools(async (client) => {
    const { targetInfos } = await client.Target.getTargets()
    const texts: string[] = []
    const wanted = targetInfos.filter((t: { type: string; url: string }) => t.type === 'iframe' || (t.type === 'page' && t.url.includes(part)))
    for (const target of wanted) {
      const { sessionId } = await client.Target.attachToTarget({ targetId: target.targetId, flatten: true })
      const tree = await client.send('Page.getFrameTree', {}, sessionId)
      const frames: string[] = []
      const walk = (node: { frame: { id: string }; childFrames?: any[] }) => { frames.push(node.frame.id); node.childFrames?.forEach(walk) }
      walk(tree.frameTree)
      for (const frameId of frames) {
        const world = await client.send('Page.createIsolatedWorld', { frameId }, sessionId)
        const read = await client.send('Runtime.evaluate', { expression: 'document.documentElement.innerText', contextId: world.executionContextId, returnByValue: true }, sessionId)
        texts.push(String(read.result.value ?? ''))
      }
      await client.Target.detachFromTarget({ sessionId })
    }
    return texts
  })
}

function servePages(): Promise<string> {
  server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const to = url.searchParams.get('to') ?? ''
    if (url.pathname === '/redirect') { res.writeHead(302, { location: to }); res.end(); return }
    if (url.pathname === '/empty') { res.writeHead(204); res.end(); return }
    const pages: Record<string, string> = {
      '/built': '<title>Built site</title><h1>Shown words</h1><div style="display:none">unshown words</div>',
      '/second': '<title>Second</title><p>Second page</p>',
      '/asks': '<title>Asks</title><p>Words not saved</p><script>onbeforeunload = (e) => { e.preventDefault(); return 1 }</script>',
      '/parts': '<title>Parts</title><p id="one">First part</p><p id="two">Second part</p>',
      '/link': `<title>Link</title><a id="go" href="${to}">go</a>`,
      '/new-window': '<title>Opener</title><a id="go" href="/second" target="_blank">go</a>',
      '/frame': `<title>Frame</title><iframe src="${to}" width="600" height="400"></iframe><p>outer words</p>`,
    }
    res.writeHead(pages[url.pathname] ? 200 : 404, { 'content-type': 'text/html' })
    res.end(`<!doctype html>${pages[url.pathname] ?? ''}`)
  })
  return new Promise((resolve) => server!.listen(0, () => resolve(`http://localhost:${(server!.address() as { port: number }).port}`)))
}

const withTo = (page: string, to: string): string => `${site}${page}?to=${encodeURIComponent(to)}`

test.beforeAll(async () => {
  test.setTimeout(180_000)
  site = await servePages()
  ctx = await launchIsolatedApp({ env: standInClaude })
  await connect(await openTab('first'))
  await connect(await openTab('second'))
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  for (const client of clients) await client.close().catch(() => undefined)
  await closeIsolatedApp(ctx)
  server?.close()
})

test('an http page on localhost opens, shows its text and is photographed', async () => {
  const [a] = clients
  await good(a, 'vision_navigate', { url: `${site}/built` })
  const text = await good(a, 'vision_text')
  expect(text.data).toContain('Shown words')
  expect(text.data).not.toContain('unshown words')
  expect((await good(a, 'vision_screenshot')).images).toBe(1)
  const status = await good(a, 'vision_status')
  expect(Object.keys(status.data as object).sort()).toEqual(['browser', 'connected'])
})

test('an address that brings no new page is answered, and a load is heard while the app is busy', async () => {
  test.setTimeout(90_000)
  const [a] = clients
  await good(a, 'vision_navigate', { url: `${site}/parts` })
  await good(a, 'vision_navigate', { url: `${site}/parts#two` })
  expect((await good(a, 'vision_text')).data).toContain('Second part')
  const empty = await call(a, 'vision_navigate', { url: `${site}/empty` })
  expect(empty.isError).toBe(true)
  expect(empty.text).toContain('opened no page')
  expect((await good(a, 'vision_url')).data).toBe(`${site}/parts#two`)
  await good(a, 'vision_navigate', { url: `${site}/asks` })
  await good(a, 'vision_click', { target: 'p' })
  const asked = await devtools(async (client) => {
    const { targetInfos } = await client.Target.getTargets()
    const { targetId } = targetInfos.find((t: { type: string; url: string }) => t.type === 'page' && t.url === `${site}/asks`)
    const { sessionId } = await client.Target.attachToTarget({ targetId, flatten: true })
    let n = 0
    client.on('Page.javascriptDialogOpening', (d: { type: string }) => { if (d.type === 'beforeunload') n++ })
    await client.send('Page.enable', {}, sessionId)
    await good(a, 'vision_navigate', { url: `${site}/parts` })
    return n
  })
  expect(asked, 'the page asked whether it may be left').toBe(1)
  expect((await good(a, 'vision_text')).data).toContain('First part')
  // The app's main process, busy in stretches of 60 ms: a page's load comes in one go with the browser's answer.
  await ctx!.app.evaluate(() => {
    const g = globalThis as unknown as { __busy?: NodeJS.Timeout }
    g.__busy = setInterval(() => { const t = Date.now(); while (Date.now() - t < 60) { /* busy */ } }, 65)
  })
  try {
    for (let i = 0; i < 20; i++) await good(a, 'vision_navigate', { url: `${site}/${i % 2 ? 'built' : 'second'}` })
  } finally {
    await ctx!.app.evaluate(() => { clearInterval((globalThis as unknown as { __busy?: NodeJS.Timeout }).__busy) })
  }
})

test('a file address is not opened, by the tool or by the page itself', async () => {
  const [a] = clients
  const file = path.join(ctx!.dataDir, 'kept.txt')
  fs.writeFileSync(file, 'words of a file')
  const address = pathToFileURL(file).href
  const refused = await call(a, 'vision_navigate', { url: address })
  expect(refused.isError).toBe(true)
  expect(refused.text).toContain(WEB_ONLY)
  await good(a, 'vision_eval', { expression: `location.href = ${JSON.stringify(address)}; 1` })
  await new Promise((r) => setTimeout(r, 1_000))
  expect((await good(a, 'vision_url')).data).toBe(`${site}/built`)
  expect((await good(a, 'vision_text')).text).not.toContain('words of a file')
})

test('the browser\'s own port shows nothing', async () => {
  const [a] = clients
  const { port } = await browserAt()
  const list = `http://127.0.0.1:${port}/json/list`
  for (const host of ['localhost', '127.0.0.1', '[::1]']) {
    const answer = await call(a, 'vision_navigate', { url: `http://${host}:${port}/json/list` })
    expect(answer.isError, host).toBe(true)
    expect(answer.text, host).toContain(WEB_ONLY)
  }
  /** What the reading tools give of the page as it stands. */
  const read = async (): Promise<string> => {
    const out: string[] = []
    for (const name of ['vision_text', 'vision_html', 'vision_url', 'vision_title']) {
      const answer = await call(a, name)
      // A tool that gives nothing says why: the page is not one to read.
      if (answer.isError) expect(answer.text, name).toContain(WEB_ONLY)
      out.push(answer.text)
    }
    return out.join('\n')
  }

  await good(a, 'vision_navigate', { url: `${site}/built` })
  // Script: a no-cors request says whether it was made at all, whatever the page may read of the answer. The port answers the
  // test itself, and this page's request to another port of this computer is made, so one that fails at the port was blocked.
  expect(await (await fetch(list)).text(), 'the port answers').toMatch(OF_THE_PORT)
  const asks = async (url: string): Promise<unknown> =>
    (await good(a, 'vision_eval', { expression: `fetch(${JSON.stringify(url)}, { mode: 'no-cors' }).then(() => 'made', () => 'blocked')` })).data
  expect(await asks(`${site.replace('localhost', '127.0.0.1')}/second`), 'script asking another port').toBe('made')
  expect(await asks(list), 'script asking the port').toBe('blocked')
  await call(a, 'vision_eval', { expression: `location.href = ${JSON.stringify(list)}; 1` })
  await new Promise((r) => setTimeout(r, 1_000))
  expect(await read(), 'script going there').not.toMatch(OF_THE_PORT)

  await good(a, 'vision_navigate', { url: withTo('/link', list) })
  await good(a, 'vision_click', { target: '#go' })
  await new Promise((r) => setTimeout(r, 1_000))
  expect(await read(), 'a link').not.toMatch(OF_THE_PORT)

  await call(a, 'vision_navigate', { url: withTo('/redirect', list) })
  expect(await read(), 'a redirect').not.toMatch(OF_THE_PORT)

  // The control: the test's own reading sees what a frame shows.
  await good(a, 'vision_navigate', { url: withTo('/frame', `${site}/second`) })
  await expect.poll(async () => (await frameTexts('/frame')).join('\n')).toContain('Second page')
  // The frame shows nothing of the port; where it did, the picture is not given.
  await good(a, 'vision_navigate', { url: withTo('/frame', list) })
  await new Promise((r) => setTimeout(r, 1_000))
  const inFrames = (await frameTexts('/frame')).join('\n')
  const picture = await call(a, 'vision_screenshot')
  if (OF_THE_PORT.test(inFrames)) {
    expect(picture.images, 'a frame that loaded the port is not photographed').toBe(0)
    expect(picture.text).toContain(WEB_ONLY)
  }
  expect(await read(), 'a frame').not.toMatch(OF_THE_PORT)
})

test('each session sees its own pages, with the ones its page opens', async () => {
  const [a, b] = clients
  await good(a, 'vision_navigate', { url: `${site}/new-window` })
  await good(b, 'vision_navigate', { url: `${site}/built` })
  await good(a, 'vision_click', { target: '#go' })
  const urls = async (client: ToolClient): Promise<string[]> => ((await good(client, 'vision_tabs')).data as Array<{ url: string }>).map((t) => t.url).sort()
  await expect.poll(() => urls(a)).toEqual([`${site}/new-window`, `${site}/second`])
  expect(await urls(b)).toEqual([`${site}/built`])
})

test('with the browser\'s first page closed, the tools go on', async () => {
  const [a] = clients
  const closed = await devtools(async (client) => {
    const { browserContextIds } = await client.Target.getBrowserContexts()
    const { targetInfos } = await client.Target.getTargets()
    const first = targetInfos.filter((t: { type: string; browserContextId?: string }) => t.type === 'page' && !browserContextIds.includes(t.browserContextId))
    for (const t of first) await client.Target.closeTarget({ targetId: t.targetId })
    return first.length
  })
  expect(closed).toBeGreaterThan(0)
  await good(a, 'vision_tabs')
  await good(a, 'vision_navigate', { url: `${site}/built` })
  expect((await good(a, 'vision_url')).data).toBe(`${site}/built`)
})

test('after the connection to the browser is lost, no page set of before is left', async () => {
  const [a] = clients
  const contexts = (): Promise<string[]> => devtools(async (client) => (await client.Target.getBrowserContexts()).browserContextIds)
  const before = await contexts()
  expect(before.length).toBeGreaterThan(0)
  const { port } = await browserAt()
  // Every socket the app holds to the browser, closed from inside the app.
  const dropped = await ctx!.app.evaluate((_electron, to: number) => {
    const handles = (process as unknown as { _getActiveHandles(): Array<{ remotePort?: number; destroy?: () => void }> })._getActiveHandles()
    let n = 0
    for (const h of handles) if (h && h.remotePort === to && typeof h.destroy === 'function') { h.destroy(); n++ }
    return n
  }, port)
  expect(dropped).toBeGreaterThan(0)
  await expect.poll(async () => (await contexts()).filter((id) => before.includes(id)), { timeout: 30_000 }).toEqual([])
  await expect.poll(async () => (await call(a, 'vision_navigate', { url: `${site}/built` })).isError, { timeout: 60_000 }).toBe(false)
  expect((await good(a, 'vision_text')).data).toContain('Shown words')
})

test('Stop browser and the end of the app leave no browser', async () => {
  const [a] = clients
  const { port } = await browserAt()
  expect(await answersOn(port)).toBe(true)
  await ctx!.page.evaluate(() => (window as unknown as { electronAPI: { vision: { stop: () => Promise<unknown> } } }).electronAPI.vision.stop())
  await expect.poll(() => answersOn(port), { timeout: 30_000 }).toBe(false)

  // Start browser again, then end the app as a person does.
  await ctx!.page.evaluate(() => (window as unknown as { electronAPI: { vision: { launch: (b: string, p: number, u?: string, h?: boolean) => Promise<unknown> } } }).electronAPI.vision.launch('chrome', 0, undefined, true))
  await expect.poll(async () => (await call(a, 'vision_navigate', { url: `${site}/built` })).isError, { timeout: 60_000 }).toBe(false)
  const again = (await browserAt()).port
  expect(await answersOn(again)).toBe(true)
  const child = ctx!.app.process()
  await quitApp({
    child,
    watch: watchClose(child),
    firstQuit: () => ctx!.app.evaluate(({ app }) => { setTimeout(() => app.quit(), 0) }),
    secondQuit: () => ctx!.app.close(),
    say: (line) => console.warn(line),
  })
  await expect.poll(() => answersOn(again), { timeout: 15_000 }).toBe(false)
})
