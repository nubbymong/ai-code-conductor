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
import { describe, it, expect } from 'vitest'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const WALKS = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks')
const req = createRequire(join(WALKS, 'record.cjs'))
const { camera } = req('./record.cjs') as { camera: (page: unknown, zone: unknown, how?: object) => Promise<{ still: () => Promise<Buffer>; quick: () => Promise<Buffer> }> }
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
