// Bug 4: per-session vision router. The browser is shared, but each CCC session
// gets its OWN pinned CDP target inside its OWN BrowserContext, so a second
// session navigating can never repoint another session's calls (the prior
// "single shared client" model leaked across sessions). These tests drive a fake
// chrome-remote-interface so the router logic is verified without a real browser.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { _setCdpForTest, _setDevtoolsEndpointForTest, VisionManager } from '../../src/main/vision-manager'

/** A small page: elements with a display, and text. innerText is the browser's: of an element that is not drawn it is all of its
 *  source text, not nothing. */
interface FakeElement {
  nodeType: 1
  display: string
  childNodes: Array<FakeElement | { nodeType: 3; textContent: string }>
  parentElement: FakeElement | null
  textContent: string
  innerText?: string
  checkVisibility: () => boolean
}
interface FakeDocument { querySelector: (selector: string) => FakeElement | null }
const words = (text: string) => ({ nodeType: 3 as const, textContent: text })
function element(display: string, children: FakeElement['childNodes'], html = true): FakeElement {
  const el = {
    nodeType: 1 as const,
    display,
    childNodes: children,
    parentElement: null as FakeElement | null,
    get textContent(): string { return children.map((c) => c.textContent).join('') },
    checkVisibility(): boolean { return display !== 'none' && display !== 'contents' && (el.parentElement ? shownBox(el.parentElement) : true) },
  } as FakeElement
  if (html) {
    Object.defineProperty(el, 'innerText', {
      get: () => (el.checkVisibility() ? children.map((c) => (c.nodeType === 3 ? c.textContent : c.display === 'none' ? '' : c.innerText ?? c.textContent)).join('') : el.textContent),
    })
  }
  for (const c of children) if (c.nodeType === 1) c.parentElement = el
  return el
}
function shownBox(el: FakeElement): boolean {
  return el.display !== 'none' && (el.parentElement ? shownBox(el.parentElement) : true)
}

function makeFakeCdp(opts: { noBrowserContext?: boolean; noPages?: boolean; document?: FakeDocument } = {}) {
  let nextTarget = 1, nextContext = 1
  const targets: Array<{ id: string; type: string; title: string; url: string; contextId?: string; openerId?: string }> = []
  const contextOptions: unknown[] = []
  const viewportCalls: any[] = []
  const navigations: string[] = []
  const closedTargets: string[] = []
  const disposedContexts: string[] = []
  /** The addresses each page client was told to block, in the order told. */
  const blocked: Array<{ targetId: string; urls: string[] }> = []
  /** The addresses of the frames inside a page. */
  const frames: Record<string, string[]> = {}
  const dropped: Array<() => void> = []

  const targetClient = (targetId: string) => ({
    on: () => {}, removeListener: () => {},
    Network: {
      enable: async () => {},
      setBlockedURLs: async ({ urls }: { urls: string[] }) => { blocked.push({ targetId, urls }) },
    },
    Page: {
      getFrameTree: async () => ({
        frameTree: {
          frame: { url: targets.find(t => t.id === targetId)?.url ?? 'about:blank' },
          childFrames: (frames[targetId] ?? []).map((url) => ({ frame: { url } })),
        },
      }),
      enable: async () => {},
      navigate: async ({ url }: any) => { navigations.push(url); const t = targets.find(t => t.id === targetId); if (t) t.url = url },
      frameNavigated: () => () => {},
      loadEventFired: () => () => {}, javascriptDialogOpening: () => () => {},
      captureScreenshot: async () => ({ data: Buffer.from('img').toString('base64') }),
      reload: async () => {},
    },
    Runtime: {
      enable: async () => {},
      evaluate: async ({ expression }: any) => {
        const t = targets.find(t => t.id === targetId)
        if (expression === 'window.location.href') return { result: { value: t?.url } }
        if (expression === 'document.title') return { result: { value: t?.title } }
        // A document of the test's: the expression is run over it, as the page would.
        if (opts.document) return { result: { value: new Function('document', 'getComputedStyle', `return ${expression}`)(opts.document, (n: FakeElement) => ({ display: n.display })) } }
        return { result: { value: undefined } }
      },
    },
    Emulation: { setDeviceMetricsOverride: async (o: any) => { viewportCalls.push({ targetId, ...o }) } },
    Input: { dispatchMouseEvent: async () => {}, dispatchKeyEvent: async () => {} },
    close: async () => {},
  })

  /** The contexts that end with the connection they were made on (disposeOnDetach), by connection. */
  const endsWithRoot = (made: string[]) => ({
    on: (event: string, cb: () => void) => { if (event === 'disconnect') dropped.push(cb) },
    Target: {
      createBrowserContext: async (o: unknown) => {
        contextOptions.push(o)
        if (opts.noBrowserContext || opts.noPages) throw new Error('not supported')
        const browserContextId = 'ctx-' + (nextContext++)
        if ((o as { disposeOnDetach?: boolean }).disposeOnDetach) made.push(browserContextId)
        return { browserContextId }
      },
      createTarget: async ({ url, browserContextId }: any) => {
        if (opts.noPages) throw new Error('not supported')
        const id = 'tgt-' + (nextTarget++)
        targets.push({ id, type: 'page', title: '', url: url || 'about:blank', contextId: browserContextId })
        return { targetId: id }
      },
      closeTarget: async ({ targetId }: any) => { closedTargets.push(targetId); const i = targets.findIndex(t => t.id === targetId); if (i >= 0) targets.splice(i, 1) },
      disposeBrowserContext: async ({ browserContextId }: any) => {
        disposedContexts.push(browserContextId)
        for (let i = targets.length - 1; i >= 0; i--) if (targets[i].contextId === browserContextId) targets.splice(i, 1)
      },
      getTargets: async () => ({
        targetInfos: targets.map(t => ({ targetId: t.id, type: t.type, url: t.url, title: t.title, browserContextId: t.contextId ?? 'default', openerId: t.openerId })),
      }),
    },
    close: async () => {
      for (let i = targets.length - 1; i >= 0; i--) if (made.includes(targets[i].contextId ?? '')) targets.splice(i, 1)
    },
  })
  const rootClient = () => endsWithRoot([])

  const cdp: any = async (o: any) => {
    if (o?.target && !String(o.target).startsWith('/')) return targetClient(typeof o.target === 'string' ? o.target : o.target.id)
    return rootClient()
  }
  cdp.List = async () => targets.map(t => ({ ...t }))

  /** A page a page opens (a link in a new window): the opener's context. */
  const openFrom = (openerId: string, url: string) => {
    const opener = targets.find(t => t.id === openerId)!
    const id = 'tgt-' + (nextTarget++)
    targets.push({ id, type: 'page', title: '', url, contextId: opener.contextId, openerId })
    return id
  }

  /** The browser's connection ends by itself. */
  const drop = () => { for (const cb of dropped.splice(0)) cb() }

  return { cdp, targets, navigations, viewportCalls, closedTargets, disposedContexts, contextOptions, openFrom, blocked, frames, drop, removeTarget: (id: string) => { const i = targets.findIndex(t => t.id === id); if (i >= 0) targets.splice(i, 1) } }
}

const HERE_WORDS = 'The agent browser opens http and https pages only. For a site built in this project, use canvas_render with mode uat, or start a local server and open its http://localhost address.'
const FAR_WORDS = 'The agent browser opens http and https pages only. For a page built on this machine, send it with canvas_render as html.'

describe('VisionManager per-session router (Bug 4)', () => {
  let fake: ReturnType<typeof makeFakeCdp>
  let vm: VisionManager

  async function boot(fakeOpts = {}) {
    fake = makeFakeCdp(fakeOpts)
    _setCdpForTest(fake.cdp)
    _setDevtoolsEndpointForTest(async () => ({ port: 9222, path: '/devtools/browser/test' }))
    vm = new VisionManager(9222, 'chrome')
    await vm.start(() => null)
  }

  afterEach(async () => { await vm.stop(); _setCdpForTest(null); _setDevtoolsEndpointForTest(null) })

  it('isolates sessions: navigating one never moves the other', async () => {
    await boot()
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    await vm.executeCommand({ command: 'navigate', args: ['http://b'], sessionId: 'B' })
    const aUrl = await vm.executeCommand({ command: 'url', args: [], sessionId: 'A' })
    const bUrl = await vm.executeCommand({ command: 'url', args: [], sessionId: 'B' })
    expect(aUrl.data).toBe('http://a')
    expect(bUrl.data).toBe('http://b')
  })

  it('gives each session its own target inside its own BrowserContext', async () => {
    await boot()
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    await vm.executeCommand({ command: 'navigate', args: ['http://b'], sessionId: 'B' })
    expect(fake.targets).toHaveLength(2)
    expect(fake.targets[0].id).not.toBe(fake.targets[1].id)
    expect(fake.targets[0].contextId).toBeTruthy()
    expect(fake.targets[0].contextId).not.toBe(fake.targets[1].contextId)
  })

  it('reuses the same pinned target across calls from one session', async () => {
    await boot()
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    await vm.executeCommand({ command: 'eval', args: ['1+1'], sessionId: 'A' })
    expect(fake.targets).toHaveLength(1) // no second target spun up for the same session
  })

  it('guards a target closed underneath the session: errors, then re-allocates', async () => {
    await boot()
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    fake.removeTarget(fake.targets[0].id) // tab closed out from under the session
    const r = await vm.executeCommand({ command: 'url', args: [], sessionId: 'A' })
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/closed/i)
    const r2 = await vm.executeCommand({ command: 'navigate', args: ['http://a2'], sessionId: 'A' })
    expect(r2.ok).toBe(true)
  })

  it('setViewport applies device metrics to the session target', async () => {
    await boot()
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    const r = await vm.executeCommand({ command: 'setViewport', args: ['1440', '900', '2'], sessionId: 'A' })
    expect(r.ok).toBe(true)
    expect(fake.viewportCalls).toHaveLength(1)
    expect(fake.viewportCalls[0]).toMatchObject({ width: 1440, height: 900, deviceScaleFactor: 2 })
  })

  const navigate = (sid: string, url: string) => vm.executeCommand({ command: 'navigate', args: [url], sessionId: sid })
  const tabs = async (sid: string) => (await vm.executeCommand({ command: 'tabs', args: [], sessionId: sid })).data as Array<{ index: number; url: string; current: boolean }>
  const tab = (sid: string, i: number) => vm.executeCommand({ command: 'tab', args: [String(i)], sessionId: sid })
  const urlOf = async (sid: string) => (await vm.executeCommand({ command: 'url', args: [], sessionId: sid })).data

  it('lists the pages this session opened, and only those', async () => {
    await boot()
    await navigate('A', 'http://a')
    await navigate('B', 'http://b')
    expect((await tabs('A')).map(t => [t.url, t.current])).toEqual([['http://a', true]])
    expect((await tabs('B')).map(t => [t.url, t.current])).toEqual([['http://b', true]])
  })

  it('lists no pages for a session that has opened none, and makes none for it', async () => {
    await boot()
    await navigate('A', 'http://a')
    expect(await tabs('C')).toEqual([])
    expect(fake.targets).toHaveLength(1)
    const r = await tab('C', 0)
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/vision_navigate/)
    expect(fake.targets).toHaveLength(1)
  })

  it('lists a page that a page of the session opened', async () => {
    await boot()
    await navigate('A', 'http://a')
    fake.openFrom(fake.targets[0].id, 'http://opened')
    expect((await tabs('A')).map(t => t.url)).toEqual(['http://a', 'http://opened'])
  })

  it('a session without a context lists its own page and the pages opened from it, followed', async () => {
    await boot({ noBrowserContext: true })
    await navigate('A', 'http://a')
    await navigate('B', 'http://b')
    const own = fake.targets.find(t => t.url === 'http://a')!.id
    const opened = fake.openFrom(own, 'http://opened')
    fake.openFrom(opened, 'http://opened-again')
    // The browser lists a page before the one that opened it, too.
    fake.targets.reverse()
    expect((await tabs('A')).map(t => t.url)).toEqual(['http://opened-again', 'http://opened', 'http://a'])
    expect((await tabs('B')).map(t => t.url)).toEqual(['http://b'])
    // The page it came from can be closed: the pages seen stay the session's.
    fake.removeTarget(opened)
    expect((await tabs('A')).map(t => t.url)).toEqual(['http://opened-again', 'http://a'])
  })

  it('switches between the session\'s own pages, keeping its context and the other pages', async () => {
    await boot()
    await navigate('A', 'http://a')
    const opened = fake.openFrom(fake.targets[0].id, 'http://opened')
    const list = await tabs('A')
    const r = await tab('A', list.find(t => t.url === 'http://opened')!.index)
    expect(r.ok).toBe(true)
    expect(r.data).toMatchObject({ url: 'http://opened' })
    expect(await urlOf('A')).toBe('http://opened')
    expect((await tabs('A')).map(t => [t.url, t.current])).toEqual([['http://a', false], ['http://opened', true]])
    expect(fake.closedTargets).toEqual([])
    expect(fake.disposedContexts).toEqual([])
    // The session ends: its context goes as a whole, with every page in it.
    await vm.teardownSession('A')
    expect(fake.disposedContexts).toHaveLength(1)
    expect(fake.targets.map(t => t.id)).not.toContain(opened)
    expect(fake.targets).toEqual([])
  })

  it('takes the numbers vision_tabs gave, whatever the browser lists first', async () => {
    await boot()
    await navigate('A', 'http://a')
    const opened = fake.openFrom(fake.targets[0].id, 'http://opened')
    await tabs('A')
    fake.targets.reverse()
    expect((await tab('A', 1)).data).toMatchObject({ url: 'http://opened' })
    fake.removeTarget(opened)
    const gone = await tab('A', 1)
    expect(gone.ok).toBe(false)
    expect(gone.error).toMatch(/vision_tabs/)
    expect((await tab('A', 7)).error).toMatch(/out of range/)
  })

  it('a session without a context closes each page it made or that was opened from it', async () => {
    await boot({ noBrowserContext: true })
    await navigate('A', 'http://a')
    await navigate('B', 'http://b')
    fake.openFrom(fake.targets[0].id, 'http://opened')
    await vm.teardownSession('A')
    expect(fake.targets.map(t => t.url)).toEqual(['http://b'])
  })

  it('a current page that was closed leaves the other pages, and the next page is made in the same context', async () => {
    await boot()
    await navigate('A', 'http://a')
    const first = fake.targets[0]
    fake.openFrom(first.id, 'http://opened')
    fake.removeTarget(first.id)
    const r = await vm.executeCommand({ command: 'url', args: [], sessionId: 'A' })
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/closed/i)
    expect((await navigate('A', 'http://again')).ok).toBe(true)
    expect(fake.targets.map(t => [t.url, t.contextId])).toEqual([['http://opened', 'ctx-1'], ['http://again', 'ctx-1']])
    expect(fake.disposedContexts).toEqual([])
  })

  it('a switch to a page works after the current page was closed', async () => {
    await boot()
    await navigate('A', 'http://a')
    const first = fake.targets[0].id
    fake.openFrom(first, 'http://opened')
    await tabs('A')
    fake.removeTarget(first)
    expect((await tab('A', 1)).ok).toBe(true)
    expect(await urlOf('A')).toBe('http://opened')
  })

  it('makes its contexts to end with the connection', async () => {
    await boot()
    await navigate('A', 'http://a')
    expect(fake.contextOptions).toEqual([{ disposeOnDetach: true }])
  })

  it('a session without a context is told once that sessions share sign-ins', async () => {
    await boot({ noBrowserContext: true })
    const first = await navigate('A', 'http://a')
    expect(first.data).toEqual({ url: 'http://a', note: 'Sessions share sign-ins in this browser.' })
    expect((await navigate('A', 'http://b')).data).toEqual({ url: 'http://b' })
  })

  it('takes no page of somebody else when no page can be made: the sentence', async () => {
    await boot({ noPages: true })
    fake.targets.push({ id: 'tgt-other', type: 'page', title: '', url: 'http://somebody-elses' })
    const r = await navigate('A', 'http://a')
    expect(r.ok).toBe(false)
    expect(r.error).toBe('A page for this session could not be opened in the browser. Press Start browser on the MCP server row in Services, then try again.')
    expect((await vm.executeCommand({ command: 'url', args: [], sessionId: 'A' })).ok).toBe(false)
    expect(fake.targets[0].url).toBe('http://somebody-elses')
    expect(await tabs('A')).toEqual([])
  })

  it('teardownSession closes the target and disposes its context', async () => {
    await boot()
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    const tgt = fake.targets[0].id
    const ctx = fake.targets[0].contextId!
    await vm.teardownSession('A')
    expect(fake.closedTargets).toContain(tgt)
    expect(fake.disposedContexts).toContain(ctx)
  })

  it('vision_tab never takes a page of another session', async () => {
    await boot()
    await vm.executeCommand({ command: 'navigate', args: ['http://b'], sessionId: 'B' })
    const bTarget = fake.targets[0].id
    await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    await vm.executeCommand({ command: 'tabs', args: [], sessionId: 'A' })
    const r = await vm.executeCommand({ command: 'tab', args: ['1'], sessionId: 'A' })
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/out of range/)
    await vm.teardownSession('A')
    expect(fake.closedTargets).not.toContain(bTarget)
    expect(fake.targets.some(t => t.id === bTarget)).toBe(true)
  })

  it('falls back to a default-context pinned target when BrowserContext is unavailable', async () => {
    await boot({ noBrowserContext: true })
    const r = await vm.executeCommand({ command: 'navigate', args: ['http://a'], sessionId: 'A' })
    expect(r.ok).toBe(true)
    expect(fake.targets).toHaveLength(1)
    expect(fake.targets[0].contextId).toBeUndefined() // default context, but still per-session pinned
    // Still isolated from a second session.
    await vm.executeCommand({ command: 'navigate', args: ['http://b'], sessionId: 'B' })
    const aUrl = await vm.executeCommand({ command: 'url', args: [], sessionId: 'A' })
    expect(aUrl.data).toBe('http://a')
  })

  it('answers a file address and a data address with the sentence, and no page is made or moved', async () => {
    await boot()
    for (const url of ['file:///etc/hosts', 'data:text/html,<p>x</p>', 'chrome://version/', 'view-source:http://example.com/', 'javascript:alert(1)', 'example.com']) {
      const r = await vm.executeCommand({ command: 'navigate', args: [url], sessionId: 'A' })
      expect(r.ok, url).toBe(false)
      expect(r.error, url).toBe(HERE_WORDS)
      const far = await vm.executeCommand({ command: 'navigate', args: [url], sessionId: 'A', fromAnotherMachine: true })
      expect(far.error, url).toBe(FAR_WORDS)
    }
    expect(fake.targets).toEqual([])
    expect(fake.navigations).toEqual([])
  })

  it('opens an http page and an https page, with a name and password, a long address and the empty page', async () => {
    await boot()
    const urls = ['http://example.com/', 'https://user:pass@example.com/x', 'http://localhost:5173/', `http://example.com/${'a'.repeat(5000)}`, 'about:blank']
    for (const url of urls) expect((await vm.executeCommand({ command: 'navigate', args: [url], sessionId: 'A' })).ok, url).toBe(true)
    expect(fake.navigations).toEqual(urls)
  })

  it('reads the text that shows: not what is hidden, and nothing of a hidden element', async () => {
    const hidden = element('none', [words('unshown words')])
    const inHidden = element('block', [words('inside a hidden part')])
    const part = element('none', [inHidden])
    const inside = element('contents', [element('block', [words(' shown in it')]), element('none', [words('not in it')])])
    const drawing = element('block', [element('none', [words('a title')]), element('inline', [words(' drawn')], false)], false)
    const body = element('block', [words('shown words'), hidden, part, inside, drawing])
    const byName: Record<string, FakeElement> = { body, '#hidden': hidden, '#inhidden': inHidden, '#contents': inside, svg: drawing }
    await boot({ document: { querySelector: (sel: string) => byName[sel] ?? null } })
    await navigate('A', 'http://a')
    const text = async (selector: string) => vm.executeCommand({ command: 'text', args: selector ? [selector] : [], sessionId: 'A' })
    expect((await text('#hidden'))).toEqual({ ok: true, data: '' })
    expect((await text('#inhidden'))).toEqual({ ok: true, data: '' })
    expect((await text('#contents')).data).toBe(' shown in it')
    expect((await text('svg')).data).toBe(' drawn')
    const all = (await text('')).data as string
    expect(all).toContain('shown words')
    expect(all).not.toMatch(/unshown|inside a hidden part/)
    const none = await text('#nothing')
    expect(none.ok).toBe(false)
    expect(none.error).toBe('Element not found: #nothing')
  })

  /** Every way of naming this computer at the browser's own port (the seam's 9222). */
  const OWN_PORT = [
    'http://localhost:9222/json/list', 'http://app.localhost:9222/', 'http://localhost.:9222/', 'http://127.0.0.1:9222/json',
    'http://127.9.9.9:9222/', 'http://2130706433:9222/', 'http://[::1]:9222/', 'http://[::ffff:127.0.0.1]:9222/', 'http://0.0.0.0:9222/',
    'http://name:word@localhost:9222/', 'https://localhost:9222/',
  ]
  /** Another site: of this computer at another port, or another computer at this one. */
  const NOT_OWN_PORT = ['http://localhost:5173/', 'http://example.com:9222/', 'http://192.168.1.20:9222/', 'http://localhost/']

  it('answers the browser\'s own port, by any name of this computer, with the sentence; other sites open', async () => {
    await boot()
    for (const url of OWN_PORT) {
      const r = await vm.executeCommand({ command: 'navigate', args: [url], sessionId: 'A' })
      expect(r, url).toEqual({ ok: false, error: HERE_WORDS })
    }
    expect(await vm.executeCommand({ command: 'navigate', args: [OWN_PORT[0]], sessionId: 'A', fromAnotherMachine: true })).toEqual({ ok: false, error: FAR_WORDS })
    expect(fake.navigations).toEqual([])
    for (const url of NOT_OWN_PORT) expect((await vm.executeCommand({ command: 'navigate', args: [url], sessionId: 'A' })).ok, url).toBe(true)
    expect(fake.navigations).toEqual(NOT_OWN_PORT)
  })

  it('tells each page client to block the browser\'s own port, and again after a new port', async () => {
    await boot()
    await navigate('A', 'http://a')
    await navigate('B', 'http://b')
    expect(fake.blocked.map((b) => b.targetId)).toEqual(['tgt-1', 'tgt-2'])
    for (const b of fake.blocked) {
      expect(b.urls).toContain('*://localhost:9222/*')
      expect(b.urls).toContain('*://127.*:9222/*')
      expect(b.urls).toContain('*://[::1]:9222/*')
      expect(b.urls.every((u) => u.includes(':9222/'))).toBe(true)
    }
    _setDevtoolsEndpointForTest(async () => ({ port: 9333, path: '/devtools/browser/next' }))
    fake.drop()
    for (let i = 0; i < 50 && !vm.isConnected(); i++) await new Promise((r) => setTimeout(r, 5))
    await navigate('A', 'http://a')
    expect(fake.blocked.at(-1)!.urls).toContain('*://localhost:9333/*')
    expect(fake.blocked.at(-1)!.urls.some((u) => u.includes(':9222/'))).toBe(false)
  })

  const READING = ['text', 'html', 'screenshot', 'eval', 'url', 'title']
  const read = (command: string, sessionId = 'A') => vm.executeCommand({ command, args: command === 'eval' ? ['1'] : [], sessionId })

  it('reads nothing while the page, or a frame in it, is at the browser\'s own port', async () => {
    await boot()
    await navigate('A', 'http://a')
    // A page that got there by itself: a link, a redirect or a script.
    fake.targets.find((t) => t.id === 'tgt-1')!.url = 'http://127.0.0.1:9222/json/list'
    for (const command of READING) expect(await read(command), command).toEqual({ ok: false, error: HERE_WORDS })
    fake.targets.find((t) => t.id === 'tgt-1')!.url = 'http://a'
    fake.frames['tgt-1'] = ['http://a/inner', 'http://[::1]:9222/json']
    for (const command of READING) expect(await read(command), command).toEqual({ ok: false, error: HERE_WORDS })
    // A frame of another site is a target of its own, in the session's context.
    fake.frames['tgt-1'] = []
    fake.targets.push({ id: 'frame-1', type: 'iframe', title: '', url: 'http://localhost:9222/json', contextId: 'ctx-1' })
    for (const command of READING) expect(await read(command), command).toEqual({ ok: false, error: HERE_WORDS })
    // Another session's frame is not this page's.
    fake.targets.at(-1)!.contextId = 'ctx-other'
    expect((await read('url')).data).toBe('http://a')
  })

  it('shows no address of a page at the browser\'s own port in the list, and switching to it reads nothing', async () => {
    await boot()
    await navigate('A', 'http://a')
    fake.openFrom('tgt-1', 'http://127.0.0.1:9222/json/list')
    const list = await vm.executeCommand({ command: 'tabs', args: [], sessionId: 'A' })
    expect((list.data as Array<{ url: string }>).map((t) => t.url)).toEqual(['http://a', ''])
    const to = await vm.executeCommand({ command: 'tab', args: ['1'], sessionId: 'A' })
    expect(to).toMatchObject({ ok: true, data: { url: '' } })
    expect(await read('text')).toEqual({ ok: false, error: HERE_WORDS })
  })

  it('answers vision_status with connected and the browser, no port and no number of sessions', async () => {
    await boot()
    await navigate('A', 'http://a')
    expect(await vm.executeCommand({ command: 'status', args: [], sessionId: 'A' })).toEqual({ ok: true, data: { connected: true, browser: 'chrome' } })
  })

  /** A manager started while no browser answers, then Start browser's own looks for it (tryReconnectNow), on fake timers. */
  async function lookingForTheBrowser(meanwhile: () => Promise<void>): Promise<void> {
    fake = makeFakeCdp()
    _setCdpForTest(fake.cdp)
    _setDevtoolsEndpointForTest(async () => null)
    vm = new VisionManager(9222, 'chrome')
    await vm.start(() => null)
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const looking = vm.tryReconnectNow()
      _setDevtoolsEndpointForTest(async () => ({ port: 9222, path: '/devtools/browser/test' }))
      await meanwhile()
      await vi.advanceTimersByTimeAsync(10_000)
      await looking
    } finally {
      vi.useRealTimers()
    }
  }

  it('connects on one of its looks after Start browser, while not connected', async () => {
    await lookingForTheBrowser(async () => {})
    expect(vm.isConnected()).toBe(true)
  })

  it('keeps the connection a waiting call made, and its page, through the looks after Start browser', async () => {
    await lookingForTheBrowser(async () => {
      expect(await vm.connectNow()).toBe(true)
      await navigate('A', 'http://localhost:5173/')
    })
    expect(vm.sessionIds()).toEqual(['A'])
    expect(fake.targets.map((t) => t.url)).toEqual(['http://localhost:5173/'])
  })

  it('says the browser is not running, and where to start it, while it is not connected', async () => {
    fake = makeFakeCdp()
    _setCdpForTest(fake.cdp)
    _setDevtoolsEndpointForTest(async () => null)
    vm = new VisionManager(9222, 'chrome')
    await vm.start(() => null)
    expect(await vm.executeCommand({ command: 'url', args: [], sessionId: 'A' })).toEqual({ ok: false, error: 'The browser is not running. Press Start browser on the MCP server row in Services.' })
  })
})
