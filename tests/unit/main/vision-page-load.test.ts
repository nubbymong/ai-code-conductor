/**
 * vision_navigate and vision_reload answer: when the page has loaded, at once
 * when no new page is coming, and after 30 seconds when a page has not finished
 * or none has come. A stop of the browser ends while a call waits.
 * The browser is a stand-in whose messages the test sends in the order it wants.
 */
import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => '', isPackaged: false }, BrowserWindow: class {}, nativeImage: {} }))
vi.mock('../../../src/main/debug-logger', () => ({ logInfo: () => {}, logError: () => {} }))
vi.mock('../../../src/main/conductor-mcp-server', () => ({ getConductorMcpPort: () => 1 }))

import { openAndWait, PAGE_LOAD_WAIT_SECONDS } from '../../../src/main/vision-page-load'
import { VisionManager, _setCdpForTest, _setDevtoolsEndpointForTest } from '../../../src/main/vision-manager'

const SITE = 'http://localhost:3000/'

/** One page's DevTools client: `heard` counts what listens on it. */
class PageStandIn extends EventEmitter {
  answer: Record<string, unknown> | undefined = { frameId: 'f', loaderId: 'l1' }
  /** Whether the browser answers at all: it waits for the server. */
  answers = true
  /** What the browser sends before its answer is handed over. */
  before: () => void = () => {}
  /** What it sends after. */
  after: () => void = () => {}
  closed = 0
  stopped = 0
  accepted: unknown[] = []
  private listen = (name: string) => (heard: (...a: any[]) => void) => { this.on(name, heard); return () => { this.off(name, heard) } }
  private open = async (): Promise<unknown> => {
    this.before()
    setTimeout(() => this.after(), 10)
    return this.answers ? this.answer : new Promise(() => {})
  }
  Page = { enable: async () => {}, frameNavigated: this.listen('navigated'), loadEventFired: this.listen('load'), navigate: this.open, reload: this.open,
    javascriptDialogOpening: this.listen('dialog'), handleJavaScriptDialog: async (o: unknown) => { this.accepted.push(o) }, stopLoading: async () => { this.stopped++ } }
  Runtime = { enable: async () => {} }
  Network = { enable: async () => {}, setBlockedURLs: async () => {} }
  /** As the DevTools client closes: it takes 400 ms, and a second close takes the first one's listener away. */
  close = (): Promise<void> => {
    this.closed++
    this.removeAllListeners('closed')
    if (this.closed === 1) setTimeout(() => this.emit('closed'), 400)
    return new Promise((resolve) => { this.once('closed', resolve) })
  }
  commit(loaderId = 'l1', parentId?: string): void { this.emit('navigated', { frame: { loaderId, parentId } }) }
  heard(): number { return this.eventNames().filter((n) => n !== 'closed').reduce((n, name) => n + this.listenerCount(name), 0) }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers(); _setCdpForTest(null); _setDevtoolsEndpointForTest(null as never) })

/** The outcome of a call once `ms` have passed: 'waiting' while it has none. */
async function after<T>(call: Promise<T>, ms: number): Promise<T | 'waiting' | string> {
  let is: T | 'waiting' | string = 'waiting'
  call.then((v) => { is = v }, (e: Error) => { is = `threw: ${e.message}` })
  await vi.advanceTimersByTimeAsync(ms)
  return is
}

describe('openAndWait', () => {
  const run = (page: PageStandIn, next: string | true | null = 'l1', kept = () => true) =>
    openAndWait(page as never, () => page.Page.navigate(), () => next, kept).then((r) => r.load)

  it('hears a load that comes together with the answer', async () => {
    const page = new PageStandIn()
    page.before = () => { page.commit(); page.emit('load') }
    expect(await after(run(page), 0)).toBe('loaded')
    expect(page.heard()).toBe(0)
  })

  it('answers when a load comes later, not before', async () => {
    const page = new PageStandIn()
    page.before = () => page.commit()
    const call = run(page)
    expect(await after(call, 5000)).toBe('waiting')
    page.emit('load')
    expect(await after(call, 0)).toBe('loaded')
  })

  it('does not take the load of the page before for the new one, nor a frame for the page', async () => {
    const page = new PageStandIn()
    page.before = () => { page.emit('load'); page.commit('l1', 'parent'); page.emit('load') }
    const call = run(page)
    expect(await after(call, 1000)).toBe('waiting')
    page.commit()
    page.emit('load')
    expect(await after(call, 0)).toBe('loaded')
  })

  it('does not take a page that was on its way before the call for the one asked for', async () => {
    const page = new PageStandIn()
    page.before = () => { page.commit('earlier'); page.emit('load') }
    const call = run(page)
    expect(await after(call, 1000)).toBe('waiting')
    page.commit()
    expect(await after(call, 1000)).toBe('waiting')
    page.emit('load')
    expect(await after(call, 0)).toBe('loaded')
  })

  it('takes the load of the page a redirect of the page leads to', async () => {
    const page = new PageStandIn()
    page.after = () => { page.commit(); page.commit('next'); page.emit('load') }
    expect(await after(run(page), 10)).toBe('loaded')
  })

  it('waits for the page a redirect leads to when the first has loaded already', async () => {
    const page = new PageStandIn()
    page.before = () => { page.commit(); page.emit('load'); page.commit('next') }
    const call = run(page)
    expect(await after(call, 1000)).toBe('waiting')
    page.emit('load')
    expect(await after(call, 0)).toBe('loaded')
  })

  it('takes any new page for a reload, whose answer names none', async () => {
    const page = new PageStandIn()
    page.after = () => { page.commit('new'); page.emit('load') }
    expect(await after(run(page, true), 10)).toBe('loaded')
  })

  it('answers at once when no new page is coming', async () => {
    const page = new PageStandIn()
    expect(await after(run(page, null), 0)).toBe('none')
    expect(page.heard()).toBe(0)
  })

  it('answers after its time when the page has not finished', async () => {
    const page = new PageStandIn()
    page.before = () => page.commit()
    const call = run(page)
    expect(await after(call, PAGE_LOAD_WAIT_SECONDS * 1000 - 500)).toBe('waiting')
    expect(await after(call, 1000)).toBe('loading')
    expect(page.heard()).toBe(0)
  })

  it('answers after the same time when the browser has not answered, or no page came', async () => {
    const silent = new PageStandIn()
    silent.answers = false
    const page = new PageStandIn()
    const calls = [run(silent), run(page), run(page, true)]
    for (const call of calls) expect(await after(call, 0)).toBe('waiting')
    await vi.advanceTimersByTimeAsync(PAGE_LOAD_WAIT_SECONDS * 1000 - 500)
    for (const call of calls) expect(await after(call, 0)).toBe('waiting')
    await vi.advanceTimersByTimeAsync(1000)
    for (const call of calls) expect(await after(call, 0)).toBe('unopened')
    expect(silent.heard() + page.heard()).toBe(0)
  })

  it('leaves a page that asks whether it may be left, and answers no other dialog', async () => {
    const page = new PageStandIn()
    page.answers = false
    void run(page)
    page.emit('dialog', { type: 'alert' })
    expect(page.accepted).toEqual([])
    page.emit('dialog', { type: 'beforeunload' })
    expect(page.accepted).toEqual([{ accept: true }])
  })

  it('ends with the connection, and with the page no longer the session’s', async () => {
    const page = new PageStandIn()
    const cut = run(page)
    expect(await after(cut, 100)).toBe('waiting')
    page.emit('disconnect')
    expect(await after(cut, 0)).toBe('threw: WebSocket connection closed')
    let mine = true
    page.answers = false
    const stopped = run(page, 'l1', () => mine)
    expect(await after(stopped, 1000)).toBe('waiting')
    mine = false
    expect(await after(stopped, 300)).toBe('threw: WebSocket connection closed')
    expect(page.heard()).toBe(0)
  })

  it('leaves nothing listening when the browser refuses', async () => {
    const page = new PageStandIn()
    expect(await after(openAndWait(page as never, async () => { throw new Error('no') }, () => 'l1', () => true), 0)).toBe('threw: no')
    expect(page.heard()).toBe(0)
  })
})

describe('the two commands', () => {
  /** A manager on a browser that gives each session `page`. */
  const contexts = { made: 0, ended: 0 }
  /** What the browser does before it lists its pages, and before it makes one. */
  let listing: () => Promise<void> | void
  let making: () => Promise<void> | void
  let pages = 0
  beforeEach(() => { contexts.made = 0; contexts.ended = 0; pages = 0; listing = making = () => {} })
  async function manager(page: PageStandIn, noContext = false): Promise<VisionManager> {
    const root = {
      on: () => {}, close: async () => {},
      Target: {
        createBrowserContext: async () => { if (noContext) throw new Error('no context'); contexts.made++; return { browserContextId: 'c' } },
        createTarget: async () => { pages++; await making(); return { targetId: 't' } }, closeTarget: async () => {}, disposeBrowserContext: async () => { contexts.ended++ }, getTargets: async () => ({ targetInfos: [] }),
      },
    }
    _setDevtoolsEndpointForTest((async () => ({ port: 9, path: '/devtools/browser/x' })) as never)
    _setCdpForTest(Object.assign(async (o: { target?: string }) => (o.target?.startsWith('/') ? root : page), { List: async () => { await listing(); return [{ id: 't', type: 'page' }] } }))
    const vm = new VisionManager(1, 'chrome')
    await vm.start(() => null)
    // The look at the browser every 30 seconds asks a real port: there is none here.
    ;(vm as unknown as { stopHeartbeat(): void }).stopHeartbeat()
    return vm
  }
  const go = (vm: VisionManager, url = SITE) => vm.executeCommand({ command: 'navigate', args: [url], sessionId: 's' })

  it('navigate answers with a load that came with the answer', async () => {
    const page = new PageStandIn()
    page.before = () => { page.commit(); page.emit('load') }
    expect(await after(go(await manager(page)), 0)).toEqual({ ok: true, data: { url: SITE } })
  })

  it('a part of the page already open is there at once', async () => {
    const page = new PageStandIn()
    page.answer = { frameId: 'f' }
    expect(await after(go(await manager(page), `${SITE}#part`), 0)).toEqual({ ok: true, data: { url: `${SITE}#part` } })
  })

  it('a file and an empty answer are said to be no page', async () => {
    const page = new PageStandIn()
    const vm = await manager(page)
    page.answer = { loaderId: 'l', errorText: 'net::ERR_ABORTED', isDownload: true }
    expect(await after(go(vm), 0)).toEqual({ ok: false, error: 'That address is a file to download, not a page. vision_url says which page is open.' })
    page.answer = { loaderId: 'l', errorText: 'net::ERR_ABORTED', isDownload: false }
    expect(await after(go(vm), 0)).toEqual({ ok: false, error: 'That address opened no page (net::ERR_ABORTED). vision_url says which page is open.' })
  })

  it('the browser’s own page for a site that does not answer counts as a page', async () => {
    const page = new PageStandIn()
    page.answer = { loaderId: 'l1', errorText: 'net::ERR_CONNECTION_REFUSED' }
    const call = go(await manager(page))
    expect(await after(call, 100)).toBe('waiting')
    page.commit()
    page.emit('load')
    expect(await after(call, 0)).toEqual({ ok: true, data: { url: SITE } })
  })

  it('a page that has not finished is said to be loading, beside the word on shared sign-ins', async () => {
    const page = new PageStandIn()
    page.before = () => page.commit()
    const vm = await manager(page, true)
    const wait = PAGE_LOAD_WAIT_SECONDS * 1000 + 500
    const loading = `The page was still loading after ${PAGE_LOAD_WAIT_SECONDS} seconds. What has arrived can be read.`
    expect(await after(go(vm), wait)).toEqual({ ok: true, data: { url: SITE, note: `${loading} Sessions share sign-ins in this browser.` } })
    expect(await after(go(vm), wait)).toEqual({ ok: true, data: { url: SITE, note: loading } })
    expect(await after(vm.executeCommand({ command: 'reload', args: [], sessionId: 's' }), wait)).toEqual({ ok: true, data: `reloaded. ${loading}` })
  })

  it('a server that does not answer: the call says that no page opened, and the browser stops asking', async () => {
    const page = new PageStandIn()
    const vm = await manager(page)
    const wait = PAGE_LOAD_WAIT_SECONDS * 1000 + 500
    const none = { ok: false, error: `No new page opened within ${PAGE_LOAD_WAIT_SECONDS} seconds. vision_url says which page is open.` }
    page.answers = false
    expect(await after(go(vm), wait)).toEqual(none)
    expect(page.stopped).toBe(1)
    page.answers = true
    page.answer = undefined
    expect(await after(vm.executeCommand({ command: 'reload', args: [], sessionId: 's' }), wait)).toEqual(none)
    expect(page.stopped).toBe(2)
  })

  it('does not stop a page that another call has asked for meanwhile', async () => {
    const page = new PageStandIn()
    const vm = await manager(page)
    const reload = vm.executeCommand({ command: 'reload', args: [], sessionId: 's' })
    expect(await after(reload, 25_000)).toBe('waiting')
    page.answers = false
    const navigate = go(vm)
    expect(await after(navigate, 6000)).toBe('waiting')
    expect(await after(reload, 0)).toMatchObject({ ok: false })
    expect(page.stopped).toBe(0)
    expect(await after(navigate, 25_000)).toMatchObject({ ok: false })
    expect(page.stopped).toBe(1)
  })

  it('a call whose page is let go while it is looked for says that the connection ended', async () => {
    const page = new PageStandIn()
    page.before = () => { page.commit(); page.emit('load') }
    const vm = await manager(page)
    await after(go(vm), 0)
    listing = () => { (vm as unknown as { sessions: Map<string, { client: unknown }> }).sessions.get('s')!.client = null }
    expect(await after(vm.executeCommand({ command: 'title', args: [], sessionId: 's' }), 0)).toEqual({ ok: false, error: "The connection to this session's page ended. Try again." })
  })

  it('a session that ends while its page is being made leaves none', async () => {
    const vm = await manager(new PageStandIn())
    let made = (): void => {}
    making = () => new Promise((resolve) => { made = resolve })
    const call = go(vm)
    expect(await after(call, 0)).toBe('waiting')
    const ended = vm.teardownSession('s').then(() => 'ended')
    expect(await after(ended, 100)).toBe('waiting')
    made()
    expect(await after(ended, 1000)).toBe('ended')
    expect(contexts).toEqual({ made: 1, ended: 1 })
    expect((vm as unknown as { sessions: Map<string, unknown> }).sessions.size).toBe(0)
  })

  it('a browser that goes while a page is being made: the call says so, and no second page is made', async () => {
    const vm = await manager(new PageStandIn())
    making = () => { (vm as unknown as { rootClient: unknown }).rootClient = null; throw new Error('gone') }
    expect(await after(go(vm), 0)).toMatchObject({ ok: false, error: expect.stringContaining('could not be opened in the browser') })
    expect(pages).toBe(1)
  })

  it('calls of a session that come together at its start have one page', async () => {
    const page = new PageStandIn()
    page.before = () => { page.commit(); page.emit('load') }
    const vm = await manager(page)
    const calls = [go(vm), go(vm)]
    expect(await after(Promise.all(calls), 0)).toEqual([{ ok: true, data: { url: SITE } }, { ok: true, data: { url: SITE } }])
    expect(contexts.made).toBe(1)
  })

  it('reload answers with a load that came with the answer', async () => {
    const page = new PageStandIn()
    page.answer = undefined
    page.before = () => { page.commit(); page.emit('load') }
    expect(await after((await manager(page)).executeCommand({ command: 'reload', args: [], sessionId: 's' }), 0)).toEqual({ ok: true, data: 'reloaded' })
  })

  it('a tab made current meanwhile ends the wait, and keeps its own connection', async () => {
    const page = new PageStandIn()
    const vm = await manager(page)
    const call = go(vm)
    expect(await after(call, 1000)).toBe('waiting')
    const other = new PageStandIn()
    const held = (vm as unknown as { sessions: Map<string, { client: unknown }> }).sessions.get('s')!
    held.client = other
    expect(await after(call, 300)).toEqual({ ok: false, error: 'WebSocket connection closed' })
    expect(held.client).toBe(other)
    expect(other.closed).toBe(0)
  })

  it.each(['navigate', 'reload'] as const)('a stop of the browser ends a %s that waits for a page, and itself', async (command) => {
    const page = new PageStandIn()
    const vm = await manager(page)
    const call = vm.executeCommand({ command, args: [SITE], sessionId: 's' })
    expect(await after(call, 1000)).toBe('waiting')
    const stop = vm.stop().then(() => 'stopped')
    expect(await after(call, 300)).toEqual({ ok: false, error: 'WebSocket connection closed' })
    expect(await after(stop, 1000)).toBe('stopped')
    expect(page.closed).toBe(1)
    expect(contexts.ended).toBe(1)
  })

  it('a connection that ends is let go once, and the next call makes it again', async () => {
    const page = new PageStandIn()
    const vm = await manager(page)
    const calls = [go(vm), go(vm)]
    expect(await after(Promise.all(calls), 1000)).toBe('waiting')
    page.emit('disconnect')
    expect(await after(Promise.all(calls), 1000)).toEqual([1, 2].map(() => ({ ok: false, error: 'WebSocket connection closed' })))
    expect(page.closed).toBe(1)
    page.before = () => { page.commit(); page.emit('load') }
    expect(await after(go(vm), 0)).toEqual({ ok: true, data: { url: SITE } })
  })
})
