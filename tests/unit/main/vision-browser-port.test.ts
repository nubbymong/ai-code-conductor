// The browser is started on a port the system gives, and writes it in its
// profile folder. These drive the manager with a fake chrome-remote-interface
// and a real port file in the test's own temp folder.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs'
import * as http from 'node:http'
import * as os from 'node:os'
import * as path from 'node:path'
import type { AddressInfo } from 'node:net'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))

const { _setCdpForTest, VisionManager } = await import('../../../src/main/vision-manager')

const BROWSER_PATH = '/devtools/browser/11111111-2222-3333-4444-555555555555'

/** A chrome-remote-interface that records the port of every client and list, and what each client was made for.
 *  A client made with no target is bound to the first page, as the real one is: it goes when that page does. */
function recordingCdp() {
  const ports: unknown[] = []
  /** The targets asked for by each client that is not a page's. */
  const roots: unknown[] = []
  const dropped: Array<() => void> = []
  const targets: Array<{ targetId: string; id: string; type: string; url: string; title: string; browserContextId?: string }> = [
    { targetId: 'first', id: 'first', type: 'page', url: 'about:blank', title: '' },
  ]
  let made = 0
  const client = (boundToFirstPage: boolean) => ({
    on: (event: string, cb: () => void) => { if (event === 'disconnect') dropped.push(cb) },
    removeListener: (_event: string, cb: () => void) => { const i = dropped.indexOf(cb); if (i >= 0) dropped.splice(i, 1) },
    close: async () => {},
    Page: { enable: async () => {}, navigate: async () => ({}), frameNavigated: () => () => {}, loadEventFired: () => () => {}, javascriptDialogOpening: () => () => {} },
    Runtime: { enable: async () => {}, evaluate: async () => ({ result: { value: '' } }) },
    Network: { enable: async () => {}, setBlockedURLs: async () => {} },
    Target: {
      createBrowserContext: async () => ({ browserContextId: 'ctx' }),
      createTarget: async () => { const id = `t${++made}`; targets.push({ targetId: id, id, type: 'page', url: 'about:blank', title: '', browserContextId: 'ctx' }); return { targetId: id } },
      getTargets: async () => {
        if (boundToFirstPage && !targets.some((t) => t.targetId === 'first')) throw new Error('WebSocket is not open')
        return { targetInfos: targets }
      },
      closeTarget: async () => ({}),
      disposeBrowserContext: async () => ({}),
    },
  })
  const cdp = Object.assign(async (opts: { port?: unknown; target?: string }) => {
    ports.push(opts.port)
    if (!opts.target || opts.target.startsWith('/')) roots.push(opts.target)
    return client(!opts.target)
  }, {
    List: async (opts: { port?: unknown }) => { ports.push(opts.port); return targets },
    New: async () => ({}), Activate: async () => {}, Close: async () => {},
  })
  const closeFirstPage = () => { targets.splice(targets.findIndex((t) => t.targetId === 'first'), 1) }
  /** The browser's connection ends by itself. */
  const drop = () => { for (const cb of dropped.splice(0)) cb() }
  return { cdp, ports, roots, drop, closeFirstPage }
}

/** A port nothing listens on, for the lane number. */
async function unusedPort(): Promise<number> {
  const s = http.createServer()
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const port = (s.address() as AddressInfo).port
  await new Promise<void>((r) => s.close(() => r()))
  return port
}

const profileOf = (lane: number) => path.join(process.env.TEMP || process.env.TMP || os.tmpdir(), `chrome-debug-${lane}`)
const writePortFile = (lane: number, port: number) => {
  fs.mkdirSync(profileOf(lane), { recursive: true })
  fs.writeFileSync(path.join(profileOf(lane), 'DevToolsActivePort'), `${port}\n${BROWSER_PATH}\n`)
}
/** Waits, with real time, for `what` to hold. */
const until = async (what: () => boolean) => {
  for (let i = 0; i < 300 && !what(); i++) await new Promise((r) => setTimeout(r, 10))
  expect(what(), 'what was waited for').toBe(true)
}

describe('the port the browser writes in its profile folder', () => {
  let lane = 0
  let fake: ReturnType<typeof recordingCdp>
  let vm: InstanceType<typeof VisionManager>
  const servers: http.Server[] = []
  /** What answers /json/version: the browser the file names, unless a test says another. */
  let answersAs = BROWSER_PATH
  let asked = 0
  const answering = async (): Promise<number> => {
    const server = http.createServer((_req, res) => { asked++; res.end(JSON.stringify({ webSocketDebuggerUrl: `ws://127.0.0.1:1${answersAs}` })) })
    servers.push(server)
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    return (server.address() as AddressInfo).port
  }

  beforeEach(async () => {
    answersAs = BROWSER_PATH
    asked = 0
    lane = await unusedPort()
    fake = recordingCdp()
    _setCdpForTest(fake.cdp)
    vm = new VisionManager(lane, 'chrome')
  })
  afterEach(async () => {
    vi.useRealTimers()
    await vm.stop()
    _setCdpForTest(null)
    for (const s of servers.splice(0)) await new Promise<void>((r) => s.close(() => r()))
    fs.rmSync(profileOf(lane), { recursive: true, force: true })
  })

  it('reads the port from the browser\'s profile folder, for every client and list', async () => {
    writePortFile(lane, 51000)
    expect(await vm.connectNow()).toBe(true)
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 's' })
    await vm.executeCommand({ command: 'navigate', args: ['http://b'], sessionId: 's' })
    expect(fake.ports.length).toBeGreaterThan(2)
    expect([...new Set(fake.ports)]).toEqual([51000])
  })

  it('is not connected while there is no port file, and tries no port', async () => {
    expect(await vm.connectNow()).toBe(false)
    expect(fake.ports).toEqual([])
  })

  it('uses the new port once the browser has written another', async () => {
    const first = await answering()
    const second = await answering()
    writePortFile(lane, first)
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await vm.start(() => null)
    expect(fake.ports).toEqual([first])
    writePortFile(lane, second)
    vi.advanceTimersByTime(30_000)
    await until(() => fake.ports.includes(second))
    expect(fake.ports.at(-1)).toBe(second)
    expect(vm.isConnected()).toBe(true)
  })

  it('connects to the browser by the path it writes down, so the first page can be closed', async () => {
    writePortFile(lane, 51000)
    expect(await vm.connectNow()).toBe(true)
    expect(fake.roots).toEqual([BROWSER_PATH])
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 's' })
    fake.closeFirstPage()
    expect(await vm.executeCommand({ command: 'tabs', args: [], sessionId: 's' })).toMatchObject({ ok: true })
  })

  it('connects again when the browser\'s connection drops', async () => {
    writePortFile(lane, 51000)
    expect(await vm.connectNow()).toBe(true)
    fake.drop()
    await until(() => fake.roots.length === 2 && vm.isConnected())
    expect(fake.roots).toEqual([BROWSER_PATH, BROWSER_PATH])
    expect(vm.isConnected()).toBe(true)
  })

  /** A manager connected to a browser that answers, with a page of session 's', and then no port file to read. */
  async function connectedWithoutTheFile(): Promise<void> {
    writePortFile(lane, await answering())
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await vm.start(() => null)
    expect((await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 's' })).ok).toBe(true)
    fs.rmSync(path.join(profileOf(lane), 'DevToolsActivePort'))
  }

  it('keeps a connected browser and its pages when a look finds no port file and the browser answers', async () => {
    await connectedWithoutTheFile()
    vi.advanceTimersByTime(30_000)
    await until(() => asked === 1 || !vm.isConnected())
    await new Promise((r) => setTimeout(r, 30))
    expect(asked).toBe(1)
    expect(vm.isConnected()).toBe(true)
    expect(vm.sessionIds()).toEqual(['s'])
    expect(fake.roots).toEqual([BROWSER_PATH])
  })

  it('is not connected once there is no port file and the browser stops answering', async () => {
    await connectedWithoutTheFile()
    for (const s of servers) { s.closeAllConnections(); s.close() }
    vi.advanceTimersByTime(30_000)
    await until(() => !vm.isConnected())
    expect(vm.isConnected()).toBe(false)
    expect(vm.sessionIds()).toEqual([])
  })

  it('goes by the file alone once the connection is gone: with none to read, the address it had is not asked', async () => {
    writePortFile(lane, await answering())
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await vm.start(() => null)
    expect(vm.isConnected()).toBe(true)
    fs.rmSync(path.join(profileOf(lane), 'DevToolsActivePort'))
    fake.drop()
    await until(() => !vm.isConnected())
    // The look has read the folder, found no file, and had the time to ask.
    const looked = vi.spyOn(vm as unknown as { unreachable: () => void }, 'unreachable')
    vi.advanceTimersByTime(30_000)
    await until(() => looked.mock.calls.length === 1)
    await new Promise((r) => setTimeout(r, 30))
    expect({ connected: vm.isConnected(), asked, roots: fake.roots }).toEqual({ connected: false, asked: 0, roots: [BROWSER_PATH] })
  })

  it('an answer that comes once another browser is connected leaves that one and its pages', async () => {
    const waiting: http.ServerResponse[] = []
    const slow = http.createServer((_req, res) => { waiting.push(res) })
    servers.push(slow)
    await new Promise<void>((r) => slow.listen(0, '127.0.0.1', r))
    writePortFile(lane, (slow.address() as AddressInfo).port)
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await vm.start(() => null)
    vi.advanceTimersByTime(30_000)
    await until(() => waiting.length === 1)
    writePortFile(lane, await answering())
    fake.drop()
    await until(() => vm.isConnected() && fake.roots.length === 2)
    expect((await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 's' })).ok).toBe(true)
    slow.closeAllConnections()
    await new Promise((r) => setTimeout(r, 100))
    expect({ connected: vm.isConnected(), pages: vm.sessionIds(), roots: fake.roots.length }).toEqual({ connected: true, pages: ['s'], roots: 2 })
  })

  it('a connection that is made after the stop is closed and not kept', async () => {
    let give: (v: unknown) => void = () => {}
    let asks = 0
    let closed = 0
    _setCdpForTest(Object.assign(async () => { asks++; return new Promise((r) => { give = r }) }, { List: async () => [] }) as never)
    writePortFile(lane, 51000)
    const connecting = vm.connectNow()
    await until(() => asks === 1)
    await vm.stop()
    give({ on: () => {}, close: async () => { closed++ } })
    expect({ answer: await connecting, connected: vm.isConnected(), closed }).toEqual({ answer: false, connected: false, closed: 1 })
  })

  it('takes a program that answers on the port with another path for not connected', async () => {
    const port = await answering()
    await vm.stop()
    vm = new VisionManager(port, 'chrome')
    writePortFile(port, port)
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    await vm.start(() => null)
    vi.advanceTimersByTime(30_000)
    await until(() => asked === 1)
    await new Promise((r) => setTimeout(r, 30))
    expect(vm.isConnected()).toBe(true)
    answersAs = '/devtools/browser/99999999-0000-0000-0000-000000000000'
    vi.advanceTimersByTime(30_000)
    await until(() => !vm.isConnected())
    expect(vm.isConnected()).toBe(false)
    fs.rmSync(profileOf(port), { recursive: true, force: true })
  })
})
