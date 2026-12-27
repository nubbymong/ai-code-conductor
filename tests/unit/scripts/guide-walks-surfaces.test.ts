/**
 * [host] The things the screen shows over the app's window that are pages of
 * their own: the web page in a session and Snap's page over the screen
 * (scripts/guide-walks/lib/surfaces.cjs). The recorder photographs each at its
 * own target and puts it where the screen has it, reads its text like the
 * window's, and sends a walk's pointer and keys to Snap's page where the walk
 * says so. A walk of Snap runs the app at the screen's own scale, where nothing
 * is emulated and each picture is asked for at the pictures' scale.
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
const { camera, met, recordWalk, stageEnv, drawnOwn } = req('./record.cjs') as {
  camera: (page: unknown, zone: unknown, how?: object) => Promise<{ still: () => Promise<Buffer>; quick: (how?: { frame?: boolean }) => Promise<Buffer | null> }>
  met: (page: unknown, expect: unknown) => Promise<boolean>
  recordWalk: (ctx: unknown, walk: unknown, dir: string) => Promise<{ wrong: string[] }>
  stageEnv: (root: string, walk?: unknown) => Record<string, string | undefined>
  drawnOwn: (size: { width: number; height: number; within: number }) => Promise<void>
}
const surfaces = req('./lib/surfaces.cjs') as { webPageOf: (page: unknown) => Promise<unknown> }
const privateText = req('./lib/private-text.cjs') as {
  reader: (page: () => unknown) => { read: () => Promise<void>; text: () => string; unread: () => string[] }
  judge: (where: string, text: string, terms: string[]) => { rules: string[] }
}

type Shot = { format: string; clip?: { x: number; y: number; width: number; height: number; scale: number } }
type Layer = { data: string; x: number; y: number }

/** A page that is not the window: its address, what it says, how big it is and
 *  whether it is on screen. What it is asked to run, it runs over a document of
 *  its own, so that the code's own questions are the ones answered. */
function other(url: string, { text = '', width = 1244, height = 686, visible = true, pictured = true } = {}) {
  const now = { visible, closed: false }
  const inPage = (fn: () => unknown) => {
    const g = globalThis as Record<string, unknown>
    const was = { document: g.document, innerWidth: g.innerWidth, innerHeight: g.innerHeight }
    Object.assign(g, { document: { visibilityState: now.visible ? 'visible' : 'hidden', body: { innerText: text, classList: { contains: (c: string) => c === 'pictured' && pictured } } }, innerWidth: width, innerHeight: height })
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

/** The window: `viewport` is the box of the browser pane's page, or null; `own` is its size and pixel ratio. */
function window_(rest: ReturnType<typeof other>[], viewport: { x: number; y: number; width: number; height: number } | null = null, own: number[] = [1500, 940, 1]) {
  const shots: { of: string; how: Shot }[] = []
  const laid: { base: string; layers: Layer[]; mime: string }[] = []
  const asked: string[] = []
  const session = (of: string) => ({ send: async (what: string, how: Shot) => { asked.push(what); if (what !== 'Page.captureScreenshot') return {}; shots.push({ of, how }); return { data: Buffer.from(`${of} as ${how.format}`).toString('base64') } } })
  const page = {
    url: () => 'file:///app/out/renderer/index.html',
    context: () => ({ newCDPSession: async (p: unknown) => session(p === page ? 'window' : (p as { url: () => string }).url()), pages: () => [page, ...rest] }),
    evaluate: async (fn: unknown, arg: unknown) => {
      if (arg === undefined && String(fn).includes('devicePixelRatio')) return own
      if (typeof arg === 'string') return viewport
      const [base, layers, mime] = arg as [string, Layer[], string]
      laid.push({ base: Buffer.from(base, 'base64').toString(), layers: layers.map((l) => ({ ...l, data: Buffer.from(l.data, 'base64').toString() })), mime })
      return Buffer.from('laid').toString('base64')
    },
    frames: () => [{ evaluate: async () => ({ title: '', text: 'Sessions', values: [], terminals: [], sizes: [], drawn: [] }) }],
    mainFrame: () => null,
  }
  return { page, shots, laid, asked }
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
const OVERLAY = 'file:///app/out/renderer/snap-overlay.html?display=1'
const WHOLE = { x: 0, y: 0, width: 1500, height: 940, scale: 2 }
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


describe('a walk that runs the app at the screen’s own scale', () => {
  it('starts the app with no scale of its own where the walk asks, and at the pictures’ scale else', () => {
    expect(stageEnv('C:\\guide\\made-up', { sample: { ownScale: true } }).CCC_STAGE_SCALE).toBe('')
    expect(stageEnv('C:\\guide\\made-up', { sample: {} }).CCC_STAGE_SCALE).toBe('2')
  })

  it('emulates nothing, and takes every picture of the window at the pictures’ scale', async () => {
    const w = window_([])
    const cam = await camera(w.page, null, { ownScale: true })
    await cam.still()
    await cam.quick()
    expect(w.asked.filter((a) => a.startsWith('Emulation.'))).toEqual([])
    expect(w.shots.map((s) => s.how.clip)).toEqual([WHOLE, WHOLE])
  })

  it('takes a walk of the pictures’ scale as before: its size held, no clip', async () => {
    const w = window_([])
    const cam = await camera(w.page, null)
    await cam.still()
    expect(w.asked).toContain('Emulation.setDeviceMetricsOverride')
    expect(w.shots.map((s) => s.how.clip)).toEqual([undefined])
  })

  it.each([[[1280, 800, 1]], [[1500, 940, 1.5]]])('refuses a window that is not the pictures’ size at the screen’s own scale: %s', async (own) => {
    await expect(camera(window_([], null, own).page, null, { ownScale: true })).rejects.toThrow(/1500 by 940 at scale 1/)
  })
})

describe('Snap’s page over the screen', () => {
  it('is the picture while it is up, cut to where the window stands, at the pictures’ size', async () => {
    const w = window_([other(OVERLAY)])
    const cam = await camera(w.page, null, { ownScale: true })
    expect(String(await cam.still())).toBe(`${OVERLAY} as webp`)
    expect(w.shots.map((s) => [s.of, s.how.clip])).toEqual([[OVERLAY, WHOLE]])
  })

  it.each([
    ['is made and not yet on screen', { visible: false }],
    ['has no picture yet', { pictured: false }],
  ])('is not the picture while it %s', async (_why, how) => {
    const w = window_([other(OVERLAY, how)])
    const cam = await camera(w.page, null, { ownScale: true })
    expect(String(await cam.still())).toBe('window as webp')
  })

  it('is waited for, to show and to go', async () => {
    const up = window_([other(OVERLAY)])
    const gone = window_([other(OVERLAY, { visible: false })])
    expect([await met(up.page, { snap: 'shown' }), await met(up.page, { snap: 'gone' })]).toEqual([true, false])
    expect([await met(gone.page, { snap: 'shown' }), await met(gone.page, { snap: 'gone' })]).toEqual([false, true])
  })

  // The hint and the size of the region are Snap's own words, drawn over the screen.
  it('has its text read and judged like the window’s', async () => {
    const w = window_([other(OVERLAY, { text: 'Drag a region. Saved for jane@larkspur.test' })])
    const screen = privateText.reader(() => w.page)
    await screen.read()
    expect(screen.text().split('\n')).toEqual(['Sessions', 'Drag a region. Saved for jane@larkspur.test'])
    expect(privateText.judge('step 2', screen.text(), ['larkspur']).rules).not.toEqual([])
  })

  // Under Snap's page stands the window as it was before the screen dimmed: a
  // picture of it would show neither the dimmed screen nor the region.
  it.each(['still', 'quick'] as const)('is still up and gives no picture: the %s picture fails', async (kind) => {
    const w = window_([other(OVERLAY)])
    noPicture(w)
    const cam = await camera(w.page, null, { ownScale: true, otherMs: 30 })
    await expect(cam[kind]()).rejects.toThrow('Snap’s page gave no picture')
    expect(w.shots).toEqual([])
  })

  it('is still up and gives no picture: a frame of a move is left out', async () => {
    const w = window_([other(OVERLAY)])
    noPicture(w)
    const cam = await camera(w.page, null, { ownScale: true, otherMs: 30 })
    expect(await cam.quick({ frame: true })).toBeNull()
    expect(w.shots).toEqual([])
  })

  it.each([['hidden', 'still'], ['hidden', 'quick'], ['closed', 'still'], ['closed', 'quick']] as const)('gives no picture and is %s meanwhile: the %s picture is the window’s', async (what, kind) => {
    const over = other(OVERLAY)
    const w = window_([over])
    noPicture(w, () => { if (what === 'hidden') over.now.visible = false; else over.now.closed = true })
    const cam = await camera(w.page, null, { ownScale: true, otherMs: 30 })
    expect(String(await cam[kind]())).toBe(kind === 'still' ? 'window as webp' : 'window as jpeg')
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

  // A pointer that leaves a part leaves the one on the screen: Snap's.
  it('moves Snap’s page’s pointer away, not the window’s, where the act says it leaves', async () => {
    const moved: string[] = []
    const over = {
      url: () => OVERLAY,
      evaluate: async () => true,
      frames: () => [],
      keyboard: { press: async () => {} },
      mouse: { move: async (x: number, y: number) => { moved.push(`snap ${x},${y}`) } },
    }
    const page = {
      context: () => ({ pages: () => [page, over] }),
      locator: () => ({ filter: () => ({ all: async () => [], count: async () => 0 }) }),
      mouse: { move: async (x: number, y: number) => { moved.push(`window ${x},${y}`) } },
      evaluate: async (_fn: unknown, args: unknown) => (Array.isArray(args) && args.length === 3 ? Buffer.alloc(237 * 155 * 4, 7).map((_v, i) => (i * 7) % 256).toString('base64') : { full: '', part: null }),
    }
    const picture = async () => Buffer.from('snap')
    const root = mkdtempSync(join(tmpdir(), 'guide-surfaces-'))
    made.push(root)
    const dir = join(root, 'rec', 'made-up', 'dark')
    mkdirSync(dir, { recursive: true })
    const ctx = { page, cam: { still: picture, quick: picture }, screen: { reset: () => {}, read: async () => {}, text: () => 'Sessions', joined: () => [], unread: () => [] }, read: async () => {}, terms: [], aside: join(root, 'aside') }
    const walk = { name: 'Made up', views: { all: { parts: ['window'] } }, steps: [{ title: 'One', says: 'It is taken.', view: ['all'], acts: [{ do: 'key', key: 'Escape', on: 'snap', leave: true }] }] }
    await recordWalk(ctx, walk, dir)
    expect(moved).toEqual(['snap 750,12'])
  }, 20000)
})

// Snap takes its picture of the screen as it opens. A picture the recorder asks for at another scale draws the window at
// that scale meanwhile, and Snap would take that: so none is asked for until its page is up.
/** A picture as the recorder looks at it: a coarse grid of grey. */
const SHAPES = Array.from({ length: 48 * 30 }, (_v, i) => (i * 37) % 251)

describe('the act that opens Snap’s page', () => {
  it('has no picture taken between it and that page being up', async () => {
    let up = false
    let pressed = 0
    const taken: string[] = []
    const over = { url: () => OVERLAY, evaluate: async () => up, frames: () => [] }
    const page = {
      context: () => ({ pages: () => [page, over] }),
      locator: () => ({ filter: () => ({ all: async () => [], count: async () => 0 }) }),
      keyboard: { press: async () => { pressed = Date.now(); setTimeout(() => { up = true }, 500) } },
      evaluate: async (_fn: unknown, args: unknown[]) => {
        if ((args as { pictures?: unknown }).pictures) return [SHAPES, SHAPES]
        return args.length === 3 ? Buffer.alloc(237 * 155 * 4, 7).map((_v, i) => (i * 7) % 256).toString('base64') : { full: '', part: null }
      },
    }
    const picture = async () => { taken.push(!pressed ? 'before' : up ? 'up' : 'coming up'); return Buffer.from(up ? 'snap' : 'window') }
    const root = mkdtempSync(join(tmpdir(), 'guide-surfaces-'))
    made.push(root)
    const dir = join(root, 'rec', 'made-up', 'dark')
    mkdirSync(dir, { recursive: true })
    const ctx = { page, cam: { still: picture, quick: picture }, screen: { reset: () => {}, read: async () => {}, text: () => 'Sessions', joined: () => [], unread: () => [] }, read: async () => {}, terms: [], aside: join(root, 'aside') }
    const walk = { name: 'Made up', views: { all: { parts: ['window'] } }, steps: [{ title: 'One', says: 'It opens.', view: ['all'], acts: [{ do: 'key', key: 'Enter', expect: { snap: 'shown' } }] }] }
    await recordWalk(ctx, walk, dir)
    expect(taken).not.toContain('coming up')
    expect(taken).toContain('up')
  }, 20000)

  // The last picture asked for drew the window at another scale. Snap's own
  // picture must see the window as it is again, however slow the machine is.
  it('comes once the window has drawn its own frames since the last picture, and not after a fixed time', async () => {
    let up = false
    const said: string[] = []
    const over = { url: () => OVERLAY, evaluate: async () => up, frames: () => [] }
    const page = {
      context: () => ({ pages: () => [page, over] }),
      locator: () => ({ filter: () => ({ all: async () => [], count: async () => 0 }) }),
      keyboard: { press: async () => { said.push('act'); up = true } },
      evaluate: async (fn: unknown, args: unknown) => {
        if (String(fn).includes('requestAnimationFrame')) { said.push(`drawn ${JSON.stringify(args)}`); return undefined }
        if ((args as { pictures?: unknown }).pictures) return [SHAPES, SHAPES]
        return Array.isArray(args) && args.length === 3 ? Buffer.alloc(237 * 155 * 4, 7).map((_v, i) => (i * 7) % 256).toString('base64') : { full: '', part: null }
      },
    }
    const picture = async () => { said.push('picture'); return Buffer.from(up ? 'snap' : 'window') }
    const root = mkdtempSync(join(tmpdir(), 'guide-surfaces-'))
    made.push(root)
    const dir = join(root, 'rec', 'made-up', 'dark')
    mkdirSync(dir, { recursive: true })
    const ctx = { page, cam: { still: picture, quick: picture }, screen: { reset: () => {}, read: async () => {}, text: () => 'Sessions', joined: () => [], unread: () => [] }, read: async () => {}, terms: [], aside: join(root, 'aside') }
    const walk = { name: 'Made up', views: { all: { parts: ['window'] } }, steps: [{ title: 'One', says: 'It opens.', view: ['all'], acts: [{ do: 'key', key: 'Enter', expect: { snap: 'shown' } }] }] }
    await recordWalk(ctx, walk, dir)
    expect(said[said.indexOf('act') - 1]).toBe('drawn {"width":1500,"height":940,"within":10000}')
    expect(said.indexOf('picture')).toBeLessThan(said.indexOf('act'))
  }, 20000)

  it('counts a frame only at the window’s own size and a pixel ratio of one, three on end', async () => {
    const frames: (() => void)[] = []
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frames.push(fn) })
    vi.stubGlobal('innerWidth', 1500)
    vi.stubGlobal('innerHeight', 940)
    vi.stubGlobal('devicePixelRatio', 2)
    let done = false
    const waiting = drawnOwn({ width: 1500, height: 940, within: 10000 }).then(() => { done = true })
    const frame = async () => { frames.shift()?.(); await Promise.resolve() }
    for (let i = 0; i < 5; i++) await frame()
    expect(done).toBe(false)
    vi.stubGlobal('devicePixelRatio', 1)
    await frame()
    await frame()
    vi.stubGlobal('innerWidth', 750)
    await frame()
    vi.stubGlobal('innerWidth', 1500)
    await frame()
    await frame()
    expect(done).toBe(false)
    await frame()
    await waiting
    expect(done).toBe(true)
    expect(frames).toEqual([])
    vi.unstubAllGlobals()
  })

  it('gives up with what is wrong where the window never draws at its own size', async () => {
    vi.useFakeTimers()
    const frames: (() => void)[] = []
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => { frames.push(fn) })
    const gone = expect(drawnOwn({ width: 1500, height: 940, within: 10000 })).rejects.toThrow('the window did not draw at its own size for 10 s')
    await vi.advanceTimersByTimeAsync(10001)
    await gone
    // The frames are not asked for any longer.
    frames.shift()?.()
    expect(frames).toEqual([])
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
})
// Snap once showed the window at twice its size. Its first picture has to be of
// the screen as the recorder's picture before it has it: dimmed, but the same
// shapes (its own hint, at the top, left out).
describe('Snap’s first picture, against the one before it', () => {
  const { alike } = req('./lib/actions.cjs') as { alike: (a: number[], b: number[]) => number }
  const zoomed = SHAPES.map((_v, i) => SHAPES[(Math.floor(Math.floor(i / 48) / 2) * 48) + Math.floor((i % 48) / 2)])

  it('is alike however much dimmer, and not where the shapes are others', () => {
    expect(alike(SHAPES, SHAPES)).toBeCloseTo(1, 6)
    expect(alike(SHAPES, SHAPES.map((v) => v * 0.4 + 5))).toBeCloseTo(1, 6)
    expect(alike(SHAPES, zoomed)).toBeLessThan(0.5)
    expect(alike(SHAPES, SHAPES.map(() => 7))).toBe(0)
  })

  const opening = (second: number[]) => {
    let up = false
    const asked: { pictures: string[]; skip: number }[] = []
    const over = { url: () => OVERLAY, evaluate: async () => up, frames: () => [] }
    const page = {
      context: () => ({ pages: () => [page, over] }),
      locator: () => ({ filter: () => ({ all: async () => [], count: async () => 0 }) }),
      keyboard: { press: async () => { up = true } },
      evaluate: async (_fn: unknown, args: unknown) => {
        const look = args as { pictures?: string[]; skip: number } | undefined
        if (look?.pictures) { asked.push(look as { pictures: string[]; skip: number }); return [SHAPES, second] }
        return Array.isArray(args) && args.length === 3 ? Buffer.alloc(237 * 155 * 4, 7).map((_v, i) => (i * 7) % 256).toString('base64') : { full: '', part: null }
      },
    }
    const picture = async () => Buffer.from(up ? 'snap' : 'window')
    const root = mkdtempSync(join(tmpdir(), 'guide-surfaces-'))
    made.push(root)
    const dir = join(root, 'rec', 'made-up', 'dark')
    mkdirSync(dir, { recursive: true })
    const ctx = { page, cam: { still: picture, quick: picture }, screen: { reset: () => {}, read: async () => {}, text: () => 'Sessions', joined: () => [], unread: () => [] }, read: async () => {}, terms: [], aside: join(root, 'aside') }
    const walk = { name: 'Made up', views: { all: { parts: ['window'] } }, steps: [{ title: 'One', says: 'It opens.', view: ['all'], acts: [{ do: 'key', key: 'Enter', expect: { snap: 'shown' } }] }] }
    return { run: () => recordWalk(ctx, walk, dir), asked }
  }

  it('is taken as it is where it is of the screen as it was', async () => {
    const w = opening(SHAPES)
    await w.run()
    expect(w.asked).toEqual([{ pictures: [Buffer.from('window').toString('base64'), Buffer.from('snap').toString('base64')], skip: 0.08 }])
  }, 20000)

  it('fails the step where it is not', async () => {
    await expect(opening(zoomed).run()).rejects.toThrow('WALK FAILED Made up: step 1 "One": Snap’s picture is not of the screen as it was before it opened')
  }, 20000)
})
