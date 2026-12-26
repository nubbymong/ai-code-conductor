/**
 * [host] A session's web page is a page of its own, laid over the window by the
 * app (scripts/guide-walks/lib/surfaces.cjs). The recorder photographs it at
 * its own target, puts it where the screen has it, and reads its text like the
 * window's.
 *
 * No browser and no app: every page is a few functions that answer as told.
 */
import { describe, it, expect, vi } from 'vitest'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const req = createRequire(join(WALKS, 'record.cjs'))
const { camera, met } = req('./record.cjs') as {
  camera: (page: unknown, zone: unknown, how?: object) => Promise<{ still: () => Promise<Buffer>; quick: (how?: { frame?: boolean }) => Promise<Buffer | null> }>
  met: (page: unknown, expect: unknown) => Promise<boolean>
}
const surfaces = req('./lib/surfaces.cjs') as { webPageOf: (page: unknown) => Promise<unknown> }
const privateText = req('./lib/private-text.cjs') as { reader: (page: () => unknown) => { read: () => Promise<void>; text: () => string; unread: () => string[] } }

type Shot = { format: string }
type Layer = { data: string; x: number; y: number }

/** A page that is not the window: its address, what it says, how big it is and
 *  whether it is on screen. What it is asked to run, it runs over a document of
 *  its own, so that the code's own questions are the ones answered. */
function other(url: string, { text = '', width = 1244, height = 686, visible = true } = {}) {
  const now = { visible, closed: false }
  const inPage = (fn: () => unknown) => {
    const g = globalThis as Record<string, unknown>
    const was = { document: g.document, innerWidth: g.innerWidth, innerHeight: g.innerHeight }
    Object.assign(g, { document: { visibilityState: now.visible ? 'visible' : 'hidden', body: { innerText: text } }, innerWidth: width, innerHeight: height })
    try { return fn() } finally { Object.assign(g, was) }
  }
  return {
    now,
    url: () => url,
    evaluate: async (fn: () => unknown) => { if (now.closed) throw new Error('Target page, context or browser has been closed'); return inPage(fn) },
    frames: () => [{ evaluate: async () => ({ title: '', text, values: [], terminals: [], sizes: [], drawn: [] }) }],
    mainFrame: () => null,
  }
}

/** The window: `viewport` is the box of the browser pane's page, or null. */
function window_(rest: ReturnType<typeof other>[], viewport: { x: number; y: number; width: number; height: number } | null = null) {
  const shots: { of: string; how: Shot }[] = []
  const laid: { base: string; layers: Layer[]; mime: string }[] = []
  const session = (of: string) => ({ send: async (what: string, how: Shot) => { if (what !== 'Page.captureScreenshot') return {}; shots.push({ of, how }); return { data: Buffer.from(`${of} as ${how.format}`).toString('base64') } } })
  const page = {
    url: () => 'file:///app/out/renderer/index.html',
    context: () => ({ newCDPSession: async (p: unknown) => session(p === page ? 'window' : (p as { url: () => string }).url()), pages: () => [page, ...rest] }),
    evaluate: async (_fn: unknown, arg: unknown) => {
      if (typeof arg === 'string') return viewport
      const [base, layers, mime] = arg as [string, Layer[], string]
      laid.push({ base: Buffer.from(base, 'base64').toString(), layers: layers.map((l) => ({ ...l, data: Buffer.from(l.data, 'base64').toString() })), mime })
      return Buffer.from('laid').toString('base64')
    },
    frames: () => [{ evaluate: async () => ({ title: '', text: 'Sessions', values: [], terminals: [], sizes: [], drawn: [] }) }],
    mainFrame: () => null,
  }
  return { page, shots, laid }
}

/** From now on a page other than the window gives no picture. `meanwhile` is what it does when asked for one. */
function noPicture(w: ReturnType<typeof window_>, meanwhile: () => void = () => {}) {
  const context = w.page.context
  w.page.context = () => {
    const c = context()
    return { ...c, newCDPSession: async (p: unknown) => (p === w.page ? c.newCDPSession(p) : { send: () => { meanwhile(); return new Promise<{ data: string }>(() => {}) } }) }
  }
}

const WEB = 'http://localhost:5173/'
const BOX = { x: 256, y: 149, width: 1244, height: 686 }

describe('a web page in a session, in the picture', () => {
  it('is laid into the box of the pane, in a still and in a quick picture', async () => {
    const w = window_([other(WEB)], BOX)
    const cam = await camera(w.page, null)
    expect(String(await cam.still())).toBe('laid')
    expect(String(await cam.quick())).toBe('laid')
    // The page's picture at its box, drawn at the pictures' size; a still is taken as PNG, so it is pressed once.
    expect(w.laid).toEqual([
      { base: 'window as png', layers: [{ data: `${WEB} as png`, x: 512, y: 298 }], mime: 'image/webp' },
      { base: 'window as jpeg', layers: [{ data: `${WEB} as jpeg`, x: 512, y: 298 }], mime: 'image/jpeg' },
    ])
  })

  it.each([
    ['there is no web page', [], BOX],
    ['the pane is not on screen', [other(WEB)], null],
    ['the page is shrunk away', [other(WEB, { width: 1, height: 1 })], BOX],
    ['the page is hidden', [other(WEB, { visible: false })], BOX],
  ])('leaves the window’s picture as it is where %s', async (_why, rest, box) => {
    const w = window_(rest, box)
    const cam = await camera(w.page, null)
    expect(String(await cam.still())).toBe('window as webp')
    expect(w.laid).toEqual([])
  })

  // Close ends the page while the pictures of that act are being taken.
  it.each(['still', 'quick'] as const)('closes while its picture is taken: the %s picture is the window’s alone', async (kind) => {
    const web = other(WEB)
    const w = window_([web], BOX)
    const context = w.page.context
    w.page.context = () => {
      const c = context()
      return { ...c, newCDPSession: async (p: unknown) => (p === w.page ? c.newCDPSession(p) : { send: async () => { web.now.closed = true; throw new Error('cdpSession.send: Target page, context or browser has been closed') } }) }
    }
    const cam = await camera(w.page, null)
    expect(String(await cam[kind]())).toBe(kind === 'still' ? 'window as webp' : 'window as jpeg')
    expect(w.laid).toEqual([])
  })

  // The app takes the native view away while anything of its own is over the
  // pane, and a view taken away gives no picture.
  it.each([['nothing', true], ['a dialog of the app’s', false]])('with %s over the pane: on the screen %s', async (top, shown) => {
    const el = { checkVisibility: () => true, getBoundingClientRect: () => BOX, contains: (n: unknown) => n === el }
    vi.stubGlobal('document', { querySelector: () => el, elementFromPoint: () => (top === 'nothing' ? el : {}) })
    const page = { context: () => ({ pages: () => [page, other(WEB)] }), evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg) }
    expect(!!(await surfaces.webPageOf(page))).toBe(shown)
    vi.unstubAllGlobals()
  })

  // A view taken away a moment ago may never answer: the run must not stand.
  // Where it has gone, or is hidden, the window's picture is what the screen
  // shows. Where it is still there, that picture would show an empty pane.
  it.each(['still', 'quick'] as const)('is still on the screen and gives no picture: the %s picture fails', async (kind) => {
    const w = window_([other(WEB)], BOX)
    noPicture(w)
    const cam = await camera(w.page, null, { otherMs: 30 })
    await expect(cam[kind]()).rejects.toThrow('the page beside the window gave no picture')
    expect(w.laid).toEqual([])
  })

  it('is still on the screen and gives no picture: a frame of a move is left out', async () => {
    const w = window_([other(WEB)], BOX)
    noPicture(w)
    const cam = await camera(w.page, null, { otherMs: 30 })
    expect(await cam.quick({ frame: true })).toBeNull()
  })

  it.each([['hidden', 'still'], ['hidden', 'quick'], ['closed', 'still'], ['closed', 'quick']] as const)('gives no picture and is %s meanwhile: the %s picture is the window’s alone', async (what, kind) => {
    const web = other(WEB)
    const w = window_([web], BOX)
    noPicture(w, () => { if (what === 'hidden') web.now.visible = false; else web.now.closed = true })
    const cam = await camera(w.page, null, { otherMs: 30 })
    expect(String(await cam[kind]())).toBe(kind === 'still' ? 'window as webp' : 'window as jpeg')
    expect(w.laid).toEqual([])
  })

  it('has its text read and judged like the window’s', async () => {
    const w = window_([other(WEB, { text: 'Promo codes take up to 20 percent off.' })], BOX)
    const screen = privateText.reader(() => w.page)
    await screen.read()
    expect(screen.text().split('\n')).toEqual(['Sessions', 'Promo codes take up to 20 percent off.'])
  })

  // Its text is not judged then, so the step's text file has to say so, as it does for a frame.
  it('that cannot be asked whether it shows is named as not read', async () => {
    const web = other(WEB, { text: 'Promo codes take up to 20 percent off.' })
    web.evaluate = async () => { throw new Error('Execution context was destroyed') }
    const w = window_([web], BOX)
    const screen = privateText.reader(() => w.page)
    await screen.read()
    expect(screen.unread()).toEqual(['a page over the window could not be asked whether it shows'])
    expect(screen.text()).toBe('Sessions')
  })
})

describe('what a walk says of these pages', () => {
  it('waits for words on the web page', async () => {
    const w = window_([other(WEB, { text: 'Larkspur shop' })], BOX)
    expect(await met(w.page, { web: 'larkspur shop' })).toBe(true)
    expect(await met(w.page, { web: 'Checkout done' })).toBe(false)
    expect(await met(window_([], BOX).page, { web: 'Larkspur shop' })).toBe(false)
  })
})

