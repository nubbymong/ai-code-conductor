/**
 * [host] The things the screen shows over the app's window that are pages of
 * their own: the web page in a session and Snap's page over the screen
 * (scripts/guide-walks/lib/surfaces.cjs). The recorder photographs each at its
 * own target and puts it where the screen has it, reads its text like the
 * window's, and sends a walk's pointer and keys to Snap's page where the walk
 * says so.
 *
 * No browser and no app: every page is a few functions that answer as told.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const req = createRequire(join(WALKS, 'record.cjs'))
const { camera, recordWalk, met, stageEnv } = req('./record.cjs') as {
  camera: (page: unknown, zone: unknown, how?: object) => Promise<{ still: () => Promise<Buffer>; quick: () => Promise<Buffer> }>
  recordWalk: (ctx: unknown, walk: unknown, dir: string) => Promise<{ wrong: string[] }>
  met: (page: unknown, expect: unknown) => Promise<boolean>
  stageEnv: (root: string, walk?: unknown) => Record<string, string | undefined>
}
const surfaces = req('./lib/surfaces.cjs') as { webPageOf: (page: unknown) => Promise<unknown> }
const privateText = req('./lib/private-text.cjs') as { reader: (page: () => unknown) => { read: () => Promise<void>; text: () => string; unread: () => string[] } }

type Shot = { format: string; clip?: { x: number; y: number; width: number; height: number; scale: number } }
type Layer = { data: string; x: number; y: number }

/** A page that is not the window: its address, what it says, how big it is and whether it is on screen. */
function other(url: string, { text = '', width = 1244, height = 686, visible = true, pictured = true } = {}) {
  return {
    url: () => url,
    evaluate: async (fn: unknown) => {
      const src = String(fn)
      if (src.includes('pictured')) return visible && pictured
      if (src.includes('innerWidth')) return visible ? { width, height } : null
      if (src.includes('innerText')) return text
      return visible
    },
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

const WEB = 'http://localhost:5173/'
const OVERLAY = 'file:///app/out/renderer/snap-overlay.html?display=1'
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
    const w = window_([other(WEB)], BOX)
    const context = w.page.context
    w.page.context = () => {
      const c = context()
      return { ...c, newCDPSession: async (p: unknown) => (p === w.page ? c.newCDPSession(p) : { send: async () => { throw new Error('cdpSession.send: Target page, context or browser has been closed') } }) }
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
  it.each(['still', 'quick'] as const)('gives no picture of itself: the %s picture is the window’s alone', async (kind) => {
    const w = window_([other(WEB)], BOX)
    const context = w.page.context
    w.page.context = () => {
      const c = context()
      return { ...c, newCDPSession: async (p: unknown) => (p === w.page ? c.newCDPSession(p) : { send: () => new Promise<{ data: string }>(() => {}) }) }
    }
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
})

describe('Snap’s page over the screen', () => {
  it('is the picture while it is up, cut to where the window stands, at the pictures’ size', async () => {
    const w = window_([other(OVERLAY)])
    const cam = await camera(w.page, null)
    expect(String(await cam.still())).toBe(`${OVERLAY} as webp`)
    expect(w.shots.map((s) => [s.of, s.how.clip])).toEqual([[OVERLAY, { x: 0, y: 0, width: 1500, height: 940, scale: 2 }]])
  })

  it.each([
    ['is made and not yet on screen', { visible: false }],
    ['has no picture yet', { pictured: false }],
  ])('is not the picture while it %s', async (_why, how) => {
    const w = window_([other(OVERLAY, how)])
    const cam = await camera(w.page, null)
    expect(String(await cam.still())).toBe('window as webp')
  })
})

describe('what a walk says of these pages', () => {
  it('waits for words on the web page', async () => {
    const w = window_([other(WEB, { text: 'Larkspur shop' })], BOX)
    expect(await met(w.page, { web: 'larkspur shop' })).toBe(true)
    expect(await met(w.page, { web: 'Checkout done' })).toBe(false)
    expect(await met(window_([], BOX).page, { web: 'Larkspur shop' })).toBe(false)
  })

  it('waits for Snap’s page to show, and to go', async () => {
    const up = window_([other(OVERLAY)])
    const gone = window_([other(OVERLAY, { visible: false })])
    expect([await met(up.page, { snap: 'shown' }), await met(up.page, { snap: 'gone' })]).toEqual([true, false])
    expect([await met(gone.page, { snap: 'shown' }), await met(gone.page, { snap: 'gone' })]).toEqual([false, true])
  })

  it('starts the app at the screen’s own scale where the walk asks, and at the pictures’ scale else', () => {
    expect(stageEnv('C:\\guide\\made-up', { sample: { ownScale: true } }).CCC_STAGE_SCALE).toBe('')
    expect(stageEnv('C:\\guide\\made-up', { sample: {} }).CCC_STAGE_SCALE).toBe('2')
  })
})

const made: string[] = []
afterEach(() => { for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true }) })

describe('an act on Snap’s page', () => {
  it('goes to that page’s keys, and its closing under the key is no failure', async () => {
    let up = true
    const pressed: string[] = []
    const over = {
      url: () => OVERLAY,
      evaluate: async () => up,
      frames: () => [],
      keyboard: { press: async (k: string) => { pressed.push(`snap ${k}`); up = false; throw new Error('keyboard.press: Target page, context or browser has been closed') } },
    }
    const page = {
      context: () => ({ pages: () => [page, over] }),
      locator: () => ({ filter: () => ({ all: async () => [], count: async () => 0 }) }),
      keyboard: { press: async (k: string) => { pressed.push(`window ${k}`) } },
      evaluate: async (_fn: unknown, args: unknown[]) => (args.length === 3 ? Buffer.alloc(237 * 155 * 4, 7).map((_v, i) => (i * 7) % 256).toString('base64') : { full: '', part: null }),
    }
    const picture = async () => Buffer.from(up ? 'snap' : 'window')
    const root = mkdtempSync(join(tmpdir(), 'guide-surfaces-'))
    made.push(root)
    const dir = join(root, 'rec', 'made-up', 'dark')
    mkdirSync(dir, { recursive: true })
    const ctx = { page, cam: { still: picture, quick: picture }, screen: { reset: () => {}, read: async () => {}, text: () => 'Sessions', joined: () => [], unread: () => [] }, read: async () => {}, terms: [], aside: join(root, 'aside') }
    const walk = { name: 'Made up', views: { all: { parts: ['window'] } }, steps: [{ title: 'One', says: 'It is taken.', view: ['all'], acts: [{ do: 'key', key: 'Enter', on: 'snap', expect: { snap: 'gone' } }] }] }
    await recordWalk(ctx, walk, dir)
    expect(pressed).toEqual(['snap Enter'])
  }, 20000)
})
