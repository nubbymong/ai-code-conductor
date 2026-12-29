/**
 * [host] The check of the Feature Guide itself in a built app
 * (scripts/guide-walks/guide-itself.cjs, run on a GitHub-hosted runner): what
 * it asks of the guide, against a page that is a few functions and no app. Each
 * fault it is there to catch is a red case here.
 */
import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const ROOT = resolve(__dirname, '..', '..', '..')
const req = createRequire(join(ROOT, 'scripts', 'guide-walks', 'guide-itself.cjs'))
type Guide = { names: string[]; themes: string[] }
const itself = req('./guide-itself.cjs') as {
  packsOf: (folder: string) => Map<string, Set<string>>
  lacking: (packs: Map<string, Set<string>>, guide: Guide) => string[]
  strays: (drawn: { name: string }[], pack: Set<string>) => string[]
  overNetwork: (urls: string[]) => string[]
  check: (page: unknown, theme: string, packs: Map<string, Set<string>>, how: { guide: Guide; ms: number }) => Promise<number>
}

const GUIDE: Guide = { names: ['one', 'two'], themes: ['dark', 'light'] }
const PACKS = new Map([['one-dark', new Set(['a.avif'])], ['two-dark', new Set(['b.avif'])]])

interface Faults { pinLost?: boolean; keepsWhenLeft?: boolean; keepsWhenClosed?: boolean; showsAnother?: boolean; flat?: boolean; asks?: string; drawsNone?: boolean; socket?: string; viewStays?: boolean; noneOnReturn?: boolean; unloaded?: boolean; deaf?: boolean }

/** The app as the check sees it: the feature open, and which page is on screen. */
function fakeApp(faults: Faults = {}) {
  let open = 'one'
  let on: 'help' | 'other' | 'closed' = 'other'
  // The one page tab: a page that is not pinned is given up when another opens.
  let pinned = false
  // A tab's Close takes the pointer only while the pointer is on the tab.
  let hovered = ''
  let listener = (_r: { url: () => string }) => {}
  let socket = (_ws: { url: () => string }) => {}
  // How often the guide was opened: the second time is the way back to it.
  let opened = 0
  const done: string[] = []
  const pictures = () => {
    const own = open === 'one' ? 'a.avif' : open === 'two' ? 'b.avif' : null
    if (on === 'closed' && !faults.keepsWhenClosed) return []
    if (on === 'other' && !faults.keepsWhenLeft) return []
    if (!own || faults.drawsNone || (faults.noneOnReturn && opened > 1)) return []
    return [own, ...(faults.showsAnother && open === 'two' ? ['a.avif'] : [])].map((name) => ({ name, wide: faults.unloaded ? 0 : 10 }))
  }
  const at = (css: string): Record<string, unknown> => ({
    filter: () => at(css),
    waitFor: async () => {},
    hover: async () => { hovered = css },
    click: async (how?: { button?: string }) => {
      done.push(how?.button === 'right' ? `right ${css}` : css)
      if (how?.button === 'right') return
      if (css.includes('page-tab-close') && hovered !== '.tab[data-page="help"]') throw new Error('locator.click: Timeout 30000ms exceeded.')
      if (css.includes('page-tab-menu-pin')) pinned = !faults.pinLost
      const name = /guide-name-([a-z]+)/.exec(css)?.[1]
      if (name) {
        open = name
        if (faults.asks) listener({ url: () => faults.asks! })
        if (faults.socket) socket({ url: () => faults.socket! })
        // The app asks for each picture it draws, from its own files.
        if (!faults.deaf) for (const p of pictures()) listener({ url: () => `file:///app/out/renderer/guide-pictures/${p.name}` })
      }
      else if (css.includes('help-button')) { on = 'help'; opened++ }
      else if (css.includes('page-tab-close')) on = 'closed'
      else if (css.includes('nav-')) on = 'other'
    },
    count: async () => {
      const name = /guide-name-([a-z]+)/.exec(css)?.[1]
      if (name) return name === open ? 1 : 0
      if (on === 'closed' && faults.viewStays) return 1
      return on === 'closed' || (on === 'other' && !pinned) ? 0 : 1
    },
    screenshot: async () => Buffer.from('png'),
  })
  const page = {
    locator: at,
    context: () => ({ on: (event: string, fn: typeof listener) => { if (event === 'request') listener = fn } }),
    on: (event: string, fn: typeof socket) => { if (event === 'websocket') socket = fn },
    emulateMedia: async (how: { reducedMotion: string }) => { done.push(`motion ${how.reducedMotion}`) },
    evaluate: async (fn: { name: string }) => {
      if (fn.name === 'drawnPictures') return pictures()
      // Pixels: every one alike, or a spread of them.
      const bytes = Buffer.alloc(4096)
      if (!faults.flat) for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37) % 251
      return bytes.toString('base64')
    },
  }
  return { page, done }
}

const run = (faults?: Faults) => itself.check(fakeApp(faults).page, 'dark', PACKS, { guide: GUIDE, ms: 1 })

describe('the guide checked in a built app', () => {
  it('opens every feature at rest, leaves the page, comes back and closes it', async () => {
    const app = fakeApp()
    expect(await itself.check(app.page, 'dark', PACKS, { guide: GUIDE, ms: 1 })).toBe(2)
    expect(app.done[0]).toBe('motion reduce')
    expect(app.done.filter((d) => d.includes('guide-name-')).map((d) => /guide-name-([a-z]+)/.exec(d)![1])).toEqual(['one', 'two', 'two'])
    // The tab is pinned before the page is left, so the page left is one the app keeps.
    const pin = app.done.findIndex((d) => d.includes('page-tab-menu-pin'))
    expect(app.done[pin - 1]).toBe('right [data-testid="page-tab"][data-page="help"]')
    expect(app.done[pin + 1]).toContain('nav-tokenomics')
    expect(app.done.at(-1)).toContain('page-tab-close')
  })

  it('presses open the topic of a feature whose row is folded away, before the feature', async () => {
    const app = fakeApp()
    const guide = { names: ['accounts'], themes: ['dark'] }
    await itself.check(app.page, 'dark', new Map([['accounts-dark', new Set<string>()]]), { guide, ms: 1 }).catch(() => {})
    const at = app.done.findIndex((d) => d.includes('guide-topic-accounts-and-usage'))
    expect(at, 'the topic was not pressed').toBeGreaterThanOrEqual(0)
    expect(app.done[at + 1]).toContain('guide-name-accounts')
  })

  it.each<[string, Faults, RegExp]>([
    ['a feature draws no picture', { drawsNone: true }, /one \(dark\): no picture drew/],
    ['a picture of another feature stays', { showsAnother: true }, /two \(dark\): 1 picture\(s\) of another/],
    ['the picture is one colour', { flat: true }, /one \(dark\): the stage is 100 % one colour/],
    ['the page left keeps its pictures', { keepsWhenLeft: true }, /the guide left \(dark\): 1 picture\(s\) are still/],
    ['the page left is given up and so was never kept', { pinLost: true }, /the guide left \(dark\): the page left is not kept/],
    ['the page closed keeps its pictures', { keepsWhenClosed: true }, /the guide closed \(dark\)/],
    ['something is asked of the network', { asks: 'https://example.invalid/x?token=1' }, /asked the network for \d+ address\(es\), the first: https:\/\/example\.invalid\/x$/],
    ['the page opens a web socket', { socket: 'wss://example.invalid/s' }, /asked the network for \d+ address\(es\), the first: wss:\/\/example\.invalid\/s$/],
    ['the view of the guide is still there once its tab is closed', { viewStays: true }, /the guide closed \(dark\): its view is still there/],
    ['no picture is drawn when the guide is opened again', { noneOnReturn: true }, /the guide opened again \(dark\): no picture drew/],
    ['a picture in the document never loaded', { unloaded: true }, /one \(dark\): no picture drew/],
    ['it heard no picture asked for, so it cannot say that nothing else was', { deaf: true }, /the guide \(dark\) heard no picture asked for/],
  ])('fails where %s', async (_what, faults, why) => {
    await expect(run(faults)).rejects.toThrow(why)
  })

  it('says which press could not be made', async () => {
    const app = fakeApp()
    const inner = app.page.locator
    app.page.locator = (css: string) => (css.includes('page-tab-menu-pin') ? { ...inner(css), click: async () => { throw new Error('locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting') } } : inner(css))
    await expect(itself.check(app.page, 'dark', PACKS, { guide: GUIDE, ms: 1 })).rejects.toThrow('Pin tab could not be pressed (dark): locator.click: Timeout 30000ms exceeded.')
  })
})

describe('what it reads and counts', () => {
  it('the pictures of each laid-out pack; an entry without them in both themes is lacking', () => {
    const folder = mkdtempSync(join(tmpdir(), 'ccc-guide-itself-'))
    try {
      mkdirSync(join(folder, 'texts'))
      writeFileSync(join(folder, 'texts', 'one-dark.json'), JSON.stringify({ images: [{ name: 'a.avif' }, { name: 'c.avif' }] }))
      writeFileSync(join(folder, 'texts', 'two-dark.json'), JSON.stringify({ images: [] }))
      const packs = itself.packsOf(join(folder, 'texts'))
      expect([...packs.keys()].sort()).toEqual(['one-dark', 'two-dark'])
      expect([...packs.get('one-dark')!]).toEqual(['a.avif', 'c.avif'])
      expect(itself.lacking(packs, GUIDE)).toEqual(['one-light', 'two-dark', 'two-light'])
      expect(itself.packsOf(join(folder, 'none')).size).toBe(0)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  })

  it('a stray is a picture the pack does not name; the network is http, https, ws, wss and ftp', () => {
    expect(itself.strays([{ name: 'a' }, { name: 'b' }], new Set(['a']))).toEqual(['b'])
    const urls = ['file:///C:/app/index.html', 'data:image/png;base64,x', 'blob:null/1', 'devtools://x', 'http://a', 'HTTPS://b', 'ws://c', 'wss://d', 'ftp://e', 'ccc-ux://f']
    expect(itself.overNetwork(urls)).toEqual(['http://a', 'HTTPS://b', 'ws://c', 'wss://d', 'ftp://e'])
  })
})
